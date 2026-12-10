package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem

/** A Bot's work list (web/worklist.ts, docs/bots.md "Work list"): the order the web and the iPhone show it in. */
object WorkRules {
    private val rank = mapOf("doing" to 0, "backlog" to 1, "done" to 2)

    /** In progress, Backlog oldest first (old requests do not sink), then Done newest first (web sortWork). */
    fun sorted(list: List<TaskItem.WorkItem>?): List<TaskItem.WorkItem> =
        (list ?: emptyList()).sortedWith(
            compareBy<TaskItem.WorkItem> { rank[it.status] ?: 1 }
                .thenBy { if (it.status == "done") -(it.doneAt ?: it.updatedAt) else it.createdAt },
        )

    fun label(status: String): String = when (status) { "doing" -> tr("In progress"); "done" -> tr("Done"); else -> "Backlog" }

    /** The last run of a routine in words, when the run said nothing itself. */
    fun lastText(l: TaskItem.Workflow.Last): String =
        l.text.ifBlank { when (l.end) { "quiet" -> tr("Nothing new"); "failed" -> tr("Failed"); else -> tr("Reported") } }
}
