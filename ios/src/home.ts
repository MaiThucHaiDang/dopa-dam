// The tabbed screen: Đập (the dam), Canh giữ, Tập trung, Thống kê and Tôi. Changes go through the extension's logic (weaken -> 60-second confirmation, locked while studying).
import {
  MANUAL_STUDY_MINUTES,
  MAX_RISK_WINDOWS,
  dayKey,
  formatStudyDays,
  localTzOffset,
  riskHeatmap,
  suggestRiskWindow,
  type RiskWindow,
  type StudyRule,
} from "../../extension/src/core";
import {
  RETENTION_DAYS,
  budgetView,
  deleteStudyRule,
  clearLog,
  setRiskWindows,
  setStudyRule,
  startStudy,
  stopStudy,
  studyStatus,
  weeklyProgress,
  type Result,
} from "../../extension/src/background/logic";
import type { State } from "../../extension/src/background/state";
import type { StudyStatus } from "../../extension/src/core";
import { confirmWeakening } from "../../extension/src/pages/confirm";
import { el, formatClock } from "../../extension/src/pages/dom";
import { ERROR_TEXT } from "../../extension/src/shared/messages";
import {
  RISK_NONE,
  RISK_ROW_LABELS,
  RISK_SUBTITLE,
  describeHeatCell,
  describeRemoval,
  describeRiskWindow,
  describeSuggestion,
  heatShade,
} from "../../extension/src/shared/riskText";
import {
  GATE_APPS,
  MAX_CUSTOM,
  MORE_APPS,
  canInstall,
  customApps,
  gateApps,
  install,
  isInstalled,
  openHref,
  parseSiteAddress,
  saveCustomApps,
  type Platform,
} from "./android";
import { damLevel, keepStreak, waterComment, waterLevel } from "../../extension/src/ui/dam/energy";
import { mountScene, type Scene } from "../../extension/src/ui/dam/scene";
import { mountDial } from "../../extension/src/ui/dam/turbine";
import { carryOver, recordEnergy, totalEnergy } from "./energy";
import { icon } from "./icons";
import { isStandalone, mountSwipeBack, transition, type NavKind } from "./motion";
import { TAB_HASH, parseTab, warnHash, type MePage, type Tab } from "./route";
import { applySettings, currentSettings, parseOptions } from "./settings";
import type { KeyValueStore, Store } from "./storage";

const TABS: { tab: Tab; label: string }[] = [
  { tab: "dam", label: "Đập" },
  { tab: "guard", label: "Canh giữ" },
  { tab: "focus", label: "Tập trung" },
  { tab: "stats", label: "Thống kê" },
  { tab: "me", label: "Tôi" },
];

const ME_TITLES: Record<MePage, { title: string; note: string }> = {
  "can-tro": { title: "Mức cản trở", note: "Thời gian khóa nút Vào và ngân sách" },
  "nhat-ky": { title: "Nhật ký", note: "Xóa dữ liệu đã ghi" },
  "cai-dat-may": { title: "Cài trên máy", note: "Đưa DopaDam vào điện thoại" },
  "gioi-thieu": { title: "Giới thiệu", note: "Đập thủy điện hoạt động thế nào" },
};

export interface HomeView {
  /** Shows the tab the address names now. */
  navigate(): void;
  unmount(): void;
}

/** Change with every release that carries an APK. */
const APK_URL = "https://github.com/MaiThucHaiDang/dopa-dam/releases/download/v2.1.1/DopaDam-android.apk";

export const GUIDE_FILE = "HUONG-DAN.md";

const WEEKDAYS: [number, string][] = [
  [1, "T2"],
  [2, "T3"],
  [3, "T4"],
  [4, "T5"],
  [5, "T6"],
  [6, "T7"],
  [7, "CN"],
];

const SOURCE_TEXT: Record<string, string> = { manual: "bật tay", rule: "theo khung giờ", taskflow: "theo TaskFlow" };

function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

/** The folder this page is served from, with a trailing slash: the address to paste into the gate shortcut. */
export function baseUrl(href: string): string {
  return new URL("./", href).href;
}

export function mountHome(root: HTMLElement, store: Store, platform: Platform = "ios", kv: KeyValueStore | null = null): HomeView {
  const android = platform === "android";
  let error: string | null = null;
  let modalOpen = false;
  let minutes: number = MANUAL_STUDY_MINUTES[0];
  let studyLabel = "";
  let tickFocus: () => void = () => undefined;
  let scene: Scene | null = null;
  let dial: ReturnType<typeof mountDial> | null = null;
  let route = parseTab(location.hash);
  const sceneCanvas = el("canvas", { class: "scene", "aria-hidden": "true" });
  const dialCanvas = el("canvas", { "aria-hidden": "true" });

  const clock = () => {
    const now = Date.now();
    return { now, tz: localTzOffset(now) };
  };

  /** Runs a change; when it weakens protection, runs the 60-second confirmation and runs it again. */
  let asking: AbortController | null = null;
  /** Something was typed or ticked and not saved yet: the regular refresh leaves the form alone. */
  let dirty = false;
  /** Forms (by id) with unsaved text: they keep it while something else on the screen changes. */
  const drafts = new Set<string>();
  const onInput = (e: Event) => {
    dirty = true;
    const form = (e.target as HTMLInputElement).form;
    if (form?.id) drafts.add(form.id);
  };
  root.addEventListener("input", onInput);

  /** Says what went wrong (or takes it away) without touching the screen, so a form keeps what was typed. */
  function showError(message: string | null): void {
    error = message;
    root.querySelector("#error")?.remove();
    const bar = errorBar();
    if (bar) root.querySelector(".tabbar")?.before(bar);
  }

  const errorBar = (): HTMLElement | null =>
    error
      ? el("p", { class: "notice error-bar", role: "alert", id: "error", text: error, onclick: (() => showError(null)) as EventListener })
      : null;

  async function submit(change: (d: State, now: number, tz: number, confirmed: boolean) => Result, action: string, form = ""): Promise<boolean> {
    showError(null);
    const run = (confirmed: boolean) => {
      const { now, tz } = clock();
      return store.update((d) => change(d, now, tz, confirmed));
    };
    let res = run(false);
    if (!res.ok && res.error === "needs-confirm") {
      modalOpen = true;
      asking = new AbortController();
      const ok = await confirmWeakening(action, undefined, asking.signal);
      asking = null;
      modalOpen = false;
      if (!ok) {
        // The protection stays, and the form shows it as it is.
        dirty = false;
        render();
        return false;
      }
      res = run(true);
    }
    if (!res.ok) {
      showError(ERROR_TEXT[res.error]);
      return false;
    }
    drafts.delete(form);
    dirty = drafts.size > 0;
    render();
    return true;
  }

  /** The sub-screen was opened from the list in this visit, so going back is a history step. */
  let fromList = false;
  /** The drag already moved the screens: the navigation it causes is not animated again. */
  let dragged = false;
  const swipe = mountSwipeBack(root, {
    enabled: () => route.page !== null && !modalOpen,
    under: () =>
      el("main", { class: "page page-me" }, [el("header", { class: "page-header" }, [el("h1", { text: "Tôi" })]), meList()]),
    back: () => {
      dragged = true;
      if (fromList) history.back();
      else location.replace(TAB_HASH.me);
    },
    cancelled: () => dirty || render(),
  });

  /** Unmounted: a transition still pending must not draw over the warning. */
  let gone = false;

  function render(): void {
    // Nor is a screen under the finger rebuilt.
    if (gone || swipe.active()) return;
    const { now, tz } = clock();
    const state = store.read();
    const study = studyStatus(state, now, tz);
    const locked = study.active;
    const studying = study.active && study.endsAt !== null ? study : null;
    const ledger = recordEnergy(kv, state, now, tz);
    const { tab, page } = route;
    tickFocus = () => undefined;

    const notices: (Node | null)[] = [
      !store.persistent
        ? el("p", {
            class: "notice",
            role: "alert",
            text: "Trình duyệt không cho trang này lưu dữ liệu, nên số liệu chỉ giữ trong lần mở này.",
          })
        : null,
      studying && tab !== "focus"
        ? el("p", {
            class: "notice",
            text: `Đang trong phiên học "${studying.label}" đến ${timeOf(studying.endsAt!)}: các cài đặt làm yếu bảo vệ bị khóa.`,
          })
        : null,
    ];

    let title: string | null = null;
    let content: (Node | null)[];
    if (tab === "dam") content = damView(state, now, tz, studying !== null, ledger);
    else if (tab === "guard") {
      title = "Canh giữ";
      content = [android ? gateManage(locked) : shortcutCard(), riskCard(state, now, tz, locked)];
    } else if (tab === "focus") {
      title = "Tập trung";
      content = focusView(state, now, studying);
    } else if (tab === "stats") {
      title = "Thống kê";
      content = [todayCard(state, now, tz), energyCard(ledger), progressCard(state, now, tz), appsCard(state, now), heatCard(state, now, tz)];
    } else if (page === null) {
      title = "Tôi";
      content = [meList()];
    } else {
      title = ME_TITLES[page].title;
      content = [mePage(page, state, locked)];
    }

    const header = title
      ? el("header", { class: "page-header" }, [
          page
            ? el(
                "a",
                {
                  class: "back",
                  href: TAB_HASH.me,
                  "aria-label": "Quay lại Tôi",
                  onclick: ((e: Event) => {
                    if (swipe.leave()) e.preventDefault();
                  }) as EventListener,
                },
                [icon("back")],
              )
            : null,
          el("h1", { text: title }),
        ])
      : null;
    const main = el("main", { class: `page page-${tab}${page && isStandalone() ? " swipeable" : ""}` }, [
      header,
      ...(tab === "dam" ? [content[0], ...notices, ...content.slice(1)] : [...notices, ...content]),
    ]);
    const bar = el(
      "nav",
      { class: "tabbar", "aria-label": "Mục" },
      TABS.map((t) =>
        el("a", { href: TAB_HASH[t.tab], "aria-current": t.tab === tab ? "page" : undefined, "data-tab": t.tab }, [icon(t.tab), el("span", { text: t.label })]),
      ),
    );
    const fields = (within: ParentNode, id: string) => [...within.querySelectorAll<HTMLInputElement>(`form[id="${id}"] input`)];
    for (const id of drafts) {
      const old = fields(root, id);
      fields(main, id).forEach((input, i) => {
        if (!old[i]) return;
        input.value = old[i].value;
        input.checked = old[i].checked;
      });
    }
    root.replaceChildren(
      main,
      bar,
    );
    showError(error);
  }

  function damView(state: State, now: number, tz: number, studying: boolean, ledger: ReturnType<typeof recordEnergy>): (Node | null)[] {
    const budget = budgetView(state, now, tz);
    const used = Math.round(budget.usedMinutes);
    const level = waterLevel(budget.usedMinutes, budget.budgetMinutes);
    const today = dayKey(now, tz);
    const kwh = ledger.days[today] ?? 0;
    const streak = keepStreak(
      (day) => (ledger.over.includes(day) ? Number.POSITIVE_INFINITY : 0),
      budget.budgetMinutes,
      ledger.first,
      today,
    );
    const running = state.allowWindows.filter((w) => w.expiresAt > now);
    const props = { level, energy: kwh, active: studying || running.length > 0 };
    if (scene) scene.update(props);
    else scene = mountScene(sceneCanvas, props);
    const total = totalEnergy(ledger);
    return [
      el("section", { class: `hero${android ? "" : " tall"}` }, [
        sceneCanvas,
        el("div", { class: "hero-status" }, [
          el("p", { class: "hero-brand", text: "DopaDam" }),
          el("h1", { id: "today-status" }, [
            "Hôm nay ",
            el("strong", { text: String(used) }),
            budget.budgetMinutes > 0 ? ` / ${budget.budgetMinutes} phút` : " phút",
          ]),
          el("p", { id: "water-comment", text: waterComment(level) }),
        ]),
      ]),
      el("div", { class: "figures" }, [
        figure("energy-today", "bolt", `${kwh} kWh`, "điện hôm nay", damLevel(total).name),
        figure("streak", "shield", `${streak} ngày`, "giữ đập liên tiếp", streak ? "Đang giữ tốt" : "Bắt đầu lại nào"),
      ]),
      running.length
        ? el(
            "ul",
            { class: "plain-list running", id: "running" },
            running.map((w) => el("li", {}, [el("strong", { text: w.object }), el("span", { text: `cho vào đến ${timeOf(w.expiresAt)}` })])),
          )
        : null,
      android ? gateTiles(state, now) : null,
    ];
  }

  function figure(id: string, name: "bolt" | "shield", value: string, label: string, note: string): HTMLElement {
    return el("div", { class: `figure figure-${name}`, id }, [
      icon(name),
      el("strong", { text: value }),
      el("span", { class: "muted", text: label }),
      el("span", { class: "faint", text: note }),
    ]);
  }

  /** Android: the way into every entertainment app. */
  function gateTiles(state: State, now: number): HTMLElement {
    return el("section", { id: "gate" }, [
      el("h2", { text: "Mở qua DopaDam" }),
      el(
        "div",
        { class: "gate-grid" },
        gateApps(kv).map((a) => {
          const running = state.allowWindows.find((w) => w.object === a.name && w.expiresAt > now);
          return el("a", { class: `gate-app${running ? " open" : ""}`, href: running ? openHref(a) : warnHash(a.name), "data-app": a.name }, [
            el("strong", { text: a.name }),
            el("span", { class: "faint", text: running ? `mở được đến ${timeOf(running.expiresAt)}` : "hỏi trước khi mở" }),
          ]);
        }),
      ),
    ]);
  }

  /** Android: which apps the first tab offers. */
  function gateManage(locked: boolean): HTMLElement {
    const own = customApps(kv);
    const name = el("input", { id: "gate-name", type: "text", maxlength: "30", placeholder: "vd: Reddit" });
    const offered = MORE_APPS.filter((a) => !own.some((o) => o.name === a.name));
    const address = el("input", { id: "gate-url", type: "text", inputmode: "url", autocapitalize: "off", placeholder: "vd: reddit.com" });
    return el("section", { class: "card", id: "gate-manage" }, [
      el("h2", { text: "Ứng dụng được canh" }),
      el("p", { class: "muted", text: "Muốn vào ứng dụng nào thì chạm nó ở tab Đập thay vì biểu tượng gốc. DopaDam hỏi một câu rồi mới mở." }),
      el("ul", { class: "plain-list", id: "gate-list" }, [
        ...GATE_APPS.map((a) => el("li", {}, [el("span", { text: a.name }), el("span", { class: "faint", text: "có sẵn" })])),
      ]),
      own.length
        ? el(
            "ul",
            { class: "plain-list", id: "gate-own" },
            own.map((a) =>
              el("li", {}, [
                el("span", { text: a.name }),
                el("button", {
                  class: "btn-quiet small-btn",
                  type: "button",
                  disabled: locked,
                  text: "Gỡ",
                  onclick: (() => {
                    saveCustomApps(kv, own.filter((x) => x.name !== a.name));
                    render();
                  }) as EventListener,
                }),
              ]),
            ),
          )
        : null,
      el("h3", { text: "Thêm ứng dụng" }),
      el(
        "div",
        { class: "chips", id: "gate-offered" },
        offered.map((a) =>
          el("button", {
            class: "btn-secondary",
            type: "button",
            disabled: own.length >= MAX_CUSTOM,
            text: `+ ${a.name}`,
            onclick: (() => {
              error = null;
              saveCustomApps(kv, [...own, a]);
              render();
            }) as EventListener,
          }),
        ),
      ),
      el("p", { class: "muted", text: "Không thấy trong danh sách? Trang web không đọc được các ứng dụng trên máy, nên phải gõ địa chỉ:" }),
        el(
          "form",
          {
            id: "gate-add",
            class: "grid-form",
            onsubmit: ((e: Event) => {
              e.preventDefault();
              const label = name.value.trim();
              const url = parseSiteAddress(address.value);
              if (!label || !url) showError("Cần tên và địa chỉ trang, ví dụ reddit.com.");
              else if ([...GATE_APPS, ...MORE_APPS, ...own].some((a) => a.name.toLowerCase() === label.toLowerCase())) showError(`Đã có ${label} trong danh sách, chạm tên của nó để dùng.`);
              else if (own.length >= MAX_CUSTOM) showError(`Thêm được nhiều nhất ${MAX_CUSTOM} trang.`);
              else {
                error = null;
                drafts.delete("gate-add");
                dirty = drafts.size > 0;
                saveCustomApps(kv, [...own, { name: label, url }]);
                render();
              }
            }) as EventListener,
          },
          [
            el("label", { class: "field" }, ["Tên", name]),
            el("label", { class: "field" }, ["Địa chỉ", address]),
            el("button", { class: "btn-secondary", type: "submit", text: "Thêm" }),
          ],
        ),
    ]);
  }

  /** iPhone: the shortcuts decide which apps are guarded, so this only explains where to set that. */
  function shortcutCard(): HTMLElement {
    return el("section", { class: "card", id: "guarded" }, [
      el("h2", { text: "Ứng dụng được canh" }),
      el("p", { class: "muted", text: "Trên iPhone, ứng dụng nào được canh do lối tắt và tự động hóa quyết định. Thêm hay bớt trong app Phím tắt." }),
      el("a", { class: "btn-secondary", href: `${TAB_HASH.me}/cai-dat-may`, text: "Xem cách cài" }),
    ]);
  }

  function todayCard(state: State, now: number, tz: number): HTMLElement {
    const today = dayKey(now, tz);
    const events = state.events.filter((e) => dayKey(e.shownAt, tz) === today);
    const exits = events.filter((e) => e.decision === "exit").length;
    const budget = budgetView(state, now, tz);
    const used = Math.round(budget.usedMinutes);
    return el("section", { class: "card", id: "today" }, [
      el("h2", { text: "Hôm nay" }),
      el("div", { class: "stats" }, [
        stat(String(events.length), "lần cảnh báo"),
        stat(events.length ? `${Math.round((exits / events.length) * 100)}%` : "–", `chọn Thoát (${exits}/${events.length})`),
        stat(budget.budgetMinutes > 0 ? `${used} / ${budget.budgetMinutes}` : String(used), "phút đã cho vào"),
      ]),
      el("p", { class: "faint", text: `Tính theo số phút đã cho vào: ${android ? "trang web" : "iPhone"} không đo được thời gian dùng thật.` }),
    ]);
  }

  function energyCard(ledger: ReturnType<typeof recordEnergy>): HTMLElement {
    const total = totalEnergy(ledger);
    const level = damLevel(total);
    return el("section", { class: "card", id: "energy" }, [
      el("h2", { text: level.name }),
      el("p", { class: "power", text: `${total} kWh đã phát` }),
      el("progress", { max: "1", value: String(level.progress), "aria-label": "Tiến tới cấp đập kế tiếp" }),
      el("p", { class: "faint", text: level.next ? `Còn ${level.next.from - total} kWh nữa lên ${level.next.name}.` : "Đã đạt cấp cao nhất." }),
    ]);
  }

  function stat(value: string, label: string): HTMLElement {
    return el("div", { class: "stat" }, [el("strong", { text: value }), el("span", { text: label })]);
  }

  function meList(): HTMLElement {
    return el(
      "ul",
      { class: "menu" },
      (Object.keys(ME_TITLES) as MePage[]).map((page) =>
        el("li", {}, [
          el("a", { href: `${TAB_HASH.me}/${page}`, "data-page": page }, [
            icon(page),
            el("span", {}, [el("strong", { text: ME_TITLES[page].title }), el("span", { class: "faint", text: ME_TITLES[page].note })]),
            icon("next"),
          ]),
        ]),
      ),
    );
  }

  function mePage(page: MePage, state: State, locked: boolean): HTMLElement {
    if (page === "can-tro") return settingsCard(state, locked);
    if (page === "cai-dat-may") return android ? androidCard() : installCard();
    if (page === "nhat-ky") {
      return el("section", { class: "card", id: "log" }, [
        el("p", { class: "muted", text: "Xóa danh sách các lần cảnh báo và số phút đã cho vào. Bị khóa khi đang học. Số điện đã phát vẫn giữ." }),
        el("button", {
          id: "clear-log",
          class: "btn-quiet",
          disabled: locked,
          text: "Xóa nhật ký",
          onclick: (() => void submit((d, n, z, c) => {
              const before = structuredClone(d);
              const res = clearLog(d, c, n, z);
              if (res.ok) carryOver(kv, before, n, z);
              return res;
            }, "Xóa toàn bộ nhật ký cảnh báo và số phút đã cho vào.")) as EventListener,
        }),
      ]);
    }
    return el("section", { class: "card", id: "about" }, [
      el("h2", { text: "DopaDam" }),
      el("p", { text: "Một nhịp dừng trước khi mở ứng dụng giải trí." }),
      el("p", { class: "muted", text: "Nước là cơn muốn lướt, con đập là bạn. Mở ứng dụng thì tường đá rơi xuống chờ bạn quyết định." }),
      el("p", { class: "muted", text: "Mỗi lần Thoát được 1 kWh (tính tối đa 12 lần một ngày), làm việc khác 2 kWh, mỗi 25 phút tập trung 3 kWh. Điện nâng cấp con đập." }),
      el("p", { class: "faint", text: "Dữ liệu chỉ nằm trên máy này." }),
    ]);
  }

  function androidCard(): HTMLElement {
    return el("section", { class: "card", id: "install" }, [
      el("h2", { text: "Nên dùng app Android" }),
      el("p", { class: "muted", text: "App tự hỏi khi bạn mở thẳng YouTube, TikTok… và cho chọn từ danh sách mọi ứng dụng trên máy. Trang web này không làm được hai việc đó." }),
      el("a", { class: "btn-primary", id: "apk-link", href: APK_URL, text: "Tải app Android" }),
      el("h3", { text: "Nếu vẫn dùng bản web" }),
      canInstall()
        ? el("button", {
            class: "btn-secondary",
            id: "install-button",
            text: "Đưa DopaDam ra màn hình chính",
            onclick: (() => void install().then(render)) as EventListener,
          })
        : null,
      el("ol", { class: "steps" }, [
        isInstalled()
          ? el("li", { text: "Đã đưa DopaDam ra màn hình chính." })
          : el("li", { text: "Mở trang này bằng Chrome, bấm menu ba chấm → Thêm vào màn hình chính." }),
        el("li", { text: "Gỡ biểu tượng YouTube, Facebook, TikTok… khỏi màn hình chính (chỉ gỡ biểu tượng, không gỡ ứng dụng) và đặt DopaDam vào đúng chỗ đó." }),
        el("li", { text: "Nhấn giữ biểu tượng DopaDam để thấy lối tắt YouTube, Facebook, TikTok." }),
      ]),
      el("p", { class: "faint", text: "Dữ liệu chỉ nằm trong trình duyệt trên máy này." }),
    ]);
  }

  function appsCard(state: State, now: number): HTMLElement {
    const counts = new Map<string, { total: number; today: number }>();
    const today = dayKey(now, localTzOffset(now));
    for (const e of state.events) {
      const c = counts.get(e.object) ?? { total: 0, today: 0 };
      c.total++;
      if (dayKey(e.shownAt, localTzOffset(now)) === today) c.today++;
      counts.set(e.object, c);
    }
    const rows = [...counts.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
    return el("section", { class: "card", id: "apps" }, [
      el("h2", { text: "Ứng dụng đã hỏi" }),
      el("p", { class: "muted", text: `Số lần cảnh báo trong ${RETENTION_DAYS} ngày qua.${android ? "" : " Ứng dụng nào được canh do lối tắt trên iPhone quyết định."}` }),
      el(
        "ul",
        { class: "plain-list" },
        rows.length
          ? rows.map(([name, c]) => {
              const win = state.allowWindows.find((w) => w.object === name && w.expiresAt > now);
              return el("li", {}, [
                el("span", {}, [
                  el("strong", { text: name }),
                  win ? el("span", { class: "faint", text: ` · đã cho vào đến ${timeOf(win.expiresAt)}` }) : null,
                ]),
                el("span", { class: "faint", text: `${c.total} lần (hôm nay ${c.today})` }),
              ]);
            })
          : [el("li", { class: "faint", text: android ? "Chưa có ứng dụng nào. Chạm một ứng dụng ở tab Đập để bắt đầu." : "Chưa có ứng dụng nào. Mở một ứng dụng đã cài lối tắt để thấy nó ở đây." })],
      ),
    ]);
  }

  function focusView(state: State, now: number, studying: StudyStatus | null): Node[] {
    const label = el("input", {
      id: "study-label",
      type: "text",
      maxlength: "60",
      placeholder: "Học gì? vd: Ôn Hệ điều hành",
      "aria-label": "Nhãn phiên học",
      value: studyLabel,
      oninput: ((e: Event) => (studyLabel = (e.target as HTMLInputElement).value)) as EventListener,
    });
    const days = WEEKDAYS.map(([d, name]) => el("label", {}, [el("input", { type: "checkbox", value: String(d), checked: d <= 5 }), name]));
    const start = el("input", { id: "rule-start", type: "time", value: "19:30", required: true });
    const end = el("input", { id: "rule-end", type: "time", value: "22:00", required: true });
    const ruleLabel = el("input", { id: "rule-label", type: "text", maxlength: "60" });
    const rules = state.study.rules;

    const clockText = el("p", { class: "focus-clock", id: "focus-clock", text: formatClock(minutes * 60_000) });
    const session = studying ? state.study.manual.find((s) => s.start <= now && now < s.end) : undefined;
    tickFocus = () => {
      if (!studying) return;
      const left = Math.max(0, studying.endsAt! - Date.now());
      if (left === 0) {
        // Over: only this card changes, a form below may be half filled in.
        const { now: t, tz } = clock();
        const s = store.read();
        const next = studyStatus(s, t, tz);
        const card = root.querySelector("#study");
        const fresh = focusView(s, t, next.active && next.endsAt !== null ? next : null)[0];
        card?.replaceWith(fresh);
        return;
      }
      clockText.textContent = formatClock(left);
      dial?.update({ progress: session ? 1 - left / (session.end - session.start) : 0, spinning: true });
    };
    if (studying) tickFocus();
    else dial?.update({ progress: minutes / 90, spinning: false });

    const choices = MANUAL_STUDY_MINUTES.map((m) =>
      el("button", {
        type: "button",
        class: "choice",
        role: "radio",
        "aria-checked": String(m === minutes),
        text: `${m} phút`,
        onclick: (() => {
          minutes = m;
          for (const b of choices) b.setAttribute("aria-checked", String(b.textContent === `${m} phút`));
          clockText.textContent = formatClock(m * 60_000);
          dial?.update({ progress: m / 90, spinning: false });
        }) as EventListener,
      }),
    );

    return [
      el("section", { class: "card focus", id: "study" }, [
        el("div", { class: "dial" }, [dialCanvas]),
        clockText,
        el("p", {
          id: "study-status",
          class: "muted center",
          text: studying
            ? `Đang học: ${studying.label} (${SOURCE_TEXT[studying.source ?? ""] ?? "đang bật"}), đến ${timeOf(studying.endsAt!)}.`
            : "Hiện không trong giờ học.",
        }),
        studying
          ? el("button", {
              id: "study-stop",
              class: "btn-quiet",
              type: "button",
              text: "Kết thúc sớm",
              onclick: (() =>
                void submit(
                  (d, n, z, c) => stopStudy(d, c, n, z),
                  "Kết thúc giờ học ngay bây giờ: cảnh báo trở về mức bình thường và cài đặt được mở khóa.",
                )) as EventListener,
            })
          : el("div", { class: "grid-form" }, [
              el("div", { class: "choices", id: "study-buttons", role: "radiogroup", "aria-label": "Thời lượng" }, choices),
              label,
              el("button", {
                id: "study-start",
                class: "btn-primary",
                type: "button",
                text: "Bắt đầu tập trung",
                onclick: (() => {
                  const text = studyLabel.trim() || null;
                  void submit((d, n, z) => startStudy(d, minutes, text, n, z), `Bật phiên học ${minutes} phút.`);
                }) as EventListener,
              }),
            ]),
        el("p", { class: "faint center", text: "Trong giờ học, nút Vào khóa lâu hơn và không nới được cài đặt. Mỗi 25 phút phát 3 kWh." }),
      ]),
      el("section", { class: "card", id: "weekly" }, [
        el("h2", { text: "Lịch học cố định" }),
      el(
        "ul",
        { class: "plain-list", id: "study-rules" },
        rules.length
          ? rules.map((rule: StudyRule) =>
              el("li", {}, [
                el("span", {}, [el("strong", { text: `${formatStudyDays(rule.days)} · ${rule.start}–${rule.end}` }), rule.label ? ` · ${rule.label}` : ""]),
                el("button", {
                  class: "btn-quiet small-btn",
                  type: "button",
                  text: "Xóa",
                  onclick: (() =>
                    void submit(
                      (d, n, z, c) => deleteStudyRule(d, rule.id, c, n, z),
                      `Xóa khung giờ học ${formatStudyDays(rule.days)} ${rule.start}–${rule.end}.`,
                    )) as EventListener,
                }),
              ]),
            )
          : [el("li", { class: "faint", text: "Chưa có khung giờ nào." })],
      ),
      el(
        "form",
        {
          id: "add-rule",
          class: "grid-form",
          onsubmit: ((e: Event) => {
            e.preventDefault();
            const chosen = days.map((l) => l.querySelector("input")!).filter((i) => i.checked).map((i) => Number(i.value));
            if (!chosen.length || !start.value || !end.value || start.value === end.value) {
              showError("Chọn ít nhất một ngày, và giờ kết thúc khác giờ bắt đầu.");
              return;
            }
            const rule: StudyRule = { id: "", days: chosen, start: start.value, end: end.value, label: ruleLabel.value.trim() || null, exceptions: [] };
            void submit((d, n, z, c) => setStudyRule(d, rule, c, n, z), "Thêm khung giờ học.", "add-rule");
          }) as EventListener,
        },
        [
          el("fieldset", { class: "weekdays" }, [el("legend", { text: "Ngày trong tuần" }), ...days]),
          el("div", { class: "two" }, [el("label", { class: "field" }, ["Từ", start]), el("label", { class: "field" }, ["Đến", end])]),
          el("label", { class: "field" }, ["Nhãn (không bắt buộc)", ruleLabel]),
          el("button", { class: "btn-primary", type: "submit", text: "Thêm khung giờ" }),
          el("p", { class: "faint", text: "Giờ kết thúc sớm hơn giờ bắt đầu nghĩa là khung kéo qua nửa đêm." }),
        ],
      ),
    ]),
    ];
  }

  function progressCard(state: State, now: number, tz: number): HTMLElement {
    const p = weeklyProgress(state.events, now, tz);
    const verdict = {
      better: "Tốt hơn tuần trước",
      worse: "Chưa tốt bằng tuần trước",
      same: "Gần như tuần trước",
      "not-enough-data": "Cần ít nhất 5 lần cảnh báo mỗi tuần để so sánh",
    }[p.leaveRate];
    const anyStudy = p.thisWeek.studyOpens + p.lastWeek.studyOpens > 0;
    return el("section", { class: "card", id: "progress" }, [
      el("h2", { text: "Tiến bộ tuần này" }),
      el("p", { text: `Tỉ lệ rời đi: ${pct(p.thisWeek.leaveRate)} (tuần trước ${pct(p.lastWeek.leaveRate)})` }),
      el("p", { class: "muted", text: verdict }),
      anyStudy
        ? el("p", { class: "muted", text: `Mở giải trí trong giờ học: ${p.thisWeek.studyOpens} lần (tuần trước ${p.lastWeek.studyOpens})` })
        : null,
    ]);
  }

  /** The data of the heat map, the suggested window and the running ones. */
  function risk(state: State, now: number, tz: number) {
    const heatmap = riskHeatmap(state.events, now, tz, RETENTION_DAYS);
    return { heatmap, windows: state.riskWindows, suggestion: suggestRiskWindow(heatmap, state.riskWindows) };
  }

  function heatCard(state: State, now: number, tz: number): HTMLElement {
    const { heatmap } = risk(state, now, tz);
    const max = Math.max(0, ...heatmap.flat().map((c) => c.opens));
    const cells: Node[] = [el("span")];
    for (let h = 0; h < 24; h += 3) cells.push(el("span", { class: "heat-hour", text: String(h), "aria-hidden": "true" }));
    heatmap.forEach((row, r) => {
      cells.push(el("span", { class: "heat-row", text: RISK_ROW_LABELS[r], "aria-hidden": "true" }));
      row.forEach((cell, hour) => {
        const label = describeHeatCell(r, hour, cell);
        cells.push(el("div", { class: "heat-cell", role: "img", "data-shade": heatShade(cell.opens, max), title: label, "aria-label": label }));
      });
    });
    return el("section", { class: "card", id: "risk" }, [
      el("h2", { text: "Giờ nguy cơ" }),
      el("p", { class: "muted", text: RISK_SUBTITLE }),
      el("div", { class: "heatmap", id: "heatmap", role: "group", "aria-label": "Số lần cảnh báo theo thứ và giờ" }, cells),
      el("a", { class: "btn-link", href: TAB_HASH.guard, text: "Đặt khung giờ canh chặt hơn" }),
    ]);
  }

  function riskCard(state: State, now: number, tz: number, locked: boolean): HTMLElement {
    const { windows, suggestion } = risk(state, now, tz);
    const full = windows.length >= MAX_RISK_WINDOWS;
    return el("section", { class: "card", id: "risk-windows" }, [
      el("h2", { text: "Giờ nguy cơ" }),
      el("p", { class: "muted", text: "Trong khung đang bật, nút Vào khóa lâu hơn một cấp." }),
      el("p", {
        id: "risk-suggestion-text",
        text: suggestion
          ? describeSuggestion(suggestion) + (full ? ` Đã đủ ${MAX_RISK_WINDOWS} khung, gỡ bớt một khung để thêm.` : "")
          : RISK_NONE,
      }),
      suggestion
        ? el("button", {
            id: "risk-add",
            class: "btn-secondary",
            type: "button",
            disabled: full,
            text: "Tăng cản trở trong khung này",
            onclick: (() => {
              const next: RiskWindow = { id: crypto.randomUUID(), days: suggestion.days, start: suggestion.start, end: suggestion.end };
              void submit((d, n, z, c) => setRiskWindows(d, [...windows, next], c, n, z), "Thêm khung giờ nguy cơ.");
            }) as EventListener,
          })
        : null,
      el("h3", { text: "Khung đang bật" }),
      el(
        "ul",
        { class: "plain-list", id: "risk-list" },
        windows.length
          ? windows.map((w) =>
              el("li", {}, [
                el("span", { text: describeRiskWindow(w) }),
                el("button", {
                  class: "btn-quiet small-btn",
                  type: "button",
                  disabled: locked,
                  text: "Gỡ",
                  onclick: (() =>
                    void submit(
                      (d, n, z, c) =>
                        setRiskWindows(
                          d,
                          windows.filter((x) => x.id !== w.id),
                          c,
                          n,
                          z,
                        ),
                      describeRemoval(w),
                    )) as EventListener,
                }),
              ]),
            )
          : [el("li", { class: "faint", text: "Chưa có khung nào." })],
      ),
    ]);
  }

  function settingsCard(state: State, locked: boolean): HTMLElement {
    const s = currentSettings(state);
    const locks = s.lockSeconds.map((v, i) =>
      el("input", { type: "number", inputmode: "numeric", min: "0", max: "300", value: String(v), "data-level": String(i), disabled: locked }),
    );
    const budget = el("input", { id: "budget-input", type: "number", inputmode: "numeric", min: "0", max: "1440", value: String(s.budgetMinutes), disabled: locked });
    const normal = el("input", { id: "options-normal", type: "text", inputmode: "numeric", value: s.allowOptionsNormal.join(", "), disabled: locked });
    const restricted = el("input", { id: "options-restricted", type: "text", inputmode: "numeric", value: s.allowOptionsRestricted.join(", "), disabled: locked });
    const names = ["Cấp 0 · lần đầu trong giờ", "Cấp 1 · lần 2–3", "Cấp 2 · từ lần 4", "Cấp 3 · đang học hoặc vượt ngân sách"];
    return el("section", { class: "card", id: "friction" }, [
      el("h2", { text: "Mức cản trở" }),
      el("p", { class: "muted", text: "Số giây khóa nút Vào ở mỗi cấp, ngân sách mỗi ngày và các lựa chọn số phút. Tăng thì áp dụng ngay, giảm thì cần xác nhận." }),
      el(
        "form",
        {
          class: "grid-form",
          onsubmit: ((e: Event) => {
            e.preventDefault();
            const normalOptions = parseOptions(normal.value);
            const restrictedOptions = parseOptions(restricted.value);
            if (!normalOptions || !restrictedOptions) {
              showError("Các lựa chọn số phút là những số nguyên, cách nhau bằng dấu phẩy.");
              return;
            }
            const input = {
              lockSeconds: locks.map((i) => Number(i.value)),
              budgetMinutes: Number(budget.value),
              allowOptionsNormal: normalOptions,
              allowOptionsRestricted: restrictedOptions,
            };
            void submit((d, n, z, c) => applySettings(d, input, c, n, z), "Giảm thời gian khóa nút Vào, nới ngân sách giải trí hoặc cho vào lâu hơn.");
          }) as EventListener,
        },
        [
          ...locks.map((input, i) => el("label", { class: "field" }, [names[i], input])),
          el("label", { class: "field" }, ["Ngân sách mỗi ngày (phút, 0 = tắt)", budget]),
          el("label", { class: "field" }, ["Số phút được chọn khi Vào (cấp 0 đến 2), vd: 5, 15, 30", normal]),
          el("label", { class: "field" }, ["Số phút được chọn khi Vào (cấp 3), vd: 5, 10", restricted]),
          el("button", { class: "btn-primary", type: "submit", disabled: locked, text: "Lưu" }),
        ],
      ),
    ]);
  }

  function installCard(): HTMLElement {
    const url = baseUrl(location.href);
    return el("section", { class: "card", id: "install" }, [
      el("h2", { text: "Cài trên iPhone" }),
      el("p", { class: "muted" }, ["Dán địa chỉ này vào bước \"Mở URL\" của lối tắt DopaDam Cổng, rồi nối thêm ", el("code", { text: "#/warn?app=" }), " và tên ứng dụng:"]),
      el("p", {}, [el("code", { id: "base-url", text: url })]),
      el("button", {
        class: "btn-secondary",
        id: "copy-url",
        text: "Sao chép địa chỉ",
        onclick: (async (e: MouseEvent) => {
          const button = e.currentTarget as HTMLButtonElement;
          try {
            await navigator.clipboard.writeText(url);
            button.textContent = "Đã sao chép";
          } catch {
            button.textContent = "Không sao chép được, hãy chọn và chép tay";
          }
        }) as unknown as EventListener,
      }),
      el("p", { class: "muted" }, ["Các bước tạo ba lối tắt và tự động hóa nằm trong tệp ", el("strong", { text: GUIDE_FILE }), "."]),
      el("p", { class: "faint", text: "Dữ liệu chỉ nằm trong Safari trên máy này. Safari có thể dọn dữ liệu của trang web lâu ngày không được mở." }),
    ]);
  }

  // Keep the page current (study countdown, windows) without disturbing someone who is typing or confirming.
  const refresh = () => {
    const active = document.activeElement;
    const typing = active instanceof HTMLInputElement || active instanceof HTMLSelectElement;
    if (!modalOpen && !typing && !dirty && document.visibilityState === "visible") render();
  };
  const timer = setInterval(refresh, 30_000);
  const second = setInterval(() => {
    if (document.visibilityState === "visible") tickFocus();
  }, 1000);
  const onVisible = () => {
    if (document.visibilityState === "visible" && !modalOpen && !dirty) render();
  };
  document.addEventListener("visibilitychange", onVisible);

  dial = mountDial(dialCanvas, { progress: 0, spinning: false });
  const shown = () => root.querySelector("main.page");
  render();
  shown()?.classList.add("enter-view");
  return {
    navigate() {
      const from = route;
      asking?.abort();
      dirty = false;
      drafts.clear();
      swipe.reset();
      route = parseTab(location.hash);
      error = null;
      const kind: NavKind | null =
        from.tab !== route.tab ? "tab" : from.page === route.page ? null : from.page === null ? "push" : route.page === null ? "pop" : "tab";
      if (kind === "push") fromList = true;
      else if (route.page === null) fromList = false;
      const update = () => {
        if (gone) return;
        render();
        window.scrollTo(0, 0);
      };
      if (kind === null || dragged) {
        dragged = false;
        update();
      } else transition(kind, update, shown);
    },
    unmount() {
      gone = true;
      asking?.abort();
      root.removeEventListener("input", onInput);
      swipe.destroy();
      clearInterval(timer);
      clearInterval(second);
      document.removeEventListener("visibilitychange", onVisible);
      scene?.destroy();
      dial?.destroy();
    },
  };
}
