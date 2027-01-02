// The pages each tab went through, so that leaving a wall goes back to the last page that is not blocked. Pure, for
// tests; leave.ts does the going.

export interface Step {
  url: string;
  /** The guarded site this page belongs to, open during a visit; null for any other page. */
  site: string | null;
  at: number;
}

export interface Trail {
  steps: Step[];
  /** The last step is no longer the entry just before the wall in the tab's history. */
  jumped: boolean;
  /** The wall about to come was put there by us, in place of the blocked page. */
  replacing: boolean;
}

export const EMPTY_TRAIL: Trail = { steps: [], jumped: false, replacing: false };
const MAX_STEPS = 12;
/** A page that sends the user on by itself does so soon after it opened. */
const REDIRECT_MS = 5000;

/** One page of a visited site is enough to go back to; they would push everything else out. */
export function addStep(trail: Trail, url: string, site: string | null, now: number): Trail {
  const last = trail.steps.at(-1);
  const same = last && (last.url === url || (site !== null && last.site === site));
  const steps = same ? trail.steps.slice(0, -1) : trail.steps;
  return { steps: [...steps, { url, site, at: now }].slice(-MAX_STEPS), jumped: false, replacing: false };
}

/** The wall is up in this tab. A page that only passed the user on (a short link) would do it again: it does not count. */
export function meetWall(trail: Trail, how: { redirected: boolean; backForward: boolean }, now: number): Trail {
  const last = trail.steps.at(-1);
  const passedOn = how.redirected && !trail.replacing && last !== undefined && now - last.at < REDIRECT_MS;
  return {
    steps: passedOn ? trail.steps.slice(0, -1) : trail.steps,
    jumped: trail.jumped || how.backForward,
    replacing: false,
  };
}

/** The last page that is not blocked now; `direct`: it is one step back in the tab's history. */
export function wayBack(trail: Trail, blocked: (url: string) => boolean): { url: string; direct: boolean } | null {
  for (let i = trail.steps.length - 1; i >= 0; i--) {
    const { url } = trail.steps[i]!;
    if (!blocked(url)) return { url, direct: i === trail.steps.length - 1 && !trail.jumped };
  }
  return null;
}
