package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.Issue
import dev.taskdesk.mobile.api.IssueList
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Issues tab's rules, with the cases of server/issues.test.ts for the shared ones (web/issues.ts). */
class IssueRulesTest {
    private fun i(key: String, status: String = "todo", assignee: String? = null, priority: Int = 0, order: Double = 0.0, at: Double = 1.0,
                  due: String? = null, doneAt: Double? = null, updatedAt: Double = at, labels: List<String> = emptyList(), notes: String? = null,
                  group: String? = null, creator: String = "ann", text: String = key) =
        Issue(id = key, key = key, text = text, status = status, assignee = assignee, priority = priority, order = order, at = at, due = due,
            doneAt = doneAt, updatedAt = updatedAt, labels = labels, notes = notes, group = group, creator = creator)

    @Test fun lanes() {
        // server/issues.test.ts
        assertEquals(IssueRules.Lane.BACKLOG, IssueRules.laneOf("backlog", null))
        assertEquals(IssueRules.Lane.PEOPLE, IssueRules.laneOf("backlog", "ann"))
        assertEquals(IssueRules.Lane.BACKLOG, IssueRules.laneOf("todo", null))
        assertEquals(IssueRules.Lane.AGENTS, IssueRules.laneOf("review", "agent"))
        assertEquals(IssueRules.Lane.DONE, IssueRules.laneOf("canceled", "agent"))
        assertEquals(IssueRules.Lane.DONE, IssueRules.laneOf("done", null))
        assertEquals(IssueRules.Lane.BACKLOG, IssueRules.laneOf("progress", ""))
    }

    @Test fun byPriority() {
        // server/issues.test.ts: urgent first, then the manual order, none last.
        val list = listOf(i("none", priority = 0), i("low", priority = 4), i("urgent-late", priority = 1, order = 5.0), i("urgent-early", priority = 1, order = -5.0))
        assertEquals(listOf("urgent-early", "urgent-late", "low", "none"), list.sortedWith(IssueRules.byPriority).map { it.key })
        // Same priority and order: newest first.
        assertEquals(listOf("new", "old"), listOf(i("old", at = 1.0), i("new", at = 2.0)).sortedWith(IssueRules.byPriority).map { it.key })
    }

    @Test fun laneOrder() {
        val all = listOf(
            i("b2", "backlog", order = 2.0), i("b1", "backlog", order = 1.0),
            i("p-nodue", "todo", "ann", at = 9.0), i("p-late", "todo", "ann", due = "2026-12-20"), i("p-soon", "progress", "bob", due = "2026-12-08T10:00"),
            i("a2", "progress", "agent", order = 0.0, at = 1.0), i("a1", "review", "agent", order = 0.0, at = 5.0),
            i("d-old", "done", doneAt = 10.0), i("d-new", "canceled", doneAt = 20.0), i("d-upd", "done", updatedAt = 15.0),
        )
        assertEquals(listOf("b1", "b2"), IssueRules.lane(all, IssueRules.Lane.BACKLOG).map { it.key })
        assertEquals(listOf("p-soon", "p-late", "p-nodue"), IssueRules.lane(all, IssueRules.Lane.PEOPLE, IssueRules.OrderBy.DUE).map { it.key })
        assertEquals(listOf("a1", "a2"), IssueRules.lane(all, IssueRules.Lane.AGENTS).map { it.key })
        assertEquals(listOf("d-new", "d-upd", "d-old"), IssueRules.lane(all, IssueRules.Lane.DONE).map { it.key })
    }

    @Test fun orderings() {
        // The same lane as server/issues.test.ts (web/issues.ts sorter) and the iPhone's IssueRulesTests.
        val lane = listOf(
            i("a", "todo", "me", priority = 3, order = 2.0, at = 10.0, due = "2026-12-20", updatedAt = 50.0, text = "banana"),
            i("b", "todo", "me", priority = 1, order = 3.0, at = 30.0, updatedAt = 20.0, text = "Apple"),
            i("c", "todo", "me", priority = 0, order = 1.0, at = 20.0, due = "2026-12-12", updatedAt = 40.0, text = "cherry"),
        )
        fun by(o: IssueRules.OrderBy) = IssueRules.lane(lane, IssueRules.Lane.PEOPLE, o).joinToString("") { it.key }
        assertEquals("bac", IssueRules.lane(lane, IssueRules.Lane.PEOPLE).joinToString("") { it.key })
        assertEquals("bac", by(IssueRules.OrderBy.PRIORITY))
        assertEquals("cab", by(IssueRules.OrderBy.MANUAL))
        assertEquals("cab", by(IssueRules.OrderBy.DUE))
        assertEquals("bca", by(IssueRules.OrderBy.CREATED))
        assertEquals("acb", by(IssueRules.OrderBy.UPDATED))
        assertEquals("bac", by(IssueRules.OrderBy.TITLE))
    }

    @Test fun recentDone() {
        val now = 100 * 86_400_000.0
        assertTrue(IssueRules.recentDone(i("x", "done", doneAt = now - 13 * 86_400_000.0), now))
        assertFalse(IssueRules.recentDone(i("x", "done", doneAt = now - 15 * 86_400_000.0), now))
        // Without doneAt the last change counts.
        assertTrue(IssueRules.recentDone(i("x", "done", updatedAt = now - 1000), now))
    }

    @Test fun sections() {
        val all = listOf(i("t", "todo"), i("p2", "progress", priority = 3), i("p1", "progress", priority = 1), i("d1", "done", doneAt = 1.0), i("d2", "done", doneAt = 2.0), i("r", "review"))
        val s = IssueRules.sections(all)
        assertEquals(listOf("progress", "review", "todo", "done"), s.map { it.first })
        assertEquals(listOf("p1", "p2"), s[0].second.map { it.key })
        assertEquals(listOf("d2", "d1"), s[3].second.map { it.key })
    }

    @Test fun search() {
        // server/issues.test.ts
        assertTrue(IssueRules.matches(i("TD-3", text = "Ship the board", labels = listOf("ui")), "td-3 board"))
        assertFalse(IssueRules.matches(i("TD-3", text = "Ship the board", labels = listOf("ui")), "board api"))
        assertTrue(IssueRules.matches(i("TD-3", text = "Ship", notes = "Needs the API key"), "api  KEY"))
        assertTrue(IssueRules.matches(i("TD-3", labels = listOf("bug")), "BUG"))
        assertTrue(IssueRules.matches(i("TD-3"), "   "))
    }

    @Test fun filter() {
        val all = listOf(
            i("mine", "todo", "me", group = "g1"), i("made", "backlog", null, creator = "me"), i("ann", "todo", "ann", group = "g1"),
            i("agent", "progress", "agent", group = "g2", text = "Rate limit"),
        )
        fun keys(who: IssueRules.Who, group: String? = null, q: String = "") = IssueRules.filter(all, who, group, q, "me").map { it.key }
        assertEquals(listOf("mine", "made"), keys(IssueRules.Who.MINE))
        assertEquals(listOf("agent"), keys(IssueRules.Who.AGENTS))
        assertEquals(listOf("mine", "made", "ann", "agent"), keys(IssueRules.Who.ALL))
        assertEquals(listOf("mine", "ann"), keys(IssueRules.Who.ALL, "g1"))
        assertEquals(listOf("agent"), keys(IssueRules.Who.ALL, q = "rate"))
    }

    @Test fun agentState() {
        assertNull(IssueRules.agentState(null))
        assertEquals(IssueRules.AgentState.WORKING, IssueRules.agentState(TaskItem("t", status = "working", busy = true)))
        assertEquals(IssueRules.AgentState.NEEDS, IssueRules.agentState(TaskItem("t", status = "input", pending = "ask", asking = true)))
        assertEquals(IssueRules.AgentState.FINISHED, IssueRules.agentState(TaskItem("t", status = "archived")))
        assertEquals(IssueRules.AgentState.IDLE, IssueRules.agentState(TaskItem("t", status = "input")))
    }

    @Test fun newIssue() {
        // Like the web's quick add: no group and no labels → tidy.
        val quick = IssueRules.newIssueBody(" Fix it ", "", "backlog", 0, null, null, emptyList())
        assertEquals(true, quick["tidy"])
        assertEquals("Fix it", quick["title"])
        assertFalse("notes" in quick)
        val filed = IssueRules.newIssueBody("Fix it", "why", "todo", 2, "me", "g1", emptyList())
        assertFalse("tidy" in filed)
        assertEquals("g1", filed["group"])
        assertFalse("tidy" in IssueRules.newIssueBody("Fix it", "", "todo", 2, null, null, listOf("bug")))
        // "Agent" is not sent: the app starts the agent's task after the add.
        assertNull(IssueRules.newIssueBody("Fix it", "", "progress", 0, "agent", null, emptyList())["assignee"])
    }

    @Test fun names() {
        assertEquals("Doing", IssueRules.name("progress"))
        assertEquals("Urgent", IssueRules.priorityName(1))
        assertEquals("No priority", IssueRules.priorityName(9))
        val people = listOf(dev.taskdesk.mobile.api.IssuePerson("me", "Tim"), dev.taskdesk.mobile.api.IssuePerson("ann", "Ann"))
        assertEquals("You", IssueRules.assigneeName("me", "me", people))
        assertEquals("Ann", IssueRules.assigneeName("ann", "me", people))
        assertEquals("Agent", IssueRules.assigneeName("agent", "me", people))
        assertEquals("Nobody yet", IssueRules.assigneeName(null, "me", people))
    }

    @Test fun parsesTheServerList() {
        // GET /api/issues with fields the app does not read (activity, ext, aliases).
        val text = """{"issues":[{"id":"a1","key":"TD-1","aliases":["I-1"],"text":"Ship","status":"progress","priority":2,"labels":["ui"],"group":"g1",
            "assignee":"agent","creator":"me","agentTask":"deadbeef","order":-1,"activity":[{"at":1,"by":"me","what":"made"}],"ext":{"linear":"LIN-1"},"at":5,"updatedAt":6}],
            "groups":[{"id":"g1","name":"Taskdesk","color":"#2b6cb0","key":"TD","owner":"me","shared":true}],"labels":[{"name":"ui","color":"#8b5cf6"}],
            "people":[{"id":"me","name":"You"}],"me":"me"}"""
        val l = json.decodeFromString(IssueList.serializer(), text)
        assertEquals("TD-1", l.issues[0].key)
        assertEquals("deadbeef", l.issues[0].agentTask)
        assertEquals(IssueRules.Lane.AGENTS, IssueRules.laneOf(l.issues[0]))
        assertEquals("TD", l.groups[0].key)
        assertEquals("me", l.me)
    }

    @Test fun demoAnswersIssues() {
        Demo.reset()
        val l = json.decodeFromString(IssueList.serializer(), Demo.handle("/api/issues", "GET", null))
        assertTrue(l.issues.size >= 8)
        assertTrue(IssueRules.Lane.entries.all { lane -> IssueRules.lane(l.issues, lane).isNotEmpty() })
        val backlog = IssueRules.lane(l.issues, IssueRules.Lane.BACKLOG).first()
        Demo.handle("/api/issues/${backlog.key}", "POST", """{"status":"done"}""")
        Demo.handle("/api/tasks", "POST", """{"todo":{"id":"${IssueRules.lane(l.issues, IssueRules.Lane.BACKLOG)[1].id}"}}""")
        val after = json.decodeFromString(IssueList.serializer(), Demo.handle("/api/issues", "GET", null))
        assertEquals("done", after.issues.first { it.id == backlog.id }.status)
        val started = after.issues.first { it.id == IssueRules.lane(l.issues, IssueRules.Lane.BACKLOG)[1].id }
        assertEquals(IssueRules.Lane.AGENTS, IssueRules.laneOf(started))
        assertTrue(started.agentTask != null)
        val added = json.decodeFromString(Issue.serializer(), Demo.handle("/api/issues", "POST", """{"title":"New one","tidy":true}"""))
        assertEquals("I-1", added.key)
    }
}
