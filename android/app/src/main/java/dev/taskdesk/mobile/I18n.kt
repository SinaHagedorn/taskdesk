package dev.taskdesk.mobile

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive

// The app's language, the same per-person setting the web uses (`language` in /api/me, web/i18n.ts): English or German.
// English text is the key; the German lives in assets/i18n/de-*.json (one file per area, merged at start).
// Call tr("Settings") for every text a person reads; tr("Hi {name}", "name" to n) fills {marks}.
// A key may carry a context after "##" when one English word needs two German ones: tr("Archive##verb").
// scripts/i18n-phone-scan.mjs lists text that does not go through tr(); web/i18n-phone.test.ts runs it.
// tr() reads Compose state, so a language change draws every screen again.

enum class Lang(val code: String) { EN("en"), DE("de") }

object I18n {
    private const val KEY = "taskdesk-lang"
    var lang by mutableStateOf(Lang.EN)
        private set
    var german: Map<String, String> = emptyMap()
        private set

    /** At start: the saved language and every assets/i18n/de-*.json. */
    fun init(ctx: Context) {
        val prefs = ctx.getSharedPreferences("i18n", Context.MODE_PRIVATE)
        lang = langOf(prefs.getString(KEY, null))
        val files = ctx.assets.list("i18n")?.filter { it.startsWith("de-") && it.endsWith(".json") }.orEmpty()
        german = files.fold(mutableMapOf()) { acc, f -> acc.apply { putAll(parse(ctx.assets.open("i18n/$f").bufferedReader().use { it.readText() })) } }
    }

    /** The language from the server (/api/me) or the person's pick in Settings › App › Language. */
    fun set(ctx: Context, code: String?) {
        val next = langOf(code)
        ctx.getSharedPreferences("i18n", Context.MODE_PRIVATE).edit().putString(KEY, next.code).apply()
        if (next != lang) lang = next
    }

    fun langOf(code: String?) = if (code == "de") Lang.DE else Lang.EN

    /** One dictionary file: {"English": "Deutsch", …}. */
    fun parse(text: String): Map<String, String> =
        (Json.parseToJsonElement(text) as JsonObject).mapValues { it.value.jsonPrimitive.content }

    /** The locale for dates and numbers in the app's language. */
    val locale: java.util.Locale get() = if (lang == Lang.DE) java.util.Locale.GERMANY else java.util.Locale.UK
}

/** The English part of a key ("Archive##verb" → "Archive"). */
fun englishOf(key: String): String = key.substringBefore("##")

/** Pure: the text of `key` in `lang` with its {marks} filled (tested in I18nTest). */
fun translate(lang: Lang, key: String, german: Map<String, String>, vararg vars: Pair<String, Any?>): String {
    var text = if (lang == Lang.DE) german[key] ?: englishOf(key) else englishOf(key)
    for ((k, v) in vars) text = text.replace("{$k}", v.toString())
    return text
}

/** The text of `key` in the app's language, with its {marks} filled. */
fun tr(key: String, vararg vars: Pair<String, Any?>): String = translate(I18n.lang, key, I18n.german, *vars)
