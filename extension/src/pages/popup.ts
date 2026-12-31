import { MANUAL_STUDY_MINUTES } from "../core";
import { countdownText } from "../shared/lines";
import { FX_KEY, fxPrefs } from "../shared/visit";
import { ERROR_TEXT, sendRequest, type PopupView, type SimpleResponse } from "../shared/messages";
import { waterLevel } from "../ui/dam/energy";
import { mountScene } from "../ui/dam/scene";
import { byId, el, minutesUntil, show } from "./dom";

const scene = mountScene(byId<HTMLCanvasElement>("scene"), { level: 0, energy: 0, active: false });

async function main(): Promise<void> {
  const v = await sendRequest<PopupView>({ type: "popup:get" });
  byId("protection").textContent = v.protectionEnabled ? "" : "Bảo vệ đang tắt";
  show(byId("protection"), !v.protectionEnabled);
  byId("warnings").textContent = String(v.warningsToday);
  byId("exits").textContent = String(v.exitsToday);
  const used = Math.round(v.budget.usedMinutes);
  byId("budget").textContent = String(used);
  byId("budget-note").textContent = v.budget.budgetMinutes > 0 ? `trong ${v.budget.budgetMinutes} phút hôm nay` : "phút giải trí hôm nay";
  const studying = v.study.active && v.study.endsAt !== null;
  if (studying) {
    byId("study").textContent = `Đang học: ${v.study.label}, còn ${minutesUntil(v.study.endsAt!)} phút`;
  }
  show(byId("study"), studying);
  show(byId("study-start"), !studying);
  show(byId("study-stop"), studying);
  scene.update({ level: waterLevel(v.budget.usedMinutes, v.budget.budgetMinutes), energy: v.exitsToday, active: studying });
  renderProgress(v);
  renderVisits(v.visits);
  show(byId("dam-figures"), !!v.dam);
  if (v.dam) {
    byId("energy").textContent = `${v.dam.energyToday} kWh`;
    byId("rank").textContent = v.dam.rank;
    byId("streak").textContent = `${v.dam.streak} ngày`;
  }
  byId("agent").textContent = v.agent.connected ? "Đã nối với DopaDam trên máy" : "Chạy riêng trong trình duyệt";
}

let visitClock: ReturnType<typeof setInterval> | undefined;

function renderVisits(visits: PopupView["visits"]): void {
  clearInterval(visitClock);
  const rows = visits.map((w) => {
    const left = el("b");
    const row = el("li", {}, [
      el("span", { text: w.object }),
      left,
      el("button", {
        class: "btn-secondary",
        type: "button",
        text: "Đóng",
        "aria-label": `Đóng đập cho ${w.object}`,
        onclick: (async () => {
          await sendRequest<SimpleResponse>({ type: "visit:close", object: w.object });
          await main();
        }) as EventListener,
      }),
    ]);
    return { row, left, until: w.expiresAt };
  });
  byId("visit-list").replaceChildren(...rows.map((r) => r.row));
  show(byId("visits"), rows.length > 0);
  if (!rows.length) return;
  const tick = () => {
    rows.forEach((r) => (r.left.textContent = countdownText(r.until - Date.now())));
    if (!rows.some((r) => r.until <= Date.now())) return;
    // The background needs a moment to end it.
    clearInterval(visitClock);
    setTimeout(() => void main(), 1500);
  };
  visitClock = setInterval(tick, 500);
  tick();
}

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

function renderProgress(v: PopupView): void {
  const p = v.progress;
  show(byId("progress"), !!p);
  if (!p) return;
  byId("progress-rate").textContent = `Tỉ lệ rời đi: ${pct(p.thisWeek.leaveRate)} (tuần trước ${pct(p.lastWeek.leaveRate)})`;
  const verdict = {
    better: "Tốt hơn tuần trước",
    worse: "Chưa tốt bằng tuần trước",
    same: "Gần như tuần trước",
    "not-enough-data": "Cần ít nhất 5 lần bị chặn mỗi tuần để so sánh",
  }[p.leaveRate];
  byId("progress-rate-verdict").textContent = verdict;
  const anyStudy = p.thisWeek.studyOpens + p.lastWeek.studyOpens > 0;
  byId("progress-study").textContent = `Mở giải trí trong giờ học: ${p.thisWeek.studyOpens} lần (tuần trước ${p.lastWeek.studyOpens})`;
  show(byId("progress-study"), anyStudy);
}

async function startStudy(minutes: number): Promise<void> {
  const buttons = byId("study-buttons").querySelectorAll("button");
  // One session per click, also for a double click.
  for (const b of buttons) b.disabled = true;
  const label = byId<HTMLInputElement>("study-label").value.trim() || null;
  const res = await sendRequest<SimpleResponse>({ type: "study:start", minutes, label });
  const error = byId("error");
  error.textContent = res.ok ? "" : ERROR_TEXT[res.error];
  show(error, !res.ok);
  if (res.ok) byId<HTMLInputElement>("study-label").value = "";
  await main();
  for (const b of buttons) b.disabled = false;
}

byId("study-buttons").replaceChildren(
  ...MANUAL_STUDY_MINUTES.map((m) =>
    el("button", { class: "btn-primary", type: "button", text: `Học ${m} phút`, onclick: (() => void startStudy(m)) as EventListener }),
  ),
);
// Sections cross-fade in as the popup opens and as one appears (a display change restarts the animation).
for (const section of document.querySelectorAll("main > *:not(.hero)")) section.classList.add("enter-view");
void chrome.storage.local.get(FX_KEY).then((stored) => {
  document.documentElement.classList.toggle("calm", !fxPrefs(stored[FX_KEY]).motion);
});
// Ending early needs the 60-second confirmation, which does not fit a popup that closes on blur.
byId("study-stop").addEventListener("click", () => void chrome.tabs.create({ url: chrome.runtime.getURL("options.html#study") }));
byId("open-options").addEventListener("click", () => void chrome.runtime.openOptionsPage());
void main();
