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

const site = (name: string, host: string, pkg: string): GateApp => ({
  name,
  url: `https://${host}/`,
  app: { scheme: "https", path: `${host}/`, pkg },
});

/** Offered under "Thêm ứng dụng". A page cannot list the installed apps, so this is a fixed list of common ones. */
export const MORE_APPS: readonly GateApp[] = [
  site("Threads", "www.threads.com", "com.instagram.barcelona"),
  site("Reddit", "www.reddit.com", "com.reddit.frontpage"),
  { name: "Messenger", url: "https://www.messenger.com/", app: { scheme: "fb-messenger", path: "threads", pkg: "com.facebook.orca" } },
  { name: "Discord", url: "https://discord.com/app", app: { scheme: "discord", path: "", pkg: "com.discord" } },
  { name: "Netflix", url: "https://www.netflix.com/", app: { scheme: "nflx", path: "www.netflix.com/browse", pkg: "com.netflix.mediaclient" } },
  { name: "Twitch", url: "https://m.twitch.tv/", app: { scheme: "twitch", path: "home", pkg: "tv.twitch.android.app" } },
  site("Pinterest", "www.pinterest.com", "com.pinterest"),
  site("Shopee", "shopee.vn", "com.shopee.vn"),
  site("Lazada", "www.lazada.vn", "com.lazada.android"),
  site("Bilibili", "www.bilibili.tv", "com.bstar.intl"),
  site("FPT Play", "fptplay.vn", "com.fplay.activity"),
  site("Spotify", "open.spotify.com", "com.spotify.music"),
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

/** Only name and address are stored; the deep link of a listed app comes from the list. */
function known(name: string, url: string): GateApp {
  return MORE_APPS.find((a) => a.name === name && a.url === url) ?? { name, url };
}

export function customApps(kv: KeyValueStore | null): GateApp[] {
  try {
    const raw: unknown = JSON.parse(kv?.getItem(GATE_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((e: { name?: unknown; url?: unknown } | null) => {
      const url = typeof e?.url === "string" ? parseSiteAddress(e.url) : null;
      return typeof e?.name === "string" && e.name.trim() && url ? [known(e.name.trim(), url)] : [];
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
