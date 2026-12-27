// The small window that floats over everything: the timer pill, the milestone banner, the last ten seconds and
// plain notices. It is opaque, sized by the agent, and never takes the keyboard.
import { useEffect, useState } from "react";
import { api, onEvent, type HudView } from "../api";
import { Beaver, DamWall, TinyDam } from "../components/Dam";
import { Layers } from "../lib/anim";
import { countdownText } from "../lines";
import { useLookSync } from "../lib/motion";
import { countdown, crackProgress, finalCaption, nextTick, type CountingHud } from "./state";

export function HudApp() {
  const [view, setView] = useState<HudView | null>(null);
  useLookSync();

  useEffect(() => {
    void api.hudCurrent().then(
      (v) => v && setView(v),
      () => undefined,
    );
    const un = onEvent<HudView>("hud:show", setView);
    const gone = onEvent<null>("hud:hide", () => setView(null));
    return () => {
      void un.then((f) => f());
      void gone.then((f) => f());
    };
  }, []);

  if (!view) return null;
  // Clicking must not move the focus into this window.
  return (
    <div className="hud" onMouseDown={(e) => e.preventDefault()}>
      <Layers id={view.kind === "notice" ? `notice-${view.id}` : `${view.kind}-${view.endsAt}`} className="hud-layers">
        {view.kind === "notice" ? <Notice view={view} /> : <Counting view={view} />}
      </Layers>
    </div>
  );
}

function useCountdown(view: CountingHud) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const wait = nextTick(view.endsAt - now);
    if (wait === null) return;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [view, now]);
  return countdown(view, now);
}

function CloseVisit({ className }: { className: string }) {
  return (
    <button className={className} tabIndex={-1} onClick={() => void api.hudCloseVisit().catch(() => undefined)}>
      Đóng đập
    </button>
  );
}

function Counting({ view }: { view: CountingHud }) {
  const c = useCountdown(view);
  const time = countdownText(c.remainingMs);
  if (view.kind === "pill") {
    return (
      <div className={`hud-pill${c.urgent ? " urgent" : ""}`}>
        <TinyDam level={c.level} tick={c.seconds % 60} danger={c.urgent} width={44} height={44} />
        <div className="hud-pill-text">
          <span className="hud-time">{time}</span>
          <span className="hud-app">{view.appName}</span>
        </div>
        <CloseVisit className="btn-primary hud-pill-close" />
      </div>
    );
  }
  if (view.kind === "banner") {
    return (
      <div className="hud-banner">
        <div className="chain left" />
        <div className="chain right" />
        <div className="hud-plate">
          <TinyDam level={c.level} tick={c.seconds % 60} danger={view.minutesLeft <= 1} width={58} height={58} />
          <div className="hud-plate-text">
            <strong>Còn {view.minutesLeft} phút</strong>
            <span>{view.line}</span>
            <span className="hud-app">
              {view.appName} · <b>{time}</b>
            </span>
          </div>
          <CloseVisit className="btn-secondary small-btn" />
        </div>
      </div>
    );
  }
  return (
    <div className={`hud-final${c.seconds <= 3 ? " urgent" : ""}`}>
      <DamWall standing cracks={crackProgress(c.seconds)} burst={c.over} />
      <Beaver mood="panic" size={52} className="hud-final-beaver" />
      <div className="hud-final-box" role="timer">
        <span key={c.seconds} className="hud-final-number">
          {c.seconds}
        </span>
        <strong>{finalCaption(c.seconds)}</strong>
        <span className="hud-app">{view.appName}</span>
      </div>
      {!c.over && <CloseVisit className="btn-primary hud-final-close" />}
    </div>
  );
}

function Notice({ view }: { view: Extract<HudView, { kind: "notice" }> }) {
  return (
    <div className="hud-notice">
      <div className="hud-notice-picture">
        <TinyDam level={0.65} tick={1} width={56} height={56} />
      </div>
      <strong>{view.title}</strong>
      <p>{view.body}</p>
      <div className="hud-actions">
        {view.action && (
          <button className="btn-primary small-btn" tabIndex={-1} onClick={() => void api.toastDismiss(view.action)}>
            Mở
          </button>
        )}
        <button className="btn-quiet small-btn" tabIndex={-1} onClick={() => void api.toastDismiss(null)}>
          Đóng
        </button>
      </div>
    </div>
  );
}
