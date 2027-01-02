import { beforeEach, describe, expect, it } from "vitest";
import { dayKey, normalizeStudyRule, resumeVisibleMs } from "../src/core";
import {
  addAllowUrl,
  addUsage,
  applyDecision,
  autoExit,
  budgetView,
  clearLog,
  deleteStudyRule,
  endAtBudget,
  evaluateUrl,
  cancelPendingClose,
  interceptConfig,
  markPendingClose,
  offeredOptions,
  resolvePendingCloses,
  prune,
  recordWarning,
  removeAllowUrl,
  setDomainRule,
  setFriction,
  setProtection,
  setStudyRule,
  startStudy,
  stopStudy,
  studyStatus,
  takeExpiredWindows,
} from "../src/background/logic";
import { initialState, migrateState, type State } from "../src/background/state";

const TZ = 420;
const NOW = 1_791_810_000_000; // 2026-10-12 20:00 +07:00, a Monday
const MIN = 60_000;

let s: State;
beforeEach(() => {
  s = initialState("profile-1");
});

function warn(id: string, now: number) {
  return recordWarning(s, { id, object: "youtube.com", tag: "entertainment", url: "https://www.youtube.com/", now, tz: TZ });
}

describe("recordWarning", () => {
  it("escalates with the number of warnings in the last hour", () => {
    expect(warn("a", NOW).level).toBe(0);
    expect(warn("b", NOW + MIN).level).toBe(1);
    expect(warn("c", NOW + 2 * MIN).level).toBe(1);
    const d = warn("d", NOW + 3 * MIN);
    expect(d.level).toBe(2);
    expect(d.lockSeconds).toBe(20);
    expect(d.n).toBe(3);
    // An hour after the first ones, the window has slid.
    expect(warn("e", NOW + 3 * MIN + 61 * MIN).level).toBe(0);
  });

  it("returns the same event when the same warning page reloads", () => {
    const first = warn("a", NOW);
    const again = warn("a", NOW + 5000);
    expect(again).toBe(first);
    expect(s.events).toHaveLength(1);
  });

  it("goes to level 3 once the daily budget is used up", () => {
    addUsage(s, dayKey(NOW, TZ), "entertainment", 80 * 60);
    addUsage(s, dayKey(NOW, TZ), "game", 10 * 60);
    expect(budgetView(s, NOW, TZ)).toMatchObject({ usedMinutes: 90, over: true, remainingMinutes: 0 });
    const e = warn("a", NOW);
    expect(e.level).toBe(3);
    expect(e.lockSeconds).toBe(30);
  });

  it("goes to level 3 during a study session and remembers its label", () => {
    s.study.manual.push({ id: "m", start: NOW - MIN, end: NOW + 30 * MIN, label: "Ôn Hệ điều hành" });
    const e = warn("a", NOW);
    expect(e.level).toBe(3);
    expect(e.studyLabel).toBe("Ôn Hệ điều hành");
  });
});

describe("applyDecision", () => {
  it("refuses to enter while the button is still locked", () => {
    warn("a", NOW);
    expect(applyDecision(s, "a", { decision: "enter", allowMinutes: 5 }, NOW + 2000)).toEqual({ ok: false, error: "locked" });
  });

  it("opens an allow window for the matched site", () => {
    warn("a", NOW);
    const r = applyDecision(s, "a", { decision: "enter", allowMinutes: 15 }, NOW + 6000);
    expect(r.ok).toBe(true);
    expect(s.allowWindows).toEqual([{ object: "youtube.com", expiresAt: NOW + 6000 + 15 * MIN, headsUpSent: false, totalMs: 900_000 }]);
    expect(evaluateUrl(interceptConfig(s), "https://www.youtube.com/watch?v=x", NOW + 7000).intercept).toBe(false);
    expect(evaluateUrl(interceptConfig(s), "https://www.youtube.com/", NOW + 6000 + 15 * MIN).intercept).toBe(true);
  });

  it("only accepts the allow options of the event's level", () => {
    s.study.manual.push({ id: "m", start: NOW - MIN, end: NOW + 30 * MIN, label: null });
    warn("a", NOW);
    expect(applyDecision(s, "a", { decision: "enter", allowMinutes: 15 }, NOW + 31_000)).toEqual({ ok: false, error: "invalid" });
    expect(applyDecision(s, "a", { decision: "enter", allowMinutes: 10 }, NOW + 31_000).ok).toBe(true);
  });

  it("validates the alternative activity", () => {
    warn("a", NOW);
    expect(applyDecision(s, "a", { decision: "alternative", activity: "Ngủ", activityMinutes: 5 }, NOW).ok).toBe(false);
    expect(applyDecision(s, "a", { decision: "alternative", activity: "Hít đất", activityMinutes: 11 }, NOW).ok).toBe(false);
    expect(applyDecision(s, "a", { decision: "alternative", activity: "Hít đất", activityMinutes: 3 }, NOW).ok).toBe(true);
    expect(s.events[0]).toMatchObject({ decision: "alternative", activity: "Hít đất", activityMinutes: 3 });
  });

  it("lets Thoát through immediately and does not decide twice", () => {
    warn("a", NOW);
    expect(applyDecision(s, "a", { decision: "exit" }, NOW + 100).ok).toBe(true);
    expect(applyDecision(s, "a", { decision: "enter", allowMinutes: 5 }, NOW + 60_000)).toEqual({ ok: false, error: "already-decided" });
    expect(autoExit(s, "a", NOW + 70_000)).toBe(false);
  });

  it("records a closed tab as leaving", () => {
    warn("a", NOW);
    expect(autoExit(s, "a", NOW + 3000)).toBe(true);
    expect(s.events[0]).toMatchObject({ decision: "exit", decidedAt: NOW + 3000 });
  });
});

describe("allow windows", () => {
  it("expires windows and reports which sites", () => {
    s.allowWindows = [
      { object: "youtube.com", expiresAt: NOW, headsUpSent: true },
      { object: "tiktok.com", expiresAt: NOW + 1, headsUpSent: false },
    ];
    expect(takeExpiredWindows(s, NOW).map((w) => w.object)).toEqual(["youtube.com"]);
    expect(s.allowWindows.map((w) => w.object)).toEqual(["tiktok.com"]);
  });
});

describe("options", () => {
  it("needs confirmation to untag a site but not to tag one", () => {
    expect(setDomainRule(s, "youtube.com", "study", false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(setDomainRule(s, "youtube.com", "study", true, NOW, TZ).ok).toBe(true);
    expect(setDomainRule(s, "https://www.Instagram.com/reels", "entertainment", false, NOW, TZ)).toEqual({
      ok: true,
      pattern: "instagram.com",
    });
    expect(setDomainRule(s, "not a domain", "entertainment", false, NOW, TZ)).toEqual({ ok: false, error: "invalid" });
    expect(setDomainRule(s, "facebook.com", null, true, NOW, TZ).ok).toBe(true);
    expect(s.domainRules.map((r) => r.pattern)).toEqual(["instagram.com", "tiktok.com", "youtube.com"]);
  });

  it("locks tags and friction during a study session, but still allows adding a link", () => {
    s.study.manual.push({ id: "m", start: NOW - MIN, end: NOW + 30 * MIN, label: null });
    expect(setDomainRule(s, "reddit.com", "entertainment", true, NOW, TZ)).toEqual({ ok: false, error: "study-locked" });
    expect(setFriction(s, [10, 10, 20, 30], 90, true, NOW, TZ)).toEqual({ ok: false, error: "study-locked" });
    expect(setProtection(s, false, true, NOW, TZ)).toEqual({ ok: false, error: "study-locked" });
    expect(addAllowUrl(s, "https://youtu.be/abc", false)).toEqual({ ok: false, error: "needs-confirm" });
    expect(addAllowUrl(s, "https://youtu.be/abc", true).ok).toBe(true);
    expect(s.allowUrls).toEqual([{ kind: "video", id: "abc" }]);
  });

  it("rejects links that cannot be allowed and removes links without confirmation", () => {
    expect(addAllowUrl(s, "https://www.youtube.com/shorts/x", true)).toEqual({ ok: false, error: "invalid" });
    addAllowUrl(s, "https://www.youtube.com/playlist?list=PL9", true);
    expect(removeAllowUrl(s, { kind: "playlist", id: "PL9" }).ok).toBe(true);
    expect(s.allowUrls).toEqual([]);
  });

  it("asks for confirmation only when friction gets weaker", () => {
    expect(setFriction(s, [5, 10, 25, 40], 60, false, NOW, TZ).ok).toBe(true);
    expect(setFriction(s, [5, 10, 20, 40], 60, false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(setFriction(s, [5, 10, 25, 40], 120, false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(setFriction(s, [5, 10, 25, 40], 0, true, NOW, TZ).ok).toBe(true);
    expect(s.settings.budgetMinutes).toBe(0);
    expect(setFriction(s, [5, 10, 25, -1], 0, true, NOW, TZ)).toEqual({ ok: false, error: "invalid" });
  });

  it("needs confirmation to turn protection off and clear the log", () => {
    expect(setProtection(s, false, false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(setProtection(s, false, true, NOW, TZ).ok).toBe(true);
    expect(evaluateUrl(interceptConfig(s), "https://www.youtube.com/", NOW).intercept).toBe(false);
    expect(setProtection(s, true, false, NOW, TZ).ok).toBe(true);
    warn("a", NOW);
    expect(clearLog(s, false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(clearLog(s, true, NOW, TZ).ok).toBe(true);
    expect(s.events).toEqual([]);
  });

  it("refuses to clear the log during study, even when confirmed", () => {
    warn("a", NOW);
    expect(startStudy(s, 25, null, NOW, 0).ok).toBe(true);
    expect(clearLog(s, true, NOW, TZ)).toEqual({ ok: false, error: "study-locked" });
    expect(s.events).toHaveLength(1);
    expect(clearLog(s, true, NOW + 26 * MIN, TZ).ok).toBe(true);
  });

  it("cuts study labels by code points, not UTF-16 units", () => {
    const label = (n: number) => {
      s.study.manual = [];
      startStudy(s, 25, "a".repeat(n) + "😀", NOW, 0);
      return s.study.manual[0].label;
    };
    expect(label(59)).toBe("a".repeat(59) + "😀");
    expect(label(60)).toBe("a".repeat(60));
    const rule = { id: "", days: [1], start: "08:00", end: "09:00", label: "a".repeat(60) + "😀", exceptions: [] };
    expect(normalizeStudyRule(rule)?.label).toBe("a".repeat(60));
    expect(normalizeStudyRule({ ...rule, label: "a".repeat(59) + "😀" })?.label).toBe("a".repeat(59) + "😀");
  });
});

describe("study mode", () => {
  const weekdayEvening = { id: "", days: [1, 2, 3, 4, 5], start: "19:30", end: "22:00", label: "Giờ tự học", exceptions: [] };

  it("more study time goes after the planned end; a double click counts once", () => {
    const s = initialState("p");
    startStudy(s, 50, null, NOW, 0);
    startStudy(s, 50, null, NOW + 200, 0);
    expect(s.study.manual).toHaveLength(1);
    startStudy(s, 25, null, NOW + 10 * MIN, 0);
    expect(studyStatus(s, NOW + 60 * MIN, 0).endsAt).toBe(NOW + 75 * MIN);
  });

  it("starts a manual session and ends it early only with confirmation", () => {
    expect(startStudy(s, 3, null, NOW, 0)).toEqual({ ok: false, error: "invalid" });
    expect(stopStudy(s, true, NOW, TZ)).toEqual({ ok: false, error: "invalid" });
    expect(startStudy(s, 25, "  Ôn Hệ điều hành ", NOW, 0).ok).toBe(true);
    expect(studyStatus(s, NOW + MIN, TZ)).toEqual({ active: true, source: "manual", label: "Ôn Hệ điều hành", endsAt: NOW + 25 * MIN });
    expect(stopStudy(s, false, NOW + 10 * MIN, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(stopStudy(s, true, NOW + 10 * MIN, TZ).ok).toBe(true);
    expect(studyStatus(s, NOW + 10 * MIN, TZ).active).toBe(false);
    expect(s.study.manual[0].end).toBe(NOW + 10 * MIN);
  });

  it("adds weekly rules freely, locks weakening while they run, and ends early with an exception", () => {
    const added = setStudyRule(s, { ...weekdayEvening, days: [5, 1, 2, 3, 4] }, false, NOW, TZ);
    expect(added.ok).toBe(true);
    const rule = s.study.rules[0];
    expect(rule.id).not.toBe("");
    expect(rule.days).toEqual([1, 2, 3, 4, 5]);
    expect(studyStatus(s, NOW, TZ)).toMatchObject({ active: true, source: "rule", label: "Giờ tự học" });
    expect(setStudyRule(s, { ...rule, end: "21:00" }, true, NOW, TZ)).toEqual({ ok: false, error: "study-locked" });
    expect(deleteStudyRule(s, rule.id, true, NOW, TZ)).toEqual({ ok: false, error: "study-locked" });
    expect(setStudyRule(s, { ...rule, end: "22:30" }, false, NOW, TZ).ok).toBe(true);
    expect(stopStudy(s, true, NOW, TZ).ok).toBe(true);
    expect(s.study.rules[0].exceptions).toEqual(["2026-10-12"]);
    expect(studyStatus(s, NOW, TZ).active).toBe(false);
    // Outside study: skipping a later day is free, deleting needs the confirmation.
    expect(setStudyRule(s, { ...s.study.rules[0], exceptions: ["2026-10-12", "2026-10-14"] }, false, NOW, TZ).ok).toBe(true);
    expect(deleteStudyRule(s, rule.id, false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(deleteStudyRule(s, rule.id, true, NOW, TZ).ok).toBe(true);
    expect(s.study.rules).toEqual([]);
  });

  it("refuses rules that cannot be a window", () => {
    expect(setStudyRule(s, { ...weekdayEvening, days: [] }, false, NOW, TZ)).toEqual({ ok: false, error: "invalid" });
    expect(setStudyRule(s, { ...weekdayEvening, end: "19:30" }, false, NOW, TZ)).toEqual({ ok: false, error: "invalid" });
    expect(setStudyRule(s, { ...weekdayEvening, start: "25:00" }, false, NOW, TZ)).toEqual({ ok: false, error: "invalid" });
  });
});

describe("prune and migrate", () => {
  it("drops data older than two weeks", () => {
    warn("old", NOW - 15 * 24 * 60 * MIN);
    warn("new", NOW);
    addUsage(s, "2026-09-01", "entertainment", 60);
    addUsage(s, dayKey(NOW, TZ), "entertainment", 60);
    prune(s, NOW, TZ);
    expect(s.events.map((e) => e.id)).toEqual(["new"]);
    expect(Object.keys(s.usage)).toEqual([dayKey(NOW, TZ)]);
  });

  it("repairs malformed stored state", () => {
    const m = migrateState({ domainRules: [{ pattern: "x.com", tag: "bogus" }, { pattern: "y.com", tag: "game" }], settings: { lockSeconds: [1, 2] } }, "p");
    expect(m.domainRules).toEqual([{ pattern: "y.com", tag: "game" }]);
    expect(m.settings.lockSeconds).toEqual([5, 10, 20, 30]);
    expect(migrateState(null, "p").profileId).toBe("p");
  });
});

describe("setDomainRule on subdomains", () => {
  it("does not let a new subdomain rule weaken an inherited entertainment tag without confirmation", () => {
    expect(setDomainRule(s, "m.youtube.com", "work", false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(s.domainRules.some((r) => r.pattern === "m.youtube.com")).toBe(false);
    expect(setDomainRule(s, "m.youtube.com", "work", true, NOW, TZ).ok).toBe(true);
  });

  it("applies the study lock to the effective old tag", () => {
    s.study.manual.push({ id: "m", start: NOW - MIN, end: NOW + 30 * MIN, label: null });
    expect(setDomainRule(s, "m.youtube.com", "work", true, NOW, TZ)).toEqual({ ok: false, error: "study-locked" });
  });

  it("lets a stricter or equal subdomain rule through without confirmation", () => {
    expect(setDomainRule(s, "m.youtube.com", "entertainment", false, NOW, TZ).ok).toBe(true);
    expect(setDomainRule(s, "music.youtube.com", "game", false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
  });

  it("judges removal by what the host inherits afterwards", () => {
    s.domainRules.push({ pattern: "m.youtube.com", tag: "work" });
    // Removing a work rule under entertainment strengthens protection.
    expect(setDomainRule(s, "m.youtube.com", null, false, NOW, TZ).ok).toBe(true);
    expect(s.domainRules.some((r) => r.pattern === "m.youtube.com")).toBe(false);
    // Removing an entertainment rule under a work parent weakens it.
    s.domainRules.push({ pattern: "work.test", tag: "work" }, { pattern: "x.work.test", tag: "entertainment" });
    expect(setDomainRule(s, "x.work.test", null, false, NOW, TZ)).toEqual({ ok: false, error: "needs-confirm" });
    expect(setDomainRule(s, "x.work.test", null, true, NOW, TZ).ok).toBe(true);
    // Removing a rule that does not exist is a no-op.
    expect(setDomainRule(s, "nothing.example", null, false, NOW, TZ).ok).toBe(true);
  });
});

describe("pending closes", () => {
  beforeEach(() => {
    warn("a", NOW);
  });

  it("turns a close into Thoát at the closing time once the grace has passed", () => {
    markPendingClose(s, "a", NOW + 1000);
    expect(resolvePendingCloses(s, NOW + 2000, 3000)).toEqual([]);
    expect(s.events[0].decision).toBeNull();
    expect(resolvePendingCloses(s, NOW + 4000, 3000)).toEqual(["a"]);
    expect(s.events[0]).toMatchObject({ decision: "exit", decidedAt: NOW + 1000 });
    expect(s.pendingCloses).toEqual([]);
    // Resolving again reports nothing, so the agent hears about the exit once.
    expect(resolvePendingCloses(s, NOW + 9000, 3000)).toEqual([]);
  });

  it("forgets a close when the page reconnects within the grace time", () => {
    markPendingClose(s, "a", NOW);
    cancelPendingClose(s, "a");
    expect(resolvePendingCloses(s, NOW + 10_000, 3000)).toEqual([]);
    expect(s.events[0].decision).toBeNull();
  });

  it("does not report an event that was decided meanwhile", () => {
    markPendingClose(s, "a", NOW);
    s.events[0].decision = "alternative";
    expect(resolvePendingCloses(s, NOW + 10_000, 3000)).toEqual([]);
    expect(s.events[0].decision).toBe("alternative");
  });

  it("survives storage migration", () => {
    markPendingClose(s, "a", NOW);
    expect(migrateState(structuredClone(s), "p").pendingCloses).toEqual([{ eventId: "a", closedAt: NOW }]);
    expect(migrateState({}, "p").pendingCloses).toEqual([]);
  });
});

describe("resumeVisibleMs", () => {
  it("uses the wall clock without a stored value", () => {
    expect(resumeVisibleMs(8000, null)).toBe(8000);
  });
  it("uses the smaller stored visible time", () => {
    expect(resumeVisibleMs(30_000, 4000)).toBe(4000);
  });
  it("never exceeds the wall clock", () => {
    expect(resumeVisibleMs(5000, 20_000)).toBe(5000);
  });
});

describe("the day's budget is used up", () => {
  const use = (minutes: number) => addUsage(s, dayKey(NOW, TZ), "entertainment", minutes * 60);
  const left = (now: number) => budgetView(s, now, TZ).remainingMinutes;

  it("offers no more than what is left, and refuses more", () => {
    use(87);
    warn("a", NOW);
    expect(offeredOptions(s, 0, NOW, TZ)).toEqual([3]);
    expect(applyDecision(s, "a", { decision: "enter", allowMinutes: 15 }, NOW + 31_000, left(NOW))).toEqual({ ok: false, error: "invalid" });
    expect(applyDecision(s, "a", { decision: "enter", allowMinutes: 3 }, NOW + 31_000, left(NOW)).ok).toBe(true);
  });

  it("then has no Vào until the day changes at four in the morning", () => {
    use(90);
    warn("a", NOW);
    expect(offeredOptions(s, 3, NOW, TZ)).toEqual([]);
    expect(applyDecision(s, "a", { decision: "enter", allowMinutes: 5 }, NOW + 31_000, left(NOW))).toEqual({ ok: false, error: "budget-over" });
    expect(applyDecision(s, "a", { decision: "exit" }, NOW + 31_000, left(NOW)).ok).toBe(true);
    expect(offeredOptions(s, 0, NOW + 8 * 60 * MIN - 1, TZ)).toEqual([]);
    expect(offeredOptions(s, 0, NOW + 8 * 60 * MIN, TZ)).toEqual([5, 15, 30]);
  });

  it("never closes without a budget", () => {
    s.settings.budgetMinutes = 0;
    use(600);
    expect(offeredOptions(s, 0, NOW, TZ)).toEqual([5, 15, 30]);
  });

  it("ends running visits, with the length they really had", () => {
    s.allowWindows = [{ object: "youtube.com", expiresAt: NOW + 10 * MIN, headsUpSent: false, totalMs: 15 * MIN }];
    use(89);
    endAtBudget(s, NOW, TZ);
    expect(s.allowWindows[0]!.expiresAt).toBe(NOW + 10 * MIN);
    use(1);
    endAtBudget(s, NOW, TZ);
    expect(takeExpiredWindows(s, NOW)).toMatchObject([{ object: "youtube.com", totalMs: 5 * MIN }]);
  });

  it("cannot be lifted, but protection can still grow", () => {
    setDomainRule(s, "a.test", "entertainment", false, NOW, TZ);
    use(90);
    const over = { ok: false, error: "budget-over" };
    expect(setFriction(s, s.settings.lockSeconds, 120, true, NOW, TZ)).toEqual(over);
    expect(setFriction(s, s.settings.lockSeconds, 0, true, NOW, TZ)).toEqual(over);
    expect(setProtection(s, false, true, NOW, TZ)).toEqual(over);
    expect(clearLog(s, true, NOW, TZ)).toEqual(over);
    expect(setDomainRule(s, "a.test", null, true, NOW, TZ)).toEqual(over);
    expect(setDomainRule(s, "b.test", "entertainment", false, NOW, TZ).ok).toBe(true);
    expect(setFriction(s, s.settings.lockSeconds, 60, false, NOW, TZ).ok).toBe(true);
  });
});
