// The running visit: milestones, which pages get the overlay, merging the agent's windows and the ledger.
import { describe, expect, it } from "vitest";
import { carryOver, damFigures, readLedger, updateLedger } from "../src/background/ledger";
import { closeVisit, evaluateUrl, recordWarning, applyDecision, takeExpiredWindows } from "../src/background/logic";
import { initialState, type AllowWindow } from "../src/background/state";
import { mergeAgentWindows, visitWindow } from "../src/background/visits";
import { dayKey } from "../src/core";
import { energyByDay } from "../src/ui/dam/energy";
import { countdownText, dueMilestone, milestonesFor, timeUpLine, warningLine, MANY, OVER, STUDYING } from "../src/shared/lines";
import { DEFAULT_FX, fxPrefs } from "../src/shared/visit";

const NOW = Date.parse("2026-10-12T13:00:00Z");
const MIN = 60_000;
const w = (object: string, expiresAt: number, extra: Partial<AllowWindow> = {}): AllowWindow => ({ object, expiresAt, headsUpSent: false, ...extra });

describe("milestones and countdown", () => {
  it("only milestones shorter than the visit", () => {
    expect(milestonesFor(15)).toEqual([10, 5, 1]);
    expect(milestonesFor(10)).toEqual([5, 1]);
    expect(milestonesFor(1)).toEqual([]);
  });
  it("announces each once when it is reached", () => {
    const seen = new Set<number>();
    expect(dueMilestone(15 * MIN, 12 * MIN, seen)).toBeNull();
    expect(dueMilestone(15 * MIN, 10 * MIN, seen)).toBe(10);
    expect(dueMilestone(15 * MIN, 10 * MIN - 1000, seen)).toBeNull();
    expect(dueMilestone(15 * MIN, MIN - 500, seen)).toBe(1);
  });
  it("does not announce one that passed before the page was loaded", () => {
    expect(dueMilestone(15 * MIN, 3 * MIN, new Set())).toBeNull();
  });
  it("formats the time left", () => {
    expect([countdownText(725_000), countdownText(9_000), countdownText(1), countdownText(-5), countdownText(3_725_000)]).toEqual([
      "12:05",
      "0:09",
      "0:01",
      "0:00",
      "1:02:05",
    ]);
  });
  it("picks the line by the situation", () => {
    expect(STUDYING).toContain(warningLine(9, true, true, 4));
    expect(OVER).toContain(warningLine(9, false, true, 4));
    expect(warningLine(5, false, false, 0)).toBe(MANY[0].replace("%d", "5"));
    expect(timeUpLine(5, 0)).toBe("Đã bảo 5 phút là 5 phút.");
  });
  it("reads the overlay settings, everything on by default", () => {
    expect(fxPrefs(undefined)).toEqual(DEFAULT_FX);
    expect(fxPrefs({ pill: false })).toEqual({ ...DEFAULT_FX, pill: false });
  });
});

describe("which pages get the overlay", () => {
  const cfg = {
    protectionEnabled: true,
    domainRules: [{ pattern: "youtube.com", tag: "entertainment" as const }],
    allowUrls: [{ kind: "video" as const, id: "A" }],
    allowWindows: [{ object: "youtube.com", expiresAt: NOW + MIN, headsUpSent: false }],
  };
  it("pages of the visited site only", () => {
    expect(visitWindow(cfg, "https://m.youtube.com/watch?v=B", NOW)?.object).toBe("youtube.com");
    expect(visitWindow(cfg, "https://example.com/", NOW)).toBeNull();
    expect(visitWindow(cfg, "chrome://newtab/", NOW)).toBeNull();
  });
  it("a call has no timer, and the end of the visit leaves it open", () => {
    const facebook = {
      ...cfg,
      domainRules: [{ pattern: "facebook.com", tag: "entertainment" as const }],
      allowWindows: [{ object: "facebook.com", expiresAt: NOW + MIN, headsUpSent: false }],
    };
    const call = "https://www.facebook.com/groupcall/ROOM:123/?call_id=1";
    expect(visitWindow(facebook, "https://www.facebook.com/", NOW)?.object).toBe("facebook.com");
    expect(visitWindow(facebook, call, NOW)).toBeNull();
    expect(evaluateUrl({ ...facebook, allowWindows: [] }, call, NOW).intercept).toBe(false);
    expect(evaluateUrl({ ...facebook, allowWindows: [] }, "https://www.facebook.com/", NOW).intercept).toBe(true);
  });
  it("never on an allowed study link, after the end, or with protection off", () => {
    expect(visitWindow(cfg, "https://www.youtube.com/watch?v=A", NOW)).toBeNull();
    expect(visitWindow(cfg, "https://www.youtube.com/", NOW + MIN)).toBeNull();
    expect(visitWindow({ ...cfg, protectionEnabled: false }, "https://www.youtube.com/", NOW)).toBeNull();
  });
});

describe("ending a visit", () => {
  it("keeps the length of the visit and records nothing when it runs out", () => {
    const s = initialState("p");
    recordWarning(s, { id: "a", object: "youtube.com", tag: "entertainment", url: "https://youtube.com/", now: NOW, tz: 0 });
    applyDecision(s, "a", { decision: "enter", allowMinutes: 5 }, NOW + 60_000);
    const [ended] = takeExpiredWindows(s, NOW + 7 * MIN);
    expect(ended.totalMs).toBe(5 * MIN);
    expect(s.events).toHaveLength(1);
  });
  it("Đóng đập removes the window of that site only", () => {
    const s = initialState("p");
    s.allowWindows = [w("youtube.com", NOW + MIN), w("tiktok.com", NOW + MIN)];
    closeVisit(s, "youtube.com");
    expect(s.allowWindows.map((x) => x.object)).toEqual(["tiktok.com"]);
  });
  it("keeps the length and the heads-up across the agent's config", () => {
    const m = mergeAgentWindows([w("a", NOW + 5 * MIN, { totalMs: 15 * MIN, headsUpSent: true })], [w("a", NOW + 5 * MIN + 40)], NOW);
    expect(m.windows).toEqual([w("a", NOW + 5 * MIN + 40, { totalMs: 15 * MIN, headsUpSent: true })]);
    expect(m.ended).toEqual([]);
  });
  it("ends what ran out; a window the agent ends early is not a time-up", () => {
    expect(mergeAgentWindows([w("a", NOW - 10), w("b", NOW + 5 * MIN)], [], NOW).ended.map((x) => x.object)).toEqual(["a"]);
  });
  it("tells a window closed in the app from one that began while the agent was away", () => {
    const m = mergeAgentWindows([w("a", NOW + 5 * MIN), w("b", NOW + 5 * MIN, { local: true }), w("c", NOW + 5 * MIN)], [w("c", NOW + 5 * MIN)], NOW);
    expect(m.closed.map((x) => x.object)).toEqual(["a"]);
    expect(m.windows.map((x) => x.object).sort()).toEqual(["b", "c"]);
    expect(m.ended).toEqual([]);
    expect(mergeAgentWindows([w("b", NOW - 1, { local: true })], [], NOW).ended.map((x) => x.object)).toEqual(["b"]);
  });
});

describe("the electricity ledger", () => {
  it("goes on counting after the log of the day was cleared", () => {
    const s = initialState("p");
    const exit = (id: string) => {
      recordWarning(s, { id, object: "youtube.com", tag: "entertainment", url: "https://youtube.com/", now: NOW, tz: 0 });
      applyDecision(s, id, { decision: "exit" }, NOW);
    };
    for (const id of ["a", "b", "c"]) exit(id);
    let ledger = carryOver(updateLedger(readLedger(null), s, NOW, 0), s, NOW, 0);
    s.events = [];
    exit("d");
    ledger = updateLedger(readLedger(JSON.parse(JSON.stringify(ledger))), s, NOW, 0);
    expect(ledger.days[dayKey(NOW, 0)]).toBe(4);
  });
  it("counts overlapping study once", () => {
    const at = (from: number, to: number) => ({ start: NOW - from * MIN, end: NOW - to * MIN });
    const kwh = (sessions: { start: number; end: number }[]) => Object.values(energyByDay([], sessions, NOW, 0)).reduce((a, b) => a + b, 0);
    expect(kwh([at(30, 5), at(30, 5)])).toBe(3);
    expect(kwh([at(60, 35), at(35, 10)])).toBe(6);
  });
  it("keeps what a day earned after the log is cleared", () => {
    const s = initialState("p");
    recordWarning(s, { id: "a", object: "youtube.com", tag: "entertainment", url: "https://youtube.com/", now: NOW, tz: 0 });
    applyDecision(s, "a", { decision: "exit" }, NOW);
    const first = updateLedger(readLedger(null), s, NOW, 0);
    s.events = [];
    const after = updateLedger(first, s, NOW, 0);
    expect(damFigures(after, s.settings.budgetMinutes, dayKey(NOW, 0))).toEqual({ energyToday: 1, rank: "Đập đất", streak: 1 });
  });
  it("a day over budget breaks the streak", () => {
    const s = initialState("p");
    s.usage[dayKey(NOW, 0)] = { entertainment: (s.settings.budgetMinutes + 1) * 60 };
    const ledger = updateLedger(readLedger({ first: "2026-10-01" }), s, NOW, 0);
    expect(damFigures(ledger, s.settings.budgetMinutes, dayKey(NOW, 0)).streak).toBe(0);
  });
});
