package com.dang.dopadam.data

import java.time.LocalDate
import com.dang.dopadam.core.DAY_MS
import com.dang.dopadam.core.MINUTE_MS
import com.dang.dopadam.core.STUDY_LABEL_MAX
import com.dang.dopadam.core.Session
import com.dang.dopadam.core.RiskEvent
import com.dang.dopadam.core.RiskHeatmap
import com.dang.dopadam.core.RiskWindow
import com.dang.dopadam.core.Settings
import com.dang.dopadam.core.cleanRiskWindows
import com.dang.dopadam.core.inRiskWindow
import com.dang.dopadam.core.riskHeatmap
import com.dang.dopadam.core.StudyRule
import com.dang.dopadam.core.StudyStatus
import com.dang.dopadam.core.Tag
import com.dang.dopadam.core.budgetStatus
import com.dang.dopadam.core.dayKey
import com.dang.dopadam.core.takeCodePoints
import com.dang.dopadam.core.activeRuleOccurrences
import com.dang.dopadam.core.localTzOffsetMinutes
import com.dang.dopadam.core.normalizeDomainInput
import com.dang.dopadam.core.normalizeStudyRule
import com.dang.dopadam.core.resolveStudy
import com.dang.dopadam.logic.DEFAULT_SITE_DOMAINS
import com.dang.dopadam.logic.Decision
import com.dang.dopadam.logic.EnergyLedger
import com.dang.dopadam.logic.ErrorCode
import com.dang.dopadam.logic.OpenedMost
import com.dang.dopadam.logic.WarningPlan
import com.dang.dopadam.logic.checkAppDelay
import com.dang.dopadam.logic.checkDecision
import com.dang.dopadam.logic.checkFriction
import com.dang.dopadam.logic.checkProtection
import com.dang.dopadam.logic.checkRiskWindowsChange
import com.dang.dopadam.logic.checkStudyRuleChange
import com.dang.dopadam.logic.checkStudyStop
import com.dang.dopadam.logic.checkTagChange
import com.dang.dopadam.logic.closeDays
import com.dang.dopadam.logic.DOUBLE_TAP_MS
import com.dang.dopadam.logic.damStreak
import com.dang.dopadam.logic.dayAfterClear
import com.dang.dopadam.logic.energyOf
import com.dang.dopadam.logic.openedMost
import com.dang.dopadam.logic.studyEnd
import com.dang.dopadam.logic.planWarning
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID

const val KIND_APP = "app"
/** A website rule; the pattern is a host name. */
const val KIND_DOMAIN = "domain"
/** Long enough for the four-week statistics. */
const val RETENTION_DAYS = 30

/** A warning nobody decided in this long is closed as Thoát (so it can be synced). Same as the agent. */
const val ABANDONED_AFTER_MS = 12 * 60 * 60_000L

/** Undecided events shown before this instant count as abandoned. */
fun abandonedBefore(now: Long) = now - ABANDONED_AFTER_MS

fun ruleId(kind: String, pattern: String) = "$kind:$pattern"

data class DayStat(
    val day: String,
    val enter: Int = 0,
    val exit: Int = 0,
    val alternative: Int = 0,
    val exitSecondsSum: Double = 0.0,
    val exitCount: Int = 0,
    /** Interceptions shown while a study session was active (decided or not). */
    val studyWarnings: Int = 0,
    val minutes: Map<String, Double> = emptyMap(),
)

/** See [Repository.damState]. */
data class DamState(
    val usedMinutes: Double = 0.0,
    val budgetMinutes: Int = 0,
    val energyToday: Int = 0,
    val totalEnergy: Int = 0,
    val streak: Int = 0,
    val bestStreak: Int = 0,
    val exits28: Int = 0,
    val alternatives28: Int = 0,
    val studyMinutes28: Int = 0,
    /** The last seven days, oldest first: day key and entertainment minutes. */
    val week: List<Pair<String, Double>> = emptyList(),
    val firstDay: String = "",
    val studyStartedAt: Long? = null,
) {
    /** Used / budget; 0 without a budget. */
    val level: Double get() = if (budgetMinutes > 0) usedMinutes / budgetMinutes else 0.0
}

data class BudgetView(val usedMinutes: Double, val budgetMinutes: Int, val remainingMinutes: Double?, val over: Boolean)

/** All reads and writes of the phone's data. Writes that read first go through one mutex. */
class Repository(val db: AppDatabase, val prefs: Prefs) {
    private val mutex = Mutex()

    /** One minute of an open gate. Only debug builds ever change it (see DopaDamApp), so a visit can be tested in seconds. */
    var visitMinuteMs = MINUTE_MS

    val deviceId: String get() = prefs.deviceId

    // ---- Rules and settings -------------------------------------------------

    fun observeRules(): Flow<List<TagRuleEntity>> = db.tagRules().observeAll()

    suspend fun appRule(pkg: String): TagRuleEntity? = rule(KIND_APP, pkg)

    private suspend fun rule(kind: String, pattern: String): TagRuleEntity? =
        db.tagRules().get(ruleId(kind, pattern))?.takeIf { !it.deleted }

    suspend fun appRules(): Map<String, TagRuleEntity> = db.tagRules().byKind(KIND_APP).associateBy { it.pattern }

    suspend fun settings(): Settings = SettingsCodec.decode(db.settings().get()?.json)

    fun observeSettings(): Flow<Settings> = db.settings().observe().map { SettingsCodec.decode(it?.json) }

    // ---- Study and budget ---------------------------------------------------

    suspend fun studyStatus(now: Long): StudyStatus {
        val sessions = db.study().sessionsEndingAfter(now - DAY_MS)
        fun of(source: String) = sessions.filter { it.source == source }.map { Session(it.id, it.start, it.end, it.label) }
        val rules = db.study().rules().map { it.toRule() }
        return resolveStudy(now, localTzOffsetMinutes(now), of("manual"), rules, of("taskflow"))
    }

    suspend fun budgetView(now: Long): BudgetView {
        val used = db.usage().secondsFor(dayKey(now, localTzOffsetMinutes(now)), BLOCKED_TAGS) / 60.0
        val budget = settings().budgetMinutes
        val status = budgetStatus(used, budget)
        return BudgetView(used, budget, status.remainingMinutes, status.over)
    }

    // ---- Warnings -------------------------------------------------------------

    /** Drops a warning nobody answered because the same one is asked again. */
    suspend fun forgetWarning(id: String) = mutex.withLock { db.events().deleteUndecided(id) }

    suspend fun recordWarning(id: String, obj: String, tag: String, now: Long): Pair<InterceptEventEntity, WarningPlan> =
        mutex.withLock {
            val settings = settings()
            val plan = planWarning(
                db.events().shownSince(now - DAY_MS),
                now,
                studyStatus(now),
                budgetView(now).usedMinutes,
                settings,
                inRiskWindow(settings.riskWindows, now, localTzOffsetMinutes(now)),
            )
            val event = InterceptEventEntity(
                id = id,
                deviceId = deviceId,
                obj = obj,
                tag = tag,
                level = plan.level,
                lockSeconds = plan.lockSeconds,
                n = plan.n,
                shownAt = now,
                studyLabel = plan.studyLabel,
                decision = null,
                decidedAt = null,
                allowMinutes = null,
                activity = null,
                activityMinutes = null,
            )
            db.events().upsert(event)
            event to plan
        }

    suspend fun decide(
        eventId: String,
        decision: Decision,
        allowMinutes: Int?,
        activity: String?,
        activityMinutes: Int?,
        now: Long,
    ): ErrorCode? = mutex.withLock {
        val event = db.events().get(eventId) ?: return@withLock ErrorCode.UNKNOWN_EVENT
        val error = checkDecision(
            decision, event.decision, event.shownAt, event.lockSeconds, event.level,
            allowMinutes, activity, activityMinutes, settings(), now, budgetView(now).remainingMinutes,
        )
        if (error != null || event.decision != null) return@withLock error
        db.events().upsert(
            event.copy(
                decision = decision.id,
                decidedAt = now,
                allowMinutes = if (decision == Decision.ENTER) allowMinutes else null,
                activity = if (decision == Decision.ALTERNATIVE) activity else null,
                activityMinutes = if (decision == Decision.ALTERNATIVE) activityMinutes else null,
                dirty = true,
            ),
        )
        if (decision == Decision.ENTER && allowMinutes != null) {
            db.allowWindows().upsert(AllowWindowEntity(event.obj, now + allowMinutes * visitMinuteMs))
        }
        null
    }

    /** A warning left without a decision (the user went home with a gesture) counts as leaving. */
    suspend fun autoExit(eventId: String, now: Long) = mutex.withLock {
        val event = db.events().get(eventId) ?: return@withLock
        if (event.decision == null) db.events().upsert(event.copy(decision = Decision.EXIT.id, decidedAt = now, dirty = true))
    }

    suspend fun allowWindow(obj: String): AllowWindowEntity? = db.allowWindows().get(obj)

    suspend fun allowWindows(): List<AllowWindowEntity> = db.allowWindows().all()

    suspend fun removeAllowWindow(obj: String) = db.allowWindows().delete(obj)

    // ---- Statistics -----------------------------------------------------------

    /** Per day for the last `days` days (oldest first), counting every synced device. */
    suspend fun stats(now: Long, days: Int): List<DayStat> {
        val tz = localTzOffsetMinutes(now)
        val out = (days - 1 downTo 0).map { DayStat(dayKey(now - it * DAY_MS, tz)) }.toMutableList()
        val index = out.withIndex().associate { (i, d) -> d.day to i }
        for (e in db.events().since(now - (days + 1) * DAY_MS)) {
            val i = index[dayKey(e.shownAt, tz)] ?: continue
            val d = out[i].let { if (e.studyLabel != null) it.copy(studyWarnings = it.studyWarnings + 1) else it }
            out[i] = when (e.decision) {
                "enter" -> d.copy(enter = d.enter + 1)
                "alternative" -> d.copy(alternative = d.alternative + 1)
                "exit" -> {
                    val secs = e.decidedAt?.let { (it - e.shownAt).coerceAtLeast(0) / 1000.0 }
                    d.copy(
                        exit = d.exit + 1,
                        exitSecondsSum = d.exitSecondsSum + (secs ?: 0.0),
                        exitCount = d.exitCount + if (secs != null) 1 else 0,
                    )
                }
                else -> d
            }
        }
        for (row in db.usage().sumsFrom(out.first().day)) {
            val i = index[row.day] ?: continue
            out[i] = out[i].copy(minutes = out[i].minutes + (row.tag to row.seconds / 60.0))
        }
        return out
    }

    /** Minutes of hand-started study per day (sessions that overlap count once). */
    private suspend fun studyMinutesByDay(now: Long): Map<String, Double> {
        val tz = localTzOffsetMinutes(now)
        val out = HashMap<String, Double>()
        var covered = 0L
        for (s in db.study().sessionsEndingAfter(now - RETENTION_DAYS * DAY_MS).filter { it.source == "manual" }.sortedBy { it.start }) {
            val from = maxOf(s.start, covered)
            val to = minOf(s.end, now)
            if (to <= from) continue
            out.merge(dayKey(from, tz), (to - from) / 60_000.0, Double::plus)
            covered = to
        }
        return out
    }

    /** Everything the dam shows: water, "điện", days in a row, badges. Also closes the energy books of past days. */
    suspend fun damState(now: Long): DamState = mutex.withLock {
        val today = dayKey(now, localTzOffsetMinutes(now))
        val days = stats(now, RETENTION_DAYS)
        val study = studyMinutesByDay(now)
        val energy = days.map { it.day to energyOf(it.exit, it.alternative, study[it.day] ?: 0.0) }
        val firstDay = prefs.getString("firstDay")
            ?: (days.firstOrNull { it.exit + it.enter + it.alternative > 0 }?.day ?: today).also { prefs.putString("firstDay", it) }
        val saved = prefs.getString("energyLedger")?.split('|')?.takeIf { it.size == 2 }?.let { EnergyLedger(it[0].toIntOrNull() ?: 0, it[1]) }
        val ledger = closeDays(saved, energy, today)
        if (ledger != saved) prefs.putString("energyLedger", "${ledger.total}|${ledger.lastDay}")
        val budget = budgetView(now)
        val streak = damStreak(days, today, firstDay, budget.budgetMinutes, prefs.getString("streakStart")?.takeIf { it.isNotEmpty() })
        prefs.putString("streakStart", if (streak > 0) LocalDate.parse(today).minusDays(streak - 1L).toString() else "")
        val best = maxOf(streak, prefs.getLong("bestStreak").toInt()).also { prefs.putLong("bestStreak", it.toLong()) }
        val energyToday = energy.last().second
        DamState(
            usedMinutes = budget.usedMinutes,
            budgetMinutes = budget.budgetMinutes,
            energyToday = energyToday,
            // After the clock went forward and back, today may already be in the ledger.
            totalEnergy = ledger.total + if (ledger.lastDay < today) energyToday else 0,
            streak = streak,
            bestStreak = best,
            exits28 = days.takeLast(28).sumOf { it.exit },
            alternatives28 = days.takeLast(28).sumOf { it.alternative },
            studyMinutes28 = days.takeLast(28).sumOf { study[it.day] ?: 0.0 }.toInt(),
            week = days.takeLast(7).map { d -> d.day to ((d.minutes["entertainment"] ?: 0.0) + (d.minutes["game"] ?: 0.0)) },
            firstDay = firstDay,
            studyStartedAt = db.study().sessionsEndingAfter(now).filter { it.source == "manual" && it.start <= now }.minOfOrNull { it.start },
        )
    }

    suspend fun openedMost(now: Long, days: Int = 28): List<OpenedMost> =
        openedMost(db.events().since(now - days * DAY_MS).map { it.obj to it.decision })

    // ---- Usage ----------------------------------------------------------------

    suspend fun addUsage(tag: String, seconds: Double, now: Long) = mutex.withLock {
        if (seconds <= 0) return@withLock
        val day = dayKey(now, localTzOffsetMinutes(now))
        val id = "$day|$deviceId|$tag"
        val current = db.usage().get(id)
        db.usage().upsert(
            UsageDailyEntity(id, day, deviceId, tag, (current?.seconds ?: 0.0) + seconds, now, dirty = true),
        )
    }

    // ---- Options --------------------------------------------------------------

    suspend fun setAppTag(pkg: String, tag: Tag?, confirmed: Boolean, now: Long): ErrorCode? =
        setTag(KIND_APP, pkg, tag, confirmed, now)

    suspend fun setDomainTag(pattern: String, tag: Tag?, confirmed: Boolean, now: Long): ErrorCode? {
        val host = normalizeDomainInput(pattern) ?: return ErrorCode.INVALID
        return setTag(KIND_DOMAIN, host, tag, confirmed, now)
    }

    private suspend fun setTag(kind: String, pattern: String, tag: Tag?, confirmed: Boolean, now: Long): ErrorCode? =
        mutex.withLock {
            val existing = rule(kind, pattern)
            val error = checkTagChange(existing?.tag, tag?.id, confirmed, studyStatus(now).active, budgetView(now).over)
            if (error != null || existing?.tag == tag?.id) return@withLock error
            val id = ruleId(kind, pattern)
            val rule = if (tag == null) {
                existing?.copy(deleted = true, updatedAt = now, dirty = true)
            } else {
                TagRuleEntity(id, kind, pattern, tag.id, existing?.delaySeconds, now, deleted = false, dirty = true)
            }
            rule?.let { db.tagRules().upsert(it) }
            null
        }

    suspend fun setAppDelay(pkg: String, delaySeconds: Int?, confirmed: Boolean, now: Long): ErrorCode? = mutex.withLock {
        val existing = appRule(pkg) ?: return@withLock ErrorCode.INVALID
        val error = checkAppDelay(existing.tag, existing.delaySeconds, delaySeconds, settings(), confirmed, studyStatus(now).active)
        if (error != null || existing.delaySeconds == delaySeconds) return@withLock error
        db.tagRules().upsert(existing.copy(delaySeconds = delaySeconds, updatedAt = now, dirty = true))
        null
    }

    suspend fun setSettings(input: Settings, confirmed: Boolean, now: Long): ErrorCode? = mutex.withLock {
        val old = settings()
        // The risk windows have their own checked path ([setRiskWindows]); a stale copy must not overwrite them.
        val new = input.copy(riskWindows = old.riskWindows)
        val error = checkFriction(old, new, confirmed, studyStatus(now).active, budgetView(now).over)
        if (error != null || old == new) return@withLock error
        db.settings().upsert(SettingsEntity(json = SettingsCodec.encode(new), updatedAt = now, dirty = true))
        null
    }

    /**
     * Replaces the list of risk windows (each one normalised). Strengthening is saved at once; uncovering
     * any minute of the week needs [confirmed], and is refused during study (see [checkRiskWindowsChange]).
     */
    suspend fun setRiskWindows(windows: List<RiskWindow>, confirmed: Boolean, now: Long): ErrorCode? =
        editRiskWindows(confirmed, now) { windows }

    /** Same as [setRiskWindows], but the new list is made from the current one under the lock (add or remove one). */
    suspend fun editRiskWindows(confirmed: Boolean, now: Long, edit: (List<RiskWindow>) -> List<RiskWindow>): ErrorCode? =
        mutex.withLock {
            val old = settings()
            val windows = edit(old.riskWindows)
            val error = checkRiskWindowsChange(old.riskWindows, windows, confirmed, studyStatus(now).active)
            val clean = cleanRiskWindows(windows)
            if (error != null || clean == null || clean == old.riskWindows) return@withLock error
            db.settings().upsert(SettingsEntity(json = SettingsCodec.encode(old.copy(riskWindows = clean)), updatedAt = now, dirty = true))
            null
        }

    /** The risk-hours heat map of the last `days` days, every synced device (the events table holds them all). */
    suspend fun riskHeatmap(now: Long, days: Int = 28): RiskHeatmap =
        riskHeatmap(db.events().since(now - days * DAY_MS).map { RiskEvent(it.shownAt, it.decision) }, now, localTzOffsetMinutes(now), days)

    suspend fun setProtection(enabled: Boolean, confirmed: Boolean, now: Long): ErrorCode? {
        val error = checkProtection(prefs.protectionEnabled, enabled, confirmed, studyStatus(now).active, budgetView(now).over)
        if (error == null) prefs.protectionEnabled = enabled
        return error
    }

    // ---- Study mode -------------------------------------------------------------

    fun observeStudyRules(): Flow<List<StudyRule>> = db.study().observeRules().map { list -> list.map { it.toRule() } }

    suspend fun studyRules(): List<StudyRule> = db.study().rules().map { it.toRule() }

    /**
     * A manual study session from now (FR09). Started while studying, it adds its minutes after the time already
     * planned. A second start within a moment is the same double tap.
     */
    suspend fun startStudy(minutes: Int, label: String?, now: Long): ErrorCode? = mutex.withLock {
        if (minutes !in 5..480) return@withLock ErrorCode.INVALID
        if (db.study().sessionsEndingAfter(now).any { it.source == "manual" && now - it.start in 0 until DOUBLE_TAP_MS }) return@withLock null
        val status = studyStatus(now)
        val end = studyEnd(now, status.endsAt.takeIf { status.active }, minutes)
        val clean = label?.trim()?.takeCodePoints(STUDY_LABEL_MAX)?.ifEmpty { null } ?: status.label.takeIf { status.active }
        db.study().upsertSession(
            StudySessionEntity(UUID.randomUUID().toString(), "manual", now, end, clean, null, now),
        )
        null
    }

    /** Ends study now (FR14): running manual sessions end, running rule windows get an exception for their day. */
    suspend fun stopStudy(confirmed: Boolean, now: Long): ErrorCode? = mutex.withLock {
        checkStudyStop(studyStatus(now).active, confirmed)?.let { return@withLock it }
        for (s in db.study().sessionsEndingAfter(now)) {
            if (s.source == "manual" && s.start <= now) db.study().upsertSession(s.copy(end = now, updatedAt = now, dirty = true))
        }
        for (occurrence in activeRuleOccurrences(studyRules(), now, localTzOffsetMinutes(now))) {
            val rule = db.study().rule(occurrence.ruleId)?.toRule() ?: continue
            if (occurrence.date !in rule.exceptions) {
                db.study().upsertRule(rule.copy(exceptions = (rule.exceptions + occurrence.date).sorted()).toEntity(now))
            }
        }
        null
    }

    /** Adds (empty id) or changes a weekly rule. */
    suspend fun setStudyRule(input: StudyRule, confirmed: Boolean, now: Long): ErrorCode? = mutex.withLock {
        val rule = normalizeStudyRule(input)?.let { if (it.id.isEmpty()) it.copy(id = UUID.randomUUID().toString()) else it }
            ?: return@withLock ErrorCode.INVALID
        val old = db.study().rule(rule.id)?.takeIf { !it.deleted }?.toRule()
        val error = checkStudyRuleChange(old, rule, confirmed, studyStatus(now).active, now, localTzOffsetMinutes(now))
        if (error != null || old == rule) return@withLock error
        db.study().upsertRule(rule.toEntity(now))
        null
    }

    suspend fun deleteStudyRule(id: String, confirmed: Boolean, now: Long): ErrorCode? = mutex.withLock {
        val entity = db.study().rule(id)?.takeIf { !it.deleted } ?: return@withLock null
        val error = checkStudyRuleChange(entity.toRule(), null, confirmed, studyStatus(now).active, now, localTzOffsetMinutes(now))
        if (error != null) return@withLock error
        db.study().upsertRule(entity.copy(deleted = true, updatedAt = now, dirty = true))
        null
    }

    /**
     * The user's "clear log". Wiping events and usage lowers the friction level, so it is locked during
     * study (the extension and the agent do the same). Internal wipes go through [wipeLog].
     */
    suspend fun clearLog(confirmed: Boolean, now: Long): ErrorCode? {
        if (studyStatus(now).active) return ErrorCode.STUDY_LOCKED
        if (budgetView(now).over) return ErrorCode.BUDGET_OVER
        if (!confirmed) return ErrorCode.NEEDS_CONFIRM
        // The days in a row stay what they are; the days wiped do not become clean ones.
        val dam = damState(now)
        val start = dayAfterClear(dayKey(now, localTzOffsetMinutes(now)), dam.streak, dam.budgetMinutes)
        prefs.putString("firstDay", start)
        prefs.putString("streakStart", if (dam.streak > 0) start else "")
        // The electricity of the warnings wiped today stays earned (study is not wiped); its day is written down as usual when it is over.
        val ledger = prefs.getString("energyLedger")?.split('|')?.takeIf { it.size == 2 }
        val lastDay = ledger?.get(1).orEmpty()
        if (lastDay < dayKey(now, localTzOffsetMinutes(now))) {
            prefs.putString("energyLedger", "${(ledger?.get(0)?.toIntOrNull() ?: 0) + stats(now, 1).last().let { energyOf(it.exit, it.alternative, 0.0) }}|$lastDay")
        }
        wipeLog()
        return null
    }

    /** Unconditional wipe for internal paths (the account's server data was just deleted). */
    suspend fun wipeLog() {
        db.events().deleteAll()
        db.usage().deleteAll()
    }

    /** On first run, tag well-known entertainment apps and the phone's games so protection starts at once. */
    suspend fun applyDefaultTags(installed: List<Pair<String, Boolean>>, now: Long) = mutex.withLock {
        if (prefs.defaultsApplied) return@withLock
        val rules = installed.mapNotNull { (pkg, isGame) ->
            val tag = when {
                pkg in KNOWN_ENTERTAINMENT -> Tag.ENTERTAINMENT
                isGame -> Tag.GAME
                else -> null
            }
            tag?.let { TagRuleEntity(ruleId(KIND_APP, pkg), KIND_APP, pkg, it.id, null, now) }
        }
        db.tagRules().upsertAll(rules)
        prefs.defaultsApplied = true
    }

    /**
     * Once: tag the well-known entertainment sites. A site with any row, removed ones included, is left
     * alone, so a removal that arrived through sync is respected.
     */
    suspend fun applyDefaultSites() = mutex.withLock {
        if (prefs.defaultSitesApplied) return@withLock
        val rules = DEFAULT_SITE_DOMAINS
            .filter { db.tagRules().get(ruleId(KIND_DOMAIN, it)) == null }
            // The oldest possible time: a rule the user made on another device always wins the sync over a default.
            .map { TagRuleEntity(ruleId(KIND_DOMAIN, it), KIND_DOMAIN, it, Tag.ENTERTAINMENT.id, null, updatedAt = 1) }
        db.tagRules().upsertAll(rules)
        prefs.defaultSitesApplied = true
    }

    /** `shownEventId` is the warning on screen right now: it stays open however old it is. */
    suspend fun prune(now: Long, shownEventId: String? = null) {
        db.events().closeAbandoned(before = abandonedBefore(now), keep = shownEventId.orEmpty())
        db.events().deleteBefore(now - RETENTION_DAYS * DAY_MS)
        db.usage().deleteBefore(dayKey(now - RETENTION_DAYS * DAY_MS, localTzOffsetMinutes(now)))
        for (w in db.allowWindows().all()) if (w.expiresAt < now - DAY_MS) db.allowWindows().delete(w.obj)
    }

    companion object {
        val BLOCKED_TAGS = listOf(Tag.ENTERTAINMENT.id, Tag.GAME.id)

        val KNOWN_ENTERTAINMENT = setOf(
            "com.google.android.youtube",
            "com.zhiliaoapp.musically",
            "com.ss.android.ugc.trill",
            "com.facebook.katana",
            "com.facebook.lite",
            "com.instagram.android",
            "com.twitter.android",
            "com.reddit.frontpage",
            "com.netflix.mediaclient",
            "tv.twitch.android.app",
            "com.pinterest",
            "com.snapchat.android",
            "com.instagram.barcelona",
            "com.instagram.lite",
            "com.zhiliaoapp.musically.go",
            "com.google.android.youtube.tv",
            "com.bstar.intl",
            "com.fplay.activity",
            "com.locket.Locket",
            "com.tumblr",
        )
    }
}

fun StudyRule.toEntity(now: Long) = StudyRuleEntity(
    id = id,
    days = days.joinToString(","),
    start = start,
    end = end,
    label = label,
    exceptions = exceptions.joinToString(","),
    updatedAt = now,
)

fun StudyRuleEntity.toRule() = StudyRule(
    id = id,
    days = days.split(",").mapNotNull { it.trim().toIntOrNull() },
    start = start,
    end = end,
    label = label,
    exceptions = exceptions.split(",").map { it.trim() }.filter { it.isNotEmpty() },
)
