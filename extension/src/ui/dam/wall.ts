// The stone wall that drops over an entertainment app: it falls course by course, can crack, lift away, open a gate
// or burst into a flood. Pure drawing on one canvas; the caller puts its controls on top.
import { mix, palette, reducedMotion, surface } from "./canvas";
import {
  BREATH_MS,
  CREST,
  FALL_MS,
  breath,
  courseCount,
  courseOffset,
  courseTiming,
  crackSegments,
  crackVisible,
  rng,
  wallStones,
  type CrackSegment,
  type Stone,
} from "./layout";
import { waves } from "./water";

export type WallState = "falling" | "standing" | "lifting" | "lifted" | "opening" | "open" | "bursting" | "burst";

export const LIFT_MS = 500;
export const GATE_MS = 600;
export const BURST_MS = 1400;
const DUST_MS = 450;

export interface WallOptions {
  onLanded?: () => void;
  seed?: number;
  /** Already in place, without the fall (to burst a wall that was not on screen). */
  standing?: boolean;
}

export interface Wall {
  lift(): Promise<void>;
  openGate(): Promise<void>;
  setCracks(progress: number): void;
  burst(): Promise<void>;
  destroy(): void;
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const easeIn = (p: number) => p * p;
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

export function mountWall(canvas: HTMLCanvasElement, options: WallOptions = {}): Wall {
  const still = reducedMotion();
  const colors = palette();
  const seed = options.seed ?? 7;
  let stones: Stone[] = [];
  let cracks: CrackSegment[] = [];
  let cache: HTMLCanvasElement | null = null;
  let state: WallState = still || options.standing ? "standing" : "falling";
  let since: number | null = null;
  let crack = 0;
  let shownCrack = 0;
  let landed = false;
  let lastDraw = 0;
  const timers: ReturnType<typeof setTimeout>[] = [];
  canvas.dataset.state = state;

  const land = () => {
    if (landed) return;
    landed = true;
    options.onLanded?.();
  };

  const set = (next: WallState) => {
    state = next;
    since = null;
    canvas.dataset.state = next;
    view.wake();
  };

  const view = surface(
    canvas,
    (now) => {
      since ??= now;
      const t = now - since;
      const moving = state === "falling" || state === "lifting" || state === "opening" || state === "bursting";
      // The resting water needs only half the frames.
      if (!moving && now - lastDraw < 32 && !still) return true;
      lastDraw = now;
      draw(t, now);
      if (state === "falling" && t >= FALL_MS + DUST_MS) set("standing");
      return !still && state !== "lifted";
    },
    () => {
      stones = wallStones(view.width, view.height, seed);
      cracks = crackSegments(view.width, view.height, seed + 4);
      cache = null;
    },
  );

  if (state === "falling") timers.push(setTimeout(land, FALL_MS));
  else queueMicrotask(land);

  function stonePath(ctx: CanvasRenderingContext2D, s: Stone, gap: number): [number, number][] {
    const corners: [number, number][] = [
      [s.x + gap + s.cut[0][0], s.y + gap + s.cut[0][1]],
      [s.x + s.w - gap + s.cut[1][0], s.y + gap + s.cut[1][1]],
      [s.x + s.w - gap + s.cut[2][0], s.y + s.h - gap + s.cut[2][1]],
      [s.x + gap + s.cut[3][0], s.y + s.h - gap + s.cut[3][1]],
    ];
    ctx.beginPath();
    corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    return corners;
  }

  function stone(ctx: CanvasRenderingContext2D, s: Stone): void {
    // Mortar behind the stone, so the joints stay closed while a course falls.
    ctx.fillStyle = mix(colors.bg, colors.stoneDark, 0.35);
    ctx.fillRect(s.x - 0.5, s.y - 0.5, s.w + 1, s.h + 1);
    const c = stonePath(ctx, s, 2);
    const body = mix(colors.stoneDark, colors.stone, 0.25 + s.tone * 0.7);
    ctx.fillStyle = body;
    ctx.fill();
    const edge = (from: number[], color: string) => {
      ctx.beginPath();
      from.forEach((i, n) => (n ? ctx.lineTo(c[i][0], c[i][1]) : ctx.moveTo(c[i][0], c[i][1])));
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    };
    edge([3, 0, 1], mix(body, colors.stoneLight, 0.6));
    edge([1, 2, 3], mix(body, colors.bg, 0.55));
    // Chisel marks and moss, placed from the stone's own numbers so they never flicker.
    const random = rng(Math.round(s.x * 31 + s.y * 7) + 1);
    ctx.fillStyle = mix(body, colors.bg, 0.25);
    for (let i = 0; i < 5; i++) ctx.fillRect(s.x + 8 + random() * Math.max(1, s.w - 18), s.y + 8 + random() * Math.max(1, s.h - 18), 2 + random() * 3, 1.5);
    if (s.moss) {
      ctx.fillStyle = "#3F6B57";
      for (let i = 0; i < 9; i++) {
        ctx.beginPath();
        ctx.arc(c[0][0] + 6 + random() * s.w * 0.45, c[0][1] + 2 + random() * 5, 1.5 + random() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** The capstones along the crest, part of the top course. */
  function capstone(ctx: CanvasRenderingContext2D, y: number): void {
    ctx.fillStyle = colors.stoneLight;
    ctx.fillRect(0, y - 8, view.width, 9);
    ctx.fillStyle = colors.stoneDark;
    ctx.fillRect(0, y + 1, view.width, 4);
    ctx.fillStyle = mix(colors.stoneLight, colors.bg, 0.4);
    for (let x = 34; x < view.width; x += 68) ctx.fillRect(x, y - 8, 2, 9);
  }

  function courseShape(ctx: CanvasRenderingContext2D, t: number): void {
    const courses = courseCount(view.height);
    for (const s of stones) {
      const dy = state === "falling" ? courseOffset(t, s.course, courses, view.height) : 0;
      if (dy <= -view.height) continue;
      ctx.save();
      ctx.translate(0, dy);
      stone(ctx, s);
      if (s.course === courses - 1) capstone(ctx, s.y);
      ctx.restore();
    }
  }

  function standingWall(): HTMLCanvasElement {
    if (cache) return cache;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d")!;
    ctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
    const was = state;
    state = "standing";
    courseShape(ctx, FALL_MS);
    state = was;
    // Darkness towards the foot of the dam gives it depth and keeps the controls readable.
    const shade = ctx.createLinearGradient(0, view.height * CREST, 0, view.height);
    shade.addColorStop(0, "rgb(4 16 23 / 0)");
    shade.addColorStop(1, "rgb(4 16 23 / 0.38)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, view.height * CREST + 5, view.width, view.height);
    return (cache = copy);
  }

  function reservoir(ctx: CanvasRenderingContext2D, now: number): void {
    const { width, height } = view;
    const crest = height * CREST;
    const swell = still ? 0.5 : breath(now).swell;
    const level = crest * (0.62 - swell * 0.3);
    const phase = still ? 0 : (now / BREATH_MS) * Math.PI * 2;
    waves(ctx, 0, width, level - 6, crest + 20, 5, 190, -phase * 1.6, mix(colors.waterDeep, colors.bg, 0.35));
    waves(ctx, 0, width, level + 6, crest + 20, 4, 130, phase * 2.3, colors.waterDeep, mix(colors.waterDeep, colors.accent, 0.7));
  }

  function drawCracks(ctx: CanvasRenderingContext2D): void {
    shownCrack = still ? crack : shownCrack + (crack - shownCrack) * 0.15;
    if (crack - shownCrack < 0.01) shownCrack = crack;
    ctx.lineCap = "round";
    for (const s of crackVisible(cracks, shownCrack)) {
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.strokeStyle = colors.bg;
      ctx.lineWidth = s.width + 2;
      ctx.stroke();
      // Water glinting through the deeper cracks.
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = s.width * 0.45;
      ctx.stroke();
    }
  }

  function dust(ctx: CanvasRenderingContext2D, t: number): void {
    const courses = courseCount(view.height);
    const courseH = (view.height * (1 - CREST)) / courses;
    for (let c = 0; c < courses; c++) {
      const age = t - courseTiming(c, courses).land;
      if (age < 0 || age > DUST_MS) continue;
      const random = rng(c * 97 + 5);
      const p = age / DUST_MS;
      ctx.fillStyle = `rgb(160 178 188 / ${0.45 * (1 - p)})`;
      for (let i = 0; i < 12; i++) {
        ctx.beginPath();
        ctx.arc(random() * view.width + (random() - 0.5) * 60 * p, view.height - c * courseH - random() * 24 * p, 3 + random() * 9 * p, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function shake(t: number): number {
    const courses = courseCount(view.height);
    let amount = 0;
    for (let c = 0; c < courses; c++) {
      const age = t - courseTiming(c, courses).land;
      if (age >= 0 && age < 160) amount = Math.max(amount, 3 * (1 - age / 160));
    }
    return amount;
  }

  function gate(ctx: CanvasRenderingContext2D, p: number, now: number): void {
    const { width, height } = view;
    const w = Math.min(width * 0.5, 260);
    const x = (width - w) / 2;
    const top = height * 0.42;
    const lift = easeInOut(clamp(p / 0.6));
    ctx.fillStyle = colors.bg;
    ctx.fillRect(x, top, w, height - top);
    // Water rushing out of the opening.
    const mouth = top + (height - top) * lift;
    ctx.fillStyle = colors.waterDeep;
    ctx.fillRect(x, top, w, mouth - top);
    ctx.strokeStyle = colors.foam;
    ctx.lineWidth = 2;
    const random = rng(23);
    for (let i = 0; i < 40; i++) {
      const sx = x + 6 + random() * (w - 12);
      const sy = top + ((random() * (height - top) + now * (0.7 + random() * 0.6)) % (height - top));
      if (sy > mouth) continue;
      ctx.globalAlpha = 0.25 + random() * 0.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, Math.min(mouth, sy + 14 + random() * 26));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    waves(ctx, Math.max(0, x - 60 * p), Math.min(width, x + w + 60 * p), height - height * 0.14 * p, height, 7, 50, now / 60, colors.accent, colors.foam);
    // The steel gate itself, sliding up into the wall.
    const gateH = (height - top) * (1 - lift);
    ctx.fillStyle = colors.stoneDark;
    ctx.fillRect(x, top, w, gateH);
    ctx.fillStyle = colors.stone;
    for (let y = top + 10; y < top + gateH - 6; y += 34) ctx.fillRect(x + 6, y, w - 12, 5);
    ctx.strokeStyle = colors.stoneLight;
    ctx.lineWidth = 8;
    ctx.strokeRect(x, top, w, height - top + 8);
  }

  function burstFrame(ctx: CanvasRenderingContext2D, t: number, now: number): void {
    const { width, height } = view;
    const p = clamp(t / BURST_MS);
    const s = t / 1000;
    for (let i = 0; i < stones.length && p < 1; i++) {
      const st = stones[i];
      const random = rng(i * 13 + 3);
      const cx = st.x + st.w / 2;
      const cy = st.y + st.h / 2;
      const vx = (cx - width / 2) * (1.2 + random() * 1.8);
      const vy = (cy - height * 0.55) * (0.8 + random()) - 180 - random() * 260;
      ctx.save();
      ctx.translate(cx + vx * s, cy + vy * s + 900 * s * s);
      ctx.rotate((random() - 0.5) * 9 * s);
      ctx.translate(-cx, -cy);
      stone(ctx, st);
      ctx.restore();
    }
    const level = height * (1 - easeIn(clamp((p - 0.08) / 0.82)) * 1.12);
    waves(ctx, 0, width, level - 22, height, 20, 210, now / 130, colors.accent);
    waves(ctx, 0, width, level, height, 14, 140, -now / 100, colors.waterDeep, colors.foam);
    const random = rng(41);
    ctx.fillStyle = colors.foam;
    for (let i = 0; i < 70 && p < 1; i++) {
      ctx.globalAlpha = 0.3 + random() * 0.6;
      ctx.beginPath();
      ctx.arc(random() * width + Math.sin(now / 200 + i) * 8, level - 40 + random() * 90, 1 + random() * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** After the burst: a calm flood with a few of the stones bobbing in it. */
  function flood(ctx: CanvasRenderingContext2D, now: number): void {
    const { width, height } = view;
    const beat = now / 900;
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, width, height);
    waves(ctx, 0, width, height * 0.05, height, 9, 210, beat, mix(colors.waterDeep, colors.bg, 0.3), mix(colors.waterDeep, colors.accent, 0.7));
    waves(ctx, 0, width, height * 0.56, height, 11, 170, -beat * 1.3, colors.waterDeep, colors.accent);
    for (let i = 0; i < 5; i++) {
      const s = stones[(i * 11 + 3) % stones.length];
      const random = rng(i * 29 + 2);
      const x = width * (0.08 + i * 0.2 + random() * 0.05);
      const y = height * (0.62 + random() * 0.26) + Math.sin(beat * 1.4 + i * 2) * 8;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(beat + i) * 0.25);
      ctx.scale(0.55, 0.55);
      ctx.translate(-(s.x + s.w / 2), -(s.y + s.h / 2));
      stone(ctx, s);
      ctx.restore();
      waves(ctx, x - 46, x + 46, y + 12, y + 30, 3, 40, beat * 2 + i, colors.waterDeep, mix(colors.waterDeep, colors.foam, 0.5));
    }
    waves(ctx, 0, width, height * 0.9, height, 8, 120, beat * 1.8, mix(colors.waterDeep, colors.accent, 0.3), colors.foam);
  }

  function draw(t: number, now: number): void {
    const ctx = view.ctx;
    if (!ctx) return;
    const { width, height } = view;
    ctx.clearRect(0, 0, width, height);
    if (state === "lifted") return;
    if (state === "burst") {
      flood(ctx, still ? 0 : now);
      return;
    }
    if (state === "bursting") {
      burstFrame(ctx, t, now);
      return;
    }
    ctx.save();
    if (state === "lifting") {
      const p = clamp(t / LIFT_MS);
      ctx.translate(0, -easeInOut(p) * (height + 40));
    }
    if (state === "falling") {
      const a = shake(t);
      ctx.translate(Math.sin(t / 11) * a, Math.cos(t / 9) * a);
      if (courseOffset(t, courseCount(height) - 1, courseCount(height), height) === 0) reservoir(ctx, now);
      courseShape(ctx, t);
      dust(ctx, t);
    } else {
      reservoir(ctx, now);
      ctx.drawImage(standingWall(), 0, 0, width, height);
      if (state === "opening" || state === "open") gate(ctx, state === "open" ? 1 : clamp(t / GATE_MS), still ? 0 : now);
      drawCracks(ctx);
    }
    if (state === "lifting") {
      const random = rng(59);
      ctx.fillStyle = colors.accent;
      for (let i = 0; i < 40; i++) {
        const x = random() * width;
        const fall = (t / LIFT_MS) * (40 + random() * 160);
        ctx.fillRect(x, height - 4 + fall, 2, 6 + random() * 12);
      }
    }
    ctx.restore();
  }

  /** Plays one of the exit animations; the promise settles on a timer, so a hidden page never gets stuck. */
  function play(during: WallState, after: WallState, ms: number): Promise<void> {
    land();
    if (still) {
      set(after);
      return Promise.resolve();
    }
    set(during);
    return new Promise((resolve) => {
      timers.push(
        setTimeout(() => {
          set(after);
          resolve();
        }, ms),
      );
    });
  }

  return {
    lift: () => play("lifting", "lifted", LIFT_MS),
    openGate: () => play("opening", "open", GATE_MS),
    burst: () => play("bursting", "burst", BURST_MS),
    setCracks(progress: number) {
      crack = clamp(progress);
      view.wake();
    },
    destroy() {
      for (const timer of timers) clearTimeout(timer);
      view.destroy();
    },
  };
}
