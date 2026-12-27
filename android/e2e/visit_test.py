"""One whole visit: Vào for "5 minutes", the timer, the one-minute banner, the last seconds, the burst, "Hết giờ".

Needs a DEBUG build: only that one honours the shortened minute, which makes the visit last 70 seconds.
    python android/e2e/visit_test.py --apk app-debug.apk [--shots dir]
"""
import argparse
import re
import sys
import time
from pathlib import Path

import emulator_test as t
from emulator_test import PKG, adb, check, dump_ui, overlay_visible, screenshot, shell

APP = "com.google.android.youtube"


def front():
    return shell("dumpsys window | grep mCurrentFocus", check=False)


def overlays():
    return len(re.findall(r"ty=(?:2032|ACCESSIBILITY_OVERLAY)", shell("dumpsys window windows", check=False)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--shots")
    args = parser.parse_args()
    if args.shots:
        Path(args.shots).mkdir(parents=True, exist_ok=True)

    shell("settings put global dopadam_visit_minute_ms 14000")
    shell(f"pm grant {APP} android.permission.POST_NOTIFICATIONS", check=False)  # its own dialog would cover it
    adb("uninstall", PKG, check=False)
    adb("install", "-g", args.apk)
    shell(f"am start -n {PKG}/.MainActivity --es route overview")
    time.sleep(4)
    shell(f"settings put secure enabled_accessibility_services {PKG}/{PKG}.service.GuardService")
    shell("settings put secure accessibility_enabled 1")
    time.sleep(2)
    shell("input keyevent KEYCODE_HOME")
    time.sleep(1)
    shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")
    time.sleep(8)
    started = [0.0]

    def enter():
        assert overlay_visible(), "no wall over the app"
        shell("input tap 796 2100")
        time.sleep(1)
        shell("input tap 240 963")
        started[0] = time.time()
        time.sleep(3)
        assert APP in front(), front()
        assert overlays() == 1, f"expected only the timer pill, found {overlays()} overlays"
        assert "Đập đang mở cho" in shell("dumpsys notification --noredact", check=False), "no countdown notification"

    check("Vào opens the app with a timer and a notification", enter)

    def banner():
        while time.time() - started[0] < 12:
            time.sleep(0.3)
        assert overlays() == 2, "no banner at one minute"
        screenshot(args.shots, "visit-1-banner.png")
        time.sleep(5)
        assert overlays() == 1, "the banner stayed"

    check("the banner drops at one minute and leaves", banner)

    def last_seconds():
        while time.time() - started[0] < 65:
            time.sleep(0.3)
        screenshot(args.shots, "visit-2-last-seconds.png")
        assert APP in front(), "the app must stay in front until the end"
        assert overlays() == 1, f"only the countdown, found {overlays()} overlays"

    check("the countdown runs over the app without taking its focus", last_seconds)

    def burst():
        while time.time() - started[0] < 75:
            time.sleep(0.3)
        assert f"{PKG}/" in front(), front()
        texts = [x for x, *_ in dump_ui()]
        assert any(x.startswith("Hết giờ") for x in texts), texts
        screenshot(args.shots, "visit-3-time-up.png")
        assert "Đập đang mở cho" not in shell("dumpsys notification --noredact", check=False), "the notification stayed"

    check("then DopaDam shows Hết giờ", burst)

    def counted_once():
        t.tap("Lên bờ", exact=True)
        time.sleep(1)
        assert PKG not in front(), front()
        shell(f"am start -n {PKG}/.MainActivity --es route overview")
        t.find("lần quay đầu", exact=True)
        nodes = [x for x, *_ in dump_ui()]
        assert nodes[nodes.index("lần quay đầu") - 1] == "0/1", nodes

    check("the end of the time is not counted as another opening", counted_once)

    def asked_again():
        shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")
        time.sleep(3)
        assert overlay_visible(), "the app opened freely after the time was over"

    check("opening the app again meets the wall", asked_again)
    shell("settings delete global dopadam_visit_minute_ms")
    print(f"\n{t.failures} step(s) failed" if t.failures else "\nAll visit checks passed")
    sys.exit(1 if t.failures else 0)


if __name__ == "__main__":
    main()
