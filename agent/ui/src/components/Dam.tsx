// React wrappers around the dam drawings shared with the extension.
import { useEffect, useRef } from "react";
import { drawBeaver, type Mood } from "../../../../extension/src/ui/dam/beaver";
import { palette, surface } from "../../../../extension/src/ui/dam/canvas";
import { mountScene, type Scene, type SceneProps } from "../../../../extension/src/ui/dam/scene";
import { mountDial } from "../../../../extension/src/ui/dam/turbine";
import { mountWall, type Wall } from "../../../../extension/src/ui/dam/wall";
import { drawTinyDam } from "../dam/draw";
import { useTween } from "../lib/anim";
import { useMotion } from "../lib/motion";

/** The hero picture; with a mood, Hải Ly stands on the crest. */
export function DamScene({ level, energy, active, mood }: SceneProps & { mood?: Mood }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const guard = useRef(mood);
  guard.current = mood;
  const props = useRef<SceneProps>({ level, energy, active });
  props.current = { level, energy, active };
  const motion = useMotion();
  useEffect(() => {
    scene.current = mountScene(canvas.current!, { level: 0, energy: 0, active: false }, (ctx, frame) => {
      if (!guard.current) return;
      const size = Math.max(44, Math.min(92, frame.height * 0.24));
      const at = frame.crest(0.7);
      drawBeaver(ctx, guard.current, frame.now / 1000, at.x - size / 2, at.y - size * 0.96, size);
    });
    scene.current.update(props.current);
    return () => scene.current?.destroy();
  }, [motion]);
  useEffect(() => scene.current?.update({ level, energy, active }), [level, energy, active, mood]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

export function Beaver({ mood, size, className }: { mood: Mood; size: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const motion = useMotion();
  useEffect(() => {
    let last = 0;
    const view = surface(
      canvas.current!,
      (now) => {
        // Half the frames are enough for him.
        if (view.ctx && (!motion || now - last >= 32)) {
          last = now;
          view.ctx.clearRect(0, 0, view.width, view.height);
          drawBeaver(view.ctx, mood, motion ? now / 1000 : 0, 0, 0, view.width);
        }
        return motion;
      },
      () => (last = 0),
    );
    return () => view.destroy();
  }, [mood, motion, size]);
  return <canvas ref={canvas} className={className} style={{ width: size, height: size }} aria-hidden="true" />;
}

/** Drawn once per change (no frame loop): `tick` moves the water. */
export function TinyDam({ level, tick, danger, width, height }: { level: number; tick: number; danger?: boolean; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(width * ratio);
    el.height = Math.round(height * ratio);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const colors = palette();
    drawTinyDam(ctx, width, height, level, tick, colors, danger ? colors.danger : colors.accent);
  }, [level, tick, danger, width, height]);
  return <canvas ref={canvas} style={{ width, height }} aria-hidden="true" />;
}

export function Dial({ progress, spinning, size }: { progress: number; spinning: boolean; size: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dial = useRef<ReturnType<typeof mountDial> | null>(null);
  const props = useRef({ progress, spinning });
  props.current = { progress, spinning };
  const motion = useMotion();
  useEffect(() => {
    dial.current = mountDial(canvas.current!, props.current);
    return () => dial.current?.destroy();
  }, [motion]);
  const [shown] = useTween([progress]);
  useEffect(() => dial.current?.update({ progress: shown, spinning }), [shown, spinning]);
  return <canvas ref={canvas} style={{ width: size, height: size }} aria-hidden="true" />;
}

/**
 * The stone wall. It falls when mounted (unless `standing`); `cracks` 0..1 spreads them, `burst` breaks it
 * into the flood. The agent hides the window on a decision, so there is no exit animation.
 */
export function DamWall({ standing, cracks = 0, burst }: { standing?: boolean; cracks?: number; burst?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wall = useRef<Wall | null>(null);
  const motion = useMotion();
  useEffect(() => {
    wall.current = mountWall(canvas.current!, { standing });
    return () => wall.current?.destroy();
  }, [standing, motion]);
  useEffect(() => wall.current?.setCracks(cracks), [cracks, motion]);
  useEffect(() => {
    if (burst) void wall.current?.burst();
  }, [burst, motion]);
  return (
    <div className="backdrop" aria-hidden="true">
      <canvas ref={canvas} className="wall-canvas" />
    </div>
  );
}
