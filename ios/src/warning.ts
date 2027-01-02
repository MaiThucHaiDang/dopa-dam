// The warning screen: "Bạn mở … để làm gì?" with Thoát, Làm việc khác and a locked Vào. Same wording and rules as the
// extension's warning page; the result screens hand control back to the Shortcuts app through shortcuts:// links.
import { resumeVisibleMs } from "../../extension/src/core/countdown";
import { ACTIVITIES, type WarningEvent } from "../../extension/src/background/state";
import type { Result } from "../../extension/src/background/logic";
import { ERROR_TEXT } from "../../extension/src/shared/messages";
import { NO_ENTRY } from "../../extension/src/shared/lines";
import { RISK_LINE } from "../../extension/src/shared/riskText";
import { el, formatClock, formatMinutes, minutesUntil } from "../../extension/src/pages/dom";
import { waterLevel } from "../../extension/src/ui/dam/energy";
import { breath } from "../../extension/src/ui/dam/layout";
import { mountScene, type Scene } from "../../extension/src/ui/dam/scene";
import { mountWall, type Wall } from "../../extension/src/ui/dam/wall";
import { budgetView } from "../../extension/src/background/logic";
import { localTzOffset } from "../../extension/src/core";
import { findGateApp, openHref, type Platform } from "./android";
import { recordEnergy } from "./energy";
import { enterLink, exitLink } from "./shortcuts";
import {
  alternativeEnd,
  decideAlternative,
  decideEnter,
  decideExit,
  enterWindowEnd,
  markAway,
  openWarning,
  warningView,
} from "./session";
import type { KeyValueStore, Store } from "./storage";

/** Said when the dam bursts: strict, a bit funny, never an insult. */
export const BURST_LINES = [
  "Đập đã báo trước rồi, nước thì không biết thương lượng.",
  "Hết giờ là hết giờ. Cái cửa xả này không nhận năn nỉ.",
  "Video tiếp theo vẫn ở đó. Buổi tối của bạn thì không.",
  "Nước tràn tới mắt cá rồi, lên bờ thôi.",
  "Tổ máy số 1 xin phép nhắc: bạn còn việc đang đợi.",
  "Lướt thêm chút nữa là phải phát áo phao đó.",
];

/** The same warning keeps the same line, also after a redraw. */
export function burstLine(key: string): string {
  let sum = 0;
  for (const c of key) sum += c.charCodeAt(0);
  return BURST_LINES[sum % BURST_LINES.length];
}

const ACTIVITY_MINUTES = Array.from({ length: 9 }, (_, i) => i + 2);

/** The event id lives in this history entry, so reloading the same warning does not count twice. */
function savedEventId(): string | null {
  const state = history.state as { eventId?: unknown } | null;
  return typeof state?.eventId === "string" ? state.eventId : null;
}

/** True only for a real tap or click: a keyboard activation has detail === 0. */
export function isPointerClick(event: MouseEvent): boolean {
  return event.isTrusted && event.detail > 0;
}

export function mountWarning(
  root: HTMLElement,
  app: string,
  store: Store,
  platform: Platform = "ios",
  kv: KeyValueStore | null = null,
): () => void {
  const android = platform === "android";
  const gate = android ? findGateApp(kv, app) : null;
  const cleanups: (() => void)[] = [];
  let eventId = "";
  /** The question is on screen, not an answer: this page has not decided yet. */
  let asking = false;
  /** Android: the end of a running time this page showed without a question of its own. */
  let runningUntil: number | null = null;
  let busy = false;
  let disposed = false;
  let stopView: (() => void) | null = null;

  const clock = () => {
    const now = Date.now();
    return { now, tz: localTzOffset(now) };
  };

  function on(target: EventTarget, type: string, fn: EventListener): void {
    target.addEventListener(type, fn);
    cleanups.push(() => target.removeEventListener(type, fn));
  }

  /** (Re)opens the warning for this page: the same one when it is back in time, a new one when it was abandoned. */
  function open(): void {
    const { now, tz } = clock();
    if (android && !eventId && !savedEventId()) {
      // Opened from an icon while Vào still counts: straight to the app, no new question.
      const running = store.read().allowWindows.find((w) => w.object === app && w.expiresAt > now);
      if (running) {
        runningUntil = running.expiresAt;
        return renderOpen(running.expiresAt);
      }
      // That time ran out while the page was away: it is over, not a new opening.
      if (runningUntil !== null) return void timeUp(false);
    }
    // Another tab may have closed this question as Thoát in the meantime: then it is asked anew.
    const closed = asking && store.read().events.some((e) => e.id === eventId && e.decision === "exit");
    const result = store.update((d) =>
      openWarning(d, { app, id: closed ? null : eventId || savedEventId(), newId: () => crypto.randomUUID(), now, tz }),
    );
    const changed = result.event.id !== eventId || (asking && result.event.decision !== null);
    eventId = result.event.id;
    if (savedEventId() !== eventId) history.replaceState({ eventId }, "");
    if (changed) renderFor(result.event);
  }

  function away(): void {
    if (!eventId) return;
    store.update((d) => markAway(d, eventId, Date.now()));
  }

  // The warning is abandoned when the page goes away; coming back soon (or reloading) continues it.
  on(document, "visibilitychange", () => {
    if (document.visibilityState === "hidden") away();
    else open();
  });
  on(window, "pagehide", away);
  on(window, "pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted) open();
  });

  // ---- Rendering ---------------------------------------------------------

  // The wall (or, without one, the dam picture) stays on screen while the panels in front of it change.
  const backdrop = el("div", { class: "backdrop", "aria-hidden": "true" });
  const main = el("main", { class: "screen" });
  root.replaceChildren(el("div", { class: "warnscreen" }, [backdrop, main]));
  let wall: Wall | null = null;
  let scene: Scene | null = null;

  function showWall(standing = false): Wall {
    if (wall) return wall;
    scene?.destroy();
    scene = null;
    const canvas = el("canvas", { class: "wall-canvas" });
    backdrop.replaceChildren(canvas);
    wall = mountWall(canvas, { standing });
    return wall;
  }

  function showScene(): void {
    wall?.destroy();
    wall = null;
    const budget = budgetView(store.read(), Date.now(), clock().tz);
    const props = { level: waterLevel(budget.usedMinutes, budget.budgetMinutes), energy: 2, active: false };
    if (scene) return scene.update(props);
    const canvas = el("canvas", { class: "scene-backdrop" });
    backdrop.replaceChildren(canvas);
    scene = mountScene(canvas, props);
  }

  function setScreen(children: (Node | null | false)[], footer?: Node): void {
    stopView?.();
    stopView = null;
    main.classList.remove("leaving");
    main.replaceChildren(el("div", { class: "plaque" }, [...children, footer]));
  }

  /** A screen after the wall has gone: the dam picture behind a panel. */
  function setResult(children: (Node | null | false)[], keepWall = false): void {
    if (!keepWall || !wall) showScene();
    setScreen(children);
    main.classList.add("result");
  }

  function failure(error: keyof typeof ERROR_TEXT): void {
    setResult([
      el("section", {}, [
        el("h1", { class: "question", text: "Chưa làm được" }),
        el("p", { class: "muted", text: ERROR_TEXT[error] }),
        el("button", { class: "btn-secondary", text: "Tải lại trang", onclick: (() => location.reload()) as EventListener }),
      ]),
    ]);
  }

  function renderFor(event: WarningEvent): void {
    asking = event.decision === null;
    if (event.decision === "exit") return renderExit();
    if (event.decision === "enter") return renderEnter(event);
    if (event.decision === "alternative") return renderTimer(event);
    renderChoice(event);
  }

  function renderChoice(event: WarningEvent): void {
    const { now, tz } = clock();
    const view = warningView(store.read(), event, now, tz);

    const enterButton = el("button", { class: "btn-quiet enter gauge", tabindex: "-1", disabled: true, text: "Vào" });
    const allowOptions = el("div", { class: "hidden" }, [
      el("p", { class: "faint", text: "Vào trong bao lâu?" }),
      el(
        "div",
        { class: "allow-buttons" },
        view.allowOptions.map((minutes) =>
          el("button", {
            class: "btn-quiet",
            tabindex: "-1",
            text: formatMinutes(minutes),
            onclick: ((e: MouseEvent) => {
              if (unlocked && isPointerClick(e)) void decide(() => store.update((d) => decideEnter(d, eventId, minutes, Date.now(), clock().tz)), "enter");
            }) as EventListener,
          }),
        ),
      ),
    ]);
    let unlocked = false;

    const exitButton = el("button", {
      class: "btn-primary exit",
      text: "Thoát",
      onclick: (() => void decide(() => store.update((d) => decideExit(d, eventId, Date.now())), "exit")) as EventListener,
    });
    const risk = view.risk && !view.budget.over ? el("p", { class: "muted", text: RISK_LINE }) : null;
    const budget = view.budget;
    const study = view.study.active && view.study.endsAt !== null ? view.study : null;

    showWall();
    main.classList.remove("result");
    const cue = el("p", { class: "breath", "aria-hidden": "true" });
    const breathe = () => {
      const { inhaling } = breath(performance.now());
      cue.textContent = inhaling ? "Hít vào…" : "Thở ra…";
    };
    breathe();
    setScreen(
      [
        el("p", { class: "meta", text: `Lần thứ ${view.countThisHour} trong 60 phút qua` + (budget.over ? "" : `, nút Vào khóa ${view.lockSeconds} giây`) }),
        el("section", {}, [
          el("h1", { class: "question" }, ["Bạn mở ", el("span", { class: "app-name", text: app }), " để làm gì?"]),
          el("p", { class: "muted subtitle", text: "Dành vài giây trả lời câu hỏi này trong đầu." }),
          risk,
          el("div", { class: "primary-actions" }, [
            exitButton,
            el("button", { class: "btn-link", text: "Làm việc khác thay vì vào", onclick: (() => renderAlternative(event)) as EventListener }),
          ]),
          el("div", { class: "enter-area" }, budget.over ? [el("p", { class: "muted", text: NO_ENTRY }), cue] : [enterButton, cue, allowOptions]),
        ]),
      ],
      el("footer", { class: "footer" }, [
        el("span", {
          text:
            budget.budgetMinutes > 0
              ? `Hôm nay: ${Math.round(budget.usedMinutes)} / ${budget.budgetMinutes} phút giải trí`
              : `Hôm nay: ${Math.round(budget.usedMinutes)} phút giải trí`,
        }),
        el("span", { class: "faint", text: "Tính theo số phút đã cho vào" }),
        study ? el("span", { class: "chip", text: `Đang học: ${study.label}, còn ${minutesUntil(study.endsAt!)} phút` }) : null,
      ]),
    );

    enterButton.addEventListener("click", (e) => {
      if (!unlocked || !isPointerClick(e)) return;
      allowOptions.classList.remove("hidden");
    });
    // Thoát is one keypress away; Vào never answers the keyboard.
    const onKey = (e: KeyboardEvent) => {
      // Enter on "Làm việc khác" presses that button.
      if (e.key === "Enter" && e.target instanceof HTMLElement && e.target.classList.contains("btn-link")) return;
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        exitButton.click();
      }
    };
    document.addEventListener("keydown", onKey, { capture: true });

    // The countdown only runs while the page is visible, and survives a reload.
    const key = `dopadam-ios:visible:${event.id}`;
    let stored: number | null = null;
    try {
      const raw = sessionStorage.getItem(key);
      if (raw !== null && raw !== "") stored = Number(raw);
    } catch {
      // sessionStorage unavailable: the wall clock decides.
    }
    let visibleMs = resumeVisibleMs(view.elapsedMs, stored);
    const persist = () => {
      try {
        sessionStorage.setItem(key, String(Math.round(visibleMs)));
      } catch {
        // Not persisted; a reload then continues from the wall clock.
      }
    };
    persist();
    let remaining = Math.max(0, view.lockSeconds * 1000 - visibleMs);
    let last = performance.now();
    const render = () => {
      const seconds = Math.ceil(remaining / 1000);
      enterButton.textContent = seconds > 0 ? `Vào (${seconds})` : "Vào";
      enterButton.disabled = seconds > 0;
      enterButton.style.setProperty("--fill", String(view.lockSeconds > 0 ? Math.min(1, 1 - remaining / (view.lockSeconds * 1000)) : 1));
      unlocked = seconds <= 0;
    };
    render();
    const timer = setInterval(() => {
      const t = performance.now();
      if (document.visibilityState === "visible") {
        remaining -= t - last;
        visibleMs += t - last;
        persist();
      }
      last = t;
      render();
      if (unlocked) clearInterval(timer);
    }, 200);
    const breathing = setInterval(breathe, 250);
    stopView = () => {
      clearInterval(timer);
      clearInterval(breathing);
      document.removeEventListener("keydown", onKey, { capture: true });
    };
  }

  function renderAlternative(event: WarningEvent): void {
    let chosen: string | null = null;
    const buttons = ACTIVITIES.map((name) =>
      el("button", {
        class: "btn-secondary",
        role: "radio",
        "aria-checked": "false",
        text: name,
        onclick: (() => {
          chosen = name;
          for (const b of buttons) b.setAttribute("aria-checked", String(b.textContent === name));
        }) as EventListener,
      }),
    );
    const select = el(
      "select",
      { id: "activity-minutes" },
      ACTIVITY_MINUTES.map((m) => el("option", { value: m, text: String(m), selected: m === 5 })),
    );
    showWall();
    setScreen([
      el("section", {}, [
        el("h1", { class: "question", text: "Làm gì thay vào đó?" }),
        el("div", { class: "activities", role: "radiogroup", "aria-label": "Hoạt động" }, buttons),
        el("label", { class: "field" }, ["Trong bao nhiêu phút", select]),
        el("div", { class: "primary-actions" }, [
          el("button", {
            class: "btn-primary",
            id: "start-activity",
            text: "Bắt đầu",
            onclick: (() => {
              if (!chosen) {
                buttons[0]?.focus();
                return;
              }
              const activity = chosen;
              void decide(() => store.update((d) => decideAlternative(d, eventId, activity, Number(select.value), Date.now())), "alternative");
            }) as EventListener,
          }),
          el("button", { class: "btn-secondary", text: "Quay lại", onclick: (() => renderChoice(event)) as EventListener }),
        ]),
      ]),
    ]);
  }

  function renderTimer(event: WarningEvent): void {
    const endsAt = alternativeEnd(event);
    if (endsAt === null) return renderExit();
    if (endsAt <= Date.now()) return renderExit(true);
    const clockText = el("p", { class: "clock", text: formatClock(endsAt - Date.now()) });
    setResult([
      el("section", {}, [
        el("h1", { class: "question", text: event.activity ?? "Đang nghỉ" }),
        clockText,
        el("p", { class: "muted", text: "Giữ trang này mở. Hết giờ sẽ hiện lời nhắc ở đây." }),
      ]),
    ]);
    const timer = setInterval(() => {
      const left = endsAt - Date.now();
      if (left <= 0) {
        clearInterval(timer);
        renderExit(true);
      } else {
        clockText.textContent = formatClock(left);
      }
    }, 250);
    stopView = () => clearInterval(timer);
  }

  /** The time chosen at Vào ran out: final screen, with the dam bursting first when it happens on the open page. */
  async function timeUp(live: boolean): Promise<void> {
    stopView?.();
    stopView = null;
    if (live) {
      main.classList.add("leaving");
      await showWall(true).burst();
      if (disposed) return;
    }
    setResult(
      [
        el("section", {}, [
          el("h1", { class: "question danger", id: "done-title", text: "Vỡ đập! Hết giờ rồi." }),
          el("p", { id: "burst-line", text: burstLine(eventId || app) }),
          el("p", { class: "muted", text: `Muốn vào ${app} nữa thì DopaDam sẽ hỏi lại từ đầu.` }),
          android
            ? el("a", { class: "big-link", id: "home-link", href: "#/", text: "Về DopaDam" })
            : el("a", { class: "big-link", id: "home-link", href: exitLink(), text: "Về màn hình chính" }),
        ]),
      ],
      live,
    );
  }

  /** Calls timeUp as soon as the window is over, while this screen is the one shown. */
  function watchEnd(endsAt: number, tick?: () => void): void {
    const timer = setInterval(() => {
      if (Date.now() >= endsAt) void timeUp(true);
      else tick?.();
    }, 500);
    stopView = () => clearInterval(timer);
  }

  /** Android: the button that starts the app, for as long as the time the user chose runs. */
  function renderOpen(endsAt: number): void {
    if (endsAt <= Date.now()) return void timeUp(false);
    const until = new Date(endsAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    setResult(
      [
        el("section", {}, [
          el("h1", { class: "question", id: "done-title" }, ["Vào ", el("span", { class: "app-name", text: app }), ` đến ${until}.`]),
          gate
            ? el("a", { class: "big-link", id: "enter-link", href: openHref(gate), text: `Mở ${app}` })
            : el("p", { text: `Mở ${app} từ màn hình chính.` }),
          el("p", { class: "muted", text: "Trang web không tự kéo bạn ra được khi hết giờ. Đến giờ, hãy tự quay lại đây." }),
          el("a", { class: "btn-link", href: "#/", text: "Về DopaDam" }),
        ]),
      ],
      true,
    );
    // Without this the button would keep working after the time is over.
    watchEnd(endsAt);
  }

  /** "Đã thoát." after Thoát or a finished "Làm việc khác": the way back to the Home Screen. */
  function renderExit(finishedActivity = false): void {
    setResult([
      el("section", {}, [
        el("h1", { class: "question", id: "done-title", text: "Đã thoát." }),
        el("p", { class: "muted", text: finishedActivity ? "Xong rồi. Quay lại việc đang làm nhé." : "Làm tốt lắm." }),
        android
          ? el("a", { class: "big-link", id: "home-link", href: "#/", text: "Về DopaDam" })
          : el("a", { class: "big-link", id: "home-link", href: exitLink(), text: "Về màn hình chính" }),
        el("p", { class: "faint", text: android ? "Hoặc về màn hình chính và cất điện thoại đi." : "Hoặc vuốt lên để về màn hình chính." }),
      ]),
    ]);
  }

  /** After Vào: the decision is recorded; one big link lets the "DopaDam Vào" shortcut store the allow window. */
  function renderEnter(event: WarningEvent): void {
    const minutes = event.allowMinutes ?? 0;
    const endsAt = enterWindowEnd(event);
    if (android) return renderOpen(endsAt ?? 0);
    // The window the user chose has passed: opening it now would start a fresh, unasked-for one.
    if (endsAt === null || endsAt <= Date.now()) return void timeUp(false);
    // The shortcut counts from the moment it is tapped: it gets what is left, or one Vào would become two.
    const link = el("a", { class: "big-link", id: "enter-link" });
    const refresh = () => {
      const left = Math.min(minutes, Math.max(1, Math.round((endsAt - Date.now()) / 60_000)));
      link.href = enterLink(app, left);
      link.textContent = `Mở ${app}, còn ${formatMinutes(left)}`;
    };
    refresh();
    link.addEventListener("click", refresh);
    setResult([
      el("section", {}, [
        el("h1", { class: "question", id: "done-title" }, ["Vào ", el("span", { class: "app-name", text: app }), ` ${formatMinutes(minutes)}.`]),
        link,
        el("p", { class: "muted", text: `Nếu không có gì xảy ra: mở lại ${app}; lần mở kế tiếp sẽ hỏi lại.` }),
      ]),
    ], true);
    watchEnd(endsAt, refresh);
  }

  /** The choice is recorded at once; the wall then gets out of the way (or opens its gate) before the result. */
  async function decide(run: () => Result<{ event: WarningEvent }>, kind: "exit" | "enter" | "alternative"): Promise<void> {
    if (busy || disposed) return;
    busy = true;
    try {
      const res = run();
      if (!res.ok) return failure(res.error);
      const event = res.event;
      asking = false;
      // Most people never open the dam itself, so the day's books are written here.
      const { now, tz } = clock();
      recordEnergy(kv, store.read(), now, tz);
      stopView?.();
      stopView = null;
      main.classList.add("leaving");
      await (kind === "enter" ? wall?.openGate() : wall?.lift());
      if (disposed) return;
      if (kind === "exit") renderExit();
      else renderFor(event);
    } finally {
      busy = false;
    }
  }

  open();

  return () => {
    disposed = true;
    stopView?.();
    wall?.destroy();
    scene?.destroy();
    for (const c of cleanups) c();
    // A page that is replaced (navigation inside the app) is leaving too.
    away();
  };
}
