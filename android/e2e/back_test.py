"""Leaving the wall goes back to where the user was: the chat whose link opened the app, or the page before the site.

Needs a DEBUG build of DopaDam (for the shortened minute), the two apps of build-fakes.sh, Chrome and a network.
    python android/e2e/back_test.py --apk app-debug.apk --fakes DIR [--part 1|2]
"""
import argparse
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import emulator_test as t
from emulator_test import PKG, adb, check, overlay_visible, shell
from leave_test import APP, MINUTE_MS, VISIT_S, floating, front, playing
from web_test import CHROME, SERVICES, browse, wait_overlay

CHAT = "com.example.fakechat"
LINKS = {"app": 300, "inside": 900, "web": 1500}


def chat_log():
    return [x.rsplit(" ", 1)[1].strip() for x in adb("logcat", "-d", "-s", "FAKECHAT:I").splitlines() if "FAKECHAT:" in x]


def open_chat():
    shell(f"input keyevent KEYCODE_HOME; am force-stop {CHAT}; sleep 1; logcat -c; am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n {CHAT}/.List")
    time.sleep(2.5)
    assert f"{CHAT}.Chat" in front(), front()


def tap_link(which, wall=12):
    shell(f"input tap 500 {LINKS[which]}")
    assert wait_overlay(True, wall), f"no wall: {front()}"
    time.sleep(1.5)


def in_chat():
    assert not overlay_visible(), "a wall is there"
    assert f"{CHAT}.Chat" in front(), front()
    assert chat_log().count("create") == 1, "the chat was opened anew instead of brought back"


def thoat():
    shell("input keyevent KEYCODE_BACK")
    time.sleep(3)


def to_other_app():
    open_chat()
    tap_link("app")
    thoat()
    in_chat()
    assert not floating() and not playing(), "the film goes on"


def inside_the_chat():
    open_chat()
    tap_link("inside")
    thoat()
    if t.BY_USAGE:
        # Nobody can press the back key there: the chat app starts anew.
        assert not overlay_visible() and CHAT in front(), front()
        open_chat()
        return
    in_chat()


def from_home():
    shell(f"input keyevent KEYCODE_HOME; sleep 2; monkey -p {APP} -c android.intent.category.LAUNCHER 1")
    assert wait_overlay(True), "no wall"
    time.sleep(1.5)
    thoat()
    assert "launcher" in front(), front()


def home_button():
    open_chat()
    tap_link("app")
    shell("input keyevent KEYCODE_HOME")
    time.sleep(2.5)
    assert "launcher" in front(), front()


def after_the_time():
    open_chat()
    tap_link("app")
    time.sleep(31)
    shell("input tap 796 2177; sleep 0.8; input tap 240 963")
    time.sleep(VISIT_S + 4)
    assert f"{PKG}/" in front(), front()
    shell("input keyevent KEYCODE_BACK")
    time.sleep(2)
    in_chat()


def link_to_the_web():
    open_chat()
    tap_link("web", 20)
    thoat()
    time.sleep(1)
    in_chat()


def page_before(url):
    browse(url)
    time.sleep(4)
    assert not overlay_visible(), "a wall on an ordinary page"
    Page.hits.clear()
    shell("input tap 500 900")
    assert wait_overlay(True, 20), f"no wall over the site: {front()}"
    time.sleep(1.5)
    thoat()
    time.sleep(1)
    assert not overlay_visible(), "asked again although the page was left"
    assert CHROME in front(), front()
    # The page says so itself when it is shown.
    assert "/shown" in Page.hits, f"not back on the page: {Page.hits}"


class Page(BaseHTTPRequestHandler):
    hits = []

    def do_GET(self):  # noqa: N802
        Page.hits.append(self.path)
        self.send_response(200)
        self.send_header("content-type", "text/html")
        self.end_headers()
        target = ' target="_blank"' if "tab" in self.path else ""
        self.wfile.write(f"""<meta name=viewport content="width=device-width"><style>a{{display:block;height:100vh;font-size:40px}}</style>
<a href="https://www.tiktok.com/about"{target}>LINK</a>
<script>onpageshow=()=>fetch('/shown');document.onvisibilitychange=()=>document.hidden||fetch('/shown')</script>""".encode())

    def log_message(self, *args):
        pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--fakes", required=True)
    parser.add_argument("--part", type=int, choices=(1, 2))
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", 0), Page)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f"http://10.0.2.2:{server.server_port}"
    shell(f"settings put global dopadam_visit_minute_ms {MINUTE_MS}")
    for pkg, apk in ((APP, "fakevideo"), (CHAT, "fakechat")):
        adb("uninstall", pkg, check=False)
        adb("install", "-g", f"{args.fakes}/{apk}.apk")
    shell("echo 'chrome --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line")
    shell(f"am set-debug-app --persistent {CHROME}; pm grant {CHROME} android.permission.POST_NOTIFICATIONS", check=False)
    parts = [
        [
            ("Thoát goes back to the chat whose link opened the app", to_other_app),
            ("also when the app opened inside the chat's own task", inside_the_chat),
            ("opened from the home screen it goes there", from_home),
            ("the Home button at the wall still means home", home_button),
            ("after the time is over, Lên bờ goes back to the chat", after_the_time),
        ],
        [
            ("a link from the chat to the web goes back to the chat", link_to_the_web),
            ("a link on a page goes back to that page", lambda: page_before(f"{site}/page")),
            ("a link in a tab of its own goes back to the page's tab", lambda: page_before(f"{site}/tab")),
        ],
    ]
    for number, steps in enumerate(parts, 1):
        if args.part not in (None, number):
            continue
        adb("uninstall", PKG, check=False)
        adb("install", "-g", args.apk)
        shell(f"am force-stop {CHROME}; am start -n {PKG}/.MainActivity --es route overview")
        time.sleep(4)
        t.start_guard(SERVICES)
        for name, step in steps:
            check(name, step)
    shell("settings delete global dopadam_visit_minute_ms")
    print(f"\n{t.failures} step(s) failed" if t.failures else "\nAll back checks passed")
    sys.exit(1 if t.failures else 0)


if __name__ == "__main__":
    main()
