// Whether things move: the user's "effects" switch and the system's reduced-motion setting.
import { useEffect, useSyncExternalStore } from "react";
import { setMotionOff } from "../../../../extension/src/ui/dam/canvas";
import { api, onEvent } from "../api";

const query = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let effects = true;
const listeners = new Set<() => void>();

function apply(): void {
  setMotionOff(!effects);
  document.documentElement.dataset.motion = effects && !query?.matches ? "on" : "off";
  for (const listener of listeners) listener();
}

export function setEffects(on: boolean): void {
  if (on === effects) return;
  effects = on;
  apply();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  query?.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    query?.removeEventListener("change", listener);
  };
}

export function useMotion(): boolean {
  return useSyncExternalStore(subscribe, () => effects && !query?.matches);
}

/** Reads the look once and after every change the agent reports. Each window calls it at its root. */
export function useLookSync(): void {
  useEffect(() => {
    apply();
    const read = () =>
      void api.look().then(
        (l) => setEffects(l.effects),
        () => undefined,
      );
    read();
    const un = onEvent<null>("state-changed", read);
    return () => void un.then((f) => f());
  }, []);
}
