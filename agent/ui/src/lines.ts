// What Hải Ly says. Strict and a little funny; it teases the habit, never the person. Same texts as logic/Lines.kt.

function pick(list: readonly string[], seed: number): string {
  return list[((Math.trunc(seed) % list.length) + list.length) % list.length];
}

const FIRST = [
  "Đập đang đóng. Có việc gì thì nói.",
  "Khoan đã. Tay bạn mở, hay bạn mở?",
  "Nước còn trong hồ. Để yên cho nó ở đó nhé.",
  "Kiểm tra định kỳ: bạn vào đây tìm gì?",
  "Trạm gác số 1. Xin trình bày lý do.",
];
const AGAIN = [
  "Lại là bạn à. Đập nhớ mặt rồi đấy.",
  "Vừa nãy cũng nói vào một chút thôi mà.",
  "Từ lần trước tới giờ, trong đó chưa có gì mới đâu.",
  "Ngón tay này cần được nghỉ phép.",
];
const MANY = [
  "Lần thứ %d. Tường dày thêm một lớp rồi.",
  "Lần thứ %d trong một giờ. Hải Ly bắt đầu ghi sổ.",
  "Lần thứ %d. Đập không mệt. Bạn mệt chưa?",
  "Lần thứ %d. Uống ngụm nước đi, nước thật ấy.",
];
const STUDYING = [
  "Đang giờ học. Đập khóa hai lớp.",
  "Bài còn đó, lướt để sau. Hải Ly canh giúp.",
  "Tuabin đang chạy nhờ bạn học. Đừng để mất điện.",
];
/** In place of Vào once the day's budget is used up. */
export const NO_ENTRY = "Hết giờ giải trí hôm nay. Nút Vào mở lại lúc 4 giờ sáng.";
const OVER = ["Hồ đầy tới đỉnh rồi. Thêm nữa là tràn.", "Ngân sách hôm nay hết. Đập xin phép khó tính."];

/** The line on the wall when an app is opened. `count` includes this time. */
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

export function timeUpLine(minutes: number, seed: number): string {
  return pick(TIME_UP, seed).replaceAll("%d", String(minutes));
}

/** Under the picture on the first page. `level` is used / budget. */
export function lakeLine(level: number, studying: boolean, hasBudget: boolean): string {
  if (studying) return "Tuabin đang chạy hết công suất.";
  if (!hasBudget) return "Chưa đặt ngân sách nên hồ không có vạch.";
  if (level <= 0) return "Hồ lặng như gương. Giữ thế nhé.";
  if (level < 0.35) return "Nước thấp, đập nhàn.";
  if (level < 0.7) return "Nước đang lên. Vẫn trong tầm kiểm soát.";
  if (level < 1) return "Gần tới vạch đỏ rồi đấy.";
  return "Tràn đập! Hôm nay thế là đủ.";
}

/** "12:05", or "1:02:05" from an hour; rounds up so 0:00 means over. */
export function countdownText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (v: number) => String(v).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
