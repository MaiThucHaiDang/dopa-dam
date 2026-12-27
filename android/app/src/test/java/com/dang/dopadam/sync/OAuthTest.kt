package com.dang.dopadam.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OAuthTest {
    @Test
    fun challengeMatchesRfc7636AppendixB() {
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"))
    }

    @Test
    fun verifiersAreRandomBase64Url() {
        val v = newPkceVerifier()
        assertTrue(v.matches(Regex("[A-Za-z0-9_-]{43}")))
        assertNotEquals(v, newPkceVerifier())
    }

    @Test
    fun authorizeAddress() {
        assertEquals(
            "https://abc.supabase.co/auth/v1/authorize?provider=google&redirect_to=dopadam%3A%2F%2Fauth-callback" +
                "&code_challenge=xyz&code_challenge_method=s256",
            authorizeUrl("https://abc.supabase.co/", "xyz"),
        )
    }

    @Test
    fun readsTheCallback() {
        assertEquals(AuthCallback("ab-12", null), parseAuthCallback("dopadam://auth-callback?code=ab-12"))
        assertEquals(
            AuthCallback(null, "User denied access"),
            parseAuthCallback("dopadam://auth-callback?error=access_denied&error_description=User+denied%20access"),
        )
        assertEquals(AuthCallback(null, "access_denied"), parseAuthCallback("dopadam://auth-callback#error=access_denied"))
        assertEquals(AuthCallback(null, "100%"), parseAuthCallback("dopadam://auth-callback?error=100%"))
    }

    @Test
    fun ignoresOtherAddresses() {
        assertNull(parseAuthCallback("dopadam://auth-callback"))
        assertNull(parseAuthCallback("dopadam://auth-callback?code="))
        assertNull(parseAuthCallback("dopadam://auth-callbackx?code=1"))
        assertNull(parseAuthCallback("https://example.com/?code=1"))
    }
}
