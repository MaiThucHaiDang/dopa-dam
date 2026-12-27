// The hero picture: the reservoir, the dam and its powerhouse at night. The water height is today's entertainment
// time against the budget; the windows light up with the electricity earned.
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

  function ridge(ctx: CanvasRenderingContext2D, seed: number, base: number, rise: number, color: string): void {
    const random = rng(seed);
    const { width, height } = view;
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(0, base - random() * rise);
    for (let x = 0; x <= width + 60; x += width / 7) ctx.lineTo(x + random() * 20, base - random() * rise);
    ctx.lineTo(width, height);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function draw(now: number): void {
    const ctx = view.ctx;
    if (!ctx) return;
    const { width: w, height: h } = view;
    const ground = h * 0.86;
    const crest = h * 0.46;

    const sky = ctx.createLinearGradient(0, 0, 0, ground);
    sky.addColorStop(0, colors.bg);
    sky.addColorStop(1, mix(colors.bg, colors.waterDeep, 0.75));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const stars = rng(3);
    ctx.fillStyle = colors.foam;
    for (let i = 0; i < 34; i++) {
      ctx.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(now / 1400 + i * 2.1));
      const size = stars() < 0.2 ? 2 : 1.2;
      ctx.fillRect(stars() * w, stars() * h * 0.42, size, size);
    }
    ctx.globalAlpha = 1;
    const moonR = Math.min(20, h * 0.055);
    ctx.fillStyle = "#E9F1D8";
    ctx.beginPath();
    ctx.arc(w * 0.87, h * 0.15, moonR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = mix(colors.bg, colors.waterDeep, 0.12);
    ctx.beginPath();
    ctx.arc(w * 0.87 + moonR * 0.45, h * 0.15 - moonR * 0.25, moonR * 0.85, 0, Math.PI * 2);
    ctx.fill();
    ridge(ctx, 12, h * 0.56, h * 0.17, mix(colors.bg, colors.waterDeep, 0.45));
    ridge(ctx, 29, h * 0.68, h * 0.13, mix(colors.bg, colors.surface, 0.8));

    // Reservoir behind the dam, up to today's level (never quite dry).
    const fill = (q: number) => ground - (ground - crest) * (0.14 + 0.86 * q);
    const surfaceY = fill(Math.min(1.08, shown));
    const phase = now / 700;
    const topL = w * 0.34;
    const topR = w * 0.69;
    waves(ctx, 0, topL + w * 0.06, surfaceY - 4, h, 3, 90, -phase * 0.7, mix(colors.waterDeep, colors.accent, 0.18));
    waves(ctx, 0, topL + w * 0.06, surfaceY + 3, h, 3, 62, phase, colors.waterDeep, mix(colors.waterDeep, colors.accent, 0.85));
    // Depth marks: quarter, half, three quarters and the brim.
    ctx.fillStyle = "rgb(217 245 255 / 0.45)";
    for (const q of [0.25, 0.5, 0.75, 1]) ctx.fillRect(topL - (q === 1 ? 26 : 14), fill(q), q === 1 ? 24 : 12, 1.5);

    // River below the dam and the ground.
    ctx.fillStyle = colors.bg;
    ctx.fillRect(topL + w * 0.05, ground, w, h - ground);
    waves(ctx, w * 0.36, w, ground + h * 0.05, h, 2, 40, -phase * 1.6, colors.waterDeep, mix(colors.waterDeep, colors.accent, 0.55));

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
    ctx.fillStyle = mix(colors.stoneDark, colors.stone, 0.65);
    ctx.fill();
    ctx.save();
    face();
    ctx.clip();
    // The side turned away from the moon is darker.
    ctx.fillStyle = "rgb(4 16 23 / 0.28)";
    ctx.fillRect(topL - 4, crest - rise * 2, (topR - topL) * 0.3, h);
    ctx.strokeStyle = mix(colors.stoneDark, colors.bg, 0.1);
    ctx.lineWidth = 1.5;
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
      ctx.fillStyle = mix(colors.stone, colors.stoneLight, 0.35);
      ctx.beginPath();
      ctx.moveTo(x - 2.5, crestY(t));
      ctx.lineTo(x + 2.5, crestY(t));
      ctx.lineTo(bottom + 5, ground + h * 0.06);
      ctx.lineTo(bottom - 5, ground + h * 0.06);
      ctx.fill();
    }
    ctx.restore();

    // Crest road, rail and lamps.
    ctx.strokeStyle = colors.stoneLight;
    ctx.lineWidth = 5;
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
      ctx.fillStyle = over ? "rgb(70 203 234 / 0.88)" : "rgb(70 203 234 / 0.65)";
      ctx.fill();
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
    if (over) waves(ctx, topL, topR, crest - 3, crest + 3, 2.5, 34, phase * 2, mix(colors.waterDeep, colors.accent, 0.65), colors.foam);

    // Powerhouse, windows lit by the energy of the day.
    const px = w * 0.715;
    const pw = w * 0.2;
    const ph = h * 0.19;
    const py = ground - ph + h * 0.012;
    ctx.fillStyle = mix(colors.surface, colors.stoneDark, 0.6);
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = colors.stone;
    ctx.fillRect(px - 3, py - 5, pw + 6, 6);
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
