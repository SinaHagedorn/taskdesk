package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.BugReports
import dev.taskdesk.mobile.CareRules
import dev.taskdesk.mobile.api.BugReportsPage
import dev.taskdesk.mobile.api.CareFailure
import dev.taskdesk.mobile.api.CareStatus
import dev.taskdesk.mobile.vault.Note
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

/**
 * Settings › Care (docs/care.md), the web's Care section on the phone and the iPhone's CareView: how Taskdesk keeps
 * itself healthy. Updates (the Server page has Update now), repairs at once, the nightly care run, reports of problems in
 * Taskdesk itself, bug reports and the failures of the last 7 days (a tap opens the task). Words from CareRules.
 */
@Composable
fun CarePage(
    load: suspend () -> CareStatus,
    set: suspend (Map<String, Any?>) -> CareStatus,
    offline: Boolean,
    bugReports: BugReportsPage?,
    reportBug: () -> Unit,
    showBugs: () -> Unit,
    openTask: (String) -> Unit,
    openServer: (() -> Unit)?,
    openUrl: (String) -> Unit,
    onBack: () -> Unit,
) {
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    var care by remember { mutableStateOf<CareStatus?>(null) }
    var failed by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<Note?>(null) }
    var reportsOpen by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        runCatching { load() }.onSuccess { care = it; failed = null }.onFailure { if (care == null) failed = it.message ?: tr("Could not load") }
    }

    fun change(body: Map<String, Any?>, done: String) = scope.launch {
        busy = true
        runCatching { set(body) }.onSuccess { care = it; note = Note(true, done) }.onFailure { note = Note(false, it.message ?: tr("Did not work")) }
        busy = false
    }

    Page(tr("Care"), onBack) {
        note?.let { n -> item { NoteRow(n) } }
        val c = care
        if (c == null) {
            item {
                if (failed != null) Plain(failed!!)
                else CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp)
            }
        } else {
            item { Head(tr("Keeps itself healthy")) }
            val up = CareRules.updateLine(c.update)
            item {
                if (c.update.mode == "server" && openServer != null) SettingsRow(tr("Updates"), value = up.text, onClick = openServer)
                else InfoRow(tr("Updates"), up.text)
            }
            item {
                SwitchRow(tr("Repair failures at once"), null, c.settings.repair, !busy && !offline) { on ->
                    change(mapOf("repair" to on), if (on) tr("Failures get repaired at once.") else tr("No repairs at once; the nightly care run still looks at them."))
                }
            }
            item {
                SwitchRow(tr("Nightly care"), null, c.nightly.on, !busy && !offline && c.nightly.available) { on ->
                    change(mapOf("nightly" to on), if (on) tr("Nightly care is on.") else tr("Nightly care is off."))
                }
            }
            item {
                Box {
                    SettingsRow(tr("Report problems in Taskdesk"), value = CareRules.reports.firstOrNull { it.first == c.settings.reports }?.second, enabled = !busy && !offline) { reportsOpen = true }
                    DropdownMenu(reportsOpen, onDismissRequest = { reportsOpen = false }, modifier = Modifier.align(Alignment.TopEnd)) {
                        CareRules.reports.forEach { (id, label, tip) ->
                            DropdownMenuItem(
                                text = {
                                    Column {
                                        Text(label, fontWeight = if (id == c.settings.reports) FontWeight.SemiBold else null)
                                        Text(tip, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                                    }
                                },
                                onClick = {
                                    reportsOpen = false
                                    change(
                                        mapOf("reports" to id),
                                        if (id == "off") tr("No reports leave by themselves.") else if (id == "issue") tr("Problems in Taskdesk go upstream as issues.") else tr("Problems in Taskdesk go upstream as issues with a fix."),
                                    )
                                },
                            )
                        }
                    }
                }
            }
            item {
                val line = CareRules.nightlyLine(c.nightly)
                val id = c.nightly.taskId
                Column(
                    Modifier.fillMaxWidth().clickable(enabled = id != null) { id?.let(openTask) }.padding(horizontal = 16.dp, vertical = 12.dp),
                ) {
                    Text(tr("Last nightly run"), color = p.ink)
                    Text(line, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                }
            }
            item {
                SetFoot(
                    tr("A scheduled job that fails gets repaired in its task right away (once a day per job); it asks you only when only you can fix it. Nightly care runs at 03:30: updates, the day's failures, upstream reports and the retro.") + " " +
                        careUpstreamText(c.repo, c.github, c.sending) + " " +
                        (CareRules.reports.firstOrNull { it.first == c.settings.reports }?.third ?: ""),
                )
            }
        }

        item { Head(tr("Bug reports")) }
        item { SettingsRow(tr("Report a bug"), onClick = reportBug) }
        if (bugReports != null) item { InfoRow("GitHub", githubLineText(bugReports.github)) }
        if (bugReports?.sending == false) item { InfoRow(tr("Sending"), tr("Off on your Taskdesk: reports stay there")) }
        val reports = bugReports?.reports.orEmpty()
        if (reports.isNotEmpty()) item { SettingsRow(tr("Show all reported bugs"), value = "${reports.size}", onClick = showBugs) }
        item { SetFoot(tr("A bug or an idea: best taken to GitHub, where an agent opens the issue and, when it can, the fix. Or sent privately to the Taskdesk team. You see what leaves before it does.")) }

        if (c != null) {
            item { Head(tr("Failures, last 7 days") + if (c.summary.total > 0) " · " + tr("{open} open, {fixed} fixed", "open" to c.summary.open, "fixed" to c.summary.fixed) else "") }
            if (c.failures.isEmpty()) item { Plain(tr("None")) }
            c.failures.take(20).forEach { f -> item(key = "f-" + f.id) { FailureRow(f, openTask, openUrl) } }
            item { SetFoot(tr("Failed scheduled runs, gates that failed or were too slow, jobs Taskdesk paused, stuck Bots and errors. Tap one to open its task.")) }
        }
    }
}

@Composable
private fun FailureRow(f: CareFailure, openTask: (String) -> Unit, openUrl: (String) -> Unit) {
    val p = LocalPalette.current
    val st = CareRules.failureState(f)
    Row(Modifier.fillMaxWidth().clickable { openTask(f.task) }.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            // i18n-ignore: the kind is translated by CareRules, the rest is data
            Text("${CareRules.kindLabel(f.kind)} · ${f.title}${if (f.count > 1) " · ${f.count}×" else ""}", color = p.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(f.note?.let { tr("Found: {note}", "note" to it) } ?: f.text, style = MaterialTheme.typography.bodySmall, color = p.inkFaint, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Text(DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(f.last.toLong())), style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
        }
        val color = when (st.tone) { "ok" -> p.live; "now" -> p.info; "warn" -> p.danger; else -> p.inkFaint }
        val url = f.report?.url
        Text(
            st.text, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = color,
            modifier = if (url != null) Modifier.clickable { openUrl(url) } else Modifier,
        )
    }
}

/** Where Taskdesk's own problems go: one sentence per case, so each reads whole in every language. */
private fun careUpstreamText(repo: String, github: String?, sending: Boolean): String = when {
    github != null && sending -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub as {login}, else privately to the Taskdesk team, masked.", "repo" to repo, "login" to github)
    github != null -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub as {login}, masked.", "repo" to repo, "login" to github)
    sending -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub, else privately to the Taskdesk team, masked.", "repo" to repo)
    else -> tr("Problems whose cause is in Taskdesk itself go to {repo} on GitHub, masked.", "repo" to repo)
}
