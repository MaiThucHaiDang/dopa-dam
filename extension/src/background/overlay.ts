// The running-visit overlay: injects content/visit.ts into pages of a visited site and keeps it informed.
import { FX_KEY, fxPrefs, type FromPage, type FxPrefs, type ToPage, type Visit } from "../shared/visit";
import * as L from "./logic";
import { readState } from "./store";
import { visitWindow } from "./visits";

const BLANK_PAGE = chrome.runtime.getURL("blank.html");
const ports = new Set<chrome.runtime.Port>();

export async function closeOrBlank(tabId: number, windowId: number): Promise<void> {
  const tabs = await chrome.tabs.query({ windowId });
  if (tabs.length > 1) await chrome.tabs.remove(tabId);
  else await chrome.tabs.update(tabId, { url: BLANK_PAGE });
}

/** Closes tabs without waiting for each: one may ask "Leave site?" and never answer. A window keeps one empty page. */
export async function closeAll(tabs: readonly { id: number; windowId: number }[]): Promise<void> {
  for (const windowId of new Set(tabs.map((t) => t.windowId))) {
    const going = tabs.filter((t) => t.windowId === windowId).map((t) => t.id);
    const open = await chrome.tabs.query({ windowId });
    if (open.every((t) => t.id !== undefined && going.includes(t.id))) {
      void chrome.tabs.update(going.pop()!, { url: BLANK_PAGE }).catch(() => undefined);
    }
    for (const id of going) void chrome.tabs.remove(id).catch(() => undefined);
  }
}

export async function fxStored(): Promise<FxPrefs> {
  return fxPrefs((await chrome.storage.local.get(FX_KEY))[FX_KEY]);
}

async function visitFor(url: string | undefined): Promise<Visit | null> {
  if (!url) return null;
  const now = Date.now();
  const window = visitWindow(L.interceptConfig(await readState()), url, now);
  if (!window) return null;
  return {
    object: window.object,
    expiresAt: window.expiresAt,
    totalMs: window.totalMs ?? window.expiresAt - now,
    prefs: await fxStored(),
  };
}

async function push(port: chrome.runtime.Port): Promise<void> {
  const tabId = port.sender?.tab?.id;
  if (tabId === undefined) return;
  try {
    // The tab's address now, not the one at connect time (in-page navigation).
    const visit = await visitFor((await chrome.tabs.get(tabId)).url);
    port.postMessage({ type: "visit", visit } satisfies ToPage);
  } catch {
    ports.delete(port);
  }
}

export async function pushVisits(): Promise<void> {
  await Promise.all([...ports].map(push));
}

/** Injects the overlay if the tab is on a visited site, and updates the one already there. */
export async function syncTab(tabId: number): Promise<void> {
  if (tabId < 0) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (await visitFor(tab.url)) {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["visit.js"] });
    }
  } catch {
    // The tab is gone, or shows an error page that takes no scripts.
  }
  await Promise.all([...ports].filter((p) => p.sender?.tab?.id === tabId).map(push));
}

export function acceptVisitPort(
  port: chrome.runtime.Port,
  actions: { close(object: string): void; expired(): void },
): void {
  // Only our content script in a top frame.
  if (!port.sender?.tab || port.sender.frameId !== 0) return;
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.onMessage.addListener((msg: FromPage) => {
    if (msg.type === "sync") void push(port);
    else if (msg.type === "expired") actions.expired();
    else if (msg.type === "close") {
      void chrome.tabs.get(port.sender!.tab!.id!).then(async (tab) => {
        const visit = await visitFor(tab.url);
        if (visit) actions.close(visit.object);
      });
    }
  });
  void push(port);
}

/** Whether a visible tab of the site can show the banner, so the system notification is not needed. */
export async function noticeShown(object: string): Promise<boolean> {
  if (!(await fxStored()).milestones) return false;
  for (const tab of await chrome.tabs.query({ active: true })) {
    if (tab.id === undefined || (await visitFor(tab.url))?.object !== object) continue;
    const window = await chrome.windows.get(tab.windowId);
    if (window.state !== "minimized" && [...ports].some((p) => p.sender?.tab?.id === tab.id)) return true;
  }
  return false;
}
