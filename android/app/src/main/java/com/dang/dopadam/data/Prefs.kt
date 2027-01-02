package com.dang.dopadam.data

import android.content.Context
import android.content.SharedPreferences
import java.util.UUID
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

/** Small per-device values that are not synced. */
class Prefs(context: Context) {
    private val sp: SharedPreferences = context.getSharedPreferences("dopadam", Context.MODE_PRIVATE)

    val deviceId: String
        get() = sp.getString(KEY_DEVICE, null) ?: UUID.randomUUID().toString().also {
            sp.edit().putString(KEY_DEVICE, it).apply()
        }

    /** Protection is per device: turning it off on the phone does not affect the computer. */
    var protectionEnabled: Boolean
        get() = sp.getBoolean(KEY_PROTECTION, true)
        set(value) = sp.edit().putBoolean(KEY_PROTECTION, value).apply()

    var defaultsApplied: Boolean
        get() = sp.getBoolean(KEY_DEFAULTS, false)
        set(value) = sp.edit().putBoolean(KEY_DEFAULTS, value).apply()

    var defaultSitesApplied: Boolean
        get() = sp.getBoolean(KEY_DEFAULT_SITES, false)
        set(value) = sp.edit().putBoolean(KEY_DEFAULT_SITES, value).apply()

    // ---- Look and feel ------------------------------------------------------

    /** Moving scenes; off shows every scene in its final state. */
    var effects: Boolean by flag("effects", true)
    var haptics: Boolean by flag("haptics", true)

    /** The small floating timer while an app is open for a while. */
    var timerPill: Boolean by flag("timerPill", true)

    /** Banners at 10, 5 and 1 minutes left. */
    var milestones: Boolean by flag("milestones", true)
    /** The phone did not let the wall put DopaDam's own screen in front of the app. */
    var coverRefused: Boolean by flag("coverRefused", false)

    /** Watch with usage access and "display over other apps" instead of accessibility, which bank apps refuse. */
    var byUsage: Boolean by flag("byUsage", false)

    /** The guard has run at least once, so its absence is worth an alert. */
    var guardSeen: Boolean by flag("guardSeen", false)
    var onboarded: Boolean by flag("onboarded", false)

    /** The introduction was shown but not finished yet. */
    var onboarding: Boolean by flag("onboarding", false)

    /** Where the pill was dropped, as fractions of the screen. */
    var pillX: Float
        get() = sp.getFloat("pillX", 0.68f)
        set(value) = sp.edit().putFloat("pillX", value).apply()
    var pillY: Float
        get() = sp.getFloat("pillY", 0.06f)
        set(value) = sp.edit().putFloat("pillY", value).apply()

    private fun flag(key: String, default: Boolean) = object : ReadWriteProperty<Prefs, Boolean> {
        override fun getValue(thisRef: Prefs, property: KProperty<*>) = sp.getBoolean(key, default)
        override fun setValue(thisRef: Prefs, property: KProperty<*>, value: Boolean) = sp.edit().putBoolean(key, value).apply()
    }

    /** The phone maker's steps cannot be detected by the app, so the user ticks them off by hand. */
    fun manualStepDone(step: String): Boolean = sp.getBoolean("step:$step", false)

    fun setManualStepDone(step: String, done: Boolean) = sp.edit().putBoolean("step:$step", done).apply()

    fun getString(key: String): String? = sp.getString(key, null)

    fun putString(key: String, value: String?) = sp.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()

    fun getLong(key: String, default: Long = 0): Long = sp.getLong(key, default)

    fun putLong(key: String, value: Long) = sp.edit().putLong(key, value).apply()

    private companion object {
        const val KEY_DEVICE = "deviceId"
        const val KEY_PROTECTION = "protectionEnabled"
        const val KEY_DEFAULTS = "defaultsApplied"
        const val KEY_DEFAULT_SITES = "defaultSitesApplied"
    }
}
