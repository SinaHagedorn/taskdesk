package dev.taskdesk.mobile.vault

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import dev.taskdesk.mobile.BuildConfig
import dev.taskdesk.mobile.MainActivity
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.json
import dev.taskdesk.mobile.secure.Crypto
import dev.taskdesk.mobile.tr
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.FormBody
import okhttp3.Request
import java.security.SecureRandom
import java.util.Base64

/**
 * The sign-in of a protected account (ios VaultOAuth): the provider's page in the browser (authorization code with
 * PKCE, a public client: no secret anywhere), back to [OAuthRedirect] on the app's own redirect, then the token
 * endpoint from here. Only the refresh token stays, on this phone (SecretStore); Taskdesk gets the provider and the
 * address.
 */
object OAuth {
    @Serializable
    data class Token(
        val access_token: String? = null,
        val refresh_token: String? = null,
        val expires_in: Int? = null,
        val scope: String? = null,
        val id_token: String? = null,
        val error: String? = null,
        val error_description: String? = null,
    ) {
        /** The address from the ID token (email, else Microsoft's preferred_username). */
        val email: String? get() = runCatching {
            val part = id_token!!.split('.')[1]
            val o = json.parseToJsonElement(String(Base64.getUrlDecoder().decode(part.padEnd((part.length + 3) / 4 * 4, '=')))).jsonObject
            (o["email"] ?: o["preferred_username"])?.jsonPrimitive?.content
        }.getOrNull()
    }

    private val random = SecureRandom()
    private fun b64url(b: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(b)
    fun verifier(): String = b64url(ByteArray(32).also(random::nextBytes))
    fun challenge(verifier: String): String = b64url(Crypto.sha256(verifier.toByteArray()))

    /** The redirect schemes this build answers (AndroidManifest: OAuthRedirect). */
    fun handles(redirectUri: String): Boolean {
        val scheme = redirectUri.substringBefore(':').lowercase()
        return scheme == "msauth.${BuildConfig.APPLICATION_ID}".lowercase() || (BuildConfig.GOOGLE_REDIRECT_SCHEME.isNotEmpty() && scheme == BuildConfig.GOOGLE_REDIRECT_SCHEME.lowercase())
    }

    private var waiting: CompletableDeferred<Uri>? = null
    private var waitingScheme: String? = null
    private var waitingState: String? = null

    /** The redirect came back (OAuthRedirect). Only the sign-in this app started takes it. */
    fun deliver(uri: Uri) {
        val w = waiting ?: return
        if (uri.scheme?.lowercase() != waitingScheme) return
        // Any app can open the redirect: only the answer to this sign-in (its state) ends the wait.
        if (uri.getQueryParameter("state") != waitingState) return
        waiting = null
        w.complete(uri)
    }

    /** Opens the provider's sign-in page and waits (10 minutes at most) for its redirect. Returns the code. */
    /** The providers' own endpoints, fixed in the app: the server names the provider, never where tokens go. */
    private val ENDPOINTS = mapOf(
        "microsoft" to ("https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize" to "https://login.microsoftonline.com/consumers/oauth2/v2.0/token"),
        "google" to ("https://accounts.google.com/o/oauth2/v2/auth" to "https://oauth2.googleapis.com/token"),
    )
    private fun endpoints(p: VaultProvider) = ENDPOINTS[p.id] ?: throw IllegalStateException(tr("Unknown provider {id}.", "id" to p.id))

    /** What a read approval may hold (server/vault.ts SCOPES.read, plus the sign-in's identity scopes). */
    private val READ = mapOf(
        "google" to listOf("gmail", "drive", "calendar", "documents", "spreadsheets", "presentations", "contacts", "tasks").map { "https://www.googleapis.com/auth/$it.readonly" },
        "microsoft" to listOf("Mail.Read", "Files.Read", "Calendars.Read", "Contacts.Read", "Tasks.Read", "Notes.Read", "User.Read").map { "https://graph.microsoft.com/$it" },
    )
    private val IDENTITY = setOf("openid", "email", "profile", "offline_access", "https://www.googleapis.com/auth/userinfo.email", "https://www.googleapis.com/auth/userinfo.profile")
    fun readScopes(id: String): List<String> = READ[id] ?: throw IllegalStateException(tr("Unknown provider {id}.", "id" to id))
    private fun norm(s: String) = s.lowercase().removePrefix("https://graph.microsoft.com/")
    /** The token's scopes (the provider's answer) are all read scopes; an answer without scopes counts as more. */
    fun onlyReads(id: String, granted: String?): Boolean {
        val ok = (readScopes(id) + IDENTITY).map(::norm).toSet()
        val got = granted?.split(' ')?.filter { it.isNotBlank() } ?: return false
        return got.isNotEmpty() && got.all { norm(it) in ok }
    }

    /** Why a read-only sign-in or approval got more: the account once gave this app writing (another phone, an earlier
     *  connector with writing), and the provider puts every scope the account granted into each token. */
    fun moreThanRead(p: VaultProvider): String = p.name.substringBefore(" (").let { name ->
        when (p.id) {
            "microsoft" -> tr("{name} gave more than read access: this account once allowed Taskdesk to write (an earlier connection with writing, maybe on another phone), and {name} now puts that into every sign-in. Nothing was sent. Add it with writing, or first remove Taskdesk's access in your {name} account (account.live.com/consent/Manage, or myapps.microsoft.com for a work account) and add it again.", "name" to name)
            "google" -> tr("{name} gave more than read access: this account once allowed Taskdesk to write (an earlier connection with writing, maybe on another phone), and {name} now puts that into every sign-in. Nothing was sent. Add it with writing, or first remove Taskdesk's access in your {name} account (myaccount.google.com/connections) and add it again.", "name" to name)
            else -> tr("{name} gave more than read access: this account once allowed Taskdesk to write (an earlier connection with writing, maybe on another phone), and {name} now puts that into every sign-in. Nothing was sent. Add it with writing, or first remove Taskdesk's access in your {name} account and add it again.", "name" to name)
        }
    }

    suspend fun authorize(ctx: Context, p: VaultProvider, scope: String, verifier: String): String {
        if (!handles(p.redirectUri)) throw IllegalStateException(tr("This app build cannot take {name}'s sign-in back (redirect {redirect}). Set it up on the server for Android (docs/android.md, Protected).", "name" to p.name, "redirect" to p.redirectUri.substringBefore(':')))
        val state = verifier()
        val u = Uri.parse(endpoints(p).first).buildUpon()
            .appendQueryParameter("client_id", p.clientId)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter("redirect_uri", p.redirectUri)
            .appendQueryParameter("scope", scope)
            .appendQueryParameter("code_challenge", challenge(verifier))
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("state", state)
            .apply { p.authorizeExtra.forEach { (k, v) -> appendQueryParameter(k, v) } }
            .build()
        val d = CompletableDeferred<Uri>()
        waiting?.cancel()
        waiting = d
        waitingScheme = p.redirectUri.substringBefore(':').lowercase()
        waitingState = state
        ctx.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        val back = try { withTimeout(10 * 60_000L) { d.await() } } finally { if (waiting === d) waiting = null }
        if (back.getQueryParameter("state") != state) throw IllegalStateException(tr("The sign-in did not finish."))
        return back.getQueryParameter("code") ?: throw IllegalStateException(back.getQueryParameter("error_description") ?: back.getQueryParameter("error") ?: tr("The sign-in did not finish."))
    }

    /** One call to the token endpoint (form encoded, no secret: a public client). */
    suspend fun token(p: VaultProvider, fields: Map<String, String>): Token = withContext(Dispatchers.IO) {
        val form = FormBody.Builder().apply { (fields + ("client_id" to p.clientId)).filter { it.value.isNotEmpty() }.forEach { (k, v) -> add(k, v) } }.build()
        Api.http.newCall(Request.Builder().url(endpoints(p).second).post(form).build()).execute().use { r ->
            val t = runCatching { json.decodeFromString(Token.serializer(), r.body?.string().orEmpty()) }.getOrElse { throw IllegalStateException(tr("The provider answered {code}.", "code" to r.code)) }
            if (t.error != null) throw IllegalStateException(t.error_description ?: t.error)
            t
        }
    }
}

/**
 * The provider sends the browser back here (msauth.<app id>://auth, or the Google client's reversed id). It hands the
 * address to [OAuth] and brings the app back to the front.
 */
class OAuthRedirect : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent?.data?.let(OAuth::deliver)
        startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP))
        finish()
    }
}
