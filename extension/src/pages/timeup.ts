// "Vỡ đập!": the time chosen with Vào is over. Nothing is recorded here; opening the site again meets the wall.
import { seedOf, timeUpLine } from "../shared/lines";
import { ERROR_TEXT, sendRequest, type SimpleResponse, type TimeUpView } from "../shared/messages";
import { drawBeaver } from "../ui/dam/beaver";
import { mountWall } from "../ui/dam/wall";
import { waves } from "../ui/dam/water";
import { byId, show } from "./dom";

const target = location.hash.slice(1);
const canvas = byId<HTMLCanvasElement>("wall");

function guard(): void {
  const beaver = byId<HTMLCanvasElement>("beaver");
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  beaver.width = beaver.height = Math.round(84 * ratio);
  const ctx = beaver.getContext("2d")!;
  ctx.scale(ratio, ratio);
  drawBeaver(ctx, "stern", 0, 0, 0, 84);
}

/** The end of the flood, for people who switched animations off. */
function calmWater(): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  waves(ctx, 0, width, height * 0.56, height, 11, 170, 1, "#17695A", "#6BCBA9");
  waves(ctx, 0, width, height * 0.9, height, 8, 120, 3, "#1F7F6D", "#DDF1E1");
}

async function leave(): Promise<void> {
  await sendRequest<SimpleResponse>({ type: "timeup:leave" });
}

async function main(): Promise<void> {
  guard();
  let host = "";
  try {
    host = new URL(target).hostname.replace(/^www\./, "");
  } catch {
    // Opened without an address: the title stays general.
  }
  byId("title").textContent = `Hết giờ ${host}`.trim();
  const view = await sendRequest<TimeUpView>({ type: "timeup:get", url: target });
  if (view.motion) void mountWall(canvas, { standing: true }).burst();
  else {
    document.documentElement.classList.add("calm");
    calmWater();
  }
  const seed = seedOf(target + Math.floor(Date.now() / 3_600_000));
  byId("line").textContent = view.minutes > 0 ? timeUpLine(view.minutes, seed) : "Hết giờ. Xin mời lên bờ.";
  const { usedMinutes, budgetMinutes } = view.budget;
  const used = Math.round(usedMinutes);
  byId("used").textContent = budgetMinutes > 0 ? `Hôm nay ${used} trong ${budgetMinutes} phút giải trí` : `Hôm nay ${used} phút giải trí`;
  const level = byId("level");
  show(level, budgetMinutes > 0);
  level.classList.toggle("over", usedMinutes >= budgetMinutes);
  level.querySelector("i")!.style.transform = `scaleX(${Math.min(1, usedMinutes / Math.max(1, budgetMinutes))})`;
}

byId("leave").addEventListener("click", () => void leave());
byId("study").addEventListener("click", async () => {
  const res = await sendRequest<SimpleResponse>({ type: "study:start", minutes: 25, label: null });
  if (res.ok) return leave();
  byId("error").textContent = ERROR_TEXT[res.error];
  show(byId("error"), true);
});
document.addEventListener(
  "keydown",
  (e) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    // Enter on the study button presses that button.
    if (e.key === "Enter" && e.target === byId("study")) return;
    e.preventDefault();
    if (!e.repeat) void leave();
  },
  { capture: true },
);
byId("leave").focus();
void main().catch((err) => console.error(err));
