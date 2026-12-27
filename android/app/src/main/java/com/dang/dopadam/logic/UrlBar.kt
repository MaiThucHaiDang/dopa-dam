package com.dang.dopadam.logic

import com.dang.dopadam.core.normalizeDomainInput

private fun ids(pkg: String, vararg names: String) = pkg to names.map { "$pkg:id/$it" }

/**
 * The known browsers and the view ids of their address bar. The web guard reads nothing else.
 * res/xml/web_guard_service.xml lists the same packages.
 */
val URL_BAR_IDS: Map<String, List<String>> = mapOf(
    ids("com.android.chrome", "url_bar"),
    ids("com.chrome.beta", "url_bar"),
    ids("com.brave.browser", "url_bar"),
    ids("com.microsoft.emmx", "url_bar"),
    ids("com.coccoc.trinhduyet", "url_bar"),
    ids("com.kiwibrowser.browser", "url_bar"),
    ids("com.vivaldi.browser", "url_bar"),
    ids("com.sec.android.app.sbrowser", "location_bar_edit_text"),
    ids("org.mozilla.firefox", "mozac_browser_toolbar_url_view"),
    ids("com.opera.browser", "url_field"),
    ids("com.mi.globalbrowser", "url", "url_bar"),
    ids("com.android.browser", "url", "url_bar"),
)

/** Invisible direction marks some browsers put around the address. */
private val BIDI_MARKS = Regex("[\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]")

/** The host shown in an address bar, or null when it shows something else (empty, a hint, a search). */
fun hostFromUrlBar(text: CharSequence?): String? {
    val clean = text?.toString()?.replace(BIDI_MARKS, "")?.trim().orEmpty()
    if (clean.isEmpty() || clean.any { it.isWhitespace() }) return null
    return normalizeDomainInput(clean)?.takeIf { '.' in it }
}
