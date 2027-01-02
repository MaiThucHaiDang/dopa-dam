#!/usr/bin/env python3
"""A running visit on the desktop, in under a minute: pill, milestone, last seconds, time-up wall.

    visit_flow.py --agent /path/to/dopadam

The visit is written to the database, so the test does not depend on the layout of the warning. Same private GNOME Shell and
work folder as core_flow.py; exit status 0 when every check passed.
"""
import argparse
import os
import sqlite3
import subprocess
import sys
import time

import agentctl
import core_flow as c
import probe

def notice():
    return next((w for w in c.windows() if w["title"] == c.NOTICE_TITLE), None)


def size(w):
    return w["rect"]["width"], w["rect"]["height"]


def corner(w):
    r = w["rect"]
    return w["above"] and r["y"] <= 64 and abs(1280 - (r["x"] + r["width"]) - 16) <= 4


def end_in(run, seconds):
    """Moves the end of the running visit; returns the new end in seconds since the epoch."""
    ends = time.time() + seconds
    db = sqlite3.connect(os.path.join(run.data, "dopadam.db"), timeout=5)
    db.execute("UPDATE allow_windows SET expires_at = ?", (int(ends * 1000),))
    db.commit()
    db.close()
    return ends


def flow(run):
    agentctl.seed(run.data, {c.TARGET_EXE: "entertainment"}, kv={"onboarded": "1"})
    ends = int(time.time() * 1000) + 90_000
    db = sqlite3.connect(os.path.join(run.data, "dopadam.db"))
    db.execute("INSERT INTO allow_windows(object, expires_at) VALUES(?, ?)", (c.TARGET_EXE, ends))
    db.commit()
    db.close()
    run.target = agentctl.start_program([c.TARGET_EXE], os.path.join(run.dir, "target.log"))
    c.need("target program comes to the front", c.wait_for(lambda: (w := c.target()) and w["focused"], 10))
    run.agent = agentctl.start(run.args.agent, run.data, os.path.join(run.dir, "agent.log"))
    n = c.wait_for(notice, 12)
    c.need("the timer pill shows while the visit runs", n)
    time.sleep(1.5)
    n = notice()
    run.shot("pill")
    c.check("the pill is small", n and size(n) == (190, 58), str(n and size(n)))
    c.check("the pill sits in the top-right corner, above", n and corner(n), str(n))
    c.check("the program keeps the keyboard", c.target()["focused"] and not n["focused"])

    # "Đóng đập" on the pill: the program goes away, no wall, nothing counted. Then a new visit.
    before = run.event_count()
    r = n["rect"]
    probe.call("click", x=r["x"] + r["width"] // 2, y=r["y"] + r["height"] // 2)
    c.check("'Đóng đập' puts the program away", c.wait_for(lambda: c.target()["minimized"], 4))
    time.sleep(2.5)
    run.shot("closed")
    c.check("closing the visit is not an opening and drops no wall", run.event_count() == before and c.warning() is None)
    c.check("the timer goes with the visit", notice() is None)
    db = sqlite3.connect(os.path.join(run.data, "dopadam.db"), timeout=5)
    db.execute("INSERT OR REPLACE INTO allow_windows(object, expires_at) VALUES(?, ?)", (c.TARGET_EXE, int(time.time() * 1000) + 90_000))
    db.commit()
    db.close()
    probe.call("activate", id=c.target()["id"])
    c.need("the timer is back with a new visit", c.wait_for(notice, 6))

    # The one-minute mark, then the last seconds.
    end_in(run, 62)
    b = c.wait_for(lambda: (w := notice()) and size(w) == (380, 130) and w, 6)
    time.sleep(1)
    run.shot("milestone")
    c.check("a banner announces the last minute", b and corner(notice()), str(notice()))
    ends = end_in(run, 13)
    left = lambda: ends - time.time()
    f = c.wait_for(lambda: (w := notice()) and size(w) == (420, 300) and w, left() - 5)
    time.sleep(1)
    run.shot("last-seconds")
    c.check("the last seconds get the big countdown", f and corner(notice()), str(f))
    c.check("the program still keeps the keyboard", c.target()["focused"])
    time.sleep(max(0, left() - 2))
    run.shot("cracks")

    before = run.event_count()
    w = c.wait_for(c.warning_ready, max(0, left()) + 5, 0.05)
    c.need("the time-up wall comes when the time is over", w)
    c.check("it comes on time", left() > -2.5, f"{-left():.1f} s late")
    time.sleep(0.5)
    run.shot("burst")
    c.check("the program goes away behind the water", c.wait_for(lambda: c.target()["minimized"], 4))
    c.check("the timer is gone", c.wait_for(lambda: notice() is None, 3))
    time.sleep(2.5)
    run.shot("time-up")
    c.check("running out of time is not a new opening", run.event_count() == before)
    probe.call("key", keys=["Escape"])
    c.check("Esc closes the time-up wall", c.wait_for(lambda: c.warning() is None, 5))
    time.sleep(1.5)
    probe.call("activate", id=c.target()["id"])
    c.check("opening the program again asks again", c.wait_for(c.warning_ready, 8))
    run.shot("asks-again")

    # The day's budget (90 minutes) is used up in the middle of a visit: it ends, and the wall has no Vào any more.
    probe.call("key", keys=["Escape"])
    c.wait_for(lambda: c.warning() is None, 5)
    time.sleep(1.5)
    db = sqlite3.connect(os.path.join(run.data, "dopadam.db"), timeout=5)
    db.execute("INSERT OR REPLACE INTO allow_windows(object, expires_at) VALUES(?, ?)", (c.TARGET_EXE, int(time.time() * 1000) + 600_000))
    db.commit()
    probe.call("activate", id=c.target()["id"])
    c.need("a visit runs again", c.wait_for(notice, 6))
    day = time.strftime("%Y-%m-%d", time.localtime(time.time() - 4 * 3600))
    db.execute("INSERT INTO usage_daily(id, day, device_id, tag, seconds, updated_at, dirty) VALUES('t', ?, 't', 'entertainment', 5400, 0, 0)", (day,))
    db.commit()
    db.close()
    c.check("it ends when the day's budget is used up", c.wait_for(c.warning_ready, 6))
    time.sleep(3)
    run.shot("budget-time-up")
    probe.call("key", keys=["Escape"])
    c.wait_for(lambda: c.warning() is None, 5)
    time.sleep(1.5)
    probe.call("activate", id=c.target()["id"])
    c.need("opening the program asks again", c.wait_for(c.warning_ready, 8))
    time.sleep(1)
    run.shot("no-entry")
    c.need("Thoát is found on that wall", run.layout_ok() is not None)
    events = run.db("SELECT COUNT(*) FROM intercept_events WHERE decision = 'enter'")
    time.sleep(30)
    run.click(c.VAO)
    time.sleep(0.6)
    run.click(c.FIVE_MINUTES)
    time.sleep(1.5)
    c.check("there is no Vào on it", c.warning() and run.db("SELECT COUNT(*) FROM intercept_events WHERE decision = 'enter'") == events)
    probe.call("key", keys=["Escape"])
    c.check("Thoát still works", c.wait_for(lambda: c.warning() is None, 5))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--agent", default=os.environ.get("DOPADAM_AGENT_BIN"))
    args = ap.parse_args()
    if not args.agent or not os.access(args.agent, os.X_OK):
        ap.error("pass the agent binary with --agent or DOPADAM_AGENT_BIN")
    args.agent = os.path.abspath(args.agent)
    if subprocess.run([c.SESSION, "start"], capture_output=True).returncode != 0:
        print("could not start the private GNOME Shell (already running, or see shell.log)", file=sys.stderr)
        return 1
    run = c.Run(args)
    try:
        flow(run)
    except c.Stop as e:
        print(f"stopped: the rest of the flow depends on '{e}'")
    except Exception as e:
        c.check("run finished without an exception", False, repr(e))
    finally:
        run.cleanup()
        subprocess.run([c.SESSION, "stop"])
    failed = [r for r in c.results if not r[1]]
    print(f"\n{len(c.results) - len(failed)}/{len(c.results)} checks passed; screenshots and logs in {run.dir}")
    return 1 if failed or not c.results else 0


if __name__ == "__main__":
    sys.exit(main())
