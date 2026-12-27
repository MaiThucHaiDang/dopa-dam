// Android: a page cannot see which app is opened, and there is no Shortcuts app, so the page itself is the gate.
// The user opens YouTube, TikTok… from here; the warning asks first, and Vào hands over to the app with an intent link.
import type { KeyValueStore } from "./storage";

export type Platform = "ios" | "android";

export function platformOf(userAgent: string): Platform {
  return /Android/i.test(userAgent) ? "android" : "ios";
}

export interface GateApp {
  name: string;
  /** The web address: opened when the app is not installed, and the only target of an entry the user added. */
  url: string;
  /** Deep link into the installed app. */
  app?: { scheme: string; path: string; pkg: string };
}

export const GATE_APPS: readonly GateApp[] = [
  { name: "YouTube", url: "https://m.youtube.com/", app: { scheme: "vnd.youtube", path: "", pkg: "com.google.android.youtube" } },
  { name: "Facebook", url: "https://m.facebook.com/", app: { scheme: "fb", path: "feed", pkg: "com.facebook.katana" } },
  // The TikTok build for Việt Nam and the rest of South-East Asia.
  { name: "TikTok", url: "https://www.tiktok.com/", app: { scheme: "snssdk1180", path: "feed", pkg: "com.ss.android.ugc.trill" } },
  { name: "Instagram", url: "https://www.instagram.com/", app: { scheme: "instagram", path: "app", pkg: "com.instagram.android" } },
  { name: "X", url: "https://x.com/", app: { scheme: "twitter", path: "timeline", pkg: "com.twitter.android" } },
];

export const GATE_KEY = "dopadam-ios:gate";
export const MAX_CUSTOM = 20;

/** The link behind "Mở …": Chrome starts the app, or goes to the web address when the app is missing. */
export function openHref(entry: GateApp): string {
  if (!entry.app) return entry.url;
  const { scheme, path, pkg } = entry.app;
  return `intent://${path}#Intent;scheme=${scheme};package=${pkg};S.browser_fallback_url=${encodeURIComponent(entry.url)};end`;
}

/** "tiktok.com" or a full address → an https address; null when it is not one. */
export function parseSiteAddress(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function customApps(kv: KeyValueStore | null): GateApp[] {
  try {
    const raw: unknown = JSON.parse(kv?.getItem(GATE_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((e: { name?: unknown; url?: unknown } | null) => {
      const url = typeof e?.url === "string" ? parseSiteAddress(e.url) : null;
      return typeof e?.name === "string" && e.name.trim() && url ? [{ name: e.name.trim(), url }] : [];
    });
  } catch {
    return [];
  }
}

export function saveCustomApps(kv: KeyValueStore | null, apps: GateApp[]): void {
  try {
    kv?.setItem(GATE_KEY, JSON.stringify(apps.map(({ name, url }) => ({ name, url }))));
  } catch {
    // Storage refused: the entry is not kept.
  }
}

export function gateApps(kv: KeyValueStore | null): GateApp[] {
  return [...GATE_APPS, ...customApps(kv)];
}

export function findGateApp(kv: KeyValueStore | null, name: string): GateApp | null {
  return gateApps(kv).find((a) => a.name === name) ?? null;
}

/** Chrome's install offer; it arrives once, possibly before the home screen is drawn. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}
let installPrompt: InstallPrompt | null = null;

export function watchInstall(onChange: () => void): void {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e as InstallPrompt;
    onChange();
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    onChange();
  });
}

export const canInstall = (): boolean => installPrompt !== null;

export async function install(): Promise<void> {
  const offer = installPrompt;
  installPrompt = null;
  await offer?.prompt();
}

export const isInstalled = (): boolean => window.matchMedia("(display-mode: standalone)").matches;
