// The reward side of the dam: electricity (kWh) from good choices, dam levels, days kept and the lines about the water.
import { dayKey } from "../../core";

export const MAX_COUNTED_EXITS = 12;
export const MAX_COUNTED_ALTERNATIVES = 6;
export const KWH_ALTERNATIVE = 2;
export const KWH_STUDY = 3;
export const STUDY_BLOCK_MINUTES = 25;

export interface DayCounts {
  exits: number;
  alternatives: number;
  studyMinutes: number;
}

export function dayEnergy({ exits, alternatives, studyMinutes }: DayCounts): number {
  return Math.min(exits, MAX_COUNTED_EXITS) + Math.min(alternatives, MAX_COUNTED_ALTERNATIVES) * KWH_ALTERNATIVE + Math.floor(studyMinutes / STUDY_BLOCK_MINUTES) * KWH_STUDY;
}

export interface EnergyEvent {
  shownAt: number;
  decision: string | null;
}
export interface EnergySession {
  start: number;
  end: number;
}

/** kWh of every day that has a warning or a study session; a session counts only up to `now`. */
export function energyByDay(events: readonly EnergyEvent[], sessions: readonly EnergySession[], now: number, tz: number): Record<string, number> {
  const days = new Map<string, DayCounts>();
  const at = (ms: number) => {
    const key = dayKey(ms, tz);
    let counts = days.get(key);
    if (!counts) days.set(key, (counts = { exits: 0, alternatives: 0, studyMinutes: 0 }));
    return counts;
  };
  for (const e of events) {
    if (e.decision === "exit") at(e.shownAt).exits++;
    else if (e.decision === "alternative") at(e.shownAt).alternatives++;
  }
  // Overlapping sessions count once.
  let covered = 0;
  for (const s of [...sessions].sort((a, b) => a.start - b.start)) {
    const from = Math.max(s.start, covered);
    const to = Math.min(s.end, now);
    if (to <= from) continue;
    at(from).studyMinutes += (to - from) / 60_000;
    covered = to;
  }
  return Object.fromEntries([...days].map(([key, counts]) => [key, dayEnergy(counts)]));
}

export const DAM_LEVELS = [
  { name: "Đập đất", from: 0 },
  { name: "Đập đá", from: 50 },
  { name: "Đập bê tông", from: 200 },
  { name: "Đập vòm", from: 500 },
  { name: "Nhà máy thủy điện", from: 1000 },
] as const;

export function damLevel(total: number): { index: number; name: string; next: { name: string; from: number } | null; progress: number } {
  let index = 0;
  while (index + 1 < DAM_LEVELS.length && total >= DAM_LEVELS[index + 1].from) index++;
  const next = DAM_LEVELS[index + 1] ?? null;
  const from = DAM_LEVELS[index].from;
  return { index, name: DAM_LEVELS[index].name, next, progress: next ? (total - from) / (next.from - from) : 1 };
}

function previousDay(key: string): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/** Days in a row, ending today, that stayed within the budget; counting starts at the first day of use. */
export function keepStreak(usedMinutes: (day: string) => number, budgetMinutes: number, firstDay: string | null, today: string): number {
  if (!firstDay) return 0;
  let days = 0;
  for (let day = today; day >= firstDay && days < 3660; day = previousDay(day)) {
    if (budgetMinutes > 0 && usedMinutes(day) > budgetMinutes) break;
    days++;
  }
  return days;
}

/** Water level of the reservoir: minutes used over the budget, 0..1.2. */
export function waterLevel(usedMinutes: number, budgetMinutes: number): number {
  if (budgetMinutes <= 0) return 0.45;
  return Math.max(0, Math.min(1.2, usedMinutes / budgetMinutes));
}

export function waterComment(level: number): string {
  if (level < 0.01) return "Hồ còn cạn, đập đang ngủ ngon.";
  if (level < 0.5) return "Nước còn thấp, mọi thứ trong tầm tay.";
  if (level < 0.8) return "Nước lên quá nửa đập, để ý nhé.";
  if (level <= 1) return "Sắp tới đỉnh đập rồi đó!";
  return "Tràn đập! Đóng cửa xả ngay thôi.";
}
