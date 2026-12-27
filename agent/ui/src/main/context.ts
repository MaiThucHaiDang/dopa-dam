// What every page of the main window can reach: the refresh counter, navigation and the reward figures.
import { createContext, useContext, useEffect, useState } from "react";
import type { Location } from "../routes";

/** Increments whenever the agent reports a change, so pages reload their data. */
export const RefreshContext = createContext(0);
export const useRefresh = () => useContext(RefreshContext);

export const NavContext = createContext<(to: Location) => void>(() => undefined);
export const useNavigate = () => useContext(NavContext);

/**
 * Data from a command that reloads with the window: undefined while loading, null when the command fails
 * (an older agent does not have it).
 */
export function useData<T>(load: () => Promise<T>, key?: unknown): [T | null | undefined, () => void] {
  const tick = useRefresh();
  const [data, setData] = useState<T | null | undefined>(undefined);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let alive = true;
    load().then(
      (d) => alive && setData(d),
      () => alive && setData(null),
    );
    return () => {
      alive = false;
    };
    // `load` is a command of the api object; only the counters and the key ask for it again.
  }, [tick, again, key]);
  return [data, () => setAgain((n) => n + 1)];
}

/** The clock, for countdowns on a page. */
export function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}
