// Server settings and the latest release, published on the project's page. An installed app picks up the
// sync server from there once it exists, without being rebuilt or reinstalled.
package com.dang.dopadam.sync

import com.dang.dopadam.data.Prefs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Base64

data class RemoteConfig(
    val supabaseUrl: String,
    val supabaseAnonKey: String,
    val google: Boolean,
    val latestCode: Int,
    val latestName: String,
    val latestUrl: String,
)

private val SUPABASE_URL_PATTERN = Regex("https://[A-Za-z0-9-]+\\.supabase\\.co/?")
private const val RELEASES_PREFIX = "https://github.com/MaiThucHaiDang/dopa-dam/releases/"

/** True for a key that must never be in an app: the service_role JWT or a secret key. */
private fun isSecretKey(key: String): Boolean {
    if (key.startsWith("sb_secret_")) return true
    val payload = key.split('.').getOrNull(1) ?: return false
    return try {
        "service_role" in String(Base64.getUrlDecoder().decode(payload), Charsets.UTF_8)
    } catch (e: IllegalArgumentException) {
        false
    }
}

private fun JSONObject.text(key: String): String = (opt(key) as? String)?.trim().orEmpty()

/** null when [text] is not a JSON object. Missing or unsafe parts come back empty. */
fun parseRemoteConfig(text: String): RemoteConfig? {
    val o = try {
        JSONObject(text)
    } catch (e: JSONException) {
        return null
    }
    var url = o.text("supabaseUrl")
    var key = o.text("supabaseAnonKey")
    if (SUPABASE_URL_PATTERN.matches(url)) {
        url = url.removeSuffix("/")
        if (isSecretKey(key)) key = ""
    } else {
        url = ""
        key = ""
    }
    val android = o.optJSONObject("android")
    return RemoteConfig(
        supabaseUrl = url,
        supabaseAnonKey = key,
        google = o.opt("google") == true,
        latestCode = android?.optInt("versionCode", 0) ?: 0,
        latestName = android?.text("versionName").orEmpty(),
        latestUrl = android?.text("url")?.takeIf { it.startsWith(RELEASES_PREFIX) }.orEmpty(),
    )
}

/** Downloads the published config and keeps the last good copy in Prefs. */
object RemoteConfigStore {
    private const val CONFIG_URL = "https://maithuchaidang.github.io/dopa-dam/app-config.json"
    private const val MAX_BYTES = 64 * 1024
    private const val KEY_TEXT = "remoteConfig"
    private const val KEY_AT = "remoteConfigAt"

    private val _config = MutableStateFlow<RemoteConfig?>(null)
    val config: StateFlow<RemoteConfig?> = _config.asStateFlow()

    fun load(prefs: Prefs) {
        _config.value = prefs.getString(KEY_TEXT)?.let(::parseRemoteConfig)
    }

    /**
     * Fetches again when the last successful fetch is older than [minIntervalMs]. True when a config was
     * fetched. Failures are silent and keep the cached copy.
     */
    suspend fun refresh(prefs: Prefs, minIntervalMs: Long): Boolean = withContext(Dispatchers.IO) {
        val age = System.currentTimeMillis() - prefs.getLong(KEY_AT)
        // A negative age means the clock was moved back: fetch again.
        if (age in 0 until minIntervalMs) return@withContext false
        val text = download() ?: return@withContext false
        val parsed = parseRemoteConfig(text) ?: return@withContext false
        prefs.putString(KEY_TEXT, text)
        prefs.putLong(KEY_AT, System.currentTimeMillis())
        _config.value = parsed
        true
    }

    private fun download(): String? = try {
        val conn = URL(CONFIG_URL).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 10_000
            conn.readTimeout = 10_000
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            // The default User-Agent names the phone model and Android version.
            conn.setRequestProperty("User-Agent", "DopaDam")
            if (conn.responseCode != 200) {
                null
            } else {
                conn.inputStream.use { input ->
                    val out = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    while (out.size() <= MAX_BYTES) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                    }
                    if (out.size() > MAX_BYTES) null else out.toString("UTF-8")
                }
            }
        } finally {
            conn.disconnect()
        }
    } catch (e: IOException) {
        null
    }
}
