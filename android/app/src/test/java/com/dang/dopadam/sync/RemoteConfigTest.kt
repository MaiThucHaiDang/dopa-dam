package com.dang.dopadam.sync

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.Base64

private fun jwt(role: String) =
    "eyJhbGciOiJIUzI1NiJ9." + Base64.getUrlEncoder().withoutPadding().encodeToString("""{"role":"$role"}""".toByteArray()) + ".sig"

private const val APK = "https://github.com/MaiThucHaiDang/dopa-dam/releases/download/v1.0.0/DopaDam-android.apk"

private fun server(url: String, key: String) = parseRemoteConfig("""{"supabaseUrl":"$url","supabaseAnonKey":"$key"}""")!!

class RemoteConfigTest {
    @Test
    fun readsTheWholeFile() {
        val c = parseRemoteConfig(
            """{"supabaseUrl":"https://abc-123.supabase.co/","supabaseAnonKey":"${jwt("anon")}","google":true,
               "android":{"versionCode":10000,"versionName":"1.0.0","url":"$APK"}}""",
        )
        assertEquals(RemoteConfig("https://abc-123.supabase.co", jwt("anon"), true, 10000, "1.0.0", APK), c)
    }

    @Test
    fun missingPartsAreEmpty() {
        assertEquals(RemoteConfig("", "", false, 0, "", ""), parseRemoteConfig("{}"))
        assertEquals(RemoteConfig("", "", false, 0, "", ""), parseRemoteConfig("""{"supabaseUrl":null,"android":{"url":null}}"""))
    }

    @Test
    fun textThatIsNotAnObjectIsRejected() {
        assertNull(parseRemoteConfig(""))
        assertNull(parseRemoteConfig("<html>404</html>"))
        assertNull(parseRemoteConfig("[1]"))
    }

    @Test
    fun onlyASupabaseHttpsAddressIsAccepted() {
        for (url in listOf(
            "http://abc.supabase.co", "https://abc.supabase.co.evil.com", "https://evil.com/.supabase.co",
            "https://a.b.supabase.co", "https://abc.supabase.co/path", "https://user@abc.supabase.co", "https://abc.supabase.co:8080",
        )) {
            val c = server(url, "key")
            assertEquals(url, "", c.supabaseUrl)
            assertEquals(url, "", c.supabaseAnonKey)
        }
    }

    @Test
    fun secretKeysAreDropped() {
        assertEquals("", server("https://abc.supabase.co", jwt("service_role")).supabaseAnonKey)
        assertEquals("", server("https://abc.supabase.co", "sb_secret_abc").supabaseAnonKey)
        assertEquals("sb_publishable_abc", server("https://abc.supabase.co", "sb_publishable_abc").supabaseAnonKey)
    }

    @Test
    fun onlyThisProjectsReleasesAreOffered() {
        for (url in listOf("https://evil.com/a.apk", "https://github.com/other/dopa-dam/releases/a.apk", "")) {
            assertEquals("", parseRemoteConfig("""{"android":{"versionCode":2,"url":"$url"}}""")!!.latestUrl)
        }
    }
}
