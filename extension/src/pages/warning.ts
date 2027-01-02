// The warning shown instead of a blocked page. Thoát is always one keypress away;
// Vào unlocks after the countdown and only responds to a real mouse click or touch.
import { ERROR_TEXT, sendRequest, type DecideResponse, type SimpleResponse, type WarningInit } from "../shared/messages";
import type { Decision } from "../background/state";
import { resumeVisibleMs } from "../core/countdown";
import { NO_ENTRY, seedOf, warningLine } from "../shared/lines";
import { RISK_LINE } from "../shared/riskText";
import { drawBeaver } from "../ui/dam/beaver";
import { reducedMotion, surface } from "../ui/dam/canvas";
import { waterLevel } from "../ui/dam/energy";
import { breath } from "../ui/dam/layout";
import { mountScene } from "../ui/dam/scene";
import { mountWall } from "../ui/dam/wall";
import { byId, el, formatClock, formatMinutes, minutesUntil, show } from "./dom";

type View = "choice" | "alternative" | "timer" | "message";

const target = location.hash.slice(1);
const eventId = currentEventId();

const sections = {
  choice: byId("choice"),
  alternative: byId("alternative"),
  timer: byId("timer"),
  message: byId("message"),
};
const exitButton = byId<HTMLButtonElement>("exit");
const enterButton = byId<HTMLButtonElement>("enter");
const allowOptions = byId("allow-options");
const allowButtons = byId("allow-buttons");
const screen = document.querySelector("main")!;
// The wall starts falling with the first frame; nothing waits for it.
const wall = mountWall(byId<HTMLCanvasElement>("wall"));
/** Hải Ly stands guard on the crest; he goes with the wall. */
const guard = el("canvas", { class: "guard" });
byId("backdrop").append(guard);
const guardView = surface(
  guard,
  (now) => {
    const ctx = guardView.ctx;
    if (!ctx) return false;
    ctx.clearRect(0, 0, guardView.width, guardView.height);
    drawBeaver(ctx, "stern", reducedMotion() ? 0 : now / 1000, 0, 0, guardView.width);
    return !reducedMotion();
  },
  () => undefined,
);
let level = 0.5;
let pictured = false;
/** Set once the background has recorded this warning; a choice made before then waits for it. */
let markReady: () => void = () => undefined;
const ready = new Promise<void>((resolve) => (markReady = resolve));

let view: View = "choice";
let busy = false;
let unlocked = false;
let chosenActivity: string | null = null;

/** The event id lives in this history entry, so reloading the same warning does not count twice. */
function currentEventId(): string {
  const saved = (history.state as { eventId?: string } | null)?.eventId;
  if (saved) return saved;
  const id = crypto.randomUUID();
  history.replaceState({ eventId: id }, "");
  return id;
}

function setView(next: View): void {
  view = next;
  show(sections.choice, next === "choice");
  show(sections.alternative, next === "alternative");
  show(sections.timer, next === "timer");
  show(sections.message, next === "message");
  screen.classList.remove("leaving");
  if (next === "timer" || next === "message") showPicture();
  if (next === "choice") exitButton.focus();
}

/** Behind the timer and the messages: the dam picture instead of the wall. */
function showPicture(): void {
  if (pictured) return;
  pictured = true;
  wall.destroy();
  guardView.destroy();
  const canvas = el("canvas", { class: "scene-backdrop" });
  byId("backdrop").replaceChildren(canvas);
  mountScene(canvas, { level, energy: 2, active: false });
}

function showMessage(title: string, body = "", canReopen = false): void {
  byId("message-title").textContent = title;
  byId("message-body").textContent = body;
  show(byId("reopen"), canReopen);
  setView("message");
}

// Keeps the background informed that this warning is still open; a closed tab counts as Thoát.
function keepAlive(): void {
  let port = chrome.runtime.connect({ name: `warning:${eventId}` });
  const reconnect = () => {
    port = chrome.runtime.connect({ name: `warning:${eventId}` });
    port.onDisconnect.addListener(reconnect);
  };
  port.onDisconnect.addListener(reconnect);
  setInterval(() => {
    try {
      port.postMessage("ping");
    } catch {
      reconnect();
    }
  }, 20_000);
}

async function decide(decision: Decision, extra: Record<string, unknown> = {}): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await ready;
    const res = await sendRequest<DecideResponse>({ type: "warning:decide", eventId, decision, ...extra });
    if (!res.ok) {
      if (res.error === "already-decided" || res.error === "unknown-event") {
        // Answered in a copy of this tab, or the log was cleared: ask anew instead of leaving dead buttons.
        history.replaceState(null, "");
        location.reload();
        return;
      }
      showMessage("Chưa làm được", ERROR_TEXT[res.error]);
      return;
    }
    // The choice is already recorded; the wall now gets out of the way.
    screen.classList.add("leaving");
    guard.classList.add("leaving");
    if (res.action === "navigate") {
      await wall.openGate();
      location.replace(res.url);
      return;
    }
    await wall.lift();
    if (res.action === "timer") startTimer(res.endsAt, chosenActivity);
    else showMessage("Đã thoát", "Làm tốt lắm. Có thể đóng tab này.", true);
  } finally {
    busy = false;
  }
}

/** True only for a real pointer click: keyboard activation produces detail === 0. */
function isPointerClick(event: MouseEvent): boolean {
  return event.isTrusted && event.detail > 0;
}

function startCountdown(lockSeconds: number, elapsedMs: number): void {
  // The countdown only runs while this tab is visible.
  const key = `dopadam:visible:${eventId}`;
  const lockMs = lockSeconds * 1000;
  let stored: number | null = null;
  try {
    const raw = sessionStorage.getItem(key);
    if (raw !== null && raw !== "") stored = Number(raw);
  } catch {
    // sessionStorage unavailable: fall back to the wall clock.
  }
  let visibleMs = resumeVisibleMs(elapsedMs, stored);
  const persist = () => {
    try {
      sessionStorage.setItem(key, String(Math.round(visibleMs)));
    } catch {
      // Not persisted; a reload then continues from the wall clock.
    }
  };
  // Stored from the start, so a tab that was never visible does not unlock by reloading either.
  persist();
  let remaining = Math.max(0, lockMs - visibleMs);
  let last = performance.now();
  const render = () => {
    const seconds = Math.ceil(remaining / 1000);
    enterButton.textContent = seconds > 0 ? `Vào (${seconds})` : "Vào";
    enterButton.disabled = seconds > 0;
    enterButton.style.setProperty("--fill", String(lockMs > 0 ? 1 - remaining / lockMs : 1));
    unlocked = seconds <= 0;
  };
  render();
  if (unlocked) return;
  const timer = setInterval(() => {
    const now = performance.now();
    if (document.visibilityState === "visible") {
      remaining -= now - last;
      visibleMs += now - last;
      persist();
    }
    last = now;
    render();
    if (unlocked) clearInterval(timer);
  }, 200);
}

function renderAllowOptions(options: number[]): void {
  allowButtons.replaceChildren(
    ...options.map((minutes) =>
      el("button", {
        class: "btn-quiet",
        tabindex: "-1",
        text: formatMinutes(minutes),
        onclick: ((e: MouseEvent) => {
          if (unlocked && isPointerClick(e)) void decide("enter", { allowMinutes: minutes });
        }) as EventListener,
      }),
    ),
  );
}

function renderAlternative(activities: string[]): void {
  const container = byId("activities");
  const buttons = activities.map((name) =>
    el("button", {
      class: "btn-secondary",
      role: "radio",
      "aria-checked": "false",
      text: name,
      onclick: (() => {
        chosenActivity = name;
        for (const b of buttons) b.setAttribute("aria-checked", String(b.textContent === name));
      }) as EventListener,
    }),
  );
  container.replaceChildren(...buttons);
  const select = byId<HTMLSelectElement>("activity-minutes");
  select.replaceChildren(
    ...Array.from({ length: 9 }, (_, i) => i + 2).map((m) => el("option", { value: m, text: String(m), selected: m === 5 })),
  );
  byId("start-activity").addEventListener("click", () => {
    if (!chosenActivity) {
      buttons[0]?.focus();
      return;
    }
    void decide("alternative", { activity: chosenActivity, activityMinutes: Number(select.value) });
  });
  byId("back").addEventListener("click", () => setView("choice"));
}

function startTimer(endsAt: number, activity: string | null): void {
  byId("timer-title").textContent = activity ? activity : "Đang nghỉ";
  setView("timer");
  const clock = byId("clock");
  const tick = () => {
    const left = endsAt - Date.now();
    clock.textContent = formatClock(left);
    if (left <= 0) {
      clearInterval(timer);
      byId("timer-title").textContent = "Xong rồi!";
      byId("timer-note").textContent = "Quay lại việc đang làm nhé.";
      show(byId("close-tab"), true);
    }
  };
  const timer = setInterval(tick, 250);
  tick();
}

function renderFooter(init: Extract<WarningInit, { skip: false }>): void {
  const { usedMinutes, budgetMinutes } = init.budget;
  level = waterLevel(usedMinutes, budgetMinutes);
  byId("budget").textContent =
    budgetMinutes > 0
      ? `Hôm nay: ${Math.round(usedMinutes)} / ${budgetMinutes} phút giải trí`
      : `Hôm nay: ${Math.round(usedMinutes)} phút giải trí`;
  const study = byId("study");
  if (init.study.active && init.study.endsAt !== null) {
    study.textContent = `Đang học: ${init.study.label}, còn ${minutesUntil(init.study.endsAt)} phút`;
    show(study, true);
  }
}

document.addEventListener(
  "keydown",
  (e) => {
    if (view === "choice" && (e.key === "Enter" || e.key === "Escape")) {
      e.preventDefault();
      e.stopPropagation();
      void decide("exit");
    } else if (view === "alternative" && e.key === "Escape") {
      e.preventDefault();
      setView("choice");
    }
  },
  { capture: true },
);

exitButton.addEventListener("click", () => void decide("exit"));
byId("show-alternative").addEventListener("click", () => setView("alternative"));
enterButton.addEventListener("click", (e) => {
  if (!unlocked || !isPointerClick(e)) return;
  show(allowOptions, true);
});
// A fresh interception: the target goes through the blocking rules again, so a new warning (and event) with
// its own countdown appears, or the page loads directly if it is no longer blocked.
byId("reopen").addEventListener("click", () => location.assign(target));
byId("close-tab").addEventListener("click", () => void sendRequest<SimpleResponse>({ type: "tab:leave" }));

const SKIP_KEY = "dopadam-skip";
const SKIP_LOOP_MS = 5000;

function skippedRecently(): boolean {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SKIP_KEY) ?? "null") as { target: string; at: number } | null;
    return !!saved && saved.target === target && Date.now() - saved.at < SKIP_LOOP_MS;
  } catch {
    return false;
  }
}

function markSkipped(): void {
  try {
    sessionStorage.setItem(SKIP_KEY, JSON.stringify({ target, at: Date.now() }));
  } catch {
    // Storage unavailable: no loop guard, the rules agreement is the main defence.
  }
}

async function main(): Promise<void> {
  // The page is web-accessible (redirect target), so refuse to work inside another site's frame.
  if (window.top !== window) {
    document.body.replaceChildren();
    return;
  }
  if (!/^https?:\/\//.test(target)) {
    showMessage("Không có trang đích", "Trang cảnh báo này được mở mà không kèm địa chỉ trang web.");
    return;
  }
  const init = await sendRequest<WarningInit>({ type: "warning:init", eventId, url: target });
  if (init.skip) {
    // Never loop: if we were already told to skip for this target moments ago, the rules and the
    // background disagree, so stop here instead of navigating again.
    if (skippedRecently()) {
      showMessage("Không mở được trang này", "DopaDam không thể mở trang này một cách an toàn. Hãy mở lại từ đầu.");
      return;
    }
    markSkipped();
    location.replace(target);
    return;
  }
  keepAlive();
  markReady();
  sections.choice.dataset.ready = "true";
  document.title = `DopaDam · ${init.host}`;
  byId("host").textContent = init.host;
  const closed = init.budget.over;
  byId("meta").textContent = `Lần thứ ${init.countThisHour} trong 60 phút qua` + (closed ? "" : `, nút Vào khóa ${init.lockSeconds} giây`);
  byId("no-entry").textContent = NO_ENTRY;
  show(byId("no-entry"), closed);
  show(enterButton, !closed);
  byId("guard-line").textContent = warningLine(
    init.countThisHour,
    init.study.active,
    closed,
    seedOf(eventId),
  );
  const riskNote = byId("risk-note");
  riskNote.textContent = RISK_LINE;
  show(riskNote, init.risk === true && !closed);
  renderFooter(init);
  renderAllowOptions(init.allowOptions);
  renderAlternative(init.activities);
  if (init.decision === "alternative" && init.activityEndsAt !== null) {
    startTimer(init.activityEndsAt, init.activity);
  } else if (init.decision === "exit") {
    showMessage("Đã thoát", "Có thể đóng tab này.", true);
  } else if (!closed) {
    startCountdown(init.lockSeconds, init.elapsedMs);
  }
}

// The address already names the site, so the question is complete before the background answers.
try {
  byId("host").textContent = new URL(target).hostname.replace(/^www\./, "");
} catch {
  // Not an address: main() explains.
}
exitButton.focus();
setInterval(() => {
  if (view === "choice") byId("breath").textContent = breath(performance.now()).inhaling ? "Hít vào…" : "Thở ra…";
}, 250);

void main().catch((err) => {
  console.error(err);
  showMessage("Có lỗi", "Không liên lạc được với DopaDam. Thử tải lại trang.");
});
