import { useEffect, useState } from "react";
import { useRefresh } from "./context";
import { api, FALLBACK_PLATFORM, type PlatformInfo } from "../api";

/** Platform info from the backend; until it arrives, or if the command is missing, the Windows wording is used. */
export function usePlatform(refreshKey?: unknown): PlatformInfo {
  const [platform, setPlatform] = useState<PlatformInfo>(FALLBACK_PLATFORM);
  // The GNOME extension connects a few seconds after the window opens: look again when the agent reports it.
  const tick = useRefresh();
  useEffect(() => {
    let alive = true;
    api.getPlatform().then(
      (p) => alive && setPlatform(p),
      () => alive && setPlatform(FALLBACK_PLATFORM),
    );
    return () => {
      alive = false;
    };
  }, [refreshKey, tick]);
  return platform;
}
