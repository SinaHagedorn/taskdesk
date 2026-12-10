package dev.taskdesk.mobile.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Pins
import dev.taskdesk.mobile.ShareTargets
import dev.taskdesk.mobile.Store
import dev.taskdesk.mobile.TeamRule
import dev.taskdesk.mobile.Unread
import dev.taskdesk.mobile.ViewRule
import dev.taskdesk.mobile.Viewer
import dev.taskdesk.mobile.Who
import dev.taskdesk.mobile.api.TaskItem
import dev.taskdesk.mobile.tr

/**
 * "Share to…": what another app shared goes into a new task or one of my tasks, like WhatsApp's chat picker (the
 * iPhone's SharePicker.swift). New task on top, then my tasks (ShareTargets.kt), with a search. Picking a task opens
 * its chat with the files attached and the text in the reply box, so I write my message there.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SharePickerScreen(
    share: Store.Shared,
    tasks: List<TaskItem>,
    viewer: Viewer,
    onNewTask: () -> Unit,
    onInto: (String) -> Unit,
    onCancel: () -> Unit,
) {
    val p = LocalPalette.current
    var query by rememberSaveable { mutableStateOf("") }
    val who = viewer.person ?: ""
    val mine = TeamRule.filter(tasks, Who.MINE, viewer)
    val byId = mine.associateBy { it.id }
    val shown = ShareTargets.ids(
        mine.map { ShareTargets.Item(it.id, it.title, it.cwd, it.status, it.updatedAt, it.viewAt, Pins.at(it, who)) },
        query,
    ).mapNotNull { byId[it] }
    val now = System.currentTimeMillis().toDouble()
    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                title = { Text(tr("Share to…"), fontWeight = FontWeight.SemiBold) },
                navigationIcon = { IconButton(onClick = onCancel) { Icon(Icons.Filled.Close, tr("Cancel")) } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
    ) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize().imePadding()) {
            item { SharePreview(share) }
            item {
                OutlinedTextField(
                    value = query, onValueChange = { query = it }, singleLine = true,
                    placeholder = { Text(tr("Search tasks")) },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                )
            }
            if (query.isBlank()) item {
                Row(
                    Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onNewTask).padding(horizontal = 16.dp, vertical = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.Add, null, tint = p.ink)
                    Spacer(Modifier.width(12.dp))
                    Text(tr("New task"), fontWeight = FontWeight.SemiBold, color = p.ink)
                }
                HorizontalDivider(color = p.line)
            }
            if (shown.isNotEmpty()) item {
                Text(tr("Add to a task"), style = MaterialTheme.typography.labelMedium, color = p.inkMuted,
                    modifier = Modifier.padding(start = 16.dp, top = 16.dp, bottom = 4.dp))
            } else if (query.isNotBlank()) item {
                Text(tr("No task matches “{query}”.", "query" to query.trim()), color = p.inkMuted, modifier = Modifier.padding(16.dp))
            }
            items(shown, key = { it.id }) { t ->
                TaskRow(t, ViewRule.viewOf(t, now), unread = Unread.isUnread(t, who), onClick = { onInto(t.id) })
            }
        }
    }
}

/** What was shared, in one line: the file's name or how many, and the start of the text. */
@Composable
private fun SharePreview(share: Store.Shared) {
    val p = LocalPalette.current
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        if (share.uris.isNotEmpty()) {
            val name = share.uris.singleOrNull()?.lastPathSegment?.substringAfterLast('/')
            Text(
                if (share.uris.size == 1) "📎 " + (name ?: tr("1 file")) else "📎 " + tr("{count} files", "count" to share.uris.size.toString()),
                fontWeight = FontWeight.SemiBold, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        if (share.text.isNotBlank()) Text(share.text, style = MaterialTheme.typography.bodySmall, color = p.inkMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}
