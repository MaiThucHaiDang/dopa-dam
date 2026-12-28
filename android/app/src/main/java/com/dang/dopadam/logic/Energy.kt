// "Điện": what the dam earns when an impulse is stopped. Pure rules; the same numbers as extension/src/ui/dam/energy.ts.
package com.dang.dopadam.logic

import com.dang.dopadam.data.DayStat

/** Exits beyond this many a day earn nothing, so opening an app only to leave it does not pay. */
const val EXITS_COUNTED = 12
const val ALTERNATIVES_COUNTED = 6
const val KWH_EXIT = 1
const val KWH_ALTERNATIVE = 2
const val KWH_STUDY = 3
const val STUDY_BLOCK_MINUTES = 25

fun energyOf(exits: Int, alternatives: Int, studyMinutes: Double): Int =
    exits.coerceAtMost(EXITS_COUNTED) * KWH_EXIT + alternatives.coerceAtMost(ALTERNATIVES_COUNTED) * KWH_ALTERNATIVE + (studyMinutes / STUDY_BLOCK_MINUTES).toInt() * KWH_STUDY

enum class DamRank(val title: String, val from: Int) {
    EARTH("Đập đất", 0),
    STONE("Đập đá", 50),
    CONCRETE("Đập bê tông", 200),
    ARCH("Đập vòm", 500),
    PLANT("Nhà máy thủy điện", 1000),
}

data class RankState(val rank: DamRank, val next: DamRank?, val total: Int) {
    /** 0..1 on the way to the next rank. */
    val progress: Float get() = next?.let { (total - rank.from).toFloat() / (it.from - rank.from) } ?: 1f
    val missing: Int get() = next?.let { it.from - total } ?: 0
}

fun rankOf(total: Int): RankState {
    val rank = DamRank.entries.last { total >= it.from }
    return RankState(rank, DamRank.entries.getOrNull(rank.ordinal + 1), total)
}

/** Energy of the closed days so far, kept because the log itself only goes back 30 days. */
data class EnergyLedger(val total: Int, val lastDay: String)

/**
 * Adds the days after the ledger's last one and before [today]. A day is added once, when it is over; the running
 * day is always counted live on top.
 */
fun closeDays(ledger: EnergyLedger?, days: List<Pair<String, Int>>, today: String): EnergyLedger {
    val last = ledger?.lastDay.orEmpty()
    val fresh = days.filter { (day, _) -> day > last && day < today }
    return EnergyLedger((ledger?.total ?: 0) + fresh.sumOf { it.second }, maxOf(last, fresh.maxOfOrNull { it.first }.orEmpty()))
}

/**
 * Days in a row, up to and including today, on which entertainment stayed within the budget. Only days since the app
 * was first used count; without a budget there is nothing to keep, so the answer is 0. [stats] has a row for every day
 * the log still knows; a streak that fills all of them goes on back to [savedStart], where it was known to begin.
 */
fun damStreak(stats: List<DayStat>, today: String, firstDay: String, budgetMinutes: Int, savedStart: String? = null): Int {
    if (budgetMinutes <= 0) return 0
    val used = stats.associate { it.day to ((it.minutes["entertainment"] ?: 0.0) + (it.minutes["game"] ?: 0.0)) }
    var streak = 0
    var day = java.time.LocalDate.parse(today)
    val begin = java.time.LocalDate.parse(firstDay)
    val kept = stats.minOfOrNull { it.day }?.let(java.time.LocalDate::parse) ?: begin
    val first = maxOf(begin, kept)
    while (!day.isBefore(first) && (used[day.toString()] ?: 0.0) <= budgetMinutes) {
        streak++
        day = day.minusDays(1)
    }
    if (day.isBefore(first) && kept.isAfter(begin) && savedStart != null) {
        val start = maxOf(java.time.LocalDate.parse(savedStart), begin)
        if (start.isBefore(kept)) streak += java.time.temporal.ChronoUnit.DAYS.between(start, kept).toInt()
    }
    return streak
}

/**
 * The first day that counts once the log is wiped: the days in a row stay, and the wiped days do not become clean
 * ones. A day already over the budget does not count either, so counting then starts tomorrow.
 */
fun dayAfterClear(today: String, streak: Int, budgetMinutes: Int): String {
    val back = if (budgetMinutes > 0 && streak == 0) -1L else (streak - 1L).coerceAtLeast(0)
    return java.time.LocalDate.parse(today).minusDays(back).toString()
}

const val DOUBLE_TAP_MS = 700L

/** End of a study session started now: after the time already planned ([plannedEnd]), at most 480 minutes from now. */
fun studyEnd(now: Long, plannedEnd: Long?, minutes: Int): Long {
    val from = maxOf(now, plannedEnd ?: now)
    return maxOf(from, minOf(from + minutes * 60_000L, now + 480 * 60_000L))
}

/** What one app or site did over a period. */
data class OpenedMost(val obj: String, val opens: Int, val exits: Int) {
    val exitRate: Double get() = if (opens > 0) exits.toDouble() / opens else 0.0
}

fun openedMost(events: List<Pair<String, String?>>, limit: Int = 5): List<OpenedMost> =
    events.groupBy({ it.first }, { it.second })
        .map { (obj, decisions) -> OpenedMost(obj, decisions.size, decisions.count { it == "exit" || it == "alternative" }) }
        .sortedWith(compareByDescending<OpenedMost> { it.opens }.thenBy { it.obj })
        .take(limit)

// ---- Badges ---------------------------------------------------------------------------------

data class Badge(val id: String, val title: String, val detail: String, val have: Int, val need: Int) {
    val earned: Boolean get() = have >= need
}

/** All from numbers the app already keeps, so nothing has to be awarded at the right moment. */
fun badges(total: Int, streak: Int, bestStreak: Int, exits: Int, alternatives: Int, studyMinutes: Int): List<Badge> {
    val best = maxOf(streak, bestStreak)
    return listOf(
        Badge("first", "Viên đá đầu tiên", "Thoát lần đầu", exits, 1),
        Badge("exit50", "Tường vững", "Thoát 50 lần trong 4 tuần", exits, 50),
        Badge("alt10", "Chân tay vận động", "Làm việc khác 10 lần trong 4 tuần", alternatives, 10),
        Badge("streak3", "Ba ngày không tràn", "3 ngày liền trong ngân sách", best, 3),
        Badge("streak7", "Một tuần giữ đập", "7 ngày liền trong ngân sách", best, 7),
        Badge("streak30", "Đập trăm năm", "30 ngày liền trong ngân sách", best, 30),
        Badge("study300", "Tuabin chạy đều", "Học 5 giờ trong 4 tuần", studyMinutes, 300),
        Badge("plant", "Hòa lưới điện quốc gia", "Đạt Nhà máy thủy điện", total, DamRank.PLANT.from),
    )
}
