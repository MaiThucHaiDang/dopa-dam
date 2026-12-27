"""Accounts on an emulator against the stand-in server, with a real browser for "Đăng nhập bằng Google".

    node supabase/test/mock-server.mjs 54329          (first; the emulator reaches it as 10.0.2.2)
    python android/e2e/signin_test.py --apk app-debug.apk [--shots dir]
The debug APK is built with SUPABASE_URL=http://10.0.2.2:54329 and SUPABASE_ANON_KEY=test-key in secrets.properties.
"""
import argparse
import json
import sys
import time
import urllib.request
from pathlib import Path

import emulator_test as t
from emulator_test import PKG, adb, check, dump_ui, find, screenshot, shell, tap

SERVER = "http://127.0.0.1:54329"
CHROME = "com.android.chrome"


def call(path, body=None, token=None):
    headers = {"apikey": "test-key", "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    with urllib.request.urlopen(urllib.request.Request(SERVER + path, data, headers), timeout=10) as r:
        return json.loads(r.read() or "null")


def scroll_to(text, exact=False):
    for _ in range(9):
        for value, desc, center, _ in dump_ui():
            for v in (value, desc):
                if v and ((v == text) if exact else (text in v)) and center[1] < 1950:
                    return center
        shell("input swipe 540 1500 540 800 250")
        time.sleep(0.8)
    raise AssertionError(f"'{text}' not found while scrolling")


def press(text, exact=True):
    x, y = scroll_to(text, exact)
    shell(f"input tap {x} {y}")
    time.sleep(1)


def fill(label, value):
    press(label, exact=False)
    shell(f"input text '{value}'")
    time.sleep(0.5)
    shell("input keyevent KEYCODE_BACK")
    time.sleep(0.8)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--shots")
    args = parser.parse_args()
    if args.shots:
        Path(args.shots).mkdir(parents=True, exist_ok=True)
    email = f"ban{int(time.time())}@example.com"

    adb("uninstall", PKG, check=False)
    adb("install", "-g", args.apk)
    shell("echo 'chrome --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line")
    shell(f"am set-debug-app --persistent {CHROME}")
    shell(f"pm grant {CHROME} android.permission.POST_NOTIFICATIONS", check=False)
    shell(f"am start -n {PKG}/.MainActivity --es route me/account")
    find("Tài khoản và đồng bộ", timeout=30)

    def sign_up():
        fill("Email", email)
        fill("Mật khẩu", "matkhau1")
        screenshot(args.shots, "signin-1-form.png")
        press("Tạo tài khoản")
        scroll_to(f"Đã đăng nhập: {email}")
        screenshot(args.shots, "signin-2-signed-in.png")

    check("create an account with an e-mail", sign_up)

    def reached_server():
        token = call("/auth/v1/token?grant_type=password", {"email": email, "password": "matkhau1"})["access_token"]
        devices = call("/rest/v1/devices?select=*", token=token)
        assert [d["platform"] for d in devices] == ["android"], devices
        rules = call("/rest/v1/tag_rules?select=*", token=token)
        assert any(r["pattern"] == "com.google.android.youtube" for r in rules), rules

    check("the phone and its tags are on the server", reached_server)

    def wrong_password():
        press("Đăng xuất")
        fill("Email", email)
        fill("Mật khẩu", "saimatkhau")
        press("Đăng nhập")
        scroll_to("Sai email hoặc mật khẩu")

    check("signing out, and a wrong password says so", wrong_password)

    def google():
        shell(f"am force-stop {PKG}")
        shell(f"am start -n {PKG}/.MainActivity --es route me/account")
        find("Tài khoản và đồng bộ", timeout=30)
        press("Đăng nhập bằng Google")
        time.sleep(6)
        scroll_to("Đã đăng nhập: google@example.com")
        screenshot(args.shots, "signin-3-google.png")

    check("Google button: browser, back to the app, signed in", google)
    print(f"\n{t.failures} step(s) failed" if t.failures else "\nAll sign-in checks passed")
    sys.exit(1 if t.failures else 0)


if __name__ == "__main__":
    main()
