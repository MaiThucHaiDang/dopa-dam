// The visit is over: the wall bursts, then one quiet page with the way out.
import { useEffect, useRef, useState } from "react";
import { BURST_MS } from "../../../../extension/src/ui/dam/wall";
import { api, isCmdError, type TimeUpContext } from "../api";
import { Beaver, DamScene, DamWall } from "../components/Dam";
import { Meter } from "../components/ui";
import { Layers } from "../lib/anim";
import { useMotion } from "../lib/motion";

export const FOCUS_MINUTES = 25;

export function TimeUp({ ctx }: { ctx: TimeUpContext }) {
  const motion = useMotion();
  const [flooding, setFlooding] = useState(motion);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const primary = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!motion) return setFlooding(false);
    const timer = setTimeout(() => setFlooding(false), BURST_MS + 500);
    return () => clearTimeout(timer);
  }, [motion]);

  useEffect(() => {
    if (!flooding) primary.current?.focus();
  }, [flooding]);

  async function done(focusMinutes: number | null) {
    if (busy.current) return;
    busy.current = true;
    try {
      await api.timeUpDone(focusMinutes);
    } catch (e) {
      setError(isCmdError(e) ? e.message : String(e));
    } finally {
      busy.current = false;
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Enter on the focus button keeps its own meaning.
      if (e.key === "Escape" || (e.key === "Enter" && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        void done(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const { budget } = ctx;
  const used = Math.round(budget.usedMinutes);
  const level = budget.budgetMinutes > 0 ? budget.usedMinutes / budget.budgetMinutes : 0;

  return (
    <Layers id={flooding ? "burst" : "after"} className="full">
      {flooding ? (
      <div className="burst">
        <DamWall standing burst />
        <div className="burst-words" role="alert">
          <strong>VỠ ĐẬP!</strong>
          <span>Hết giờ {ctx.appName}</span>
        </div>
      </div>
      ) : (
    <main className="timeup">
      <div className="timeup-picture">
        <DamScene level={Math.max(0.1, Math.min(1.2, level))} energy={0} active={false} />
      </div>
      <section className="timeup-card plaque">
        <Beaver mood="stern" size={112} className="timeup-beaver" />
        <h1>Hết giờ {ctx.appName}</h1>
        <p className="timeup-line">{ctx.line}</p>
        {budget.budgetMinutes > 0 ? (
          <>
            <Meter value={level} danger={level >= 1} label="Phút giải trí hôm nay" />
            <p className="muted">
              Hôm nay {used} trong {budget.budgetMinutes} phút giải trí
            </p>
          </>
        ) : (
          <p className="muted">Hôm nay {used} phút giải trí</p>
        )}
        <div className="timeup-actions">
          <button ref={primary} className="btn-primary exit" onClick={() => void done(null)}>
            Lên bờ
          </button>
          <button className="btn-secondary" onClick={() => void done(FOCUS_MINUTES)}>
            Tập trung {FOCUS_MINUTES} phút
          </button>
        </div>
        <p className="faint">Enter hoặc Esc cũng là Lên bờ</p>
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
      )}
    </Layers>
  );
}
