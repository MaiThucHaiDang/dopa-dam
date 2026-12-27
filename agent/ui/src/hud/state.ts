// Pure rules of the floating window: what the countdown shows and when it must be drawn again.
import type { HudView } from "../api";

export const FINAL_SECONDS = 10;

export type CountingHud = Exclude<HudView, { kind: "notice" }>;

export interface Countdown {
  remainingMs: number;
  /** Whole seconds left, rounded up. */
  seconds: number;
  /** Share of the visit still left, 0..1: the water behind the tiny dam. */
  level: number;
  /** The last minute: danger colour. */
  urgent: boolean;
  over: boolean;
}

export function countdown(view: CountingHud, now: number): Countdown {
  const remainingMs = Math.max(0, view.endsAt - now);
  return {
    remainingMs,
    seconds: Math.ceil(remainingMs / 1000),
    level: view.totalMs > 0 ? Math.min(1, remainingMs / view.totalMs) : 0,
    urgent: remainingMs <= 60_000,
    over: remainingMs <= 0,
  };
}

/** Milliseconds until the shown seconds change, so the page draws once a second and on time. */
export function nextTick(remainingMs: number): number | null {
  if (remainingMs <= 0) return null;
  return (remainingMs % 1000 || 1000) + 5;
}

/** How far the cracks of the last seconds have spread: a little more every second, all of them at zero. */
export function crackProgress(seconds: number): number {
  return Math.max(0, Math.min(1, 1 - seconds / FINAL_SECONDS));
}

export function finalCaption(seconds: number): string {
  if (seconds <= 0) return "Vỡ đập!";
  return seconds <= 3 ? "Nứt rồi, nứt rồi!" : "Đập sắp vỡ";
}
