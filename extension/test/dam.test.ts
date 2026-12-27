import { describe, expect, it } from "vitest";
import { damLevel, dayEnergy, energyByDay, keepStreak, waterComment, waterLevel } from "../src/ui/dam/energy";
import { CREST, FALL_MS, breath, courseCount, courseOffset, courseTiming, crackSegments, crackVisible, wallStones } from "../src/ui/dam/layout";

describe("stone wall", () => {
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [1920, 1080],
  ]) {
    it(`covers ${width}x${height} below the crest without overlaps`, () => {
      const stones = wallStones(width, height);
      const top = Math.round(height * CREST);
      const courses = courseCount(height);
      expect(courses).toBeGreaterThanOrEqual(7);
      expect(courses).toBeLessThanOrEqual(9);
      for (let c = 0; c < courses; c++) {
        const row = stones.filter((s) => s.course === c).sort((a, b) => a.x - b.x);
        let x = 0;
        for (const s of row) {
          expect(s.x).toBeCloseTo(x, 6);
          expect(s.w).toBeGreaterThan(0);
          // The cut corners stay inside the stone's own cell.
          expect(s.cut[0][0] >= 0 && s.cut[1][0] <= 0 && s.cut[2][1] <= 0 && s.cut[3][1] <= 0).toBe(true);
          x += s.w;
        }
        expect(x).toBeCloseTo(width, 6);
      }
      expect(stones.reduce((a, s) => a + s.w * s.h, 0)).toBeCloseTo(width * (height - top), 3);
    });
  }

  it("is the same for the same seed and staggers the joints", () => {
    expect(wallStones(390, 844, 5)).toEqual(wallStones(390, 844, 5));
    const joint = (c: number) => wallStones(390, 844).find((s) => s.course === c && s.x > 0)!.x;
    expect(joint(0)).not.toBeCloseTo(joint(1), 0);
  });

  it("falls bottom course first and is in place after the fall time", () => {
    const courses = 8;
    expect(courseTiming(0, courses).start).toBeLessThan(courseTiming(1, courses).start);
    expect(courseTiming(courses - 1, courses).end).toBeCloseTo(FALL_MS, 6);
    for (let c = 0; c < courses; c++) expect(courseOffset(FALL_MS, c, courses, 800)).toBe(0);
    expect(courseOffset(0, courses - 1, courses, 800)).toBe(-800);
  });

  it("grows cracks monotonically up to all of them", () => {
    const segments = crackSegments(390, 844);
    let before = 0;
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const now = crackVisible(segments, p).length;
      expect(now).toBeGreaterThanOrEqual(before);
      before = now;
    }
    expect(crackVisible(segments, 0)).toHaveLength(0);
    expect(crackVisible(segments, 1)).toHaveLength(segments.length);
  });

  it("breathes in for half a cycle, then out", () => {
    expect(breath(1000).inhaling).toBe(true);
    expect(breath(5000).inhaling).toBe(false);
    expect(breath(4000).swell).toBeCloseTo(1, 6);
  });
});

describe("energy", () => {
  it("counts at most 12 exits, 2 per other activity and 3 per 25 minutes of study", () => {
    expect(dayEnergy({ exits: 3, alternatives: 0, studyMinutes: 0 })).toBe(3);
    expect(dayEnergy({ exits: 40, alternatives: 2, studyMinutes: 0 })).toBe(16);
    expect(dayEnergy({ exits: 0, alternatives: 50, studyMinutes: 0 })).toBe(12);
    expect(dayEnergy({ exits: 0, alternatives: 0, studyMinutes: 24 })).toBe(0);
    expect(dayEnergy({ exits: 0, alternatives: 0, studyMinutes: 50 })).toBe(6);
  });

  it("groups by local day and counts a running session only up to now", () => {
    const now = Date.UTC(2026, 0, 10, 12);
    const days = energyByDay(
      [
        { shownAt: now, decision: "exit" },
        { shownAt: now, decision: "enter" },
        { shownAt: now - 86_400_000, decision: "alternative" },
      ],
      [{ start: now - 30 * 60_000, end: now + 60 * 60_000 }],
      now,
      0,
    );
    expect(days).toEqual({ "2026-01-10": 4, "2026-01-09": 2 });
  });

  it("names the dam level by total", () => {
    expect([0, 49, 50, 200, 500, 1000, 5000].map((t) => damLevel(t).name)).toEqual([
      "Đập đất",
      "Đập đất",
      "Đập đá",
      "Đập bê tông",
      "Đập vòm",
      "Nhà máy thủy điện",
      "Nhà máy thủy điện",
    ]);
    expect(damLevel(125).progress).toBeCloseTo(0.5);
    expect(damLevel(2000).next).toBeNull();
  });

  it("counts days in a row within the budget", () => {
    const used: Record<string, number> = { "2026-01-07": 120, "2026-01-09": 30 };
    const get = (d: string) => used[d] ?? 0;
    expect(keepStreak(get, 90, "2026-01-01", "2026-01-10")).toBe(3);
    expect(keepStreak(get, 90, "2026-01-09", "2026-01-10")).toBe(2);
    expect(keepStreak(get, 0, "2026-01-01", "2026-01-10")).toBe(10);
    expect(keepStreak(get, 90, null, "2026-01-10")).toBe(0);
    expect(keepStreak(() => 100, 90, "2026-01-01", "2026-01-10")).toBe(0);
  });

  it("keeps the water between empty and overflowing", () => {
    expect(waterLevel(45, 90)).toBe(0.5);
    expect(waterLevel(900, 90)).toBe(1.2);
    expect(waterComment(0)).not.toBe(waterComment(1.1));
  });
});
