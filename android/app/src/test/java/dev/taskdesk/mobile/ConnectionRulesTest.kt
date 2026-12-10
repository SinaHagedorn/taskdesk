package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.ConnectionRules
import dev.taskdesk.mobile.api.ConnectionRules.Failure
import dev.taskdesk.mobile.api.SendKeys
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

/** Every case of web/connection.cases.json, the cases the iPhone's ConnectionRulesTests run too. */
class ConnectionRulesTest {
    @Before fun setUp() = SendKeys.resetForTest()
    @After fun tearDown() = SendKeys.resetForTest()

    @Test
    fun cases() {
        val file = Json.parseToJsonElement(javaClass.classLoader!!.getResource("connection.cases.json")!!.readText()).jsonObject
        val budget = file["budget"]!!.jsonObject
        assertEquals(ConnectionRules.READ_BUDGET, budget["read"]!!.jsonPrimitive.long)
        assertEquals(ConnectionRules.SEND_BUDGET, budget["send"]!!.jsonPrimitive.long)
        val cases = file["cases"]!!.jsonArray
        assertTrue(cases.size > 10)
        for (c in cases.map { it.jsonObject }) {
            val name = c["name"]!!.jsonPrimitive.content
            val want = c["want"]!!.jsonObject
            val got = ConnectionRules.plan(
                c["method"]!!.jsonPrimitive.content, c["keyed"]!!.jsonPrimitive.boolean, Failure.of(c["failure"]!!.jsonPrimitive.content),
                c["attempt"]!!.jsonPrimitive.int, c["elapsed"]!!.jsonPrimitive.long, c["settling"]!!.jsonPrimitive.boolean,
            )
            val expected = ConnectionRules.Plan(want["retry"]!!.jsonPrimitive.boolean, want["wait"]!!.jsonPrimitive.long, ConnectionRules.Restart.of(want["restart"]!!.jsonPrimitive.content))
            assertEquals(name, expected, got)
        }
    }

    @Test
    fun failureKinds() {
        assertEquals(Failure.REFUSED, ConnectionRules.failureOf(ConnectException("refused")))
        assertEquals(Failure.UNREACHABLE, ConnectionRules.failureOf(UnknownHostException("x")))
        assertEquals(Failure.NO_NETWORK, ConnectionRules.failureOf(java.net.NoRouteToHostException("x")))
        assertEquals(Failure.NO_ANSWER, ConnectionRules.failureOf(SocketTimeoutException("timeout")))
        assertEquals(Failure.NO_ANSWER, ConnectionRules.failureOf(IOException("unexpected end of stream")))
        assertEquals(Failure.START, ConnectionRules.failureOf(MeshNode.StartException("still starting")))
        assertEquals(Failure.UNREACHABLE, ConnectionRules.failureOfProxyAnswer("unreachable"))
        assertEquals(Failure.NO_ANSWER, ConnectionRules.failureOfProxyAnswer("broken"))
        assertEquals(Failure.NO_ANSWER, ConnectionRules.failureOfProxyAnswer(null))
    }

    @Test
    fun aReplyWithoutAnswerKeepsItsKey() {
        val body = """{"text":"hi"}"""
        val a = SendKeys.key("POST", "/api/tasks/t1/reply", body)
        assertEquals("the same reply sent again carries the same key", a, SendKeys.key("POST", "/api/tasks/t1/reply", body))
        assertNotEquals(a, SendKeys.key("POST", "/api/tasks/t2/reply", body))
        assertNotEquals(a, SendKeys.key("POST", "/api/tasks/t1/reply", """{"text":"other"}"""))
        SendKeys.answered("POST", "/api/tasks/t1/reply", body)
        assertNotEquals("answered: the same text later is a new reply", a, SendKeys.key("POST", "/api/tasks/t1/reply", body))
        val now = System.currentTimeMillis()
        val b = SendKeys.key("POST", "/api/tasks/t1/reply", "x", now)
        assertNotEquals("kept only for a while", b, SendKeys.key("POST", "/api/tasks/t1/reply", "x", now + SendKeys.KEEP_MS + 1))
    }

    @Test
    fun otherSendsGetANewKeyEachTime() {
        assertNotEquals(SendKeys.key("POST", "/api/tasks/t1/archive", null), SendKeys.key("POST", "/api/tasks/t1/archive", null))
    }

    /** The server's own check (server/idempotency.ts validKey). */
    @Test
    fun keysTheServerTakes() {
        val ok = Regex("^[A-Za-z0-9_:.-]{8,128}$")
        for (k in listOf(SendKeys.fresh(), SendKeys.key("POST", "/x/reply", "b"), "new-task:test-1", "voice:" + java.util.UUID.randomUUID())) assertTrue(k, ok.matches(k))
        assertFalse(ok.matches("short"))
    }
}
