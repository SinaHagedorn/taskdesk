package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem
import org.junit.Assert.assertEquals
import org.junit.Test

/** Unread rules, as web/unread.test.ts. */
class UnreadTest {
    private val later = Unread.FROM + 1000
    private fun t(seen: Map<String, Double>? = null, viewAt: Double = later, status: String = "input", busy: Boolean = false) =
        TaskItem("a", status = status, busy = busy, viewAt = viewAt, seen = seen)

    @Test fun rules() {
        assertEquals(true, Unread.isUnread(t(), ""))
        assertEquals(false, Unread.isUnread(t(viewAt = Unread.FROM - 1), ""))
        assertEquals(false, Unread.isUnread(t(seen = mapOf("" to later + 1)), ""))
        assertEquals(true, Unread.isUnread(t(seen = mapOf("" to -1.0), viewAt = 0.0), ""))
        assertEquals(true, Unread.isUnread(t(busy = true), ""))
        assertEquals(false, Unread.isUnread(t(status = "archived"), ""))
    }

    /** The open chat's task is marked read with every list load while it has news (#1106): a task the phone started
     *  turned bold with its first answer although its chat stayed open. */
    @Test fun openChatIsSeen() {
        // Created on the phone: seen at the create, then the turn ended (news later) while the chat was open.
        val answered = t(seen = mapOf("" to later), viewAt = later + 10_000)
        assertEquals(true, Unread.seeOpen(answered, "", starting = false))
        // Not while the phone still starts it (the server does not know it yet).
        assertEquals(false, Unread.seeOpen(t(), "", starting = true))
        // Nothing new since it was seen: no call.
        assertEquals(false, Unread.seeOpen(t(seen = mapOf("" to later + 1)), "", starting = false))
        // Marked unread right there (row menu beside the chat): it stays unread.
        assertEquals(false, Unread.seeOpen(t(seen = mapOf("" to -1.0)), "", starting = false))
        // Each person's own seen.
        assertEquals(true, Unread.seeOpen(t(seen = mapOf("bob" to later + 1)), "alice", starting = false))
        assertEquals(false, Unread.seeOpen(null, "", starting = false))
    }
}
