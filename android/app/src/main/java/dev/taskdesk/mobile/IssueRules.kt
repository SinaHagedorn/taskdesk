package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.Issue
import dev.taskdesk.mobile.api.TaskItem

/**
 * The Issues tab's rules (web/issues.ts, the web's Issues page web/Issues.tsx, ios/Taskdesk/Issues.swift): statuses,
 * the board's lanes, the list's order, the filters and the search. Pure, tested in IssueRulesTest.
 */
object IssueRules {
    val STATUSES = listOf("backlog", "todo", "progress", "review", "done", "canceled")
    private val NAMES = mapOf("backlog" to "Todo", "todo" to "To do", "progress" to "Doing", "review" to "To check", "done" to "Done", "canceled" to "Won't do")
    val PRIORITIES = listOf("No priority", "Urgent", "High", "Medium", "Low")
    /** The list's sections by status: active work first (web/issues.ts LIST_ORDER); Done and Canceled fold below. */
    val LIST_ORDER = listOf("progress", "review", "todo", "backlog", "done", "canceled")
    /** The board's Done lane shows the issues done in the last 14 days, unless "Show older". */
    const val RECENT_MS = 14 * 86_400_000.0

    /** A status's name in the app's language. */
    fun name(status: String) = NAMES[status]?.let { tr(it) } ?: status.replaceFirstChar { it.uppercase() }
    /** A priority's name in the app's language. */
    fun priorityName(p: Int) = tr(PRIORITIES.getOrElse(p) { PRIORITIES[0] })
    fun closed(i: Issue) = i.status == "done" || i.status == "canceled"

    /** The board's lanes; the phone shows one at a time (segments Backlog · You · Agents · Done). */
    enum class Lane(private val en: String) {
        BACKLOG("Todo"), PEOPLE("I do it"), AGENTS("Agent does it"), DONE("Done"); // i18n-ignore (English keys; `label` translates)

        val label: String get() = tr(en)
    }

    /** web/issues.ts laneOf: Done (also canceled), Agents (an agent does it), Backlog (nobody does it yet), else the
     *  people's lane (a person does it). */
    fun laneOf(status: String, assignee: String?): Lane = when {
        status == "done" || status == "canceled" -> Lane.DONE
        assignee == "agent" -> Lane.AGENTS
        assignee.isNullOrEmpty() -> Lane.BACKLOG
        else -> Lane.PEOPLE
    }
    fun laneOf(i: Issue) = laneOf(i.status, i.assignee)

    /** web/issues.ts byPriority: urgent first by priority (none last), then the manual order (smaller first), newest first. */
    val byPriority: Comparator<Issue> = Comparator { a, b ->
        fun p(x: Issue) = if (x.priority == 0) 5 else x.priority
        p(a).compareTo(p(b)).takeIf { it != 0 } ?: a.order.compareTo(b.order).takeIf { it != 0 } ?: b.at.compareTo(a.at)
    }

    /** Last done first (web/issues.ts byDone). */
    val byDone: Comparator<Issue> = Comparator { a, b -> (b.doneAt ?: b.updatedAt).compareTo(a.doneAt ?: a.updatedAt) }

    /** The manual order of a board lane (smaller first), newest first. */
    private val manual: Comparator<Issue> = Comparator { a, b -> a.order.compareTo(b.order).takeIf { it != 0 } ?: b.at.compareTo(a.at) }

    /** How open to-dos are ordered, like Linear's Display › Ordering (web/issues.ts ORDERINGS, `sorter`); Priority by
     *  default. Done stays last done first. */
    enum class OrderBy(private val en: String) {
        PRIORITY("Priority"), MANUAL("Manual"), DUE("Due date"), CREATED("Created"), UPDATED("Updated"), TITLE("Title"); // i18n-ignore (English keys; `label` translates)

        val label: String get() = tr(en)
    }

    /** The compare of an ordering (web/issues.ts `sorter`): ties go by priority, then the manual order. */
    fun sorter(o: OrderBy): Comparator<Issue> = when (o) {
        OrderBy.PRIORITY -> byPriority
        OrderBy.MANUAL -> manual
        OrderBy.DUE -> Comparator { a, b ->
            val x = a.due; val y = b.due
            when {
                x != null && y != null && x != y -> x.compareTo(y)
                x != null && y == null -> -1
                x == null && y != null -> 1
                else -> byPriority.compare(a, b)
            }
        }
        OrderBy.CREATED -> Comparator { a, b -> b.at.compareTo(a.at).takeIf { it != 0 } ?: manual.compare(a, b) }
        OrderBy.UPDATED -> Comparator { a, b -> b.updatedAt.compareTo(a.updatedAt).takeIf { it != 0 } ?: manual.compare(a, b) }
        OrderBy.TITLE -> Comparator { a, b -> String.CASE_INSENSITIVE_ORDER.compare(a.text, b.text).takeIf { it != 0 } ?: byPriority.compare(a, b) }
    }

    /** One lane's issues: Done last done first, the others in the chosen ordering (Priority by default). */
    fun lane(issues: List<Issue>, lane: Lane, order: OrderBy = OrderBy.PRIORITY): List<Issue> {
        val items = issues.filter { laneOf(it) == lane }
        return if (lane == Lane.DONE) items.sortedWith(byDone) else items.sortedWith(sorter(order))
    }

    /** Done in the last 14 days (the Done lane without "Show older"). */
    fun recentDone(i: Issue, now: Double = System.currentTimeMillis().toDouble()) = now - (i.doneAt ?: i.updatedAt) < RECENT_MS

    /** The list view: one section per status with issues, in LIST_ORDER; done and canceled last done first. */
    fun sections(issues: List<Issue>, order: OrderBy = OrderBy.PRIORITY): List<Pair<String, List<Issue>>> = LIST_ORDER.mapNotNull { s ->
        val rows = issues.filter { it.status == s }
        if (rows.isEmpty()) null else s to rows.sortedWith(if (s == "done" || s == "canceled") byDone else sorter(order))
    }

    /** Search (web/issues.ts matches): every word must be in the key, the title, the notes or a label. */
    fun matches(i: Issue, q: String): Boolean {
        val words = q.lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return true
        val hay = "${i.key} ${i.text} ${i.notes.orEmpty()} ${i.labels.joinToString(" ")}".lowercase()
        return words.all { hay.contains(it) }
    }

    /** Who: Mine (I do it or made it, like the web's Mine), Agents (an agent does it), All. */
    enum class Who(private val en: String) {
        MINE("Mine"), AGENTS("Agents"), ALL("All"); // i18n-ignore (English keys; `label` translates)

        val label: String get() = tr(en)
    }

    /** What shows: the who filter, the group chip (null: all) and the search. */
    fun filter(issues: List<Issue>, who: Who, group: String?, query: String, me: String): List<Issue> = issues.filter { i ->
        (group == null || i.group == group) &&
            when (who) {
                Who.MINE -> i.assignee == me || i.creator == me
                Who.AGENTS -> i.assignee == "agent"
                Who.ALL -> true
            } &&
            matches(i, query)
    }

    /** The live state of the task an agent does an issue in, for its row. */
    enum class AgentState(private val en: String) {
        WORKING("Agent on it"), NEEDS("Agent needs you"), FINISHED("Agent finished"), IDLE("Agent idle"); // i18n-ignore (English keys; `text` translates)

        val text: String get() = tr(en)
    }

    fun agentState(task: TaskItem?): AgentState? = when {
        task == null -> null
        task.status == "archived" -> AgentState.FINISHED
        ViewRule.needsYou(task) -> AgentState.NEEDS
        task.busy || task.status == "working" -> AgentState.WORKING
        else -> AgentState.IDLE
    }

    /** "You", a teammate's name, "Agent" or "Nobody yet". */
    fun assigneeName(a: String?, me: String, people: List<dev.taskdesk.mobile.api.IssuePerson>): String = when {
        a.isNullOrEmpty() -> tr("Nobody yet")
        a == "agent" -> tr("Agent")
        a == me -> tr("You")
        else -> people.firstOrNull { it.id == a }?.name ?: a
    }

    /** A new issue (the + button), like the web's quick add: without group and labels it goes with `tidy`, so a small
     *  model names, files and labels it. From the You lane or Mine it is mine (Todo), else the backlog. */
    fun newIssueBody(title: String, notes: String, status: String, priority: Int, assignee: String?, group: String?, labels: List<String>, due: String? = null, remind: List<Int> = emptyList()): Map<String, Any?> = buildMap {
        put("title", title.trim())
        if (notes.isNotBlank()) put("notes", notes.trim())
        put("status", status)
        put("priority", priority)
        // "agent" is not set here: the agent's task is started after the add (Store.startAgent).
        put("assignee", assignee?.takeIf { it != "agent" })
        if (group != null) put("group", group)
        if (labels.isNotEmpty()) put("labels", labels)
        // A due date and its reminder steps (server/todos.ts sends them), as the iPhone's to-do editor.
        if (due != null) { put("due", due); if (remind.isNotEmpty()) put("remind", remind) }
        if (group == null && labels.isEmpty()) put("tidy", true)
    }
}
