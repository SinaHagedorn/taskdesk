package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.taskdesk.mobile.BotRules
import dev.taskdesk.mobile.Bots
import dev.taskdesk.mobile.WorkRules
import dev.taskdesk.mobile.api.BotStats
import dev.taskdesk.mobile.api.TaskItem

/**
 * A Bot's page on the phone (ios/Taskdesk/BotSheet.swift, docs/bots.md; the web's Bot settings): its state, its work
 * list (read only: the Bot keeps it), its routines (Run now, Pause, Resume), its face, name, job, budget and level, and
 * End Bot. Every change is a task action (`bot`, `rename`, `pause-job`, `resume-job`, `run-job`), the same calls as the
 * web. `run` makes one and says whether it worked. Anything can open it: the chat's ⋯ menu and a Bot's tiles.
 * `stats`: the Bot's line of GET /api/bots (null while it loads, or when the task is no longer a Bot).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BotSheet(
    task: TaskItem,
    stats: BotStats?,
    offline: Boolean,
    run: (action: String, body: Map<String, Any?>, done: (Boolean) -> Unit) -> Unit,
    onDismiss: () -> Unit,
) {
    val p = LocalPalette.current
    val b = stats?.bot
    var face by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var job by remember { mutableStateOf("") }
    var budget by remember { mutableStateOf("") }
    var level by remember { mutableStateOf(0) }
    var loaded by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf<String?>(null) }
    var confirmEnd by remember { mutableStateOf(false) }
    LaunchedEffect(b) {
        if (loaded || b == null) return@LaunchedEffect
        loaded = true
        face = b.face; name = b.name; job = b.job; budget = BotRules.budgetField(b.budget); level = b.level
    }
    val edit = BotRules.Edit(face, name, job, budget, level)
    fun act(action: String, body: Map<String, Any?>, key: String, then: () -> Unit = {}) {
        busy = key
        run(action, body) { ok -> busy = null; if (ok) then() }
    }
    fun save() {
        val info = b ?: return
        busy = "save"
        run("bot", edit.body()) { ok ->
            if (!ok) { busy = null; return@run }
            // The title follows the name while it is still the Bot's own ("🤖 Name"), like when the Bot was made.
            val title = edit.title(task.title, info)
            if (title == null) { busy = null; onDismiss() } else run("rename", mapOf("title" to title)) { busy = null; onDismiss() }
        }
    }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Scaffold(
            containerColor = p.bg,
            topBar = {
                TopAppBar(
                    title = { Text(b?.let { dev.taskdesk.mobile.BotRules.botTitle(it.face, it.name) } ?: "Bot", fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    navigationIcon = { IconButton(onClick = onDismiss) { Icon(Icons.Filled.Close, tr("Close")) } },
                    actions = {
                        if (busy == "save") CircularProgressIndicator(Modifier.padding(end = 16.dp).size(20.dp), strokeWidth = 2.dp)
                        else if (b != null) TextButton(onClick = ::save, enabled = !offline && busy == null && edit.valid && edit.changed(b)) { Text(tr("Save")) }
                    },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
                )
            },
        ) { pad ->
            Box(Modifier.padding(pad).fillMaxSize().imePadding(), contentAlignment = Alignment.TopCenter) {
                Column(
                    Modifier.widthIn(max = 640.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    if (stats == null || b == null) {
                        if (task.isBot) Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp) }
                        else SheetFoot(tr("This is no longer a Bot."))
                        return@Column
                    }
                    SheetGroup {
                        Fact(tr("State"), Bots.state(stats))
                        b.metric?.text?.takeIf { it.isNotBlank() }?.let { Fact(tr("Outcome"), it) }
                        Fact(tr("Spend"), BotRules.spendText(stats.spent, stats.budget))
                        stats.aiCost?.let { Fact(tr("Claude use this week"), BotRules.money(it)) }
                    }
                    SheetHead(tr("Work"))
                    val all = WorkRules.sorted(task.work)
                    val open = all.filter { it.status != "done" }
                    val done = all.filter { it.status == "done" }
                    var showDone by remember { mutableStateOf(false) }
                    SheetGroup {
                        if (open.isEmpty()) Text(tr("Nothing in progress or waiting."), color = p.inkMuted)
                        open.forEach { WorkRow(it) }
                        if (done.isNotEmpty()) {
                            Text((if (showDone) "▾ " else "▸ ") + tr("Done ({n})", "n" to done.size), color = p.inkMuted,
                                modifier = Modifier.fillMaxWidth().clickable { showDone = !showDone }.padding(vertical = 4.dp))
                            if (showDone) done.forEach { WorkRow(it) }
                        }
                    }
                    SheetFoot(tr("The Bot keeps this list itself. Ask it in the chat to add or change work."))
                    SheetHead(tr("Routines"))
                    val jobs = task.workflow?.jobs.orEmpty()
                    SheetGroup {
                        if (jobs.isEmpty()) Text(tr("No routine: it wakes up only when you write to it."), color = p.inkMuted)
                        jobs.forEachIndexed { i, j ->
                            if (i > 0) Spacer(Modifier.size(6.dp))
                            Routine(j, enabled = !offline && busy == null, working = stats.working, busy = busy == j.id) { action ->
                                j.id?.let { id -> act(action, mapOf("jobId" to id), id) }
                            }
                        }
                    }
                    SheetFoot(tr("Run now starts a wake-up at once. A paused routine does not run and costs nothing."))
                    SheetHead("Bot")
                    SheetGroup {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(face, { face = it }, singleLine = true, placeholder = { Text("🤖") }, label = { Text(tr("Face")) },
                                textStyle = MaterialTheme.typography.bodyLarge.copy(textAlign = TextAlign.Center), modifier = Modifier.width(84.dp))
                            OutlinedTextField(name, { name = it }, singleLine = true, label = { Text(tr("Name")) },
                                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.weight(1f))
                        }
                        OutlinedTextField(job, { job = it }, minLines = 2, maxLines = 6, label = { Text(tr("Job")) },
                            placeholder = { Text(tr("What it owns, in one or two sentences")) }, modifier = Modifier.fillMaxWidth())
                    }
                    SheetGroup {
                        OutlinedTextField(budget, { budget = it }, singleLine = true, label = { Text(tr("Budget")) }, placeholder = { Text("0") },
                            prefix = { Text("$") }, suffix = { Text(tr("a month"), color = p.inkMuted) }, isError = edit.budgetValue == null,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                        LevelPicker(level) { level = it }
                    }
                    SheetFoot(tr("Budget: company spend it may decide on (domains, tools), not Claude use; 0 = every payment is a card first. Level: what it may do without asking; everything above it becomes a card."))
                    Spacer(Modifier.size(8.dp))
                    SheetGroup {
                        TextButton(onClick = { confirmEnd = true }, enabled = !offline && busy == null, contentPadding = PaddingValues(0.dp)) {
                            if (busy == "end") CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp) else Text(tr("End Bot…"), color = p.danger)
                        }
                    }
                    SheetFoot(tr("The task and its routines stay; it is a normal task again."))
                }
            }
        }
    }
    if (confirmEnd) AlertDialog(
        onDismissRequest = { confirmEnd = false },
        title = { Text(tr("End the Bot?")) },
        text = { Text(tr("The task and its routines stay.")) },
        confirmButton = { TextButton(onClick = { confirmEnd = false; act("bot", mapOf("off" to true), "end", onDismiss) }) { Text(tr("End Bot"), color = p.danger) } },
        dismissButton = { TextButton(onClick = { confirmEnd = false }) { Text(tr("Cancel")) } },
    )
}

@Composable
private fun SheetHead(text: String) {
    Text(text, style = MaterialTheme.typography.labelLarge, color = LocalPalette.current.inkFaint, modifier = Modifier.padding(start = 16.dp, top = 18.dp, bottom = 2.dp))
}

@Composable
private fun SheetFoot(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = LocalPalette.current.inkFaint, modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp))
}

@Composable
private fun SheetGroup(content: @Composable () -> Unit) {
    val p = LocalPalette.current
    Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().background(p.surface, RoundedCornerShape(12.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
}

@Composable
private fun Fact(label: String, value: String) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, color = p.ink)
        Text(value, color = p.inkMuted, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}

/** One item of the work list: a status mark, the title (a link when it has one), its note and who asked. */
@Composable
private fun WorkRow(w: TaskItem.WorkItem) {
    val p = LocalPalette.current
    val uri = LocalUriHandler.current
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(when (w.status) { "done" -> "✓"; "doing" -> "◐"; else -> "○" }, color = when (w.status) { "done" -> p.live; "doing" -> p.info; else -> p.inkFaint })
        Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
            val url = w.url
            if (url != null) Text(w.title, color = p.ink, modifier = Modifier.clickable { runCatching { uri.openUri(url) } }, textDecoration = androidx.compose.ui.text.style.TextDecoration.Underline)
            else Text(w.title, color = p.ink)
            w.note?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
            w.from?.takeIf { it.isNotBlank() }?.let { Text(tr("from {name}", "name" to it), style = MaterialTheme.typography.labelSmall, color = p.inkFaint) }
        }
    }
}

/** A routine: when it runs, what it checks, how the last run ended, and Run now / Pause or Resume. */
@Composable
private fun Routine(j: TaskItem.Workflow.Job, enabled: Boolean, working: Boolean, busy: Boolean, onAction: (String) -> Unit) {
    val p = LocalPalette.current
    val paused = j.paused != null
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(BotRules.cronWords(j.cron), fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            Text(if (paused) tr("Paused") else j.nextRunAt?.let { tr("Next {when}", "when" to BotRules.whenText(it)) }.orEmpty(),
                style = MaterialTheme.typography.labelMedium, color = if (paused) p.danger else p.inkMuted)
        }
        val n = j.title?.takeIf { it.isNotBlank() }
        if (n != null) Text(n, style = MaterialTheme.typography.bodySmall, color = p.inkMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        else j.prompt?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        j.about?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.ink) }
        j.last?.let { l ->
            val tone = when (l.end) { "failed" -> DotTone.bad; "quiet" -> DotTone.ok; else -> DotTone.info }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Dot(tone, PartSize.sm)
                Text(WorkRules.lastText(l) + " · " + BotRules.whenText(l.at), style = MaterialTheme.typography.bodySmall,
                    color = if (l.end == "failed") p.danger else p.inkMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            val small = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
            OutlinedButton(onClick = { onAction("run-job") }, enabled = enabled && !working && j.id != null, contentPadding = small) {
                Icon(Icons.Filled.PlayArrow, null, Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text(tr("Run now"))
            }
            OutlinedButton(onClick = { onAction(if (paused) "resume-job" else "pause-job") }, enabled = enabled && j.id != null, contentPadding = small) {
                Icon(if (paused) Icons.Filled.Refresh else Glyphs.Pause, null, Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text(if (paused) tr("Resume") else tr("Pause"))
            }
            if (busy) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
        }
    }
}

@Composable
private fun LevelPicker(level: Int, onPick: (Int) -> Unit) {
    val p = LocalPalette.current
    var open by remember { mutableStateOf(false) }
    Box {
        Row(Modifier.fillMaxWidth().clickable { open = true }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("Level"), modifier = Modifier.weight(1f))
            // i18n-ignore: the number and BotRules' level name (translated there)
            Text("$level · ${BotRules.LEVELS.getOrElse(level) { "" }}", color = p.inkMuted)
            Text("  ▾", color = p.inkFaint)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            BotRules.LEVELS.forEachIndexed { i, l -> DropdownMenuItem(text = { Text("$i · $l") }, onClick = { open = false; onPick(i) }) }
        }
    }
}
