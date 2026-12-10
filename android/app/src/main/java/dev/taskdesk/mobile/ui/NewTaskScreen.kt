package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.collectAsState
import androidx.compose.foundation.background
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import android.net.Uri
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import dev.taskdesk.mobile.Store
import dev.taskdesk.mobile.api.Folder
import dev.taskdesk.mobile.api.Model
import dev.taskdesk.mobile.api.Place

/**
 * New task: what to do, the folder (Automatic first, then recent ones, as on the iPhone), where it runs and the model.
 * `incognito`: this server has the incognito box, so the Incognito switch shows (ios NewTaskView).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NewTaskScreen(
    folders: List<Folder>,
    places: List<Place>,
    models: List<Model>,
    providerNames: Map<String, String>,
    sending: Boolean,
    error: String?,
    offline: Boolean,
    voiceOn: Boolean,
    shared: Store.Shared?,
    incognitoOn: Boolean = false,
    onBack: () -> Unit,
    onDictate: (ByteArray, (String) -> Unit) -> Unit,
    onStart: (NewTask) -> Unit,
    /** A voice task that went out after a retry here: open it. */
    onOpenTask: (String) -> Unit = {},
) {
    val p = LocalPalette.current
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val outbox by dev.taskdesk.mobile.VoiceOutbox.items.collectAsState()
    val unsentTasks = outbox.filter { it.newTask != null && !it.sent && it.failed != null }
    var prompt by rememberSaveable { mutableStateOf(shared?.text.orEmpty()) }
    var files by remember { mutableStateOf(shared?.uris.orEmpty()) }
    // "" = the default model, "auto" = Automatic, else "<provider>\u0000<model>".
    var model by rememberSaveable { mutableStateOf("") }
    val rec = rememberRecording()
    // "auto": Taskdesk picks the folder from the task, or makes a new one. The default for every new task.
    var cwd by rememberSaveable { mutableStateOf(NewTask.AUTO) }
    var place by rememberSaveable { mutableStateOf<String?>(null) }
    // Incognito: the agent runs in an empty box and knows nothing of the person. No folder, no place.
    var incognito by rememberSaveable { mutableStateOf(false) }
    val sorted = folders.sortedWith(compareBy<Folder> { if (it.recent) 0 else 1 }.thenBy { it.name.lowercase() })
    LaunchedEffect(places) { if (place == null) place = (places.firstOrNull { it.default } ?: places.firstOrNull())?.id }
    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                title = { Text(tr("New task"), fontWeight = FontWeight.SemiBold) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Back")) } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad).fillMaxSize().imePadding().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            // Voice tasks that did not start (VoiceOutbox.kt): the recording is kept here with Send and Delete.
            unsentTasks.forEach { o ->
                val secs = o.seconds.toInt()
                Row(Modifier.fillMaxWidth().background(p.surface, androidx.compose.foundation.shape.RoundedCornerShape(12.dp)).padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
                        Text(tr("Voice task · {time}", "time" to "${secs / 60}:${"%02d".format(secs % 60)}"), color = p.ink)
                        Text(tr("Not sent: {error}", "error" to o.failed), style = MaterialTheme.typography.labelSmall, color = p.danger, maxLines = 2)
                    }
                    androidx.compose.material3.TextButton(onClick = { dev.taskdesk.mobile.VoiceOutbox.retry(ctx, o.id) { err -> if (err == null) onOpenTask(o.taskId) } }, enabled = !offline) { Text(tr("Send")) }
                    androidx.compose.material3.TextButton(onClick = { dev.taskdesk.mobile.VoiceOutbox.discard(o.id) }) { Text(tr("Delete")) }
                }
            }
            val r = rec.recorder
            if (r != null) {
                RecordingBar(r, rec.level, onCancel = rec::done,
                    onText = { wav -> rec.done(); onDictate(wav) { t -> if (t.isNotBlank()) prompt = if (prompt.isBlank()) t else prompt.trimEnd() + " " + t } },
                    onSend = { wav -> rec.done(); onStart(NewTask(prompt, cwd, place, model, files, wav, incognito && incognitoOn)) }, live = rec.live)
            } else {
                OutlinedTextField(
                    value = prompt,
                    onValueChange = { prompt = it },
                    label = { Text(tr("What should the agent do?")) },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 140.dp),
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AttachButton(files, { files = it }, enabled = !offline)
                    if (voiceOn) MicButton(!offline && !sending, false, rec::start)
                }
                FileChips(files) { files = it }
            }
            if (incognitoOn) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(tr("Incognito"))
                        Text(
                            if (incognito) tr("The agent runs in an empty box. It knows nothing of you, your files, memory or connectors, and nothing of the server.")
                            else tr("An agent that knows nothing of you."),
                            style = MaterialTheme.typography.bodySmall, color = p.inkFaint,
                        )
                    }
                    Switch(incognito, { incognito = it })
                }
            }
            if (!(incognito && incognitoOn)) {
                Picker(tr("Folder"), listOf(NewTask.AUTO to tr("Automatic")) + sorted.map { it.path to it.name.ifBlank { it.path } }, cwd) { cwd = it }
                if (cwd == NewTask.AUTO) Text(tr("Taskdesk picks the folder from the task, or makes a new one."), style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                if (places.isNotEmpty()) Picker(tr("Runs on"), places.map { it.id to it.name }, place ?: "") { place = it }
                Picker(tr("Model"), modelChoices(models, providerNames), model) { model = it }
            }
            if (offline) Text(tr("Offline · view only"), color = p.inkFaint, style = MaterialTheme.typography.bodySmall)
            if (error != null) Text(error, color = p.danger, style = MaterialTheme.typography.bodySmall)
            Button(onClick = { onStart(NewTask(prompt, cwd, place, model, files, null, incognito && incognitoOn)) }, enabled = (prompt.isNotBlank() || files.isNotEmpty()) && cwd.isNotBlank() && !sending && !offline, modifier = Modifier.fillMaxWidth()) {
                Text(if (sending) tr("Starting…") else tr("Start##verb"))
            }
        }
    }
}

/** What New task starts: `model` as picked in `modelChoices` ("" default, "auto", or provider + NUL + model); `cwd`
 *  "auto" lets Taskdesk pick the folder. An incognito task has no folder, place or model of its own. */
data class NewTask(val prompt: String, val cwd: String, val place: String?, val model: String, val files: List<Uri>, val voice: ByteArray?, val incognito: Boolean = false) {
    companion object { const val AUTO = "auto" }
    val provider: String? get() = when (model) { "" -> null; "auto" -> "auto"; else -> model.substringBefore('\u0000') }
    val modelId: String? get() = when (model) { "" -> null; "auto" -> "auto"; else -> model.substringAfter('\u0000') }
}

/** The model picker's rows: the default, Automatic, then every model as "Provider · Model". */
fun modelChoices(models: List<Model>, names: Map<String, String> = emptyMap()): List<Pair<String, String>> =
    listOf("" to tr("Default"), "auto" to tr("Automatic")) + models.map { (it.provider + "\u0000" + it.id) to "${names[it.provider] ?: it.provider} · ${it.label.ifBlank { it.id }}" }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Picker(label: String, items: List<Pair<String, String>>, value: String, onPick: (String) -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = open, onExpandedChange = { open = it }) {
        OutlinedTextField(
            value = items.firstOrNull { it.first == value }?.second ?: value,
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            modifier = Modifier.fillMaxWidth().menuAnchor(MenuAnchorType.PrimaryNotEditable),
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            items.forEach { (id, name) -> DropdownMenuItem(text = { Text(name) }, onClick = { onPick(id); open = false }) }
        }
    }
}
