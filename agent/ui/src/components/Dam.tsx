// React wrappers around the dam drawings shared with the extension.
import { useEffect, useRef } from "react";
import { mountScene, type Scene, type SceneProps } from "../../../../extension/src/ui/dam/scene";
import { mountWall } from "../../../../extension/src/ui/dam/wall";

export function DamScene({ level, energy, active }: SceneProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  useEffect(() => {
    scene.current = mountScene(canvas.current!, { level: 0, energy: 0, active: false });
    return () => scene.current?.destroy();
  }, []);
  useEffect(() => scene.current?.update({ level, energy, active }), [level, energy, active]);
  return <canvas ref={canvas} aria-hidden="true" />;
}

/** The wall falling behind the warning. The agent hides the window on a decision, so there is no exit animation. */
export function DamWall() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const wall = mountWall(canvas.current!);
    return () => wall.destroy();
  }, []);
  return (
    <div className="backdrop" aria-hidden="true">
      <canvas ref={canvas} className="wall-canvas" />
    </div>
  );
}
