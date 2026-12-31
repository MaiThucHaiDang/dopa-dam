// Shared plumbing of the dam drawings: DPR-aware sizing, a frame loop that rests when hidden, and the token colours.

let motionOff = false;

/** A page whose user turned effects off: drawings mounted from now on are still. */
export function setMotionOff(off: boolean): void {
  motionOff = off;
}

export function reducedMotion(): boolean {
  if (motionOff) return true;
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const FALLBACK = {
  bg: "#0F2B26",
  surface: "#17382F",
  raised: "#21483E",
  border: "#345C50",
  text: "#F4EDDB",
  accent: "#6BCBA9",
  power: "#F2BE4A",
  danger: "#F39A73",
  waterDeep: "#17695A",
  foam: "#DDF1E1",
  stone: "#8B8A7B",
  stoneLight: "#B8B4A1",
  stoneDark: "#55594F",
  silt: "#A44A2C",
  siltLight: "#D97848",
};
export type Palette = typeof FALLBACK;

const VARS: Record<keyof Palette, string> = {
  bg: "bg",
  surface: "surface",
  raised: "surface-raised",
  border: "border",
  text: "text",
  accent: "accent",
  power: "power",
  danger: "danger",
  waterDeep: "water-deep",
  foam: "foam",
  stone: "stone",
  stoneLight: "stone-light",
  stoneDark: "stone-dark",
  silt: "silt",
  siltLight: "silt-light",
};

export function palette(): Palette {
  const style = getComputedStyle(document.documentElement);
  const out = { ...FALLBACK };
  for (const key of Object.keys(VARS) as (keyof Palette)[]) {
    const value = style.getPropertyValue(`--dd-${VARS[key]}`).trim();
    if (value) out[key] = value;
  }
  return out;
}

/** "#rrggbb" mixed with another: t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const channel = (shift: number) => Math.round(((x >> shift) & 255) * (1 - t) + ((y >> shift) & 255) * t);
  return `#${((1 << 24) | (channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).slice(1)}`;
}

export interface Surface {
  ctx: CanvasRenderingContext2D | null;
  /** Size in CSS pixels. */
  width: number;
  height: number;
  /** Asks for one more frame. */
  wake(): void;
  destroy(): void;
}

/**
 * Sizes the canvas for the screen and calls `frame` while it returns true. Nothing runs while the page is hidden
 * or the canvas is not in the document.
 */
export function surface(canvas: HTMLCanvasElement, frame: (now: number) => boolean, resized: () => void): Surface {
  let raf = 0;
  let dead = false;
  const state: Surface = {
    ctx: canvas.getContext("2d"),
    width: 0,
    height: 0,
    wake() {
      if (!raf && !dead && document.visibilityState !== "hidden") raf = requestAnimationFrame(tick);
    },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
  const fit = (): boolean => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (!width || !height) return false;
    if (width !== state.width || height !== state.height || canvas.width !== Math.round(width * ratio)) {
      state.width = width;
      state.height = height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      state.ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
      resized();
    }
    return true;
  };
  function tick(now: number): void {
    raf = 0;
    if (dead || !canvas.isConnected || !fit()) return;
    if (frame(now)) state.wake();
  }
  const onVisible = () => state.wake();
  document.addEventListener("visibilitychange", onVisible);
  // Also covers a canvas that is put into the document after it was mounted.
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => state.wake()) : null;
  observer?.observe(canvas);
  // The first frame also does the first sizing: the caller has its handle by then.
  state.wake();
  return state;
}
