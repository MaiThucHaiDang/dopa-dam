// Which pages get the running-visit overlay, and how allow windows merge with the agent's. Pure, for tests.
import { isAllowedUrl, isBlockedTag, isCallUrl, matchDomainRule } from "../core";
import type { InterceptConfig } from "./logic";
import type { AllowWindow } from "./state";

/** The running allow window that covers `url`, or null: no overlay on other pages, on calls or on allowed study links. */
export function visitWindow(cfg: InterceptConfig, url: string, now: number): AllowWindow | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (!cfg.protectionEnabled || isCallUrl(url) || isAllowedUrl(url, cfg.allowUrls)) return null;
  const rule = matchDomainRule(parsed.hostname, cfg.domainRules);
  if (!rule || !isBlockedTag(rule.tag)) return null;
  return cfg.allowWindows.find((w) => w.object === rule.pattern && w.expiresAt > now) ?? null;
}

export interface MergedWindows {
  windows: AllowWindow[];
  /** Windows that ran out: their tabs go to the time-up page. */
  ended: AllowWindow[];
  /** Windows closed early in the app on the computer ("Đóng đập"): their tabs close. */
  closed: AllowWindow[];
}

/** The agent's windows replace ours; what only we know (the visit's length, the heads-up) is carried over. */
export function mergeAgentWindows(previous: readonly AllowWindow[], fromAgent: readonly AllowWindow[], now: number): MergedWindows {
  const windows: AllowWindow[] = fromAgent.map((w) => {
    // The same window as the agent reports it: its clock reading differs a little from ours.
    const old = previous.find((p) => p.object === w.object && Math.abs(p.expiresAt - w.expiresAt) < 30_000);
    return { ...w, totalMs: old?.totalMs ?? Math.max(0, w.expiresAt - now), headsUpSent: w.headsUpSent || !!old?.headsUpSent };
  });
  const gone = previous.filter((p) => !windows.some((w) => w.object === p.object));
  // A visit that began while the agent was away runs to its end here.
  windows.push(...gone.filter((p) => p.local && p.expiresAt > now));
  // The agent stops reporting an expired window, possibly before our own alarm fires.
  const ended = gone.filter((p) => p.expiresAt <= (p.local ? now : now + 3000));
  const closed = gone.filter((p) => !p.local && p.expiresAt > now + 3000);
  return { windows, ended, closed };
}
