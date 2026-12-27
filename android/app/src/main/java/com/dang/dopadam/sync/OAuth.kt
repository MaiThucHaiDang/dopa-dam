// The pure parts of Google sign-in through the browser (PKCE), same flow as the agent's sync.rs.
package com.dang.dopadam.sync

import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

const val AUTH_REDIRECT = "dopadam://auth-callback"

private fun base64Url(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

fun newPkceVerifier(): String = base64Url(ByteArray(32).also { SecureRandom().nextBytes(it) })

fun pkceChallenge(verifier: String): String =
    base64Url(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)))

fun authorizeUrl(baseUrl: String, challenge: String): String =
    "${baseUrl.trimEnd('/')}/auth/v1/authorize?provider=google&redirect_to=${URLEncoder.encode(AUTH_REDIRECT, "UTF-8")}" +
        "&code_challenge=$challenge&code_challenge_method=s256"

/** What the browser brought back: an authorization code, or an error text. */
data class AuthCallback(val code: String?, val error: String?)

private fun decode(value: String): String = try {
    URLDecoder.decode(value, "UTF-8")
} catch (e: IllegalArgumentException) {
    value
}

/** null when [uri] is not our callback or carries neither a code nor an error. */
fun parseAuthCallback(uri: String): AuthCallback? {
    if (!uri.startsWith(AUTH_REDIRECT)) return null
    val rest = uri.substring(AUTH_REDIRECT.length)
    if (rest.isNotEmpty() && rest.first() !in "?#/") return null
    // GoTrue reports errors in the query, the fragment or both.
    val params = mutableMapOf<String, String>()
    for (pair in rest.split('?', '#', '&')) {
        val value = decode(pair.substringAfter('=', ""))
        if (value.isNotEmpty()) params.putIfAbsent(pair.substringBefore('='), value)
    }
    val error = params["error_description"] ?: params["error"]
    val code = params["code"]
    return if (error == null && code == null) null else AuthCallback(code, error)
}
