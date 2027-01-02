// What Hải Ly says. Strict and a little funny; it teases the habit, never the person.
package com.dang.dopadam.logic

private fun pick(list: List<String>, seed: Int) = list[Math.floorMod(seed, list.size)]

private val FIRST = listOf(
    "Đập đang đóng. Có việc gì thì nói.",
    "Khoan đã. Tay bạn mở, hay bạn mở?",
    "Nước còn trong hồ. Để yên cho nó ở đó nhé.",
    "Kiểm tra định kỳ: bạn vào đây tìm gì?",
    "Trạm gác số 1. Xin trình bày lý do.",
)
private val AGAIN = listOf(
    "Lại là bạn à. Đập nhớ mặt rồi đấy.",
    "Vừa nãy cũng nói vào một chút thôi mà.",
    "Từ lần trước tới giờ, trong đó chưa có gì mới đâu.",
    "Ngón tay này cần được nghỉ phép.",
)
private val MANY = listOf(
    "Lần thứ %d. Tường dày thêm một lớp rồi.",
    "Lần thứ %d trong một giờ. Hải Ly bắt đầu ghi sổ.",
    "Lần thứ %d. Đập không mệt. Bạn mệt chưa?",
    "Lần thứ %d. Uống ngụm nước đi, nước thật ấy.",
)
private val STUDYING = listOf(
    "Đang giờ học. Đập khóa hai lớp.",
    "Bài còn đó, lướt để sau. Hải Ly canh giúp.",
    "Tuabin đang chạy nhờ bạn học. Đừng để mất điện.",
)
private val OVER = listOf(
    "Hồ đầy tới đỉnh rồi. Thêm nữa là tràn.",
    "Ngân sách hôm nay hết. Đập xin phép khó tính.",
)

/** The line on the wall when an app is opened. [count] includes this time. */
fun warningLine(count: Int, studying: Boolean, overBudget: Boolean, seed: Int): String = when {
    studying -> pick(STUDYING, seed)
    overBudget -> pick(OVER, seed)
    count <= 1 -> pick(FIRST, seed)
    count <= 3 -> pick(AGAIN, seed)
    else -> pick(MANY, seed).format(count)
}

private val TIME_UP = listOf(
    "Đã bảo %d phút là %d phút.",
    "%d phút vừa rồi trôi theo dòng nước.",
    "Hết %d phút. Hải Ly đếm từng giây, không sai đâu.",
    "%d phút thôi mà đập đã vỡ. Mai xây dày hơn.",
    "Hết giờ. Xin mời lên bờ.",
    "Còn muốn xem nữa? Đập thì không muốn.",
)

fun timeUpLine(minutes: Int, seed: Int): String = if (minutes <= 0) "Hết giờ. Xin mời lên bờ." else pick(TIME_UP, seed).replace("%d", minutes.toString())

private val MILESTONE = listOf("Nước đang rút.", "Liệu mà thu xếp.", "Xem nốt đi rồi lên bờ.", "Hải Ly đã cầm sẵn chìa khóa.")

/** The banner while an app is open: 10, 5 and 1 minutes left. */
fun milestoneLine(minutesLeft: Int, seed: Int): String = if (minutesLeft <= 1) "Phút cuối. Đập sắp đóng." else pick(MILESTONE, seed)

/** Under the picture on the first tab. [level] is used / budget. */
fun lakeLine(level: Double, studying: Boolean, hasBudget: Boolean): String = when {
    studying -> "Tuabin đang chạy hết công suất."
    !hasBudget -> "Chưa đặt ngân sách nên hồ không có vạch."
    level <= 0.0 -> "Hồ lặng như gương. Giữ thế nhé."
    level < 0.35 -> "Nước thấp, đập nhàn."
    level < 0.7 -> "Nước đang lên. Vẫn trong tầm kiểm soát."
    level < 1.0 -> "Gần tới vạch đỏ rồi đấy."
    else -> "Tràn đập! Hôm nay thế là đủ."
}

/** Minutes left at which a banner drops, for a visit of [total] minutes. */
fun milestonesFor(total: Int): List<Int> = listOf(10, 5, 1).filter { it < total }

/** "12:05", or "1:02:05" from an hour. */
fun countdownText(ms: Long): String {
    val s = ((ms + 999) / 1000).coerceAtLeast(0)
    val h = s / 3600
    val rest = "%02d:%02d".format(s % 3600 / 60, s % 60)
    return if (h > 0) "$h:$rest" else rest.removePrefix("0").let { if (it.startsWith(":")) "0$it" else it }
}

/** In place of Vào once the day's budget is used up. */
const val NO_ENTRY = "Hết giờ giải trí hôm nay. Nút Vào mở lại lúc 4 giờ sáng."
