// Where a tab goes when it leaves a wall.
import { describe, expect, it } from "vitest";
import { addStep, EMPTY_TRAIL, meetWall, wayBack, type Trail } from "../src/background/trail";

const walk = (...steps: [string, string | null, number][]): Trail => steps.reduce((t, [u, s, at]) => addStep(t, u, s, at), EMPTY_TRAIL);
const none = () => false;
const click = { redirected: false, backForward: false };

describe("the way back from a wall", () => {
  it("is the page before it", () => {
    const t = meetWall(walk(["https://chat.test/1", null, 0]), click, 60_000);
    expect(wayBack(t, none)).toEqual({ url: "https://chat.test/1", direct: true });
  });
  it("is nothing for a tab that began with the blocked page", () => {
    expect(wayBack(meetWall(EMPTY_TRAIL, click, 0), none)).toBeNull();
  });
  it("skips pages that are blocked by now, and then is not one step back", () => {
    const t = walk(["https://chat.test/1", null, 0], ["https://fb.test/a", "fb.test", 1], ["https://fb.test/b", "fb.test", 2]);
    expect(t.steps).toHaveLength(2);
    expect(wayBack(t, (u) => u.includes("fb.test"))).toEqual({ url: "https://chat.test/1", direct: false });
    expect(wayBack(t, none)).toEqual({ url: "https://fb.test/b", direct: true });
  });
  it("does not count a page that only passed the user on", () => {
    const t = walk(["https://chat.test/1", null, 0], ["https://short.test/x", null, 50_000]);
    expect(wayBack(meetWall(t, { redirected: true, backForward: false }, 50_300), none)?.url).toBe("https://chat.test/1");
    expect(wayBack(meetWall(t, { redirected: true, backForward: false }, 90_000), none)?.url).toBe("https://short.test/x");
    expect(wayBack(meetWall({ ...t, replacing: true }, { redirected: true, backForward: false }, 50_300), none)?.url).toBe("https://short.test/x");
  });
  it("is not one step back when the wall was met with the back button", () => {
    const t = meetWall(walk(["https://a.test/", null, 0]), { redirected: false, backForward: true }, 9000);
    expect(wayBack(t, none)).toEqual({ url: "https://a.test/", direct: false });
  });
  it("keeps a visited site to one place and the whole short", () => {
    let t = walk(["https://chat.test/1", null, 0]);
    for (let i = 0; i < 50; i++) t = addStep(t, `https://fb.test/${i}`, "fb.test", i);
    expect(t.steps.map((s) => s.url)).toEqual(["https://chat.test/1", "https://fb.test/49"]);
    for (let i = 0; i < 50; i++) t = addStep(t, `https://x.test/${i}`, null, i);
    expect(t.steps.length).toBeLessThan(20);
  });
});
