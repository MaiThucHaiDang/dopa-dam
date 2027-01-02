// What Hải Ly says, ported from the Android app (logic/Lines.kt). Strict and a little funny; it teases the habit,
// never the person.

const pick = (list: readonly string[], seed: number) => list[((seed % list.length) + list.length) % list.length];

export const FIRST = [
  "Đập đang đóng. Có việc gì thì nói.",
  "Khoan đã. Tay bạn mở, hay bạn mở?",
  "Nước còn trong hồ. Để yên cho nó ở đó nhé.",
  "Kiểm tra định kỳ: bạn vào đây tìm gì?",
  "Trạm gác số 1. Xin trình bày lý do.",
];
export const AGAIN = [
  "Lại là bạn à. Đập nhớ mặt rồi đấy.",
  "Vừa nãy cũng nói vào một chút thôi mà.",
  "Từ lần trước tới giờ, trong đó chưa có gì mới đâu.",
  "Ngón tay này cần được nghỉ phép.",
];
export const MANY = [
  "Lần thứ %d. Tường dày thêm một lớp rồi.",
  "Lần thứ %d trong một giờ. Hải Ly bắt đầu ghi sổ.",
  "Lần thứ %d. Đập không mệt. Bạn mệt chưa?",
  "Lần thứ %d. Uống ngụm nước đi, nước thật ấy.",
];
export const STUDYING = [
  "Đang giờ học. Đập khóa hai lớp.",
  "Bài còn đó, lướt để sau. Hải Ly canh giúp.",
  "Tuabin đang chạy nhờ bạn học. Đừng để mất điện.",
];
export const OVER = ["Hồ đầy tới đỉnh rồi. Thêm nữa là tràn.", "Ngân sách hôm nay hết. Đập xin phép khó tính."];

/** In place of Vào once the day's budget is used up. */
export const NO_ENTRY = "Hết giờ giải trí hôm nay. Nút Vào mở lại lúc 4 giờ sáng.";

/** The line on the wall when a site is opened. `count` includes this time. */
export function warningLine(count: number, studying: boolean, overBudget: boolean, seed: number): string {
  if (studying) return pick(STUDYING, seed);
  if (overBudget) return pick(OVER, seed);
  if (count <= 1) return pick(FIRST, seed);
  if (count <= 3) return pick(AGAIN, seed);
  return pick(MANY, seed).replace("%d", String(count));
}

const TIME_UP = [
  "Đã bảo %d phút là %d phút.",
  "%d phút vừa rồi trôi theo dòng nước.",
  "Hết %d phút. Hải Ly đếm từng giây, không sai đâu.",
  "%d phút thôi mà đập đã vỡ. Mai xây dày hơn.",
  "Hết giờ. Xin mời lên bờ.",
  "Còn muốn xem nữa? Đập thì không muốn.",
];

export const timeUpLine = (minutes: number, seed: number): string => pick(TIME_UP, seed).replaceAll("%d", String(minutes));

const MILESTONE = ["Nước đang rút.", "Liệu mà thu xếp.", "Xem nốt đi rồi lên bờ.", "Hải Ly đã cầm sẵn chìa khóa."];

/** The banner while a site is open: 10, 5 and 1 minutes left. */
export const milestoneLine = (minutesLeft: number, seed: number): string =>
  minutesLeft <= 1 ? "Phút cuối. Đập sắp đóng." : pick(MILESTONE, seed);

/** Minutes left at which a banner drops, for a visit of `total` minutes. */
export const milestonesFor = (total: number): number[] => [10, 5, 1].filter((m) => m < total);

/** A milestone that passed longer ago than this is not announced (the page was loaded after it). */
export const MILESTONE_LATE_MS = 5000;

/** The banner to drop now, if any. `announced` collects the ones already shown or too old to show. */
export function dueMilestone(totalMs: number, remainingMs: number, announced: Set<number>): number | null {
  let due: number | null = null;
  for (const m of milestonesFor(Math.ceil(totalMs / 60_000))) {
    if (announced.has(m) || remainingMs > m * 60_000) continue;
    announced.add(m);
    if (remainingMs >= m * 60_000 - MILESTONE_LATE_MS) due = m;
  }
  return due;
}

/** "12:05" or "0:09"; "1:02:05" from an hour. */
export function countdownText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** A stable number from a text, so a reload shows the same line. */
export function seedOf(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) >>> 0;
  return h;
}
