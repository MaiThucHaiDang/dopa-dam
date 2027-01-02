//! A running visit: after Vào the program stays open for the chosen minutes, and a small window says how the time
//! runs out. Pure rules; guard.rs feeds them once a second and moves the window.

use serde::{Deserialize, Serialize};

pub const FINAL_MS: i64 = 10_000;
pub const BANNER_MS: i64 = 4_200;
/// A milestone this far behind is not announced late (the program was away meanwhile).
const LATE_MS: i64 = 5_000;
const MINUTE_MS: i64 = 60_000;

/// What the user wants to see during a visit and whether scenes move.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Look {
    pub timer: bool,
    pub milestones: bool,
    pub effects: bool,
}

impl Default for Look {
    fn default() -> Look {
        Look { timer: true, milestones: true, effects: true }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Visit {
    pub object: String,
    pub name: String,
    pub ends_at: i64,
    pub total_ms: i64,
    /// Ended before its time because the day's budget ran out.
    pub cut: bool,
    announced: Vec<i64>,
    banner: Option<(i64, i64)>,
}

/// What the small window shows. "notice" is any other message of the agent.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum HudView {
    Notice { id: u64, title: String, body: String, action: Option<String> },
    Pill { app_name: String, ends_at: i64, total_ms: i64 },
    Banner { app_name: String, ends_at: i64, total_ms: i64, minutes_left: i64, line: &'static str },
    Final { app_name: String, ends_at: i64, total_ms: i64 },
}

impl HudView {
    /// Logical size of the window.
    pub fn size(&self) -> (f64, f64) {
        match self {
            HudView::Notice { .. } | HudView::Banner { .. } => (380.0, 130.0),
            HudView::Pill { .. } => (190.0, 58.0),
            HudView::Final { .. } => (420.0, 300.0),
        }
    }
}

/// Minutes left at which a banner drops: only those shorter than the visit.
fn milestones(total_ms: i64) -> impl Iterator<Item = i64> {
    let total = (total_ms + MINUTE_MS - 1) / MINUTE_MS;
    [10, 5, 1].into_iter().filter(move |m| *m < total)
}

const MILESTONE_LINES: [&str; 4] =
    ["Nước đang rút.", "Liệu mà thu xếp.", "Xem nốt đi rồi lên bờ.", "Hải Ly đã cầm sẵn chìa khóa."];

const TIME_UP_LINES: [&str; 6] = [
    "Đã bảo {} phút là {} phút.",
    "{} phút vừa rồi trôi theo dòng nước.",
    "Hết {} phút. Hải Ly đếm từng giây, không sai đâu.",
    "{} phút thôi mà đập đã vỡ. Mai xây dày hơn.",
    "Hết giờ. Xin mời lên bờ.",
    "Còn muốn xem nữa? Đập thì không muốn.",
];

pub fn time_up_line(minutes: i64, seed: i64) -> String {
    // A visit of unknown length gets a line without a number.
    let lines: Vec<&str> = TIME_UP_LINES.into_iter().filter(|l| minutes > 0 || !l.contains("{}")).collect();
    lines[seed.rem_euclid(lines.len() as i64) as usize].replace("{}", &minutes.to_string())
}

impl Visit {
    pub fn new(object: &str, name: &str, ends_at: i64, total_ms: i64, now: i64) -> Visit {
        let left = ends_at - now;
        let announced = milestones(total_ms).filter(|m| left < m * MINUTE_MS - LATE_MS).collect();
        Visit { object: object.into(), name: name.into(), ends_at, total_ms, cut: false, announced, banner: None }
    }

    /// The day's budget is used up: over now, and only as long as it really was.
    pub fn cut_short(&mut self, now: i64) {
        if self.ends_at > now {
            self.total_ms = (self.total_ms - (self.ends_at - now)).max(0);
            self.ends_at = now;
            self.cut = true;
        }
    }

    pub fn minutes(&self) -> i64 {
        (self.total_ms + MINUTE_MS / 2) / MINUTE_MS
    }

    /// What to show at `now`, at most once per milestone. None: nothing (switched off, or the time is over).
    pub fn view(&mut self, now: i64, look: Look) -> Option<HudView> {
        let left = self.ends_at - now;
        let (app_name, ends_at, total_ms) = (self.name.clone(), self.ends_at, self.total_ms);
        if left <= 0 {
            return None;
        }
        // The last seconds are always announced: what follows takes the program away.
        if left <= FINAL_MS {
            return Some(HudView::Final { app_name, ends_at, total_ms });
        }
        if let Some(due) = milestones(total_ms).find(|m| !self.announced.contains(m) && left <= m * MINUTE_MS) {
            self.announced.push(due);
            if look.milestones {
                self.banner = Some((due, now + BANNER_MS));
            }
        }
        if let Some((minutes_left, _)) = self.banner.filter(|(_, until)| now < *until) {
            let line = if minutes_left <= 1 {
                "Phút cuối. Đập sắp đóng."
            } else {
                MILESTONE_LINES[(total_ms / 1000 + minutes_left).rem_euclid(MILESTONE_LINES.len() as i64) as usize]
            };
            return Some(HudView::Banner { app_name, ends_at, total_ms, minutes_left, line });
        }
        look.timer.then_some(HudView::Pill { app_name, ends_at, total_ms })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: i64 = MINUTE_MS;

    fn kind(v: Option<HudView>) -> String {
        match v {
            None => "none".into(),
            Some(HudView::Banner { minutes_left, .. }) => format!("banner {minutes_left}"),
            Some(HudView::Pill { .. }) => "pill".into(),
            Some(HudView::Final { .. }) => "final".into(),
            Some(HudView::Notice { .. }) => "notice".into(),
        }
    }

    #[test]
    fn a_visit_goes_through_pill_banners_and_the_last_seconds() {
        let mut v = Visit::new("game", "Game", 15 * MIN, 15 * MIN, 0);
        let look = Look::default();
        let mut seen = vec![];
        for s in 0..=900 {
            let k = kind(v.view(s * 1000, look));
            if seen.last() != Some(&k) {
                seen.push(k);
            }
        }
        assert_eq!(seen, ["pill", "banner 10", "pill", "banner 5", "pill", "banner 1", "pill", "final", "none"]);
    }

    #[test]
    fn a_milestone_as_long_as_the_visit_is_not_announced() {
        let mut v = Visit::new("game", "Game", 5 * MIN, 5 * MIN, 0);
        assert_eq!(kind(v.view(0, Look::default())), "pill");
        assert_eq!(kind(v.view(4 * MIN, Look::default())), "banner 1");
    }

    #[test]
    fn coming_back_late_does_not_announce_the_past() {
        let mut v = Visit::new("game", "Game", 30 * MIN, 30 * MIN, 23 * MIN);
        assert_eq!(kind(v.view(23 * MIN, Look::default())), "pill");
        assert_eq!(kind(v.view(25 * MIN, Look::default())), "banner 5");
    }

    #[test]
    fn switches_hide_the_pill_and_the_banners_but_not_the_end() {
        let look = Look { timer: false, milestones: false, effects: true };
        let mut v = Visit::new("game", "Game", 5 * MIN, 5 * MIN, 0);
        assert_eq!(kind(v.view(0, look)), "none");
        assert_eq!(kind(v.view(4 * MIN, look)), "none");
        assert_eq!(kind(v.view(5 * MIN - 9000, look)), "final");
    }

    #[test]
    fn views_serialize_for_the_window() {
        let v = HudView::Pill { app_name: "Game".into(), ends_at: 5, total_ms: 9 };
        assert_eq!(serde_json::to_string(&v).unwrap(), r#"{"kind":"pill","appName":"Game","endsAt":5,"totalMs":9}"#);
    }

    #[test]
    fn every_line_is_complete() {
        for seed in -3..9 {
            assert!(!time_up_line(5, seed).contains('{'));
            assert!(!time_up_line(0, seed).contains('0'));
        }
    }
}
