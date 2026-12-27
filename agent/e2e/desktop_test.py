"""Desktop check of the Windows agent: tags Notepad as entertainment, opens it, checks that the
warning window covers it, presses Enter (= Thoát) and checks the decision and that Notepad was
minimized.

The agent runs hidden with a temporary data folder and without starting with Windows. Its
native messaging registry entry is removed at the end.

Usage: python agent/e2e/desktop_test.py [--shot out.png]   (--shot also saves out-after.png once Notepad is minimized)
Needs the debug build (cd agent && npm run build:ui && cd src-tauri && cargo build --features tauri/custom-protocol;
without that feature a debug build loads its windows from the dev server on localhost:1420) and Pillow.
"""
import argparse
import ctypes
import os
import sqlite3
import subprocess
import sys
import tempfile
import time
from ctypes import wintypes
from pathlib import Path

AGENT = Path(__file__).resolve().parents[1] / "src-tauri" / "target" / "debug" / "dopadam.exe"
REG_KEYS = [
    r"HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.dang.dopadam",
    r"HKCU\Software\Google\Chrome\NativeMessagingHosts\com.dang.dopadam",
]
user32 = ctypes.windll.user32
user32.SetProcessDPIAware()  # window and monitor rectangles in physical pixels
CDP_PORT = 9334


def wait(fn, what, timeout=20):
    deadline = time.time() + timeout
    while time.time() < deadline:
        value = fn()
        if value:
            return value
        time.sleep(0.3)
    raise AssertionError(f"timed out waiting for {what}")


def query(db, sql, *args):
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        return con.execute(sql, args).fetchall()
    finally:
        con.close()


def foreground_title():
    hwnd = user32.GetForegroundWindow()
    buf = ctypes.create_unicode_buffer(256)
    user32.GetWindowTextW(hwnd, buf, 256)
    return hwnd, buf.value


def find_window(title_part):
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def cb(hwnd, _):
        buf = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(hwnd, buf, 256)
        if title_part in buf.value and user32.IsWindowVisible(hwnd):
            found.append(hwnd)
        return True

    user32.EnumWindows(cb, 0)
    return found[0] if found else None


def press_enter():
    VK_RETURN, KEYUP = 0x0D, 0x0002
    user32.keybd_event(VK_RETURN, 0, 0, 0)
    user32.keybd_event(VK_RETURN, 0, KEYUP, 0)


class RECT(ctypes.Structure):
    _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long), ("right", ctypes.c_long), ("bottom", ctypes.c_long)]


def describe_foreground():
    """Title, class, visibility and owning exe of the foreground window: tells which DopaDam window holds it."""
    hwnd = user32.GetForegroundWindow()
    title = ctypes.create_unicode_buffer(256)
    user32.GetWindowTextW(hwnd, title, 256)
    cls = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, cls, 256)
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return f"hwnd={hwnd} title={title.value!r} class={cls.value!r} visible={bool(user32.IsWindowVisible(hwnd))} pid={pid.value}"


def click_window(hwnd):
    """A real left click in the middle of the window's title bar, like a user bringing it to the front."""
    r = RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    x, y = (r.left + r.right) // 2, r.top + 12
    user32.SetCursorPos(x, y)
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP = 0x0002, 0x0004
    user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)


failures = 0


def check(name, fn):
    global failures
    try:
        fn()
        print(f"  ok    {name}")
    except Exception as e:  # noqa: BLE001 - report every failing step
        failures += 1
        print(f"  FAIL  {name}\n        {e}")


CLICK_JS = """
const [port, label] = process.argv.slice(1);
const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((p) => p.url.includes("#/warning"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let id = 0;
const send = (method, params) => new Promise((ok) => { const n = ++id;
  const on = (e) => { const m = JSON.parse(e.data); if (m.id === n) { ws.removeEventListener("message", on); ok(m.result); } };
  ws.addEventListener("message", on); ws.send(JSON.stringify({ id: n, method, params })); });
const expression = `(() => { const b = [...document.querySelectorAll('.enter-area button')].find((b) => new RegExp(${JSON.stringify(label)}).test(b.textContent.trim()) && !b.disabled);
  if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`;
const at = (await send("Runtime.evaluate", { expression, returnByValue: true }))?.result?.value;
// Real input events: the warning ignores keyboard and scripted clicks (isTrusted, detail).
if (at) for (const type of ["mousePressed", "mouseReleased"])
  await send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
ws.close();
process.exit(at ? 0 : 1);
"""


def click_button(pattern):
    """A trusted click on a button of the warning's Vào area whose text matches the pattern."""
    return subprocess.run(["node", "--input-type=module", "-e", CLICK_JS, str(CDP_PORT), pattern], capture_output=True, timeout=15).returncode == 0


def client_rect(hwnd):
    """(x, y, width, height) of what the window really paints, without Windows' invisible frame."""
    r, p = RECT(), wintypes.POINT(0, 0)
    user32.GetClientRect(hwnd, ctypes.byref(r))
    user32.ClientToScreen(hwnd, ctypes.byref(p))
    return p.x, p.y, r.right, r.bottom


def agent_windows(pid, all_sizes=False):
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def cb(hwnd, _):
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and user32.IsWindowVisible(hwnd):
            x, y, w, h = client_rect(hwnd)
            if all_sizes or (w > 100 and h > 40):
                found.append((x, y, w, h))
        return True

    user32.EnumWindows(cb, 0)
    return found


def visit_flow(agent, db, shot):
    """Vào on a maximised program, the timer pill, the last-minute banner, the last seconds and the time-up wall."""
    screen = (user32.GetSystemMetrics(0), user32.GetSystemMetrics(1))
    scale = user32.GetDpiForSystem() / 96
    size = lambda w, h: (int(w * scale), int(h * scale))
    small = lambda: next((r for r in agent_windows(agent.pid) if r[2] < screen[0] // 2), None)
    wall = lambda: next((r for r in agent_windows(agent.pid) if r[2] >= screen[0] - 40), None)
    hwnd = find_window("Notepad") or find_window("Untitled")
    events = lambda: query(db, "SELECT COUNT(*) FROM intercept_events")[0][0]

    def snap(name):
        if shot:
            from PIL import ImageGrab

            ImageGrab.grab().save(str(Path(shot).with_name(f"{Path(shot).stem}-{name}.png")))

    def end_in(seconds):
        ends = time.time() + seconds
        con = sqlite3.connect(db, timeout=5)
        con.execute("UPDATE allow_windows SET expires_at = ? WHERE object = 'notepad.exe'", (int(ends * 1000),))
        con.commit()
        con.close()
        return ends

    def pill_shows(want, what, timeout):
        try:
            wait(lambda: (r := small()) and (r[2], r[3]) == size(*want), f"{what} {size(*want)}", timeout)
        except Exception as e:
            snap("missing-" + what.replace(" ", "-"))
            raise AssertionError(f"{e}; visible windows of the agent: {agent_windows(agent.pid, all_sizes=True)}") from e

    def corner():
        x, y, w, _ = small()
        right, top = screen[0] - (x + w), y
        assert abs(right - 16 * scale) <= 2 and abs(top - 16 * scale) <= 2, f"margins right={right} top={top}, want 16"

    def open_again(show):
        user32.ShowWindow(hwnd, show)
        time.sleep(0.5)
        if not wall():
            click_window(hwnd)  # Windows may refuse to activate it for a background test process

    def wall_covers():
        time.sleep(2)  # past the exit grace
        open_again(3)  # SW_MAXIMIZE
        wait(wall, "the wall", 15)
        time.sleep(1.5)
        snap("wall")
        assert wall() == (0, 0, *screen), f"the wall paints {wall()}, the screen is {screen}"

    def enter_keeps_maximized():
        wait(lambda: click_button("^Vào$"), "Vào to unlock", 20)
        wait(lambda: click_button("phút$"), "a length to choose", 5)
        wait(lambda: query(db, "SELECT COUNT(*) FROM allow_windows")[0][0] == 1, "allow window", 5)
        time.sleep(1)
        assert not user32.IsIconic(hwnd), "Notepad is still minimised after Vào"
        assert user32.IsZoomed(hwnd), "Vào un-maximised Notepad"

    def pill():
        pill_shows((190, 58), "timer pill", 6)
        snap("pill")
        corner()

    def banner():
        end_in(61)
        pill_shows((380, 130), "last-minute banner", 6)
        time.sleep(0.8)
        snap("banner")
        corner()

    def time_up():
        before = events()
        ends = end_in(12)
        pill_shows((420, 300), "last seconds", 6)
        time.sleep(0.8)
        snap("last-seconds")
        corner()
        assert user32.GetForegroundWindow() == hwnd, "the countdown took the keyboard from the program"
        wait(wall, "the time-up wall", max(0, ends - time.time()) + 5)
        late = time.time() - ends
        assert -0.5 < late < 2.5, f"time-up wall {late:.1f} s after the end"
        wait(lambda: user32.IsIconic(hwnd), "Notepad minimised behind the flood", 4)
        time.sleep(2.5)
        snap("time-up")
        assert small() is None, f"the timer is still there: {small()}"
        assert events() == before, "running out of time was counted as a new opening"
        user32.keybd_event(0x1B, 0, 0, 0)
        user32.keybd_event(0x1B, 0, 0x0002, 0)
        wait(lambda: wall() is None, "Esc to close the time-up wall", 5)

    def asks_again():
        before = events()
        time.sleep(2)  # past the exit grace
        open_again(9)  # SW_RESTORE
        wait(lambda: events() == before + 1 and wall(), "the next warning", 15)

    check("the wall covers the whole screen", wall_covers)
    check("Vào lets the maximised program back as it was", enter_keeps_maximized)
    check("the timer pill shows in the corner", pill)
    check("a banner announces the last minute", banner)
    check("last seconds, time-up wall, no extra opening", time_up)
    check("opening the program again asks again", asks_again)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--shot", default=None)
    args = parser.parse_args()
    if not AGENT.exists():
        sys.exit(f"Agent not built: {AGENT}")

    data = Path(tempfile.mkdtemp(prefix="dopadam-desktop-"))
    db = data / "dopadam.db"
    env = dict(os.environ, DOPADAM_DATA_DIR=str(data), DOPADAM_NO_AUTOSTART="1", DOPADAM_QUIET="1", DOPADAM_WEBVIEW2_DEBUG_PORT=str(CDP_PORT))
    subprocess.run(["taskkill", "/IM", "dopadam.exe", "/F"], capture_output=True)  # no leftover agent may take over (single instance)
    time.sleep(1)
    agent = subprocess.Popen([str(AGENT), "--hidden"], env=env)
    notepad = None
    try:
        wait(lambda: db.exists() and query(db, "SELECT COUNT(*) FROM kv")[0][0] > 0, "agent database")

        def hidden_start_keeps_focus():
            time.sleep(8)  # WebView2 creates its controllers a few seconds after the database exists
            hwnd = user32.GetForegroundWindow()
            pid = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            print(f"        foreground 8 s after a hidden start: {describe_foreground()}")
            assert pid.value != agent.pid, "the agent started hidden took the foreground"

        check("starting hidden does not take the keyboard focus", hidden_start_keeps_focus)

        def tag_notepad():
            con = sqlite3.connect(db)
            now = int(time.time() * 1000)
            con.execute(
                "INSERT INTO tag_rules(id, kind, pattern, tag, delay_seconds, updated_at) VALUES('exe:notepad.exe', 'exe', 'notepad.exe', 'entertainment', NULL, ?)",
                (now,),
            )
            con.commit()
            con.close()

        check("tag notepad.exe as entertainment", tag_notepad)

        def warning_covers_notepad():
            nonlocal notepad
            notepad = subprocess.Popen(["notepad.exe"])
            hwnd = wait(lambda: find_window("Notepad") or find_window("Untitled"), "notepad window", 15)
            print(f"        foreground after Notepad started: {describe_foreground()}")
            click_window(hwnd)
            time.sleep(0.5)
            print(f"        foreground after the click: {describe_foreground()}")
            wait(lambda: query(db, "SELECT COUNT(*) FROM intercept_events WHERE object = 'notepad.exe'")[0][0] == 1, "warning event", 25)
            # The warning window is titled "DopaDam" and should be the foreground window.
            wait(lambda: foreground_title()[1] == "DopaDam", "warning window in front", 10)
            time.sleep(1.0)
            if args.shot:
                from PIL import ImageGrab

                ImageGrab.grab().save(args.shot)

        check("opening Notepad shows the warning in front", warning_covers_notepad)

        def enter_is_exit():
            press_enter()
            try:
                rows = wait(lambda: [r for r in query(db, "SELECT decision FROM intercept_events") if r[0]], "decision", 10)
            except AssertionError:
                if args.shot:
                    from PIL import ImageGrab

                    ImageGrab.grab().save(str(Path(args.shot).with_name(Path(args.shot).stem + "-failed.png")))
                print(f"        foreground window now: {describe_foreground()}")
                raise
            assert rows == [("exit",)], rows
            hwnd = wait(lambda: find_window("Notepad") or find_window("Untitled"), "notepad window", 5)
            wait(lambda: user32.IsIconic(hwnd), "Notepad minimized", 5)
            if args.shot:
                from PIL import ImageGrab

                time.sleep(0.5)
                ImageGrab.grab().save(str(Path(args.shot).with_name(Path(args.shot).stem + "-after.png")))

        check("Enter means Thoát: decision recorded and Notepad minimized", enter_is_exit)
        visit_flow(agent, db, args.shot)
    finally:
        subprocess.run(["taskkill", "/IM", "notepad.exe", "/F"], capture_output=True)
        agent.kill()
        agent.wait(timeout=10)
        for key in REG_KEYS:
            subprocess.run(["reg", "delete", key, "/f"], capture_output=True)
        time.sleep(0.5)
        import shutil

        shutil.rmtree(data, ignore_errors=True)

    print(f"\n{failures} step(s) failed" if failures else "\nAll desktop checks passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
