// Movement between screens: a short transition on navigation (View Transitions where the browser has them, a plain
// CSS entrance elsewhere) and leaving a sub-screen: it shrinks around its middle, blurs and turns see-through over
// the screen it goes back to. The back button plays it; in the installed app a drag from either edge drives it.

export type NavKind = "tab" | "push" | "pop";

/** Width of the strip at each side edge where a back drag can start. */
export const EDGE_PX = 24;
/** Released past this share of the width, or faster than SPEED, it goes back. */
const DISTANCE = 0.35;
const SPEED_PX_PER_MS = 0.5;
/** The drag, as a share of the width, that takes the screen all the way out, and how much of it moves sideways. */
const FULL = 0.8;
const LEAN = 0.08;
/** A drag let go moves on from where it is; the back button plays the whole way. */
const SETTLE_MS = 220;
const LEAVE_MS = 300;
const FADE_MS = 160;
/** The leaving screen at the far end. */
const END_SCALE = 0.78;
const MAX_BLUR_PX = 10;
const MAX_RADIUS_PX = 40;

type ViewTransitions = Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };

export function transition(kind: NavKind, update: () => void, entering: () => Element | null): void {
  const doc = document as ViewTransitions;
  const html = document.documentElement;
  if (!doc.startViewTransition || document.visibilityState !== "visible") {
    update();
    entering()?.classList.add(kind === "tab" ? "enter-view" : `in-${kind}`);
    return;
  }
  html.dataset.nav = kind;
  const running = doc.startViewTransition(update);
  // A newer navigation skips this one; the promises then reject, which is fine.
  running.ready.catch(() => undefined);
  void running.finished
    .catch(() => undefined)
    .then(() => {
      if (html.dataset.nav === kind) delete html.dataset.nav;
    });
}

/**
 * Installed to the home screen. In a browser tab the left edge belongs to the browser's own back gesture, which is
 * left alone.
 */
export function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches)
  );
}

export interface SwipeHooks {
  /** Whether the screen shown now can be dragged away. */
  enabled(): boolean;
  /** The screen to show behind it. */
  under(): HTMLElement;
  /** Go back; the next render replaces both screens. */
  back(): void;
  /** The drag was given up. */
  cancelled(): void;
}

export interface Swipe {
  /** True while the screen is under the finger or settling: it must not be rebuilt. */
  active(): boolean;
  /** The back button: the same way out, on its own. False if there is nothing to animate. */
  leave(): boolean;
  /** Another navigation took over: forget the screens without going back. */
  reset(): void;
  destroy(): void;
}

export function mountSwipeBack(root: HTMLElement, hooks: SwipeHooks): Swipe {
  /** `side` is 1 for a drag from the left edge, -1 from the right one. */
  let start: { id: number; x: number; y: number; side: 1 | -1 } | null = null;
  let page: HTMLElement | null = null;
  let under: HTMLElement | null = null;
  let samples: { x: number; t: number }[] = [];
  let settling: ReturnType<typeof setTimeout> | undefined;
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Draws the way out at `p` 0..1, with the screen moved `shift` pixels sideways. */
  function paint(p: number, shift: number): void {
    under!.style.opacity = String(0.5 + 0.5 * p);
    if (reduced()) {
      page!.style.opacity = String(1 - p);
      return;
    }
    page!.style.opacity = String(1 - 0.6 * p);
    page!.style.transform = `translateX(${shift}px) scale(${1 - (1 - END_SCALE) * p})`;
    page!.style.filter = `blur(${MAX_BLUR_PX * p}px)`;
    // Rounded corners on the part in view.
    const top = Number(page!.dataset.top);
    const bottom = Number(page!.dataset.bottom);
    page!.style.clipPath = `inset(${top}px 0 ${bottom}px 0 round ${Math.min(MAX_RADIUS_PX, MAX_RADIUS_PX * 3 * p)}px)`;
    under!.style.transform = `scale(${0.96 + 0.04 * p})`;
  }

  function engage(): boolean {
    page = root.querySelector<HTMLElement>("main.page");
    if (!page) return false;
    under = hooks.under();
    under.classList.add("underlay");
    under.inert = true;
    under.setAttribute("aria-hidden", "true");
    root.prepend(under);
    page.classList.remove("enter-view", "in-push", "in-pop");
    page.classList.add("dragging");
    // It shrinks around the middle of what is in view.
    page.dataset.top = String(scrollY);
    page.dataset.bottom = String(Math.max(0, page.offsetHeight - scrollY - innerHeight));
    page.style.transformOrigin = `50% ${scrollY + innerHeight / 2}px`;
    if (!reduced()) page.style.willChange = "transform, opacity, filter";
    paint(0, 0);
    return true;
  }

  /** Moves on from wherever the screen is now to the end of the way, or back home. */
  function finish(back: boolean, shift: number, ms: number): void {
    const from = page!;
    const behind = under!;
    const time = reduced() ? FADE_MS : ms;
    for (const screen of [from, behind]) {
      screen.classList.add("settling");
      screen.style.transitionDuration = `${time}ms`;
    }
    // The starting point has to be laid out, or there is nothing to move from.
    void from.offsetWidth;
    if (back) {
      paint(1, shift);
      from.style.opacity = "0";
    } else {
      paint(0, 0);
    }
    settling = setTimeout(() => {
      settling = undefined;
      page = under = null;
      if (back) {
        hooks.back();
        return;
      }
      behind.remove();
      from.classList.remove("dragging", "settling");
      from.removeAttribute("style");
      hooks.cancelled();
    }, time);
  }

  function reset(): void {
    clearTimeout(settling);
    settling = undefined;
    start = null;
    under?.remove();
    page?.classList.remove("dragging", "settling");
    page?.removeAttribute("style");
    page = under = null;
  }

  const onDown = (e: PointerEvent) => {
    if (settling !== undefined || page || e.pointerType === "mouse" || !e.isPrimary) return;
    const side = e.clientX <= EDGE_PX ? 1 : e.clientX >= innerWidth - EDGE_PX ? -1 : null;
    if (side === null || !isStandalone() || !hooks.enabled()) return;
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, side };
    samples = [];
  };
  const onMove = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const { side } = start;
    const dx = (e.clientX - start.x) * side;
    const dy = e.clientY - start.y;
    if (!page) {
      // Mostly vertical: it is a scroll.
      if (Math.abs(dy) > 10 && Math.abs(dy) >= dx) start = null;
      else if (dx > 10 && dx > Math.abs(dy)) {
        if (engage()) root.setPointerCapture?.(e.pointerId);
        else start = null;
      }
      if (!page) return;
    }
    samples.push({ x: e.clientX, t: e.timeStamp });
    while (samples.length > 2 && e.timeStamp - samples[0].t > 100) samples.shift();
    const moved = Math.max(0, dx);
    // It shrinks in place and only leans towards the finger.
    paint(Math.min(1, moved / (innerWidth * FULL)), moved * LEAN * side);
  };
  const onEnd = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const { side } = start;
    const dx = (e.clientX - start.x) * side;
    start = null;
    if (!page) return;
    const first = samples[0];
    const elapsed = first ? e.timeStamp - first.t : 0;
    const speed = first && elapsed > 0 ? ((e.clientX - first.x) * side) / elapsed : 0;
    // A finger moving back towards the edge gives up, however far it got.
    const go = e.type === "pointerup" && speed > -SPEED_PX_PER_MS / 2 && (dx / innerWidth > DISTANCE || (dx > 24 && speed > SPEED_PX_PER_MS));
    finish(go, Math.max(0, dx) * LEAN * side, SETTLE_MS);
  };

  root.addEventListener("pointerdown", onDown);
  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerup", onEnd);
  root.addEventListener("pointercancel", onEnd);
  return {
    active: () => page !== null,
    leave() {
      if (page || !hooks.enabled() || !engage()) return false;
      finish(true, 0, LEAVE_MS);
      return true;
    },
    reset,
    destroy() {
      reset();
      root.removeEventListener("pointerdown", onDown);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerup", onEnd);
      root.removeEventListener("pointercancel", onEnd);
    },
  };
}
