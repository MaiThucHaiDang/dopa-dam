// Background of the test copy of the extension only (run.mjs builds it over a copy of dist/): the real background
// plus a way to shorten a running visit. Callable only from the service worker's own console.
import "../../src/background/index";
import { dayKey } from "../../src/core";
import { updateState } from "../../src/background/store";

(globalThis as unknown as { __dopadamTest: unknown }).__dopadamTest = {
  async setRemaining(object: string, ms: number): Promise<void> {
    const expiresAt = Date.now() + ms;
    await updateState((d) => {
      for (const w of d.allowWindows) if (w.object === object) w.expiresAt = expiresAt;
    });
    chrome.alarms.create(`expire|${object}`, { when: expiresAt });
  },
  /** Minutes of entertainment used today. */
  async setUsed(minutes: number): Promise<void> {
    const day = dayKey(Date.now(), -new Date().getTimezoneOffset());
    await updateState((d) => void (d.usage[day] = { entertainment: minutes * 60 }));
  },
};
