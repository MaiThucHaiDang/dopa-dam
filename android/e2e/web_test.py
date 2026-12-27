"""The optional web guard with a real Chrome, and a real entertainment app opened directly from its icon.

Needs an emulator image with Chrome and YouTube (google_apis_playstore) and a network.
    python android/e2e/web_test.py --apk path/to/app-release.apk [--shots dir]
"""
import argparse
import sys
import time
from pathlib import Path

import emulator_test as t
from emulator_test import PKG, adb, check, overlay_visible, screenshot, shell

SERVICES = ":".join(f"{PKG}/{PKG}.service.{s}" for s in ("GuardService", "WebGuardService"))
CHROME = "com.android.chrome"


def wait_overlay(shown, seconds=12):
    deadline = time.time() + seconds
    while time.time() < deadline:
        if overlay_visible() == shown:
            return True
        time.sleep(0.4)
    return False


def browse(url):
    shell(f"am start -a android.intent.action.VIEW -d '{url}' -p {CHROME}")


def front():
    return shell("dumpsys window | grep mCurrentFocus", check=False)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--shots")
    args = parser.parse_args()
    if args.shots:
        Path(args.shots).mkdir(parents=True, exist_ok=True)
    shot = lambda name: screenshot(args.shots, name)  # noqa: E731

    adb("uninstall", PKG, check=False)
    adb("install", "-g", args.apk)
    shell("echo 'chrome --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line")
    shell(f"am set-debug-app --persistent {CHROME}")
    # Chrome's own notification offer would cover the page.
    shell(f"pm grant {CHROME} android.permission.POST_NOTIFICATIONS", check=False)
    shell(f"am force-stop {CHROME}")
    shell("pm clear com.google.android.youtube", check=False)  # a first start, with its permission dialog
    shell(f"am start -n {PKG}/.MainActivity")  # tags the known apps that are installed
    time.sleep(4)
    shell(f"settings put secure enabled_accessibility_services {SERVICES}")
    shell("settings put secure accessibility_enabled 1")
    time.sleep(2)
    shell("logcat -c")

    def youtube_app():
        shell("input keyevent KEYCODE_HOME")
        time.sleep(1)
        shell("monkey -p com.google.android.youtube -c android.intent.category.LAUNCHER 1")
        assert wait_overlay(True), f"no warning over the YouTube app: {front()}"
        # On its first start YouTube asks for the notification permission under the warning; that must not count again.
        time.sleep(3)
        drawn = shell("logcat -d -s DopaDam", check=False).count("warning drawn")
        assert drawn == 1, f"one opening was asked about {drawn} times"
        shot("web-1-youtube-app.png")
        shell("input keyevent KEYCODE_BACK")
        assert wait_overlay(False), "the warning stayed after Back"

    check("the YouTube app opened directly is asked about", youtube_app)

    def other_site():
        browse("https://example.com/")
        assert not wait_overlay(True, 5), "a warning on example.com"
        shot("web-2-example.png")

    check("an ordinary site is left alone", other_site)

    def youtube_site():
        browse("https://m.youtube.com/")
        assert wait_overlay(True), f"no warning on youtube.com: {front()}"
        time.sleep(1)
        shot("web-3-youtube-site.png")

    check("youtube.com in Chrome is asked about", youtube_site)

    def exit_site():
        shell("input keyevent KEYCODE_BACK")
        assert wait_overlay(False), "the warning stayed after Back"
        time.sleep(3)
        shot("web-4-after-exit.png")
        assert not overlay_visible(), "asked again although the page was left"

    check("Thoát leaves the page and does not ask again", exit_site)

    def enter_site():
        browse("https://www.tiktok.com/")
        assert wait_overlay(True), "no warning on tiktok.com"
        time.sleep(11.5)  # second or third warning of the hour: 10 seconds
        # Positions on the 1080x2340 pixel_5 screen (they hold for a short name: a long one wraps to a third line); uiautomator would suspend the services.
        shell("input tap 164 1719")
        time.sleep(1)
        shell("input tap 167 2027")
        assert wait_overlay(False), "the warning stayed after Vào, 5 phút"
        browse("https://www.tiktok.com/about")
        assert not wait_overlay(True, 5), "asked again inside the 5 minutes"
        shot("web-5-allowed.png")

    check("tiktok.com in Chrome is asked about, and Vào opens it for 5 minutes", enter_site)

    def other_site_still_asked():
        browse("https://www.facebook.com/")
        assert wait_overlay(True), "Vào for tiktok.com also opened facebook.com"
        shell("input keyevent KEYCODE_HOME")
        assert wait_overlay(False), "the warning stayed over the home screen"

    check("the 5 minutes are for that site only", other_site_still_asked)
    print(shell("logcat -d -s DopaDam", check=False))
    print(f"\n{t.failures} step(s) failed" if t.failures else "\nAll web checks passed")
    sys.exit(1 if t.failures else 0)


if __name__ == "__main__":
    main()
