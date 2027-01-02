//! The desktop guard: watches the program in front, shows the warning window for blocked
//! programs, runs allow windows and the game delay, and counts time per tag.

use crate::core::{effective_delay, is_blocked_tag, now_ms, OpenTracker, StudyStatus};
use crate::db::KIND_EXE;
use crate::logic::{Decision, ErrorCode, ACTIVITIES};
use crate::platform::{self, Foreground};
use crate::state::{budget_view, BudgetView, Shared};
use crate::visit::{HudView, Visit};
use serde::Serialize;
use std::time::Duration;
use tauri::{Emitter, Manager, PhysicalPosition};

/// Right after Thoát the program may report itself once more while windows rearrange.
const EXIT_GRACE_MS: i64 = 1500;
/// Without keyboard or mouse input for this long, time does not count (unless something runs full screen).
const IDLE_LIMIT_S: u64 = 300;
const FLUSH_MS: i64 = 30_000;
const SLOW_TICK_MS: i64 = 30_000;
/// How long Edge may run without the extension connected before the agent says so.
const EDGE_UNLINKED_MS: i64 = 180_000;
/// No "new program" notices during the first minutes after installing.
const NEW_APP_QUIET_MS: i64 = 10 * 60_000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WarningContext {
    pub event_id: String,
    pub app_name: String,
    pub object: String,
    pub level: i64,
    pub lock_seconds: i64,
    pub allow_options: Vec<i64>,
    pub count_this_hour: i64,
    pub shown_at: i64,
    pub budget: BudgetView,
    pub study: StudyStatus,
    pub activities: Vec<String>,
    /// The risk-hours raise applied to this warning (the window shows one line about it).
    pub risk: bool,
}

#[derive(Clone)]
pub struct ActiveWarning {
    pub context: WarningContext,
    pub fg: Foreground,
}

/// The "Hết giờ" page in the warning window, after a visit has run out in front of the user.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeUp {
    pub app_name: String,
    pub minutes: i64,
    pub line: String,
    pub budget: BudgetView,
    pub shown_at: i64,
}

#[derive(Default)]
pub struct Guard {
    pub foreground: Option<Foreground>,
    pub segment_start: i64,
    pub tracker: OpenTracker,
    pub warning: Option<ActiveWarning>,
    /// A warning is being prepared (event being recorded) but not yet in `warning`.
    pub preparing: bool,
    pub just_exited: Option<(u32, i64)>,
    /// Since when no window has had the focus.
    pub nothing_since: Option<i64>,
    pub last_flush: i64,
    pub last_slow_tick: i64,
    pub last_prune: i64,
    pub edge_unlinked_since: Option<i64>,
    pub edge_notice_sent: bool,
    /// Study state last pushed to the extensions: (active, ends at).
    pub last_study: Option<(bool, Option<i64>)>,
    /// The visit of the program in front, while its allow window runs.
    pub visit: Option<Visit>,
    /// The program the running visit belongs to: a click on the small window may take the focus from it.
    pub visiting: Option<Foreground>,
    /// Every program with a running visit, as it was last in front: its time also ends while something else is.
    pub visited: std::collections::HashMap<String, Foreground>,
    /// Programs whose time ended while nothing could be minimised (the screen was locked): put away afterwards.
    pub owed: Vec<(String, Foreground)>,
    /// What the small window shows; a notice stays until its time even while a visit runs.
    pub hud: Option<HudView>,
    pub notice_until: i64,
    pub time_up: Option<TimeUp>,
    /// The program under the wall of `time_up`.
    time_up_over: Option<Foreground>,
    /// When the wall was last put in front.
    presented_at: i64,
    next_notice: u64,
}

/// How long a notice stays.
const NOTICE_MS: i64 = 12_000;
/// When the flood of the "Hết giờ" page covers the screen and the program below can be put away.
const FLOOD_MS: u64 = 900;
/// How long after being put up the wall is looked for again: focus events need a moment to settle.
const WALL_CHECK_MS: i64 = 2500;
/// How long nothing may be in front before the last program counts as left.
const NOTHING_MS: i64 = 1500;
/// A program that cannot be minimised (it runs as administrator) is left alone this long after Thoát.
#[cfg(windows)]
const STUBBORN_MS: i64 = 60_000;
/// A window that ends this much later than its visit was long: the clock was set back meanwhile.
const CLOCK_SLACK_MS: i64 = 60_000;

/// Name of a program or website as the user knows it.
pub fn object_name(state: &Shared, object: &str) -> String {
    state
        .store()
        .seen_apps()
        .into_iter()
        .find(|(exe, _, _)| exe == object)
        .map(|(_, name, _)| name)
        .unwrap_or_else(|| object.trim_end_matches(".exe").to_string())
}

fn is_system_program(path: &str) -> bool {
    #[cfg(windows)]
    {
        let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into()).to_lowercase();
        path.to_lowercase().starts_with(&windir)
    }
    #[cfg(target_os = "linux")]
    {
        platform::is_system_program(path)
    }
}

/// The program behind a window, under the name its rule has. On Linux a program picked from the installed list may
/// run as another file (Chrome, Steam and Lutris start from scripts); a rule for that file itself comes first.
fn describe(state: &Shared, raw: isize) -> Option<Foreground> {
    let mut fg = platform::describe(raw)?;
    if let Some(listed) = fg.listed.take() {
        if state.store().rule(KIND_EXE, &fg.exe).is_none() {
            fg.exe = listed;
        }
    }
    Some(fg)
}

/// Nothing has had the focus for a moment (the last window closed or minimised, the screen locked): no program is in
/// use. Moving from one window to the next passes through "nothing" too, so one look is not enough.
fn notice_nothing_in_front(state: &Shared, now: i64) {
    let left = {
        let mut g = state.guard();
        if platform::foreground_window() != 0 || g.foreground.is_none() || g.warning.is_some() || g.time_up.is_some() {
            g.nothing_since = None;
            return;
        }
        now - *g.nothing_since.get_or_insert(now) >= NOTHING_MS
    };
    if left {
        flush_usage(state, now);
        let mut g = state.guard();
        g.nothing_since = None;
        clear_foreground(&mut g, now);
    }
}

/// The program came back to the front without an event of its own (after a prompt of the system or the lock screen).
fn notice_front_again(state: &Shared, now: i64) {
    {
        let g = state.guard();
        if g.foreground.is_some() || g.warning.is_some() || g.time_up.is_some() || g.just_exited.is_some_and(|(_, t)| now < t) {
            return;
        }
    }
    let front = platform::foreground_window();
    if front != 0 && !platform::is_minimized(front) {
        on_foreground(state, front);
    }
}

pub fn on_foreground(state: &Shared, raw: isize) {
    let now = now_ms();
    let fg = describe(state, raw).filter(|fg| !is_no_program(raw, fg.pid, std::process::id()));
    let Some(fg) = fg else {
        // Our own window, an undescribable one or "no focus": no program is in front.
        // While a warning is up the warned program stays the subject of the decision.
        let busy = {
            let g = state.guard();
            g.warning.is_some() || g.time_up.is_some()
        };
        // Without a main window on screen, the focus went to the small window: the program stays the one in use.
        let ours = platform::describe(raw).is_some_and(|f| f.pid == std::process::id());
        let main_open = || state.app.get_webview_window("main").is_some_and(|w| w.is_visible().unwrap_or(false));
        if ours && !busy && !main_open() {
            return;
        }
        if !busy {
            flush_usage(state, now);
            clear_foreground(&mut state.guard(), now);
        }
        return;
    };
    {
        let g = state.guard();
        if g.foreground.as_ref().is_some_and(|f| f.pid == fg.pid && f.hwnd == fg.hwnd) {
            return;
        }
        if in_exit_grace(&g, fg.pid, now) {
            // Only delayed: `tick` looks at the foreground again when the grace is over.
            return;
        }
    }
    flush_usage(state, now);
    let warning_up = {
        let mut g = state.guard();
        if let Some(prev) = g.foreground.take() {
            g.tracker.leave(prev.pid, now);
        }
        g.tracker.enter(fg.pid, now);
        g.foreground = Some(fg.clone());
        g.segment_start = now;
        g.warning.is_some() || g.time_up.is_some()
    };
    note_app(state, &fg, now);
    // While the warning is up it stays until a decision (or until the program exits).
    if !warning_up {
        evaluate(state, now);
    }
}

/// Focus on nothing (id 0) or on DopaDam's own process means no program is in front.
fn is_no_program(raw: isize, pid: u32, own_pid: u32) -> bool {
    raw == 0 || pid == own_pid
}

/// True while a focus event of `pid` is ignored because Thoát just minimised that program.
fn in_exit_grace(g: &Guard, pid: u32, now: i64) -> bool {
    g.just_exited.is_some_and(|(p, until)| p == pid && now < until)
}

/// True exactly once, when the exit grace has run out. The program that Thoát minimised may have
/// been brought back to the front while its focus events were ignored, so the caller must look at
/// the foreground again then (a program that really stayed minimised is simply not in front).
fn take_expired_exit_grace(g: &mut Guard, now: i64) -> bool {
    if g.just_exited.is_some_and(|(_, until)| now >= until) {
        g.just_exited = None;
        return true;
    }
    false
}

/// The warned program has exited: ends its warning and forgets it everywhere, so that nothing can
/// warn about a program that no longer exists. Returns the id of the event that was on screen.
fn drop_dead_warning(g: &mut Guard, now: i64, alive: impl Fn(u32) -> bool) -> Option<String> {
    let pid = g.warning.as_ref().filter(|w| !alive(w.fg.pid)).map(|w| w.fg.pid)?;
    let w = g.warning.take()?;
    clear_foreground_of(g, pid, now);
    g.tracker.forget(pid);
    if g.just_exited.is_some_and(|(p, _)| p == pid) {
        g.just_exited = None;
    }
    Some(w.context.event_id)
}

/// Forgets the program in front only if it is `pid`: the user may have switched to another
/// program while the warning was up, and that one is still in front.
fn clear_foreground_of(g: &mut Guard, pid: u32, now: i64) {
    if g.foreground.as_ref().is_some_and(|f| f.pid == pid) {
        clear_foreground(g, now);
    }
}

/// Forgets the program in front and pauses its open count.
fn clear_foreground(g: &mut Guard, now: i64) {
    if let Some(prev) = g.foreground.take() {
        g.tracker.leave(prev.pid, now);
    }
    g.segment_start = now;
}

/// Atomically claims the right to show a warning: nothing up, nothing being prepared, not in the
/// exit grace period and the delay is over. Sets the "preparing" marker on success.
fn claim_warning(g: &mut Guard, pid: u32, now: i64, delay_ms: i64) -> bool {
    if g.warning.is_some()
        || g.time_up.is_some()
        || g.preparing
        || in_exit_grace(g, pid, now)
        || !g.tracker.is_due(pid, now, delay_ms)
    {
        return false;
    }
    g.preparing = true;
    true
}

fn note_app(state: &Shared, fg: &Foreground, now: i64) {
    if is_system_program(&fg.path) {
        return;
    }
    let name = fg.exe.trim_end_matches(".exe").to_string();
    let (is_new, tagged, settling) = {
        let store = state.store();
        let installed_at: i64 = store.kv_get("installedAt").and_then(|v| v.parse().ok()).unwrap_or(0);
        (
            store.note_app(&fg.exe, &name, Some(&fg.path), "seen", now),
            store.rule(KIND_EXE, &fg.exe).is_some(),
            // Right after installing, almost everything is "new": stay quiet while the list fills up.
            now - installed_at < NEW_APP_QUIET_MS,
        )
    };
    if is_new && !tagged && !settling && std::env::var_os("DOPADAM_QUIET").is_none() {
        show_toast(
            state,
            &format!("Vừa mở {name}"),
            "Gán tag cho chương trình này để DopaDam biết có cần cảnh báo không.",
            Some("/apps"),
        );
        let _ = state.app.emit("state-changed", ());
    }
}

/// Shows the warning if the program in front is blocked, not allowed right now, and its delay is over.
pub fn evaluate(state: &Shared, now: i64) {
    let fg = {
        let g = state.guard();
        if g.warning.is_some() {
            return;
        }
        match g.foreground.clone() {
            Some(fg) => fg,
            None => return,
        }
    };
    let (tag, delay_ms) = {
        let store = state.store();
        if !store.protection_enabled() {
            return;
        }
        let Some(rule) = store.rule(KIND_EXE, &fg.exe) else { return };
        if !is_blocked_tag(Some(&rule.tag)) {
            return;
        }
        if store.allow_windows().iter().any(|w| w.object == fg.exe && w.expires_at > now) {
            return;
        }
        let delay = effective_delay(rule.delay_seconds, &rule.tag, &store.settings().tag_delays);
        (rule.tag, delay * 1000)
    };
    // A program that has exited cannot be warned about (its window may linger in our records).
    if !platform::process_alive(fg.pid) {
        let mut g = state.guard();
        clear_foreground_of(&mut g, fg.pid, now);
        g.tracker.forget(fg.pid);
        return;
    }
    if !claim_warning(&mut state.guard(), fg.pid, now, delay_ms) {
        return;
    }
    show_warning(state, fg, &tag, now);
}

fn show_warning(state: &Shared, fg: Foreground, tag: &str, now: i64) {
    flush_usage(state, now);
    let event_id = uuid::Uuid::new_v4().to_string();
    let name = object_name(state, &fg.exe);
    let context = {
        let store = state.store();
        let (event, plan) = store.record_warning(&event_id, &fg.exe, tag, now);
        WarningContext {
            event_id: event.id,
            app_name: name,
            object: fg.exe.clone(),
            level: plan.level,
            lock_seconds: plan.lock_seconds,
            allow_options: plan.allow_options,
            count_this_hour: plan.n + 1,
            shown_at: event.shown_at,
            budget: budget_view(&store, now),
            study: store.study_status(now),
            activities: ACTIVITIES.iter().map(|s| s.to_string()).collect(),
            risk: plan.risk,
        }
    };
    {
        let mut g = state.guard();
        g.preparing = false;
        g.tracker.mark_warned(fg.pid);
        g.warning = Some(ActiveWarning { context: context.clone(), fg: fg.clone() });
    }
    // An always-on-top window cannot cover a game in exclusive full screen: minimize the game first.
    if platform::exclusive_fullscreen() {
        platform::minimize(fg.hwnd);
    }
    present_warning(state, &fg, &context);
    state.changed();
}

fn present_warning(state: &Shared, fg: &Foreground, context: &WarningContext) {
    present_wall(state, fg, "warning:show", context);
}

/// Whether the full-screen window still has something to show.
#[cfg(target_os = "linux")]
fn wall_up(state: &Shared) -> bool {
    let g = state.guard();
    g.warning.is_some() || g.time_up.is_some()
}

/// Covers the program's monitor with the "warning" window and hands it `payload` as `event`.
fn present_wall<P: Serialize + Clone>(state: &Shared, fg: &Foreground, event: &str, payload: P) {
    let Some(window) = state.app.get_webview_window("warning") else { return };
    state.guard().presented_at = now_ms();
    let _ = window.unminimize();
    #[cfg(windows)]
    {
        let (x, y, w, h) = platform::monitor_rect(fg.hwnd);
        let _ = window.set_position(PhysicalPosition::new(x, y));
        let _ = window.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
        let _ = window.set_always_on_top(true);
        let _ = window.show();
        let _ = window.emit_to("warning", event, payload);
        if let Ok(h) = window.hwnd() {
            platform::bring_to_front(h.0 as isize, false);
        }
        let _ = window.set_focus();
        // The window has the keyboard focus; hand it on to the page inside, or Enter and Esc never reach it.
        let _ = AsRef::<tauri::Webview>::as_ref(&window).set_focus();
    }
    #[cfg(target_os = "linux")]
    {
        // Wayland ignores positions; on X11 this puts the window on the program's monitor first.
        if let Some((x, y, _, _)) = platform::monitor_of(fg.hwnd) {
            let _ = window.set_position(PhysicalPosition::new(x, y));
        }
        let _ = window.show();
        let _ = window.set_fullscreen(true);
        let _ = window.set_always_on_top(true);
        let _ = window.set_focus();
        let _ = window.emit_to("warning", event, payload);
        // Under Wayland only the shell may put a window above the others and focus it.
        platform::raise_own_window(platform::WARNING_TITLE, true, true);
        // Under X11 `set_focus()` is refused from the second warning on: activate the window as a
        // pager would. The window may not be mapped yet, so ask again shortly.
        let state = state.clone();
        std::thread::spawn(move || {
            for wait_ms in [0, 150, 500] {
                std::thread::sleep(Duration::from_millis(wait_ms));
                if !wall_up(&state) {
                    return;
                }
                platform::activate_own_window(platform::WARNING_TITLE);
            }
        });
    }
}

pub fn hide_warning(state: &Shared) {
    state.guard().warning = None;
    hide_wall(state);
}

fn hide_wall(state: &Shared) {
    if let Some(window) = state.app.get_webview_window("warning") {
        let _ = window.hide();
        // An empty page, so the next wall never starts with the old one's words.
        let _ = window.emit_to("warning", "wall:hide", ());
    }
}

/// The wall is up but the user got around it (minimised it, went to another desktop or monitor): puts it back when
/// a blocked program, or anything else on the wall's own monitor, is in front of it or has the keyboard.
fn keep_wall(state: &Shared, now: i64) {
    let (warning, time_up) = {
        let g = state.guard();
        if now - g.presented_at < WALL_CHECK_MS {
            return;
        }
        (g.warning.clone(), g.time_up.clone().zip(g.time_up_over.clone()))
    };
    if warning.is_none() && time_up.is_none() {
        return;
    }
    let front = platform::foreground_window();
    if platform::is_minimized(front) {
        return;
    }
    let Some(fg) = describe(state, front).filter(|fg| !is_no_program(front, fg.pid, std::process::id())) else { return };
    let blocked = {
        let store = state.store();
        store.rule(KIND_EXE, &fg.exe).is_some_and(|r| is_blocked_tag(Some(&r.tag)))
            && !store.allow_windows().iter().any(|w| w.object == fg.exe && w.expires_at > now)
    };
    let under = warning.as_ref().map(|w| w.fg.hwnd).or_else(|| time_up.as_ref().map(|(_, f)| f.hwnd));
    if !blocked && under.is_some_and(|raw| platform::monitor_rect(raw) != platform::monitor_rect(front)) {
        return;
    }
    if let Some(w) = warning {
        present_warning(state, &fg, &w.context);
    } else if let Some((context, _)) = time_up {
        present_wall(state, &fg, "timeup:show", context);
    }
}

pub fn current_warning(state: &Shared) -> Option<WarningContext> {
    state.guard().warning.as_ref().map(|w| w.context.clone())
}

/// The visit of the program in front has run out: the dam bursts, and under the flood the program is minimised.
/// This is not a new opening, so nothing is recorded; opening the program again meets the wall as usual.
fn time_up(state: &Shared, fg: Foreground, visit: &Visit, now: i64) {
    flush_usage(state, now);
    let length = if visit.cut { None } else { state.store().visit_length(&visit.object) };
    let minutes = length.unwrap_or(visit.total_ms) / crate::db::visit_minute_ms();
    let context = TimeUp {
        app_name: visit.name.clone(),
        minutes,
        line: crate::visit::time_up_line(minutes, now / 1000),
        budget: budget_view(&state.store(), now),
        shown_at: now,
    };
    {
        let mut g = state.guard();
        g.time_up = Some(context.clone());
        g.time_up_over = Some(fg.clone());
        // "Lên bờ" may be pressed before the flood is over: the program must not be judged again until it is away.
        g.just_exited = Some((fg.pid, now + FLOOD_MS as i64 + EXIT_GRACE_MS));
    }
    if platform::exclusive_fullscreen() {
        platform::minimize(fg.hwnd);
    }
    present_wall(state, &fg, "timeup:show", context);
    let state = state.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(FLOOD_MS));
        put_away(&state, &fg);
    });
}

/// Minimises a program the user is done with and ignores its last focus events.
fn put_away(state: &Shared, fg: &Foreground) {
    let now = now_ms();
    {
        let mut g = state.guard();
        g.just_exited = Some((fg.pid, now + EXIT_GRACE_MS));
        clear_foreground_of(&mut g, fg.pid, now);
    }
    platform::minimize_program(fg.hwnd, fg.pid);
}

/// The visit of a program that is not in front has run out (a video on the other monitor, say). No flood over what
/// the user is doing now: the program is put away and a notice says so.
fn end_behind(state: &Shared, object: &str, fg: &Foreground) {
    if !platform::process_alive(fg.pid) || !platform::program_showing(fg.hwnd, fg.pid) {
        return;
    }
    // Protection may be off by now, or the program no longer guarded.
    {
        let store = state.store();
        if !store.protection_enabled() || !store.rule(KIND_EXE, object).is_some_and(|r| is_blocked_tag(Some(&r.tag))) {
            return;
        }
        // Opened again in the meantime.
        if store.allow_windows().iter().any(|w| w.object == object && w.expires_at > now_ms()) {
            return;
        }
    }
    if !platform::windows_reachable() {
        state.guard().owed.push((object.to_string(), fg.clone()));
        return;
    }
    // Not `put_away`: the program in front, and the grace of one just left, stay as they are.
    platform::minimize_program(fg.hwnd, fg.pid);
    let covered = {
        let g = state.guard();
        g.warning.is_some() || g.time_up.is_some()
    };
    if !covered {
        let name = object_name(state, object);
        show_toast(state, &format!("Hết giờ {name}"), "Đập đã đóng. Mở lại thì DopaDam hỏi từ đầu.", None);
    }
}

pub fn time_up_done(state: &Shared) {
    let over = {
        let mut g = state.guard();
        if g.time_up.take().is_none() {
            return;
        }
        g.time_up_over.take()
    };
    // Under a locked screen the first try goes nowhere, and the program would meet a new wall at once.
    if let Some(fg) = over.filter(|fg| platform::process_alive(fg.pid) && platform::program_showing(fg.hwnd, fg.pid)) {
        put_away(state, &fg);
    }
    hide_wall(state);
}

/// "Đóng đập": ends a visit before its time (the one in front without `object`).
pub fn close_visit(state: &Shared, object: Option<&str>) {
    let now = now_ms();
    let (object, fg) = {
        let mut g = state.guard();
        let running = g.visit.as_ref().map(|v| v.object.clone()).or_else(|| g.visiting.as_ref().map(|f| f.exe.clone()));
        let Some(object) = object.map(String::from).or(running) else { return };
        if g.visit.as_ref().is_some_and(|v| v.object == object) {
            g.visit = None;
        }
        let last = g.visited.remove(&object);
        let fg = g.foreground.clone().filter(|f| f.exe == object).or(last);
        g.visiting = None;
        (object, fg)
    };
    flush_usage(state, now);
    state.store().remove_allow_window(&object);
    if let Some(fg) = fg {
        put_away(state, &fg);
    }
    update_hud(state, now);
    state.changed();
}

fn visited_key(object: &str) -> String {
    format!("visited:{object}")
}

/// The program of a visit that this run of DopaDam has not seen in front.
fn visited_before(state: &Shared, object: &str) -> Option<Foreground> {
    let fg: Foreground = serde_json::from_str(&state.store().kv_get(&visited_key(object))?).ok()?;
    // Process ids are used again.
    (platform::process_path(fg.pid).as_deref() == Some(fg.path.as_str())).then_some(fg)
}

/// Once a second: follows the allow window of the program in front and changes the small window when needed.
fn update_visit(state: &Shared, now: i64) {
    let (fg, covered) = {
        let g = state.guard();
        (g.foreground.clone(), g.warning.is_some() || g.time_up.is_some())
    };
    let open = fg.as_ref().filter(|_| !covered).and_then(|fg| {
        let store = state.store();
        let blocked = store.rule(KIND_EXE, &fg.exe).is_some_and(|r| is_blocked_tag(Some(&r.tag)));
        let window = store.allow_windows().into_iter().find(|w| w.object == fg.exe && w.expires_at > now)?;
        let total = store.visit_length(&fg.exe).unwrap_or(window.expires_at - now);
        if window.expires_at - now > total + CLOCK_SLACK_MS {
            store.remove_allow_window(&fg.exe);
            return None;
        }
        (blocked && store.protection_enabled()).then_some((window, total))
    });
    let mut newly_visited = None;
    let same = {
        let mut g = state.guard();
        if let (Some(fg), true) = (&fg, open.is_some()) {
            if g.visited.insert(fg.exe.clone(), fg.clone()).as_ref() != Some(fg) {
                // Written down: the time also ends if DopaDam is started again meanwhile.
                newly_visited = Some(fg.clone());
            }
        }
        match (&g.visit, &open) {
            (Some(v), Some((w, _))) => v.object == w.object && v.ends_at == w.expires_at,
            (None, None) => true,
            _ => false,
        }
    };
    if let Some(fg) = newly_visited {
        state.store().kv_set(&visited_key(&fg.exe), &serde_json::to_string(&fg).unwrap_or_default());
    }
    if !same {
        let next = open.map(|(w, total)| Visit::new(&w.object, &object_name(state, &w.object), w.expires_at, total, now));
        let mut g = state.guard();
        if next.is_some() {
            g.visiting = fg;
        }
        g.visit = next;
    }
    update_hud(state, now);
}

fn update_hud(state: &Shared, now: i64) {
    let look = state.store().look();
    let change = {
        let mut g = state.guard();
        let view = g.visit.as_mut().and_then(|v| v.view(now, look));
        let notice = matches!(g.hud, Some(HudView::Notice { .. })) && now < g.notice_until;
        // Only a milestone and the last seconds push a notice aside.
        if notice && !matches!(view, Some(HudView::Final { .. } | HudView::Banner { .. })) {
            return;
        }
        if g.hud == view {
            #[cfg(windows)]
            if view.is_some() {
                drop(g);
                keep_hud_visible(state);
            }
            return;
        }
        g.hud = view.clone();
        view
    };
    match change {
        Some(view) => present_hud(state, &view),
        None => hide_hud(state),
    }
}

/// A decision from the warning window.
pub fn decide(
    state: &Shared,
    event_id: &str,
    decision: Decision,
    allow_minutes: Option<i64>,
    activity: Option<&str>,
    activity_minutes: Option<i64>,
) -> Result<(), ErrorCode> {
    let now = now_ms();
    let fg = state.guard().warning.as_ref().filter(|w| w.context.event_id == event_id).map(|w| w.fg.clone());
    let ask = || state.store().decide(event_id, decision, allow_minutes, activity, activity_minutes, now);
    let mut outcome = ask();
    if let Err(ErrorCode::UnknownEvent) = outcome {
        // The log was cleared under the wall: the warning on screen goes back into it.
        if let Some(c) = current_warning(state).filter(|c| c.event_id == event_id) {
            let store = state.store();
            let tag = store.rule(KIND_EXE, &c.object).map_or_else(|| "entertainment".to_string(), |r| r.tag);
            store.record_warning(event_id, &c.object, &tag, c.shown_at);
            drop(store);
            outcome = ask();
        }
    }
    let (activity, minutes, study_label) = match outcome {
        Ok(event) => (event.activity, event.activity_minutes, event.study_label),
        // Whatever the database says, Thoát leaves: nobody may be stuck behind the wall.
        Err(e) if decision == Decision::Exit && fg.is_some() => {
            eprintln!("DopaDam: Thoát was not recorded: {e:?}");
            (None, None, None)
        }
        Err(e) => return Err(e),
    };
    match decision {
        Decision::Enter => {
            hide_warning(state);
            if let Some(fg) = &fg {
                state.guard().segment_start = now;
                platform::bring_to_front(fg.hwnd, true);
            }
        }
        Decision::Exit | Decision::Alternative => {
            if let Some(fg) = &fg {
                {
                    let mut g = state.guard();
                    g.just_exited = Some((fg.pid, now + EXIT_GRACE_MS));
                    // Focus returns to our own windows: the warned program is no longer in front.
                    clear_foreground_of(&mut g, fg.pid, now);
                }
                platform::minimize_program(fg.hwnd, fg.pid);
                #[cfg(windows)]
                watch_stubborn(state, fg.clone());
            }
            hide_warning(state);
            if decision == Decision::Alternative {
                schedule_alternative_end(state, activity.unwrap_or_default(), minutes.unwrap_or(5), study_label);
            }
        }
    }
    state.changed();
    Ok(())
}

/// Windows does not let us minimise a program that runs as administrator. Asking again every two seconds would
/// record a new opening each time; instead the user is told, and asked again a minute later.
#[cfg(windows)]
fn watch_stubborn(state: &Shared, fg: Foreground) {
    let state = state.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(700));
        if !platform::process_alive(fg.pid) || !platform::window_exists(fg.hwnd) || platform::is_minimized(fg.hwnd) {
            return;
        }
        if platform::foreground_window() != fg.hwnd {
            return;
        }
        state.guard().just_exited = Some((fg.pid, now_ms() + STUBBORN_MS));
        let name = object_name(&state, &fg.exe);
        show_toast(&state, &format!("Hãy tự đóng {name}"), "Chương trình này chạy quyền quản trị nên DopaDam không thu nhỏ được.", None);
    });
}

fn schedule_alternative_end(state: &Shared, activity: String, minutes: i64, study_label: Option<String>) {
    let state = state.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(minutes.max(0) as u64 * 60)).await;
        let back = match study_label {
            Some(label) => format!("Quay lại \"{label}\" nhé."),
            None => "Quay lại việc đang làm nhé.".to_string(),
        };
        show_toast(&state, &format!("Xong {minutes} phút {}", activity.to_lowercase()), &back, None);
    });
}

/// Adds the time since the last flush to the tag of the program in front.
pub fn flush_usage(state: &Shared, now: i64) {
    let (fg, start, warning_up) = {
        let mut g = state.guard();
        let start = g.segment_start;
        g.segment_start = now;
        g.last_flush = now;
        (g.foreground.clone(), start, g.warning.is_some() || g.time_up.is_some())
    };
    let Some(fg) = fg else { return };
    if warning_up || now <= start || start == 0 {
        return;
    }
    if platform::idle_seconds() > IDLE_LIMIT_S && !platform::fullscreen_busy() {
        return;
    }
    // A long gap means the computer slept: count at most a little more than one flush interval.
    let seconds = ((now - start) as f64 / 1000.0).min(90.0);
    let store = state.store();
    if let Some(rule) = store.rule(KIND_EXE, &fg.exe) {
        if rule.tag != "ignore" {
            store.add_usage(&rule.tag, seconds, now);
        }
    }
}

pub fn tick(state: &Shared) {
    let now = now_ms();
    {
        // After the clock was set back, times "in the future" would stop the loop until it catches up.
        let mut g = state.guard();
        g.last_flush = g.last_flush.min(now);
        g.last_slow_tick = g.last_slow_tick.min(now);
        g.last_prune = g.last_prune.min(now);
        g.presented_at = g.presented_at.min(now);
        g.tracker.clock_is(now);
        g.nothing_since = g.nothing_since.map(|t| t.min(now));
        g.notice_until = g.notice_until.min(now + NOTICE_MS);
    }
    // The warned program was closed: nothing left to decide.
    let gone = drop_dead_warning(&mut state.guard(), now, platform::process_alive);
    if let Some(id) = gone {
        state.store().auto_exit(&id, now);
        hide_warning(state);
        state.changed();
    }
    // The program that Thoát minimised may be back in front: judge it now that the grace is over.
    if take_expired_exit_grace(&mut state.guard(), now) {
        let front = platform::foreground_window();
        // Not the window Thoát just minimised, should the system still report it as being in front.
        if !platform::is_minimized(front) {
            on_foreground(state, front);
        }
    }

    notice_nothing_in_front(state, now);
    notice_front_again(state, now);

    // A Store app starts inside a frame of the system; its window belongs to the app a moment later, without an event.
    #[cfg(windows)]
    {
        let framed = state.guard().foreground.as_ref().filter(|f| f.exe == "applicationframehost.exe").map(|f| f.hwnd);
        if framed.is_some_and(|raw| raw == platform::foreground_window()) {
            on_foreground(state, framed.unwrap_or_default());
        }
    }

    if state.store().end_visits_at_budget(now) {
        if let Some(v) = state.guard().visit.as_mut() {
            v.cut_short(now);
        }
    }

    // The visit in front has run out: burst instead of a new warning.
    let ended = {
        let mut g = state.guard();
        let over = g.warning.is_none() && g.visit.as_ref().is_some_and(|v| now >= v.ends_at);
        if over { g.visit.take().zip(g.foreground.clone()) } else { None }
    };
    let expired: Vec<String> =
        state.store().allow_windows().into_iter().filter(|w| now >= w.expires_at).map(|w| w.object).collect();
    let ended = ended.filter(|(v, fg)| v.object == fg.exe && platform::process_alive(fg.pid));
    for object in &expired {
        state.store().remove_allow_window(object);
        let seen = state.guard().visited.remove(object);
        let last = seen.or_else(|| visited_before(state, object));
        state.store().kv_set(&visited_key(object), "");
        if let Some(fg) = last.filter(|_| ended.as_ref().is_none_or(|(v, _)| v.object != *object)) {
            let in_front = state.guard().foreground.as_ref().is_some_and(|f| f.exe == *object);
            if !in_front {
                end_behind(state, object, &fg);
            }
        }
    }
    if let Some((visit, fg)) = ended {
        time_up(state, fg, &visit, now);
    }
    if platform::windows_reachable() {
        let owed = std::mem::take(&mut state.guard().owed);
        for (object, fg) in owed {
            // In front by now: opening it again asks anyway.
            if state.guard().foreground.as_ref().is_none_or(|f| f.pid != fg.pid) {
                end_behind(state, &object, &fg);
            }
        }
    }
    if !expired.is_empty() {
        state.changed();
    }
    update_visit(state, now);
    evaluate(state, now);
    keep_wall(state, now);

    let (flush_due, slow_due, prune_due) = {
        let g = state.guard();
        (now - g.last_flush >= FLUSH_MS, now - g.last_slow_tick >= SLOW_TICK_MS, now - g.last_prune >= 3_600_000)
    };
    if flush_due {
        flush_usage(state, now);
    }
    if slow_due {
        slow_tick(state, now);
    }
    if prune_due {
        state.guard().last_prune = now;
        let keep = current_warning(state).map(|w| w.event_id);
        state.store().prune(now, keep.as_deref());
    }
}

fn slow_tick(state: &Shared, now: i64) {
    let pids = {
        let mut g = state.guard();
        g.last_slow_tick = now;
        g.tracker.known_pids()
    };
    let dead: Vec<u32> = pids.into_iter().filter(|p| !platform::process_alive(*p)).collect();
    {
        let mut g = state.guard();
        for pid in dead {
            g.tracker.forget(pid);
        }
    }
    // Weekly study hours start and end with the clock, not with a change: refresh the extensions
    // (their popup and options show the study state) and the agent's own windows.
    let study = state.store().study_status(now);
    let study_changed = {
        let mut g = state.guard();
        let key = Some((study.active, study.ends_at));
        let changed = g.last_study != key;
        g.last_study = key;
        changed
    };
    if study_changed {
        state.refreshed();
    }

    // Edge running while the extension is not connected: the web is not protected.
    let edge_running = platform::edge_open();
    let linked = state.connected_extensions() > 0;
    let notify = {
        let mut g = state.guard();
        if !edge_running || linked {
            g.edge_unlinked_since = None;
            g.edge_notice_sent = false;
            false
        } else {
            let since = *g.edge_unlinked_since.get_or_insert(now);
            if now - since >= EDGE_UNLINKED_MS && !g.edge_notice_sent {
                g.edge_notice_sent = true;
                true
            } else {
                false
            }
        }
    };
    if notify {
        show_toast(
            state,
            "Extension DopaDam chưa chạy",
            "Edge đang mở nhưng extension không phản hồi, nên các trang web chưa được bảo vệ.",
            Some("/guide"),
        );
    }
}

/// A small notice in the corner of the screen that does not take the keyboard focus.
pub fn show_toast(state: &Shared, title: &str, body: &str, action: Option<&str>) {
    let now = now_ms();
    let view = {
        let mut g = state.guard();
        g.next_notice += 1;
        let view =
            HudView::Notice { id: g.next_notice, title: title.into(), body: body.into(), action: action.map(String::from) };
        g.notice_until = now + NOTICE_MS;
        g.hud = Some(view.clone());
        view
    };
    present_hud(state, &view);
    // `tick` takes it away: with a visit running the timer comes back instead of an empty corner.
}

/// Shows the small window in its corner, at the size of what it shows, without taking the keyboard focus.
fn present_hud(state: &Shared, view: &HudView) {
    let Some(window) = state.app.get_webview_window("toast") else { return };
    // A visit is announced on the monitor of its program, everything else on the main one.
    let over = if matches!(view, HudView::Notice { .. }) { None } else { state.guard().visiting.as_ref().map(|f| f.hwnd) };
    let (ax, ay, aw, ah) = over.map_or_else(platform::work_area, platform::work_area_of);
    let scale = match state.app.monitor_from_point((ax + aw / 2) as f64, (ay + ah / 2) as f64) {
        Ok(Some(monitor)) if cfg!(windows) => monitor.scale_factor(),
        _ => window.scale_factor().unwrap_or(1.0),
    };
    let (w, h) = view.size();
    let (w, h) = ((w * scale) as i32, (h * scale) as i32);
    let margin = (16.0 * scale) as i32;
    let x = ax + aw - w - margin;
    // Messages rise from the tray; what belongs to a visit hangs from the top.
    let y = if matches!(view, HudView::Notice { .. }) { ay + ah - h - margin } else { ay + margin };
    #[cfg(not(target_os = "linux"))]
    let _ = window.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
    #[cfg(target_os = "linux")]
    platform::fit_window(&window, view.size());
    // First to the monitor, then the size: crossing to one with another scale resizes the window by itself.
    let _ = window.set_position(PhysicalPosition::new(x, y));
    #[cfg(not(target_os = "linux"))]
    let _ = window.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
    let _ = window.emit_to("toast", "hud:show", view);
    #[cfg(windows)]
    {
        if let Ok(hwnd) = window.hwnd() {
            platform::show_topmost_no_activate(hwnd.0 as isize);
        }
    }
    #[cfg(target_os = "linux")]
    {
        let _ = window.show();
        platform::raise_own_window(platform::NOTICE_TITLE, true, false);
    }
}

/// The window library may hide the small window again when it applies a pending change of its own.
#[cfg(windows)]
fn keep_hud_visible(state: &Shared) {
    if let Some(Ok(hwnd)) = state.app.get_webview_window("toast").map(|w| w.hwnd()) {
        if !platform::is_visible(hwnd.0 as isize) {
            platform::show_topmost_no_activate(hwnd.0 as isize);
        }
    }
}

fn hide_hud(state: &Shared) {
    if let Some(window) = state.app.get_webview_window("toast") {
        #[cfg(windows)]
        if let Ok(hwnd) = window.hwnd() {
            platform::hide_window(hwnd.0 as isize);
        }
        #[cfg(not(windows))]
        let _ = window.hide();
        let _ = window.emit_to("toast", "hud:hide", ());
    }
}

/// The user closed the notice.
pub fn dismiss_notice(state: &Shared) {
    {
        let mut g = state.guard();
        if !matches!(g.hud, Some(HudView::Notice { .. })) {
            return;
        }
        g.notice_until = 0;
    }
    update_hud(state, now_ms());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fg(pid: u32) -> Foreground {
        Foreground { hwnd: 7, pid, exe: "game".into(), path: "/usr/bin/game".into(), listed: None }
    }

    #[test]
    fn own_process_and_window_zero_mean_no_program() {
        assert!(is_no_program(0, 55, 1));
        assert!(is_no_program(9, 1, 1));
        assert!(!is_no_program(9, 55, 1));
    }

    #[test]
    fn clearing_foreground_pauses_the_tracker() {
        let mut g = Guard::default();
        g.tracker.enter(5, 0);
        g.foreground = Some(fg(5));
        clear_foreground(&mut g, 1000);
        assert!(g.foreground.is_none());
        // Time after leaving does not count towards the delay.
        assert!(!g.tracker.is_due(5, 10_000, 5000));
        assert!(g.tracker.is_due(5, 10_000, 1000));
        // Leaving program 5 does not drop another program that came to the front meanwhile.
        let mut g = Guard::default();
        g.tracker.enter(7, 0);
        g.foreground = Some(fg(7));
        clear_foreground_of(&mut g, 5, 1000);
        assert_eq!(g.foreground.as_ref().map(|f| f.pid), Some(7));
        clear_foreground_of(&mut g, 7, 2000);
        assert!(g.foreground.is_none());
    }

    #[test]
    fn only_one_warning_can_be_claimed() {
        let mut g = Guard::default();
        g.tracker.enter(5, 0);
        assert!(claim_warning(&mut g, 5, 1000, 0));
        assert!(!claim_warning(&mut g, 5, 1000, 0));
        g.preparing = false;
        assert!(claim_warning(&mut g, 5, 1000, 0));
    }

    #[test]
    fn no_warning_while_the_time_up_page_is_open() {
        let mut g = Guard::default();
        g.tracker.enter(5, 0);
        g.time_up = Some(TimeUp {
            app_name: "game".into(),
            minutes: 5,
            line: String::new(),
            budget: BudgetView { used_minutes: 0.0, budget_minutes: 60, remaining_minutes: None, over: false },
            shown_at: 0,
        });
        assert!(!claim_warning(&mut g, 5, 1000, 0));
        g.time_up = None;
        assert!(claim_warning(&mut g, 5, 1000, 0));
    }

    #[test]
    fn no_claim_during_exit_grace_or_before_delay() {
        let mut g = Guard::default();
        g.tracker.enter(5, 0);
        assert!(!claim_warning(&mut g, 5, 1000, 5000));
        g.just_exited = Some((5, 2000));
        assert!(!claim_warning(&mut g, 5, 1000, 0));
        assert!(!g.preparing);
    }
    fn context(id: &str) -> WarningContext {
        WarningContext {
            event_id: id.into(),
            app_name: "game".into(),
            object: "game".into(),
            level: 1,
            lock_seconds: 5,
            allow_options: vec![5],
            count_this_hour: 1,
            shown_at: 0,
            budget: BudgetView { used_minutes: 0.0, budget_minutes: 60, remaining_minutes: None, over: false },
            study: StudyStatus::none(),
            activities: vec![],
            risk: false,
        }
    }

    /// Thoát on program `pid` at time 0: the warning was up, focus went away, the grace starts.
    fn after_thoat(pid: u32) -> Guard {
        let mut g = Guard::default();
        g.tracker.enter(pid, 0);
        g.tracker.mark_warned(pid);
        g.foreground = Some(fg(pid));
        g.just_exited = Some((pid, EXIT_GRACE_MS));
        clear_foreground_of(&mut g, pid, 0);
        g
    }

    #[test]
    fn program_back_in_front_during_the_grace_is_judged_when_it_ends() {
        let mut g = after_thoat(5);
        // Back in front 0.5 s after Thoát: the focus event is ignored and no warning may be claimed...
        assert!(in_exit_grace(&g, 5, 500));
        assert!(!claim_warning(&mut g, 5, 500, 0));
        // ...but the grace only delays: nothing to look at before it ends, exactly one look when it ends.
        assert!(!take_expired_exit_grace(&mut g, EXIT_GRACE_MS - 1));
        assert!(take_expired_exit_grace(&mut g, EXIT_GRACE_MS));
        assert!(!take_expired_exit_grace(&mut g, EXIT_GRACE_MS + 1000));
        // The look finds the program in front again: it is entered and, being a warned program, due at once.
        assert!(!in_exit_grace(&g, 5, EXIT_GRACE_MS));
        g.tracker.enter(5, EXIT_GRACE_MS);
        g.foreground = Some(fg(5));
        assert!(claim_warning(&mut g, 5, EXIT_GRACE_MS, 30_000));
    }

    #[test]
    fn program_that_stayed_minimised_is_not_warned_again_when_the_grace_ends() {
        let mut g = after_thoat(5);
        assert!(take_expired_exit_grace(&mut g, EXIT_GRACE_MS));
        // The look finds nothing in front (or another program): the minimised one is not entered,
        // so there is no foreground to evaluate and nothing to claim.
        assert!(g.foreground.is_none());
        let other = Foreground { hwnd: 9, pid: 8, exe: "editor".into(), path: "/usr/bin/editor".into(), listed: None };
        g.tracker.enter(other.pid, EXIT_GRACE_MS);
        g.foreground = Some(other);
        assert!(!g.tracker.is_due(8, EXIT_GRACE_MS, 30_000));
    }

    #[test]
    fn closing_the_warned_program_ends_its_warning_for_good() {
        let mut g = Guard::default();
        g.tracker.enter(5, 0);
        g.tracker.mark_warned(5);
        g.foreground = Some(fg(5));
        g.warning = Some(ActiveWarning { context: context("e1"), fg: fg(5) });
        // Still running: nothing happens.
        assert_eq!(drop_dead_warning(&mut g, 1000, |_| true), None);
        assert!(g.warning.is_some());
        // Closed: the event that was on screen is returned once; the warning, the foreground and the
        // tracker entry are gone, so the next tick cannot claim a new warning for the dead pid.
        assert_eq!(drop_dead_warning(&mut g, 1000, |_| false), Some("e1".to_string()));
        assert!(g.warning.is_none());
        assert!(g.foreground.is_none());
        assert!(!claim_warning(&mut g, 5, 2000, 0));
        assert!(!g.preparing);
        assert_eq!(drop_dead_warning(&mut g, 2000, |_| false), None);
    }

    #[test]
    fn closing_the_warned_program_keeps_another_program_in_front() {
        let mut g = Guard::default();
        g.tracker.enter(5, 0);
        g.tracker.mark_warned(5);
        g.warning = Some(ActiveWarning { context: context("e1"), fg: fg(5) });
        // The user switched to program 7 while the warning stayed up; then program 5 died.
        g.tracker.enter(7, 500);
        g.foreground = Some(fg(7));
        assert_eq!(drop_dead_warning(&mut g, 1000, |p| p != 5), Some("e1".to_string()));
        assert_eq!(g.foreground.as_ref().map(|f| f.pid), Some(7));
    }
}
