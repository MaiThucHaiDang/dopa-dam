// Leaving a wall: back to the last page that is not blocked. What each tab went through is kept in session storage
// only: in memory, gone with the browser.
import * as L from "./logic";
import { closeAll } from "./overlay";
import { readState } from "./store";
import { addStep, EMPTY_TRAIL, meetWall, wayBack, type Trail } from "./trail";

const GO_BACK_MS = 1500;

const keyOf = (tabId: number) => `trail|${tabId}`;
let queue: Promise<unknown> = Promise.resolve();

async function read(tabId: number): Promise<Trail> {
  await queue;
  const key = keyOf(tabId);
  return ((await chrome.storage.session.get(key))[key] as Trail | undefined) ?? EMPTY_TRAIL;
}

/** One change after the other, in the order the browser reported them. */
function change(tabId: number, fn: (trail: Trail) => Trail | Promise<Trail>): Promise<void> {
  const key = keyOf(tabId);
  const run = queue.then(async () => {
    const before = ((await chrome.storage.session.get(key))[key] as Trail | undefined) ?? EMPTY_TRAIL;
    const after = await fn(before);
    if (after !== before) await chrome.storage.session.set({ [key]: after });
  });
  queue = run.catch((err) => console.error("DopaDam: trail", err));
  return run;
}

export const forgetTab = (tabId: number): void => {
  queue = queue.then(() => chrome.storage.session.remove(keyOf(tabId))).catch(() => undefined);
};

/** Notes a page the tab shows now, unless it is blocked. */
export function notePage(tabId: number, url: string): Promise<void> {
  const now = Date.now();
  return change(tabId, async (trail) => {
    if (!/^https?:/.test(url)) return trail;
    const cfg = L.interceptConfig(await readState());
    if (L.evaluateUrl(cfg, url, now).intercept) return trail;
    const guarded = L.evaluateUrl({ ...cfg, allowWindows: [] }, url, now);
    return addStep(trail, url, guarded.intercept ? guarded.object : null, now);
  });
}

/** For tabs that were open before the extension was. */
export async function noteOpenTab(tabId: number, url: string): Promise<void> {
  if (!(await read(tabId)).steps.length) await notePage(tabId, url);
}

export const noteWall = (tabId: number, how: { redirected: boolean; backForward: boolean }): Promise<void> =>
  change(tabId, (trail) => meetWall(trail, how, Date.now()));

/**
 * Puts the wall in place of a page that opened without a request (in-page navigation, the back button), so the page
 * before it stays one step back. Should the page not let itself be replaced, the tab is sent on instead.
 */
export async function replaceWithWall(tabId: number, url: string, wall: string, backForward: boolean): Promise<void> {
  await change(tabId, (trail) => ({ ...trail, jumped: trail.jumped || backForward, replacing: true }));
  const script = chrome.scripting.executeScript({
    target: { tabId },
    injectImmediately: true,
    func: (from: string, to: string) => {
      if (location.href === from) location.replace(to);
    },
    args: [url, wall],
  });
  const ran = await Promise.race([script.then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 500))]);
  if (ran) await new Promise((r) => setTimeout(r, 400));
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab?.url !== url) return;
  await change(tabId, (trail) => ({ ...trail, jumped: true }));
  await chrome.tabs.update(tabId, { url: wall });
}

/** Goes one step back and looks where that led. */
async function goBack(tabId: number, url: string): Promise<boolean> {
  let done: (ok: boolean) => void = () => undefined;
  const arrived = new Promise<boolean>((r) => (done = r));
  const listener = (d: { tabId: number; frameId: number; url: string }) => {
    if (d.tabId === tabId && d.frameId === 0) done(d.url === url);
  };
  chrome.webNavigation.onCommitted.addListener(listener);
  const timer = setTimeout(() => done(false), GO_BACK_MS);
  chrome.tabs.goBack(tabId).catch(() => done(false));
  const ok = await arrived;
  clearTimeout(timer);
  chrome.webNavigation.onCommitted.removeListener(listener);
  return ok;
}

/** Closes a tab that has nowhere to go back to; the tab its link was clicked in comes to the front. */
async function closeTab(tab: { id: number; windowId: number }): Promise<void> {
  const { active, openerTabId } = await chrome.tabs.get(tab.id);
  if (active && openerTabId !== undefined) await chrome.tabs.update(openerTabId, { active: true }).catch(() => undefined);
  const window = await chrome.windows.get(tab.windowId);
  // A pop-up goes as a whole, as long as the browser itself stays.
  if (window.type === "popup" && (await chrome.windows.getAll({ windowTypes: ["normal"] })).length) await chrome.tabs.remove(tab.id);
  else await closeAll([tab]);
}

/**
 * The tabs leave their sites: back to the last page that is not blocked, closed only when there is none. Nothing
 * waits for a page that may ask "Leave site?" first.
 */
export async function leaveTabs(tabs: readonly { id: number; windowId: number }[]): Promise<void> {
  const cfg = L.interceptConfig(await readState());
  const blocked = (url: string) => L.evaluateUrl(cfg, url, Date.now()).intercept;
  const closing: { id: number; windowId: number }[] = [];
  for (const tab of tabs) {
    const back = wayBack(await read(tab.id), blocked);
    if (!back) closing.push(tab);
    else if (!back.direct || tabs.length > 1 || !(await goBack(tab.id, back.url))) {
      void chrome.tabs.update(tab.id, { url: back.url }).catch(() => undefined);
    }
  }
  if (closing.length === 1) await closeTab(closing[0]!);
  else if (closing.length) await closeAll(closing);
}
