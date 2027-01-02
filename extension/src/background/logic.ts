// Pure state transitions for the standalone extension. Callers pass a mutable draft (see store.update).
import {
  DAY_MS,
  MINUTE_MS,
  truncateStudyLabel,
  activeRuleOccurrences,
  MAX_RISK_WINDOWS,
  budgetStatus,
  enterFits,
  withinBudget,
  classifyNumberChange,
  classifyRiskWindowsChange,
  classifyStudyRuleChange,
  classifyTagChange,
  computeLevel,
  dayKey,
  inRiskWindow,
  isAllowedUrl,
  isCallUrl,
  isBlockedTag,
  matchDomainRule,
  normalizeDomainInput,
  normalizeRiskWindow,
  normalizeStudyRule,
  normalizeHost,
  parseAllowUrl,
  recentCount,
  resolveStudy,
  sameAllowEntry,
  type AllowEntry,
  type DomainRule,
  type RiskWindow,
  type StudyRule,
  type StudyStatus,
  type Tag,
} from "../core";
import { ACTIVITIES, type AllowWindow, type Decision, type State, type WarningEvent } from "./state";

export const RETENTION_DAYS = 14;
export const MAX_EVENTS = 5000;
/** Grace for the lock check, to absorb timer jitter between the page and the background. */
const LOCK_TOLERANCE_MS = 500;

export type ErrorCode =
  | "storage"
  | "invalid"
  | "needs-confirm"
  | "study-locked"
  | "budget-over"
  | "unknown-event"
  | "already-decided"
  | "locked";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: ErrorCode };

export interface InterceptConfig {
  protectionEnabled: boolean;
  domainRules: DomainRule[];
  allowUrls: AllowEntry[];
  allowWindows: AllowWindow[];
}

export type Evaluation = { intercept: false } | { intercept: true; object: string; tag: Tag; host: string };

export function interceptConfig(state: State): InterceptConfig {
  return {
    protectionEnabled: state.protectionEnabled,
    domainRules: state.domainRules,
    allowUrls: state.allowUrls,
    allowWindows: state.allowWindows,
  };
}

/** Whether a top-level navigation to `url` must show the warning page instead. */
export function evaluateUrl(cfg: InterceptConfig, url: string, now: number): Evaluation {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { intercept: false };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return { intercept: false };
  if (!cfg.protectionEnabled) return { intercept: false };
  const rule = matchDomainRule(parsed.hostname, cfg.domainRules);
  if (!rule || !isBlockedTag(rule.tag)) return { intercept: false };
  if (isCallUrl(url) || isAllowedUrl(url, cfg.allowUrls)) return { intercept: false };
  if (cfg.allowWindows.some((w) => w.object === rule.pattern && w.expiresAt > now)) return { intercept: false };
  return { intercept: true, object: rule.pattern, tag: rule.tag, host: normalizeHost(parsed.hostname) };
}

export function studyStatus(state: State, now: number, tz: number): StudyStatus {
  return resolveStudy(now, tz, state.study.manual, state.study.rules, []);
}

export function entertainmentMinutes(state: State, day: string): number {
  const d = state.usage[day];
  if (!d) return 0;
  return ((d.entertainment ?? 0) + (d.game ?? 0)) / 60;
}

export interface BudgetView {
  usedMinutes: number;
  budgetMinutes: number;
  remainingMinutes: number | null;
  over: boolean;
}

export function budgetView(state: State, now: number, tz: number): BudgetView {
  const used = entertainmentMinutes(state, dayKey(now, tz));
  const status = budgetStatus(used, state.settings.budgetMinutes);
  return { usedMinutes: used, budgetMinutes: state.settings.budgetMinutes, ...status };
}

export function allowOptionsFor(state: State, level: number): number[] {
  return level === 3 ? state.settings.allowOptionsRestricted : state.settings.allowOptionsNormal;
}

/** The minutes the wall offers now: never more than what is left of the day's budget, and none when it is used up. */
export function offeredOptions(state: State, level: number, now: number, tz: number): number[] {
  return withinBudget(allowOptionsFor(state, level), budgetView(state, now, tz).remainingMinutes);
}

/** The budget is used up: every running visit ends now. */
export function endAtBudget(draft: State, now: number, tz: number): void {
  if (!budgetView(draft, now, tz).over) return;
  for (const w of draft.allowWindows) {
    if (w.expiresAt <= now) continue;
    if (w.totalMs !== undefined) w.totalMs = Math.max(0, w.totalMs - (w.expiresAt - now));
    w.expiresAt = now;
  }
}

/** Records that a warning is being shown. Re-initialising the same warning page returns the existing event. */
export function recordWarning(
  draft: State,
  input: { id: string; object: string; tag: Tag; url: string; now: number; tz: number },
): WarningEvent {
  const existing = draft.events.find((e) => e.id === input.id);
  if (existing) return existing;
  const { now, tz } = input;
  const n = recentCount(
    draft.events.map((e) => e.shownAt),
    now,
  );
  const study = studyStatus(draft, now, tz);
  const budget = budgetView(draft, now, tz);
  const inRisk = inRiskWindow(draft.riskWindows, now, tz);
  const lvl = computeLevel(n, study.active, budget.over, draft.settings, inRisk);
  // The raise applied only when the level is higher than without the window (it never goes past 3).
  const risk = lvl.level > computeLevel(n, study.active, budget.over, draft.settings).level;
  const event: WarningEvent = {
    id: input.id,
    object: input.object,
    tag: input.tag,
    url: input.url,
    level: lvl.level,
    lockSeconds: lvl.lockSeconds,
    risk,
    n,
    shownAt: now,
    studyLabel: study.active ? study.label : null,
    decision: null,
    decidedAt: null,
    allowMinutes: null,
    activity: null,
    activityMinutes: null,
  };
  draft.events.push(event);
  if (draft.events.length > MAX_EVENTS) draft.events.splice(0, draft.events.length - MAX_EVENTS);
  return event;
}

export interface DecisionInput {
  decision: Decision;
  allowMinutes?: number;
  activity?: string;
  activityMinutes?: number;
}

export function applyDecision(
  draft: State,
  eventId: string,
  input: DecisionInput,
  now: number,
  /** Minutes left of the day's budget; null without one. */
  remaining: number | null = null,
): Result<{ event: WarningEvent; window?: AllowWindow }> {
  const event = draft.events.find((e) => e.id === eventId);
  if (!event) return { ok: false, error: "unknown-event" };
  if (event.decision) {
    return event.decision === input.decision ? { ok: true, event } : { ok: false, error: "already-decided" };
  }
  let window: AllowWindow | undefined;
  if (input.decision === "enter") {
    if (now - event.shownAt < event.lockSeconds * 1000 - LOCK_TOLERANCE_MS) return { ok: false, error: "locked" };
    const minutes = input.allowMinutes;
    if (remaining !== null && remaining <= 0) return { ok: false, error: "budget-over" };
    if (minutes === undefined || !enterFits(minutes, allowOptionsFor(draft, event.level), remaining)) {
      return { ok: false, error: "invalid" };
    }
    window = { object: event.object, expiresAt: now + minutes * 60_000, headsUpSent: false, totalMs: minutes * 60_000 };
    draft.allowWindows = draft.allowWindows.filter((w) => w.object !== event.object);
    draft.allowWindows.push(window);
    event.allowMinutes = minutes;
  } else if (input.decision === "alternative") {
    const minutes = input.activityMinutes;
    if (
      !input.activity ||
      !(ACTIVITIES as readonly string[]).includes(input.activity) ||
      minutes === undefined ||
      !Number.isInteger(minutes) ||
      minutes < 2 ||
      minutes > 10
    ) {
      return { ok: false, error: "invalid" };
    }
    event.activity = input.activity;
    event.activityMinutes = minutes;
  }
  event.decision = input.decision;
  event.decidedAt = now;
  return { ok: true, event, window };
}

/** A warning page that disappears without a decision (tab closed) counts as leaving. */
export function autoExit(draft: State, eventId: string, now: number): boolean {
  const event = draft.events.find((e) => e.id === eventId);
  if (!event || event.decision) return false;
  event.decision = "exit";
  event.decidedAt = now;
  return true;
}

/** Remembers that the warning page of `eventId` went away at `closedAt`, so it survives a worker restart. */
export function markPendingClose(draft: State, eventId: string, closedAt: number): void {
  draft.pendingCloses = draft.pendingCloses.filter((c) => c.eventId !== eventId);
  draft.pendingCloses.push({ eventId, closedAt });
}

/** The page is back (reload) or decided: it is no longer closed. */
export function cancelPendingClose(draft: State, eventId: string): void {
  if (draft.pendingCloses.some((c) => c.eventId === eventId)) {
    draft.pendingCloses = draft.pendingCloses.filter((c) => c.eventId !== eventId);
  }
}

/**
 * Turns pending closes that waited at least `graceMs` into Thoát (decided at the time of closing).
 * Returns the ids of the events that really changed, so the caller reports each exit once.
 */
export function resolvePendingCloses(draft: State, now: number, graceMs: number): string[] {
  const due = draft.pendingCloses.filter((c) => now - c.closedAt >= graceMs);
  if (!due.length) return [];
  draft.pendingCloses = draft.pendingCloses.filter((c) => now - c.closedAt < graceMs);
  return due.filter((c) => autoExit(draft, c.eventId, c.closedAt)).map((c) => c.eventId);
}

export function addUsage(draft: State, day: string, tag: string, seconds: number): void {
  const bucket = (draft.usage[day] ??= {});
  bucket[tag] = (bucket[tag] ?? 0) + seconds;
}

/** Removes expired allow windows and returns them. */
export function takeExpiredWindows(draft: State, now: number): AllowWindow[] {
  const expired = draft.allowWindows.filter((w) => w.expiresAt <= now);
  if (expired.length) draft.allowWindows = draft.allowWindows.filter((w) => w.expiresAt > now);
  return expired;
}

export function prune(draft: State, now: number, tz: number): void {
  const cutoff = now - RETENTION_DAYS * DAY_MS;
  draft.events = draft.events.filter((e) => e.shownAt >= cutoff);
  const cutoffDay = dayKey(cutoff, tz);
  for (const day of Object.keys(draft.usage)) {
    if (day < cutoffDay) delete draft.usage[day];
  }
  draft.study.manual = draft.study.manual.filter((s) => s.end >= cutoff);
}

/** "Đóng đập": the visit ends now. */
export function closeVisit(draft: State, object: string): void {
  draft.allowWindows = draft.allowWindows.filter((w) => w.object !== object);
}

// ---- Options ---------------------------------------------------------------

function studyLocked(draft: State, now: number, tz: number): boolean {
  return studyStatus(draft, now, tz).active;
}

/** With the budget used up nothing may open the day again: no larger budget, no removed tag, no cleared log. */
const budgetOver = (draft: State, now: number, tz: number): boolean => budgetView(draft, now, tz).over;

export function setDomainRule(
  draft: State,
  patternInput: string,
  tag: Tag | null,
  confirmed: boolean,
  now: number,
  tz: number,
): Result<{ pattern: string }> {
  const pattern = normalizeDomainInput(patternInput);
  if (!pattern) return { ok: false, error: "invalid" };
  const index = draft.domainRules.findIndex((r) => r.pattern === pattern);
  // Judge the change by what the host inherits, not by the rule alone: a new rule for m.youtube.com
  // replaces the tag of youtube.com, and removing a rule falls back to the next less specific one.
  const inherited = matchDomainRule(pattern, draft.domainRules.filter((_, i) => i !== index))?.tag ?? null;
  const oldTag = index >= 0 ? draft.domainRules[index].tag : inherited;
  const newTag = tag ?? inherited;
  if (tag === null && index < 0) return { ok: true, pattern };
  if (index >= 0 && draft.domainRules[index].tag === tag) return { ok: true, pattern };
  if (oldTag !== newTag) {
    if (studyLocked(draft, now, tz)) return { ok: false, error: "study-locked" };
    if (classifyTagChange(oldTag, newTag) === "weaken") {
      if (budgetOver(draft, now, tz)) return { ok: false, error: "budget-over" };
      if (!confirmed) return { ok: false, error: "needs-confirm" };
    }
  }
  if (tag === null) draft.domainRules.splice(index, 1);
  else if (index >= 0) draft.domainRules[index] = { pattern, tag };
  else draft.domainRules.push({ pattern, tag });
  draft.domainRules.sort((a, b) => a.pattern.localeCompare(b.pattern));
  return { ok: true, pattern };
}

/** Adding an allowed link always needs confirmation, but is permitted during study. */
export function addAllowUrl(draft: State, text: string, confirmed: boolean): Result<{ entry: AllowEntry }> {
  const entry = parseAllowUrl(text);
  if (!entry) return { ok: false, error: "invalid" };
  if (draft.allowUrls.some((e) => sameAllowEntry(e, entry))) return { ok: true, entry };
  if (!confirmed) return { ok: false, error: "needs-confirm" };
  draft.allowUrls.push(entry);
  return { ok: true, entry };
}

export function removeAllowUrl(draft: State, entry: AllowEntry): Result {
  draft.allowUrls = draft.allowUrls.filter((e) => !sameAllowEntry(e, entry));
  return { ok: true };
}

export function setFriction(
  draft: State,
  lockSeconds: number[],
  budgetMinutes: number,
  confirmed: boolean,
  now: number,
  tz: number,
): Result {
  const valid =
    lockSeconds.length === 4 &&
    lockSeconds.every((s) => Number.isInteger(s) && s >= 0 && s <= 300) &&
    Number.isInteger(budgetMinutes) &&
    budgetMinutes >= 0 &&
    budgetMinutes <= 1440;
  if (!valid) return { ok: false, error: "invalid" };
  const s = draft.settings;
  const changed = lockSeconds.some((v, i) => v !== s.lockSeconds[i]) || budgetMinutes !== s.budgetMinutes;
  if (!changed) return { ok: true };
  if (studyLocked(draft, now, tz)) return { ok: false, error: "study-locked" };
  const budgetWeakens = classifyNumberChange("budgetMinutes", s.budgetMinutes, budgetMinutes) === "weaken";
  if (budgetWeakens && budgetOver(draft, now, tz)) return { ok: false, error: "budget-over" };
  const weakens = budgetWeakens || lockSeconds.some((v, i) => classifyNumberChange("lockSeconds", s.lockSeconds[i], v) === "weaken");
  if (weakens && !confirmed) return { ok: false, error: "needs-confirm" };
  s.lockSeconds = [...lockSeconds];
  s.budgetMinutes = budgetMinutes;
  return { ok: true };
}

export function setProtection(draft: State, enabled: boolean, confirmed: boolean, now: number, tz: number): Result {
  if (enabled === draft.protectionEnabled) return { ok: true };
  if (!enabled) {
    if (studyLocked(draft, now, tz)) return { ok: false, error: "study-locked" };
    if (budgetOver(draft, now, tz)) return { ok: false, error: "budget-over" };
    if (!confirmed) return { ok: false, error: "needs-confirm" };
  }
  draft.protectionEnabled = enabled;
  return { ok: true };
}

/** Two starts this close together are one double click. */
const DOUBLE_TAP_MS = 700;

// ---- Study mode --------------------------------------------------------------

/**
 * A manual study session from now (FR09). Started while studying, it adds its minutes after the time already
 * planned, up to 480 minutes from now. A second start within a moment is the same tap.
 */
export function startStudy(draft: State, minutes: number, label: string | null, now: number, tz: number): Result {
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 480) return { ok: false, error: "invalid" };
  if (draft.study.manual.some((s) => s.end > now && now - s.start >= 0 && now - s.start < DOUBLE_TAP_MS)) return { ok: true };
  const status = studyStatus(draft, now, tz);
  const planned = status.active ? Math.max(now, status.endsAt ?? now) : now;
  const end = Math.max(planned, Math.min(planned + minutes * MINUTE_MS, now + 480 * MINUTE_MS));
  const clean = truncateStudyLabel((label ?? "").trim());
  draft.study.manual.push({ id: crypto.randomUUID(), start: now, end, label: clean || (status.active ? status.label : null) });
  return { ok: true };
}

/** Ends study now (FR14): running manual sessions end, running rule windows get an exception for their day. */
export function stopStudy(draft: State, confirmed: boolean, now: number, tz: number): Result {
  if (!studyStatus(draft, now, tz).active) return { ok: false, error: "invalid" };
  if (!confirmed) return { ok: false, error: "needs-confirm" };
  draft.study.manual = draft.study.manual.map((s) => (s.start <= now && now < s.end ? { ...s, end: now } : s));
  for (const occurrence of activeRuleOccurrences(draft.study.rules, now, tz)) {
    const rule = draft.study.rules.find((r) => r.id === occurrence.ruleId);
    if (rule && !rule.exceptions.includes(occurrence.date)) rule.exceptions = [...rule.exceptions, occurrence.date].sort();
  }
  return { ok: true };
}

/** Adds (empty id) or changes a weekly rule. Weakening needs the confirmation and is locked while studying. */
export function setStudyRule(
  draft: State,
  input: StudyRule,
  confirmed: boolean,
  now: number,
  tz: number,
): Result<{ rule: StudyRule }> {
  const rule = normalizeStudyRule(input);
  if (!rule) return { ok: false, error: "invalid" };
  if (!rule.id) rule.id = crypto.randomUUID();
  const index = draft.study.rules.findIndex((r) => r.id === rule.id);
  const old = index >= 0 ? draft.study.rules[index] : null;
  if (classifyStudyRuleChange(old, rule, now, tz) === "weaken") {
    if (studyLocked(draft, now, tz)) return { ok: false, error: "study-locked" };
    if (!confirmed) return { ok: false, error: "needs-confirm" };
  }
  if (index >= 0) draft.study.rules[index] = rule;
  else draft.study.rules.push(rule);
  return { ok: true, rule };
}

export function deleteStudyRule(draft: State, id: string, confirmed: boolean, now: number, tz: number): Result {
  const old = draft.study.rules.find((r) => r.id === id);
  if (!old) return { ok: true };
  if (classifyStudyRuleChange(old, null, now, tz) === "weaken") {
    if (studyLocked(draft, now, tz)) return { ok: false, error: "study-locked" };
    if (!confirmed) return { ok: false, error: "needs-confirm" };
  }
  draft.study.rules = draft.study.rules.filter((r) => r.id !== id);
  return { ok: true };
}

/**
 * Replaces the list of risk windows (docs/thiet-ke-ky-thuat.md, 2.5). Every window must be valid and there are at
 * most MAX_RISK_WINDOWS. A change that weakens protection is locked during study, then needs the confirmation.
 */
export function setRiskWindows(
  draft: State,
  windows: RiskWindow[],
  confirmed: boolean,
  now: number,
  tz: number,
): Result {
  if (!Array.isArray(windows) || windows.length > MAX_RISK_WINDOWS) return { ok: false, error: "invalid" };
  const next: RiskWindow[] = [];
  for (const w of windows) {
    const clean = w && typeof w === "object" ? normalizeRiskWindow({ ...w, id: typeof w.id === "string" ? w.id : "" }) : null;
    if (!clean) return { ok: false, error: "invalid" };
    // A new window (or a repeated id) gets its own id.
    if (!clean.id || next.some((x) => x.id === clean.id)) clean.id = crypto.randomUUID();
    next.push(clean);
  }
  if (classifyRiskWindowsChange(draft.riskWindows, next) === "weaken") {
    if (studyLocked(draft, now, tz)) return { ok: false, error: "study-locked" };
    if (!confirmed) return { ok: false, error: "needs-confirm" };
  }
  draft.riskWindows = next;
  return { ok: true };
}

/** Clearing the log resets recent opens and today's budget use, so it is locked during study like friction. */
export function clearLog(draft: State, confirmed: boolean, now: number, tz: number): Result {
  if (studyLocked(draft, now, tz)) return { ok: false, error: "study-locked" };
  if (budgetOver(draft, now, tz)) return { ok: false, error: "budget-over" };
  if (!confirmed) return { ok: false, error: "needs-confirm" };
  draft.events = [];
  draft.usage = {};
  return { ok: true };
}


// ---- Weekly progress (standalone popup) -------------------------------------------------

export type ProgressVerdict = "better" | "worse" | "same" | "not-enough-data";

export interface WeekFigures {
  total: number;
  leaveRate: number | null;
  avgExitSeconds: number | null;
  studyOpens: number;
}

export interface WeeklyProgress {
  thisWeek: WeekFigures;
  lastWeek: WeekFigures;
  enough: boolean;
  leaveRate: ProgressVerdict;
  seconds: ProgressVerdict;
  studyOpens: ProgressVerdict;
}

export const PROGRESS_MIN_INTERCEPTIONS = 5;
const EPS = 1e-9;

function weekFigures(events: WarningEvent[]): WeekFigures {
  let enter = 0, exit = 0, alternative = 0, secondsSum = 0, exitCount = 0, studyOpens = 0;
  for (const e of events) {
    // An open during study counts as soon as its warning is shown, decided or not (as the agent counts it).
    if (e.studyLabel) studyOpens++;
    if (e.decision === "enter") enter++;
    else if (e.decision === "alternative") alternative++;
    else if (e.decision === "exit") {
      exit++;
      if (e.decidedAt !== null) {
        secondsSum += Math.max(0, e.decidedAt - e.shownAt) / 1000;
        exitCount++;
      }
    }
  }
  const total = enter + exit + alternative;
  return {
    total,
    leaveRate: total > 0 ? (exit + alternative) / total : null,
    avgExitSeconds: exitCount > 0 ? secondsSum / exitCount : null,
    studyOpens,
  };
}

/** The last 7 days (ending today) against the 7 before, from the events the extension keeps. */
export function weeklyProgress(events: WarningEvent[], now: number, tz: number): WeeklyProgress {
  const thisDays = new Set<string>();
  const lastDays = new Set<string>();
  for (let i = 0; i < 14; i++) (i < 7 ? thisDays : lastDays).add(dayKey(now - i * DAY_MS, tz));
  const thisWeek = weekFigures(events.filter((e) => thisDays.has(dayKey(e.shownAt, tz))));
  const lastWeek = weekFigures(events.filter((e) => lastDays.has(dayKey(e.shownAt, tz))));
  const enough = thisWeek.total >= PROGRESS_MIN_INTERCEPTIONS && lastWeek.total >= PROGRESS_MIN_INTERCEPTIONS;
  if (!enough) {
    return { thisWeek, lastWeek, enough, leaveRate: "not-enough-data", seconds: "not-enough-data", studyOpens: "not-enough-data" };
  }
  let leaveRate: ProgressVerdict = "same";
  if (thisWeek.leaveRate !== null && lastWeek.leaveRate !== null) {
    const diff = thisWeek.leaveRate - lastWeek.leaveRate;
    leaveRate = diff >= 0.05 - EPS ? "better" : diff <= -(0.05 - EPS) ? "worse" : "same";
  }
  let seconds: ProgressVerdict = "not-enough-data";
  if (thisWeek.avgExitSeconds !== null && lastWeek.avgExitSeconds !== null) {
    const diff = thisWeek.avgExitSeconds - lastWeek.avgExitSeconds;
    seconds = diff <= -(1 - EPS) ? "better" : diff >= 1 - EPS ? "worse" : "same";
  }
  const studyOpens: ProgressVerdict =
    thisWeek.studyOpens < lastWeek.studyOpens ? "better" : thisWeek.studyOpens > lastWeek.studyOpens ? "worse" : "same";
  return { thisWeek, lastWeek, enough, leaveRate, seconds, studyOpens };
}
