package dev.taskdesk.mobile.push

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import dev.taskdesk.mobile.Drafts
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.api.Api
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The buttons of a notification (the iPhone's categories, server push.ts categoryOf): `td-ask-option` answers the open
 * card with its first option (the agent's recommendation), `td-done` archives the task; every task's card has Reply (typed
 * right in the notification, answering its open card like the reply box) and Remind in 1 hour. Runs without opening the app.
 */
class NotificationActions : BroadcastReceiver() {
    companion object {
        const val ANSWER = "dev.taskdesk.mobile.ANSWER"
        const val ARCHIVE = "dev.taskdesk.mobile.ARCHIVE"
        const val REPLY = "dev.taskdesk.mobile.REPLY"
        const val REMIND = "dev.taskdesk.mobile.REMIND"
        /** The RemoteInput key of Reply's text. */
        const val REPLY_TEXT = "reply"
        const val TASK = "taskId"
        const val ASK = "askId"
        const val TEXT = "answer"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val taskId = intent.getStringExtra(TASK) ?: return
        val pairing = Pairing.load(context) ?: return
        val typed = if (intent.action == REPLY) RemoteInput.getResultsFromIntent(intent)?.getCharSequence(REPLY_TEXT)?.toString()?.trim() else null
        val done = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            val result = runCatching {
                val api = Api(pairing)
                when (intent.action) {
                    ANSWER -> api.reply(taskId, intent.getStringExtra(TEXT) ?: return@runCatching, askId = intent.getStringExtra(ASK))
                    ARCHIVE -> api.action(taskId, "archive")
                    REPLY -> {
                        if (typed.isNullOrEmpty()) return@runCatching
                        api.reply(taskId, typed, askId = intent.getStringExtra(ASK))
                    }
                    REMIND -> api.action(taskId, "remind", mapOf("until" to System.currentTimeMillis() + 3_600_000))
                }
            }
            withContext(Dispatchers.Main) {
                // The notification goes either way after Reply (it would spin on); a reply that did not go out waits in
                // the task's reply box (Drafts.kt).
                if (result.isSuccess || intent.action == REPLY) NotificationManagerCompat.from(context).cancel(taskId, 1)
                if (result.isFailure) {
                    if (!typed.isNullOrEmpty()) Drafts.restore(context, taskId, typed)
                    val why = result.exceptionOrNull()?.message ?: dev.taskdesk.mobile.tr("Did not go through.")
                    Toast.makeText(context, if (!typed.isNullOrEmpty()) dev.taskdesk.mobile.tr("Not sent: {why} Your reply waits in the task.", "why" to why) else why, Toast.LENGTH_LONG).show()
                }
            }
            done.finish()
        }
    }
}
