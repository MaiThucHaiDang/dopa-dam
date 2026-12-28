// The electricity ledger of the standalone extension (like ios/src/energy.ts). The log is pruned after a while, so
// the kWh of each day, the days over budget and the first day of use are kept separately.
import { dayKey } from "../core";
import { damLevel, energyByDay, keepStreak } from "../ui/dam/energy";
import { budgetView } from "./logic";
import type { State } from "./state";

export interface Ledger {
  first: string | null;
  days: Record<string, number>;
  over: string[];
  /** What a day had earned when its log was cleared: later warnings of that day come on top. */
  carry?: Record<string, number>;
}

export function readLedger(raw: unknown): Ledger {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Ledger>;
  return {
    first: typeof r.first === "string" ? r.first : null,
    days: Object.fromEntries(Object.entries(r.days ?? {}).filter(([, v]) => Number.isFinite(v))),
    over: Array.isArray(r.over) ? r.over.filter((d) => typeof d === "string") : [],
    carry: Object.fromEntries(Object.entries(r.carry ?? {}).filter(([, v]) => Number.isFinite(v))),
  };
}

/** Adds what the state shows now; a day never loses what it once earned. */
export function updateLedger(before: Ledger, state: State, now: number, tz: number): Ledger {
  const today = dayKey(now, tz);
  const days = { ...before.days };
  for (const [day, kwh] of Object.entries(energyByDay(state.events, state.study.manual, now, tz))) {
    days[day] = Math.max(days[day] ?? 0, kwh + (before.carry?.[day] ?? 0));
  }
  const seen = [before.first, today, ...Object.keys(days), ...state.events.map((e) => dayKey(e.shownAt, tz))];
  const first = seen.filter((d): d is string => d !== null).sort()[0];
  const budget = budgetView(state, now, tz);
  const over = budget.budgetMinutes > 0 && budget.usedMinutes > budget.budgetMinutes;
  return { first, days, over: over && !before.over.includes(today) ? [...before.over, today] : before.over, carry: before.carry };
}

/** Before the log is cleared (after an update of the ledger): what the wiped warnings earned today is set aside. */
export function carryOver(ledger: Ledger, state: State, now: number, tz: number): Ledger {
  const today = dayKey(now, tz);
  const study = energyByDay([], state.study.manual, now, tz)[today] ?? 0;
  return { ...ledger, carry: { [today]: Math.max(0, (ledger.days[today] ?? 0) - study) } };
}

export interface DamFigures {
  energyToday: number;
  rank: string;
  streak: number;
}

export function damFigures(ledger: Ledger, budgetMinutes: number, today: string): DamFigures {
  const total = Object.values(ledger.days).reduce((a, b) => a + b, 0);
  return {
    energyToday: ledger.days[today] ?? 0,
    rank: damLevel(total).name,
    streak: keepStreak((day) => (ledger.over.includes(day) ? Number.POSITIVE_INFINITY : 0), budgetMinutes, ledger.first, today),
  };
}
