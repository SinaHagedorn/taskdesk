package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import dev.taskdesk.mobile.TaskdeskApp
import dev.taskdesk.mobile.push.NotifyKinds
import dev.taskdesk.mobile.push.Push
import kotlinx.coroutines.launch

/** Settings › Notifications, like the iPhone's (ios/Taskdesk/NewTaskView.swift NotificationsView): this phone's main
 *  switch, a test, and one switch per kind (server/push.ts NOTIFY_KINDS, sent as `off`). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(demo: Boolean, onBack: () -> Unit) {
    val p = LocalPalette.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    remember { Push.load(ctx) }
    val enabled by Push.enabled.collectAsState()
    val off by Push.off.collectAsState()
    val configured by Push.configured.collectAsState()
    var osAllowed by remember { mutableStateOf(Push.osAllowed(ctx)) }
    var testResult by remember { mutableStateOf<String?>(null) }
    var testing by remember { mutableStateOf(false) }
    // Back from Android's settings: read the permission again, and tell Taskdesk when it changed.
    LifecycleResumeEffect(Unit) {
        val now = Push.osAllowed(ctx)
        if (now != osAllowed) { osAllowed = now; Push.register(ctx) }
        onPauseOrDispose {}
    }
    val built = TaskdeskApp.pushBuilt
    val on = enabled && osAllowed
    Scaffold(
        containerColor = p.bg,
        topBar = {
            TopAppBar(
                title = { Text(tr("Notifications"), fontWeight = FontWeight.SemiBold) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("Back")) } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = p.bg),
            )
        },
    ) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize()) {
            item {
                Toggle(tr("Notifications"), null, on, built) { v ->
                    if (v && !osAllowed) openAppNotificationSettings(ctx)
                    else { testResult = null; Push.setEnabled(ctx, v) }
                }
            }
            val status = when {
                !built -> tr("Not in this build")
                !osAllowed -> tr("Off in Android settings")
                enabled && configured == false -> tr("Taskdesk cannot reach this phone")
                else -> null
            }
            status?.let { s -> item { Text(tr("Status: {status}", "status" to s), style = MaterialTheme.typography.bodySmall, color = p.inkMuted, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) } }
            if (built && !osAllowed) item {
                TextButton(onClick = { openAppNotificationSettings(ctx) }, modifier = Modifier.padding(horizontal = 4.dp)) { Text(tr("Open Android settings")) }
            } else if (built && enabled && !demo) item {
                TextButton(
                    onClick = { testing = true; scope.launch { testResult = Push.test(ctx); testing = false } },
                    enabled = !testing,
                    modifier = Modifier.padding(horizontal = 4.dp),
                ) { Text(if (testing) tr("Sending…") else tr("Send a test notification")) }
            }
            item {
                HelpText(
                    testResult?.let { tr(it) } ?: when {
                        !built -> tr("This build of the app has no push notifications (it was built without a Firebase project). Everything else works: open the app to see what needs you.")
                        enabled && configured == false -> tr("Taskdesk has no Firebase key for this app and its push relay is off or not reachable. Its admin adds the key or leaves TASKDESK_PUSH_RELAY on (docs/android.md). Open the app to see what needs you.")
                        on -> tr("A tap opens the task or the request.")
                        else -> tr("Off: Taskdesk sends this phone no notifications. Requests for your computer and protected accounts still wait in the app.")
                    },
                    Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                )
            }
            if (built && on) {
                item { Text(tr("What reaches this phone"), style = MaterialTheme.typography.labelLarge, color = p.inkFaint, modifier = Modifier.padding(start = 16.dp, top = 24.dp, bottom = 6.dp)) }
                items(NotifyKinds.all, key = { it.id }) { k ->
                    Toggle(tr(k.title), tr(k.detail), k.id !in off, true) { v -> Push.setKind(ctx, k.id, v) }
                }
                item { HelpText(tr("Each kind on its own, for this phone only. What you turn off still waits in the app."), Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
            }
        }
    }
}

@Composable
private fun Toggle(title: String, sub: String?, on: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, color = p.ink)
            if (sub != null) HelpText(sub)
        }
        Switch(checked = on, onCheckedChange = onChange, enabled = enabled, colors = tdSwitchColors())
    }
}

/** Android's own notification page for this app (the person turns the permission back on there). */
private fun openAppNotificationSettings(ctx: Context) {
    val i = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { ctx.startActivity(i) }
}
