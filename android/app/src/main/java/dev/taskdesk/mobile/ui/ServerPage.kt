package dev.taskdesk.mobile.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.ServerInfo
import dev.taskdesk.mobile.vault.Note
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.Me
import dev.taskdesk.mobile.api.ServerUpdate
import dev.taskdesk.mobile.api.TrackReport
import dev.taskdesk.mobile.api.VersionInfo
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.DateFormat
import java.util.Date

/** What the Server row and page know of the server: its mode (server or a computer), version and updates. */
data class ServerState(val version: VersionInfo? = null, val update: ServerUpdate? = null, val track: TrackReport? = null) {
    /** A server (shared or not); a single computer's Taskdesk says `mac`. */
    val isServer: Boolean get() = version?.mode == "server" || update != null
    val behind: VersionInfo.Behind? get() = update?.version?.behind ?: version?.behind
}

/** One load for the Settings row and the page: the version (both modes), and on a server its updates. */
suspend fun loadServer(api: Api, build: Long = 0): ServerState {
    val v = runCatching { api.version() }.getOrNull()
    val u = if (v?.mode == "mac") null else runCatching { api.serverUpdate() }.getOrNull()
    val t = if (build > 0) runCatching { api.track(build) }.getOrNull() else null
    return ServerState(v, u, t)
}

/** This app's versionCode, the build the server compares with its channels (server/track.ts). */
fun appBuild(context: android.content.Context): Long = runCatching {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    if (android.os.Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
}.getOrDefault(0L)

/**
 * Settings › Server (the iPhone's ServerView): the Taskdesk this phone is connected to, in one place. How the app
 * reaches it (Tailscale or the Taskdesk network), who is signed in, the version and how far it is behind, the server's
 * updates (Update now, and for an admin automatic updates and the channel), and Disconnect, which is also how to switch
 * to another server. The words come from ServerInfo (web/serverinfo.ts).
 */
@Composable
fun ServerPage(api: Api, pairing: Pairing, me: Me?, offline: Boolean, onDisconnect: () -> Unit, onBack: () -> Unit) {
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<ServerState?>(null) }
    var busy by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<Note?>(null) }
    var disconnecting by remember { mutableStateOf(false) }
    var channelOpen by remember { mutableStateOf(false) }

    val context = androidx.compose.ui.platform.LocalContext.current
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    suspend fun load() { state = loadServer(api, appBuild(context)) }
    LaunchedEffect(Unit) { load() }
    // Follow an update while it runs.
    val running = state?.update?.let { it.pending == true || it.state == "updating" || it.state == "waiting" } == true
    LaunchedEffect(running) { while (running) { delay(5000); load() } }

    fun ask(body: Map<String, Any?>, done: String) = scope.launch {
        busy = true
        runCatching { api.askServerUpdate(body) }
            .onSuccess { u -> state = (state ?: ServerState()).copy(update = u.copy(version = u.version ?: state?.update?.version)); note = Note(true, done) }
            .onFailure { note = Note(false, it.message ?: "Did not work") }
        busy = false
        delay(1500)
        load()
    }

    val s = state
    val isServer = s?.isServer ?: (me?.multiplayer == true)
    val hostName = if (isServer) "the server" else "Taskdesk"
    Page(if (isServer) "Server" else "Taskdesk", onBack) {
        note?.let { n -> item { NoteRow(n) } }

        // SERVER = DESKTOP = MOBILE: this app is not on the server's channel.
        s?.track?.takeIf { it.mismatch }?.let { t ->
            item { Head("One track") }
            item { Plain(t.warning ?: "This app is not on the server's channel.") }
            t.actions.forEach { a ->
                if (a.kind == "switch" && a.channel != null) item {
                    SettingsRow(a.label, chevron = false, enabled = !busy && !offline && s?.update?.admin == true) {
                        ask(mapOf("channel" to a.channel), "Channel: ${ServerInfo.channelName(a.channel)}. The server and the desktop app follow it from the next check.")
                    }
                } else if (a.url != null) item { SettingsRow(a.label) { runCatching { uri.openUri(a.url) } } }
            }
            item { SetFoot("Server, desktop app and phone app belong on the same channel. ${if (s?.update?.admin == true) "" else "Only an admin can switch the server and the desktop app."}") }
        }

        item { Head("Connection") }
        item { InfoRow("Address", pairing.mesh?.let { pairing.host } ?: "${pairing.host}:${pairing.port}") }
        item { InfoRow("Connected via", ServerInfo.connectionWord(pairing.mesh != null)) }
        item { InfoRow("Status", if (offline) "Offline (view only)" else "Connected") }
        if (me?.multiplayer == true && me.name != null) item { InfoRow("Signed in as", if (me.admin == true) "${me.name} · admin" else me.name) }
        item {
            SetFoot(
                if (pairing.mesh != null) "The app reaches $hostName over the Taskdesk network, through its own connection in the app. Nothing else to keep on."
                else "The app reaches $hostName over Tailscale. Keep Tailscale on, on this phone and where Taskdesk runs.",
            )
        }

        if (s == null) item { CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp) }
        val v = s?.update?.version ?: s?.version
        if (v?.commit != null) {
            item { Head("Version") }
            item { InfoRow("Running", v.commit.take(7) + (v.at?.let { " · " + DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(it.toLong())) } ?: "")) }
            item { InfoRow("Channel", ServerInfo.channelName(s?.update?.channel ?: v.channel)) }
            item { InfoRow("Newest", ServerInfo.behindLabel(v.behind?.commits) ?: "Up to date") }
            v.behind?.takeIf { it.commits > 0 }?.latest?.let { l -> item { SetFoot("Compared with the newest Taskdesk of its channel on GitHub ($l).") } }
        }

        val u = s?.update
        if (u != null) {
            item { Head("Updates") }
            ServerInfo.updateLabel(u)?.let { l -> item { InfoRow("State", l.text) } }
            if (u.state == "waiting") item { InfoRow("Why it waits", waitLine(u)) }
            if (u.state == "failed" && !u.message.isNullOrEmpty()) item { Plain(u.message) }
            u.checkedAt?.let { at -> item { InfoRow("Last check", DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(at.toLong()))) } }
            if (u.installed) item {
                SettingsRow(
                    if (u.state == "waiting") "Update now, tasks resume" else "Update now",
                    value = if (busy) "…" else null, chevron = false,
                    enabled = !busy && !offline && u.pending != true && u.state != "updating",
                ) { ask(mapOf("now" to true), "Update started. Working tasks resume after the restart.") }
            }
            if (u.admin == true && u.installed) {
                item {
                    SwitchRow("Update automatically", null, u.auto != false, !busy && !offline) { on ->
                        ask(mapOf("auto" to on), if (on) "Automatic updates on" else "Automatic updates paused (Update now still works)")
                    }
                }
                item {
                    Box {
                        SettingsRow("Channel", value = ServerInfo.channelName(u.channel), enabled = !busy && !offline) { channelOpen = true }
                        DropdownMenu(channelOpen, onDismissRequest = { channelOpen = false }, modifier = Modifier.align(Alignment.TopEnd)) {
                            ServerInfo.channels.forEach { (id, label, tip) ->
                                DropdownMenuItem(
                                    text = {
                                        androidx.compose.foundation.layout.Column {
                                            Text(label, fontWeight = if (id == (if (u.channel == "trunk") "edge" else u.channel ?: "stable")) FontWeight.SemiBold else null)
                                            Text(tip, style = androidx.compose.material3.MaterialTheme.typography.bodySmall, color = p.inkFaint)
                                        }
                                    },
                                    onClick = { channelOpen = false; ask(mapOf("channel" to id), "Channel: $label. The server follows it from the next check.") },
                                )
                            }
                        }
                    }
                }
            } else if (u.installed) {
                item { InfoRow("Updates", "${if (u.auto == false) "Paused" else "Automatic"} · ${ServerInfo.channelName(u.channel)}") }
            }
            item {
                SetFoot(
                    when {
                        !u.installed -> "Automatic updates are not set up on this server yet. Once as root on the server: sudo /opt/taskdesk-deploy/scripts/update-server.sh. After that every update goes through Taskdesk."
                        u.admin == true -> "Checks every 5 minutes. A new version that restarts the service waits up to 10 minutes for a moment without a working task; tasks resume after it. " +
                            (ServerInfo.channels.firstOrNull { it.first == (u.channel ?: "stable") }?.third ?: "")
                        else -> "Everyone of the server can update it now. " +
                            (u.admins?.takeIf { it.isNotEmpty() }?.let { "${it.joinToString(", ")} can change the channel and automatic updates." } ?: "An admin of the server can change the channel and automatic updates.")
                    },
                )
            }
        }

        item { Head("Switch or disconnect") }
        item { SettingsRow("Disconnect from $hostName", danger = true, chevron = false) { disconnecting = true } }
        item { SetFoot("This phone forgets $hostName. To switch to another server, disconnect and connect to it: press ⇧I in Taskdesk on your computer and scan the code, or open a join code of the Taskdesk network.") }
    }

    if (disconnecting) AlertDialog(
        onDismissRequest = { disconnecting = false },
        title = { Text("Disconnect from $hostName?") },
        text = { Text("Your tasks stay ${if (isServer) "on the server" else "in Taskdesk"}. Connect this phone again, or to another server, any time.") },
        confirmButton = { TextButton(onClick = { disconnecting = false; onDisconnect() }) { Text("Disconnect", color = p.danger) } },
        dismissButton = { TextButton(onClick = { disconnecting = false }) { Text("Cancel") } },
    )
}

private fun waitLine(u: ServerUpdate): String {
    var s = u.working?.let { if (it == 1) "1 task works" else "$it tasks work" } ?: "Waits for no task working"
    u.waitUntil?.let { s += ", by ${DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(it.toLong()))} at the latest" }
    return s
}
