//! Commands called by the agent's windows (main, warning, toast).

use crate::core::{
    effective_delay, format_local_date, local_tz_offset, now_ms, Settings, StudyRule, StudyStatus, DAY_MS, MINUTE_MS,
};
use crate::db::{AllowEntry, Rule, KIND_DOMAIN, KIND_EXE};
use crate::guard::{self, WarningContext};
use crate::logic::{Decision, ErrorCode};
use crate::nmhost;
use crate::risk::RiskWindow;
use crate::state::{budget_view, BudgetView, Shared, AGENT_VERSION};
use crate::visit::HudView;
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::{Emitter, Manager, State};

#[derive(Debug, Serialize)]
pub struct CmdError {
    code: ErrorCode,
    message: String,
}

impl From<ErrorCode> for CmdError {
    fn from(code: ErrorCode) -> Self {
        CmdError { code, message: code.message().to_string() }
    }
}

impl From<String> for CmdError {
    fn from(message: String) -> Self {
        CmdError { code: ErrorCode::Invalid, message }
    }
}

type CmdResult<T = ()> = Result<T, CmdError>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionInfo {
    profile_id: Option<String>,
    ext_version: Option<String>,
    compatible: bool,
    last_seen: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    version: &'static str,
    protection_enabled: bool,
    warnings_today: i64,
    exits_today: i64,
    budget: BudgetView,
    study: StudyStatus,
    extensions: Vec<ExtensionInfo>,
    host_registered: bool,
    host_missing: bool,
    autostart: bool,
    onboarded: bool,
}

#[tauri::command]
pub fn get_overview(state: State<'_, Shared>) -> Overview {
    let now = now_ms();
    let extensions = state
        .clients
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .values()
        .filter(|c| !c.shell)
        .map(|c| ExtensionInfo {
            profile_id: c.profile_id.clone(),
            ext_version: c.ext_version.clone(),
            compatible: c.compatible,
            last_seen: c.last_seen,
        })
        .collect();
    let store = state.store();
    let (warnings_today, exits_today) = store.today_counts(now);
    use tauri_plugin_autostart::ManagerExt;
    Overview {
        version: AGENT_VERSION,
        protection_enabled: store.protection_enabled(),
        warnings_today,
        exits_today,
        budget: budget_view(&store, now),
        study: store.study_status(now),
        extensions,
        host_registered: nmhost::is_registered(),
        host_missing: nmhost::host_exe().is_none(),
        autostart: state.app.autolaunch().is_enabled().unwrap_or(false),
        onboarded: store.kv_get("onboarded").is_some(),
    }
}

/// Which system the agent runs on and how it follows the foreground program.
#[tauri::command]
pub fn get_platform() -> crate::platform::PlatformInfo {
    crate::platform::platform_info()
}

/// Result of installing the GNOME Shell extension (see shellext.rs); Windows has no such extension.
#[cfg(target_os = "linux")]
pub type ShellInstall = crate::shellext::InstallResult;
#[cfg(not(target_os = "linux"))]
#[derive(Serialize)]
pub struct ShellInstall;

/// Copies the embedded GNOME Shell extension to the user's extension folder and enables it. Runs
/// `gsettings`, so it stays off the UI thread.
#[tauri::command]
pub async fn install_shell_extension() -> Result<ShellInstall, String> {
    #[cfg(target_os = "linux")]
    {
        tauri::async_runtime::spawn_blocking(crate::shellext::install_for_current_user)
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "linux"))]
    {
        Err("Tiện ích GNOME chỉ có trên Linux.".to_string())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppRow {
    exe: String,
    name: String,
    path: Option<String>,
    tag: Option<String>,
    delay_seconds: Option<i64>,
    effective_delay: i64,
}

/// Installed programs (Start menu, or .desktop files on Linux), programs seen in front, and programs that have a rule.
#[tauri::command]
pub fn list_apps(state: State<'_, Shared>) -> Vec<AppRow> {
    let store = state.store();
    let settings = store.settings();
    let mut rows: BTreeMap<String, AppRow> = BTreeMap::new();
    for (exe, name, path) in store.seen_apps() {
        rows.insert(exe.clone(), AppRow { exe, name, path, tag: None, delay_seconds: None, effective_delay: 0 });
    }
    for rule in store.rules(KIND_EXE) {
        let Rule { pattern, tag, delay_seconds, .. } = rule;
        let row = rows.entry(pattern.clone()).or_insert(AppRow {
            name: pattern.trim_end_matches(".exe").to_string(),
            exe: pattern,
            path: None,
            tag: None,
            delay_seconds: None,
            effective_delay: 0,
        });
        row.effective_delay = effective_delay(delay_seconds, &tag, &settings.tag_delays);
        row.tag = Some(tag);
        row.delay_seconds = delay_seconds;
    }
    let mut list: Vec<AppRow> = rows.into_values().collect();
    list.sort_by_key(|a| a.name.to_lowercase());
    list
}

#[tauri::command]
pub async fn rescan_apps(state: State<'_, Shared>) -> CmdResult<usize> {
    let found = tauri::async_runtime::spawn_blocking(crate::platform::start_menu_apps).await.unwrap_or_default();
    let now = now_ms();
    let store = state.store();
    let count = found.len();
    for (exe, name, path) in found {
        store.note_app(&exe, &name, Some(&path), "start-menu", now);
    }
    Ok(count)
}

fn normalize_exe(exe: &str) -> Option<String> {
    crate::platform::normalize_program_name(exe)
}

#[tauri::command]
pub fn set_app_tag(state: State<'_, Shared>, exe: String, tag: Option<String>, confirmed: bool) -> CmdResult {
    let exe = normalize_exe(&exe).ok_or(ErrorCode::Invalid)?;
    state.store().set_rule_tag(KIND_EXE, &exe, tag.as_deref(), confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn set_app_delay(state: State<'_, Shared>, exe: String, delay: Option<i64>, confirmed: bool) -> CmdResult {
    let exe = normalize_exe(&exe).ok_or(ErrorCode::Invalid)?;
    state.store().set_rule_delay(KIND_EXE, &exe, delay, confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SitesView {
    domain_rules: Vec<Rule>,
    allow_urls: Vec<AllowEntry>,
}

#[tauri::command]
pub fn list_sites(state: State<'_, Shared>) -> SitesView {
    let store = state.store();
    SitesView { domain_rules: store.rules(KIND_DOMAIN), allow_urls: store.allow_entries() }
}

/// The UI normalizes the domain with the same code as the extension (normalizeDomainInput).
#[tauri::command]
pub fn set_site_tag(state: State<'_, Shared>, pattern: String, tag: Option<String>, confirmed: bool) -> CmdResult {
    let pattern = pattern.trim().to_lowercase();
    if pattern.is_empty() || pattern.contains(['/', ' ', ':']) {
        return Err(ErrorCode::Invalid.into());
    }
    state.store().set_rule_tag(KIND_DOMAIN, &pattern, tag.as_deref(), confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn add_allow_url(state: State<'_, Shared>, entry: AllowEntry, confirmed: bool) -> CmdResult {
    state.store().add_allow_url(&entry, confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn remove_allow_url(state: State<'_, Shared>, entry: AllowEntry) -> CmdResult {
    state.store().remove_allow_url(&entry, now_ms());
    state.changed();
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyView {
    status: StudyStatus,
    rules: Vec<StudyRule>,
    /// Today's local date ("YYYY-MM-DD"), for the "skip a day" picker.
    today: String,
}

#[tauri::command]
pub fn get_study(state: State<'_, Shared>) -> StudyView {
    let now = now_ms();
    let store = state.store();
    let local = now + local_tz_offset(now) * MINUTE_MS;
    StudyView {
        status: store.study_status(now),
        rules: store.study_rules(),
        today: format_local_date(local.div_euclid(DAY_MS) * DAY_MS),
    }
}

#[tauri::command]
pub fn start_study(state: State<'_, Shared>, minutes: i64, label: Option<String>) -> CmdResult {
    state.store().start_study(minutes, label.as_deref(), now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn stop_study(state: State<'_, Shared>, confirmed: bool) -> CmdResult {
    state.store().stop_study(confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn set_study_rule(state: State<'_, Shared>, rule: StudyRule, confirmed: bool) -> CmdResult {
    state.store().set_study_rule(&rule, confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn delete_study_rule(state: State<'_, Shared>, id: String, confirmed: bool) -> CmdResult {
    state.store().delete_study_rule(&id, confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn get_settings(state: State<'_, Shared>) -> Settings {
    state.store().settings()
}

#[tauri::command]
pub fn save_settings(state: State<'_, Shared>, settings: Settings, confirmed: bool) -> CmdResult {
    state.store().set_settings(&settings, confirmed, now_ms())?;
    state.changed();
    Ok(())
}

/// The "Giờ nguy cơ" card: the 7 x 24 cells of the last 28 days, the suggestion and the active windows.
#[tauri::command]
pub fn get_risk_overview(state: State<'_, Shared>) -> crate::db::RiskOverview {
    let now = now_ms();
    state.store().risk_overview(now, local_tz_offset(now))
}

/// Replaces the list of risk windows. Adding or widening is saved at once; removing or shortening one
/// needs `confirmed` (`needs-confirm`) and is locked during a study session (`study-locked`).
#[tauri::command]
pub fn set_risk_windows(state: State<'_, Shared>, windows: Vec<RiskWindow>, confirmed: bool) -> CmdResult {
    state.store().set_risk_windows(&windows, confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn set_protection(state: State<'_, Shared>, enabled: bool, confirmed: bool) -> CmdResult {
    state.store().set_protection(enabled, confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn clear_log(state: State<'_, Shared>, confirmed: bool) -> CmdResult {
    state.store().clear_log(confirmed, now_ms())?;
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn set_autostart(state: State<'_, Shared>, enabled: bool, confirmed: bool) -> CmdResult {
    use tauri_plugin_autostart::ManagerExt;
    let launcher = state.app.autolaunch();
    if !enabled {
        if state.store().study_status(now_ms()).active {
            return Err(ErrorCode::StudyLocked.into());
        }
        if state.store().budget_status(now_ms()).over {
            return Err(ErrorCode::BudgetOver.into());
        }
        if !confirmed {
            return Err(ErrorCode::NeedsConfirm.into());
        }
        let _ = launcher.disable();
    } else {
        let _ = launcher.enable();
    }
    let _ = state.app.emit("state-changed", ());
    Ok(())
}

#[tauri::command]
pub fn register_host(state: State<'_, Shared>) -> Result<String, String> {
    nmhost::register(&state.data_dir).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn warning_current(state: State<'_, Shared>) -> Option<WarningContext> {
    guard::current_warning(&state)
}

#[tauri::command]
pub fn warning_decide(
    state: State<'_, Shared>,
    event_id: String,
    decision: String,
    allow_minutes: Option<i64>,
    activity: Option<String>,
    activity_minutes: Option<i64>,
) -> CmdResult {
    let decision = Decision::parse(&decision).ok_or(ErrorCode::Invalid)?;
    guard::decide(&state, &event_id, decision, allow_minutes, activity.as_deref(), activity_minutes)?;
    Ok(())
}

/// What the small window shows now (it asks when it loads; later changes come as `hud:show`).
#[tauri::command]
pub fn hud_current(state: State<'_, Shared>) -> Option<HudView> {
    state.guard().hud.clone()
}

/// "Đóng đập" on the timer: ends the visit before its time.
#[tauri::command]
pub fn hud_close_visit(state: State<'_, Shared>) {
    guard::close_visit(&state, None);
}

#[tauri::command]
pub fn time_up_current(state: State<'_, Shared>) -> Option<guard::TimeUp> {
    state.guard().time_up.clone()
}

#[tauri::command]
pub fn time_up_done(state: State<'_, Shared>, focus_minutes: Option<i64>) -> CmdResult {
    guard::time_up_done(&state);
    if let Some(minutes) = focus_minutes {
        state.store().start_study(minutes, None, now_ms())?;
        state.changed();
        guard::show_toast(&state, &format!("Tuabin chạy {minutes} phút"), "Trong giờ học, tường khóa lâu hơn. Học xong được 3 kWh.", None);
    }
    Ok(())
}

// ---- The dam: figures, visits, look ------------------------------------------

#[tauri::command]
pub fn get_dam(state: State<'_, Shared>) -> crate::dam::DamState {
    crate::dam::dam_state(&state.store(), now_ms())
}

#[tauri::command]
pub fn opened_most(state: State<'_, Shared>) -> Vec<crate::dam::Opened> {
    let events = state.store().events_since(now_ms() - 28 * 86_400_000);
    let mut list = crate::dam::opened_most(events.into_iter().map(|e| (e.object, e.decision)), 5);
    for o in &mut list {
        o.name = guard::object_name(&state, &o.object);
    }
    list
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenVisit {
    object: String,
    name: String,
    expires_at: i64,
}

#[tauri::command]
pub fn get_visits(state: State<'_, Shared>) -> Vec<OpenVisit> {
    let now = now_ms();
    let windows = state.store().allow_windows();
    windows
        .into_iter()
        .filter(|w| w.expires_at > now)
        .map(|w| OpenVisit { name: guard::object_name(&state, &w.object), object: w.object, expires_at: w.expires_at })
        .collect()
}

#[tauri::command]
pub fn close_visit(state: State<'_, Shared>, object: String) {
    guard::close_visit(&state, Some(&object));
}

#[tauri::command]
pub fn get_look(state: State<'_, Shared>) -> crate::visit::Look {
    state.store().look()
}

#[tauri::command]
pub fn set_look(state: State<'_, Shared>, look: crate::visit::Look) {
    state.store().set_look(look);
    let _ = state.app.emit("state-changed", ());
}

#[tauri::command]
pub fn set_onboarded(state: State<'_, Shared>) {
    state.store().kv_set("onboarded", "1");
}

/// The introduction asks for a budget. Nothing is protected yet, so a higher one needs no confirmation there.
#[tauri::command]
pub fn set_first_budget(state: State<'_, Shared>, minutes: i64) -> CmdResult {
    {
        let store = state.store();
        if store.kv_get("onboarded").is_some() {
            return Err(ErrorCode::Invalid.into());
        }
        let settings = Settings { budget_minutes: minutes, ..store.settings() };
        store.set_settings(&settings, true, now_ms())?;
    }
    state.changed();
    Ok(())
}

#[tauri::command]
pub fn toast_dismiss(state: State<'_, Shared>, open: Option<String>) {
    guard::dismiss_notice(&state);
    if let Some(route) = open {
        show_main(&state, Some(&route));
    }
}

pub fn show_main(state: &Shared, route: Option<&str>) {
    let app = state.app.clone();
    let route = route.map(String::from);
    // The main thread: the window may have to be created (Linux), and two quick calls must not both create it.
    let _ = state.app.run_on_main_thread(move || {
        let Some(w) = app.get_webview_window("main") else {
            if let Err(e) = crate::build_main_window(&app, true, route.as_deref()) {
                eprintln!("DopaDam: cannot open the main window: {e}");
            }
            return;
        };
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = AsRef::<tauri::Webview>::as_ref(&w).set_focus(); // the page itself gets the keys (the webview was created unfocused)
        if let Some(route) = route {
            let _ = w.emit_to("main", "navigate", route);
        }
    });
}

/// Quitting the agent switches desktop protection off, so it gets the same confirmation as turning protection off.
#[tauri::command]
pub fn quit_agent(state: State<'_, Shared>, confirmed: bool) -> CmdResult {
    if state.store().study_status(now_ms()).active {
        return Err(ErrorCode::StudyLocked.into());
    }
    if state.store().budget_status(now_ms()).over {
        return Err(ErrorCode::BudgetOver.into());
    }
    if !confirmed {
        return Err(ErrorCode::NeedsConfirm.into());
    }
    guard::flush_usage(&state, now_ms());
    state.app.exit(0);
    Ok(())
}

// ---- Account and sync -------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    configured: bool,
    google: bool,
    signed_in: bool,
    email: Option<String>,
    last_sync: Option<i64>,
    syncing: bool,
    last_error: Option<String>,
}

#[tauri::command]
pub fn account_status(state: State<'_, Shared>) -> AccountStatus {
    let session = state.session();
    let info = state.sync_info().clone();
    AccountStatus {
        configured: state.api().is_some(),
        google: state.google.load(std::sync::atomic::Ordering::Relaxed),
        signed_in: session.is_some(),
        email: session.and_then(|s| s.stored.email),
        last_sync: state.store().kv_get("lastSync").and_then(|v| v.parse().ok()),
        syncing: info.syncing,
        last_error: info.last_error,
    }
}

fn api(state: &Shared) -> Result<std::sync::Arc<crate::sync::Api>, String> {
    state.api().ok_or_else(|| "Chưa cấu hình server đồng bộ (xem README, mục Supabase).".to_string())
}

fn check_credentials(email: &str, password: &str) -> Result<(), String> {
    if !email.contains('@') || email.trim().len() < 5 {
        return Err("Email không hợp lệ.".into());
    }
    if password.chars().count() < 6 {
        return Err("Mật khẩu cần ít nhất 6 ký tự.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn account_sign_in(state: State<'_, Shared>, email: String, password: String) -> Result<(), String> {
    check_credentials(&email, &password)?;
    let session = api(&state)?.sign_in(email.trim(), &password, now_ms()).await?;
    crate::syncrun::sign_in_with(&state, session).await?;
    Ok(())
}

/// "signed-in" when the account is usable at once, "confirm-email" when Supabase sent a confirmation email.
#[tauri::command]
pub async fn account_sign_up(state: State<'_, Shared>, email: String, password: String) -> Result<String, String> {
    check_credentials(&email, &password)?;
    match api(&state)?.sign_up(email.trim(), &password, now_ms()).await? {
        Some(session) => {
            crate::syncrun::sign_in_with(&state, session).await?;
            Ok("signed-in".into())
        }
        None => Ok("confirm-email".into()),
    }
}

#[tauri::command]
pub fn account_google(state: State<'_, Shared>) -> Result<(), String> {
    let api = api(&state)?;
    let verifier = crate::sync::new_verifier();
    let url = api.google_url(&crate::sync::pkce_challenge(&verifier));
    *state.pkce.lock().unwrap_or_else(|e| e.into_inner()) = Some(verifier);
    crate::platform::open_url(&url);
    Ok(())
}

/// Sends the e-mail with the link to set a new password.
#[tauri::command]
pub async fn account_recover(state: State<'_, Shared>, email: String) -> Result<(), String> {
    let email = email.trim();
    if !email.contains('@') || email.len() < 5 {
        return Err("Email không hợp lệ.".into());
    }
    api(&state)?.recover(email).await
}

#[tauri::command]
pub async fn account_sign_out(state: State<'_, Shared>) -> Result<(), String> {
    crate::syncrun::sign_out(&state).await;
    Ok(())
}

#[tauri::command]
pub async fn sync_now(state: State<'_, Shared>) -> Result<crate::sync::Report, String> {
    crate::syncrun::run_sync(&state).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRow {
    platform: String,
    name: String,
    version: String,
    last_seen: i64,
    this_device: bool,
}

#[tauri::command]
pub async fn account_devices(state: State<'_, Shared>) -> Result<Vec<DeviceRow>, String> {
    let api = api(&state)?;
    let token = state.session().map(|s| s.access_token).ok_or("Chưa đăng nhập.")?;
    let me = state.store().device_id();
    let rows = api.pull("devices", None, 0, crate::sync::PAGE, &token).await.map_err(|e| e.to_string())?;
    Ok(rows
        .into_iter()
        .map(|r| DeviceRow {
            platform: r["platform"].as_str().unwrap_or("").into(),
            name: r["name"].as_str().unwrap_or("").into(),
            version: r["version"].as_str().unwrap_or("").into(),
            last_seen: r["last_seen"].as_i64().unwrap_or(0),
            this_device: r["id"].as_str() == Some(me.as_str()),
        })
        .collect())
}

/// Deletes the account's data on the server and the log on this computer, then signs out.
#[tauri::command]
pub async fn delete_server_data(state: State<'_, Shared>, confirmed: bool) -> CmdResult {
    delete_on_server(&state, "delete_my_data", confirmed).await
}

/// The same, and the account itself is removed too.
#[tauri::command]
pub async fn delete_account(state: State<'_, Shared>, confirmed: bool) -> CmdResult {
    delete_on_server(&state, "delete_my_account", confirmed).await
}

async fn delete_on_server(state: &Shared, rpc: &str, confirmed: bool) -> CmdResult {
    if !confirmed {
        return Err(ErrorCode::NeedsConfirm.into());
    }
    // No sync round may run between emptying the server and forgetting the sync state: it would
    // put rows back on the emptied server.
    let _change = crate::syncrun::begin_account_change().await;
    let api = api(state)?;
    let token = state.session().map(|s| s.access_token).ok_or_else(|| "Chưa đăng nhập.".to_string())?;
    api.rpc(rpc, &token).await.map_err(|e| e.to_string())?;
    {
        let store = state.store();
        store.wipe_log();
        // The server is empty now: everything must be uploaded again after the next sign-in.
        store.reset_sync_state();
    }
    crate::syncrun::sign_out_locked(state);
    state.refreshed();
    Ok(())
}

#[tauri::command]
pub fn get_stats(state: State<'_, Shared>, days: Option<i64>) -> Vec<crate::db::DayStat> {
    state.store().stats(now_ms(), days.unwrap_or(28).clamp(1, 30))
}
