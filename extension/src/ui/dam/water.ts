// A body of water with a moving surface, used by the wall and the hero scene.

export function waves(
  ctx: CanvasRenderingContext2D,
  left: number,
  right: number,
  level: number,
  bottom: number,
  amplitude: number,
  length: number,
  phase: number,
  color: string,
  foam?: string,
): void {
  const y = (x: number) => level + Math.sin((x / length) * Math.PI * 2 + phase) * amplitude;
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  for (let x = left; x < right; x += 8) ctx.lineTo(x, y(x));
  ctx.lineTo(right, y(right));
  ctx.lineTo(right, bottom);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (!foam) return;
  ctx.beginPath();
  for (let x = left; x < right; x += 8) ctx.lineTo(x, y(x));
  ctx.lineTo(right, y(right));
  ctx.strokeStyle = foam;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
