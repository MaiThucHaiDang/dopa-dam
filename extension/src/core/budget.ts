export interface BudgetStatus {
  over: boolean;
  remainingMinutes: number | null;
}

/** A budget <= 0 means the daily budget is turned off. */
export function budgetStatus(usedMinutes: number, budgetMinutes: number): BudgetStatus {
  if (budgetMinutes <= 0) return { over: false, remainingMinutes: null };
  return { over: usedMinutes >= budgetMinutes, remainingMinutes: Math.max(0, budgetMinutes - usedMinutes) };
}

/** The minutes Vào offers when `remaining` minutes of the daily budget are left (null: no budget). None left: no Vào. */
export function withinBudget(options: readonly number[], remaining: number | null): number[] {
  if (remaining === null) return [...options];
  if (remaining <= 0) return [];
  const left = Math.ceil(remaining);
  const fitting = options.filter((m) => m <= left);
  return fitting.length ? fitting : [left];
}

/** Whether a choice of `minutes` still holds; a minute may have gone since the wall offered it. */
export function enterFits(minutes: number, options: readonly number[], remaining: number | null): boolean {
  if (remaining === null) return options.includes(minutes);
  if (remaining <= 0 || minutes < 1 || minutes > Math.ceil(remaining) + 1) return false;
  return options.includes(minutes) || minutes < Math.min(...options);
}
