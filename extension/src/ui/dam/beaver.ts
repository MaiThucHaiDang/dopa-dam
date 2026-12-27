// Hải Ly, the dam's guard: strict, a little funny, never insulting. Same drawing as ui/dam/Beaver.kt on Android.

export type Mood = "stern" | "happy" | "panic" | "sleepy";

const FUR = "#8B5E40";
const FUR_DARK = "#5F3E2A";
const FUR_LIGHT = "#D9B48C";
const INK = "#1A1310";
const HELMET = "#FFC65C";

/** Draws the beaver in a square of side `size` at (left, top). `t` is in seconds (0 = still). */
export function drawBeaver(ctx: CanvasRenderingContext2D, mood: Mood, t: number, left: number, top: number, size: number): void {
  const u = size / 100;
  const shake = mood === "panic" ? Math.sin(t * 34) * 0.8 : 0;
  const breath = Math.sin(t * (mood === "panic" ? 9 : 2)) * 0.7;
  const X = (x: number) => left + (x + shake) * u;
  const Y = (y: number) => top + y * u;
  const oval = (color: string, cx: number, cy: number, rx: number, ry: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(X(cx), Y(cy), rx * u, ry * u, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  const line = (color: string, x1: number, y1: number, x2: number, y2: number, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * u;
    ctx.beginPath();
    ctx.moveTo(X(x1), Y(y1));
    ctx.lineTo(X(x2), Y(y2));
    ctx.stroke();
  };
  const rounded = (color: string, x: number, y: number, w: number, h: number, r: number) => {
    const rr = Math.min(r, w / 2, h / 2) * u;
    const [x0, y0, x1, y1] = [X(x), Y(y), X(x + w), Y(y + h)];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x0 + rr, y0);
    ctx.arcTo(x1, y0, x1, y1, rr);
    ctx.arcTo(x1, y1, x0, y1, rr);
    ctx.arcTo(x0, y1, x0, y0, rr);
    ctx.arcTo(x0, y0, x1, y0, rr);
    ctx.fill();
  };
  const polygon = (color: string, points: [number, number][]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.closePath();
    ctx.fill();
  };
  /** An arc of the ellipse inside the box, angles in degrees clockwise from three o'clock. */
  const arc = (color: string, x: number, y: number, w: number, h: number, start: number, sweep: number, width: number | null) => {
    const rad = Math.PI / 180;
    ctx.beginPath();
    ctx.ellipse(X(x + w / 2), Y(y + h / 2), (w / 2) * u, (h / 2) * u, 0, start * rad, (start + sweep) * rad);
    if (width === null) {
      ctx.fillStyle = color;
      ctx.lineTo(X(x + w / 2), Y(y + h / 2));
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * u;
      ctx.stroke();
    }
  };

  ctx.save();
  ctx.lineCap = "round";

  // Tail: a flat paddle that slaps the ground when he is strict.
  const slap = {
    stern: -22 + 10 * Math.abs(Math.sin(t * 2.4)),
    happy: -20 + 12 * Math.sin(t * 7),
    panic: -30 + 16 * Math.sin(t * 20),
    sleepy: -12,
  }[mood];
  ctx.save();
  ctx.translate(X(70), Y(86));
  ctx.rotate((slap * Math.PI) / 180);
  ctx.translate(-X(70), -Y(86));
  rounded(FUR_DARK, 68, 78, 27, 15, 7);
  ctx.globalAlpha = 0.6;
  for (let i = 0; i < 4; i++) line(FUR, 73 + i * 6, 80, 76 + i * 6, 91, 0.9);
  ctx.restore();

  // Feet and body.
  oval(FUR_DARK, 38, 95, 11, 4.5);
  oval(FUR_DARK, 62, 95, 11, 4.5);
  oval(FUR, 50, 73 + breath * 0.4, 26, 23);
  oval(FUR_LIGHT, 50, 77 + breath * 0.4, 17, 17);
  // Safety vest.
  polygon("#FF8A3D", [[27, 62], [41, 57], [40, 92], [27, 86]]);
  polygon("#FF8A3D", [[73, 62], [59, 57], [60, 92], [73, 86]]);
  line("#F7F3C6", 28, 76, 40, 78, 2.6);
  line("#F7F3C6", 72, 76, 60, 78, 2.6);

  // Head.
  const hy = breath;
  oval(FUR_DARK, 29, 27 + hy, 6.5, 6.5);
  oval(FUR_DARK, 71, 27 + hy, 6.5, 6.5);
  oval(FUR_LIGHT, 29, 27.5 + hy, 3.4, 3.4);
  oval(FUR_LIGHT, 71, 27.5 + hy, 3.4, 3.4);
  oval(FUR, 50, 40 + hy, 25, 21);
  // Helmet.
  arc(HELMET, 28, 9 + hy, 44, 34, 180, 180, null);
  rounded("#E7A93A", 24, 24.5 + hy, 52, 4.6, 2.3);
  rounded("#FFE0A0", 47, 9.5 + hy, 6, 15, 3);

  // Eyes.
  const ey = 38 + hy;
  for (const x of [40, 60]) {
    if (mood === "stern") {
      oval("#FFFFFF", x, ey, 4.6, 4.2);
      oval(INK, x + (50 - x) * 0.1, ey + 0.6, 2.3, 2.5);
    } else if (mood === "happy") {
      arc(INK, x - 4.5, ey - 3, 9, 8, 195, 150, 2.2);
    } else if (mood === "panic") {
      oval("#FFFFFF", x, ey - 0.5, 6.4, 6.8);
      oval(INK, x + Math.sin(t * 11), ey, 1.9, 1.9);
    } else {
      line(INK, x - 4, ey + 1, x + 4, ey + 1.6, 2);
    }
  }
  if (mood === "stern") {
    line(FUR_DARK, 33.5, 31.5 + hy, 45.5, 35.5 + hy, 3.2);
    line(FUR_DARK, 66.5, 31.5 + hy, 54.5, 35.5 + hy, 3.2);
  }

  // Muzzle, nose, the famous teeth.
  oval(FUR_LIGHT, 50, 49 + hy, 13.5, 8.5);
  const open = mood === "panic" ? 3.5 : 0;
  if (mood === "panic") oval(INK, 50, 55.5 + hy, 5.5, 4.5);
  rounded("#FFFBEF", 45.4, 52 + hy + open * 0.3, 4.4, 7.2, 1.2);
  rounded("#FFFBEF", 50.2, 52 + hy + open * 0.3, 4.4, 7.2, 1.2);
  oval(INK, 50, 45 + hy, 4.4, 3);
  if (mood === "happy") arc(INK, 41, 44 + hy, 18, 9.5, 20, 140, 1.4);
  else if (mood !== "panic") line(INK, 43, 53.4 + hy, 57, 53.4 + hy, 1.4);

  // Arms.
  if (mood === "stern") {
    line(FUR_DARK, 28, 68, 58, 75, 8);
    line(FUR, 72, 68, 42, 76, 8);
  } else if (mood === "happy") {
    line(FUR, 28, 67, 17, 53 + Math.sin(t * 7) * 2, 7.5);
    line(FUR, 72, 67, 83, 53 - Math.sin(t * 7) * 2, 7.5);
  } else if (mood === "panic") {
    line(FUR, 28, 66, 24, 47, 7.5);
    line(FUR, 72, 66, 76, 47, 7.5);
  } else {
    line(FUR, 28, 68, 38, 82, 7.5);
    line(FUR, 72, 68, 62, 82, 7.5);
  }
  ctx.restore();
}
