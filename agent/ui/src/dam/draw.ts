// The little pictures of the floating window: a dam with water behind it.
import { mix, type Palette } from "../../../../extension/src/ui/dam/canvas";
import { waves } from "../../../../extension/src/ui/dam/water";

/** A small dam filling a w x h box; `level` 0..1 is the time left, falling water shows the gate is open. */
export function drawTinyDam(ctx: CanvasRenderingContext2D, w: number, h: number, level: number, t: number, colors: Palette, water: string): void {
  const u = w / 24;
  const v = h / 24;
  ctx.clearRect(0, 0, w, h);
  const top = v * (21 - 15.5 * Math.max(0, Math.min(1, level)));
  waves(ctx, u, 14 * u, top, 22 * v, 0.7 * v, 9 * u, t * 2.4, mix(water, colors.bg, 0.45), water);
  const wall = () => {
    ctx.beginPath();
    ctx.moveTo(13 * u, 3 * v);
    ctx.lineTo(17 * u, 3 * v);
    ctx.bezierCurveTo(17.4 * u, 11 * v, 19 * u, 17 * v, 22.8 * u, 22 * v);
    ctx.lineTo(12 * u, 22 * v);
    ctx.closePath();
  };
  wall();
  ctx.fillStyle = colors.stoneLight;
  ctx.fill();
  ctx.save();
  wall();
  ctx.clip();
  ctx.strokeStyle = colors.stoneDark;
  ctx.lineWidth = Math.max(1, 0.9 * v);
  for (let i = 1; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(11 * u, (3 + i * 3.8) * v);
    ctx.lineTo(24 * u, (3 + i * 3.8) * v);
    ctx.stroke();
  }
  ctx.restore();
  // The jet through the gate.
  ctx.strokeStyle = water;
  ctx.lineWidth = 1.6 * u;
  ctx.setLineDash([2.2 * v, 1.4 * v]);
  ctx.lineDashOffset = -t * 5 * v;
  ctx.beginPath();
  ctx.moveTo(18 * u, 12 * v);
  ctx.quadraticCurveTo(22.6 * u, 13 * v, 22.6 * u, 22 * v);
  ctx.stroke();
  ctx.setLineDash([]);
}
