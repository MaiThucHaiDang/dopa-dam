// The electricity ledger of this page. The log is pruned after a while, so the kWh of each day, the days over budget
// and the first day of use are kept separately; a day never loses what it once earned.
import { dayKey } from "../../extension/src/core";
import { budgetView } from "../../extension/src/background/logic";
import type { State } from "../../extension/src/background/state";
import { energyByDay } from "../../extension/src/ui/dam/energy";
import type { KeyValueStore } from "./storage";

export const ENERGY_KEY = "dopadam-ios:energy";

export interface Ledger {
  first: string | null;
  days: Record<string, number>;
  over: string[];
  /** What a day had earned when its log was cleared: later warnings of that day come on top. */
  carry?: Record<string, number>;
}

export function readLedger(kv: KeyValueStore | null): Ledger {
  try {
    const raw = JSON.parse(kv?.getItem(ENERGY_KEY) ?? "null") as Partial<Ledger> | null;
    return {
      first: typeof raw?.first === "string" ? raw.first : null,
      days: Object.fromEntries(Object.entries(raw?.days ?? {}).filter(([, v]) => Number.isFinite(v))),
      over: Array.isArray(raw?.over) ? raw.over.filter((d) => typeof d === "string") : [],
      carry: Object.fromEntries(Object.entries(raw?.carry ?? {}).filter(([, v]) => Number.isFinite(v))),
    };
  } catch {
    return { first: null, days: {}, over: [] };
  }
}

export const totalEnergy = (ledger: Ledger): number => Object.values(ledger.days).reduce((a, b) => a + b, 0);

/** Adds what the state shows now to the stored ledger. */
export function recordEnergy(kv: KeyValueStore | null, state: State, now: number, tz: number): Ledger {
  const ledger = readLedger(kv);
  const today = dayKey(now, tz);
  for (const [day, kwh] of Object.entries(energyByDay(state.events, state.study.manual, now, tz))) {
    ledger.days[day] = Math.max(ledger.days[day] ?? 0, kwh + (ledger.carry?.[day] ?? 0));
  }
  const seen = [ledger.first, today, ...Object.keys(ledger.days), ...state.events.map((e) => dayKey(e.shownAt, tz))];
  ledger.first = seen.filter((d): d is string => d !== null).sort()[0];
  const budget = budgetView(state, now, tz);
  const over = budget.budgetMinutes > 0 && budget.usedMinutes > budget.budgetMinutes;
  if (over && !ledger.over.includes(today)) ledger.over.push(today);
  try {
    kv?.setItem(ENERGY_KEY, JSON.stringify(ledger));
  } catch {
    // Storage refused: today's figures are still shown.
  }
  return ledger;
}

/** Before the log is cleared: what today's warnings earned is set aside, so that later ones come on top. */
export function carryOver(kv: KeyValueStore | null, state: State, now: number, tz: number): void {
  const ledger = recordEnergy(kv, state, now, tz);
  const today = dayKey(now, tz);
  const study = energyByDay([], state.study.manual, now, tz)[today] ?? 0;
  try {
    kv?.setItem(ENERGY_KEY, JSON.stringify({ ...ledger, carry: { [today]: Math.max(0, (ledger.days[today] ?? 0) - study) } }));
  } catch {
    // Storage refused: nothing to keep.
  }
}
