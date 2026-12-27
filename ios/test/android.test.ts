import { describe, expect, it } from "vitest";
import { GATE_APPS, customApps, findGateApp, openHref, parseSiteAddress, platformOf, saveCustomApps } from "../src/android";

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe("android gate", () => {
  it("tells Android from the rest", () => {
    expect(platformOf("Mozilla/5.0 (Linux; Android 14; 23049PCD8G) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36")).toBe("android");
    expect(platformOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Safari/604.1")).toBe("ios");
  });

  it("builds an intent link with a web fallback", () => {
    expect(openHref(GATE_APPS[0])).toBe(
      "intent://#Intent;scheme=vnd.youtube;package=com.google.android.youtube;S.browser_fallback_url=https%3A%2F%2Fm.youtube.com%2F;end",
    );
    expect(openHref({ name: "R", url: "https://reddit.com/" })).toBe("https://reddit.com/");
  });

  it("accepts web addresses only", () => {
    expect(parseSiteAddress(" reddit.com ")).toBe("https://reddit.com/");
    expect(parseSiteAddress("https://a.vn/x?y=1")).toBe("https://a.vn/x?y=1");
    for (const bad of ["", "reddit", "javascript:alert(1)", "intent://x#Intent;end", "file:///etc/passwd", "a b.com"]) {
      expect(parseSiteAddress(bad), bad).toBeNull();
    }
  });

  it("keeps added sites and drops broken or unsafe stored ones", () => {
    const kv = memory();
    saveCustomApps(kv, [{ name: "Reddit", url: "https://reddit.com/" }]);
    expect(findGateApp(kv, "Reddit")?.url).toBe("https://reddit.com/");
    expect(findGateApp(kv, "Khác")).toBeNull();
    expect(customApps(memory({ "dopadam-ios:gate": "{" }))).toEqual([]);
    expect(customApps(memory({ "dopadam-ios:gate": '[null,{"name":"x","url":"javascript:1"},{"name":" "}]' }))).toEqual([]);
    expect(customApps(null)).toEqual([]);
  });
});
