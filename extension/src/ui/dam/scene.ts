// The hero picture: a reservoir among karst hills, the dam and its powerhouse. The water height is today's
// entertainment time against the budget: jade while it is within the budget, red with silt once it runs over, as the
// Đà river turns from spring to autumn. The windows light up with the electricity earned.
import { mix, palette, reducedMotion, surface } from "./canvas";
import { rng } from "./layout";
import { drawTurbine } from "./turbine";
import { waves } from "./water";

export interface SceneProps {
  /** Water level: 0 empty, 1 at the crest, above 1 spills over (at most 1.2). */
  level: number;
  /** kWh today. */
  energy: number;
  /** A study session or an allow window is running: the turbine turns. */
  active: boolean;
}

export const LEVEL_MS = 800;

/** Where an overlay can draw on the finished picture: a point of the dam's crest, `t` from 0 (left) to 1. */
export interface SceneFrame {
  width: number;
  height: number;
  /** Frame time, 0 when still. */
  now: number;
  crest(t: number): { x: number; y: number };
}

export type SceneOverlay = (ctx: CanvasRenderingContext2D, frame: SceneFrame) => void;

export interface Scene {
  update(props: SceneProps): void;
  destroy(): void;
}

const clampLevel = (v: number) => Math.max(0, Math.min(1.2, v));

export function mountScene(canvas: HTMLCanvasElement, initial: SceneProps, overlay?: SceneOverlay): Scene {
  const still = reducedMotion();
  const colors = palette();
  let props = initial;
  let shown = clampLevel(initial.level);
  let from = shown;
  let changed: number | null = null;
  let angle = 0;
  let last: number | null = null;
  canvas.dataset.level = String(shown);

  const view = surface(
    canvas,
    (now) => {
      const target = clampLevel(props.level);
      if (changed === null) changed = now;
      const p = still ? 1 : Math.min(1, (now - changed) / LEVEL_MS);
      shown = from + (target - from) * (1 - (1 - p) ** 3);
      if (props.active && !still && last !== null) angle += Math.min(64, now - last) * 0.0022;
      // Calm water needs only half the frames.
      if (still || last === null || now - last >= 32 || p < 1) {
        last = now;
        draw(still ? 0 : now);
      }
      return !still;
    },
    () => (last = null),
  );

  /** A line of karst hills: steep, rounded, uneven. */
  function hills(ctx: CanvasRenderingContext2D, seed: number, base: number, rise: number, step: number, color: string): void {
    const random = rng(seed);
    const { width, height } = view;
    ctx.beginPath();
    ctx.moveTo(-step, height);
    ctx.lineTo(-step, base);
    for (let x = -step; x < width + step; ) {
      const wide = step * (0.55 + random() * 0.8);
      const top = base - rise * (0.35 + random() * 0.65);
      ctx.bezierCurveTo(x + wide * 0.16, top + rise * 0.12, x + wide * 0.3, top, x + wide * 0.5, top);
      ctx.bezierCurveTo(x + wide * 0.74, top, x + wide * 0.8, base - rise * 0.2, x + wide, base - rise * 0.12 * random());
      x += wide;
    }
    ctx.lineTo(width + step * 2, height);
    ctx.fillStyle = color;
    ctx.fill();
  }

  /** Morning mist lying in the valley. */
  function mist(ctx: CanvasRenderingContext2D, top: number, bottom: number, strength: number): void {
    const veil = ctx.createLinearGradient(0, top, 0, bottom);
    veil.addColorStop(0, "rgb(221 241 225 / 0)");
    veil.addColorStop(0.7, `rgb(221 241 225 / ${strength})`);
    veil.addColorStop(1, "rgb(221 241 225 / 0)");
    ctx.fillStyle = veil;
    ctx.fillRect(0, top, view.width, bottom - top);
  }

  function draw(now: number): void {
    const ctx = view.ctx;
    if (!ctx) return;
    const { width: w, height: h } = view;
    const ground = h * 0.86;
    const crest = h * 0.46;

    // The river runs clear, then red once the budget is spent.
    const red = Math.max(0, Math.min(1, (shown - 0.92) / 0.1));
    const deep = mix(colors.waterDeep, colors.silt, red);
    const light = mix(colors.accent, colors.siltLight, red);

    const sky = ctx.createLinearGradient(0, 0, 0, ground);
    sky.addColorStop(0, colors.bg);
    sky.addColorStop(0.62, mix(colors.waterDeep, colors.foam, 0.16));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const step = Math.max(70, Math.min(170, w * 0.17));
    hills(ctx, 12, h * 0.6, h * 0.3, step, mix(colors.waterDeep, colors.foam, 0.07));
    mist(ctx, h * 0.36, h * 0.66, 0.2);
    hills(ctx, 31, h * 0.7, h * 0.25, step * 1.25, mix(colors.bg, colors.waterDeep, 0.62));
    mist(ctx, h * 0.5, h * 0.76, 0.12);
    hills(ctx, 8, h * 0.84, h * 0.2, step * 1.5, mix(colors.bg, colors.waterDeep, 0.22));

    // Reservoir behind the dam, up to today's level (never quite dry).
    const fill = (q: number) => ground - (ground - crest) * (0.14 + 0.86 * q);
    const surfaceY = fill(Math.min(1.08, shown));
    const phase = now / 700;
    const topL = w * 0.34;
    const topR = w * 0.69;
    waves(ctx, 0, topL + w * 0.06, surfaceY - 4, h, 3, 90, -phase * 0.7, mix(deep, light, 0.45));
    waves(ctx, 0, topL + w * 0.06, surfaceY + 3, h, 3, 62, phase, deep, light);
    // The staff gauge: a painted board in the water, red above the last quarter.
    const boardW = Math.max(9, Math.min(15, w * 0.016));
    const boardX = topL - boardW * 2.1;
    const boardTop = fill(1) - h * 0.02;
    ctx.fillStyle = colors.text;
    ctx.fillRect(boardX, boardTop, boardW, ground - boardTop);
    for (let i = 0; i < 20; i++) {
      const y = fill(1 - i / 20);
      const next = fill(1 - (i + 0.5) / 20);
      ctx.fillStyle = i < 5 ? colors.silt : colors.bg;
      ctx.fillRect(boardX + (i % 5 ? boardW * 0.45 : 0), y, i % 5 ? boardW * 0.55 : boardW, Math.max(1, (next - y) * 0.9));
    }
    // Seen through the water below the surface.
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = deep;
    ctx.fillRect(boardX - 1, surfaceY + 5, boardW + 2, h);
    ctx.globalAlpha = 1;

    // River below the dam and the ground.
    ctx.fillStyle = mix(colors.bg, colors.surface, 0.5);
    ctx.fillRect(w * 0.4, ground, w, h - ground);
    waves(ctx, w * 0.4, w, ground + h * 0.05, h, 2, 40, -phase * 1.6, mix(deep, colors.bg, 0.3), mix(deep, light, 0.5));
    // The rock the dam stands on, sloping into the river.
    ctx.fillStyle = mix(colors.bg, colors.surface, 0.35);
    ctx.beginPath();
    ctx.moveTo(0, ground + h * 0.035);
    ctx.lineTo(w * 0.5, ground + h * 0.035);
    ctx.quadraticCurveTo(w * 0.6, ground + h * 0.06, w * 0.64, h);
    ctx.lineTo(0, h);
    ctx.fill();

    // The dam: a curved wall seen slightly from the side, its crest arching over the valley.
    const footL = w * 0.39;
    const footR = w * 0.66;
    const rise = h * 0.035;
    const crestY = (t: number) => crest - rise * 4 * t * (1 - t);
    const crestX = (t: number) => topL + (topR - topL) * t;
    const face = () => {
      ctx.beginPath();
      ctx.moveTo(topL, crest);
      ctx.quadraticCurveTo((topL + topR) / 2, crest - rise * 2, topR, crest);
      ctx.quadraticCurveTo(footR - w * 0.025, crest + (ground - crest) * 0.55, footR + w * 0.02, ground + h * 0.02);
      ctx.quadraticCurveTo((footL + footR) / 2, ground + h * 0.06, footL, ground + h * 0.02);
      ctx.quadraticCurveTo(footL - w * 0.005, crest + (ground - crest) * 0.55, topL, crest);
      ctx.closePath();
    };
    face();
    const concrete = ctx.createLinearGradient(topL, 0, topR, 0);
    concrete.addColorStop(0, colors.stone);
    concrete.addColorStop(1, colors.stoneLight);
    ctx.fillStyle = concrete;
    ctx.fill();
    ctx.save();
    face();
    ctx.clip();
    // Light comes from the right: the near flank lies in shade.
    ctx.fillStyle = "rgb(15 43 38 / 0.34)";
    ctx.beginPath();
    ctx.moveTo(topL - 6, crest - rise * 2);
    ctx.lineTo(topL + (topR - topL) * 0.2, crest - rise * 2);
    ctx.lineTo(footL + (footR - footL) * 0.34, h);
    ctx.lineTo(topL - 6, h);
    ctx.fill();
    ctx.strokeStyle = mix(colors.stone, colors.stoneDark, 0.45);
    ctx.lineWidth = 1;
    const course = (ground - crest) / 6;
    for (let i = 1; i < 8; i++) {
      const y = crest + i * course;
      ctx.beginPath();
      ctx.moveTo(topL - 4, y);
      ctx.quadraticCurveTo((topL + topR) / 2, y - rise * 2 * Math.max(0, 1 - i / 7), topR + 4, y);
      ctx.stroke();
    }
    // Buttresses between the gates, leaning with the face.
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const x = crestX(t);
      const bottom = footL + (footR - footL) * t;
      for (const [side, tone] of [
        [-1, colors.stoneDark],
        [1, mix(colors.stoneLight, colors.text, 0.3)],
      ] as const) {
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.moveTo(x, crestY(t));
        ctx.lineTo(x + 2.5 * side, crestY(t));
        ctx.lineTo(bottom + 5 * side, ground + h * 0.06);
        ctx.lineTo(bottom, ground + h * 0.06);
        ctx.fill();
      }
    }
    ctx.restore();

    // Crest road, rail and lamps.
    ctx.strokeStyle = mix(colors.stoneLight, colors.text, 0.45);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(topL - 3, crest);
    ctx.quadraticCurveTo((topL + topR) / 2, crest - rise * 2, topR + 3, crest);
    ctx.stroke();
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const x = crestX(t);
      const y = crestY(t) - h * 0.035;
      ctx.fillStyle = colors.stoneLight;
      ctx.fillRect(x - 0.75, y, 1.5, h * 0.035);
      ctx.fillStyle = props.energy > i ? colors.power : colors.stoneDark;
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spillway gates: the middle one runs with the turbine, all three gush when the lake overflows.
    const over = shown > 1.005;
    const spray = rng(17);
    [0.3, 0.5, 0.7].forEach((t, gate) => {
      const gx = crestX(t);
      const gy = crestY(t) + h * 0.045;
      const half = w * 0.017;
      ctx.fillStyle = colors.bg;
      ctx.fillRect(gx - half, gy - h * 0.022, half * 2, h * 0.028);
      if (!over && !(props.active && gate === 1)) return;
      const end = ground + h * 0.035;
      const endX = footL + (footR - footL) * t;
      const spread = over ? half * 1.9 : half * 1.3;
      ctx.beginPath();
      ctx.moveTo(gx - half, gy);
      ctx.lineTo(gx + half, gy);
      ctx.quadraticCurveTo(gx + half * 1.2, (gy + end) / 2, endX + spread, end);
      ctx.lineTo(endX - spread, end);
      ctx.quadraticCurveTo(gx - half * 1.2, (gy + end) / 2, gx - half, gy);
      ctx.globalAlpha = over ? 0.95 : 0.8;
      ctx.fillStyle = light;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = colors.foam;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([9, 12]);
      ctx.lineDashOffset = -now / 14 - gate * 7;
      for (const k of [-0.5, 0, 0.5]) {
        ctx.beginPath();
        ctx.moveTo(gx + half * k, gy);
        ctx.quadraticCurveTo(gx + half * k * 1.4, (gy + end) / 2, endX + spread * k * 1.5, end);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = colors.foam;
      for (let i = 0; i < 9; i++) {
        ctx.globalAlpha = 0.25 + spray() * 0.45;
        ctx.beginPath();
        ctx.arc(endX + (spray() - 0.5) * spread * 2.6, end - Math.abs(Math.sin(now / 260 + i + gate)) * h * 0.02, 1 + spray() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
    if (over) waves(ctx, topL, topR, crest - 3, crest + 3, 2.5, 34, phase * 2, light, colors.foam);

    // Powerhouse, windows lit by the energy of the day.
    const px = w * 0.715;
    const pw = w * 0.2;
    const ph = h * 0.19;
    const py = ground - ph + h * 0.012;
    ctx.fillStyle = colors.stoneDark;
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = mix(colors.stoneDark, colors.bg, 0.45);
    ctx.fillRect(px, py, pw * 0.38, ph);
    ctx.fillStyle = mix(colors.stoneLight, colors.text, 0.2);
    ctx.fillRect(px - 4, py - 6, pw + 8, 7);
    const cols = 4;
    const cellW = (pw * 0.56) / cols;
    const lit = Math.min(8, Math.floor(props.energy));
    for (let i = 0; i < 8; i++) {
      const x = px + pw * 0.4 + (i % cols) * cellW;
      const y = py + ph * 0.2 + Math.floor(i / cols) * ph * 0.36;
      ctx.fillStyle = i < lit ? colors.power : mix(colors.bg, colors.waterDeep, 0.6);
      ctx.fillRect(x, y, cellW * 0.62, ph * 0.2);
    }
    drawTurbine(ctx, px + pw * 0.2, py + ph * 0.56, Math.min(pw * 0.17, ph * 0.34), angle, colors, props.active);

    // Power line to the town.
    const pylon = w * 0.955;
    ctx.strokeStyle = mix(colors.stone, colors.stoneLight, 0.5);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pylon - 9, ground);
    ctx.lineTo(pylon, py - h * 0.1);
    ctx.lineTo(pylon + 9, ground);
    ctx.moveTo(pylon - 10, py - h * 0.07);
    ctx.lineTo(pylon + 10, py - h * 0.07);
    ctx.stroke();
    ctx.lineWidth = 1;
    for (const dx of [-10, 10]) {
      ctx.beginPath();
      ctx.moveTo(px + pw * 0.7 + dx, py - 5);
      ctx.quadraticCurveTo((px + pw + pylon) / 2, py - h * 0.02, pylon + dx, py - h * 0.07);
      ctx.quadraticCurveTo(pylon + dx + 12, py - h * 0.03, w, py - h * 0.075);
      ctx.stroke();
    }
    if (props.energy > 0 && now) {
      const t = (now / 1600) % 1;
      ctx.fillStyle = colors.power;
      const x = px + pw * 0.7 + (pylon - px - pw * 0.7) * t;
      const y = (1 - t) ** 2 * (py - 5) + 2 * (1 - t) * t * (py - h * 0.02) + t * t * (py - h * 0.07);
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    overlay?.(ctx, { width: w, height: h, now, crest: (t) => ({ x: crestX(t), y: crestY(t) }) });
  }

  return {
    update(next) {
      if (clampLevel(next.level) !== clampLevel(props.level)) {
        from = shown;
        changed = null;
      }
      props = next;
      canvas.dataset.level = String(clampLevel(next.level));
      last = null;
      view.wake();
    },
    destroy: view.destroy,
  };
}
