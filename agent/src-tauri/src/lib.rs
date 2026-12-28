//! DopaDam agent for Windows and Linux: tray app that guards desktop programs and bridges the browser extension.

pub mod account;
pub mod commands;
pub mod core;
pub mod dam;
pub mod db;
pub mod guard;
pub mod host;
#[cfg(target_os = "linux")]
pub mod linux;
pub mod logic;
pub mod nmhost;
pub mod pipe;
pub mod platform;
pub mod remoteconfig;
pub mod risk;
#[cfg(target_os = "linux")]
pub mod shellext;
pub mod state;
pub mod sync;
pub mod syncrun;
pub mod syncstore;
pub mod visit;
#[cfg(windows)]
pub mod win;
#[cfg(target_os = "linux")]
pub mod ws;

use state::{AppState, Shared};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// %APPDATA%\DopaDam on Windows, $XDG_DATA_HOME/DopaDam on Linux, or DOPADAM_DATA_DIR (used by the
/// integration tests to stay out of the real data).
pub fn data_dir() -> std::path::PathBuf {
    if let Some(dir) = std::env::var_os("DOPADAM_DATA_DIR") {
        return std::path::PathBuf::from(dir);
    }
    platform::default_data_dir()
}

/// Test runs must not leave DopaDam starting with Windows.
fn autostart_allowed() -> bool {
    std::env::var_os("DOPADAM_NO_AUTOSTART").is_none()
}

/// WebView2 arguments for every window. They replace wry's default, so that default is repeated here. Must be identical
/// for the three windows, which share one WebView2 environment. DOPADAM_WEBVIEW2_DEBUG_PORT (used by the Windows CI smoke
/// test) opens the Chromium remote debugging port on 127.0.0.1.
fn webview_args() -> String {
    let mut args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection");
    if let Some(port) = std::env::var("DOPADAM_WEBVIEW2_DEBUG_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        args.push_str(&format!(" --remote-debugging-port={port}"));
    }
    args
}

/// On Linux the main window exists only while it is open: its web process takes about 70 MB, and the agent spends nearly all
/// its time in the tray. On Windows it is created once and hidden, because creating a WebView2 window from a synchronous
/// command deadlocks.
const MAIN_WINDOW_ON_DEMAND: bool = cfg!(target_os = "linux");

/// Creates the main window; `route` is the page it opens on.
pub fn build_main_window(app: &tauri::AppHandle, visible: bool, route: Option<&str>) -> tauri::Result<()> {
    let url = match route {
        Some(route) => format!("index.html#{route}"),
        None => "index.html".to_string(),
    };
    let main = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(url.into()))
        .additional_browser_args(&webview_args())
        .title(platform::MAIN_TITLE)
        .inner_size(1040.0, 740.0)
        .min_inner_size(760.0, 480.0)
        .visible(visible)
        .focused(visible)
        .build()?;
    #[cfg(windows)]
    fit_to_screen(&main);
    if !MAIN_WINDOW_ON_DEMAND {
        // Closing the main window only hides it: the agent keeps guarding from the tray.
        let main_handle = main.clone();
        main.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = main_handle.hide();
            }
        });
    }
    Ok(())
}

/// Small or scaled screens have less room than the window asks for.
#[cfg(windows)]
fn fit_to_screen(window: &tauri::WebviewWindow) {
    let (Ok(Some(monitor)), Ok(outer), Ok(inner)) = (window.current_monitor(), window.outer_size(), window.inner_size()) else {
        return;
    };
    let area = monitor.work_area();
    if outer.width <= area.size.width && outer.height <= area.size.height {
        return;
    }
    let width = inner.width.min(area.size.width.saturating_sub(outer.width - inner.width));
    let height = inner.height.min(area.size.height.saturating_sub(outer.height - inner.height));
    let _ = window.set_size(tauri::PhysicalSize::new(width, height));
    let _ = window.set_position(tauri::PhysicalPosition::new(area.position.x, area.position.y));
}

fn build_windows(app: &tauri::AppHandle, start_hidden: bool) -> tauri::Result<()> {
    let args = webview_args();
    if !(MAIN_WINDOW_ON_DEMAND && start_hidden) {
        build_main_window(app, !start_hidden, None)?;
    }

    let warning = WebviewWindowBuilder::new(app, "warning", WebviewUrl::App("index.html#/warning".into()))
        .additional_browser_args(&args)
        .title(platform::WARNING_TITLE)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        // No way around it by minimising; the shadow's invisible frame would leave a strip of the screen uncovered.
        .minimizable(false)
        .maximizable(false)
        .shadow(false)
        // Created hidden: with focus it would take the keyboard from the user's app (WebView2 MoveFocus on creation).
        .focused(false)
        .visible(false)
        .build()?;
    // Alt+F4 on the warning counts as Thoát.
    let app_handle = app.clone();
    warning.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let state = app_handle.state::<Shared>();
            guard::time_up_done(&state);
            if let Some(ctx) = guard::current_warning(&state) {
                let _ = guard::decide(&state, &ctx.event_id, logic::Decision::Exit, None, None, None);
            }
        }
    });

    let toast = WebviewWindowBuilder::new(app, "toast", WebviewUrl::App("index.html#/toast".into()))
        .additional_browser_args(&args)
        .title(platform::NOTICE_TITLE)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        // A click on the timer must not take the keyboard from a game.
        .focusable(false)
        .shadow(false)
        .inner_size(190.0, 58.0)
        .visible(false)
        .build()?;
    // Alt+F4 meant for the program: closed once, the timer would be gone until the next start.
    toast.on_window_event(|event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
        }
    });
    Ok(())
}

fn build_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Mở DopaDam", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Thoát DopaDam…", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main").tooltip("DopaDam").menu(&menu).show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(|app, event| {
        let state = app.state::<Shared>();
        match event.id.as_ref() {
            "open" => commands::show_main(&state, None),
            // Quitting needs the 60-second confirmation, which lives in the main window.
            "quit" => commands::show_main(&state, Some("/quit")),
            _ => {}
        }
    })
    .on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
            let state = tray.app_handle().state::<Shared>();
            commands::show_main(&state, None);
        }
    })
    .build(app)?;
    Ok(())
}

pub fn run() {
    let start_hidden = std::env::args().any(|a| a == "--hidden");
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let state = app.state::<Shared>();
            // A second launch is either the user opening DopaDam again or the browser returning a sign-in.
            match args.iter().find(|a| a.starts_with("dopadam://")) {
                Some(url) => syncrun::handle_deep_link(&state, url),
                None => commands::show_main(&state, None),
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .setup(move |app| {
            let handle = app.handle().clone();
            let dir = data_dir();
            let store =
                db::Store::open(&dir.join("dopadam.db")).map_err(|e| format!("Không mở được cơ sở dữ liệu: {e}"))?;
            let now = core::now_ms();
            store.ensure_defaults(now);
            let first_run = store.kv_get("firstRunDone").is_none();
            store.kv_set("firstRunDone", "1");
            // Someone who used DopaDam before the introduction existed does not get it now.
            if !first_run && store.kv_get("onboarded").is_none() && store.kv_get("onboarding").is_none() {
                store.kv_set("onboarded", "1");
            }
            store.kv_set("onboarding", "1");
            if store.kv_get("installedAt").is_none() {
                store.kv_set("installedAt", &now.to_string());
            }
            let state = AppState::new(handle.clone(), dir.clone(), store);
            app.manage(state.clone());

            build_windows(&handle, start_hidden)?;
            build_tray(&handle)?;

            if first_run && autostart_allowed() {
                use tauri_plugin_autostart::ManagerExt;
                let _ = handle.autolaunch().enable();
            }
            // Integration tests write the browser's manifest themselves, inside their own profile.
            if std::env::var_os("DOPADAM_NO_HOST_REGISTER").is_none() {
                if let Err(e) = nmhost::register(&dir) {
                    eprintln!("DopaDam: native messaging host not registered: {e}");
                }
            }
            // Test runs (own data folder) leave the dopadam:// handler of a real install alone.
            if std::env::var_os("DOPADAM_DATA_DIR").is_none() {
                if let Err(e) = nmhost::register_protocol() {
                    eprintln!("DopaDam: dopadam:// not registered: {e}");
                }
            }
            syncrun::spawn_loop(state.clone());
            syncrun::spawn_remote_config(state.clone());
            if let Some(url) = std::env::args().find(|a| a.starts_with("dopadam://")) {
                syncrun::handle_deep_link(&state, &url);
            }

            // Installed programs for the app list (slow COM calls: off the main thread).
            let scan_state = state.clone();
            std::thread::spawn(move || {
                let now = core::now_ms();
                let found = platform::start_menu_apps();
                let store = scan_state.store();
                for (exe, name, path) in found {
                    store.note_app(&exe, &name, Some(&path), "start-menu", now);
                }
            });

            // Foreground changes come from a Win32 hook thread (Linux: the GNOME Shell companion or X11).
            let (tx, rx) = std::sync::mpsc::channel::<isize>();
            platform::watch_foreground(tx);
            let fg_state = state.clone();
            std::thread::spawn(move || {
                while let Ok(hwnd) = rx.recv() {
                    guard::on_foreground(&fg_state, hwnd);
                }
            });
            // Pick up whatever is in front already.
            guard::on_foreground(&state, platform::foreground_window());

            let tick_state = state.clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(Duration::from_secs(1));
                // After sleep: one look, not one for every second missed.
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                loop {
                    interval.tick().await;
                    let s = tick_state.clone();
                    let _ = tauri::async_runtime::spawn_blocking(move || guard::tick(&s)).await;
                }
            });
            // Browsers that cannot start a native messaging host (snaps) reach the agent over a local WebSocket.
            #[cfg(target_os = "linux")]
            tauri::async_runtime::spawn(ws::serve(state.clone()));
            tauri::async_runtime::spawn(pipe::serve(state));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_overview,
            commands::get_platform,
            commands::install_shell_extension,
            commands::list_apps,
            commands::rescan_apps,
            commands::set_app_tag,
            commands::set_app_delay,
            commands::list_sites,
            commands::set_site_tag,
            commands::add_allow_url,
            commands::remove_allow_url,
            commands::get_settings,
            commands::get_risk_overview,
            commands::set_risk_windows,
            commands::save_settings,
            commands::set_protection,
            commands::clear_log,
            commands::set_autostart,
            commands::register_host,
            commands::warning_current,
            commands::warning_decide,
            commands::hud_current,
            commands::toast_dismiss,
            commands::hud_close_visit,
            commands::time_up_current,
            commands::time_up_done,
            commands::get_dam,
            commands::opened_most,
            commands::get_visits,
            commands::close_visit,
            commands::get_look,
            commands::set_look,
            commands::set_onboarded,
            commands::set_first_budget,
            commands::quit_agent,
            commands::account_status,
            commands::account_sign_in,
            commands::account_sign_up,
            commands::account_google,
            commands::account_sign_out,
            commands::account_recover,
            commands::sync_now,
            commands::account_devices,
            commands::delete_server_data,
            commands::delete_account,
            commands::get_stats,
            commands::get_study,
            commands::start_study,
            commands::stop_study,
            commands::set_study_rule,
            commands::delete_study_rule,
        ])
        .build(tauri::generate_context!())
        .expect("error while building DopaDam")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                pipe::remove_socket();
            }
        });
}
