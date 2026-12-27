// The turbine wheel: on the powerhouse of the scene and in the middle of the focus dial.
import { mix, palette, reducedMotion, surface, type Palette } from "./canvas";

export function drawTurbine(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, angle: number, colors: Palette, lit: boolean): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = colors.bg;
  ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.12);
  ctx.strokeStyle = colors.stoneLight;
  ctx.stroke();
  ctx.rotate(angle);
  ctx.fillStyle = lit ? colors.accent : mix(colors.stone, colors.stoneLight, 0.4);
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(r * 0.18, -r * 0.05);
    ctx.quadraticCurveTo(r * 0.55, -r * 0.42, r * 0.86, -r * 0.12);
    ctx.quadraticCurveTo(r * 0.55, -r * 0.08, r * 0.2, r * 0.12);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
  ctx.fillStyle = lit ? colors.power : colors.stoneLight;
  ctx.fill();
  ctx.restore();
}

export interface DialProps {
  /** Share of the session already done, 0..1. */
  progress: number;
  spinning: boolean;
}

/** A round gauge with the turbine in it. */
export function mountDial(canvas: HTMLCanvasElement, initial: DialProps): { update(props: DialProps): void; destroy(): void } {
  const still = reducedMotion();
  const colors = palette();
  let props = initial;
  let angle = 0;
  let last: number | null = null;
  const view = surface(
    canvas,
    (now) => {
      const ctx = view.ctx;
      if (!ctx) return false;
      angle += props.spinning && !still && last !== null ? Math.min(64, now - last) * 0.0016 : 0;
      last = now;
      const { width, height } = view;
      const cx = width / 2;
      const cy = height / 2;
      const r = Math.min(width, height) / 2 - 8;
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = "round";
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
        const done = i / 60 < props.progress;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10));
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.lineWidth = i % 5 ? 2 : 3.5;
        ctx.strokeStyle = done ? colors.accent : mix(colors.border, colors.stoneLight, i % 5 ? 0.1 : 0.45);
        ctx.stroke();
      }
      drawTurbine(ctx, cx, cy, r * 0.74, angle, colors, props.spinning);
      return props.spinning && !still;
    },
    () => undefined,
  );
  return {
    update(next) {
      props = next;
      last = null;
      view.wake();
    },
    destroy: view.destroy,
  };
}
