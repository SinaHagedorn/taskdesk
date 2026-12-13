package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.VoiceMeta

/** A voice bubble's line and its button, the same rule as web/voice.ts `voiceBubble` and the iPhone's `VoiceBubble.look`
 *  (web/voicebubble.cases.json, `VoiceRulesTest`): Cancel while it transcribes (POST voice-cancel), Transcribe again once
 *  it failed, was cancelled or heard nothing (POST voice-retry; #1254). A message still on its way (no id yet) is not on
 *  the service: nothing to stop or transcribe again. */
object VoiceRules {
    enum class Note { TRANSCRIBING, EMPTY, CANCELLED, STOPPED, FAILED, TEXT }
    enum class Action { CANCEL, RETRY }

    data class Look(val note: Note, val action: Action?)

    fun look(v: VoiceMeta): Look {
        val note = when (v.state) {
            "pending" -> Note.TRANSCRIBING
            "empty" -> Note.EMPTY
            "failed" -> when (v.error) {
                "Cancelled" -> Note.CANCELLED
                "Stopped" -> Note.STOPPED
                else -> Note.FAILED
            }
            else -> Note.TEXT
        }
        val onService = !v.id.isNullOrEmpty() && v.id != "local"
        val action = when {
            !onService -> null
            note == Note.TRANSCRIBING -> Action.CANCEL
            note == Note.TEXT -> null
            else -> Action.RETRY
        }
        return Look(note, action)
    }
}
