// Entry point: picks the screen from the URL hash and registers the service worker for offline use.
import { platformOf, watchInstall } from "./android";
import { mountHome, type HomeView } from "./home";
import { parseRoute } from "./route";
import { localTzOffset } from "../../extension/src/core";
import { settle } from "./session";
import { Store, browserStorage } from "./storage";
import { mountWarning } from "./warning";

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app");
const kv = browserStorage();
const store = new Store(kv);
const platform = platformOf(navigator.userAgent);

if (platform === "android") {
  // Installable there. On iPhone an installed copy would keep its data apart from the Safari tab the shortcuts open.
  document.querySelector('link[rel="manifest"]')?.setAttribute("href", "android.webmanifest");
  watchInstall(() => {
    if (parseRoute(location.hash).name === "home") show();
  });
}

let unmount: (() => void) | null = null;
/** The tabbed screen while it is shown: switching tabs keeps it (and its picture) alive. */
let home: HomeView | null = null;

function show(): void {
  const route = parseRoute(location.hash);
  document.title = route.name === "warn" ? `DopaDam · ${route.app}` : "DopaDam";
  if (route.name === "warn") {
    unmount?.();
    home = null;
    unmount = mountWarning(root!, route.app, store, platform, kv);
  } else {
    // Warnings that were left without a choice count as Thoát the next time the page loads.
    const now = Date.now();
    store.update((d) => settle(d, now, localTzOffset(now)));
    // The screen change scrolls to the top itself, inside its transition.
    if (home) return home.navigate();
    else {
      unmount?.();
      home = mountHome(root!, store, platform, kv);
      unmount = home.unmount;
    }
  }
  window.scrollTo(0, 0);
}

window.addEventListener("hashchange", show);
show();

if ("serviceWorker" in navigator) {
  // Relative to the page, so it works from any sub-path (GitHub Pages project sites).
  navigator.serviceWorker.register("sw.js").catch(() => undefined);
}
