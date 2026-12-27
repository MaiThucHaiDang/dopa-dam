import { describe, expect, it } from "vitest";
import { ENERGY_KEY, readLedger, recordEnergy, totalEnergy } from "../src/energy";
import { Store, type KeyValueStore } from "../src/storage";
import { BURST_LINES, burstLine } from "../src/warning";

function memory(): KeyValueStore {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const NOW = Date.UTC(2026, 0, 10, 12);

describe("electricity ledger", () => {
  it("keeps what a day earned after the log is cleared", () => {
    const kv = memory();
    const state = new Store(kv, () => "p").read();
    state.study.manual = [{ id: "s", start: NOW - 50 * 60_000, end: NOW, label: null }];
    expect(totalEnergy(recordEnergy(kv, state, NOW, 0))).toBe(6);
    state.study.manual = [];
    expect(totalEnergy(recordEnergy(kv, state, NOW, 0))).toBe(6);
    expect(readLedger(kv).first).toBe("2026-01-10");
  });

  it("remembers the days over budget", () => {
    const kv = memory();
    const state = new Store(kv, () => "p").read();
    state.usage = { "2026-01-10": { entertainment: (state.settings.budgetMinutes + 1) * 60 } };
    expect(recordEnergy(kv, state, NOW, 0).over).toEqual(["2026-01-10"]);
  });

  it("starts empty when the stored text is broken", () => {
    const kv = memory();
    kv.setItem(ENERGY_KEY, "{oops");
    expect(readLedger(kv)).toEqual({ first: null, days: {}, over: [] });
  });
});

describe("burst lines", () => {
  it("has six lines and keeps one per warning", () => {
    expect(BURST_LINES).toHaveLength(6);
    expect(burstLine("abc")).toBe(burstLine("abc"));
    expect(BURST_LINES).toContain(burstLine(""));
  });
});
