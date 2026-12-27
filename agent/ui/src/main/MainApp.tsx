// The agent's main window: five sections like the phone (Đập, Canh giữ, Tập trung, Thống kê, Tôi).
import { useEffect, useState } from "react";
import { api, onEvent } from "../api";
import { Icon } from "../components/Icon";
import { useLookSync } from "../lib/motion";
import { Onboarding } from "../onboarding/Onboarding";
import { Layers } from "../lib/anim";
import { TABS, depthOf, locate, pageKey, parentOf, type Location } from "../routes";
import { NavContext, RefreshContext } from "./context";
import { DamPage } from "./DamPage";
import { FocusPage } from "./FocusPage";
import { GuardPage } from "./GuardPage";
import { MePage } from "./MePage";
import { StatsPage } from "./StatsPage";

export function MainApp() {
  const [at, setAt] = useState<Location>(() => locate(window.location.hash));
  const [tick, setTick] = useState(0);
  const [firstRun, setFirstRun] = useState(false);
  const [status, setStatus] = useState<{ on: boolean; level: number; text: string } | null>(null);
  useLookSync();

  useEffect(() => {
    const a = onEvent<null>("state-changed", () => setTick((t) => t + 1));
    const b = onEvent<string>("navigate", (r) => setAt(locate(r)));
    // Counts and timers change with time even without an event.
    // Not while the window is hidden; it catches up when it is shown.
    const refresh = () => {
      if (!document.hidden) setTick((t) => t + 1);
    };
    const timer = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      void a.then((f) => f());
      void b.then((f) => f());
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  // Alt+Left and the mouse's back button go up one page.
  useEffect(() => {
    const back = () => setAt((now) => parentOf(now) ?? now);
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      }
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouse);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mouseup", onMouse);
    };
  }, []);

  useEffect(() => {
    void api.overview().then((o) => {
      const { usedMinutes, budgetMinutes } = o.budget;
      setStatus({
        on: o.protectionEnabled,
        level: budgetMinutes > 0 ? usedMinutes / budgetMinutes : 0.3,
        text: budgetMinutes > 0 ? `${Math.round(usedMinutes)} / ${budgetMinutes} phút` : `${Math.round(usedMinutes)} phút giải trí`,
      });
      if (o.onboarded === false) setFirstRun(true);
    });
  }, [tick]);

  if (firstRun) {
    return (
      <RefreshContext.Provider value={tick}>
        <Onboarding
          onDone={() => {
            setFirstRun(false);
            setTick((t) => t + 1);
          }}
        />
      </RefreshContext.Provider>
    );
  }

  return (
    <NavContext.Provider value={setAt}>
      <RefreshContext.Provider value={tick}>
        <div className="shell">
          <nav className="sidebar" aria-label="Mục">
            <div className="brand">
              <img src="/icon.png" alt="" width={34} height={34} />
              <span>DopaDam</span>
            </div>
            <div className="nav">
              <span className="nav-thumb" style={{ transform: `translateY(${TABS.findIndex((t) => t.tab === at.tab) * 100}%)` }} aria-hidden="true" />
              {TABS.map((t) => (
              <button key={t.tab} className="nav-item" aria-current={at.tab === t.tab ? "page" : undefined} onClick={() => setAt(t.home)}>
                <Icon name={t.tab} />
                {t.label}
              </button>
              ))}
            </div>
            {status && (
              <div className={`tank${status.level >= 1 ? " over" : ""}`}>
                <div className="tank-water" aria-hidden="true" style={{ transform: `translateY(${(1 - Math.max(0.06, Math.min(1, status.level))) * 100}%)` }} />
                <span className="tank-state">
                  <span className={`dot${status.on ? " on" : ""}`} />
                  {status.on ? "Đập đang canh" : "Bảo vệ đang tắt"}
                </span>
                <strong>{status.text}</strong>
              </div>
            )}
          </nav>
          <main className="content">
            <Layers id={pageKey(at)} group={at.tab} depth={depthOf(at)} className="pages">
              {at.tab === "dam" && <DamPage />}
              {at.tab === "guard" && <GuardPage view={at.view} />}
              {at.tab === "focus" && <FocusPage view={at.view} />}
              {at.tab === "stats" && <StatsPage view={at.view} />}
              {at.tab === "me" && <MePage view={at.view} />}
            </Layers>
          </main>
        </div>
      </RefreshContext.Provider>
    </NavContext.Provider>
  );
}
