// The running visit, drawn over the visited page: a timer pill, a banner at 10, 5 and 1 minutes left, and the dam
// rising in the last ten seconds. Everything lives in one closed shadow root on <html>: the page's styles and
// scripts do not reach it, it takes no layout space, never takes focus and listens to no keys.
import { countdownText, dueMilestone, milestoneLine, seedOf } from "../shared/lines";
import { VISIT_PORT, type FromPage, type ToPage, type Visit } from "../shared/visit";
import { VISIT_CSS } from "./visitCss";
import { drawFinal, drawGuard, drawTinyDam, FINAL_SECONDS } from "./visitDraw";

const BANNER_MS = 4200;
const BANNER_OUT_MS = 180;
const OPEN_MS = 5000;
const MAX_REATTACH = 5;
const HOST_STYLE = [
  ["all", "initial"],
  ["display", "block"],
  ["position", "fixed"],
  ["top", "0"],
  ["left", "0"],
  ["width", "0"],
  ["height", "0"],
  ["overflow", "visible"],
  ["visibility", "visible"],
  ["opacity", "1"],
  ["z-index", "2147483647"],
] as const;

type Position = { x: number; y: number };

function start(): () => void {
  let visit: Visit | null = null;
  let port: chrome.runtime.Port | null = null;
  let ping: ReturnType<typeof setInterval> | undefined;
  let clock: ReturnType<typeof setTimeout> | undefined;
  let bannerTimer: ReturnType<typeof setTimeout> | undefined;
  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let announced = new Set<number>();
  /** The pill's place as shares of the free room, so it survives a resize. */
  let position: Position = { x: 1, y: 0.1 };
  let reattached = 0;
  const posKey = `pill:${location.origin}`;
  const still = () => !visit?.prefs.motion || matchMedia("(prefers-reduced-motion: reduce)").matches;

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
    const node = document.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  };

  const host = document.createElement("dopadam-visit");
  const root = host.attachShadow({ mode: "closed" });
  const styleHost = () => {
    for (const [name, value] of HOST_STYLE) host.style.setProperty(name, value, "important");
    // A page may zoom its root element; the pill's place is counted in window pixels.
    const zoom = (document.documentElement as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    host.style.setProperty("zoom", String(1 / zoom), "important");
  };
  const layer = make("div", "layer");

  const pill = make("div", "pill");
  const icon = make("canvas", "icon");
  const time = make("span", "time");
  const close = make("button", "close", "Đóng đập");
  close.type = "button";
  close.tabIndex = -1;
  pill.append(icon, time, close);

  const banner = make("div", "banner");
  const card = make("div", "card");
  const bannerIcon = make("canvas", "banner-icon");
  const texts = make("div", "texts");
  const title = make("b", "title");
  const line = make("span", "line");
  texts.append(title, line);
  card.append(bannerIcon, texts);
  banner.append(make("i", "chain left"), make("i", "chain right"), card);

  const final = make("div", "final");
  const wall = make("canvas", "wall");
  const bubble = make("div", "bubble");
  const num = make("b", "num");
  const caption = make("span", "caption");
  bubble.append(num, caption);
  const guard = make("canvas", "guard");
  final.append(wall, guard, bubble);

  const style = document.createElement("style");
  style.textContent = VISIT_CSS;
  root.append(style, layer);

  // ---- Keeping it on screen ------------------------------------------------

  // A page script may throw out what it does not know; a few times it is put back, never in an endless fight.
  const observer = new MutationObserver(() => {
    if (!visit || host.isConnected || reattached >= MAX_REATTACH) return;
    reattached++;
    place();
  });

  function place(): void {
    styleHost();
    if (host.parentNode !== document.documentElement) document.documentElement.append(host);
    raise();
    observer.disconnect();
    observer.observe(document.documentElement, { childList: true });
  }

  /**
   * The top layer shows above fullscreen media and modal dialogs and is fixed to the window whatever the page does
   * to its root element. The newest one in it lies on top, so the overlay enters again when something else did.
   */
  function raise(): void {
    try {
      host.popover = "manual";
      if (host.matches(":popover-open")) host.hidePopover();
      host.showPopover();
    } catch {
      // Not connected (thrown out by the page) or an old browser: plain fixed positioning is left.
    }
  }

  let cover: Element | undefined;
  function stayOnTop(): void {
    const newest = [...document.querySelectorAll("dialog:modal, :popover-open")].filter((e) => e !== host).at(-1);
    if (newest && newest !== cover) raise();
    cover = newest;
  }

  function remove(): void {
    observer.disconnect();
    host.remove();
    layer.replaceChildren();
    clearTimeout(clock);
    clearTimeout(bannerTimer);
    clearInterval(ping);
    ping = undefined;
  }

  // ---- Drawing -------------------------------------------------------------

  /** The room the pill's corner can move in. */
  function room(): { width: number; height: number } {
    const width = Math.min(innerWidth, document.documentElement.clientWidth || innerWidth);
    return { width: Math.max(1, width - pill.offsetWidth - 16), height: Math.max(1, innerHeight - pill.offsetHeight - 16) };
  }

  function movePill(): void {
    if (!pill.isConnected) return;
    const { width, height } = room();
    // Moved with `translate`, so settling against an edge is a transition that a new drag interrupts.
    pill.style.translate = `${Math.round(8 + position.x * width)}px ${Math.round(8 + position.y * height)}px`;
  }

  function showBanner(minutes: number, left: number, total: number): void {
    title.textContent = `Còn ${minutes} phút`;
    line.textContent = milestoneLine(minutes, seedOf(`${visit!.object}:${visit!.expiresAt}:${minutes}`));
    banner.remove();
    banner.classList.remove("out");
    layer.append(banner);
    drawTinyDam(bannerIcon, 52, left / total, 0, false);
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      banner.classList.add("out");
      bannerTimer = setTimeout(() => banner.remove(), BANNER_OUT_MS);
    }, BANNER_MS);
  }

  function tick(): void {
    clearTimeout(clock);
    if (!visit) return;
    const left = visit.expiresAt - Date.now();
    const seconds = Math.max(0, Math.ceil(left / 1000));
    const total = Math.max(1, visit.totalMs);
    const phase = still() ? 0 : Math.floor(Date.now() / 1000);
    layer.classList.toggle("still", still());

    if (seconds <= FINAL_SECONDS) {
      pill.remove();
      banner.remove();
      if (!final.isConnected) layer.append(final);
      final.classList.toggle("tremble", seconds <= 5);
      final.classList.toggle("urgent", seconds <= 3);
      num.textContent = String(seconds);
      // A new class each second restarts the pulse.
      num.className = `num pulse${seconds % 2}`;
      caption.textContent = seconds <= 3 ? "Nứt rồi, nứt rồi!" : "Đập sắp vỡ";
      drawFinal(wall, innerWidth, Math.round(Math.max(200, innerHeight * 0.36)), 1 - (seconds - 1) / FINAL_SECONDS, phase);
      drawGuard(guard, 92, phase);
    } else {
      final.remove();
      if (visit.prefs.milestones) {
        const due = dueMilestone(total, left, announced);
        if (due !== null) showBanner(due, left, total);
      } else {
        banner.remove();
      }
      if (visit.prefs.pill) {
        time.textContent = countdownText(left);
        pill.classList.toggle("urgent", left <= 60_000);
        if (!pill.isConnected) layer.append(pill);
        drawTinyDam(icon, 32, left / total, phase, left <= 60_000);
        movePill();
      } else {
        pill.remove();
      }
    }
    // The background ends the window; asked again each second until it has.
    if (left <= 0) post({ type: "expired" });
    styleHost();
    stayOnTop();
    clock = setTimeout(tick, left > 0 ? (left % 1000 || 1000) + 10 : 1000);
  }

  // ---- The background ------------------------------------------------------

  function apply(next: Visit | null): void {
    if (!next) {
      visit = null;
      announced = new Set();
      pill.classList.remove("open");
      remove();
      return;
    }
    if (visit?.object !== next.object || visit.expiresAt !== next.expiresAt) announced = new Set();
    const fresh = !visit;
    visit = next;
    // Only when it appears: a page that keeps throwing it out is not fought on every update.
    if (fresh) place();
    ping ??= setInterval(() => post({ type: "ping" }), 20_000);
    tick();
  }

  function post(message: FromPage): void {
    try {
      port?.postMessage(message);
    } catch {
      connect();
    }
  }

  function connect(): void {
    // The extension was reloaded: this copy is orphaned.
    if (!chrome.runtime?.id) return apply(null);
    const next = chrome.runtime.connect({ name: VISIT_PORT });
    port = next;
    next.onMessage.addListener((msg: ToPage) => apply(msg.visit));
    next.onDisconnect.addListener(() => {
      void chrome.runtime?.lastError;
      if (port !== next) return;
      port = null;
      if (visit) setTimeout(() => !port && connect(), 500);
    });
  }

  // ---- Input ---------------------------------------------------------------

  // Nothing done here reaches the page (a click on the pill must not pause its video) or moves its focus.
  for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend"]) {
    layer.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === "mousedown") e.preventDefault();
    });
  }

  let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  pill.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target === close) return;
    // Where it is now, even in the middle of settling.
    const box = pill.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, left: box.left, top: box.top, moved: false };
    pill.setPointerCapture(e.pointerId);
  });
  pill.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    pill.classList.remove("settle");
    const { width, height } = room();
    position = { x: clamp((drag.left + dx - 8) / width), y: clamp((drag.top + dy - 8) / height) };
    movePill();
  });
  pill.addEventListener("pointerup", () => {
    if (!drag) return;
    pill.classList.toggle("settle", drag.moved);
    if (drag.moved) {
      // Settles against the nearest edge of the window.
      const { width, height } = room();
      const gaps = [position.x * width, (1 - position.x) * width, position.y * height, (1 - position.y) * height];
      const edge = gaps.indexOf(Math.min(...gaps));
      position = edge < 2 ? { x: edge, y: position.y } : { x: position.x, y: edge - 2 };
      void chrome.storage.local.set({ [posKey]: position });
    } else {
      const open = pill.classList.toggle("open");
      clearTimeout(openTimer);
      if (open) openTimer = setTimeout(() => (pill.classList.remove("open"), movePill()), OPEN_MS);
    }
    movePill();
    drag = null;
  });
  pill.addEventListener("pointercancel", () => (drag = null));
  close.addEventListener("click", (e) => {
    if (e.isTrusted) post({ type: "close" });
  });

  document.addEventListener("fullscreenchange", () => {
    if (!visit) return;
    place();
    tick();
  });
  addEventListener("resize", () => visit && tick());
  // Back from the back/forward cache: the port was closed while away.
  addEventListener("pageshow", (e) => e.persisted && connect());
  document.addEventListener("visibilitychange", () => visit && document.visibilityState === "visible" && tick());

  void chrome.storage.local.get(posKey).then((stored) => {
    const saved = stored[posKey] as Position | undefined;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) position = saved;
    movePill();
  });
  connect();

  return () => (port ? post({ type: "sync" }) : connect());
}

// Injected again on every navigation inside the site; one copy per document.
const scope = globalThis as { __dopadamVisit?: () => void };
if (scope.__dopadamVisit) scope.__dopadamVisit();
else if (window.top === window) scope.__dopadamVisit = start();
