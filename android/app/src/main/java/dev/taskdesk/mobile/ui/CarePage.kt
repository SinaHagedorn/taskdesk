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
import androidx.activity.compose.BackHandler
import dev.taskdesk.mobile.SettingsTree
import dev.taskdesk.mobile.api.BugReportsPage
import dev.taskdesk.mobile.api.CareFailure
import dev.taskdesk.mobile.api.CareStatus
import dev.taskdesk.mobile.vault.Note
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

/**
 * Settings › Maintenance (docs/care.md), the web's Care section on the phone and the iPhone's CareView, in the groups of
 * web/settings.cases.json (SettingsTree.Care): Updates (the state, Update now) and Update settings (ServerPage.kt's
 * blocks), Automatic repairs (the nightly care run), Bug reports, the failures of the last 7 days (on their own page
 * behind Show all failures; a tap opens the task), and Advanced (repairs at once, reports of problems in Taskdesk itself,
 * the offer of a report on an error). Words from CareRules. `load` null: the demo, only Bug reports.
 */
@Composable
fun CarePage(
    load: (suspend () -> CareStatus)?,
    set: (suspend (Map<String, Any?>) -> CareStatus)?,
    offline: Boolean,
    bugReports: BugReportsPage?,
    reportBug: () -> Unit,
    showBugs: () -> Unit,
    openTask: (String) -> Unit,
    loadServer: (suspend () -> ServerState?)?,
    askUpdate: (suspend (Map<String, Any?>) -> dev.taskdesk.mobile.api.ServerUpdate)?,
    openUrl: (String) -> Unit,
    bugOffers: (Boolean) -> Unit,
    onBack: () -> Unit,
) {
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    var care by remember { mutableStateOf<CareStatus?>(null) }
    var failed by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<Note?>(null) }
    var reportsOpen by remember { mutableStateOf(false) }
    var advanced by remember { mutableStateOf(false) }
    var failuresOpen by remember { mutableStateOf(false) }
    val t = SettingsTree.Care
    val updates = rememberServerUpdates(if (load != null) loadServer else null, askUpdate)

    LaunchedEffect(Unit) {
        if (load != null) runCatching { load() }.onSuccess { care = it; failed = null }.onFailure { if (care == null) failed = it.message ?: tr("Could not load") }
    }

    fun change(body: Map<String, Any?>, done: String) = scope.launch {
        val s = set ?: return@launch
        busy = true
        runCatching { s(body) }.onSuccess { care = it; note = Note(true, done) }.onFailure { note = Note(false, it.message ?: tr("Did not work")) }
        busy = false
    }

    // Show all failures: the failures of the last 7 days on their own page, like the reported bugs.
    val shown = care
    if (failuresOpen && shown != null) {
        BackHandler { failuresOpen = false }
        Page(tr(t.FAILURES), { failuresOpen = false }) {
            if (shown.summary.total > 0) item { Head(tr("{open} open, {fixed} fixed", "open" to shown.summary.open, "fixed" to shown.summary.fixed)) }
            if (shown.failures.isEmpty()) item { Plain(tr("None")) }
            shown.failures.forEach { f -> item(key = "f-" + f.id) { FailureRow(f, openTask, openUrl) } }
            item { SetFoot(tr("Failed scheduled runs, gates that failed or were too slow, jobs Taskdesk paused, stuck Bots and errors. Tap one to open its task.")) }
        }
        return
    }

    Page(tr(SettingsTree.section("care").key), onBack) {
        note?.let { n -> item { NoteRow(n) } }
        updates?.note?.let { n -> item { NoteRow(n) } }
        val c = care
        // Updates and Update settings first (the server's own state; a single computer's from the care status).
        if (updates != null) {
            trackBlock(updates, offline)
            updatesBlock(updates, offline, c?.let { CareRules.updateLine(it.update).text })
            updateSettingsBlock(updates, offline)
        }
        if (load != null) {
            item { Head(tr(t.HEALTHY)) }
            if (c == null) item {
                if (failed != null) Plain(failed!!)
                else CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp)
            } else {
                item {
                    SwitchRow(tr(t.NIGHTLY), null, c.nightly.on, !busy && !offline && c.nightly.available) { on ->
                        change(mapOf("nightly" to on), if (on) tr("Nightly care is on.") else tr("Nightly care is off."))
                    }
                }
                item {
                    val line = CareRules.nightlyLine(c.nightly)
                    val id = c.nightly.taskId
                    Column(
                        Modifier.fillMaxWidth().clickable(enabled = id != null) { id?.let(openTask) }.padding(horizontal = 16.dp, vertical = 12.dp),
                    ) {
                        Text(tr(t.LAST_NIGHTLY), color = p.ink)
                        Text(line, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                    }
                }
                item { SetFoot(tr("Nightly check-up runs at 03:30: updates, the day's failures, upstream reports and the retro.")) }
            }
        }

        item { Head(tr(t.BUG_REPORTS)) }
        item { SettingsRow(tr(t.REPORT), onClick = reportBug) }
        val reports = bugReports?.reports.orEmpty()
        if (reports.isNotEmpty()) item { SettingsRow(tr(t.SHOW_REPORTS), value = "${reports.size}", onClick = showBugs) }
        if (bugReports?.sending == false) item { InfoRow(tr("Sending"), tr("Off on your Taskdesk: reports stay there")) }
        item { SetFoot(tr("Best taken to GitHub, where an agent opens the issue and, when it can, the fix. You see what leaves before it does.")) }

        if (c != null) {
            item { Head(tr(t.FAILURES)) }
            item {
                SettingsRow(
                    tr(t.SHOW_FAILURES),
                    value = if (c.summary.total > 0) tr("{open} open, {fixed} fixed", "open" to c.summary.open, "fixed" to c.summary.fixed) else tr("None"),
                ) { failuresOpen = true }
            }
        }

        // Advanced: folded, like the web's.
        item {
            Row(Modifier.fillMaxWidth().clickable { advanced = !advanced }, verticalAlignment = Alignment.CenterVertically) {
                Head(tr(t.ADVANCED))
                Text(if (advanced) "▾" else "▸", color = p.inkFaint, modifier = Modifier.padding(start = 6.dp, top = 18.dp)) // i18n-ignore: a fold mark
            }
        }
        if (advanced) {
            if (c != null) {
                item {
                    SwitchRow(tr(t.REPAIR), null, c.settings.repair, !busy && !offline) { on ->
                        change(mapOf("repair" to on), if (on) tr("Failures get repaired at once.") else tr("No repairs at once; the nightly care run still looks at them."))
                    }
                }
                item {
                    Box {
                        SettingsRow(tr(t.REPORT_PROBLEMS), value = CareRules.reports.firstOrNull { it.first == c.settings.reports }?.second, enabled = !busy && !offline) { reportsOpen = true }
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
            }
            item { SwitchRow(tr(t.OFFER_REPORT), null, bugReports?.offers != false, bugReports != null && !offline, bugOffers) }
            item {
                SetFoot(listOfNotNull(
                    // GitHub: who reports go as (the web shows it on Connectors › GitHub).
                    bugReports?.let { "GitHub: " + githubLineText(it.github) }, // i18n-ignore: a product name and a translated line
                    c?.let { careUpstreamText(it.repo, it.github, it.sending) },
                    c?.let { x -> CareRules.reports.firstOrNull { it.first == x.settings.reports }?.third },
                    tr("Repairs at once: a failed scheduled job gets repaired in its task right away, once a day per job."),
                ).joinToString(" "))
            }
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
