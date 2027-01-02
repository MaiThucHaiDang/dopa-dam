// Background service worker: owns the state, keeps the blocking rules in sync and answers the pages.
// With the Windows agent connected, counts, decisions and settings go through the agent and the local
// state mirrors the agent's configuration; without it, everything runs here.
import {
  dayKey,
  isAllowedUrl,
  isCallUrl,
  localTzOffset,
  matchDomainRule,
  normalizeDomainInput,
  parseAllowUrl,
  riskHeatmap,
  suggestRiskWindow,
  type AllowEntry,
  type StudyStatus,
} from "../core";
import { lectureModeFor, type LectureAnswer } from "../shared/lecture";
import type {
  DecideResponse,
  Failure,
  OptionsView,
  PopupView,
  Request,
  SimpleResponse,
  TimeUpView,
  WarningInit,
} from "../shared/messages";
import { AgentBridge, type AgentConfig, type AgentResult, type WarningContext } from "./agent";
import { carryOver, damFigures, readLedger, updateLedger } from "./ledger";
import { forgetTab, leaveTabs, noteOpenTab, notePage, noteWall, replaceWithWall } from "./leave";
import * as L from "./logic";
import { allowRegexes, buildDnrRules } from "./rules";
import { ACTIVITIES, DOMAIN_SUGGESTIONS, type AllowWindow, type Decision, type State, type WarningEvent } from "./state";
import { readState, updateState } from "./store";
import { acceptVisitPort, fxStored, noticeShown, pushVisits, syncTab } from "./overlay";
import { mergeAgentWindows } from "./visits";
import { damLevel } from "../ui/dam/energy";

const WARNING_PAGE = chrome.runtime.getURL("warning.html");
const TIMEUP_PAGE = chrome.runtime.getURL("timeup.html");
const EXTENSION_ORIGIN = chrome.runtime.getURL("");
const ICON = chrome.runtime.getURL("icons/icon-128.png");
/** A warning page that reconnects within this time (reload) is not counted as closed. */
const AUTO_EXIT_DELAY_MS = 3000;
const TICK_ALARM = "tick";
const DUE_ALARM = "due";
/** How long a page that asked "Leave site?" may stay after the time is over. */
const DUE_MS = 45_000;

function clock() {
  const now = Date.now();
  return { now, tz: localTzOffset(now) };
}

function warningUrlFor(target: string): string {
  return `${WARNING_PAGE}#${target}`;
}

// ---- Agent -----------------------------------------------------------------

/** Mirrors the agent's configuration so blocking keeps working if the agent disappears. */
async function mirrorAgentConfig(cfg: AgentConfig): Promise<void> {
  // Visits closed here while the agent was away.
  const stored = await chrome.storage.session.get(null);
  const closedHere = (w: AllowWindow) => Math.abs(((stored[`closed|${w.object}`] as number | undefined) ?? 0) - w.expiresAt) < 30_000;
  for (const w of cfg.allowWindows.filter(closedHere)) agent.send({ type: "close_visit", object: w.object, requestId: crypto.randomUUID() });
  // Done once the agent no longer has the visit; a later one may well end at about the same time.
  const settled = Object.keys(stored).filter((k) => k.startsWith("closed|") && !cfg.allowWindows.some((w) => `closed|${w.object}` === k));
  if (settled.length) await chrome.storage.session.remove(settled);
  const merged = await updateState((d) => {
    d.domainRules = cfg.domainRules;
    d.allowUrls = cfg.allowUrls;
    d.settings = { ...d.settings, ...cfg.settings };
    d.protectionEnabled = cfg.protectionEnabled;
    // Website allow windows live in the agent; programs' windows (*.exe) are not ours.
    const theirs = cfg.allowWindows.filter((w) => !w.object.endsWith(".exe") && !closedHere(w));
    const m = mergeAgentWindows(d.allowWindows, theirs, Date.now());
    d.allowWindows = m.windows;
    return m;
  });
  await applyRules();
  for (const w of merged.windows) scheduleWindowAlarms(w);
  // The day's budget ran out: the time is over, nobody closed anything.
  const over = cfg.budget?.over === true;
  await timeUp(over ? [...merged.ended, ...merged.closed.filter((w) => !closing.has(w.object))] : merged.ended);
  // "Đóng đập" in the app on the computer. A visit closed here is being cleaned up by endVisit already.
  if (!over) for (const w of merged.closed) if (!closing.has(w.object)) await clearVisit(w.object);
}

/** Visits endVisit is closing now. */
const closing = new Set<string>();

const agent = new AgentBridge(mirrorAgentConfig);

async function ensureAgent(): Promise<void> {
  if (!agent.connected) agent.connect((await readState()).profileId);
}

function agentFailure(res: AgentResult | null): Failure | null {
  if (res === null) return { ok: false, error: "agent" };
  return res.ok ? null : { ok: false, error: (res.error as Failure["error"]) ?? "invalid" };
}

// ---- Blocking rules --------------------------------------------------------

/** Whether the browser takes the regex of an allowed link (they have a size limit). */
const regexTaken = new Map<string, boolean>();
let rulesQueue: Promise<void> = Promise.resolve();

function applyRules(): Promise<void> {
  const run = rulesQueue.then(async () => {
    const state = await readState();
    const cfg = L.interceptConfig(state);
    for (const regex of cfg.allowUrls.flatMap(allowRegexes)) {
      if (regexTaken.has(regex)) continue;
      const { isSupported } = await chrome.declarativeNetRequest.isRegexSupported({ regex, isCaseSensitive: true });
      regexTaken.set(regex, isSupported);
    }
    const removeRuleIds = (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id);
    const replace = (c: L.InterceptConfig) =>
      chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds,
        addRules: buildDnrRules(c, Date.now(), WARNING_PAGE, (regex) => regexTaken.get(regex) !== false),
      });
    // One rule the browser refuses drops the whole set: the sites and the visits matter more than the links.
    await replace(cfg).catch((err) => {
      console.error("DopaDam: rules refused, trying without the allowed links", err);
      return replace({ ...cfg, allowUrls: [] });
    });
  });
  rulesQueue = run.catch((err) => console.error("DopaDam: could not apply rules", err));
  return rulesQueue;
}

/** Catches what declarativeNetRequest cannot see: in-page navigation (YouTube) and back/forward cache. */
async function onNavigation(tabId: number, url: string, frameId: number, qualifiers: readonly string[]): Promise<void> {
  if (frameId !== 0 || tabId < 0) return;
  if (url.startsWith(EXTENSION_ORIGIN)) return;
  const backForward = qualifiers.includes("forward_back");
  const noted = notePage(tabId, url);
  const state = await readState();
  if (L.evaluateUrl(L.interceptConfig(state), url, Date.now()).intercept) await replaceWithWall(tabId, url, warningUrlFor(url), backForward);
  await noted;
}

// ---- Allow windows ---------------------------------------------------------

function scheduleWindowAlarms(window: AllowWindow): void {
  chrome.alarms.create(`expire|${window.object}`, { when: window.expiresAt });
  const headsUpAt = window.expiresAt - 60_000;
  if (!window.headsUpSent && headsUpAt > Date.now()) {
    chrome.alarms.create(`headsup|${window.object}`, { when: headsUpAt });
  }
}

async function headsUp(object: string): Promise<void> {
  const due = await updateState((d) => {
    const w = d.allowWindows.find((x) => x.object === object);
    if (!w || w.headsUpSent) return false;
    w.headsUpSent = true;
    return true;
  });
  // The banner in the page says the same when a tab of the site is in sight.
  if (!due || (await noticeShown(object))) return;
  chrome.notifications.create(`headsup|${object}|${Date.now()}`, {
    type: "basic",
    iconUrl: ICON,
    title: "Còn 1 phút",
    message: `Khoảng được phép cho ${object} sắp hết. Hết giờ đập sẽ đóng lại.`,
    priority: 1,
  });
}

/** Ends expired windows; their tabs go to the time-up page. */
async function expireWindows(): Promise<void> {
  const now = Date.now();
  await timeUp(await updateState((d) => L.takeExpiredWindows(d, now)));
}

/** Time is over: no new event and no level change; opening the site again meets the wall as usual. */
async function timeUp(ended: AllowWindow[]): Promise<void> {
  if (!ended.length) return;
  await applyRules();
  const now = Date.now();
  for (const w of ended) {
    await chrome.storage.session.set({ [`timeup:${w.object}`]: Math.round((w.totalMs ?? 0) / 60_000) });
  }
  const cfg = L.interceptConfig(await readState());
  const objects = ended.map((w) => w.object);
  for (const tab of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] })) {
    if (tab.id === undefined || !tab.url) continue;
    const ev = L.evaluateUrl(cfg, tab.url, now);
    if (!ev.intercept || !objects.includes(ev.object)) continue;
    // The navigation also stops whatever the page was playing. Not awaited: a page may ask "Leave site?" first.
    void chrome.tabs.update(tab.id, { url: `${TIMEUP_PAGE}#${tab.url}` }).catch(() => undefined);
    await markDue(tab.id, { object: ev.object, at: now + DUE_MS, close: false });
  }
  await scheduleDue();
}

/** A tab that has to leave its site; `close`: as Thoát does, after "Đóng đập". */
interface Due {
  object: string;
  at: number;
  close: boolean;
}

const markDue = (tabId: number, due: Due) => chrome.storage.session.set({ [`due|${tabId}`]: due });

async function dueTabs(): Promise<{ key: string; tabId: number; due: Due }[]> {
  return Object.entries(await chrome.storage.session.get(null))
    .filter(([key]) => key.startsWith("due|"))
    .map(([key, due]) => ({ key, tabId: Number(key.slice(4)), due: due as Due }));
}

async function scheduleDue(): Promise<void> {
  const times = (await dueTabs()).map((t) => t.due.at);
  if (times.length) chrome.alarms.create(DUE_ALARM, { when: Math.min(...times) });
}

/**
 * "Stay" in a page's "Leave site?" question leaves a moment to save a draft, not a way around the end: a tab that is
 * still on the site then goes without being asked.
 */
async function finishLeaving(): Promise<void> {
  const now = Date.now();
  const cfg = L.interceptConfig(await readState());
  for (const { key, tabId, due } of await dueTabs()) {
    if (due.at > now + 500) continue;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const url = tab?.url ?? "";
    const ev = L.evaluateUrl(cfg, url, now);
    if (!tab || !ev.intercept || ev.object !== due.object) {
      await chrome.storage.session.remove(key);
      continue;
    }
    // Looked at again, should it still not go.
    await markDue(tabId, { ...due, at: now + DUE_MS });
    const silence = chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: "MAIN",
      injectImmediately: true,
      func: () => {
        // The page's own listeners run before any added now, so the ways to ask are taken from the event itself.
        window.onbeforeunload = null;
        const prevent = Event.prototype.preventDefault;
        Event.prototype.preventDefault = function () {
          if (this.type !== "beforeunload") prevent.call(this);
        };
        Object.defineProperty(BeforeUnloadEvent.prototype, "returnValue", { get: () => "", set: () => undefined });
      },
    });
    // An open question holds the page still; the navigation then waits for its answer.
    await Promise.race([silence.catch(() => undefined), new Promise((r) => setTimeout(r, 2000))]);
    if (due.close) await leaveTabs([{ id: tabId, windowId: tab.windowId }]);
    else void chrome.tabs.update(tabId, { url: `${TIMEUP_PAGE}#${url}` }).catch(() => undefined);
  }
  await scheduleDue();
}

/** "Đóng đập": the visit ends now and the site's tabs leave it, as Thoát does. */
async function endVisit(object: string): Promise<SimpleResponse> {
  const now = Date.now();
  const open = (await readState()).allowWindows.find((w) => w.object === object && w.expiresAt > now);
  if (!open) return { ok: false, error: "invalid" };
  closing.add(object);
  try {
    // The agent drops its window too and sends a configuration without it. Offline or refused, it ends here only.
    if (agent.connected) await agent.request<AgentResult>({ type: "close_visit", object });
    // The agent hears of it when it is back; until then its window for the site is not taken over.
    else await chrome.storage.session.set({ [`closed|${object}`]: open.expiresAt });
    await clearVisit(object);
  } finally {
    closing.delete(object);
  }
  return { ok: true };
}

/** Ends the visit in this browser: its window, its alarms and the tabs of the site. */
async function clearVisit(object: string): Promise<void> {
  const now = Date.now();
  await updateState((d) => L.closeVisit(d, object));
  // Tabs on allowed study links stay.
  const cfg = { ...L.interceptConfig(await readState()), allowWindows: [] };
  await applyRules();
  await chrome.alarms.clear(`expire|${object}`);
  await chrome.alarms.clear(`headsup|${object}`);
  const going: { id: number; windowId: number }[] = [];
  for (const tab of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] })) {
    if (tab.id === undefined || !tab.url) continue;
    const ev = L.evaluateUrl(cfg, tab.url, now);
    if (!ev.intercept || ev.object !== object) continue;
    going.push({ id: tab.id, windowId: tab.windowId });
    await markDue(tab.id, { object, at: now + DUE_MS, close: true });
  }
  await leaveTabs(going);
  await scheduleDue();
}

async function timeUpView(url: string): Promise<TimeUpView> {
  const { now, tz } = clock();
  const state = await readState();
  const ev = L.evaluateUrl({ ...L.interceptConfig(state), protectionEnabled: true, allowWindows: [] }, url, now);
  const key = `timeup:${ev.intercept ? ev.object : ""}`;
  const minutes = (await chrome.storage.session.get(key))[key];
  return {
    ok: true,
    minutes: typeof minutes === "number" ? minutes : 0,
    budget: agent.connected && agent.config ? agent.config.budget : L.budgetView(state, now, tz),
    motion: (await fxStored()).motion,
  };
}

// ---- Usage sampling --------------------------------------------------------

/** Every minute, attribute the elapsed time to the site of the active tab of the focused window. */
async function tick(): Promise<void> {
  const { now, tz } = clock();
  void ensureAgent();
  let url: string | null = null;
  try {
    const [win, idle] = await Promise.all([chrome.windows.getLastFocused({ populate: true }), chrome.idle.queryState(120)]);
    const tab = win.tabs?.find((t) => t.active);
    const watching = idle === "active" || (idle === "idle" && tab?.audible === true);
    if (win.focused && win.state !== "minimized" && watching && tab?.url) url = tab.url;
  } catch {
    // No browser window has focus (e.g. all minimized).
  }
  const viaAgent = agent.connected;
  const sample = await updateState((d) => {
    const last = d.lastTickAt;
    d.lastTickAt = now;
    L.prune(d, now, tz);
    if (!url || last === null || now <= last) return null;
    const seconds = Math.min(now - last, 120_000) / 1000;
    const tag = usageTag(d, url);
    // The agent would ignore a page without a tag; its address stays in the browser.
    if (viaAgent) return tag ? { seconds } : null;
    if (tag) L.addUsage(d, dayKey(now, tz), tag, seconds);
    return null;
  });
  if (sample && url) {
    try {
      agent.send({ type: "usage", domain: new URL(url).hostname, url, seconds: sample.seconds });
    } catch {
      // Not a URL with a host.
    }
  }
  if (!agent.connected) await updateState((d) => L.endAtBudget(d, now, tz));
  await expireWindows();
  await settlePendingCloses();
  if (!agent.connected) await recordDam();
}

/** Keeps the electricity ledger of the standalone extension up to date and returns it. */
async function recordDam() {
  const { now, tz } = clock();
  const state = await readState();
  const stored = await chrome.storage.local.get("energy");
  const ledger = updateLedger(readLedger(stored.energy), state, now, tz);
  await chrome.storage.local.set({ energy: ledger });
  return ledger;
}

function usageTag(state: State, url: string): string | null {
  if (isCallUrl(url)) return "communication";
  if (isAllowedUrl(url, state.allowUrls)) return "study";
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const tag = matchDomainRule(parsed.hostname, state.domainRules)?.tag ?? null;
    return tag === "ignore" ? null : tag;
  } catch {
    return null;
  }
}

// ---- Warning page ----------------------------------------------------------

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function warningView(state: State, event: WarningEvent, now: number, tz: number): WarningInit {
  return {
    ok: true,
    skip: false,
    eventId: event.id,
    host: hostOf(event.url),
    object: event.object,
    tag: event.tag,
    level: event.level,
    lockSeconds: event.lockSeconds,
    risk: event.risk === true,
    allowOptions: L.offeredOptions(state, event.level, now, tz),
    countThisHour: event.n + 1,
    elapsedMs: Math.max(0, now - event.shownAt),
    budget: L.budgetView(state, now, tz),
    study: L.studyStatus(state, now, tz),
    activities: [...ACTIVITIES],
    decision: event.decision,
    activity: event.activity,
    activityEndsAt:
      event.decision === "alternative" && event.decidedAt !== null && event.activityMinutes !== null
        ? event.decidedAt + event.activityMinutes * 60_000
        : null,
  };
}

/** Asks the agent for the warning (it counts across the computer); null means "do it locally". */
async function agentWarning(eventId: string, url: string, object: string, tag: WarningEvent["tag"]): Promise<WarningInit | null> {
  const ctx = await agent.request<WarningContext>({ type: "warning_request", eventId, object, url });
  if (!ctx) return null;
  if (ctx.skip || ctx.level === undefined || ctx.shownAt === undefined) return { ok: true, skip: true };
  const now = Date.now();
  const event = await updateState((d) => {
    let e = d.events.find((x) => x.id === eventId);
    if (!e) {
      e = {
        id: eventId,
        object,
        tag,
        url,
        level: ctx.level!,
        lockSeconds: ctx.lockSeconds!,
        risk: ctx.risk === true,
        n: ctx.n ?? 0,
        shownAt: ctx.shownAt!,
        studyLabel: ctx.study?.active ? ctx.study.label : null,
        decision: ctx.decision ?? null,
        decidedAt: null,
        allowMinutes: null,
        activity: null,
        activityMinutes: null,
      };
      d.events.push(e);
    }
    return e;
  });
  if (event.decision === "enter") return { ok: true, skip: true };
  return {
    ok: true,
    skip: false,
    eventId,
    host: hostOf(url),
    object,
    tag,
    level: ctx.level,
    lockSeconds: ctx.lockSeconds!,
    risk: ctx.risk === true,
    allowOptions: ctx.allowOptions ?? [],
    countThisHour: (ctx.n ?? 0) + 1,
    elapsedMs: Math.max(0, now - ctx.shownAt),
    budget: ctx.budget!,
    study: ctx.study!,
    activities: ctx.activities ?? [...ACTIVITIES],
    decision: event.decision,
    activity: event.activity,
    activityEndsAt:
      event.decision === "alternative" && event.decidedAt !== null && event.activityMinutes !== null
        ? event.decidedAt + event.activityMinutes * 60_000
        : null,
  };
}

async function initWarning(eventId: string, url: string): Promise<WarningInit> {
  const { now, tz } = clock();
  const state = await readState();
  const existing = state.events.find((e) => e.id === eventId);
  const ev = L.evaluateUrl(L.interceptConfig(state), url, now);
  if (agent.connected && (existing || ev.intercept)) {
    const object = existing?.object ?? (ev.intercept ? ev.object : "");
    const tag = existing?.tag ?? (ev.intercept ? ev.tag : "entertainment");
    const viaAgent = await agentWarning(eventId, url, object, tag);
    if (viaAgent) return viaAgent;
  }
  if (existing) {
    return existing.decision === "enter" ? { ok: true, skip: true } : warningView(state, existing, now, tz);
  }
  if (!ev.intercept) return { ok: true, skip: true };
  const event = await updateState((d) =>
    L.recordWarning(d, { id: eventId, object: ev.object, tag: ev.tag, url, now, tz }),
  );
  return warningView(await readState(), event, now, tz);
}

/** Thoát on a wall that was answered elsewhere, or whose log was cleared, still leaves. */
const isStaleExit = (decision: Decision, error: string): boolean =>
  decision === "exit" && (error === "unknown-event" || error === "already-decided");

async function decide(
  msg: Extract<Request, { type: "warning:decide" }>,
  sender: chrome.runtime.MessageSender,
): Promise<DecideResponse> {
  const now = Date.now();
  // A new visit, not the one that was closed while the agent was away.
  if (msg.decision === "enter") {
    const object = (await readState()).events.find((e) => e.id === msg.eventId)?.object;
    if (object) await chrome.storage.session.remove(`closed|${object}`);
  }
  // The agent knows of this decision, so it reports the visit too.
  let shared = false;
  if (agent.connected) {
    const ask = async () =>
      agentFailure(
        await agent.request<AgentResult>({
          type: "decision",
          eventId: msg.eventId,
          decision: msg.decision,
          allowMinutes: msg.allowMinutes,
          activity: msg.activity,
          activityMinutes: msg.activityMinutes,
        }),
      );
    let failure = await ask();
    const event = (await readState()).events.find((e) => e.id === msg.eventId);
    if (failure?.error === "unknown-event" && event) {
      // The wall came down before the agent was there: tell it now. If that does not work out, it is decided here.
      const { object, url, shownAt } = event;
      await agent.request<WarningContext>({ type: "warning_request", eventId: msg.eventId, object, url, shownAt });
      failure = await ask();
    } else if (failure && failure.error !== "agent" && !isStaleExit(msg.decision, failure.error)) return failure;
    shared = failure === null;
  }
  // Applied locally too, so the allow window works right away (the agent's config follows).
  const result = await updateState((d) => {
    // Once the agent has agreed, its budget counts (the whole computer and the phone), not ours.
    const remaining = shared ? Infinity : L.budgetView(d, now, clock().tz).remainingMinutes;
    const r = L.applyDecision(d, msg.eventId, msg, now, remaining);
    if (r.ok) L.cancelPendingClose(d, msg.eventId);
    if (r.ok && r.window && !shared) r.window.local = true;
    return r;
  });
  const leave = (): DecideResponse => {
    const tab = sender.tab;
    // Answer first; leaving the page would otherwise drop the response. The wait also lets the wall lift.
    if (tab?.id !== undefined) setTimeout(() => void leaveTabs([{ id: tab.id!, windowId: tab.windowId }]), 500);
    return { ok: true, action: "closed" };
  };
  if (!result.ok) return isStaleExit(msg.decision, result.error) ? leave() : result;
  const event = result.event;
  switch (event.decision) {
    case "enter":
      if (result.window) {
        await applyRules();
        scheduleWindowAlarms(result.window);
      }
      return { ok: true, action: "navigate", url: event.url };
    case "alternative": {
      const endsAt = (event.decidedAt ?? now) + (event.activityMinutes ?? 0) * 60_000;
      chrome.alarms.create(`alt|${event.id}`, { when: endsAt });
      return { ok: true, action: "timer", endsAt };
    }
    default:
      return leave();
  }
}

async function alternativeDone(eventId: string): Promise<void> {
  const event = (await readState()).events.find((e) => e.id === eventId);
  if (!event) return;
  const back = event.studyLabel ? `Quay lại "${event.studyLabel}" nhé.` : "Quay lại việc đang làm nhé.";
  chrome.notifications.create(`alt|${eventId}`, {
    type: "basic",
    iconUrl: ICON,
    title: `Xong ${event.activityMinutes} phút ${event.activity?.toLowerCase() ?? ""}`.trim(),
    message: back,
    priority: 1,
  });
}

/** Turns closed warning tabs that stayed away past the grace time into Thoát, telling the agent once each. */
async function settlePendingCloses(): Promise<void> {
  const exited = await updateState((d) => L.resolvePendingCloses(d, Date.now(), AUTO_EXIT_DELAY_MS));
  for (const eventId of exited) {
    agent.send({ type: "decision", requestId: crypto.randomUUID(), eventId, decision: "exit" });
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.sender?.id !== chrome.runtime.id || !port.name.startsWith("warning:")) return;
  const eventId = port.name.slice("warning:".length);
  void updateState((d) => L.cancelPendingClose(d, eventId));
  // The page pings over this port so the worker stays alive while the warning is open.
  port.onMessage.addListener(() => undefined);
  port.onDisconnect.addListener(() => {
    // Stored, so a worker that stops before the grace time ends still resolves it on the next start or tick.
    const closedAt = Date.now();
    void updateState((d) => L.markPendingClose(d, eventId, closedAt)).then(() => {
      setTimeout(() => void settlePendingCloses(), AUTO_EXIT_DELAY_MS + 100);
    });
  });
});

// ---- Options and popup -----------------------------------------------------

async function optionsView(): Promise<OptionsView> {
  const { now, tz } = clock();
  const state = await readState();
  const heatmap = riskHeatmap(state.events, now, tz, L.RETENTION_DAYS);
  return {
    ok: true,
    protectionEnabled: state.protectionEnabled,
    domainRules: state.domainRules,
    allowUrls: state.allowUrls,
    settings: state.settings,
    suggestions: DOMAIN_SUGGESTIONS,
    study: agent.connected && agent.config ? agent.config.study : L.studyStatus(state, now, tz),
    studyRules: agent.connected && agent.config ? (agent.config.studyRules ?? []) : state.study.rules,
    risk: { windows: state.riskWindows, heatmap, suggestion: suggestRiskWindow(heatmap, state.riskWindows) },
    agent: agent.status,
  };
}

const runningVisits = (state: State, now: number) =>
  state.allowWindows.filter((w) => w.expiresAt > now).map((w) => ({ object: w.object, expiresAt: w.expiresAt }));

async function popupView(): Promise<PopupView> {
  const { now, tz } = clock();
  const state = await readState();
  if (agent.connected && agent.config) {
    const c = agent.config;
    return {
      ok: true,
      visits: runningVisits(state, now),
      dam: c.dam && { energyToday: c.dam.energyToday, rank: damLevel(c.dam.totalEnergy).name, streak: c.dam.streak },
      protectionEnabled: c.protectionEnabled,
      warningsToday: c.summary.warningsToday,
      exitsToday: c.summary.exitsToday,
      budget: c.budget,
      study: c.study,
      agent: agent.status,
    };
  }
  const today = dayKey(now, tz);
  const todayEvents = state.events.filter((e) => dayKey(e.shownAt, tz) === today);
  const study: StudyStatus = L.studyStatus(state, now, tz);
  return {
    ok: true,
    visits: runningVisits(state, now),
    // With the agent connected but silent so far, the local ledger would not be its figures.
    dam: agent.connected ? undefined : damFigures(await recordDam(), state.settings.budgetMinutes, today),
    protectionEnabled: state.protectionEnabled,
    warningsToday: todayEvents.length,
    exitsToday: todayEvents.filter((e) => e.decision === "exit").length,
    budget: L.budgetView(state, now, tz),
    study,
    agent: agent.status,
    progress: L.weeklyProgress(state.events, now, tz),
  };
}

/**
 * Lecture mode: only while protection is on and the page's URL matches an allowed link. The allowed links are the
 * local mirror of the agent's configuration when it is connected, so both modes answer from the same list.
 */
async function lectureCheck(url: string): Promise<LectureAnswer> {
  const state = await readState();
  return { ok: true, lecture: state.protectionEnabled ? lectureModeFor(url, state.allowUrls) : null };
}

async function mutate(fn: (d: State, now: number, tz: number) => L.Result, rulesChanged: boolean): Promise<SimpleResponse> {
  const { now, tz } = clock();
  const result = await updateState((d) => fn(d, now, tz));
  if (result.ok && rulesChanged) await applyRules();
  return result.ok ? { ok: true } : result;
}

/** With the agent connected, settings changes go to the agent, which checks them and pushes the new config. */
async function viaAgent(message: Record<string, unknown>): Promise<SimpleResponse> {
  return agentFailure(await agent.request<AgentResult>(message)) ?? { ok: true };
}

async function handle(msg: Request, sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (msg.type) {
    case "warning:init":
      return initWarning(msg.eventId, msg.url);
    case "warning:decide":
      return decide(msg, sender);
    case "options:get":
      return optionsView();
    case "popup:get":
      return popupView();
    case "visit:close":
      return endVisit(msg.object);
    case "timeup:get":
      return timeUpView(msg.url);
    case "tab:leave": {
      const tab = sender.tab;
      if (tab?.id !== undefined) await leaveTabs([{ id: tab.id, windowId: tab.windowId }]);
      return { ok: true };
    }
    case "lecture:check":
      return lectureCheck(msg.url);
    case "options:setDomainRule":
      if (agent.connected) {
        const pattern = normalizeDomainInput(msg.pattern);
        if (!pattern) return { ok: false, error: "invalid" };
        return viaAgent({ type: "set_domain_rule", pattern, tag: msg.tag, confirmed: msg.confirmed });
      }
      return mutate((d, now, tz) => L.setDomainRule(d, msg.pattern, msg.tag, msg.confirmed, now, tz), true);
    case "options:addAllowUrl":
      if (agent.connected) {
        const entry = parseAllowUrl(msg.text);
        if (!entry) return { ok: false, error: "invalid" };
        return viaAgent({ type: "add_allow_url", entry, confirmed: msg.confirmed });
      }
      return mutate((d) => L.addAllowUrl(d, msg.text, msg.confirmed), true);
    case "options:removeAllowUrl":
      if (agent.connected) return viaAgent({ type: "remove_allow_url", entry: msg.entry as AllowEntry });
      return mutate((d) => L.removeAllowUrl(d, msg.entry), true);
    case "options:setFriction":
      if (agent.connected) {
        return viaAgent({ type: "set_friction", lockSeconds: msg.lockSeconds, budgetMinutes: msg.budgetMinutes, confirmed: msg.confirmed });
      }
      return mutate((d, now, tz) => L.setFriction(d, msg.lockSeconds, msg.budgetMinutes, msg.confirmed, now, tz), false);
    case "options:setProtection":
      if (agent.connected) return viaAgent({ type: "set_protection", enabled: msg.enabled, confirmed: msg.confirmed });
      return mutate((d, now, tz) => L.setProtection(d, msg.enabled, msg.confirmed, now, tz), true);
    case "options:clearLog": {
      if (agent.connected) {
        // The agent refuses this during study; with an older agent the extension still refuses.
        if (agent.config?.study.active) return { ok: false, error: "study-locked" };
        const res = await viaAgent({ type: "clear_log", confirmed: msg.confirmed });
        if (!res.ok) return res;
      }
      // The electricity already earned stays.
      const ledger = agent.connected ? null : await recordDam();
      const before = await readState();
      const res = await mutate((d, now, tz) => L.clearLog(d, msg.confirmed, now, tz), false);
      if (res.ok && ledger) {
        const { now, tz } = clock();
        await chrome.storage.local.set({ energy: carryOver(ledger, before, now, tz) });
      }
      return res;
    }
    case "options:setRiskWindows":
      // With the agent connected, risk hours are viewed and changed in the app on the computer.
      if (agent.connected) return { ok: false, error: "invalid" };
      return mutate((d, now, tz) => L.setRiskWindows(d, msg.windows, msg.confirmed, now, tz), false);
    case "study:start":
      if (agent.connected) return viaAgent({ type: "start_study", minutes: msg.minutes, label: msg.label });
      return mutate((d, now, tz) => L.startStudy(d, msg.minutes, msg.label, now, tz), false);
    case "study:stop":
      if (agent.connected) return viaAgent({ type: "stop_study", confirmed: msg.confirmed });
      return mutate((d, now, tz) => L.stopStudy(d, msg.confirmed, now, tz), false);
    case "study:setRule":
      if (agent.connected) return viaAgent({ type: "set_study_rule", rule: msg.rule, confirmed: msg.confirmed });
      return mutate((d, now, tz) => L.setStudyRule(d, msg.rule, msg.confirmed, now, tz), false);
    case "study:deleteRule":
      if (agent.connected) return viaAgent({ type: "delete_study_rule", id: msg.id, confirmed: msg.confirmed });
      return mutate((d, now, tz) => L.deleteStudyRule(d, msg.id, msg.confirmed, now, tz), false);
  }
}

chrome.runtime.onMessage.addListener((msg: Request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  handle(msg, sender).then(sendResponse, (err) => {
    console.error("DopaDam:", msg.type, err);
    sendResponse({ ok: false, error: "invalid" });
  });
  return true;
});

// ---- Wiring ----------------------------------------------------------------

for (const event of [chrome.webNavigation.onHistoryStateUpdated, chrome.webNavigation.onCommitted, chrome.webNavigation.onReferenceFragmentUpdated]) {
  event.addListener((d) => {
    void onNavigation(d.tabId, d.url, d.frameId, d.transitionQualifiers);
    if (d.frameId === 0) void syncTab(d.tabId);
  });
}
// Not with the events above: the wall changes its own address once it is there.
chrome.webNavigation.onCommitted.addListener((d) => {
  if (d.frameId !== 0 || !d.url.startsWith(WARNING_PAGE)) return;
  const qualifiers: readonly string[] = d.transitionQualifiers;
  void noteWall(d.tabId, { redirected: qualifiers.includes("client_redirect"), backForward: qualifiers.includes("forward_back") });
});
chrome.tabs.onRemoved.addListener(forgetTab);
chrome.tabs.onActivated.addListener(({ tabId }) => void syncTab(tabId));
// The overlay follows every change of the windows or its settings: Vào, the agent, another tab, the popup.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.state || changes.fx)) void pushVisits();
});
chrome.runtime.onConnect.addListener((port) => {
  if (port.sender?.id !== chrome.runtime.id || port.name !== "visit") return;
  acceptVisitPort(port, { close: (object) => void endVisit(object), expired: () => void expireWindows() });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  const sep = alarm.name.indexOf("|");
  const kind = sep < 0 ? alarm.name : alarm.name.slice(0, sep);
  const arg = sep < 0 ? "" : alarm.name.slice(sep + 1);
  if (kind === TICK_ALARM) void tick();
  else if (kind === DUE_ALARM) void finishLeaving();
  else if (kind === "expire") void expireWindows();
  else if (kind === "headsup") void headsUp(arg);
  else if (kind === "alt") void alternativeDone(arg);
});

async function setup(): Promise<void> {
  await applyRules();
  for (const window of (await readState()).allowWindows) scheduleWindowAlarms(window);
  // An updated or reloaded extension leaves its old overlay dead in the open pages.
  for (const tab of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] })) {
    if (tab.id === undefined) continue;
    void syncTab(tab.id);
    if (tab.url) void noteOpenTab(tab.id, tab.url);
  }
  if (!(await chrome.alarms.get(TICK_ALARM))) chrome.alarms.create(TICK_ALARM, { periodInMinutes: 1 });
  await ensureAgent();
}

chrome.runtime.onInstalled.addListener((details) => {
  void setup().then(() => {
    if (details.reason === "install") void chrome.runtime.openOptionsPage();
  });
});
chrome.runtime.onStartup.addListener(() => void setup());
// Every time the worker starts (it sleeps when idle), reconnect to the agent, then settle closes that were
// pending so their exits can be reported to it.
void ensureAgent().finally(() => void settlePendingCloses());
