// What the background tells the overlay in a visited page (content/visit.ts), and the overlay's settings.

export interface FxPrefs {
  /** The timer pill. */
  pill: boolean;
  /** The banners at 10, 5 and 1 minutes left. */
  milestones: boolean;
  /** Animations; off shows every scene in its final state. */
  motion: boolean;
}

export const FX_KEY = "fx";
export const DEFAULT_FX: FxPrefs = { pill: true, milestones: true, motion: true };

export function fxPrefs(raw: unknown): FxPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<FxPrefs>;
  return { pill: r.pill !== false, milestones: r.milestones !== false, motion: r.motion !== false };
}

export interface Visit {
  object: string;
  expiresAt: number;
  totalMs: number;
  prefs: FxPrefs;
}

export const VISIT_PORT = "visit";
export type ToPage = { type: "visit"; visit: Visit | null };
export type FromPage = { type: "sync" } | { type: "ping" } | { type: "close" } | { type: "expired" };
