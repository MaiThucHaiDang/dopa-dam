import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appConfigProblem, looksSecret } from "../app-config.mjs";

const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;
const config = (supabaseUrl: unknown, supabaseAnonKey: unknown) => JSON.stringify({ supabaseUrl, supabaseAnonKey, google: false });

describe("app-config.json", () => {
  it("accepts the committed file, an empty server and a Supabase project with a public key", () => {
    expect(appConfigProblem(readFileSync(new URL("../public/app-config.json", import.meta.url), "utf8"))).toBeNull();
    expect(appConfigProblem(config("", ""))).toBeNull();
    expect(appConfigProblem(config("https://abc-123.supabase.co", "sb_publishable_xyz"))).toBeNull();
    expect(appConfigProblem(config("https://abc.supabase.co", jwt({ role: "anon" })))).toBeNull();
  });

  it("refuses secret keys", () => {
    expect(looksSecret("sb_secret_abc")).toBe(true);
    expect(looksSecret(jwt({ role: "service_role" }))).toBe(true);
    expect(looksSecret(jwt({ role: "anon" }))).toBe(false);
    expect(looksSecret("a.not-json.c")).toBe(false);
    expect(appConfigProblem(config("https://abc.supabase.co", "sb_secret_abc"))).toMatch(/SECRET/);
    expect(appConfigProblem(config("", jwt({ role: "service_role" })))).toMatch(/SECRET/);
  });

  it("refuses any other server address", () => {
    for (const url of [
      "http://abc.supabase.co",
      "https://abc.supabase.co/",
      "https://abc.supabase.co.evil.com",
      "https://a.b.supabase.co",
      "https://evil.com",
      "https://abc.supabase.co?x=1",
    ]) {
      expect(appConfigProblem(config(url, "k")), url).toMatch(/supabaseUrl/);
    }
  });

  it("refuses broken files", () => {
    expect(appConfigProblem("{")).toMatch(/JSON/);
    expect(appConfigProblem("null")).not.toBeNull();
    expect(appConfigProblem(config(1, "k"))).not.toBeNull();
  });
});
