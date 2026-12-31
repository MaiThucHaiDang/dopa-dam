// The overlay's two drawings. Colours are fixed here: the page's own variables must not reach them.
import { drawBeaver } from "../ui/dam/beaver";
import { crackSegments, crackVisible, wallStones } from "../ui/dam/layout";
import { waves } from "../ui/dam/water";

export const FINAL_SECONDS = 10;

const C = { water: "#6BCBA9", deep: "#17695A", foam: "#DDF1E1", stone: "#8B8A7B", light: "#B8B4A1", dark: "#55594F", bg: "#0F2B26", danger: "#D97848" };

function canvasOf(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext("2d");
  ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
  return ctx;
}

/**
 * A round badge with the dam seen from the front: the reservoir behind it stands as high as the time left
 * (`level` 0..1), and two spillways pour into the pool below.
 */
export function drawTinyDam(canvas: HTMLCanvasElement, size: number, level: number, phase: number, urgent: boolean): void {
  const ctx = canvasOf(canvas, size, size);
  if (!ctx) return;
  const u = size / 24;
  const water = urgent ? C.danger : C.water;
  ctx.beginPath();
  ctx.arc(12 * u, 12 * u, 12 * u, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#17382F";
  ctx.fillRect(0, 0, size, size);
  const top = 11 - 8.5 * Math.max(0, Math.min(1, level));
  waves(ctx, 0, size, top * u, 12 * u, 0.6 * u, 10 * u, phase * 2, water);
  // The wall, its crest road and three piers.
  ctx.fillStyle = C.light;
  ctx.beginPath();
  ctx.moveTo(1 * u, 10.5 * u);
  ctx.quadraticCurveTo(12 * u, 13 * u, 23 * u, 10.5 * u);
  ctx.lineTo(21 * u, 21 * u);
  ctx.lineTo(3 * u, 21 * u);
  ctx.fill();
  ctx.fillStyle = C.dark;
  ctx.fillRect(1 * u, 10 * u, 22 * u, 1.2 * u);
  // Falling water: white dashes that move down a step every second.
  for (const x of [7.5, 16.5]) {
    ctx.fillStyle = water;
    ctx.fillRect((x - 1.7) * u, 11.2 * u, 3.4 * u, 10 * u);
    ctx.fillStyle = C.foam;
    for (let y = 12.5 + (phase % 3); y < 20; y += 3) ctx.fillRect((x - 0.6) * u, y * u, 1.2 * u, 1.6 * u);
  }
  waves(ctx, 0, size, 20.5 * u, size, 0.7 * u, 6 * u, phase * 3, water, C.foam);
}

/** The dam at the foot of the page in the last seconds; `damage` 0..1 grows the cracks. */
export function drawFinal(canvas: HTMLCanvasElement, width: number, height: number, damage: number, phase: number): void {
  const ctx = canvasOf(canvas, width, height);
  if (!ctx) return;
  const crest = Math.round(height * 0.14);
  // The reservoir shows above the crest and rises as the end comes.
  waves(ctx, 0, width, crest * (0.75 - damage * 0.5), crest + 12, 5, 170, phase * 2, C.deep, C.water);
  ctx.fillStyle = "#17382F";
  ctx.fillRect(0, crest, width, height - crest);
  for (const s of wallStones(width, height)) {
    const x = s.x + 2;
    const y = s.y + 2;
    ctx.fillStyle = [C.dark, "#676A5E", "#79796B", C.stone][Math.floor(s.tone * 4)];
    ctx.fillRect(x, y, s.w - 3, s.h - 3);
    ctx.fillStyle = "rgb(184 180 161 / 0.45)";
    ctx.fillRect(x, y, s.w - 3, 2);
    ctx.fillStyle = "rgb(15 43 38 / 0.45)";
    ctx.fillRect(x, y + s.h - 5, s.w - 3, 2);
  }
  ctx.fillStyle = C.light;
  ctx.fillRect(0, crest - 7, width, 9);
  ctx.fillStyle = C.dark;
  ctx.fillRect(0, crest + 2, width, 4);
  ctx.lineCap = "round";
  const cracks = crackVisible(crackSegments(width, height), damage);
  for (const [color, extra, scale] of [[C.bg, 3, 1], [C.water, 0, 0.6]] as const) {
    ctx.strokeStyle = color;
    for (const s of cracks) {
      ctx.lineWidth = s.width * scale * 1.5 + extra;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
  }
  // Jets where the wall has given way.
  ctx.strokeStyle = C.foam;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.75;
  for (let i = 0; damage >= 0.6 && i < cracks.length; i += 6) {
    const s = cracks[i];
    ctx.beginPath();
    ctx.moveTo(s.x2, s.y2);
    ctx.quadraticCurveTo(s.x2 + 16 * damage, s.y2 - 4, s.x2 + 24 * damage, s.y2 + 26 * damage + (phase % 2) * 4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Hải Ly in a panic on the crest. */
export function drawGuard(canvas: HTMLCanvasElement, size: number, phase: number): void {
  const ctx = canvasOf(canvas, size, size);
  if (ctx) drawBeaver(ctx, "panic", phase * 0.13, 0, 0, size);
}
