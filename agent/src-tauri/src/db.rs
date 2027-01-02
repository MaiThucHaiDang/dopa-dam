//! Local SQLite store (%APPDATA%\DopaDam\dopadam.db) and the operations on it.
//! Every row that syncs carries updated_at and a dirty flag; deletions are soft (deleted = 1).

use crate::core::{
    active_rule_occurrences, day_key, local_tz_offset, normalize_study_rule, resolve_study, Session, Settings,
    StudyRule, StudyStatus, DAY_MS, MINUTE_MS, STUDY_LABEL_MAX,
};
use crate::logic::{
    check_app_delay, check_decision, check_friction, check_protection, check_risk_windows, check_study_rule_change,
    check_study_stop, check_tag_change, plan_warning, replay_risk, Decision, DecisionCheck, ErrorCode, WarningPlan,
};
use crate::risk::{
    normalize_risk_windows, risk_heatmap, suggest_risk_window, RiskCell, RiskEvent, RiskSuggestion, RiskWindow,
    HEATMAP_DAYS,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub const RETENTION_DAYS: i64 = 30;
pub const KIND_EXE: &str = "exe";
pub const KIND_DOMAIN: &str = "domain";
/// A warning without a decision after this long is treated as Thoát.
pub const ABANDONED_AFTER_MS: i64 = 12 * 60 * 60_000;
pub const KIND_ALLOW_URL: &str = "allow_url";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub id: String,
    pub kind: String,
    pub pattern: String,
    pub tag: String,
    pub delay_seconds: Option<i64>,
    pub updated_at: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub device_id: String,
    pub object: String,
    pub tag: String,
    pub level: i64,
    pub lock_seconds: i64,
    pub n: i64,
    pub shown_at: i64,
    pub study_label: Option<String>,
    pub decision: Option<String>,
    pub decided_at: Option<i64>,
    pub allow_minutes: Option<i64>,
    pub activity: Option<String>,
    pub activity_minutes: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RiskOverview {
    /// 7 rows (0 = Monday ... 6 = Sunday) of 24 local hours.
    pub cells: Vec<Vec<RiskCell>>,
    pub suggestion: Option<RiskSuggestion>,
    pub windows: Vec<RiskWindow>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayStat {
    pub day: String,
    pub enter: i64,
    pub exit: i64,
    pub alternative: i64,
    /// Sum and count of the seconds from showing the warning to choosing Thoát (for averages).
    pub exit_seconds_sum: f64,
    pub exit_count: i64,
    /// Interceptions shown while a study session was active.
    pub study_warnings: i64,
    pub minutes: std::collections::BTreeMap<String, f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllowWindow {
    pub object: String,
    pub expires_at: i64,
    pub heads_up_sent: bool,
}

/// A link that is allowed on an otherwise blocked site (same shape as the extension's AllowEntry).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AllowEntry {
    Video { id: String },
    Playlist { id: String },
    Prefix { value: String },
}

impl AllowEntry {
    pub fn to_pattern(&self) -> String {
        match self {
            AllowEntry::Video { id } => format!("video:{id}"),
            AllowEntry::Playlist { id } => format!("playlist:{id}"),
            AllowEntry::Prefix { value } => format!("prefix:{value}"),
        }
    }

    pub fn from_pattern(p: &str) -> Option<AllowEntry> {
        let (kind, rest) = p.split_once(':')?;
        if rest.is_empty() {
            return None;
        }
        match kind {
            "video" => Some(AllowEntry::Video { id: rest.into() }),
            "playlist" => Some(AllowEntry::Playlist { id: rest.into() }),
            "prefix" => Some(AllowEntry::Prefix { value: rest.into() }),
            _ => None,
        }
    }

    /// Mirrors isAllowedUrl in extension/src/core/allowUrl.ts for the URLs the extension reports.
    pub fn matches(&self, url: &str) -> bool {
        let Some(rest) = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")) else {
            return false;
        };
        let rest = rest.split('#').next().unwrap_or("");
        let (authority, path_query) = match rest.find(['/', '?']) {
            Some(i) => (&rest[..i], &rest[i..]),
            None => (rest, ""),
        };
        let host = authority.split(':').next().unwrap_or("").to_lowercase();
        let host = host.strip_prefix("www.").unwrap_or(&host).to_string();
        let (path, query) = match path_query.split_once('?') {
            Some((p, q)) => (p, Some(q)),
            None => (path_query, None),
        };
        let param = |name: &str| {
            query.and_then(|q| {
                q.split('&').find_map(|kv| kv.split_once('=').filter(|(k, _)| *k == name).map(|(_, v)| v))
            })
        };
        let youtube = host == "youtube.com" || host.ends_with(".youtube.com") || host == "youtu.be";
        match self {
            AllowEntry::Video { id } if youtube => {
                let video = if host == "youtu.be" {
                    path.trim_start_matches('/').split('/').next().filter(|s| !s.is_empty())
                } else if path == "/watch" {
                    param("v")
                } else {
                    None
                };
                video == Some(id.as_str())
            }
            AllowEntry::Playlist { id } if youtube => {
                let list_page = host == "youtu.be" || path == "/watch" || path == "/playlist";
                list_page && param("list") == Some(id.as_str())
            }
            AllowEntry::Prefix { value } if !youtube => {
                let full = format!(
                    "{host}{}{}",
                    path.trim_end_matches('/'),
                    query.map(|q| format!("?{q}")).unwrap_or_default()
                );
                full == *value
                    || (full.starts_with(value.as_str())
                        && matches!(full.as_bytes().get(value.len()), Some(b'/' | b'?' | b'#')))
            }
            _ => false,
        }
    }
}

/// A Messenger call page: talking to someone is never entertainment. Mirrors extension/src/core/callUrl.ts.
pub fn is_call_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://").or_else(|| url.strip_prefix("http://")) else {
        return false;
    };
    let Some((authority, path)) = rest.split_once('/') else { return false };
    let host = authority.split(':').next().unwrap_or("").to_lowercase();
    let on = |site: &str| host == site || host.strip_suffix(site).is_some_and(|sub| sub.ends_with('.'));
    let page = path.split(['/', '?', '#']).next().unwrap_or("");
    (on("facebook.com") || on("messenger.com")) && matches!(page, "groupcall" | "videocall")
}

pub fn rule_id(kind: &str, pattern: &str) -> String {
    format!("{kind}:{pattern}")
}

pub struct Store {
    conn: Connection,
}

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tag_rules (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, pattern TEXT NOT NULL, tag TEXT NOT NULL, delay_seconds INTEGER,
  updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1,
  UNIQUE(kind, pattern));
CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at INTEGER NOT NULL, dirty INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS intercept_events (
  id TEXT PRIMARY KEY, device_id TEXT NOT NULL, object TEXT NOT NULL, tag TEXT NOT NULL, level INTEGER NOT NULL,
  lock_seconds INTEGER NOT NULL, n INTEGER NOT NULL, shown_at INTEGER NOT NULL, study_label TEXT, decision TEXT,
  decided_at INTEGER, allow_minutes INTEGER, activity TEXT, activity_minutes INTEGER, dirty INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS idx_events_shown ON intercept_events(shown_at);
CREATE TABLE IF NOT EXISTS usage_daily (
  id TEXT PRIMARY KEY, day TEXT NOT NULL, device_id TEXT NOT NULL, tag TEXT NOT NULL, seconds REAL NOT NULL,
  updated_at INTEGER NOT NULL, dirty INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS idx_usage_day ON usage_daily(day);
CREATE TABLE IF NOT EXISTS allow_windows (object TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, heads_up_sent INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS study_rules (
  id TEXT PRIMARY KEY, days TEXT NOT NULL, start TEXT NOT NULL, "end" TEXT NOT NULL, label TEXT, exceptions TEXT NOT NULL,
  updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS study_sessions (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, start INTEGER NOT NULL, "end" INTEGER NOT NULL, label TEXT, external_id TEXT,
  updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS seen_apps (exe TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT, first_seen INTEGER NOT NULL, source TEXT NOT NULL);
"#;

pub const DEFAULT_DOMAINS: [&str; 3] = ["youtube.com", "facebook.com", "tiktok.com"];

type Res<T> = Result<T, ErrorCode>;

/// One minute of an allow window. Debug builds can shorten it (DOPADAM_VISIT_MINUTE_MS), so a whole visit can be tested.
pub fn visit_minute_ms() -> i64 {
    #[cfg(debug_assertions)]
    if let Some(ms) = std::env::var("DOPADAM_VISIT_MINUTE_MS").ok().and_then(|v| v.parse().ok()) {
        return ms;
    }
    MINUTE_MS
}

fn event_from_row(r: &rusqlite::Row) -> rusqlite::Result<Event> {
    Ok(Event {
        id: r.get("id")?,
        device_id: r.get("device_id")?,
        object: r.get("object")?,
        tag: r.get("tag")?,
        level: r.get("level")?,
        lock_seconds: r.get("lock_seconds")?,
        n: r.get("n")?,
        shown_at: r.get("shown_at")?,
        study_label: r.get("study_label")?,
        decision: r.get("decision")?,
        decided_at: r.get("decided_at")?,
        allow_minutes: r.get("allow_minutes")?,
        activity: r.get("activity")?,
        activity_minutes: r.get("activity_minutes")?,
    })
}

fn rule_from_row(r: &rusqlite::Row) -> rusqlite::Result<Rule> {
    Ok(Rule {
        id: r.get("id")?,
        kind: r.get("kind")?,
        pattern: r.get("pattern")?,
        tag: r.get("tag")?,
        delay_seconds: r.get("delay_seconds")?,
        updated_at: r.get("updated_at")?,
    })
}

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Store> {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        Self::init(Connection::open(path)?)
    }

    pub fn open_in_memory() -> rusqlite::Result<Store> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> rusqlite::Result<Store> {
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;")?;
        conn.execute_batch(SCHEMA)?;
        Ok(Store { conn })
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    // ---- Key/value ---------------------------------------------------------------

    pub fn kv_get(&self, key: &str) -> Option<String> {
        self.conn.query_row("SELECT value FROM kv WHERE key = ?1", [key], |r| r.get(0)).optional().ok().flatten()
    }

    pub fn kv_set(&self, key: &str, value: &str) {
        let _ = self.conn.execute(
            "INSERT INTO kv(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [key, value],
        );
    }

    pub fn kv_delete(&self, key: &str) {
        let _ = self.conn.execute("DELETE FROM kv WHERE key = ?1", [key]);
    }

    pub fn device_id(&self) -> String {
        if let Some(id) = self.kv_get("deviceId") {
            return id;
        }
        let id = uuid::Uuid::new_v4().to_string();
        self.kv_set("deviceId", &id);
        id
    }

    /// Protection is per device: turning it off on the computer does not affect the phone.
    pub fn protection_enabled(&self) -> bool {
        self.kv_get("protectionEnabled").as_deref() != Some("0")
    }

    // ---- Settings ------------------------------------------------------------------

    pub fn settings(&self) -> Settings {
        let json: Option<String> = self
            .conn
            .query_row("SELECT json FROM settings WHERE id = 'settings'", [], |r| r.get(0))
            .optional()
            .ok()
            .flatten();
        json.map(|j| Settings::from_json(&j)).unwrap_or_default()
    }

    fn write_settings(&self, s: &Settings, now: i64) {
        let _ = self.conn.execute(
            "INSERT INTO settings(id, json, updated_at, dirty) VALUES('settings', ?1, ?2, 1)
             ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, dirty = 1",
            params![s.to_json(), now],
        );
    }

    // ---- Rules -----------------------------------------------------------------------

    pub fn rules(&self, kind: &str) -> Vec<Rule> {
        let mut stmt = self
            .conn
            .prepare("SELECT * FROM tag_rules WHERE kind = ?1 AND deleted = 0 ORDER BY pattern")
            .expect("rules query");
        stmt.query_map([kind], rule_from_row).map(|rows| rows.filter_map(Result::ok).collect()).unwrap_or_default()
    }

    pub fn rule(&self, kind: &str, pattern: &str) -> Option<Rule> {
        self.conn
            .query_row("SELECT * FROM tag_rules WHERE id = ?1 AND deleted = 0", [rule_id(kind, pattern)], rule_from_row)
            .optional()
            .ok()
            .flatten()
    }

    fn write_rule(&self, kind: &str, pattern: &str, tag: Option<&str>, delay: Option<i64>, now: i64) -> Res<()> {
        let id = rule_id(kind, pattern);
        let outcome = match tag {
            Some(tag) => {
                self.conn.execute(
                    "INSERT INTO tag_rules(id, kind, pattern, tag, delay_seconds, updated_at, deleted, dirty)
                     VALUES(?1, ?2, ?3, ?4, ?5, ?6, 0, 1)
                     ON CONFLICT(id) DO UPDATE SET tag = excluded.tag, delay_seconds = excluded.delay_seconds,
                       updated_at = excluded.updated_at, deleted = 0, dirty = 1",
                    params![id, kind, pattern, tag, delay, now],
                )
            }
            None => {
                self.conn.execute(
                    "UPDATE tag_rules SET deleted = 1, updated_at = ?2, dirty = 1 WHERE id = ?1",
                    params![id, now],
                )
            }
        };
        outcome.map(|_| ()).map_err(|e| {
            eprintln!("DopaDam: rule {id} not written: {e}");
            ErrorCode::Storage
        })
    }

    /// First run: Edge is handled by the extension, and the same three sites as the extension are blocked.
    pub fn ensure_defaults(&self, now: i64) {
        if self.kv_get("defaultsApplied").is_some() {
            return;
        }
        let _ = self.write_rule(KIND_EXE, crate::platform::EDGE_EXE, Some("ignore"), None, now);
        for d in DEFAULT_DOMAINS {
            let _ = self.write_rule(KIND_DOMAIN, d, Some("entertainment"), None, now);
        }
        self.kv_set("defaultsApplied", "1");
    }

    pub fn allow_entries(&self) -> Vec<AllowEntry> {
        self.rules(KIND_ALLOW_URL).iter().filter_map(|r| AllowEntry::from_pattern(&r.pattern)).collect()
    }

    // ---- Study -----------------------------------------------------------------------

    pub fn study_rules(&self) -> Vec<StudyRule> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, days, start, \"end\", label, exceptions FROM study_rules WHERE deleted = 0")
            .expect("study rules");
        stmt.query_map([], |r| {
            let days: String = r.get(1)?;
            let exceptions: String = r.get(5)?;
            Ok(StudyRule {
                id: r.get(0)?,
                days: days.split(',').filter_map(|d| d.trim().parse().ok()).collect(),
                start: r.get(2)?,
                end: r.get(3)?,
                label: r.get(4)?,
                exceptions: exceptions.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect(),
            })
        })
        .map(|rows| rows.filter_map(Result::ok).collect())
        .unwrap_or_default()
    }

    pub fn sessions(&self, source: &str, ending_after: i64) -> Vec<Session> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, start, \"end\", label FROM study_sessions WHERE deleted = 0 AND source = ?1 AND \"end\" > ?2")
            .expect("sessions");
        stmt.query_map(params![source, ending_after], |r| {
            Ok(Session { id: r.get(0)?, start: r.get(1)?, end: r.get(2)?, label: r.get(3)? })
        })
        .map(|rows| rows.filter_map(Result::ok).collect())
        .unwrap_or_default()
    }

    pub fn study_status(&self, now: i64) -> StudyStatus {
        let since = now - DAY_MS;
        resolve_study(
            now,
            local_tz_offset(now),
            &self.sessions("manual", since),
            &self.study_rules(),
            &self.sessions("taskflow", since),
        )
    }

    pub fn study_rule(&self, id: &str) -> Option<StudyRule> {
        self.study_rules().into_iter().find(|r| r.id == id)
    }

    fn write_study_rule(&self, rule: &StudyRule, deleted: bool, now: i64) {
        let days: Vec<String> = rule.days.iter().map(i64::to_string).collect();
        let _ = self.conn.execute(
            "INSERT OR REPLACE INTO study_rules(id, days, start, \"end\", label, exceptions, updated_at, deleted, dirty)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)",
            params![rule.id, days.join(","), rule.start, rule.end, rule.label, rule.exceptions.join(","), now, deleted],
        );
    }

    /// A manual study session from now (FR09). Starting one while studying is fine: it only adds time.
    pub fn start_study(&self, minutes: i64, label: Option<&str>, now: i64) -> Res<Session> {
        if !(5..=480).contains(&minutes) {
            return Err(ErrorCode::Invalid);
        }
        let label: Option<String> =
            label.map(|l| l.trim().chars().take(STUDY_LABEL_MAX).collect::<String>()).filter(|l| !l.is_empty());
        // A second start within a moment is the same double click.
        if let Some(s) = self.sessions("manual", now).into_iter().find(|s| s.start <= now && now - s.start < 700) {
            return Ok(s);
        }
        // While studying, the minutes go after the time already planned, up to 480 minutes from now.
        let status = self.study_status(now);
        let planned = if status.active { status.ends_at.unwrap_or(now).max(now) } else { now };
        let end = planned.max((planned + minutes * MINUTE_MS).min(now + 480 * MINUTE_MS));
        let label = label.or_else(|| status.label.clone().filter(|_| status.active));
        let session = Session { id: uuid::Uuid::new_v4().to_string(), start: now, end, label };
        let _ = self.conn.execute(
            "INSERT INTO study_sessions(id, source, start, \"end\", label, updated_at, dirty) VALUES(?1, 'manual', ?2, ?3, ?4, ?2, 1)",
            params![session.id, session.start, session.end, session.label],
        );
        Ok(session)
    }

    /// Ends study now (FR14): running manual sessions end, and running rule windows get an exception
    /// for the day they started on.
    pub fn stop_study(&self, confirmed: bool, now: i64) -> Res<()> {
        if let Some(e) = check_study_stop(self.study_status(now).active, confirmed) {
            return Err(e);
        }
        let _ = self.conn.execute(
            "UPDATE study_sessions SET \"end\" = ?1, updated_at = ?1, dirty = 1
             WHERE deleted = 0 AND source = 'manual' AND start <= ?1 AND \"end\" > ?1",
            [now],
        );
        for occurrence in active_rule_occurrences(&self.study_rules(), now, local_tz_offset(now)) {
            if let Some(mut rule) = self.study_rule(&occurrence.rule_id) {
                if !rule.exceptions.contains(&occurrence.date) {
                    rule.exceptions.push(occurrence.date);
                    rule.exceptions.sort();
                    self.write_study_rule(&rule, false, now);
                }
            }
        }
        Ok(())
    }

    /// Adds (empty id) or changes a weekly rule.
    pub fn set_study_rule(&self, rule: &StudyRule, confirmed: bool, now: i64) -> Res<StudyRule> {
        let mut rule = normalize_study_rule(rule).ok_or(ErrorCode::Invalid)?;
        if rule.id.is_empty() {
            rule.id = uuid::Uuid::new_v4().to_string();
        }
        let old = self.study_rule(&rule.id);
        let active = self.study_status(now).active;
        if let Some(e) =
            check_study_rule_change(old.as_ref(), Some(&rule), confirmed, active, now, local_tz_offset(now))
        {
            return Err(e);
        }
        if old.as_ref() != Some(&rule) {
            self.write_study_rule(&rule, false, now);
        }
        Ok(rule)
    }

    pub fn delete_study_rule(&self, id: &str, confirmed: bool, now: i64) -> Res<()> {
        let Some(old) = self.study_rule(id) else { return Ok(()) };
        let active = self.study_status(now).active;
        if let Some(e) = check_study_rule_change(Some(&old), None, confirmed, active, now, local_tz_offset(now)) {
            return Err(e);
        }
        self.write_study_rule(&old, true, now);
        Ok(())
    }

    // ---- Usage and budget -------------------------------------------------------------

    pub fn add_usage(&self, tag: &str, seconds: f64, now: i64) {
        if seconds <= 0.0 {
            return;
        }
        let day = day_key(now, local_tz_offset(now));
        let device = self.device_id();
        let id = format!("{day}|{device}|{tag}");
        let _ = self.conn.execute(
            "INSERT INTO usage_daily(id, day, device_id, tag, seconds, updated_at, dirty) VALUES(?1, ?2, ?3, ?4, ?5, ?6, 1)
             ON CONFLICT(id) DO UPDATE SET seconds = seconds + excluded.seconds, updated_at = excluded.updated_at, dirty = 1",
            params![id, day, device, tag, seconds, now],
        );
    }

    /// Entertainment + game minutes today, across every device that synced its usage.
    pub fn used_minutes(&self, now: i64) -> f64 {
        let day = day_key(now, local_tz_offset(now));
        let secs: f64 = self
            .conn
            .query_row(
                "SELECT COALESCE(SUM(seconds), 0) FROM usage_daily WHERE day = ?1 AND tag IN ('entertainment', 'game')",
                [day],
                |r| r.get(0),
            )
            .unwrap_or(0.0);
        secs / 60.0
    }

    pub fn budget_status(&self, now: i64) -> crate::core::BudgetStatus {
        crate::core::budget_status(self.used_minutes(now), self.settings().budget_minutes)
    }

    // ---- Warnings ---------------------------------------------------------------------

    pub fn shown_since(&self, since: i64) -> Vec<i64> {
        let mut stmt = self.conn.prepare("SELECT shown_at FROM intercept_events WHERE shown_at > ?1").expect("shown");
        stmt.query_map([since], |r| r.get(0)).map(|rows| rows.filter_map(Result::ok).collect()).unwrap_or_default()
    }

    pub fn event(&self, id: &str) -> Option<Event> {
        self.conn
            .query_row("SELECT * FROM intercept_events WHERE id = ?1", [id], event_from_row)
            .optional()
            .ok()
            .flatten()
    }

    pub fn events_since(&self, since: i64) -> Vec<Event> {
        let mut stmt =
            self.conn.prepare("SELECT * FROM intercept_events WHERE shown_at >= ?1 ORDER BY shown_at").expect("events");
        stmt.query_map([since], event_from_row).map(|rows| rows.filter_map(Result::ok).collect()).unwrap_or_default()
    }

    /// Records a warning being shown and returns the plan (level, lock, options) it was shown with.
    pub fn record_warning(&self, id: &str, object: &str, tag: &str, now: i64) -> (Event, WarningPlan) {
        self.record_warning_in(id, object, tag, now, local_tz_offset(now))
    }

    /// `record_warning` with the local offset (minutes east of UTC) given, for the risk windows.
    pub fn record_warning_in(&self, id: &str, object: &str, tag: &str, now: i64, tz: i64) -> (Event, WarningPlan) {
        if let Some(existing) = self.event(id) {
            let s = self.settings();
            let crate::core::BudgetStatus { over, remaining_minutes } = self.budget_status(now);
            let plan = WarningPlan {
                level: existing.level,
                lock_seconds: existing.lock_seconds,
                allow_options: crate::core::within_budget(
                    crate::core::allow_options_for(&s, existing.level),
                    remaining_minutes,
                ),
                n: existing.n,
                study_label: existing.study_label.clone(),
                risk: replay_risk(
                    existing.level,
                    existing.n,
                    existing.study_label.is_some(),
                    over,
                    existing.shown_at,
                    tz,
                    &s,
                ),
            };
            return (existing, plan);
        }
        let plan = plan_warning(
            &self.shown_since(now - DAY_MS),
            now,
            tz,
            &self.study_status(now),
            self.used_minutes(now),
            &self.settings(),
        );
        let event = Event {
            id: id.to_string(),
            device_id: self.device_id(),
            object: object.to_string(),
            tag: tag.to_string(),
            level: plan.level,
            lock_seconds: plan.lock_seconds,
            n: plan.n,
            shown_at: now,
            study_label: plan.study_label.clone(),
            decision: None,
            decided_at: None,
            allow_minutes: None,
            activity: None,
            activity_minutes: None,
        };
        let _ = self.conn.execute(
            "INSERT INTO intercept_events(id, device_id, object, tag, level, lock_seconds, n, shown_at, study_label, dirty)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1)",
            params![event.id, event.device_id, event.object, event.tag, event.level, event.lock_seconds, event.n, event.shown_at, event.study_label],
        );
        (event, plan)
    }

    pub fn decide(
        &self,
        id: &str,
        decision: Decision,
        allow_minutes: Option<i64>,
        activity: Option<&str>,
        activity_minutes: Option<i64>,
        now: i64,
    ) -> Res<Event> {
        let event = self.event(id).ok_or(ErrorCode::UnknownEvent)?;
        let check = DecisionCheck {
            decision,
            existing: event.decision.as_deref(),
            shown_at: event.shown_at,
            lock_seconds: event.lock_seconds,
            level: event.level,
            allow_minutes,
            activity,
            activity_minutes,
            remaining: self.budget_status(now).remaining_minutes,
        };
        if let Some(e) = check_decision(&check, &self.settings(), now) {
            return Err(e);
        }
        if event.decision.is_some() {
            return Ok(event);
        }
        let (allow, act, act_min) = match decision {
            Decision::Enter => (allow_minutes, None, None),
            Decision::Alternative => (None, activity, activity_minutes),
            Decision::Exit => (None, None, None),
        };
        let _ = self.conn.execute(
            "UPDATE intercept_events SET decision = ?2, decided_at = ?3, allow_minutes = ?4, activity = ?5, activity_minutes = ?6, dirty = 1
             WHERE id = ?1",
            params![id, decision.id(), now, allow, act, act_min],
        );
        if let (Decision::Enter, Some(m)) = (decision, allow_minutes) {
            self.set_allow_window(&event.object, now + m * visit_minute_ms());
        }
        Ok(self.event(id).expect("event just updated"))
    }

    /// A warning that disappears without a decision counts as leaving.
    pub fn auto_exit(&self, id: &str, now: i64) {
        let _ = self.conn.execute(
            "UPDATE intercept_events SET decision = 'exit', decided_at = ?2, dirty = 1 WHERE id = ?1 AND decision IS NULL",
            params![id, now],
        );
    }

    pub fn today_counts(&self, now: i64) -> (i64, i64) {
        let tz = local_tz_offset(now);
        let today = day_key(now, tz);
        let events = self.events_since(now - DAY_MS);
        let todays: Vec<&Event> = events.iter().filter(|e| day_key(e.shown_at, tz) == today).collect();
        (todays.len() as i64, todays.iter().filter(|e| e.decision.as_deref() == Some("exit")).count() as i64)
    }

    /// Per day for the last `days` days (oldest first): decisions, seconds until Thoát, minutes per tag.
    /// Counts every device that synced, so the charts show the whole picture.
    pub fn stats(&self, now: i64, days: i64) -> Vec<DayStat> {
        let tz = local_tz_offset(now);
        let mut out: Vec<DayStat> =
            (0..days).rev().map(|d| DayStat { day: day_key(now - d * DAY_MS, tz), ..DayStat::default() }).collect();
        let index = |day: &str, out: &Vec<DayStat>| out.iter().position(|s| s.day == day);
        for e in self.events_since(now - (days + 1) * DAY_MS) {
            let Some(i) = index(&day_key(e.shown_at, tz), &out) else { continue };
            let st = &mut out[i];
            if e.study_label.is_some() {
                st.study_warnings += 1;
            }
            match e.decision.as_deref() {
                Some("enter") => st.enter += 1,
                Some("alternative") => st.alternative += 1,
                Some("exit") => {
                    st.exit += 1;
                    if let Some(at) = e.decided_at {
                        st.exit_seconds_sum += ((at - e.shown_at).max(0)) as f64 / 1000.0;
                        st.exit_count += 1;
                    }
                }
                _ => {}
            }
        }
        let first = out.first().map(|s| s.day.clone()).unwrap_or_default();
        if let Ok(mut stmt) =
            self.conn().prepare("SELECT day, tag, SUM(seconds) FROM usage_daily WHERE day >= ?1 GROUP BY day, tag")
        {
            let rows =
                stmt.query_map([first], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?)));
            for (day, tag, secs) in rows.into_iter().flatten().flatten() {
                if let Some(i) = index(&day, &out) {
                    out[i].minutes.insert(tag, secs / 60.0);
                }
            }
        }
        out
    }

    // ---- Allow windows ------------------------------------------------------------------

    pub fn allow_windows(&self) -> Vec<AllowWindow> {
        let mut stmt =
            self.conn.prepare("SELECT object, expires_at, heads_up_sent FROM allow_windows").expect("windows");
        stmt.query_map([], |r| {
            Ok(AllowWindow { object: r.get(0)?, expires_at: r.get(1)?, heads_up_sent: r.get::<_, i64>(2)? != 0 })
        })
        .map(|rows| rows.filter_map(Result::ok).collect())
        .unwrap_or_default()
    }

    pub fn set_allow_window(&self, object: &str, expires_at: i64) {
        let _ = self.conn.execute(
            "INSERT INTO allow_windows(object, expires_at, heads_up_sent) VALUES(?1, ?2, 0)
             ON CONFLICT(object) DO UPDATE SET expires_at = excluded.expires_at, heads_up_sent = 0",
            params![object, expires_at],
        );
    }

    /// Length of the visit an allow window came from: the minutes of the last Vào on that object.
    pub fn visit_length(&self, object: &str) -> Option<i64> {
        self.conn
            .query_row(
                "SELECT allow_minutes FROM intercept_events WHERE object = ?1 AND decision = 'enter' ORDER BY decided_at DESC LIMIT 1",
                [object],
                |r| r.get::<_, Option<i64>>(0),
            )
            .optional()
            .ok()
            .flatten()
            .flatten()
            .map(|m| m * visit_minute_ms())
    }

    pub fn look(&self) -> crate::visit::Look {
        self.kv_get("look").and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
    }

    pub fn set_look(&self, look: crate::visit::Look) {
        self.kv_set("look", &serde_json::to_string(&look).expect("look serialize"));
    }

    /// The day's budget is used up: every running visit is over now. False when none was running.
    pub fn end_visits_at_budget(&self, now: i64) -> bool {
        let running = self.allow_windows().iter().any(|w| w.expires_at > now);
        if !running || !self.budget_status(now).over {
            return false;
        }
        let _ = self.conn.execute("UPDATE allow_windows SET expires_at = ?1 WHERE expires_at > ?1", [now]);
        true
    }

    pub fn mark_heads_up(&self, object: &str) {
        let _ = self.conn.execute("UPDATE allow_windows SET heads_up_sent = 1 WHERE object = ?1", [object]);
    }

    pub fn remove_allow_window(&self, object: &str) {
        let _ = self.conn.execute("DELETE FROM allow_windows WHERE object = ?1", [object]);
    }

    // ---- Seen apps --------------------------------------------------------------------

    pub fn note_app(&self, exe: &str, name: &str, path: Option<&str>, source: &str, now: i64) -> bool {
        self.conn
            .execute(
                "INSERT INTO seen_apps(exe, name, path, first_seen, source) VALUES(?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(exe) DO NOTHING",
                params![exe, name, path, now, source],
            )
            .map(|n| n > 0)
            .unwrap_or(false)
    }

    pub fn seen_apps(&self) -> Vec<(String, String, Option<String>)> {
        let mut stmt =
            self.conn.prepare("SELECT exe, name, path FROM seen_apps ORDER BY name COLLATE NOCASE").expect("apps");
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default()
    }

    // ---- Options with friction checks -------------------------------------------------

    pub fn set_rule_tag(&self, kind: &str, pattern: &str, tag: Option<&str>, confirmed: bool, now: i64) -> Res<()> {
        if tag.is_some_and(|t| !crate::core::is_tag(t)) || pattern.is_empty() {
            return Err(ErrorCode::Invalid);
        }
        let existing = self.rule(kind, pattern);
        let own = existing.as_ref().map(|r| r.tag.as_str());
        // A site's tag is the one of its most specific matching rule. Judge a change by what the host
        // gets before and after, not by the rule alone: a new rule for m.youtube.com replaces the tag
        // that m.youtube.com inherits from youtube.com, and removing a rule falls back to the next one.
        let (old, new) = if kind == KIND_DOMAIN {
            let others: Vec<(String, String)> = self
                .rules(KIND_DOMAIN)
                .into_iter()
                .filter(|r| r.pattern != pattern)
                .map(|r| (r.pattern, r.tag))
                .collect();
            let inherited = crate::core::match_domain(pattern, &others).map(|(_, t)| t.clone());
            (own.map(String::from).or_else(|| inherited.clone()), tag.map(String::from).or(inherited))
        } else {
            (own.map(String::from), tag.map(String::from))
        };
        if own != tag {
            if let Some(e) = check_tag_change(old.as_deref(), new.as_deref(), confirmed, self.study_status(now).active, self.budget_status(now).over)
            {
                return Err(e);
            }
            self.write_rule(kind, pattern, tag, existing.and_then(|r| r.delay_seconds), now)?;
        }
        Ok(())
    }

    pub fn set_rule_delay(&self, kind: &str, pattern: &str, delay: Option<i64>, confirmed: bool, now: i64) -> Res<()> {
        let rule = self.rule(kind, pattern).ok_or(ErrorCode::Invalid)?;
        if let Some(e) = check_app_delay(
            &rule.tag,
            rule.delay_seconds,
            delay,
            &self.settings(),
            confirmed,
            self.study_status(now).active,
        ) {
            return Err(e);
        }
        if rule.delay_seconds != delay {
            self.write_rule(kind, pattern, Some(&rule.tag), delay, now)?;
        }
        Ok(())
    }

    /// The friction settings. The risk windows are not part of this call: whatever `new` carries for them is
    /// ignored and the stored list stays (it changes through `set_risk_windows`, which checks it).
    pub fn set_settings(&self, new: &Settings, confirmed: bool, now: i64) -> Res<()> {
        let old = self.settings();
        let new = Settings { risk_windows: old.risk_windows.clone(), ..new.clone() };
        if let Some(e) = check_friction(&old, &new, confirmed, self.study_status(now).active, self.budget_status(now).over) {
            return Err(e);
        }
        if old != new {
            self.write_settings(&new, now);
        }
        Ok(())
    }

    /// Replaces the list of risk windows. Adding or widening is saved at once; removing or shortening one
    /// needs `confirmed` and is locked during a study session.
    pub fn set_risk_windows(&self, windows: &[RiskWindow], confirmed: bool, now: i64) -> Res<()> {
        let old = self.settings();
        if let Some(e) = check_risk_windows(&old.risk_windows, windows, confirmed, self.study_status(now).active) {
            return Err(e);
        }
        let new = Settings { risk_windows: normalize_risk_windows(windows), ..old.clone() };
        if old != new {
            self.write_settings(&new, now);
        }
        Ok(())
    }

    /// What the "Giờ nguy cơ" card shows: the heat map of the last 28 days, the suggestion and the windows.
    pub fn risk_overview(&self, now: i64, tz: i64) -> RiskOverview {
        let events: Vec<RiskEvent> = self
            .events_since(now - HEATMAP_DAYS * DAY_MS)
            .iter()
            .map(|e| RiskEvent { shown_at: e.shown_at, enter: e.decision.as_deref() == Some("enter") })
            .collect();
        let cells = risk_heatmap(&events, now, tz, HEATMAP_DAYS);
        let windows = self.settings().risk_windows;
        RiskOverview { suggestion: suggest_risk_window(&cells, &windows), cells, windows }
    }

    pub fn set_protection(&self, enabled: bool, confirmed: bool, now: i64) -> Res<()> {
        if let Some(e) = check_protection(self.protection_enabled(), enabled, confirmed, self.study_status(now).active, self.budget_status(now).over)
        {
            return Err(e);
        }
        self.kv_set("protectionEnabled", if enabled { "1" } else { "0" });
        Ok(())
    }

    /// Adding an allowed link always needs confirmation, but is permitted during study.
    pub fn add_allow_url(&self, entry: &AllowEntry, confirmed: bool, now: i64) -> Res<()> {
        let pattern = entry.to_pattern();
        if self.rule(KIND_ALLOW_URL, &pattern).is_some() {
            return Ok(());
        }
        if !confirmed {
            return Err(ErrorCode::NeedsConfirm);
        }
        self.write_rule(KIND_ALLOW_URL, &pattern, Some("study"), None, now)
    }

    pub fn remove_allow_url(&self, entry: &AllowEntry, now: i64) {
        let _ = self.write_rule(KIND_ALLOW_URL, &entry.to_pattern(), None, None, now);
    }

    /// The user's "clear log". Wiping events and usage lowers the friction level, so it is a locked
    /// mutation during study.
    pub fn clear_log(&self, confirmed: bool, now: i64) -> Res<()> {
        if self.study_status(now).active {
            return Err(ErrorCode::StudyLocked);
        }
        if self.budget_status(now).over {
            return Err(ErrorCode::BudgetOver);
        }
        if !confirmed {
            return Err(ErrorCode::NeedsConfirm);
        }
        crate::dam::keep_earned(self, now);
        self.wipe_log();
        Ok(())
    }

    /// Unconditional wipe for internal paths (the account's server data was just deleted).
    pub fn wipe_log(&self) {
        let _ = self.conn.execute_batch("DELETE FROM intercept_events; DELETE FROM usage_daily;");
    }

    /// Closes warnings nobody decided in twelve hours as Thoát, so they can be synced (an event is only
    /// pushed once it has a decision). `keep` is the warning on screen right now: it stays open.
    /// `decided_at` stays NULL: nobody chose anything at `now`, and the statistics must not count
    /// the twelve hours as a slow Thoát (they skip exits without a time in the seconds average).
    pub fn close_abandoned(&self, now: i64, keep: Option<&str>) {
        let _ = self.conn.execute(
            "UPDATE intercept_events SET decision = 'exit', decided_at = NULL, dirty = 1
             WHERE decision IS NULL AND shown_at < ?1 AND id != ?2",
            params![now - ABANDONED_AFTER_MS, keep.unwrap_or("")],
        );
    }

    pub fn prune(&self, now: i64, keep: Option<&str>) {
        let cutoff = now - RETENTION_DAYS * DAY_MS;
        let cutoff_day = day_key(cutoff, local_tz_offset(now));
        self.close_abandoned(now, keep);
        let _ = self.conn.execute("DELETE FROM intercept_events WHERE shown_at < ?1", [cutoff]);
        let _ = self.conn.execute("DELETE FROM usage_daily WHERE day < ?1", [cutoff_day]);
        let _ = self.conn.execute("DELETE FROM allow_windows WHERE expires_at < ?1", [now - DAY_MS]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_791_810_000_000;
    const MIN: i64 = 60_000;

    fn store() -> Store {
        let s = Store::open_in_memory().unwrap();
        s.ensure_defaults(NOW - DAY_MS);
        s
    }

    #[test]
    fn a_more_specific_domain_rule_cannot_lift_blocking_without_confirmation() {
        let s = store();
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "youtube.com", Some("entertainment"), true, NOW), Ok(()));
        // m.youtube.com inherits entertainment, so "work" weakens it.
        assert_eq!(
            s.set_rule_tag(KIND_DOMAIN, "m.youtube.com", Some("work"), false, NOW),
            Err(ErrorCode::NeedsConfirm)
        );
        assert!(s.rule(KIND_DOMAIN, "m.youtube.com").is_none());
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "m.youtube.com", Some("work"), true, NOW), Ok(()));
        // Removing the exception falls back to entertainment: that strengthens, so no confirmation.
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "m.youtube.com", None, false, NOW), Ok(()));
        // Removing the parent while a work exception exists changes nothing for the exception's host.
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "m.youtube.com", Some("work"), true, NOW), Ok(()));
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "youtube.com", None, false, NOW), Err(ErrorCode::NeedsConfirm));
        // Study lock uses the same effective tags.
        s.start_study(30, Some("x"), NOW).unwrap();
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "a.youtube.com", Some("work"), true, NOW), Err(ErrorCode::StudyLocked));
    }

    #[test]
    fn defaults_and_rules() {
        let s = store();
        assert_eq!(s.rule(KIND_EXE, crate::platform::EDGE_EXE).unwrap().tag, "ignore");
        assert_eq!(s.rules(KIND_DOMAIN).len(), 3);
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "youtube.com", Some("study"), false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.set_rule_tag(KIND_DOMAIN, "youtube.com", None, true, NOW), Ok(()));
        assert!(s.rule(KIND_DOMAIN, "youtube.com").is_none());
        assert_eq!(s.set_rule_tag(KIND_EXE, "steam.exe", Some("game"), false, NOW), Ok(()));
        assert_eq!(s.set_rule_delay(KIND_EXE, "steam.exe", Some(60), false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.set_rule_delay(KIND_EXE, "steam.exe", Some(10), false, NOW), Ok(()));
        assert_eq!(s.rule(KIND_EXE, "steam.exe").unwrap().delay_seconds, Some(10));
        assert_eq!(s.set_rule_tag(KIND_EXE, "steam.exe", Some("bogus"), true, NOW), Err(ErrorCode::Invalid));
    }

    #[test]
    fn warnings_escalate_and_decisions_apply() {
        let s = store();
        let (e1, p1) = s.record_warning("a", "steam.exe", "game", NOW);
        assert_eq!((p1.level, e1.lock_seconds), (0, 5));
        let (_, p2) = s.record_warning("b", "steam.exe", "game", NOW + MIN);
        assert_eq!(p2.level, 1);
        // Re-recording the same id returns the same event.
        let (again, _) = s.record_warning("a", "steam.exe", "game", NOW + 2 * MIN);
        assert_eq!(again.shown_at, NOW);
        assert_eq!(s.decide("a", Decision::Enter, Some(5), None, None, NOW + 1000), Err(ErrorCode::Locked));
        assert!(s.decide("a", Decision::Enter, Some(15), None, None, NOW + 6000).is_ok());
        let w = s.allow_windows();
        assert_eq!(
            w,
            vec![AllowWindow { object: "steam.exe".into(), expires_at: NOW + 6000 + 15 * MIN, heads_up_sent: false }]
        );
        assert_eq!(s.decide("a", Decision::Exit, None, None, None, NOW + 7000), Err(ErrorCode::AlreadyDecided));
        s.auto_exit("b", NOW + 70_000);
        assert_eq!(s.event("b").unwrap().decision.as_deref(), Some("exit"));
        assert_eq!(s.today_counts(NOW + 80_000), (2, 1));
        assert_eq!(s.decide("zzz", Decision::Exit, None, None, None, NOW), Err(ErrorCode::UnknownEvent));
    }

    #[test]
    fn budget_and_study_raise_the_level() {
        let s = store();
        s.add_usage("entertainment", 60.0 * 60.0, NOW);
        s.add_usage("game", 30.0 * 60.0, NOW);
        assert!((s.used_minutes(NOW) - 90.0).abs() < 1e-9);
        assert_eq!(s.record_warning("a", "x.exe", "entertainment", NOW).1.level, 3);

        let t = store();
        t.conn()
            .execute(
                "INSERT INTO study_sessions(id, source, start, \"end\", label, updated_at) VALUES('m', 'manual', ?1, ?2, 'Ôn bài', ?1)",
                params![NOW - MIN, NOW + 30 * MIN],
            )
            .unwrap();
        let st = t.study_status(NOW);
        assert!(st.active);
        assert_eq!(st.label.as_deref(), Some("Ôn bài"));
        assert_eq!(t.set_rule_tag(KIND_EXE, "a.exe", Some("game"), true, NOW), Err(ErrorCode::StudyLocked));
        // Adding an allowed link still works during study (with confirmation).
        let link = AllowEntry::Video { id: "abc".into() };
        assert_eq!(t.add_allow_url(&link, false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(t.add_allow_url(&link, true, NOW), Ok(()));
        assert_eq!(t.allow_entries(), vec![link]);
    }

    /// A rule window around NOW in local time, whatever the machine's time zone.
    fn rule_around_now(minutes_before: i64, minutes_after: i64) -> StudyRule {
        let local = (NOW + local_tz_offset(NOW) * MINUTE_MS).rem_euclid(DAY_MS) / MINUTE_MS;
        let hm = |m: i64| {
            let m = m.rem_euclid(24 * 60);
            format!("{:02}:{:02}", m / 60, m % 60)
        };
        StudyRule {
            id: String::new(),
            days: (1..=7).collect(),
            start: hm(local - minutes_before),
            end: hm(local + minutes_after),
            label: Some("Giờ tự học".into()),
            exceptions: vec![],
        }
    }

    #[test]
    fn manual_study_starts_and_ends_early_only_with_confirmation() {
        let s = store();
        assert_eq!(s.start_study(2, None, NOW), Err(ErrorCode::Invalid));
        assert_eq!(s.stop_study(true, NOW), Err(ErrorCode::Invalid));
        let session = s.start_study(25, Some("  Ôn Hệ điều hành "), NOW).unwrap();
        assert_eq!(session.end, NOW + 25 * MIN);
        let st = s.study_status(NOW + MIN);
        assert!(st.active);
        assert_eq!(st.label.as_deref(), Some("Ôn Hệ điều hành"));
        assert_eq!(st.ends_at, Some(NOW + 25 * MIN));
        assert_eq!(s.stop_study(false, NOW + 10 * MIN), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.stop_study(true, NOW + 10 * MIN), Ok(()));
        assert!(!s.study_status(NOW + 10 * MIN).active);
        let dirty: i64 = s
            .conn()
            .query_row(
                "SELECT dirty FROM study_sessions WHERE id = ?1 AND \"end\" = ?2",
                params![session.id, NOW + 10 * MIN],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(dirty, 1);
    }

    #[test]
    fn weekly_rules_lock_and_end_early_with_an_exception() {
        let s = store();
        // Adding is fine without confirmation; a bad rule is refused.
        assert_eq!(
            s.set_study_rule(&StudyRule { days: vec![], ..rule_around_now(30, 30) }, false, NOW),
            Err(ErrorCode::Invalid)
        );
        let rule = s.set_study_rule(&rule_around_now(30, 30), false, NOW).unwrap();
        assert!(!rule.id.is_empty());
        assert!(s.study_status(NOW).active);
        // While it runs, weakening is locked, widening is not.
        let shorter = StudyRule { end: rule_around_now(30, 10).end, ..rule.clone() };
        assert_eq!(s.set_study_rule(&shorter, true, NOW), Err(ErrorCode::StudyLocked));
        assert_eq!(s.delete_study_rule(&rule.id, true, NOW), Err(ErrorCode::StudyLocked));
        let longer = StudyRule { end: rule_around_now(30, 40).end, ..rule.clone() };
        assert!(s.set_study_rule(&longer, false, NOW).is_ok());
        // Ending early adds today's exception, so the window is skipped.
        assert_eq!(s.stop_study(false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.stop_study(true, NOW), Ok(()));
        assert!(!s.study_status(NOW).active);
        assert_eq!(s.study_rule(&rule.id).unwrap().exceptions.len(), 1);
        // Outside study, deleting needs the confirmation.
        assert_eq!(s.delete_study_rule(&rule.id, false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.delete_study_rule(&rule.id, true, NOW), Ok(()));
        assert!(s.study_rules().is_empty());
    }

    #[test]
    fn allow_entry_matching_mirrors_the_extension() {
        let v = AllowEntry::Video { id: "abc123".into() };
        let p = AllowEntry::Playlist { id: "PL1".into() };
        let f = AllowEntry::Prefix { value: "facebook.com/groups/lophoc".into() };
        assert!(v.matches("https://www.youtube.com/watch?v=abc123&t=1"));
        assert!(v.matches("https://youtu.be/abc123"));
        assert!(!v.matches("https://www.youtube.com/watch?v=abc1234"));
        assert!(!v.matches("https://www.youtube.com/shorts/abc123"));
        assert!(p.matches("https://www.youtube.com/watch?v=x&list=PL1"));
        assert!(!p.matches("https://www.youtube.com/results?list=PL1"));
        assert!(f.matches("https://www.facebook.com/groups/lophoc/posts/1"));
        assert!(f.matches("https://www.facebook.com/groups/lophoc"));
        assert!(!f.matches("https://www.facebook.com/groups/lophoc2"));
        assert_eq!(AllowEntry::from_pattern(&f.to_pattern()), Some(f));
        assert_eq!(serde_json::to_string(&v).unwrap(), r#"{"kind":"video","id":"abc123"}"#);
    }

    #[test]
    fn stats_per_day() {
        let s = store();
        s.record_warning("a", "x.exe", "game", NOW);
        s.decide("a", Decision::Exit, None, None, None, NOW + 4000).unwrap();
        s.record_warning("b", "x.exe", "game", NOW + MIN);
        s.decide("b", Decision::Enter, Some(5), None, None, NOW + MIN + 31_000).unwrap();
        s.add_usage("game", 600.0, NOW);
        let st = s.stats(NOW + 2 * MIN, 7);
        assert_eq!(st.len(), 7);
        let today = st.last().unwrap();
        assert_eq!((today.enter, today.exit, today.exit_count), (1, 1, 1));
        assert!((today.exit_seconds_sum - 4.0).abs() < 1e-9);
        assert!((today.minutes["game"] - 10.0).abs() < 1e-9);
        assert_eq!(st[0].enter + st[0].exit, 0);
        assert_eq!(today.study_warnings, 0);
        s.start_study(30, Some("x"), NOW + 3 * MIN).unwrap();
        s.record_warning("c", "x.exe", "game", NOW + 4 * MIN);
        assert_eq!(s.stats(NOW + 5 * MIN, 7).last().unwrap().study_warnings, 1);
    }

    #[test]
    fn abandoned_warnings_count_as_exits_but_not_in_the_seconds_average() {
        let s = store();
        s.record_warning("a", "x.exe", "game", NOW);
        s.decide("a", Decision::Exit, None, None, None, NOW + 4000).unwrap();
        s.record_warning("b", "x.exe", "game", NOW + MIN);
        let later = NOW + MIN + 13 * 3_600_000;
        s.close_abandoned(later, None);
        let e = s.event("b").unwrap();
        assert_eq!((e.decision.as_deref(), e.decided_at), (Some("exit"), None));
        // On the day of the warnings: two exits, but only one with a time (4 s), so the average is 4 s.
        let closed = s.stats(later, 7);
        let d = closed.iter().find(|d| d.exit > 0).unwrap();
        assert_eq!((d.exit, d.exit_count), (2, 1));
        assert!((d.exit_seconds_sum - 4.0).abs() < 1e-9);
    }

    #[test]
    fn settings_and_protection() {
        let s = store();
        let mut weaker = s.settings();
        weaker.budget_minutes = 120;
        assert_eq!(s.set_settings(&weaker, false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.set_settings(&weaker, true, NOW), Ok(()));
        assert_eq!(s.settings().budget_minutes, 120);
        assert_eq!(s.set_protection(false, false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.set_protection(false, true, NOW), Ok(()));
        assert!(!s.protection_enabled());
        assert_eq!(s.clear_log(true, NOW), Ok(()));
    }

    #[test]
    fn more_study_goes_after_the_planned_end_and_a_double_click_counts_once() {
        let s = store();
        let first = s.start_study(50, None, NOW).unwrap();
        assert_eq!(s.start_study(50, None, NOW + 200).unwrap().id, first.id);
        assert_eq!(s.start_study(25, None, NOW + 10 * MIN).unwrap().end, NOW + 75 * MIN);
        assert_eq!(s.study_status(NOW + 60 * MIN).ends_at, Some(NOW + 75 * MIN));
        assert_eq!(s.start_study(480, None, NOW + 11 * MIN).unwrap().end, NOW + 491 * MIN);
    }

    #[test]
    fn a_change_the_database_refuses_is_reported() {
        let s = store();
        s.conn.execute_batch("PRAGMA query_only=ON;").unwrap();
        assert_eq!(s.set_rule_tag(KIND_EXE, "steam.exe", Some("game"), false, NOW), Err(ErrorCode::Storage));
    }

    #[test]
    fn clearing_the_log_keeps_todays_electricity() {
        let s = store();
        let total = |now: i64| crate::dam::dam_state(&s, now).total_energy;
        s.record_warning("a", "steam.exe", "game", NOW);
        s.decide("a", Decision::Exit, None, None, None, NOW).unwrap();
        assert_eq!(total(NOW), 1);
        assert_eq!(s.clear_log(true, NOW), Ok(()));
        assert_eq!((total(NOW), total(NOW + DAY_MS)), (1, 1));
    }

    #[test]
    fn clearing_the_log_keeps_a_long_streak_and_waits_for_the_next_day_once_the_budget_is_used_up() {
        let s = store();
        let streak = |now: i64| crate::dam::dam_state(&s, now).streak;
        let start = day_key(NOW - 39 * DAY_MS, local_tz_offset(NOW));
        s.kv_set("firstDay", &start);
        s.kv_set("streakStart", &start);
        assert_eq!(streak(NOW), 40);
        assert_eq!(s.clear_log(true, NOW), Ok(()));
        assert_eq!(streak(NOW), 40);
        s.add_usage("game", 60.0 * 60.0 * 5.0, NOW);
        assert_eq!(streak(NOW), 0);
        assert_eq!(s.clear_log(true, NOW), Err(ErrorCode::BudgetOver));
        assert_eq!(streak(NOW), 0);
        assert_eq!(s.clear_log(true, NOW + DAY_MS), Ok(()));
    }

    #[test]
    fn running_visits_end_when_the_budget_is_used_up() {
        let s = store();
        s.set_allow_window("steam.exe", NOW + 10 * MIN);
        assert!(!s.end_visits_at_budget(NOW));
        s.add_usage("game", 90.0 * 60.0, NOW);
        assert!(s.end_visits_at_budget(NOW));
        assert_eq!(s.allow_windows()[0].expires_at, NOW);
        assert!(!s.end_visits_at_budget(NOW), "once");
    }

    #[test]
    fn clear_log_is_refused_during_study_but_works_outside() {
        let s = store();
        s.add_usage("game", 600.0, NOW);
        assert_eq!(s.clear_log(false, NOW), Err(ErrorCode::NeedsConfirm));
        s.start_study(30, Some("x"), NOW).unwrap();
        assert_eq!(s.clear_log(true, NOW + MIN), Err(ErrorCode::StudyLocked));
        assert_eq!(s.clear_log(false, NOW + MIN), Err(ErrorCode::StudyLocked));
        let rows = |s: &Store| s.conn.query_row("SELECT COUNT(*) FROM usage_daily", [], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!(rows(&s), 1);
        // The internal wipe (after deleting the server data) is not blocked.
        s.wipe_log();
        assert_eq!(rows(&s), 0);
        // After the session ends the user path works again.
        s.add_usage("game", 60.0, NOW + 2 * MIN);
        assert_eq!(s.clear_log(true, NOW + 31 * MIN), Ok(()));
        assert_eq!(rows(&s), 0);
    }

    fn risk(id: &str, start: &str, end: &str) -> RiskWindow {
        RiskWindow { id: id.into(), days: vec![1, 2, 3, 4, 5], start: start.into(), end: end.into() }
    }

    #[test]
    fn risk_windows_are_saved_checked_and_kept_by_settings_saves() {
        let s = store();
        let a = risk("a", "19:00", "21:00");
        // Adding is saved at once.
        assert_eq!(s.set_risk_windows(std::slice::from_ref(&a), false, NOW), Ok(()));
        assert_eq!(s.settings().risk_windows, vec![a.clone()]);
        // Widening is saved at once, and the other settings stay.
        let wider = risk("a", "18:00", "22:00");
        s.set_risk_windows(std::slice::from_ref(&wider), false, NOW).unwrap();
        assert_eq!(s.settings().budget_minutes, 90);
        // Removing or shortening needs the confirmation and leaves the list alone until given.
        assert_eq!(s.set_risk_windows(&[], false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.set_risk_windows(std::slice::from_ref(&a), false, NOW), Err(ErrorCode::NeedsConfirm));
        assert_eq!(s.settings().risk_windows, vec![wider.clone()]);
        assert_eq!(s.set_risk_windows(std::slice::from_ref(&a), true, NOW), Ok(()));
        // The friction settings page cannot change them, whatever it sends.
        let mut edited = s.settings();
        edited.risk_windows.clear();
        edited.budget_minutes = 60;
        s.set_settings(&edited, false, NOW).unwrap();
        assert_eq!((s.settings().budget_minutes, s.settings().risk_windows), (60, vec![a.clone()]));
        // Bad lists are refused as invalid.
        assert_eq!(s.set_risk_windows(&[risk("x", "08:00", "08:00")], true, NOW), Err(ErrorCode::Invalid));
        // The saved list is normalised and marked for sync.
        s.set_risk_windows(
            &[a.clone(), RiskWindow { id: "b".into(), days: vec![7, 6, 6], start: "7:05".into(), end: "9:00".into() }],
            false,
            NOW,
        )
        .unwrap();
        let saved = s.settings().risk_windows;
        assert_eq!((saved[1].days.clone(), saved[1].start.as_str()), (vec![6, 7], "07:05"));
        let dirty: i64 =
            s.conn().query_row("SELECT dirty FROM settings WHERE id = 'settings'", [], |r| r.get(0)).unwrap();
        assert_eq!(dirty, 1);
    }

    #[test]
    fn risk_windows_are_locked_during_study_when_they_weaken() {
        let s = store();
        let a = risk("a", "19:00", "21:00");
        s.set_risk_windows(std::slice::from_ref(&a), false, NOW).unwrap();
        s.start_study(30, Some("x"), NOW).unwrap();
        // Strengthening still works while studying; weakening is locked even when confirmed.
        s.set_risk_windows(&[a.clone(), risk("b", "07:00", "08:00")], false, NOW).unwrap();
        assert_eq!(s.set_risk_windows(std::slice::from_ref(&a), true, NOW), Err(ErrorCode::StudyLocked));
        assert_eq!(s.set_risk_windows(std::slice::from_ref(&a), false, NOW), Err(ErrorCode::StudyLocked));
        assert_eq!(s.settings().risk_windows.len(), 2);
    }

    #[test]
    fn warnings_in_a_risk_window_are_raised_and_flagged() {
        // NOW is Monday 20:00 local at offset 420.
        let s = store();
        s.set_risk_windows(&[risk("a", "19:00", "21:00")], false, NOW).unwrap();
        let (e, p) = s.record_warning_in("a", "steam.exe", "game", NOW, 420);
        assert_eq!((p.level, p.risk, e.level, e.lock_seconds), (1, true, 1, 10));
        // The same event asked for again (a reloaded web warning) keeps level and flag.
        let (_, again) = s.record_warning_in("a", "steam.exe", "game", NOW + MIN, 420);
        assert_eq!((again.level, again.risk), (1, true));
        // Another time zone puts the same instant outside the window.
        let (_, elsewhere) = s.record_warning_in("b", "steam.exe", "game", NOW + 2 * MIN, 0);
        assert!(!elsewhere.risk);
        // The decision check uses the raised level: 1 gives the normal options.
        assert!(s.decide("a", Decision::Enter, Some(15), None, None, NOW + 11_000).is_ok());
    }

    #[test]
    fn risk_overview_counts_the_last_28_days_and_suggests() {
        let s = store();
        // Seven warnings on Mondays at 22:00 local (offset 420), within the last 28 days, one Enter.
        let monday_22 = NOW + 2 * 60 * MIN;
        for i in 0..7 {
            let at = monday_22 - (i % 3) * 7 * DAY_MS;
            let id = format!("e{i}");
            s.conn()
                .execute(
                    "INSERT INTO intercept_events(id, device_id, object, tag, level, lock_seconds, n, shown_at, decision, dirty)
                     VALUES(?1, 'd', 'x.exe', 'game', 0, 5, 0, ?2, ?3, 0)",
                    params![id, at + i, if i == 0 { Some("enter") } else { Some("exit") }],
                )
                .unwrap();
        }
        // One more, too old for the heat map.
        s.conn()
            .execute(
                "INSERT INTO intercept_events(id, device_id, object, tag, level, lock_seconds, n, shown_at, dirty)
                 VALUES('old', 'd', 'x.exe', 'game', 0, 5, 0, ?1, 0)",
                [monday_22 - 29 * DAY_MS],
            )
            .unwrap();
        let o = s.risk_overview(monday_22 + 1000, 420);
        assert_eq!(o.cells.len(), 7);
        assert!(o.cells.iter().all(|r| r.len() == 24));
        assert_eq!(o.cells[0][22], RiskCell { opens: 7, enters: 1 });
        assert_eq!(o.cells.iter().flatten().map(|c| c.opens).sum::<i64>(), 7);
        let sug = o.suggestion.unwrap();
        assert_eq!(
            (sug.days, sug.start.as_str(), sug.end.as_str(), sug.opens, sug.enters),
            (vec![1, 2, 3, 4, 5], "21:00", "23:00", 7, 1)
        );
        assert!(o.windows.is_empty());
        // Once the suggested window exists, the overlapping block 22:00-24:00 (it also holds all seven opens)
        // touches it, so nothing is suggested.
        s.set_risk_windows(
            &[RiskWindow { id: "n".into(), days: vec![1, 2, 3, 4, 5], start: "21:00".into(), end: "23:00".into() }],
            false,
            NOW,
        )
        .unwrap();
        let again = s.risk_overview(monday_22 + 1000, 420);
        assert!(again.suggestion.is_none());
        assert_eq!(again.windows.len(), 1);
    }
}
