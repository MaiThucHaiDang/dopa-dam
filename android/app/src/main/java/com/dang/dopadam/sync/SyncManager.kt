package com.dang.dopadam.sync

import android.content.Context
import android.os.Build
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.dang.dopadam.BuildConfig
import com.dang.dopadam.DopaDamApp
import com.dang.dopadam.data.Repository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

data class AccountState(
    val configured: Boolean,
    val signedIn: Boolean = false,
    val email: String? = null,
    val lastSync: Long? = null,
    val syncing: Boolean = false,
    val lastError: String? = null,
    /** The server offers Google sign-in. */
    val google: Boolean = false,
)

data class DeviceRow(val platform: String, val name: String, val lastSeen: Long, val thisDevice: Boolean)

private const val HOUR_MS = 3_600_000L
private const val CONFIG_MAX_AGE_MS = 6 * HOUR_MS
private const val NO_SERVER_RETRY_MS = 10 * 60_000L
private const val PKCE_MAX_AGE_MS = 15 * 60_000L
private const val KEY_VERIFIER = "pkceVerifier"
private const val KEY_VERIFIER_AT = "pkceAt"
private const val KEY_SESSION_SERVER = "sessionServer"
private const val NOT_CONFIGURED = "Chưa cấu hình server đồng bộ."
private const val SERVER_CHANGED = "Máy chủ đồng bộ đã đổi, hãy đăng nhập lại."

/** A build with its own server in secrets.properties (tests, own builds) ignores the published one. */
private val BUILT_IN_SERVER = BuildConfig.SUPABASE_URL.isNotBlank() && BuildConfig.SUPABASE_ANON_KEY.isNotBlank()

private class Server(val url: String, val key: String) {
    val api = SupabaseApi(url, key)
}

private fun serverFrom(config: RemoteConfig?): Server? = when {
    BUILT_IN_SERVER -> Server(BuildConfig.SUPABASE_URL.trimEnd('/'), BuildConfig.SUPABASE_ANON_KEY)
    config != null && config.supabaseUrl.isNotEmpty() && config.supabaseAnonKey.isNotEmpty() ->
        Server(config.supabaseUrl, config.supabaseAnonKey)
    else -> null
}

private fun googleOffered(server: Server?, config: RemoteConfig?) = server != null && (BUILT_IN_SERVER || config?.google == true)

/** Sign-in and background sync for the phone. Without a sync server everything here stays off. */
class SyncManager(context: Context, private val repo: Repository) {
    private val sessions = SessionStore(context)
    private val store = RoomSyncStore(repo.db, repo.prefs)
    private val mutex = Mutex()
    private val configMutex = Mutex()
    /** Changes only under [mutex]. */
    @Volatile
    private var server: Server?
    private var session: Session? = null
    private var lastSyncAt = 0L

    private val _state: MutableStateFlow<AccountState>
    val state: StateFlow<AccountState>

    init {
        RemoteConfigStore.load(repo.prefs)
        val config = RemoteConfigStore.config.value
        server = serverFrom(config)
        _state = MutableStateFlow(
            AccountState(
                configured = server != null,
                google = googleOffered(server, config),
                lastSync = repo.prefs.getLong("lastSync").takeIf { it > 0 },
            ),
        )
        state = _state.asStateFlow()
    }

    private fun now() = System.currentTimeMillis()

    private fun publish() = _state.update {
        it.copy(signedIn = session != null, email = session?.stored?.email, lastSync = repo.prefs.getLong("lastSync").takeIf { t -> t > 0 })
    }

    /** Restores the stored sign-in (refreshing it needs the network; failures are retried at the next sync). */
    suspend fun restore() = withContext(Dispatchers.IO) {
        mutex.withLock {
            if (session == null) {
                session = sessions.load()?.let { Session("", 0, it) }
                publish()
                dropForeignSession()
            }
        }
    }

    /** Sessions belong to one server: signs out when the server is another one now. Caller holds [mutex]. */
    private fun dropForeignSession() {
        val url = server?.url ?: return
        if (session == null) return
        val owner = repo.prefs.getString(KEY_SESSION_SERVER)
        if (owner == null) {
            repo.prefs.putString(KEY_SESSION_SERVER, url)
        } else if (owner != url) {
            signOutLocked()
            _state.update { it.copy(lastError = SERVER_CHANGED) }
        }
    }

    /** Reads the published config again if the cached one is older than [maxAgeMs], and applies it. */
    suspend fun refreshConfig(maxAgeMs: Long = CONFIG_MAX_AGE_MS) = configMutex.withLock {
        if (RemoteConfigStore.refresh(repo.prefs, maxAgeMs)) applyConfig(RemoteConfigStore.config.value)
    }

    /** When the app starts: without a server yet, look again sooner. */
    suspend fun refreshConfigOnStart() = refreshConfig(if (server == null) NO_SERVER_RETRY_MS else CONFIG_MAX_AGE_MS)

    private suspend fun applyConfig(config: RemoteConfig?) = withContext(Dispatchers.IO) {
        mutex.withLock {
            val next = serverFrom(config)
            if (next?.url != server?.url || next?.key != server?.key) server = next
            _state.update { it.copy(configured = server != null, google = googleOffered(server, config)) }
            dropForeignSession()
        }
    }

    /**
     * Waits for a running sync: a sync and an account change never interleave. [from] is the server that
     * issued the session; false when the server was changed in the meantime.
     */
    private suspend fun start(newSession: Session, from: Server): Boolean = mutex.withLock {
        if (server?.url != from.url) return@withLock false
        store.switchAccount(newSession.stored.userId)
        sessions.save(newSession.stored)
        repo.prefs.putString(KEY_SESSION_SERVER, from.url)
        session = newSession
        _state.update { it.copy(lastError = null) }
        publish()
        true
    }

    private fun validEmail(email: String) = email.contains('@') && email.trim().length >= 5

    private fun validate(email: String, password: String): String? = when {
        !validEmail(email) -> "Email không hợp lệ."
        password.length < 6 -> "Mật khẩu cần ít nhất 6 ký tự."
        else -> null
    }

    /** Returns an error message, or null when signed in. */
    suspend fun signIn(email: String, password: String): String? = withContext(Dispatchers.IO) {
        val target = server ?: return@withContext NOT_CONFIGURED
        validate(email, password)?.let { return@withContext it }
        try {
            if (!start(target.api.signIn(email.trim(), password, now()), target)) return@withContext SERVER_CHANGED
            syncNow()
            null
        } catch (e: AuthException) {
            e.message
        }
    }

    /** "signed-in", "confirm-email", or an error message prefixed with "!". */
    suspend fun signUp(email: String, password: String): String = withContext(Dispatchers.IO) {
        val target = server ?: return@withContext "!$NOT_CONFIGURED"
        validate(email, password)?.let { return@withContext "!$it" }
        try {
            val s = target.api.signUp(email.trim(), password, now())
            if (s == null) {
                "confirm-email"
            } else if (!start(s, target)) {
                "!$SERVER_CHANGED"
            } else {
                syncNow()
                "signed-in"
            }
        } catch (e: AuthException) {
            "!${e.message}"
        }
    }

    /** Sends the password reset email; returns the text to show. */
    suspend fun resetPassword(email: String): String = withContext(Dispatchers.IO) {
        val target = server ?: return@withContext NOT_CONFIGURED
        if (!validEmail(email)) return@withContext "Email không hợp lệ."
        try {
            target.api.recover(email.trim())
            "Nếu email này có tài khoản, thư đặt lại mật khẩu đã được gửi. Mở thư trên điện thoại rồi quay lại đăng nhập."
        } catch (e: AuthException) {
            e.message ?: ""
        }
    }

    /**
     * The page to open in the browser for Google sign-in, null without a server. The PKCE verifier is stored
     * because the process may die while the browser is in front.
     */
    fun googleSignInUrl(): String? {
        val target = server ?: return null
        val verifier = newPkceVerifier()
        repo.prefs.putString(KEY_VERIFIER, verifier)
        repo.prefs.putLong(KEY_VERIFIER_AT, now())
        _state.update { it.copy(lastError = null) }
        return authorizeUrl(target.url, pkceChallenge(verifier))
    }

    /** Finishes Google sign-in when the browser returns. The verifier is used once, whatever came back. */
    suspend fun handleAuthCallback(callback: AuthCallback) = withContext(Dispatchers.IO) {
        val verifier = repo.prefs.getString(KEY_VERIFIER)
        val age = now() - repo.prefs.getLong(KEY_VERIFIER_AT)
        repo.prefs.putString(KEY_VERIFIER, null)
        if (callback.error != null) {
            _state.update { it.copy(lastError = "Đăng nhập Google không thành công: ${callback.error}") }
            return@withContext
        }
        val code = callback.code
        val target = server
        // A code nobody asked for here is ignored.
        if (code == null || verifier == null || target == null) return@withContext
        if (age !in 0..PKCE_MAX_AGE_MS) {
            _state.update { it.copy(lastError = "Đăng nhập Google mất quá lâu, hãy bấm lại nút đăng nhập.") }
            return@withContext
        }
        try {
            if (start(target.api.exchangeCode(code, verifier, now()), target)) syncNow()
        } catch (e: AuthException) {
            _state.update { it.copy(lastError = "Đăng nhập Google không thành công: ${e.message}") }
        }
    }

    /** Waits for a running sync, then signs out. */
    suspend fun signOut() = mutex.withLock { signOutLocked() }

    /** Caller holds [mutex]. */
    private fun signOutLocked() {
        sessions.clear()
        session = null
        publish()
    }

    private suspend fun freshToken(force: Boolean): String {
        val api = server?.api ?: throw SyncException.Failed(NOT_CONFIGURED)
        val s = session ?: throw SyncException.Failed("Chưa đăng nhập.")
        if (!force && s.expiresAt - now() > 60_000) return s.accessToken
        val fresh = try {
            api.refresh(s.stored.refreshToken, now())
        } catch (e: AuthException) {
            if ("refresh token" in (e.message ?: "").lowercase()) throw SyncException.Unauthorized()
            throw SyncException.Failed(e.message ?: "")
        }
        sessions.save(fresh.stored)
        session = fresh
        return fresh.accessToken
    }

    /** Runs one sync now; returns an error message or null. */
    suspend fun syncNow(): String? = withContext(Dispatchers.IO) {
        if (server == null) return@withContext NOT_CONFIGURED
        if (!mutex.tryLock()) return@withContext null
        // Checked under the lock: an account or server change cannot slip in between this check and the sync.
        val api = server?.api
        if (api == null || session == null) {
            mutex.unlock()
            return@withContext if (api == null) NOT_CONFIGURED else "Chưa đăng nhập."
        }
        _state.update { it.copy(syncing = true) }
        val device = DeviceInfo("${Build.MANUFACTURER} ${Build.MODEL}".trim(), BuildConfig.VERSION_NAME)
        val error = try {
            try {
                SyncEngine.syncOnce(store, api, freshToken(false), device, now())
            } catch (e: SyncException.Unauthorized) {
                SyncEngine.syncOnce(store, api, freshToken(true), device, now())
            }
            repo.prefs.putLong("lastSync", now())
            null
        } catch (e: SyncException.Unauthorized) {
            signOutLocked()
            e.message
        } catch (e: SyncException) {
            e.message
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // A proxy answering 200 with HTML (JSONException), a database error...: show it, never crash the guard.
            "Đồng bộ lỗi: ${e.message ?: e.javaClass.simpleName}"
        } finally {
            lastSyncAt = now()
            mutex.unlock()
        }
        _state.update { it.copy(syncing = false, lastError = error) }
        publish()
        error
    }

    /** Called every minute while the screen is on, and by the background worker. */
    suspend fun maybeSync(minIntervalMs: Long = 60_000) {
        if (server == null || session == null || now() - lastSyncAt < minIntervalMs) return
        syncNow()
    }

    suspend fun devices(): List<DeviceRow> = withContext(Dispatchers.IO) {
        mutex.withLock {
            val api = server?.api ?: return@withLock emptyList()
            try {
                val me = repo.deviceId
                api.pull("devices", null, 0, freshToken(false), 100).map {
                    DeviceRow(it.optString("platform"), it.optString("name"), it.optLong("last_seen"), it.optString("id") == me)
                }
            } catch (e: SyncException) {
                emptyList()
            }
        }
    }

    /** Deletes the account's data on the server and the log on this phone, then signs out. */
    suspend fun deleteServerData(): String? = deleteOnServer("delete_my_data")

    /** Like [deleteServerData], and the account itself goes too. */
    suspend fun deleteAccount(): String? = deleteOnServer("delete_my_account")

    private suspend fun deleteOnServer(rpc: String): String? = withContext(Dispatchers.IO) {
        try {
            mutex.withLock {
                val api = server?.api ?: return@withLock NOT_CONFIGURED
                api.rpc(rpc, freshToken(false))
                // Internal wipe: not blocked by study mode. The server is empty now, so the next sign-in (even with
                // the same account) must upload everything again.
                repo.wipeLog()
                store.resetSyncState()
                signOutLocked()
                null
            }
        } catch (e: SyncException) {
            e.message
        }
    }
}

/** Background sync every 15 minutes when there is a network. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val sync = (applicationContext as DopaDamApp).sync
        sync.refreshConfig()
        sync.maybeSync(minIntervalMs = 0)
        return Result.success()
    }

    companion object {
        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("sync", ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
