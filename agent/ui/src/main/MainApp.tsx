// The agent's main window: overview, study mode, stats, programs, websites, settings, guide.
import { createContext, useContext, useEffect, useState } from "react";
import { onEvent } from "../api";
import { Icon } from "../components/Icon";
import { AppsPage } from "./AppsPage";
import { GuidePage } from "./GuidePage";
import { OverviewPage } from "./OverviewPage";
import { QuitPage } from "./QuitPage";
import { SettingsPage } from "./SettingsPage";
import { SitesPage } from "./SitesPage";
import { StatsPage } from "./StatsPage";
import { StudyPage } from "./StudyPage";

export type Route = "/" | "/study" | "/stats" | "/apps" | "/sites" | "/settings" | "/guide" | "/quit";

const NAV: { route: Route; label: string }[] = [
  { route: "/", label: "Tổng quan" },
  { route: "/study", label: "Chế độ Học" },
  { route: "/stats", label: "Thống kê" },
  { route: "/apps", label: "Chương trình" },
  { route: "/sites", label: "Trang web" },
  { route: "/settings", label: "Cài đặt" },
  { route: "/guide", label: "Hướng dẫn" },
];

/** The page named in the window's address (index.html#/quit): the agent opens the window straight on it. */
function initialRoute(): Route {
  const wanted = window.location.hash.slice(1);
  return wanted === "/quit" ? wanted : (NAV.find((n) => n.route === wanted)?.route ?? "/");
}

/** Increments whenever the agent reports a change, so pages reload their data. */
const RefreshContext = createContext(0);
export const useRefresh = () => useContext(RefreshContext);

const NavContext = createContext<(r: Route) => void>(() => undefined);
export const useNavigate = () => useContext(NavContext);

export function MainApp() {
  const [route, setRoute] = useState<Route>(initialRoute);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const a = onEvent<null>("state-changed", () => setTick((t) => t + 1));
    const b = onEvent<string>("navigate", (r) => setRoute((r as Route) || "/"));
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

  return (
    <NavContext.Provider value={setRoute}>
      <RefreshContext.Provider value={tick}>
        <div className="shell">
          <nav className="sidebar" aria-label="Mục">
            <div className="brand">
              <img src="/icon.png" alt="" width={28} height={28} />
              DopaDam
            </div>
            {NAV.map((n) => (
              <button
                key={n.route}
                className="nav-item"
                aria-current={route === n.route ? "page" : undefined}
                onClick={() => setRoute(n.route)}
              >
                <Icon name={n.route as Exclude<Route, "/quit">} />
                {n.label}
              </button>
            ))}
          </nav>
          <main className="content">
            {route === "/" && <OverviewPage />}
            {route === "/study" && <StudyPage />}
            {route === "/stats" && <StatsPage />}
            {route === "/apps" && <AppsPage />}
            {route === "/sites" && <SitesPage />}
            {route === "/settings" && <SettingsPage />}
            {route === "/guide" && <GuidePage />}
            {route === "/quit" && <QuitPage />}
          </main>
        </div>
      </RefreshContext.Provider>
    </NavContext.Provider>
  );
}
