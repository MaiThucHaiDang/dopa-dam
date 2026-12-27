// Options page: study mode, domain tags, allowed links, friction settings, protection and log.
import {
  MANUAL_STUDY_MINUTES,
  TAGS,
  TAG_LABELS,
  describeAllowEntry,
  formatLocalDate,
  MAX_RISK_WINDOWS,
  formatStudyDays,
  shortDate,
  type RiskWindow,
  type AllowEntry,
  type StudyRule,
  type Tag,
} from "../core";
import { ERROR_TEXT, sendRequest, type OptionsView, type Request, type SimpleResponse } from "../shared/messages";
import {
  RISK_AGENT_NOTE,
  RISK_NONE,
  RISK_ROW_LABELS,
  RISK_SUBTITLE,
  describeHeatCell,
  describeRemoval,
  describeRiskWindow,
  describeSuggestion,
  heatShade,
} from "../shared/riskText";
import { FX_KEY, fxPrefs, type FxPrefs } from "../shared/visit";
import { confirmWeakening } from "./confirm";
import { byId, el, show } from "./dom";

let view: OptionsView | null = null;

function showError(text: string | null): void {
  const box = byId("error");
  box.textContent = text ?? "";
  show(box, Boolean(text));
}

async function refresh(): Promise<void> {
  view = await sendRequest<OptionsView>({ type: "options:get" });
  render(view);
}

/** Sends a change; when it weakens protection, runs the confirmation and sends it again. */
async function submit(build: (confirmed: boolean) => Request, action: string): Promise<boolean> {
  showError(null);
  let res = await sendRequest<SimpleResponse>(build(false));
  if (!res.ok && res.error === "needs-confirm") {
    if (!(await confirmWeakening(action))) {
      await refresh();
      return false;
    }
    res = await sendRequest<SimpleResponse>(build(true));
  }
  if (!res.ok) showError(ERROR_TEXT[res.error]);
  await refresh();
  return res.ok;
}

function tagSelect(selected: Tag, disabled: boolean, label: string): HTMLSelectElement {
  return el(
    "select",
    { disabled, "aria-label": label },
    TAGS.map((t) => el("option", { value: t, text: TAG_LABELS[t], selected: t === selected })),
  );
}

function setDomain(pattern: string, tag: Tag | null): Promise<boolean> {
  const action = tag
    ? `Đổi ${pattern} sang tag ${TAG_LABELS[tag]}.`
    : `Gỡ ${pattern} khỏi danh sách: trang này sẽ không bị chặn nữa.`;
  return submit((confirmed) => ({ type: "options:setDomainRule", pattern, tag, confirmed }), action);
}

function timeOf(ms: number): string {
  return new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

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

/** Today's local date "YYYY-MM-DD". */
function today(): string {
  const now = Date.now();
  return formatLocalDate(now - new Date(now).getTimezoneOffset() * 60_000);
}

function renderStudy(v: OptionsView): void {
  const studying = v.study.active && v.study.endsAt !== null;
  byId("study-status").textContent = studying
    ? `Đang học: ${v.study.label} (${SOURCE_TEXT[v.study.source ?? ""] ?? "đang bật"}), đến ${timeOf(v.study.endsAt!)}.`
    : "Hiện không trong giờ học.";
  show(byId("study-stop"), studying);

  const date = today();
  byId("study-rules").replaceChildren(
    ...(v.studyRules.length
      ? v.studyRules.map((rule: StudyRule) => {
          const upcoming = rule.exceptions.filter((d) => d >= date);
          const picker = el("input", { type: "date", min: date, "aria-label": "Ngày bỏ qua" });
          return el("tr", {}, [
            el("td", {}, [
              el("strong", { text: `${formatStudyDays(rule.days)} · ${rule.start}–${rule.end}` }),
              rule.label ? ` · ${rule.label}` : "",
              upcoming.length ? el("div", { class: "faint", text: `Bỏ qua: ${upcoming.map(shortDate).join(", ")}` }) : null,
            ]),
            el("td", {}, [
              el("div", { class: "rule-actions" }, [
                picker,
                el("button", {
                  class: "btn-quiet small-btn",
                  type: "button",
                  text: "Bỏ qua ngày này",
                  onclick: (() => {
                    if (!picker.value) {
                      showError("Chọn ngày muốn bỏ qua.");
                      return;
                    }
                    const next = { ...rule, exceptions: [...rule.exceptions, picker.value] };
                    void submit(
                      (confirmed) => ({ type: "study:setRule", rule: next, confirmed }),
                      `Bỏ qua khung giờ học ngày ${shortDate(picker.value)}.`,
                    );
                  }) as EventListener,
                }),
                el("button", {
                  class: "btn-quiet small-btn",
                  type: "button",
                  text: "Xóa",
                  onclick: (() =>
                    void submit(
                      (confirmed) => ({ type: "study:deleteRule", id: rule.id, confirmed }),
                      `Xóa khung giờ học ${formatStudyDays(rule.days)} ${rule.start}–${rule.end}.`,
                    )) as EventListener,
                }),
              ]),
            ]),
          ]);
        })
      : [el("tr", {}, [el("td", { class: "faint", text: "Chưa có khung giờ nào." })])]),
  );
}

/** Replaces the whole list of risk windows; removing or shortening one goes through the 60-second confirmation. */
function setRiskWindows(windows: RiskWindow[], action: string): Promise<boolean> {
  return submit((confirmed) => ({ type: "options:setRiskWindows", windows, confirmed }), action);
}

function renderRisk(v: OptionsView): void {
  const connected = v.agent.connected;
  const note = byId("risk-agent");
  note.textContent = RISK_AGENT_NOTE;
  show(note, connected);
  show(byId("risk-body"), !connected);
  if (connected) return;

  byId("risk-subtitle").textContent = RISK_SUBTITLE;
  const { windows, heatmap, suggestion } = v.risk;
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
  byId("heatmap").replaceChildren(...cells);

  const full = windows.length >= MAX_RISK_WINDOWS;
  byId("risk-suggestion-text").textContent = suggestion
    ? describeSuggestion(suggestion) + (full ? ` Đã đủ ${MAX_RISK_WINDOWS} khung, gỡ bớt một khung để thêm.` : "")
    : RISK_NONE;
  const add = byId<HTMLButtonElement>("risk-add");
  show(add, suggestion !== null);
  add.disabled = full;
  add.onclick = () => {
    if (!suggestion || full) return;
    const next: RiskWindow = { id: crypto.randomUUID(), days: suggestion.days, start: suggestion.start, end: suggestion.end };
    void setRiskWindows([...windows, next], "Thêm khung giờ nguy cơ.");
  };

  byId("risk-list").replaceChildren(
    ...(windows.length
      ? windows.map((w) =>
          el("li", {}, [
            el("span", { text: describeRiskWindow(w) }),
            el("button", {
              class: "btn-quiet small-btn",
              type: "button",
              disabled: v.study.active,
              text: "Gỡ",
              onclick: (() =>
                void setRiskWindows(
                  windows.filter((x) => x !== w),
                  describeRemoval(w),
                )) as EventListener,
            }),
          ]),
        )
      : [el("li", { class: "faint", text: "Chưa có khung nào." })]),
  );
}

function render(v: OptionsView): void {
  renderStudy(v);
  renderRisk(v);
  const locked = v.study.active;
  byId("status-line").textContent = v.protectionEnabled ? "Bảo vệ đang bật" : "Bảo vệ đang TẮT";

  const lock = byId("study-lock");
  if (locked && v.study.endsAt !== null) {
    lock.textContent = `Đang trong phiên học "${v.study.label}" đến ${timeOf(v.study.endsAt)}: tag và mức cản trở bị khóa. Vẫn thêm được link học.`;
  }
  show(lock, locked);

  const agentLine = byId("agent-line");
  if (v.agent.incompatible) {
    agentLine.textContent = `Agent DopaDam (bản ${v.agent.agentVersion ?? "?"}) không cùng phiên bản với extension. Hãy build lại cả hai.`;
  } else if (v.agent.connected) {
    agentLine.textContent = "Đã nối với agent DopaDam trên máy: cấu hình và bộ đếm dùng chung với agent.";
  }
  show(agentLine, v.agent.connected || v.agent.incompatible);

  const existing = new Set(v.domainRules.map((r) => r.pattern));
  byId("suggestions").replaceChildren(
    ...v.suggestions
      .filter((s) => !existing.has(s))
      .map((s) =>
        el("button", {
          class: "btn-secondary",
          type: "button",
          disabled: locked,
          text: `+ ${s}`,
          onclick: (() => void setDomain(s, "entertainment")) as EventListener,
        }),
      ),
  );

  byId("domain-list").replaceChildren(
    ...v.domainRules.map((rule) => {
      const select = tagSelect(rule.tag, locked, `Tag của ${rule.pattern}`);
      select.addEventListener("change", () => void setDomain(rule.pattern, select.value as Tag));
      return el("tr", {}, [
        // Break opportunities after the dots, so long domains wrap between labels, not inside them.
        el("td", { class: "domain-cell" }, rule.pattern.split(".").flatMap((label, i) => (i ? [".", el("wbr"), label] : [label]))),
        el("td", {}, [select]),
        el("td", { class: "action-cell" }, [
          el("button", {
            class: "btn-quiet small-btn",
            disabled: locked,
            text: "Gỡ",
            onclick: (() => void setDomain(rule.pattern, null)) as EventListener,
          }),
        ]),
      ]);
    }),
  );

  byId("allow-list").replaceChildren(
    ...(v.allowUrls.length
      ? v.allowUrls.map((entry: AllowEntry) =>
          el("li", {}, [
            el("span", { text: describeAllowEntry(entry) }),
            el("button", {
              class: "btn-quiet small-btn",
              text: "Gỡ",
              onclick: (() =>
                void submit(() => ({ type: "options:removeAllowUrl", entry }), "Gỡ link được phép.")) as EventListener,
            }),
          ]),
        )
      : [el("li", { class: "faint", text: "Chưa có link nào." })]),
  );

  const lockInputs = document.querySelectorAll<HTMLInputElement>("#friction input[data-level]");
  lockInputs.forEach((input) => {
    input.value = String(v.settings.lockSeconds[Number(input.dataset.level)]);
    input.disabled = locked;
  });
  const budget = byId<HTMLInputElement>("budget-input");
  budget.value = String(v.settings.budgetMinutes);
  budget.disabled = locked;
  (byId("friction").querySelector("button") as HTMLButtonElement).disabled = locked;

  const toggle = byId<HTMLButtonElement>("toggle-protection");
  toggle.textContent = v.protectionEnabled ? "Tắt bảo vệ" : "Bật lại bảo vệ";
  toggle.disabled = locked && v.protectionEnabled;
}

// ---- Static controls -------------------------------------------------------

/** One section per view; the address names the view ("options.html#study"). */
function showView(): void {
  const views = [...document.querySelectorAll<HTMLElement>(".view")];
  const wanted = location.hash.slice(1);
  const name = views.some((v) => v.dataset.view === wanted) ? wanted : views[0].dataset.view!;
  for (const v of views) {
    v.classList.toggle("current", v.dataset.view === name);
    v.classList.add("enter-view");
  }
  for (const link of document.querySelectorAll<HTMLElement>("[data-nav]")) {
    if (link.dataset.nav === name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", showView);
showView();

// Display choices only, nothing that weakens protection: stored straight from this page.
void chrome.storage.local.get(FX_KEY).then((stored) => {
  const prefs = fxPrefs(stored[FX_KEY]);
  document.documentElement.classList.toggle("calm", !prefs.motion);
  for (const box of document.querySelectorAll<HTMLInputElement>("[data-fx]")) {
    const key = box.dataset.fx as keyof FxPrefs;
    box.checked = prefs[key];
    box.addEventListener("change", () => {
      prefs[key] = box.checked;
      document.documentElement.classList.toggle("calm", !prefs.motion);
      void chrome.storage.local.set({ [FX_KEY]: prefs });
    });
  }
});

byId("study-buttons").replaceChildren(
  ...MANUAL_STUDY_MINUTES.map((m) =>
    el("button", {
      class: "btn-primary",
      type: "button",
      text: `Học ${m} phút`,
      onclick: (async () => {
        const input = byId<HTMLInputElement>("study-label");
        const label = input.value.trim() || null;
        if (await submit(() => ({ type: "study:start", minutes: m, label }), `Bật phiên học ${m} phút.`)) input.value = "";
      }) as EventListener,
    }),
  ),
);
byId("study-start").addEventListener("submit", (e) => e.preventDefault());

byId("study-stop").addEventListener("click", () => {
  void submit(
    (confirmed) => ({ type: "study:stop", confirmed }),
    "Kết thúc giờ học ngay bây giờ: cảnh báo trở về mức bình thường và cài đặt được mở khóa.",
  );
});

byId("rule-days").append(
  ...WEEKDAYS.map(([d, name]) =>
    el("label", {}, [el("input", { type: "checkbox", value: String(d), checked: d <= 5 }), name]),
  ),
);

byId("add-rule").addEventListener("submit", async (e) => {
  e.preventDefault();
  const days = Array.from(document.querySelectorAll<HTMLInputElement>("#rule-days input:checked")).map((i) => Number(i.value));
  const start = byId<HTMLInputElement>("rule-start").value;
  const end = byId<HTMLInputElement>("rule-end").value;
  const labelInput = byId<HTMLInputElement>("rule-label");
  if (!days.length || !start || !end || start === end) {
    showError("Chọn ít nhất một ngày, và giờ kết thúc khác giờ bắt đầu.");
    return;
  }
  const rule: StudyRule = { id: "", days, start, end, label: labelInput.value.trim() || null, exceptions: [] };
  if (await submit((confirmed) => ({ type: "study:setRule", rule, confirmed }), "Thêm khung giờ học.")) labelInput.value = "";
});

byId("domain-tag").replaceChildren(
  ...TAGS.map((t) => el("option", { value: t, text: TAG_LABELS[t], selected: t === "entertainment" })),
);

byId("add-domain").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = byId<HTMLInputElement>("domain-input");
  const tag = byId<HTMLSelectElement>("domain-tag").value as Tag;
  if (await setDomain(input.value, tag)) input.value = "";
});

byId("add-allow").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = byId<HTMLInputElement>("allow-input");
  const text = input.value;
  const ok = await submit(
    (confirmed) => ({ type: "options:addAllowUrl", text, confirmed }),
    "Thêm link được phép: mở link này sẽ không hiện cảnh báo.",
  );
  if (ok) input.value = "";
});

byId("friction").addEventListener("submit", (e) => {
  e.preventDefault();
  const lockSeconds = Array.from(document.querySelectorAll<HTMLInputElement>("#friction input[data-level]"))
    .sort((a, b) => Number(a.dataset.level) - Number(b.dataset.level))
    .map((input) => Number(input.value));
  const budgetMinutes = Number(byId<HTMLInputElement>("budget-input").value);
  void submit(
    (confirmed) => ({ type: "options:setFriction", lockSeconds, budgetMinutes, confirmed }),
    "Giảm thời gian khóa nút Vào hoặc nới ngân sách giải trí.",
  );
});

byId("toggle-protection").addEventListener("click", () => {
  const enabled = !(view?.protectionEnabled ?? true);
  void submit(
    (confirmed) => ({ type: "options:setProtection", enabled, confirmed }),
    "Tắt bảo vệ: mọi trang sẽ mở thẳng, không có cảnh báo.",
  );
});

byId("clear-log").addEventListener("click", () => {
  void submit((confirmed) => ({ type: "options:clearLog", confirmed }), "Xóa toàn bộ nhật ký chặn và thời gian dùng.");
});

void refresh();
