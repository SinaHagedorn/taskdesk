package dev.taskdesk.mobile

import dev.taskdesk.mobile.api.CareFailure
import dev.taskdesk.mobile.api.CareStatus
import kotlin.math.roundToInt

/**
 * Settings › Care's words: web/care.ts, the same cases (web/care.cases.json) run by CareTest here, web/care.test.ts and
 * the iPhone's CareTests. Change them together.
 */
object CareRules {
    /** `tone`: ok | now | warn | muted. */
    data class Label(val text: String, val tone: String)
    data class Line(val text: String, val warn: Boolean)

    /** id, label, tip; the web's REPORT_CHOICES. Label and tip in the app's language (a getter: they follow a change). */
    val reports: List<Triple<String, String, String>> get() = listOf(
        Triple("issue", tr("Issue"), tr("A GitHub issue for each problem in Taskdesk itself, masked, after a search for the same one (default)")),
        Triple("issue+pr", tr("Issue and fix"), tr("Also a pull request with the fix and a test from a fork or a worktree; never merged by itself")),
        Triple("off", tr("Off"), tr("Nothing leaves by itself; Report a bug still works")),
    )

    fun kindLabel(k: String): String = when (k) {
        "run-failed" -> tr("Run failed")
        "gate-error" -> tr("Gate failed")
        "gate-timeout" -> tr("Gate too slow")
        "paused" -> tr("Job paused")
        "stuck" -> tr("Bot stuck")
        "turn-error" -> tr("Error")
        else -> k
    }

    /** The one-word state of a failure: fixed, repairing, reported, open. */
    fun failureState(f: CareFailure): Label = when {
        f.fixedAt != null && f.fixedAt != 0.0 -> Label(if (f.report != null) tr("Fixed · reported") else tr("Fixed"), "ok")
        f.repair?.state == "started" -> Label(tr("Repairing"), "now")
        f.repair?.state == "queued" -> Label(tr("Repair waits"), "now")
        f.report != null -> Label(tr("Reported"), "muted")
        else -> Label(tr("Open"), "warn")
    }

    /** The update line: up to date, behind, failed or off (a server or a single computer). */
    fun updateLine(u: CareStatus.Update): Line {
        val server = u.mode == "server"
        if (server && u.installed == false) return Line(tr("Not set up on this server (one root command, see General)"), true)
        if (u.state == "failed") return Line(u.message?.takeIf { it.isNotEmpty() }?.let { tr("The last update failed: {message}", "message" to it) } ?: tr("The last update failed"), true)
        if (server && u.auto == false) return Line(tr("Automatic updates are off"), true)
        val b = u.version?.behind
        if (b != null && b.commits > 0) {
            val gap = if (b.commits == 1) tr("{n} change behind", "n" to b.commits) else tr("{n} changes behind", "n" to b.commits)
            return Line(if (server) gap else tr("{gap}; this computer updates within 5 minutes", "gap" to gap), b.stale == true)
        }
        if (server && !u.channel.isNullOrEmpty()) return Line(tr("Up to date · automatic · {channel}", "channel" to ServerInfo.channelName(u.channel).lowercase()), false)
        return Line(tr("Up to date · automatic"), false)
    }

    /** What the last nightly care run did, in one line. `now` in milliseconds. */
    fun nightlyLine(n: CareStatus.Nightly, now: Double = System.currentTimeMillis().toDouble()): String {
        if (!n.available) return n.why ?: tr("Not on this install")
        if (!n.on) return tr("Off")
        fun whenOf(t: Double): String {
            val h = ((now - t) / 3_600_000).roundToInt()
            return if (h < 1) tr("less than an hour ago") else if (h < 48) tr("{h} h ago", "h" to h) else tr("{n} days ago", "n" to (h / 24.0).roundToInt())
        }
        if (!n.summary.isNullOrEmpty() && n.summaryAt != null && n.summaryAt != 0.0) return "${whenOf(n.summaryAt)}: ${n.summary}"
        if (n.lastRunAt != null && n.lastRunAt != 0.0) return whenOf(n.lastRunAt) + (n.last?.takeIf { it.isNotEmpty() }?.let { ": $it" } ?: "")
        return tr("Not run yet; every night at 03:30")
    }
}
