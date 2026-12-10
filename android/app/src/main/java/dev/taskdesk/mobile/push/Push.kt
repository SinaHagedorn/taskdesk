package dev.taskdesk.mobile.push

import android.content.Context
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessaging
import dev.taskdesk.mobile.BuildConfig
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.TaskdeskApp
import dev.taskdesk.mobile.api.Api
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/** The phone's FCM token on the server (POST /api/push, platform "fcm"), like ios/Taskdesk/Push.swift: with this phone's
 *  own switch (`muted`) and the kinds it does not want (`off`), both set in Settings › Notifications. */
object Push {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private const val PREFS = "push"
    private const val ENABLED = "enabled"
    private const val OFF = "off"

    private val _enabled = MutableStateFlow(true)
    private val _off = MutableStateFlow<Set<String>>(emptySet())
    private val _configured = MutableStateFlow<Boolean?>(null)
    private var loaded = false

    /** This phone's own switch: off, Taskdesk sends it nothing (server/push.ts `muted`). */
    val enabled: StateFlow<Boolean> get() = _enabled
    /** The kinds this phone does not want (server/push.ts `off`). Empty: every kind comes. */
    val off: StateFlow<Set<String>> get() = _off
    /** Whether Taskdesk can reach this phone (the last registration's `configured`; null: not known yet). */
    val configured: StateFlow<Boolean?> get() = _configured

    /** Reads the saved switches once (the first call that has a Context). */
    fun load(ctx: Context) {
        if (loaded) return
        loaded = true
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        _enabled.value = p.getBoolean(ENABLED, true)
        _off.value = p.getStringSet(OFF, emptySet())?.toSet().orEmpty()
    }

    /** Whether Android lets the app show notifications (Android 13+ asks; the person can turn it off any time). */
    fun osAllowed(ctx: Context) = NotificationManagerCompat.from(ctx).areNotificationsEnabled()

    /** Sends the current token, on every start, after pairing and after a switch changed (tokens can change). */
    fun register(ctx: Context, token: String? = null) {
        if (!TaskdeskApp.pushBuilt) return
        load(ctx)
        val pairing = Pairing.load(ctx)?.takeUnless { it.isDemo } ?: return
        scope.launch { send(ctx, pairing, token) }
    }

    private suspend fun send(ctx: Context, pairing: Pairing, token: String? = null) {
        runCatching {
            val t = token ?: fcmToken() ?: return
            val r = Api(pairing).registerPush(
                t, Build.MODEL ?: "Android", muted = NotifyKinds.muted(_enabled.value, osAllowed(ctx)), off = NotifyKinds.offList(_off.value),
                key = PushSeal.keyBase64(ctx), bundle = BuildConfig.APPLICATION_ID, project = BuildConfig.FCM_PROJECT_ID,
            )
            _configured.value = r
        }
    }

    /** The main switch. Kept when the server is not reachable now: the next start sends it. */
    fun setEnabled(ctx: Context, on: Boolean) {
        load(ctx)
        _enabled.value = on
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(ENABLED, on).apply()
        register(ctx)
    }

    /** One kind on or off. Kept when the server is not reachable now: the next start sends it. */
    fun setKind(ctx: Context, id: String, on: Boolean) {
        load(ctx)
        _off.value = if (on) _off.value - id else _off.value + id
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putStringSet(OFF, _off.value).apply()
        register(ctx)
    }

    /** A test notification to this person's phones (after sending the token again). Returns what to show. */
    suspend fun test(ctx: Context): String {
        val pairing = Pairing.load(ctx) ?: return dev.taskdesk.mobile.tr("Not connected.")
        send(ctx, pairing)
        val r = runCatching { Api(pairing).pushTest() }.getOrNull()
        return NotifyKinds.testResult(r?.first, r?.second)
    }

    /** The FCM token, or null when Firebase cannot give one now. */
    private suspend fun fcmToken(): String? = suspendCancellableCoroutine { c ->
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { c.resume(it) }
            .addOnFailureListener { c.resume(null) }
    }

    suspend fun unregister(ctx: Context, pairing: Pairing) {
        if (!TaskdeskApp.pushBuilt) return
        fcmToken()?.let { t -> runCatching { Api(pairing).removePush(t) } }
        _configured.value = null
        PushSeal.forget(ctx) // a new pairing gets a new key
    }
}
