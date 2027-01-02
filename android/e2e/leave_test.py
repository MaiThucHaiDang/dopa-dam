"""A film must not go on behind the wall, after Thoát or after the time is over: not below, not floating, not as sound.

Uses a stand-in video app (build-fakes.sh) that floats and plays in the background like a paid YouTube does.
Needs a DEBUG build of DopaDam, for the shortened minute.
    python android/e2e/leave_test.py --apk app-debug.apk --video fakevideo.apk
"""
import argparse
import sys
import time

import emulator_test as t
from emulator_test import PKG, adb, check, overlay_visible, shell

APP = "com.zhiliaoapp.musically"
MINUTE_MS = 3000
VISIT_S = 5 * MINUTE_MS / 1000


def front():
    return shell("dumpsys window | grep mCurrentFocus", check=False)


def floating():
    return "mode=pinned" in shell("dumpsys activity activities", check=False)


def video_log():
    lines = [x.split(": ", 1)[1].strip() for x in adb("logcat", "-d", "-s", "FAKETOK:I").splitlines() if ": " in x]
    return lines


def playing():
    states = [x for x in video_log() if x.startswith("playing")]
    return bool(states) and states[-1] == "playing true"


def open_app():
    shell(f"monkey -p {APP} -c android.intent.category.LAUNCHER 1")


def wall(lock):
    """Opens the app and waits until Vào can be pressed."""
    shell("input keyevent KEYCODE_HOME")
    time.sleep(2)
    open_app()
    time.sleep(lock + 2)
    assert overlay_visible(), "no wall over the app"


def enter():
    shell("input tap 796 2177; sleep 0.8; input tap 240 963")
    time.sleep(2.5)
    assert APP in front(), front()
    assert playing(), video_log()[-4:]


def left(where):
    assert not overlay_visible(), "the wall stayed"
    assert where in front(), front()
    assert not floating(), "the film floats"
    assert not playing(), video_log()[-6:]


def start(apk):
    adb("uninstall", PKG, check=False)
    adb("install", "-g", apk)
    shell(f"am start -n {PKG}/.MainActivity --es route overview")
    time.sleep(4)
    shell(f"settings put secure enabled_accessibility_services {PKG}/{PKG}.service.GuardService; settings put secure accessibility_enabled 1")
    time.sleep(2)
    shell(f"am force-stop {APP}; logcat -c; input keyevent KEYCODE_HOME")


def at_the_wall():
    wall(3)
    assert "CoverActivity" in shell("dumpsys activity activities | grep -i topResumedActivity", check=False), "the app is still in front"
    assert not playing(), "it plays behind the wall"
    shell("input keyevent KEYCODE_BACK")
    time.sleep(2)
    left("launcher")


def home_button():
    wall(3)
    shell("input keyevent KEYCODE_HOME")
    time.sleep(2)
    left("launcher")


def whole_visit():
    wall(10)
    enter()
    time.sleep(VISIT_S + 1.5)
    left(f"{PKG}/")


def floating_at_the_end():
    wall(5)
    enter()
    shell("input keyevent KEYCODE_HOME")
    time.sleep(2)
    assert floating(), "a film may float while the visit lasts"
    time.sleep(VISIT_S + 4)
    left(f"{PKG}/")


def closed_early():
    wall(10)
    enter()
    # The floating timer, then the button it opens.
    shell("input tap 840 172; sleep 1; input tap 935 182")
    time.sleep(2)
    left("launcher")


def sheet_over_it():
    wall(10)
    enter()
    shell("input tap 540 1200")
    time.sleep(VISIT_S + 2)
    left(f"{PKG}/")


def watch():
    """A video opened from a notification, in an app that runs already: the wall is there before it has loaded."""
    shell(f"input keyevent KEYCODE_HOME; sleep 2; logcat -c; am start -n {APP}/.Watch")
    time.sleep(1.8)
    assert overlay_visible(), "no wall over the video"


def left_while_loading():
    wall(3)
    shell("input keyevent KEYCODE_BACK")
    time.sleep(3)
    watch()
    shell("input keyevent KEYCODE_BACK")
    time.sleep(7)
    assert "loaded" in video_log(), video_log()
    left("launcher")


def behind_the_wall_and_back():
    watch()
    time.sleep(13)
    assert "loaded" in video_log(), video_log()
    assert not playing(), "it plays behind the wall"
    enter()
    assert video_log().count("watch created") == 1, "another video than the one asked for"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--video", required=True)
    parser.add_argument("--part", type=int, choices=(1, 2, 3), help="only these steps, about a minute")
    args = parser.parse_args()
    shell(f"settings put global dopadam_visit_minute_ms {MINUTE_MS}")
    adb("uninstall", APP, check=False)
    adb("install", "-g", args.video)
    # Each part starts anew: the lock of Vào grows with every opening.
    parts = [
        [
            ("behind the wall it has been left and is silent; Thoát leaves nothing floating", at_the_wall),
            ("the Home button at the wall leaves nothing floating", home_button),
            ("Vào brings it back, and the end of the time really ends it", whole_visit),
        ],
        [
            ("floating over the home screen it is closed when the time is over", floating_at_the_end),
            ("Đóng đập leaves nothing floating", closed_early),
            ("a share sheet over it does not stop the time", sheet_over_it),
        ],
        [
            ("left while it was still loading, a video from a notification never starts", left_while_loading),
            ("it waits behind the wall, and Vào comes back to that very video", behind_the_wall_and_back),
        ],
    ]
    for number, steps in enumerate(parts, 1):
        if args.part in (None, number):
            start(args.apk)
            for name, step in steps:
                check(name, step)
    shell("settings delete global dopadam_visit_minute_ms")
    print(f"\n{t.failures} step(s) failed" if t.failures else "\nAll leave checks passed")
    sys.exit(1 if t.failures else 0)


if __name__ == "__main__":
    main()
