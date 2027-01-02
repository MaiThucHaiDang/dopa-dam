"""The day's budget is used up: a running visit ends, and the wall has no Vào any more.

Needs a DEBUG build (its database is written from outside) and the video app of build-fakes.sh. About a minute and a half.
    python android/e2e/budget_test.py --apk app-debug.apk --video fakevideo.apk [--shots dir]
"""
import argparse
import sqlite3
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import emulator_test as t
from emulator_test import PKG, adb, check, overlay_visible, screenshot, shell
from leave_test import APP, enter, front, left, start, wall

FILES = ("dopadam.db", "dopadam.db-wal", "dopadam.db-shm")


def use(minutes):
    """Writes today's entertainment minutes (the budget is 90) while the app is stopped, then starts the guard again."""
    shell(f"input keyevent KEYCODE_HOME; sleep 1; am force-stop {PKG}")
    day = shell("date -d @$(( $(date +%s) - 14400 )) +%Y-%m-%d").strip()
    with tempfile.TemporaryDirectory() as folder:
        for name in FILES:
            data = subprocess.run(["adb", "exec-out", f"run-as {PKG} cat databases/{name}"], capture_output=True, check=True).stdout
            Path(folder, name).write_bytes(data)
        db = sqlite3.connect(Path(folder, FILES[0]))
        db.execute("DELETE FROM usage_daily")
        db.execute("DELETE FROM allow_windows")
        db.execute("INSERT INTO usage_daily VALUES(?, ?, 'test', 'entertainment', ?, 0, 0)", (f"{day}|test|entertainment", day, minutes * 60))
        db.commit()
        db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        db.close()
        data = Path(folder, FILES[0]).read_bytes()
        shell(f"run-as {PKG} rm -f databases/{FILES[1]} databases/{FILES[2]}")
        subprocess.run(["adb", "shell", f"run-as {PKG} sh -c 'cat > databases/{FILES[0]}'"], input=data, check=True)
    shell(f"am start -n {PKG}/.MainActivity --es route overview")
    time.sleep(3)
    shell(f"settings put secure enabled_accessibility_services {PKG}/{PKG}.service.GuardService; settings put secure accessibility_enabled 1")
    time.sleep(2)
    shell("logcat -c; input keyevent KEYCODE_HOME")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--video", required=True)
    parser.add_argument("--shots")
    args = parser.parse_args()
    if args.shots:
        Path(args.shots).mkdir(parents=True, exist_ok=True)
    # Visits last three times as long as they say, so the budget is used up in the middle of one.
    shell("settings put global dopadam_visit_minute_ms 180000")
    adb("uninstall", APP, check=False)
    adb("install", "-g", args.video)
    start(args.apk)

    def visit_ends():
        use(89.5)
        wall(30)
        screenshot(args.shots, "budget-1-left.png")
        # Less than the shortest visit is left: one choice, across the whole sign.
        enter()
        time.sleep(75)
        left(f"{PKG}/")
        screenshot(args.shots, "budget-2-over.png")

    def no_way_in():
        use(90)
        wall(32)
        screenshot(args.shots, "budget-3-wall.png")
        shell("input tap 796 2177; sleep 0.8; input tap 240 963")
        time.sleep(2)
        assert overlay_visible(), f"something let it in: {front()}"
        shell("input keyevent KEYCODE_BACK")
        time.sleep(2)
        left("launcher")

    check("a visit ends when the day's budget is used up", visit_ends)
    shell("settings delete global dopadam_visit_minute_ms")
    check("after that the wall has no Vào", no_way_in)
    print(f"\n{t.failures} step(s) failed" if t.failures else "\nAll budget checks passed")
    sys.exit(1 if t.failures else 0)


if __name__ == "__main__":
    main()
