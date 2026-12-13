package dev.taskdesk.mobile

import android.content.Context
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * Every tap the person feels goes through here (the iPhone's Haptics.swift): a light tick when a message is sent, a
 * firmer one on a long press that opens a menu. Settings › App › This device › Haptics turns them all off (this device only,
 * default on); the phone's own touch feedback setting still applies.
 */
object Haptics {
    val on = MutableStateFlow(true)

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("behavior", 0)
    fun load(ctx: Context) { on.value = prefs(ctx).getBoolean("haptics", true) }
    fun set(ctx: Context, v: Boolean) { on.value = v; prefs(ctx).edit().putBoolean("haptics", v).apply() }

    /** A message sent: a light tick. */
    fun send(h: HapticFeedback) { if (on.value) h.performHapticFeedback(HapticFeedbackType.TextHandleMove) }

    /** A long press that opens something (a menu, a pairing code held). */
    fun longPress(h: HapticFeedback) { if (on.value) h.performHapticFeedback(HapticFeedbackType.LongPress) }
}
