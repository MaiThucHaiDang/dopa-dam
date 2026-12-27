#!/usr/bin/env python3
"""A running visit on the desktop, in about half a minute: pill, milestone, last seconds, time-up wall.

    visit_flow.py --agent /path/to/debug/dopadam

Needs a DEBUG build: only that one honours DOPADAM_VISIT_MINUTE_MS. The visit is written to the
database, so the test does not depend on the layout of the warning. Same private GNOME Shell and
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

MINUTE_MS = 14_000  # the one-minute mark comes 14 s before the end
VISIT_S = 20


def notice():
    return next((w for w in c.windows() if w["title"] == c.NOTICE_TITLE), None)


def size(w):
    return w["rect"]["width"], w["rect"]["height"]


def corner(w):
    r = w["rect"]
    return w["above"] and r["y"] <= 64 and abs(1280 - (r["x"] + r["width"]) - 16) <= 4


def flow(run):
    agentctl.seed(run.data, {c.TARGET_EXE: "entertainment"}, kv={"onboarded": "1"})
    ends = int(time.time() * 1000) + 90_000
    db = sqlite3.connect(os.path.join(run.data, "dopadam.db"))
    db.execute("INSERT INTO allow_windows(object, expires_at) VALUES(?, ?)", (c.TARGET_EXE, ends))
    db.commit()
    db.close()
    run.target = agentctl.start_program([c.TARGET_EXE], os.path.join(run.dir, "target.log"))
    c.need("target program comes to the front", c.wait_for(lambda: (w := c.target()) and w["focused"], 10))
    run.agent = agentctl.start(run.args.agent, run.data, os.path.join(run.dir, "agent.log"),
                               extra_env={"DOPADAM_VISIT_MINUTE_MS": MINUTE_MS})
    n = c.wait_for(notice, 12)
    c.need("the timer pill shows while the visit runs", n)
    time.sleep(1.5)
    n = notice()
    run.shot("pill")
    c.check("the pill is small", n and size(n) == (190, 58), str(n and size(n)))
    c.check("the pill sits in the top-right corner, above", n and corner(n), str(n))
    c.check("the program keeps the keyboard", c.target()["focused"] and not n["focused"])

    # Nearly over: the milestone, then the last seconds.
    ends = int(time.time() * 1000) + VISIT_S * 1000
    db = sqlite3.connect(os.path.join(run.data, "dopadam.db"), timeout=5)
    db.execute("UPDATE allow_windows SET expires_at = ?", (ends,))
    db.commit()
    db.close()
    left = lambda: ends / 1000 - time.time()
    b = c.wait_for(lambda: (w := notice()) and size(w)[0] == 380 and w, left() - 10)
    time.sleep(1)
    run.shot("milestone")
    c.check("a banner announces the last minute", b and corner(notice()), str(b))
    f = c.wait_for(lambda: (w := notice()) and size(w) == (420, 300) and w, left() - 5)
    time.sleep(1)
    run.shot("last-seconds")
    c.check("the last seconds get the big countdown", f and corner(notice()), str(f))
    c.check("the program still keeps the keyboard", c.target()["focused"])
    time.sleep(max(0, left() - 2))
    run.shot("cracks")

    before = run.event_count()
    w = c.wait_for(c.warning_ready, left() + 5, 0.05)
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
