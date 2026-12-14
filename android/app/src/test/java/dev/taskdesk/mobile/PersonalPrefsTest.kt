package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.api.json
import dev.taskdesk.mobile.ui.listFor
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The person's own list settings the phone applies like the web (web/App.tsx, web/priority.ts rankFirst, web/features.ts). */
class PersonalPrefsTest {
    private val now = 1_800_000_000_000.0
    private fun obj(s: String): JsonObject = json.parseToJsonElement(s).jsonObject
    private fun tasks(s: String): List<TaskItem> = json.decodeFromString(ListSerializer(TaskItem.serializer()), s)

    @Test fun `reads the server's answer, defaults for what it leaves out`() {
        val p = PersonalPrefs.of(obj("""{"smartOrder":true,"bots":false,"onlyMine":true,"sameTask":true,"features":{"developer":false,"inbox":true},"gitSeen":true}"""))
        assertTrue(p.smartOrder); assertFalse(p.bots); assertTrue(p.onlyMine)
        assertEquals(mapOf("developer" to false, "inbox" to true), p.features)
        assertFalse(p.developer)
        val d = PersonalPrefs.of(obj("{}"))
        assertFalse(d.smartOrder); assertTrue(d.bots); assertFalse(d.onlyMine)
        // An older server that says nothing of the modules: Developer shows, as before.
        assertNull(d.features); assertTrue(d.developer)
        assertTrue(PersonalPrefs().developer)
    }

    @Test fun `Developer follows the person's switch, else whether a task ran in a git folder`() {
        assertTrue(PersonalPrefs.of(obj("""{"features":{},"gitSeen":true}""")).developer)
        assertFalse(PersonalPrefs.of(obj("""{"features":{},"gitSeen":false}""")).developer)
        assertFalse(PersonalPrefs.of(obj("""{"gitSeen":false}""")).developer)
        assertTrue(PersonalPrefs.of(obj("""{"features":{"developer":true},"gitSeen":false}""")).developer)
        assertFalse(PersonalPrefs.of(obj("""{"features":{"developer":false},"gitSeen":true}""")).developer)
    }

    @Test fun `Only my tasks keeps the list on Mine and hides the switch`() {
        val on = PersonalPrefs(onlyMine = true)
        assertEquals(Who.MINE, on.who(Who.ALL))
        assertFalse(on.whoShown(shared = true))
        val off = PersonalPrefs()
        assertEquals(Who.ALL, off.who(Who.ALL))
        assertEquals(Who.MINE, off.who(Who.MINE))
        assertTrue(off.whoShown(shared = true))
        assertFalse(off.whoShown(shared = false))
    }

    @Test fun `Bots are on only with the person's switch and the server's flag`() {
        assertTrue(PersonalPrefs().botsOn(null))
        assertTrue(PersonalPrefs().botsOn(true))
        assertFalse(PersonalPrefs().botsOn(false))
        assertFalse(PersonalPrefs(bots = false).botsOn(true))
    }

    @Test fun `rankFirst like web priority test`() {
        data class R(val id: String, val rank: Int?)
        val list = listOf(R("a", null), R("b", 2), R("c", null), R("d", 1), R("e", 2))
        assertEquals(listOf("d", "b", "e", "a", "c"), PersonalPrefs.rankFirst(list) { it.rank }.map { it.id })
        assertEquals(listOf("a", "c"), PersonalPrefs.rankFirst(listOf(R("a", null), R("c", null))) { it.rank }.map { it.id })
    }

    @Test fun `Sort by urgency orders Needs you by rank, priority stays on top, Working below`() {
        val list = tasks("""[
            {"id":"new","pending":"ask","asking":true,"updatedAt":${now - 1000}},
            {"id":"ranked2","pending":"ask","asking":true,"updatedAt":${now - 2000},"rank":2},
            {"id":"ranked1","pending":"ask","asking":true,"updatedAt":${now - 3000},"rank":1},
            {"id":"prio","pending":"ask","asking":true,"updatedAt":${now - 4000},"priority":{"at":1,"until":null}},
            {"id":"busy","status":"working","busy":true,"updatedAt":${now - 500},"rank":1}
        ]""")
        assertEquals(listOf("prio", "new", "ranked2", "ranked1", "busy"), listFor(list, Segment.ACTIVE, now).map { it.second.id })
        assertEquals(listOf("prio", "ranked1", "ranked2", "new", "busy"), listFor(list, Segment.ACTIVE, now, smartOrder = true).map { it.second.id })
    }

    @Test fun `an idle Bot lists in Flows only while Bots are off`() {
        val list = tasks("""[
            {"id":"bot","status":"input","updatedAt":$now,"bot":{"name":"Scout"},"workflow":{"jobs":[{"id":"j","cron":"0 9 * * *"}]}},
            {"id":"flow","status":"input","updatedAt":${now - 1},"workflow":{"jobs":[{"id":"j","cron":"0 9 * * *"}]}}
        ]""")
        assertEquals(listOf("flow"), listFor(list, Segment.FLOWS, now).map { it.second.id })
        assertEquals(listOf("bot", "flow"), listFor(list, Segment.FLOWS, now, botsOn = false).map { it.second.id })
    }
}
