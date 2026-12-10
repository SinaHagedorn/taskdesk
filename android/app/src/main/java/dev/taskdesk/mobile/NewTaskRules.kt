package dev.taskdesk.mobile

/** A new task shown before Taskdesk has it (ios NewTaskView `pendingTask`, web NewSession.tsx). Pure, tested. */
object NewTaskRules {
    private val random = java.security.SecureRandom()

    /** The task's id, picked by the app: 8 hex digits like the server's own (store.ts isTaskId). */
    fun newId(): String = "%08x".format(random.nextInt())

    /** The list's title until Taskdesk names it: the first line, at most 80 characters. */
    fun title(text: String): String {
        val first = text.trim().lineSequence().firstOrNull().orEmpty()
        return when {
            first.isEmpty() -> tr("New task")
            first.length > 80 -> first.take(77) + "…"
            else -> first
        }
    }
}
