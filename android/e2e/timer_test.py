"""The "Làm việc khác" reminder must arrive on time while the phone sleeps, even if the app's process was killed.

Run it on an emulator after emulator_test.py (which installs the app, turns the service on and tags Settings).
It takes a little over two minutes: the shortest timer the app offers is 2 minutes.
    python android/e2e/timer_test.py
"""
import sys
import time

from emulator_test import PKG, TARGET_PKG, adb, overlay_visible, shell

LATE_LIMIT_S = 10
# Positions on the 1080x2340 pixel_5 screen. uiautomator cannot be used here: it suspends accessibility services while it
# runs, which takes the warning off the screen.
ALTERNATIVE, PUSH_UPS, MINUS, START = (320, 2100), (540, 1047), (226, 1400), (540, 1583)


def notification(text):
    return text in shell("dumpsys notification --noredact", check=False)


def touch(point):
    shell(f"input tap {point[0]} {point[1]}")
    time.sleep(0.7)


def main():
    adb("root", check=False)
    adb("wait-for-device")
    shell("input keyevent KEYCODE_HOME")
    time.sleep(1)
    shell(f"monkey -p {TARGET_PKG} -c android.intent.category.LAUNCHER 1")
    deadline = time.time() + 10
    while time.time() < deadline and not overlay_visible():
        time.sleep(0.5)
    time.sleep(1)
    time.sleep(2)  # the text arrives after the empty overlay
    touch(ALTERNATIVE)
    touch(PUSH_UPS)
    for _ in range(5):  # stops at 2 minutes
        touch(MINUS)
    touch(START)
    started = time.time() - 0.7
    assert "ActivityTimerReceiver" in shell("dumpsys alarm"), "no alarm was scheduled"
    pid = shell(f"pidof {PKG}").strip()
    # Only an image with root lets adb kill another app's process; without it the sleep is still tested.
    killed = "" == shell(f"kill -9 {pid} 2>&1", check=False).strip()
    try:
        shell("dumpsys battery unplug")
        shell("input keyevent KEYCODE_SLEEP")
        time.sleep(2)
        shell("dumpsys deviceidle enable all")
        shell("dumpsys deviceidle force-idle deep")
        state = shell("dumpsys deviceidle get deep").strip()
        assert state == "IDLE", f"the phone did not go into deep sleep ({state})"
        while time.time() - started < 120 + 60 and not notification("Xong 2 phút"):
            time.sleep(1)
        late = time.time() - started - 120
        assert notification("Xong 2 phút"), "no reminder a minute after the timer ended"
        assert -5 < late < LATE_LIMIT_S, f"the reminder was {late:.0f} s off"
        print(f"  ok    reminder arrived {late:+.0f} s from the end of the timer, phone asleep, process {'killed' if killed else 'alive'}")
    finally:
        shell("dumpsys deviceidle unforce")
        shell("dumpsys battery reset")
        shell("input keyevent KEYCODE_WAKEUP")
        shell("wm dismiss-keyguard", check=False)


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("  FAIL ", e)
        sys.exit(1)
