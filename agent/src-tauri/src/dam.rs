//! "Điện", ranks, days in a row, badges: what the dam scenes show. Pure rules, the same numbers as the phone's
//! logic/Energy.kt and the extension's ui/dam/energy.ts, plus the figures the main window asks for.

use crate::db::{DayStat, Store};
use crate::state::budget_view;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Exits beyond this many a day earn nothing, so opening a program only to leave it does not pay.
const EXITS_COUNTED: i64 = 12;
const ALTERNATIVES_COUNTED: i64 = 6;
const KWH_EXIT: i64 = 1;
const KWH_ALTERNATIVE: i64 = 2;
const KWH_STUDY: i64 = 3;
const STUDY_BLOCK_MINUTES: f64 = 25.0;
const KEPT_DAYS: i64 = 30;
const DAY_MS: i64 = 86_400_000;

pub fn energy_of(exits: i64, alternatives: i64, study_minutes: f64) -> i64 {
    exits.min(EXITS_COUNTED) * KWH_EXIT
        + alternatives.min(ALTERNATIVES_COUNTED) * KWH_ALTERNATIVE
        + (study_minutes / STUDY_BLOCK_MINUTES) as i64 * KWH_STUDY
}

const RANKS: [(&str, i64); 5] =
    [("Đập đất", 0), ("Đập đá", 50), ("Đập bê tông", 200), ("Đập vòm", 500), ("Nhà máy thủy điện", 1000)];

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rank {
    pub title: &'static str,
    pub from: i64,
    pub next_title: Option<&'static str>,
    pub next_from: Option<i64>,
}

pub fn rank_of(total: i64) -> Rank {
    let i = RANKS.iter().rposition(|(_, from)| total >= *from).unwrap_or(0);
    let next = RANKS.get(i + 1);
    Rank { title: RANKS[i].0, from: RANKS[i].1, next_title: next.map(|n| n.0), next_from: next.map(|n| n.1) }
}

/// Energy of the closed days so far, kept because the log itself only goes back 30 days.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ledger {
    pub total: i64,
    pub last_day: String,
}

/// Adds the days after the ledger's last one and before `today`; the running day is counted live on top.
pub fn close_days(ledger: &Ledger, days: &[(String, i64)], today: &str) -> Ledger {
    let mut out = ledger.clone();
    for (day, kwh) in days {
        if day.as_str() > ledger.last_day.as_str() && day.as_str() < today {
            out.total += kwh;
            if *day > out.last_day {
                out.last_day.clone_from(day);
            }
        }
    }
    out
}

fn entertainment(d: &DayStat) -> f64 {
    d.minutes.get("entertainment").unwrap_or(&0.0) + d.minutes.get("game").unwrap_or(&0.0)
}

/// Days in a row, up to and including the last of `stats`, on which entertainment stayed within the budget.
/// `stats` has one row per day, oldest first; days before `first_day` do not count. A streak that fills all of
/// `stats` goes on back to `saved_start`, the day it was known to begin.
pub fn streak(stats: &[DayStat], first_day: &str, budget_minutes: i64, saved_start: Option<&str>) -> i64 {
    if budget_minutes <= 0 {
        return 0;
    }
    let kept = stats
        .iter()
        .rev()
        .take_while(|d| d.day.as_str() >= first_day && entertainment(d) <= budget_minutes as f64)
        .count();
    let earlier = match (stats.first(), saved_start) {
        (Some(oldest), Some(start)) if kept == stats.len() => days_between(start.max(first_day), &oldest.day).max(0),
        _ => 0,
    };
    kept as i64 + earlier
}

fn days_between(from: &str, to: &str) -> i64 {
    match (from.parse::<chrono::NaiveDate>(), to.parse::<chrono::NaiveDate>()) {
        (Ok(a), Ok(b)) => (b - a).num_days(),
        _ => 0,
    }
}

fn day_before(day: &str, count: i64) -> String {
    day.parse::<chrono::NaiveDate>().map_or_else(|_| day.to_string(), |d| (d - chrono::Duration::days(count)).to_string())
}

/// Before the log is wiped: the streak and the electricity stay, and the days wiped do not become clean ones.
pub fn keep_earned(store: &Store, now: i64) {
    let state = dam_state(store, now);
    let today = state.week.last().map(|d| d.day.clone()).unwrap_or_default();
    // A day already over the budget does not count either: with its minutes gone, counting starts tomorrow.
    let over = state.budget_minutes > 0 && state.streak == 0;
    let start = day_before(&today, if over { -1 } else { (state.streak - 1).max(0) });
    store.kv_set("firstDay", &start);
    store.kv_set("streakStart", if state.streak > 0 { &start } else { "" });
    // What today's warnings earned stays earned (study is not wiped). `dam_state` has just closed the days before.
    let mut ledger: Ledger = store.kv_get("energyLedger").and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default();
    if let Some(d) = store.stats(now, 1).last().filter(|d| ledger.last_day < d.day) {
        ledger.total += energy_of(d.exit, d.alternative, 0.0);
        store.kv_set("energyLedger", &serde_json::to_string(&ledger).expect("ledger serialize"));
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub object: String,
    pub name: String,
    pub opens: i64,
    pub exits: i64,
}

pub fn opened_most(events: impl Iterator<Item = (String, Option<String>)>, limit: usize) -> Vec<Opened> {
    let mut by: BTreeMap<String, (i64, i64)> = BTreeMap::new();
    for (object, decision) in events {
        let e = by.entry(object).or_default();
        e.0 += 1;
        if matches!(decision.as_deref(), Some("exit" | "alternative")) {
            e.1 += 1;
        }
    }
    let mut list: Vec<Opened> =
        by.into_iter().map(|(object, (opens, exits))| Opened { name: object.clone(), object, opens, exits }).collect();
    // Stable: equal counts stay in name order.
    list.sort_by_key(|o| std::cmp::Reverse(o.opens));
    list.truncate(limit);
    list
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Badge {
    pub id: &'static str,
    pub title: &'static str,
    pub detail: &'static str,
    pub have: i64,
    pub need: i64,
}

pub fn badges(total: i64, best_streak: i64, exits: i64, alternatives: i64, study_minutes: i64) -> Vec<Badge> {
    let b = |id, title, detail, have, need| Badge { id, title, detail, have, need };
    vec![
        b("first", "Viên đá đầu tiên", "Thoát lần đầu", exits, 1),
        b("exit50", "Tường vững", "Thoát 50 lần trong 4 tuần", exits, 50),
        b("alt10", "Chân tay vận động", "Làm việc khác 10 lần trong 4 tuần", alternatives, 10),
        b("streak3", "Ba ngày không tràn", "3 ngày liền trong ngân sách", best_streak, 3),
        b("streak7", "Một tuần giữ đập", "7 ngày liền trong ngân sách", best_streak, 7),
        b("streak30", "Đập trăm năm", "30 ngày liền trong ngân sách", best_streak, 30),
        b("study300", "Tuabin chạy đều", "Học 5 giờ trong 4 tuần", study_minutes, 300),
        b("plant", "Hòa lưới điện quốc gia", "Đạt Nhà máy thủy điện", total, 1000),
    ]
}

/// Minutes per day of sessions, overlaps counted once. `day_of` names the day of an instant.
fn session_minutes(mut sessions: Vec<(i64, i64)>, now: i64, day_of: impl Fn(i64) -> String) -> BTreeMap<String, f64> {
    sessions.sort_unstable();
    let mut out = BTreeMap::new();
    let mut covered = 0;
    for (start, end) in sessions {
        let (from, to) = (start.max(covered), end.min(now));
        if to > from {
            *out.entry(day_of(from)).or_insert(0.0) += (to - from) as f64 / 60_000.0;
            covered = to;
        }
    }
    out
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayMinutes {
    pub day: String,
    pub minutes: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DamState {
    pub used_minutes: f64,
    pub budget_minutes: i64,
    pub energy_today: i64,
    pub total_energy: i64,
    pub streak: i64,
    pub best_streak: i64,
    pub exits28: i64,
    pub alternatives28: i64,
    pub study_minutes28: i64,
    pub week: Vec<DayMinutes>,
    pub first_day: String,
    pub study_started_at: Option<i64>,
    pub rank: Rank,
    pub badges: Vec<Badge>,
}

/// Everything the dam shows. Also closes the energy books of past days.
pub fn dam_state(store: &Store, now: i64) -> DamState {
    let tz = crate::core::local_tz_offset(now);
    let days = store.stats(now, KEPT_DAYS);
    let today = days.last().map(|d| d.day.clone()).unwrap_or_default();
    let sessions = store.sessions("manual", now - KEPT_DAYS * DAY_MS);
    let study = session_minutes(sessions.iter().map(|s| (s.start, s.end)).collect(), now, |t| crate::core::day_key(t, tz));
    let energy: Vec<(String, i64)> = days
        .iter()
        .map(|d| (d.day.clone(), energy_of(d.exit, d.alternative, *study.get(&d.day).unwrap_or(&0.0))))
        .collect();
    let first_day = store.kv_get("firstDay").unwrap_or_else(|| {
        let first = days.iter().find(|d| d.enter + d.exit + d.alternative > 0).map_or(today.clone(), |d| d.day.clone());
        store.kv_set("firstDay", &first);
        first
    });
    let saved: Ledger = store.kv_get("energyLedger").and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default();
    let ledger = close_days(&saved, &energy, &today);
    if ledger != saved {
        store.kv_set("energyLedger", &serde_json::to_string(&ledger).expect("ledger serialize"));
    }
    let budget = budget_view(store, now);
    let current = streak(&days, &first_day, budget.budget_minutes, store.kv_get("streakStart").as_deref().filter(|s| !s.is_empty()));
    store.kv_set("streakStart", &if current > 0 { day_before(&today, current - 1) } else { String::new() });
    let best = current.max(store.kv_get("bestStreak").and_then(|v| v.parse().ok()).unwrap_or(0));
    store.kv_set("bestStreak", &best.to_string());
    let last28 = &days[days.len().saturating_sub(28)..];
    let energy_today = energy.last().map_or(0, |e| e.1);
    // After the clock went forward and back, today may already be in the ledger.
    let total = ledger.total + if ledger.last_day < today { energy_today } else { 0 };
    let exits28 = last28.iter().map(|d| d.exit).sum();
    let alternatives28 = last28.iter().map(|d| d.alternative).sum();
    let study_minutes28 = study.iter().filter(|(day, _)| last28.first().is_some_and(|d| **day >= d.day)).map(|(_, m)| m).sum::<f64>() as i64;
    DamState {
        used_minutes: budget.used_minutes,
        budget_minutes: budget.budget_minutes,
        energy_today,
        total_energy: total,
        streak: current,
        best_streak: best,
        exits28,
        alternatives28,
        study_minutes28,
        week: days[days.len().saturating_sub(7)..]
            .iter()
            .map(|d| DayMinutes { day: d.day.clone(), minutes: entertainment(d) })
            .collect(),
        first_day,
        study_started_at: sessions.iter().filter(|s| s.start <= now && s.end > now).map(|s| s.start).min(),
        rank: rank_of(total),
        badges: badges(total, best, exits28, alternatives28, study_minutes28),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exits_pay_up_to_the_cap_and_study_per_full_block() {
        assert_eq!(energy_of(0, 0, 0.0), 0);
        assert_eq!(energy_of(40, 0, 0.0), 12);
        assert_eq!(energy_of(0, 50, 0.0), 12);
        assert_eq!(energy_of(3, 2, 49.9), 3 + 4 + 3);
        assert_eq!(energy_of(0, 0, 50.0), 6);
    }

    #[test]
    fn ranks_change_exactly_at_their_threshold() {
        assert_eq!(rank_of(49).title, "Đập đất");
        assert_eq!(rank_of(50).title, "Đập đá");
        assert_eq!(rank_of(50).next_from, Some(200));
        assert_eq!(rank_of(9000).next_title, None);
    }

    #[test]
    fn a_day_is_added_to_the_books_once_when_it_is_over() {
        let days: Vec<(String, i64)> =
            [("2026-12-25", 5), ("2026-12-26", 7), ("2026-12-27", 9)].map(|(d, k)| (d.to_string(), k)).into();
        let first = close_days(&Ledger::default(), &days, "2026-12-27");
        assert_eq!(first, Ledger { total: 12, last_day: "2026-12-26".into() });
        assert_eq!(close_days(&first, &days, "2026-12-27"), first);
        assert_eq!(close_days(&first, &days[1..], "2026-12-28").total, 21);
    }

    #[test]
    fn the_streak_stops_at_an_overflow_and_at_the_first_day() {
        let day = |day: &str, m: f64| DayStat {
            day: day.into(),
            minutes: BTreeMap::from([("entertainment".to_string(), m / 2.0), ("game".to_string(), m / 2.0)]),
            ..DayStat::default()
        };
        let stats = [day("2026-12-24", 200.0), day("2026-12-25", 90.0), day("2026-12-26", 0.0), day("2026-12-27", 10.0)];
        assert_eq!(streak(&stats, "2026-12-01", 90, Some("2026-11-01")), 3);
        assert_eq!(streak(&stats, "2026-12-26", 90, None), 2);
        assert_eq!(streak(&stats, "2026-12-26", 0, None), 0);
        assert_eq!(streak(&[day("2026-12-27", 91.0)], "2026-12-20", 90, None), 0);
        // All kept days are clean: the streak goes back to where it began, not to the first day of use.
        assert_eq!(streak(&stats[1..], "2026-01-01", 90, None), 3);
        assert_eq!(streak(&stats[1..], "2026-01-01", 90, Some("2026-12-20")), 8);
    }

    #[test]
    fn opened_most_counts_both_ways_of_turning_back() {
        let e = |o: &str, d: Option<&str>| (o.to_string(), d.map(String::from));
        let list = opened_most(
            [e("a", Some("exit")), e("a", Some("enter")), e("b", Some("alternative")), e("a", None), e("c", None)].into_iter(),
            2,
        );
        assert_eq!(list.iter().map(|o| (o.object.as_str(), o.opens, o.exits)).collect::<Vec<_>>(), [("a", 3, 1), ("b", 1, 1)]);
    }

    #[test]
    fn overlapping_sessions_count_once_and_never_the_future() {
        let m = session_minutes(vec![(0, 600_000), (300_000, 900_000), (2_000_000, 9_000_000)], 2_060_000, |_| "d".into());
        assert_eq!(m["d"], 16.0);
    }

    #[test]
    fn a_fresh_store_has_a_state() {
        let store = Store::open_in_memory().unwrap();
        let dam = dam_state(&store, crate::core::now_ms());
        assert_eq!((dam.week.len(), dam.total_energy, dam.badges.len()), (7, 0, 8));
        assert_eq!(dam.first_day, dam.week[6].day);
    }
}
