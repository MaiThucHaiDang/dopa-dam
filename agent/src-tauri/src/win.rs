//! Thin wrappers over the Win32 calls the agent needs. Window *content* is never read:
//! only which program owns the window in front.

use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Sender;
use std::sync::OnceLock;

use windows::core::{Interface, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READ,
};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Threading::{
    GetExitCodeProcess, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetLastInputInfo, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, LASTINPUTINFO, VK_MENU,
};
use windows::Win32::UI::Shell::{
    IShellLinkW, SHQueryUserNotificationState, ShellLink, QUNS_BUSY, QUNS_PRESENTATION_MODE,
    QUNS_RUNNING_D3D_FULL_SCREEN,
};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, EnumChildWindows, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, IsIconic, IsWindow,
    SetForegroundWindow, ShowWindow, SystemParametersInfoW, TranslateMessage, EVENT_SYSTEM_FOREGROUND,
    EVENT_SYSTEM_MINIMIZEEND, MSG, SPI_GETWORKAREA, SW_MINIMIZE, SW_RESTORE, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    WINEVENT_OUTOFCONTEXT,
};

/// A window that came to the front, identified by its owning process.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Foreground {
    pub hwnd: isize,
    pub pid: u32,
    /// Lower-case file name, e.g. "steam.exe".
    pub exe: String,
    pub path: String,
    /// Another name the installed list has for it; Windows always knows a program by its own file.
    pub listed: Option<String>,
}

pub fn hwnd(raw: isize) -> HWND {
    HWND(raw as *mut c_void)
}

static FOREGROUND_TX: OnceLock<Sender<isize>> = OnceLock::new();

unsafe extern "system" fn on_win_event(
    _hook: HWINEVENTHOOK,
    _event: u32,
    window: HWND,
    id_object: i32,
    _id_child: i32,
    _thread: u32,
    _time: u32,
) {
    // OBJID_WINDOW = 0: the event is about the window itself.
    if id_object == 0 && !window.0.is_null() {
        if let Some(tx) = FOREGROUND_TX.get() {
            let _ = tx.send(window.0 as isize);
        }
    }
}

/// Starts a thread that reports every window that becomes the foreground window.
pub fn watch_foreground(tx: Sender<isize>) {
    let _ = FOREGROUND_TX.set(tx);
    std::thread::Builder::new()
        .name("foreground-hook".into())
        .spawn(|| unsafe {
            // Our own windows too: time spent in DopaDam is not time in the program behind it.
            let flags = WINEVENT_OUTOFCONTEXT;
            let _h1 = SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(on_win_event),
                0,
                0,
                flags,
            );
            // Restoring a minimized window does not always raise EVENT_SYSTEM_FOREGROUND.
            let _h2 = SetWinEventHook(
                EVENT_SYSTEM_MINIMIZEEND,
                EVENT_SYSTEM_MINIMIZEEND,
                None,
                Some(on_win_event),
                0,
                0,
                flags,
            );
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .expect("spawn foreground hook thread");
}

pub fn foreground_window() -> isize {
    unsafe { GetForegroundWindow().0 as isize }
}

fn window_pid(window: HWND) -> u32 {
    let mut pid = 0u32;
    unsafe {
        GetWindowThreadProcessId(window, Some(&mut pid));
    }
    pid
}

pub fn process_path(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(handle);
        ok.then(|| String::from_utf16_lossy(&buf[..len as usize]))
    }
}

pub fn file_name_lower(path: &str) -> String {
    Path::new(path).file_name().map(|f| f.to_string_lossy().to_lowercase()).unwrap_or_default()
}

unsafe extern "system" fn find_other_pid(child: HWND, lparam: LPARAM) -> BOOL {
    let state = &mut *(lparam.0 as *mut (u32, u32));
    let pid = window_pid(child);
    if pid != state.0 {
        state.1 = pid;
        return BOOL(0);
    }
    BOOL(1)
}

/// Resolves which program owns a window. Store (UWP) apps live inside ApplicationFrameHost.exe,
/// so for those the real app is the child window from another process.
pub fn describe(raw: isize) -> Option<Foreground> {
    let window = hwnd(raw);
    let mut pid = window_pid(window);
    if pid == 0 {
        return None;
    }
    let mut path = process_path(pid)?;
    if file_name_lower(&path) == "applicationframehost.exe" {
        let mut state = (pid, 0u32);
        unsafe {
            let _ = EnumChildWindows(window, Some(find_other_pid), LPARAM(&mut state as *mut _ as isize));
        }
        if state.1 != 0 {
            pid = state.1;
            path = process_path(pid)?;
        }
    }
    Some(Foreground { hwnd: raw, pid, exe: file_name_lower(&path), path, listed: None })
}

pub fn process_alive(pid: u32) -> bool {
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let mut code = 0u32;
        let ok = GetExitCodeProcess(handle, &mut code).is_ok();
        let _ = CloseHandle(handle);
        // STILL_ACTIVE = 259
        ok && code == 259
    }
}

pub fn window_exists(raw: isize) -> bool {
    unsafe { IsWindow(hwnd(raw)).as_bool() }
}

pub fn minimize(raw: isize) {
    unsafe {
        let _ = ShowWindow(hwnd(raw), SW_MINIMIZE);
    }
}

/// Runs `visit` on every program window on the desktop (visible, not owned by another window).
fn each_window(mut visit: impl FnMut(HWND)) {
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindow, IsWindowVisible, GW_OWNER};
    unsafe extern "system" fn collect(window: HWND, lparam: LPARAM) -> BOOL {
        (*(lparam.0 as *mut Vec<HWND>)).push(window);
        BOOL(1)
    }
    let mut all: Vec<HWND> = vec![];
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut all as *mut _ as isize));
        for window in all {
            let owned = GetWindow(window, GW_OWNER).is_ok_and(|o| !o.0.is_null());
            if !owned && IsWindowVisible(window).as_bool() {
                visit(window);
            }
        }
    }
}

/// Minimises the window and the program's other windows: the next one would come to the front as a new opening.
pub fn minimize_program(raw: isize, pid: u32) {
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowLongW, GWL_STYLE, WS_MINIMIZEBOX};
    minimize(raw);
    each_window(|window| unsafe {
        let can = GetWindowLongW(window, GWL_STYLE) as u32 & WS_MINIMIZEBOX.0 != 0;
        if can && window_pid(window) == pid && !IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_MINIMIZE);
        }
    });
}

/// Whether the program has a window that is not minimised: this one, or another when it has been closed.
pub fn program_showing(raw: isize, pid: u32) -> bool {
    let mut showing = window_exists(raw) && !is_minimized(raw);
    each_window(|window| showing = showing || (window_pid(window) == pid && !unsafe { IsIconic(window) }.as_bool()));
    showing
}

/// Windows can always be minimised here; under GNOME not while the screen is locked.
pub fn windows_reachable() -> bool {
    true
}

/// Whether Edge has a window: its background processes (Startup Boost) run without one.
pub fn edge_open() -> bool {
    let mut open = false;
    each_window(|window| {
        open = open || process_path(window_pid(window)).is_some_and(|p| file_name_lower(&p) == crate::platform::EDGE_EXE);
    });
    open
}

/// True for a minimised window. Windows can go on reporting a window that was just minimised as
/// the foreground one when no other window takes over.
pub fn is_minimized(raw: isize) -> bool {
    unsafe { IsIconic(hwnd(raw)).as_bool() }
}

/// Brings a window to the front. Windows only lets the foreground process do this, so we
/// briefly tap Alt first, the usual way to be allowed to change the foreground window.
pub fn bring_to_front(raw: isize, restore: bool) {
    unsafe {
        let window = hwnd(raw);
        // Only a minimised window: restoring a maximised one would shrink it.
        if restore && IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        if GetForegroundWindow() == window {
            return;
        }
        let key = |flags| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VK_MENU, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        };
        let inputs = [key(Default::default()), key(KEYEVENTF_KEYUP)];
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        let _ = SetForegroundWindow(window);
    }
}

/// Shows a window above everything without taking the keyboard focus (used for small notices).
pub fn show_topmost_no_activate(raw: isize) {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_SHOWNOACTIVATE,
    };
    unsafe {
        let window = hwnd(raw);
        let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
        // The frame is computed anew: a window that never changed its size still has the caption of its creation,
        // which eats most of so small a window.
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED;
        let _ = SetWindowPos(window, HWND_TOPMOST, 0, 0, 0, 0, flags);
    }
}

/// Hides a window shown with [`show_topmost_no_activate`]: the window library does not know it is visible, so its
/// own `hide` does nothing.
pub fn hide_window(raw: isize) {
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
    unsafe {
        let _ = ShowWindow(hwnd(raw), SW_HIDE);
    }
}

pub fn is_visible(raw: isize) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;
    unsafe { IsWindowVisible(hwnd(raw)).as_bool() }
}

/// Physical-pixel rectangle (x, y, width, height) of the monitor showing the window.
pub fn monitor_rect(raw: isize) -> (i32, i32, i32, i32) {
    unsafe {
        let monitor = MonitorFromWindow(hwnd(raw), MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if GetMonitorInfoW(monitor, &mut info).as_bool() {
            let r = info.rcMonitor;
            (r.left, r.top, r.right - r.left, r.bottom - r.top)
        } else {
            (0, 0, 1280, 800)
        }
    }
}

/// Physical-pixel work area of the primary monitor (screen minus taskbar).
pub fn work_area() -> (i32, i32, i32, i32) {
    let mut r = RECT::default();
    unsafe {
        let _ = SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            Some(&mut r as *mut RECT as *mut c_void),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        );
    }
    (r.left, r.top, r.right - r.left, r.bottom - r.top)
}

/// Work area of the monitor showing the window.
pub fn work_area_of(raw: isize) -> (i32, i32, i32, i32) {
    unsafe {
        let monitor = MonitorFromWindow(hwnd(raw), MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        if !GetMonitorInfoW(monitor, &mut info).as_bool() {
            return work_area();
        }
        let r = info.rcWork;
        (r.left, r.top, r.right - r.left, r.bottom - r.top)
    }
}

/// True when a game runs in exclusive full screen: an always-on-top window would not show over it.
pub fn exclusive_fullscreen() -> bool {
    unsafe { SHQueryUserNotificationState().is_ok_and(|s| s == QUNS_RUNNING_D3D_FULL_SCREEN) }
}

/// True while something runs full screen (video, game, presentation): input-idle time then still counts as use.
pub fn fullscreen_busy() -> bool {
    unsafe {
        SHQueryUserNotificationState()
            .is_ok_and(|s| s == QUNS_BUSY || s == QUNS_RUNNING_D3D_FULL_SCREEN || s == QUNS_PRESENTATION_MODE)
    }
}

pub fn idle_seconds() -> u64 {
    unsafe {
        let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        if !GetLastInputInfo(&mut info).as_bool() {
            return 0;
        }
        (GetTickCount().wrapping_sub(info.dwTime) / 1000) as u64
    }
}

/// Lower-case executable names of every running process.
pub fn running_exes() -> Vec<String> {
    let mut out = vec![];
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return out;
        };
        let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                out.push(String::from_utf16_lossy(&entry.szExeFile[..len]).to_lowercase());
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    out
}

/// Programs listed in the Start menu: (exe file name, display name, full path).
pub fn start_menu_apps() -> Vec<(String, String, String)> {
    let roots: Vec<PathBuf> = ["ProgramData", "APPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|base| PathBuf::from(base).join("Microsoft").join("Windows").join("Start Menu").join("Programs"))
        .collect();
    let mut links = vec![];
    for root in roots {
        collect_links(&root, &mut links, 0);
    }
    let mut out = vec![];
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        for link in links {
            if let Some(target) = resolve_link(&link) {
                if target.to_lowercase().ends_with(".exe") {
                    let name = link.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                    out.push((file_name_lower(&target), name, target));
                }
            }
        }
    }
    // One entry per program (several shortcuts can point at the same exe), listed by name.
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out.dedup_by(|a, b| a.0 == b.0);
    out.sort_by_key(|a| a.1.to_lowercase());
    out
}

fn collect_links(dir: &Path, out: &mut Vec<PathBuf>, depth: u32) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_links(&path, out, depth + 1);
        } else if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("lnk")) {
            out.push(path);
        }
    }
}

unsafe fn resolve_link(path: &Path) -> Option<String> {
    let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
    let persist: IPersistFile = link.cast().ok()?;
    let wide: Vec<u16> = path.as_os_str().encode_wide_null();
    persist.Load(PCWSTR(wide.as_ptr()), STGM_READ).ok()?;
    let mut buf = [0u16; 1024];
    link.GetPath(&mut buf, std::ptr::null_mut(), 0).ok()?;
    let text = |b: &[u16]| String::from_utf16_lossy(&b[..b.iter().position(|&c| c == 0).unwrap_or(0)]);
    let target = text(&buf);
    if target.is_empty() {
        return None;
    }
    let mut args = [0u16; 1024];
    let _ = link.GetArguments(&mut args);
    Some(started_program(&target, &text(&args)))
}

/// Discord and others start through an updater: `Update.exe --processStart Discord.exe`. The program is the second.
fn started_program(target: &str, args: &str) -> String {
    let mut words = args.split_whitespace();
    let started = words
        .find_map(|w| w.strip_prefix("--processStart").map(|rest| rest.trim_start_matches('=').to_string()))
        .map(|rest| if rest.is_empty() { words.next().unwrap_or("").to_string() } else { rest });
    match started.map(|s| s.trim_matches('"').to_string()).filter(|s| s.to_lowercase().ends_with(".exe")) {
        Some(name) => Path::new(target).with_file_name(name).to_string_lossy().into_owned(),
        None => target.to_string(),
    }
}

trait EncodeWideNull {
    fn encode_wide_null(&self) -> Vec<u16>;
}

impl EncodeWideNull for std::ffi::OsStr {
    fn encode_wide_null(&self) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        self.encode_wide().chain(std::iter::once(0)).collect()
    }
}

/// Opens a URL in the default browser.
pub fn open_url(url: &str) {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let wide: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
    let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
    unsafe {
        ShellExecuteW(None, PCWSTR(verb.as_ptr()), PCWSTR(wide.as_ptr()), None, None, SW_SHOWNORMAL);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shortcut_to_an_updater_names_the_program_it_starts() {
        let updater = r"C:\Users\a\AppData\Local\Discord\Update.exe";
        let discord = r"C:\Users\a\AppData\Local\Discord\Discord.exe";
        assert_eq!(started_program(updater, "--processStart Discord.exe"), discord);
        assert_eq!(started_program(updater, "--processStart \"Discord.exe\" --a x"), discord);
        assert_eq!(started_program(updater, "--checkForUpdate"), updater);
        assert_eq!(started_program(r"C:\Steam\steam.exe", ""), r"C:\Steam\steam.exe");
    }
}
