// Website rules: a port of extension/src/core/domain.ts, checked by shared/test-vectors/domain.json.
package com.dang.dopadam.core

fun normalizeHost(host: String): String = host.trim().lowercase().removeSuffix(".")

fun hostMatches(host: String, pattern: String): Boolean = host == pattern || host.endsWith(".$pattern")

/** The most specific (longest) rule matching the host, or null. */
fun <R> matchDomainRule(host: String, rules: Iterable<R>, pattern: (R) -> String): R? {
    val h = normalizeHost(host)
    return rules.filter { hostMatches(h, pattern(it)) }.maxByOrNull { pattern(it).length }
}

private val SCHEME = Regex("^[a-z][a-z0-9+.-]*://")
private val PATH_START = Regex("[/?#]")
private val PORT = Regex(":\\d+$")
private val LABEL = Regex("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")

/**
 * Turns what the user typed ("https://www.YouTube.com/abc", "youtube.com") into a rule pattern.
 * Returns null when it is not a usable host name.
 */
fun normalizeDomainInput(input: String): String? {
    var text = input.trim().lowercase()
    if (text.isEmpty()) return null
    text = text.replaceFirst(SCHEME, "")
    text = text.split(PATH_START)[0].replace(PORT, "").removeSuffix(".")
    text = text.removePrefix("www.")
    if (text == "localhost") return text
    val labels = text.split(".")
    if (labels.size < 2 || !labels.all(LABEL::matches)) return null
    return text
}
