// Display rules for the figures of get_dam: rank bar, badges, the seven little reservoirs.
import type { Badge, DamView } from "./api";

export interface RankBar {
  title: string;
  /** 0..1 on the way to the next rank. */
  progress: number;
  note: string;
}

export function rankBar(rank: DamView["rank"], total: number): RankBar {
  const { title, from, nextTitle, nextFrom } = rank;
  if (nextTitle === null || nextFrom === null || nextFrom <= from) {
    return { title, progress: 1, note: "Cấp cao nhất. Cả vùng có điện nhờ bạn." };
  }
  return {
    title,
    progress: Math.max(0, Math.min(1, (total - from) / (nextFrom - from))),
    note: `Còn ${Math.max(0, nextFrom - total)} kWh nữa lên ${nextTitle}`,
  };
}

export const earned = (b: Badge) => b.have >= b.need;
export const badgeProgress = (b: Badge) => (b.need > 0 ? Math.max(0, Math.min(1, b.have / b.need)) : 1);
/** Earned ones first, then the closest to being earned. */
export const sortBadges = (list: readonly Badge[]) => [...list].sort((a, b) => Number(earned(b)) - Number(earned(a)) || badgeProgress(b) - badgeProgress(a));

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export interface Reservoir {
  day: string;
  name: string;
  minutes: number;
  /** Fill 0..1 of the little tank. */
  fill: number;
  over: boolean;
  /** Before the app was first used: nothing to show. */
  before: boolean;
}

export function reservoirs(week: DamView["week"], budgetMinutes: number, firstDay: string): Reservoir[] {
  // Without a budget the fullest day sets the scale.
  const scale = budgetMinutes > 0 ? budgetMinutes : Math.max(1, ...week.map((d) => d.minutes));
  return week.map(({ day, minutes }) => {
    const before = day < firstDay;
    return {
      day,
      name: WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()],
      minutes: Math.round(minutes),
      fill: before ? 0 : Math.max(0.04, Math.min(1, minutes / scale)),
      over: !before && budgetMinutes > 0 && minutes > budgetMinutes,
      before,
    };
  });
}

/** Under the seven reservoirs. */
export function streakLine(dam: Pick<DamView, "budgetMinutes" | "streak" | "bestStreak">): string {
  if (dam.budgetMinutes <= 0) return "Đặt ngân sách mỗi ngày trong Tôi → Mức cản trở để giữ chuỗi ngày.";
  if (dam.streak === 0) return "Hôm nay tràn đập rồi. Mai xây lại.";
  return `Giữ đập ${dam.streak} ngày liền. Dài nhất: ${Math.max(dam.streak, dam.bestStreak)} ngày.`;
}

const LIKELY_FUN = /steam|epic ?games|epicgames|riot|league|valorant|minecraft|roblox|lutris|heroic|tiktok|netflix|youtube|battle\.?net|genshin|gog ?galaxy|bluestacks|ldplayer/i;
const LIKELY_ALSO = /discord|telegram|zalo|messenger|facebook|instagram|spotify|vlc|twitch|reddit/i;

/** How likely a program is a time sink: 2 = ticked in advance, 1 = near the top of the list, 0 = the rest. */
export function likelihood(app: { name: string; exe: string }): 0 | 1 | 2 {
  const text = `${app.name} ${app.exe}`;
  return LIKELY_FUN.test(text) ? 2 : LIKELY_ALSO.test(text) ? 1 : 0;
}
