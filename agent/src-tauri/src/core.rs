//! Rust port of the shared core logic. Must give the same results as shared/test-vectors.

use crate::risk::{normalize_risk_window, RiskWindow, MAX_RISK_WINDOWS};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const MINUTE_MS: i64 = 60_000;
pub const HOUR_MS: i64 = 3_600_000;
pub const DAY_MS: i64 = 86_400_000;
pub const MAX_DELAY_SECONDS: i64 = 120;

pub const TAGS: [&str; 7] = ["entertainment", "game", "work", "study", "communication", "utility", "ignore"];

pub fn is_tag(value: &str) -> bool {
    TAGS.contains(&value)
}

/// Entertainment and game trigger the warning; game only differs by its default delay.
pub fn is_blocked_tag(tag: Option<&str>) -> bool {
    matches!(tag, Some("entertainment") | Some("game"))
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub lock_seconds: Vec<i64>,
    pub allow_options_normal: Vec<i64>,
    pub allow_options_restricted: Vec<i64>,
    pub budget_minutes: i64,
    pub tag_delays: HashMap<String, i64>,
    /// Weekly windows with one more friction level (docs 2.5). Not sent by the settings page: it only
    /// changes them through `set_risk_windows`.
    #[serde(default)]
    pub risk_windows: Vec<RiskWindow>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            lock_seconds: vec![5, 10, 20, 30],
            allow_options_normal: vec![5, 15, 30],
            allow_options_restricted: vec![5, 10],
            budget_minutes: 90,
            tag_delays: HashMap::from([("game".to_string(), 30)]),
            risk_windows: vec![],
        }
    }
}

impl Settings {
    /// Parses stored/synced JSON; anything missing or malformed falls back to the defaults.
    pub fn from_json(json: &str) -> Settings {
        let d = Settings::default();
        let v: serde_json::Value = match serde_json::from_str(json) {
            Ok(v) => v,
            Err(_) => return d,
        };
        let ints = |key: &str, len: Option<usize>| -> Option<Vec<i64>> {
            let arr = v.get(key)?.as_array()?;
            let list: Option<Vec<i64>> = arr.iter().map(|x| x.as_i64()).collect();
            let list = list?;
            if list.is_empty() || len.is_some_and(|l| l != list.len()) {
                None
            } else {
                Some(list)
            }
        };
        let delays = v
            .get("tagDelays")
            .and_then(|d| d.as_object())
            .map(|o| o.iter().filter_map(|(k, x)| x.as_i64().map(|n| (k.clone(), n))).collect::<HashMap<_, _>>());
        // A bad entry is dropped on its own, like a bad key; a missing or non-list key is an empty list.
        let risk_windows: Vec<RiskWindow> = v
            .get("riskWindows")
            .and_then(|r| r.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|w| serde_json::from_value::<RiskWindow>(w.clone()).ok())
                    .filter_map(|w| normalize_risk_window(&w))
                    .take(MAX_RISK_WINDOWS)
                    .collect()
            })
            .unwrap_or_default();
        Settings {
            lock_seconds: ints("lockSeconds", Some(4)).unwrap_or(d.lock_seconds),
            allow_options_normal: ints("allowOptionsNormal", None).unwrap_or(d.allow_options_normal),
            allow_options_restricted: ints("allowOptionsRestricted", None).unwrap_or(d.allow_options_restricted),
            budget_minutes: v.get("budgetMinutes").and_then(|x| x.as_i64()).unwrap_or(d.budget_minutes),
            tag_delays: delays.unwrap_or(d.tag_delays),
            risk_windows,
        }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(self).expect("settings serialize")
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LevelResult {
    pub level: i64,
    pub lock_seconds: i64,
    pub allow_options: Vec<i64>,
}

/// The level before the risk-hours raise: warnings in the previous hour, study mode and the daily budget.
pub fn base_level(n: i64, in_study: bool, over_budget: bool) -> i64 {
    if in_study || over_budget {
        3
    } else if n <= 0 {
        0
    } else if n <= 2 {
        1
    } else {
        2
    }
}

/// Friction level from warnings in the previous hour, study mode and the daily budget; one more (up to 3)
/// inside a risk window.
pub fn compute_level(n: i64, in_study: bool, over_budget: bool, s: &Settings, in_risk: bool) -> LevelResult {
    let base = base_level(n, in_study, over_budget);
    let level = if in_risk && base < 3 { base + 1 } else { base };
    let options = if level == 3 { &s.allow_options_restricted } else { &s.allow_options_normal };
    LevelResult { level, lock_seconds: s.lock_seconds[level as usize], allow_options: options.clone() }
}

/// The minutes Vào offers when `remaining` minutes of the daily budget are left (None: no budget). None left: no Vào.
pub fn within_budget(options: &[i64], remaining: Option<f64>) -> Vec<i64> {
    let Some(remaining) = remaining else { return options.to_vec() };
    if remaining <= 0.0 {
        return Vec::new();
    }
    let left = remaining.ceil() as i64;
    let fitting: Vec<i64> = options.iter().copied().filter(|m| *m <= left).collect();
    if fitting.is_empty() {
        vec![left]
    } else {
        fitting
    }
}

/// Whether a choice of `minutes` still holds; a minute may have gone since the wall offered it.
pub fn enter_fits(minutes: i64, options: &[i64], remaining: Option<f64>) -> bool {
    let Some(remaining) = remaining else { return options.contains(&minutes) };
    if remaining <= 0.0 || minutes < 1 || minutes > remaining.ceil() as i64 + 1 {
        return false;
    }
    options.contains(&minutes) || options.iter().min().is_some_and(|m| minutes < *m)
}

pub fn allow_options_for(s: &Settings, level: i64) -> &[i64] {
    if level == 3 {
        &s.allow_options_restricted
    } else {
        &s.allow_options_normal
    }
}

/// Number of timestamps t with now - 1h < t <= now.
pub fn recent_count(timestamps: &[i64], now: i64) -> i64 {
    timestamps.iter().filter(|&&t| t > now - HOUR_MS && t <= now).count() as i64
}

/// YYYY-MM-DD of a "local ms" value (epoch ms already shifted by the timezone offset).
pub fn format_local_date(local_ms: i64) -> String {
    let days = local_ms.div_euclid(DAY_MS);
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Days since 1970-01-01 to (year, month, day) in the proleptic Gregorian calendar.
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// ISO weekday (1 = Monday) of a local day number.
pub(crate) fn iso_weekday(days: i64) -> i64 {
    (days + 3).rem_euclid(7) + 1
}

/// The app's day starts at 04:00 local time so staying up past midnight does not reset the budget.
pub fn day_key(t: i64, tz_offset_minutes: i64) -> String {
    format_local_date(t + tz_offset_minutes * MINUTE_MS - 4 * HOUR_MS)
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Minutes east of UTC for the local timezone at instant t (Vietnam: 420).
pub fn local_tz_offset(t: i64) -> i64 {
    use chrono::{Local, Offset, TimeZone};
    match Local.timestamp_millis_opt(t) {
        chrono::LocalResult::Single(dt) | chrono::LocalResult::Ambiguous(dt, _) => {
            (dt.offset().fix().local_minus_utc() / 60) as i64
        }
        chrono::LocalResult::None => 0,
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetStatus {
    pub over: bool,
    pub remaining_minutes: Option<f64>,
}

/// A budget <= 0 means the daily budget is turned off.
pub fn budget_status(used_minutes: f64, budget_minutes: i64) -> BudgetStatus {
    if budget_minutes <= 0 {
        return BudgetStatus { over: false, remaining_minutes: None };
    }
    let b = budget_minutes as f64;
    BudgetStatus { over: used_minutes >= b, remaining_minutes: Some((b - used_minutes).max(0.0)) }
}

/// Per-app delay (even 0) overrides the tag default; result is clamped to 0..120 seconds.
pub fn effective_delay(app_delay: Option<i64>, tag: &str, tag_delays: &HashMap<String, i64>) -> i64 {
    app_delay.or_else(|| tag_delays.get(tag).copied()).unwrap_or(0).clamp(0, MAX_DELAY_SECONDS)
}

// ---- Domains -----------------------------------------------------------------

pub fn host_matches(host: &str, pattern: &str) -> bool {
    host == pattern
        || (host.len() > pattern.len()
            && host.ends_with(pattern)
            && host.as_bytes()[host.len() - pattern.len() - 1] == b'.')
}

/// The most specific (longest) pattern matching the host.
pub fn match_domain<'a, T>(host: &str, rules: &'a [(String, T)]) -> Option<&'a (String, T)> {
    let h = host.trim().trim_end_matches('.').to_lowercase();
    rules.iter().filter(|(p, _)| host_matches(&h, p)).max_by_key(|(p, _)| p.len())
}

// ---- Friction ------------------------------------------------------------------

pub const CONFIRM_PHRASE: &str = "tôi chọn giảm bảo vệ";

pub fn tag_change_weakens(old: Option<&str>, new: Option<&str>) -> bool {
    (is_blocked_tag(old) && !is_blocked_tag(new)) || (old == Some("entertainment") && new == Some("game"))
}

#[derive(Clone, Copy, Debug)]
pub enum NumberField {
    LockSeconds,
    BudgetMinutes,
    DelaySeconds,
}

pub fn number_change_weakens(field: NumberField, old: i64, new: i64) -> bool {
    match field {
        NumberField::LockSeconds => new < old,
        NumberField::BudgetMinutes => old > 0 && (new <= 0 || new > old),
        NumberField::DelaySeconds => new > old,
    }
}

// ---- Study -------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Session {
    pub id: String,
    pub start: i64,
    pub end: i64,
    pub label: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct StudyRule {
    pub id: String,
    pub days: Vec<i64>,
    pub start: String,
    pub end: String,
    pub label: Option<String>,
    pub exceptions: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyStatus {
    pub active: bool,
    pub source: Option<String>,
    pub label: Option<String>,
    pub ends_at: Option<i64>,
}

impl StudyStatus {
    pub fn none() -> Self {
        StudyStatus { active: false, source: None, label: None, ends_at: None }
    }
}

pub fn parse_hm(value: &str) -> Option<i64> {
    let (h, m) = value.trim().split_once(':')?;
    if h.is_empty() || h.len() > 2 || m.len() != 2 || !h.chars().chain(m.chars()).all(|c| c.is_ascii_digit()) {
        return None;
    }
    let (h, m): (i64, i64) = (h.parse().ok()?, m.parse().ok()?);
    if h > 23 || m > 59 {
        return None;
    }
    Some(h * 60 + m)
}

/// Occurrences of a rule that start on the local day of `now` or the day before (overnight windows).
pub fn rule_occurrences(rule: &StudyRule, now: i64, tz: i64) -> Vec<Session> {
    let (Some(start), Some(end)) = (parse_hm(&rule.start), parse_hm(&rule.end)) else {
        return vec![];
    };
    let offset = tz * MINUTE_MS;
    let today = (now + offset).div_euclid(DAY_MS);
    let mut out = vec![];
    for day in [today - 1, today] {
        let day_local = day * DAY_MS;
        if !rule.days.contains(&iso_weekday(day)) || rule.exceptions.contains(&format_local_date(day_local)) {
            continue;
        }
        let s = day_local + start * MINUTE_MS;
        let e = if end > start { day_local + end * MINUTE_MS } else { day_local + DAY_MS + end * MINUTE_MS };
        out.push(Session { id: rule.id.clone(), start: s - offset, end: e - offset, label: rule.label.clone() });
    }
    out
}

fn pick_active(sessions: &[Session], now: i64) -> Option<&Session> {
    let mut best: Option<&Session> = None;
    for s in sessions {
        if s.start <= now && now < s.end && best.is_none_or(|b| s.end > b.end) {
            best = Some(s);
        }
    }
    best
}

/// Anything that can say "these are study sessions": manual sessions, the weekly rules, and later
/// TaskFlow. Adding a source means writing one of these; the blocking side does not change.
pub trait StudySessionSource {
    /// "manual", "taskflow" or "rule".
    fn kind(&self) -> &'static str;
    fn sessions(&self, now: i64, tz: i64) -> Vec<Session>;
}

pub struct SessionList<'a>(pub &'static str, pub &'a [Session]);

impl StudySessionSource for SessionList<'_> {
    fn kind(&self) -> &'static str {
        self.0
    }
    fn sessions(&self, _now: i64, _tz: i64) -> Vec<Session> {
        self.1.to_vec()
    }
}

pub struct RuleSource<'a>(pub &'a [StudyRule]);

impl StudySessionSource for RuleSource<'_> {
    fn kind(&self) -> &'static str {
        "rule"
    }
    fn sessions(&self, now: i64, tz: i64) -> Vec<Session> {
        self.0.iter().flat_map(|r| rule_occurrences(r, now, tz)).collect()
    }
}

/// Studying when any source has a session running; the label comes from manual, then TaskFlow, then rules.
pub fn resolve_sources(now: i64, tz: i64, sources: &[&dyn StudySessionSource]) -> StudyStatus {
    for (kind, default_label) in [("manual", "Phiên học"), ("taskflow", "Phiên TaskFlow"), ("rule", "Khung giờ học")]
    {
        let sessions: Vec<Session> =
            sources.iter().filter(|s| s.kind() == kind).flat_map(|s| s.sessions(now, tz)).collect();
        if let Some(s) = pick_active(&sessions, now) {
            let label = s.label.clone().filter(|l| !l.is_empty()).unwrap_or_else(|| default_label.to_string());
            return StudyStatus { active: true, source: Some(kind.into()), label: Some(label), ends_at: Some(s.end) };
        }
    }
    StudyStatus::none()
}

/// Combines study sources with priority manual > taskflow > rule.
pub fn resolve_study(now: i64, tz: i64, manual: &[Session], rules: &[StudyRule], external: &[Session]) -> StudyStatus {
    resolve_sources(now, tz, &[&SessionList("manual", manual), &SessionList("taskflow", external), &RuleSource(rules)])
}

/// A rule window that is running, with the local date it started on (the exception that skips it).
#[derive(Clone, Debug, PartialEq)]
pub struct RuleOccurrence {
    pub rule_id: String,
    pub date: String,
}

/// Rule windows running at `now`, in rule order. Ending study early adds these as exceptions.
pub fn active_rule_occurrences(rules: &[StudyRule], now: i64, tz: i64) -> Vec<RuleOccurrence> {
    let offset = tz * MINUTE_MS;
    rules
        .iter()
        .flat_map(|rule| {
            rule_occurrences(rule, now, tz).into_iter().filter(|s| s.start <= now && now < s.end).map(|s| {
                RuleOccurrence {
                    rule_id: rule.id.clone(),
                    date: format_local_date((s.start + offset).div_euclid(DAY_MS) * DAY_MS),
                }
            })
        })
        .collect()
}

/// Start and end in minutes after the start day's midnight; an end at or before the start is next day.
fn window_minutes(rule: &StudyRule) -> Option<(i64, i64)> {
    let (start, end) = (parse_hm(&rule.start)?, parse_hm(&rule.end)?);
    Some((start, if end > start { end } else { end + 24 * 60 }))
}

/// Editing a weekly rule. Weakens: removing it, dropping days, a shorter window, or skipping today or a
/// session that is running. Adding a rule, more days, a longer window or skipping a later date does not.
pub fn study_rule_change_weakens(old: Option<&StudyRule>, new: Option<&StudyRule>, now: i64, tz: i64) -> bool {
    let Some(old) = old else { return false };
    let Some(new) = new else { return true };
    if old.days.iter().any(|d| !new.days.contains(d)) {
        return true;
    }
    if let Some((os, oe)) = window_minutes(old) {
        match window_minutes(new) {
            Some((ns, ne)) if ns <= os && ne >= oe => {}
            _ => return true,
        }
    }
    let mut protected: Vec<String> =
        active_rule_occurrences(std::slice::from_ref(old), now, tz).into_iter().map(|o| o.date).collect();
    protected.push(format_local_date((now + tz * MINUTE_MS).div_euclid(DAY_MS) * DAY_MS));
    new.exceptions.iter().any(|d| !old.exceptions.contains(d) && protected.contains(d))
}

pub const STUDY_LABEL_MAX: usize = 60;
pub const MANUAL_STUDY_MINUTES: [i64; 3] = [25, 50, 90];

fn is_date(d: &str) -> bool {
    let b = d.as_bytes();
    b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
}

/// Cleans a rule typed by the user; None when it cannot be a rule (no day, bad time, empty window).
pub fn normalize_study_rule(rule: &StudyRule) -> Option<StudyRule> {
    let mut days: Vec<i64> = rule.days.iter().copied().filter(|d| (1..=7).contains(d)).collect();
    days.sort_unstable();
    days.dedup();
    let (start, end) = (parse_hm(&rule.start)?, parse_hm(&rule.end)?);
    if days.is_empty() || start == end {
        return None;
    }
    let hm = |m: i64| format!("{:02}:{:02}", m / 60, m % 60);
    let label: String = rule.label.clone().unwrap_or_default().trim().chars().take(STUDY_LABEL_MAX).collect();
    let mut exceptions: Vec<String> = rule.exceptions.iter().filter(|d| is_date(d)).cloned().collect();
    exceptions.sort();
    exceptions.dedup();
    Some(StudyRule {
        id: rule.id.clone(),
        days,
        start: hm(start),
        end: hm(end),
        label: (!label.is_empty()).then_some(label),
        exceptions,
    })
}

// ---- Warning delay -------------------------------------------------------------

/// Tracks how long each program has been in front during its current "open" (FR10). An open
/// ends when the process exits; switching away pauses the count. Once a warning has been shown
/// for an open, coming back shows it again at once.
#[derive(Default)]
pub struct OpenTracker {
    states: HashMap<u32, OpenState>,
}

struct OpenState {
    accumulated_ms: i64,
    entered_at: Option<i64>,
    warned: bool,
}

impl OpenTracker {
    pub fn enter(&mut self, pid: u32, now: i64) {
        let st = self.states.entry(pid).or_insert(OpenState { accumulated_ms: 0, entered_at: None, warned: false });
        if st.entered_at.is_none() {
            st.entered_at = Some(now);
        }
    }

    pub fn leave(&mut self, pid: u32, now: i64) {
        if let Some(st) = self.states.get_mut(&pid) {
            if let Some(at) = st.entered_at.take() {
                st.accumulated_ms += (now - at).max(0);
            }
        }
    }

    pub fn forget(&mut self, pid: u32) {
        self.states.remove(&pid);
    }

    /// The clock was set back: nothing was entered in the future.
    pub fn clock_is(&mut self, now: i64) {
        for st in self.states.values_mut() {
            st.entered_at = st.entered_at.map(|at| at.min(now));
        }
    }

    pub fn known_pids(&self) -> Vec<u32> {
        self.states.keys().copied().collect()
    }

    pub fn mark_warned(&mut self, pid: u32) {
        if let Some(st) = self.states.get_mut(&pid) {
            st.warned = true;
        }
    }

    pub fn is_due(&self, pid: u32, now: i64, delay_ms: i64) -> bool {
        match self.states.get(&pid) {
            None => false,
            Some(st) => st.warned || st.accumulated_ms + st.entered_at.map_or(0, |at| now - at) >= delay_ms,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn load(name: &str) -> Value {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../shared/test-vectors").join(name);
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    fn ints(v: &Value) -> Vec<i64> {
        v.as_array().unwrap().iter().map(|x| x.as_i64().unwrap()).collect()
    }

    fn strings(v: &Value) -> Vec<String> {
        v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect()
    }

    fn opt_str(v: &Value) -> Option<String> {
        v.as_str().map(String::from)
    }

    fn settings_of(v: &Value) -> Settings {
        Settings {
            lock_seconds: ints(&v["lockSeconds"]),
            allow_options_normal: ints(&v["allowOptionsNormal"]),
            allow_options_restricted: ints(&v["allowOptionsRestricted"]),
            ..Settings::default()
        }
    }

    #[test]
    fn level_vectors() {
        let v = load("level.json");
        for c in v["cases"].as_array().unwrap() {
            let s = settings_of(if c.get("settings").is_some() { &c["settings"] } else { &v["defaultSettings"] });
            let i = &c["input"];
            let r = compute_level(
                i["n"].as_i64().unwrap(),
                i["inStudy"].as_bool().unwrap(),
                i["overBudget"].as_bool().unwrap(),
                &s,
                i["inRisk"].as_bool().unwrap_or(false),
            );
            let e = &c["expected"];
            let expected = LevelResult {
                level: e["level"].as_i64().unwrap(),
                lock_seconds: e["lockSeconds"].as_i64().unwrap(),
                allow_options: ints(&e["allowOptions"]),
            };
            assert_eq!(r, expected, "{}", c["name"]);
        }
    }

    #[test]
    fn recent_count_vectors() {
        for c in load("recent-count.json")["cases"].as_array().unwrap() {
            assert_eq!(
                recent_count(&ints(&c["timestamps"]), c["now"].as_i64().unwrap()),
                c["expected"].as_i64().unwrap(),
                "{}",
                c["name"]
            );
        }
    }

    #[test]
    fn day_key_vectors() {
        for c in load("day-key.json")["cases"].as_array().unwrap() {
            assert_eq!(
                day_key(c["t"].as_i64().unwrap(), c["tzOffsetMinutes"].as_i64().unwrap()),
                c["expected"].as_str().unwrap(),
                "{}",
                c["name"]
            );
        }
    }

    #[test]
    fn within_budget_vectors() {
        for c in load("within-budget.json")["cases"].as_array().unwrap() {
            let (options, remaining) = (ints(&c["options"]), c["remaining"].as_f64());
            assert_eq!(within_budget(&options, remaining), ints(&c["offered"]), "{}", c["name"]);
            for m in ints(&c["fits"]) {
                assert!(enter_fits(m, &options, remaining), "{}: {m}", c["name"]);
            }
            for m in ints(&c["refused"]) {
                assert!(!enter_fits(m, &options, remaining), "{}: {m}", c["name"]);
            }
        }
    }

    #[test]
    fn budget_vectors() {
        for c in load("budget.json")["cases"].as_array().unwrap() {
            let e = &c["expected"];
            let expected =
                BudgetStatus { over: e["over"].as_bool().unwrap(), remaining_minutes: e["remainingMinutes"].as_f64() };
            assert_eq!(
                budget_status(c["usedMinutes"].as_f64().unwrap(), c["budgetMinutes"].as_i64().unwrap()),
                expected,
                "{}",
                c["name"]
            );
        }
    }

    #[test]
    fn delay_vectors() {
        for c in load("delay.json")["cases"].as_array().unwrap() {
            let delays: HashMap<String, i64> =
                c["tagDelays"].as_object().unwrap().iter().map(|(k, v)| (k.clone(), v.as_i64().unwrap())).collect();
            assert_eq!(
                effective_delay(c["appDelaySeconds"].as_i64(), c["tag"].as_str().unwrap(), &delays),
                c["expected"].as_i64().unwrap(),
                "{}",
                c["name"]
            );
        }
    }

    #[test]
    fn call_url_vectors() {
        for c in load("call-url.json")["cases"].as_array().unwrap() {
            let url = c["url"].as_str().unwrap();
            assert_eq!(crate::db::is_call_url(url), c["expected"].as_bool().unwrap(), "{url}");
        }
    }

    #[test]
    fn domain_vectors() {
        let v = load("domain.json");
        let rules: Vec<(String, String)> = v["rules"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| (r["pattern"].as_str().unwrap().to_string(), r["tag"].as_str().unwrap().to_string()))
            .collect();
        for c in v["cases"].as_array().unwrap() {
            let got = match_domain(c["host"].as_str().unwrap(), &rules).map(|(_, t)| t.clone());
            assert_eq!(got, opt_str(&c["expected"]), "{}", c["host"]);
        }
    }

    #[test]
    fn friction_vectors() {
        let v = load("friction.json");
        for c in v["tagCases"].as_array().unwrap() {
            let weakens = tag_change_weakens(c["old"].as_str(), c["new"].as_str());
            assert_eq!(weakens, c["expected"] == "weaken", "{} -> {}", c["old"], c["new"]);
        }
        for c in v["numberCases"].as_array().unwrap() {
            let field = match c["field"].as_str().unwrap() {
                "lockSeconds" => NumberField::LockSeconds,
                "budgetMinutes" => NumberField::BudgetMinutes,
                _ => NumberField::DelaySeconds,
            };
            let weakens = number_change_weakens(field, c["old"].as_i64().unwrap(), c["new"].as_i64().unwrap());
            assert_eq!(weakens, c["expected"] == "weaken", "{} {} -> {}", c["field"], c["old"], c["new"]);
        }
    }

    #[test]
    fn study_vectors() {
        let v = load("study.json");
        let rule = |k: &str| {
            let r = &v["rules"][k];
            StudyRule {
                id: r["id"].as_str().unwrap().into(),
                days: ints(&r["days"]),
                start: r["start"].as_str().unwrap().into(),
                end: r["end"].as_str().unwrap().into(),
                label: opt_str(&r["label"]),
                exceptions: strings(&r["exceptions"]),
            }
        };
        let session = |k: &str| {
            let s = &v["sessions"][k];
            Session {
                id: s["id"].as_str().unwrap().into(),
                start: s["start"].as_i64().unwrap(),
                end: s["end"].as_i64().unwrap(),
                label: opt_str(&s["label"]),
            }
        };
        for c in v["cases"].as_array().unwrap() {
            let manual: Vec<Session> = strings(&c["manual"]).iter().map(|k| session(k)).collect();
            let external: Vec<Session> = strings(&c["external"]).iter().map(|k| session(k)).collect();
            let rules: Vec<StudyRule> = strings(&c["rules"]).iter().map(|k| rule(k)).collect();
            let got = resolve_study(
                c["now"].as_i64().unwrap(),
                c["tzOffsetMinutes"].as_i64().unwrap(),
                &manual,
                &rules,
                &external,
            );
            let e = &c["expected"];
            let expected = StudyStatus {
                active: e["active"].as_bool().unwrap(),
                source: opt_str(&e["source"]),
                label: opt_str(&e["label"]),
                ends_at: e["endsAt"].as_i64(),
            };
            assert_eq!(got, expected, "{}", c["name"]);
        }
    }

    #[test]
    fn study_change_vectors() {
        let v = load("study-change.json");
        let rule = |k: &str| {
            let r = &v["rules"][k];
            StudyRule {
                id: r["id"].as_str().unwrap().into(),
                days: ints(&r["days"]),
                start: r["start"].as_str().unwrap().into(),
                end: r["end"].as_str().unwrap().into(),
                label: opt_str(&r["label"]),
                exceptions: strings(&r["exceptions"]),
            }
        };
        for c in v["changeCases"].as_array().unwrap() {
            let old = c["old"].as_str().map(rule);
            let new = c["new"].as_str().map(rule);
            let now = c["now"].as_i64().unwrap();
            let tz = c["tzOffsetMinutes"].as_i64().unwrap();
            let weakens = study_rule_change_weakens(old.as_ref(), new.as_ref(), now, tz);
            assert_eq!(weakens, c["expected"] == "weaken", "{}", c["name"]);
        }
        for c in v["activeCases"].as_array().unwrap() {
            let rules: Vec<StudyRule> = strings(&c["rules"]).iter().map(|k| rule(k)).collect();
            let got =
                active_rule_occurrences(&rules, c["now"].as_i64().unwrap(), c["tzOffsetMinutes"].as_i64().unwrap());
            let expected: Vec<RuleOccurrence> = c["expected"]
                .as_array()
                .unwrap()
                .iter()
                .map(|o| RuleOccurrence {
                    rule_id: o["ruleId"].as_str().unwrap().into(),
                    date: o["date"].as_str().unwrap().into(),
                })
                .collect();
            assert_eq!(got, expected, "{}", c["name"]);
        }
    }

    #[test]
    fn study_rules_are_normalized() {
        let raw = StudyRule {
            id: "r".into(),
            days: vec![5, 1, 9, 1],
            start: "7:05".into(),
            end: "9:00".into(),
            label: Some("  Ôn thi  ".into()),
            exceptions: vec!["2026-10-14".into(), "x".into(), "2026-10-14".into()],
        };
        let r = normalize_study_rule(&raw).unwrap();
        assert_eq!(r.days, vec![1, 5]);
        assert_eq!((r.start.as_str(), r.end.as_str()), ("07:05", "09:00"));
        assert_eq!(r.label.as_deref(), Some("Ôn thi"));
        assert_eq!(r.exceptions, vec!["2026-10-14".to_string()]);
        assert!(normalize_study_rule(&StudyRule { days: vec![], ..raw.clone() }).is_none());
        assert!(normalize_study_rule(&StudyRule { end: "7:05".into(), ..raw }).is_none());
    }

    #[test]
    fn settings_json_round_trip_and_repair() {
        let s = Settings { budget_minutes: 120, ..Settings::default() };
        assert_eq!(Settings::from_json(&s.to_json()), s);
        assert_eq!(Settings::from_json("nope"), Settings::default());
        assert_eq!(Settings::from_json(r#"{"lockSeconds":[1,2]}"#).lock_seconds, vec![5, 10, 20, 30]);
    }

    fn risk(id: &str, start: &str, end: &str) -> RiskWindow {
        RiskWindow { id: id.into(), days: vec![1, 2, 3, 4, 5], start: start.into(), end: end.into() }
    }

    #[test]
    fn risk_windows_round_trip_through_the_settings_json() {
        let s = Settings {
            risk_windows: vec![risk("a", "22:00", "00:00"), risk("b", "07:00", "08:30")],
            ..Settings::default()
        };
        let json = s.to_json();
        assert!(
            json.contains(r#""riskWindows":[{"id":"a","days":[1,2,3,4,5],"start":"22:00","end":"00:00"}"#),
            "{json}"
        );
        assert_eq!(Settings::from_json(&json), s);
        // The synced document is the same JSON as an object.
        let value: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(value["riskWindows"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn risk_windows_missing_or_bad_entries_do_not_touch_other_settings() {
        // No key, or a key that is not a list: empty list, everything else as stored.
        assert_eq!(Settings::from_json(r#"{"budgetMinutes":45}"#).risk_windows, vec![]);
        let s = Settings::from_json(r#"{"budgetMinutes":45,"riskWindows":"nope"}"#);
        assert_eq!((s.budget_minutes, s.risk_windows.len()), (45, 0));
        // Bad entries are dropped one by one; good ones are normalised and kept.
        let s = Settings::from_json(
            r#"{"budgetMinutes":45,"riskWindows":[
                {"id":"ok","days":[3,1,1,9],"start":"7:05","end":"9:00"},
                {"id":"nodays","days":[],"start":"07:00","end":"08:00"},
                {"id":"same","days":[1],"start":"07:00","end":"07:00"},
                {"id":"badtime","days":[1],"start":"25:00","end":"08:00"},
                {"id":"badtype","days":"x","start":"07:00","end":"08:00"},
                {"days":[1],"start":"07:00","end":"08:00"},
                7]}"#,
        );
        assert_eq!(s.budget_minutes, 45);
        assert_eq!(
            s.risk_windows,
            vec![RiskWindow { id: "ok".into(), days: vec![1, 3], start: "07:05".into(), end: "09:00".into() }]
        );
        // More than twelve: the first twelve.
        let many: Vec<String> =
            (0..15).map(|i| format!(r#"{{"id":"w{i}","days":[1],"start":"08:00","end":"09:00"}}"#)).collect();
        let s = Settings::from_json(&format!(r#"{{"riskWindows":[{}]}}"#, many.join(",")));
        assert_eq!(s.risk_windows.len(), 12);
        assert_eq!(s.risk_windows[11].id, "w11");
    }

    #[test]
    fn settings_without_risk_windows_still_deserialize_from_the_settings_page() {
        // The settings page sends the camelCase object it got from get_settings, possibly without the key.
        let json = r#"{"lockSeconds":[5,10,20,30],"allowOptionsNormal":[5],"allowOptionsRestricted":[5],"budgetMinutes":9,"tagDelays":{}}"#;
        let s: Settings = serde_json::from_str(json).unwrap();
        assert!(s.risk_windows.is_empty());
    }

    #[test]
    fn open_tracker_counts_only_in_front() {
        let mut t = OpenTracker::default();
        t.enter(7, 0);
        assert!(!t.is_due(7, 20_000, 30_000));
        t.leave(7, 20_000);
        t.enter(7, 140_000);
        assert!(!t.is_due(7, 145_000, 30_000));
        assert!(t.is_due(7, 150_000, 30_000));
        t.mark_warned(7);
        t.leave(7, 151_000);
        t.enter(7, 200_000);
        assert!(t.is_due(7, 200_000, 30_000));
        t.forget(7);
        assert!(!t.is_due(7, 200_000, 0));
        // The clock goes back an hour after the program came to the front.
        t.enter(7, 5_000_000);
        t.clock_is(1_400_000);
        assert!(t.is_due(7, 1_400_000, 0));
        assert!(t.is_due(7, 1_430_000, 30_000));
    }

    #[test]
    fn civil_dates() {
        assert_eq!(format_local_date(0), "1970-01-01");
        assert_eq!(format_local_date(-DAY_MS), "1969-12-31");
        assert_eq!(format_local_date(951_782_400_000), "2000-02-29");
        assert_eq!(iso_weekday(0), 4); // 1970-01-01 was a Thursday
    }
}
