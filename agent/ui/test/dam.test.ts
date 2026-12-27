import { describe, expect, it } from "vitest";
import type { Badge, DamView } from "../src/api";
import { badgeProgress, earned, likelihood, rankBar, reservoirs, sortBadges, streakLine } from "../src/display";
import { countdown, crackProgress, finalCaption, nextTick, type CountingHud } from "../src/hud/state";
import { layerPhases } from "../src/lib/anim";
import { countdownText, lakeLine, timeUpLine, warningLine } from "../src/lines";
import { depthOf, locate, pageKey, parentOf } from "../src/routes";

describe("lines", () => {
  it("picks by the situation first, then by how often", () => {
    expect(warningLine(1, false, false, 0)).toBe("Đập đang đóng. Có việc gì thì nói.");
    expect(warningLine(3, false, false, 0)).toBe("Lại là bạn à. Đập nhớ mặt rồi đấy.");
    expect(warningLine(5, false, false, 0)).toContain("Lần thứ 5");
    expect(warningLine(5, true, true, 0)).toBe("Đang giờ học. Đập khóa hai lớp.");
    expect(warningLine(1, false, true, 0)).toBe("Hồ đầy tới đỉnh rồi. Thêm nữa là tràn.");
  });
  it("accepts any seed", () => {
    for (const seed of [-7, 0, 3.9, 1_700_000_000]) expect(warningLine(1, false, false, seed)).toBeTruthy();
  });
  it("fills the minutes into every place", () => {
    expect(timeUpLine(15, 0)).toBe("Đã bảo 15 phút là 15 phút.");
  });
  it("describes the lake", () => {
    expect(lakeLine(0, false, true)).toContain("lặng");
    expect(lakeLine(1.1, false, true)).toContain("Tràn đập");
    expect(lakeLine(0.5, false, false)).toContain("Chưa đặt ngân sách");
    expect(lakeLine(2, true, true)).toContain("Tuabin");
  });
  it("counts down rounding up", () => {
    expect(countdownText(0)).toBe("0:00");
    expect(countdownText(-5)).toBe("0:00");
    expect(countdownText(59_001)).toBe("1:00");
    expect(countdownText(3_725_000)).toBe("1:02:05");
  });
});

describe("routes", () => {
  it("maps the backend's routes and hashes onto the new pages", () => {
    expect(locate("/")).toEqual({ tab: "dam" });
    expect(locate("/study")).toEqual({ tab: "focus", view: "dial" });
    expect(locate("/stats")).toEqual({ tab: "stats", view: "summary" });
    expect(locate("/apps")).toEqual({ tab: "guard", view: "programs" });
    expect(locate("/sites")).toEqual({ tab: "guard", view: "sites" });
    expect(locate("/settings")).toEqual({ tab: "me", view: "menu" });
    expect(locate("/guide")).toEqual({ tab: "me", view: "connect" });
    expect(locate("#/quit")).toEqual({ tab: "me", view: "quit" });
    expect(locate("")).toEqual({ tab: "dam" });
    expect(locate("/nope")).toEqual({ tab: "dam" });
  });
  it("goes back one level at a time", () => {
    expect(parentOf(locate("/quit"))).toEqual({ tab: "me", view: "data" });
    expect(depthOf(locate("/quit"))).toBe(2);
    expect(parentOf({ tab: "focus", view: "schedule" })).toEqual({ tab: "focus", view: "dial" });
    expect(parentOf(locate("/sites"))).toBeNull();
  });
  it("keeps a segment switch on the same page", () => {
    expect(pageKey(locate("/apps"))).toBe(pageKey(locate("/sites")));
    expect(pageKey(locate("/settings"))).not.toBe(pageKey(locate("/guide")));
  });
  it("crosses deeper and back in opposite directions", () => {
    const me = (depth: number) => ({ group: "me", depth });
    expect(layerPhases(me(0), me(1))).toEqual({ enter: "right", leave: "recede" });
    expect(layerPhases(me(1), me(0))).toEqual({ enter: "recede", leave: "shrink" });
    expect(layerPhases(me(1), { group: "dam", depth: 0 })).toEqual({ enter: "below", leave: "gone" });
  });
});

describe("hud", () => {
  const view: CountingHud = { kind: "pill", appName: "Steam", endsAt: 600_000, totalMs: 600_000 };
  it("turns urgent in the last minute and ends at zero", () => {
    expect(countdown(view, 0)).toMatchObject({ seconds: 600, level: 1, urgent: false, over: false });
    expect(countdown(view, 540_000)).toMatchObject({ seconds: 60, urgent: true });
    expect(countdown(view, 700_000)).toMatchObject({ remainingMs: 0, level: 0, over: true });
  });
  it("draws again when the shown second changes, and never after the end", () => {
    expect(nextTick(5_400)).toBe(405);
    expect(nextTick(5_000)).toBe(1_005);
    expect(nextTick(0)).toBeNull();
  });
  it("cracks a little more every second", () => {
    expect(crackProgress(10)).toBe(0);
    expect(crackProgress(5)).toBe(0.5);
    expect(crackProgress(0)).toBe(1);
    expect(crackProgress(30)).toBe(0);
    expect(finalCaption(8)).toBe("Đập sắp vỡ");
    expect(finalCaption(2)).toBe("Nứt rồi, nứt rồi!");
    expect(finalCaption(0)).toBe("Vỡ đập!");
  });
});

describe("figures", () => {
  const rank: DamView["rank"] = { title: "Đập đá", from: 50, nextTitle: "Đập bê tông", nextFrom: 200 };
  it("shows the way to the next rank", () => {
    expect(rankBar(rank, 125)).toEqual({ title: "Đập đá", progress: 0.5, note: "Còn 75 kWh nữa lên Đập bê tông" });
    expect(rankBar({ title: "Nhà máy thủy điện", from: 1000, nextTitle: null, nextFrom: null }, 1200).progress).toBe(1);
  });
  it("puts earned badges first, then the closest", () => {
    const badge = (id: string, have: number, need: number): Badge => ({ id, title: id, detail: "", have, need });
    const list = [badge("far", 1, 10), badge("done", 3, 3), badge("near", 9, 10)];
    expect(sortBadges(list).map((b) => b.id)).toEqual(["done", "near", "far"]);
    expect(earned(list[1])).toBe(true);
    expect(badgeProgress(badge("x", 20, 10))).toBe(1);
  });
  it("fills the seven reservoirs", () => {
    const week = [
      { day: "2026-03-01", minutes: 0 },
      { day: "2026-03-02", minutes: 45 },
      { day: "2026-03-03", minutes: 120 },
    ];
    expect(reservoirs(week, 90, "2026-03-02")).toEqual([
      { day: "2026-03-01", name: "CN", minutes: 0, fill: 0, over: false, before: true },
      { day: "2026-03-02", name: "T2", minutes: 45, fill: 0.5, over: false, before: false },
      { day: "2026-03-03", name: "T3", minutes: 120, fill: 1, over: true, before: false },
    ]);
    expect(reservoirs(week, 0, "2026-03-01")[2]).toMatchObject({ fill: 1, over: false });
    expect(streakLine({ budgetMinutes: 90, streak: 0, bestStreak: 4 })).toContain("tràn đập");
    expect(streakLine({ budgetMinutes: 90, streak: 3, bestStreak: 2 })).toContain("Dài nhất: 3");
  });
  it("puts likely time sinks first", () => {
    expect(likelihood({ name: "Steam", exe: "steam" })).toBe(2);
    expect(likelihood({ name: "Discord", exe: "discord" })).toBe(1);
    expect(likelihood({ name: "Files", exe: "nautilus" })).toBe(0);
  });
});
