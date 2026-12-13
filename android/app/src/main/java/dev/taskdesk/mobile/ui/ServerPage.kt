package dev.taskdesk.mobile.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import dev.taskdesk.mobile.api.MeshPage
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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.text.style.TextOverflow
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.ServerEntry
import dev.taskdesk.mobile.Servers
import dev.taskdesk.mobile.ServerInfo
import dev.taskdesk.mobile.SettingsTree
import dev.taskdesk.mobile.vault.Note
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.Me
import dev.taskdesk.mobile.api.ServerUpdate
import dev.taskdesk.mobile.api.TrackReport
import dev.taskdesk.mobile.api.VersionInfo
import dev.taskdesk.mobile.tr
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
suspend fun loadServer(api: Api, build: Long = 0, version: String? = null): ServerState {
    val v = runCatching { api.version() }.getOrNull()
    val u = if (v?.mode == "mac") null else runCatching { api.serverUpdate() }.getOrNull()
    val t = if (build > 0) runCatching { api.track(build, version) }.getOrNull() else null
    return ServerState(v, u, t)
}

/** This app's version as every app shows it, "0.3.3 (build 195)": versionName (package.json's) and versionCode. */
fun appVersionLabel(context: android.content.Context): String? = runCatching {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    ServerInfo.appVersion(info.versionName, appBuild(context).takeIf { it > 0 }?.toString())
}.getOrNull()

/** This app's versionName (package.json's version). */
fun appVersionName(context: android.content.Context): String? = runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull()

/** This app's versionCode, the build the server compares with its channels (server/track.ts). */
fun appBuild(context: android.content.Context): Long = runCatching {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    if (android.os.Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong() // i18n-ignore: annotation
}.getOrDefault(0L)

/** The saved servers for a switcher (Settings › Environments, the task list's top bar): their labels (Servers.labels), the
 *  current one and what a pick does. */
class ServerChoice(val entries: List<Entry>, val current: String?, val onSwitch: (String) -> Unit, val onAdd: () -> Unit) {
    class Entry(val id: String, val label: String, val host: String)
    val currentLabel: String? get() = entries.firstOrNull { it.id == current }?.label

    companion object {
        fun of(list: List<ServerEntry>, current: String?, onSwitch: (String) -> Unit, onAdd: () -> Unit) =
            ServerChoice(list.zip(Servers.labels(list.map { it.saved })).map { (e, l) -> Entry(e.id, l, e.host) }, current, onSwitch, onAdd)
    }
}

/** One saved server: a check on the current one, a tap switches to it, the cross removes it (after asking). */
@Composable
private fun ServerRow(e: ServerChoice.Entry, current: Boolean, onSwitch: () -> Unit, onRemove: () -> Unit) {
    val p = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().clickable(enabled = !current, onClick = onSwitch).padding(start = 16.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (current) Icon(Icons.Filled.Check, tr("Current"), tint = p.ink, modifier = Modifier.size(20.dp)) else Spacer(Modifier.size(20.dp))
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Text(e.label, color = p.ink, fontWeight = if (current) FontWeight.SemiBold else null, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (e.label != e.host) Text(e.host, style = MaterialTheme.typography.bodySmall, color = p.inkFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        IconButton(onClick = onRemove) { Icon(Icons.Filled.Close, tr("Remove {name}", "name" to e.label), tint = p.inkFaint, modifier = Modifier.size(20.dp)) }
    }
}

/**
 * The server's updates for Settings › Maintenance (the iPhone's CareView), in the spec's first two blocks
 * (SettingsTree.Care): the state with Update now, then Update settings (automatic updates and the channel for an admin,
 * the versions). Also the One track warning when this app is not on the server's channel. The words come from
 * ServerInfo (web/serverinfo.ts). `load` reads the state again, `send` asks for an update or a setting.
 */
class ServerUpdates(private val load: suspend () -> ServerState?, private val send: (suspend (Map<String, Any?>) -> ServerUpdate)?, private val scope: kotlinx.coroutines.CoroutineScope) {
    var state by mutableStateOf<ServerState?>(null)
    var busy by mutableStateOf(false)
    var note by mutableStateOf<Note?>(null)
    var loaded by mutableStateOf(false)
    val canAsk: Boolean get() = send != null

    suspend fun reload() { load()?.let { state = it }; loaded = true }

    fun ask(body: Map<String, Any?>, done: String) = scope.launch {
        val s = send ?: return@launch
        busy = true
        val pickedChannel = body["channel"] as? String
        runCatching { s(body) }
            .onSuccess { u ->
                val merged = u.copy(
                    version = u.version ?: state?.update?.version,
                    // The server writes the channel request to disk and updates status.json asynchronously: show the picked channel right away.
                    channel = pickedChannel ?: u.channel,
                )
                state = (state ?: ServerState()).copy(update = merged)
                note = Note(true, done)
            }
            .onFailure { note = Note(false, it.message ?: tr("Did not work")) }
        busy = false
        delay(1500)
        reload()
    }
}

/** The server's updates, loaded when the page opens and followed while an update runs. null `load`: the demo. */
@Composable
fun rememberServerUpdates(load: (suspend () -> ServerState?)?, send: (suspend (Map<String, Any?>) -> ServerUpdate)?): ServerUpdates? {
    val scope = rememberCoroutineScope()
    val u = remember { load?.let { ServerUpdates(it, send, scope) } } ?: return null
    LaunchedEffect(Unit) { u.reload() }
    val running = u.state?.update?.let { it.pending == true || it.state == "updating" || it.state == "waiting" } == true
    LaunchedEffect(running) { while (running) { delay(5000); u.reload() } }
    return u
}

/** One track: this app is not on the server's channel (SERVER = DESKTOP = MOBILE), with the ways to fix it. */
internal fun LazyListScope.trackBlock(up: ServerUpdates, offline: Boolean) {
    val s = up.state ?: return
    val t = s.track?.takeIf { it.mismatch } ?: return
    item { Head(tr("One track")) }
    item { Plain(t.warning ?: tr("This app is not on the server's channel.")) }
    t.actions.forEach { a ->
        if (a.kind == "switch" && a.channel != null) item {
            SettingsRow(a.label, chevron = false, enabled = !up.busy && !offline && s.update?.admin == true) {
                up.ask(mapOf("channel" to a.channel), tr("Channel: {name}. The server and the desktop app follow it from the next check.", "name" to ServerInfo.channelName(a.channel)))
            }
        } else if (a.url != null) item {
            val uri = androidx.compose.ui.platform.LocalUriHandler.current
            SettingsRow(a.label) { runCatching { uri.openUri(a.url) } }
        }
    }
    item { SetFoot(if (s.update?.admin == true) tr("Server, desktop app and phone app belong on the same channel.") else tr("Server, desktop app and phone app belong on the same channel. Only an admin can switch the server and the desktop app.")) }
}

/** Updates, the first block of Maintenance: the state, why it waits, the last check and Update now. `fallback`: the
 *  care status's line while the server's own state is not there (a single computer answers no /api/server-update). */
internal fun LazyListScope.updatesBlock(up: ServerUpdates, offline: Boolean, fallback: String?) {
    val s = up.state
    val u = s?.update
    val v = u?.version ?: s?.version
    item { Spacer8() }
    if (s == null) {
        item { if (fallback != null) InfoRow(tr(SettingsTree.Care.UPDATES), fallback) else if (!up.loaded) CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp) }
        return
    }
    item { InfoRow(tr(SettingsTree.Care.UPDATES), u?.let { ServerInfo.updateLabel(it)?.text } ?: ServerInfo.behindLabel(v?.behind?.commits) ?: fallback ?: tr("Up to date")) }
    if (u == null) return
    if (u.state == "waiting") item { InfoRow(tr("Why it waits"), waitLine(u)) }
    if (u.state == "failed" && !u.message.isNullOrEmpty()) item { Plain(u.message) }
    u.checkedAt?.let { at -> item { InfoRow(tr("Last check"), DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(at.toLong()))) } }
    if (u.installed && up.canAsk) item {
        SettingsRow(
            if (u.state == "waiting") tr("Update now, tasks resume") else tr("Update now"),
            value = if (up.busy) "…" else null, chevron = false,
            enabled = !up.busy && !offline && u.pending != true && u.state != "updating",
        ) { up.ask(mapOf("now" to true), tr("Update started. Working tasks resume after the restart.")) }
    }
    if (!u.installed) item { SetFoot(tr("Automatic updates are not set up on this server yet. Once as root on the server: sudo /opt/taskdesk-deploy/scripts/update-server.sh. After that every update goes through Taskdesk.")) }
}

/** Update settings: automatic updates and the channel (an admin changes them), the versions of the server and this app. */
internal fun LazyListScope.updateSettingsBlock(up: ServerUpdates, offline: Boolean) {
    val s = up.state ?: return
    val u = s.update
    val v = u?.version ?: s.version
    val canSwitch = ServerInfo.canSwitchChannel(u)
    if (v?.commit == null && u?.installed != true) return
    item { Head(tr(SettingsTree.Care.UPDATE_SETTINGS)) }
    if (u != null && u.admin == true && u.installed && up.canAsk) {
        item {
            SwitchRow(tr("Update automatically"), null, u.auto != false, !up.busy && !offline) { on ->
                up.ask(mapOf("auto" to on), if (on) tr("Automatic updates on") else tr("Automatic updates paused (Update now still works)"))
            }
        }
        item {
            val p = LocalPalette.current
            var channelOpen by remember { mutableStateOf(false) }
            val currentChannel = ServerInfo.channelId(u.channel)
            Box {
                SettingsRow(tr("Channel"), value = ServerInfo.channelName(u.channel), enabled = !up.busy && !offline) { channelOpen = true }
                DropdownMenu(channelOpen, onDismissRequest = { channelOpen = false }, modifier = Modifier.align(Alignment.TopEnd)) {
                    ServerInfo.channels.forEach { (id, label, tip) ->
                        DropdownMenuItem(
                            text = {
                                Column {
                                    Text(label, fontWeight = if (id == currentChannel) FontWeight.SemiBold else null)
                                    Text(tip, style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                                }
                            },
                            onClick = {
                                channelOpen = false
                                if (id != currentChannel) up.ask(mapOf("channel" to id), tr("Channel: {name}. The server follows it from the next check.", "name" to label))
                            },
                        )
                    }
                }
            }
        }
    } else if (u?.installed == true) {
        item { InfoRow(tr("Automatic updates"), (if (u.auto == false) tr("Paused") else tr("Automatic")) + " · " + ServerInfo.channelName(u.channel)) }
    }
    if (v?.commit != null) {
        item { InfoRow(tr("Running"), (ServerInfo.serverVersion(v.version, v.commit) ?: v.commit.take(7)) + (v.at?.let { " · " + DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(it.toLong())) } ?: "")) }
        item { appVersionLabel(androidx.compose.ui.platform.LocalContext.current)?.let { a -> InfoRow(tr("This app"), a) } }
        // When the person can switch the channel above, no second display-only Channel row (#1325).
        if (!canSwitch && u?.installed != true) item { InfoRow(tr("Channel"), ServerInfo.channelName(u?.channel ?: v.channel)) }
        item { InfoRow(tr("Newest"), ServerInfo.behindLabel(v.behind?.commits) ?: tr("Up to date")) }
    }
    if (u != null && u.installed) item {
        SetFoot(
            if (u.admin == true) tr("Checks every 5 minutes; a restart waits up to 10 minutes for no working task.") + " " +
                (ServerInfo.channels.firstOrNull { it.first == ServerInfo.channelId(u.channel) }?.third ?: "")
            else u.admins?.takeIf { it.isNotEmpty() }?.let { tr("{names} can change the channel and automatic updates.", "names" to it.joinToString(", ")) } ?: tr("An admin of the server can change the channel and automatic updates."),
        )
    }
}

/**
 * The network blocks at the end of Settings › Environments (DevicesScreen; the web's NetworkPage in web/Network.tsx, the
 * iPhone's NetworkSections), in the groups of web/settings.cases.json (SettingsTree.Places): the Taskdesk network (a
 * one-time code for another phone, a QR code, or a computer, text to paste into the desktop app; only the person makes a
 * code; the code shows right below), the Connection (the server this phone is connected to: address, the saved servers
 * to switch, add or remove (web/servers.ts), how it is reached, Disconnect: the current one is removed, the next saved
 * one takes over) and Shared links under Advanced, folded like the web's. In the demo only Leave the demo.
 * The state lives here (`rememberNetworkBlocks`), so a code survives scrolling; `networkBlocks` puts the items into the
 * page's list and `NetworkDialogs` shows its questions.
 */
class NetworkBlocks internal constructor(private val api: Api, private val scope: kotlinx.coroutines.CoroutineScope) {
    /** The server's own word (GET /api/version): a shared server, not a single computer; null: not known yet. */
    var isServerNow by mutableStateOf<Boolean?>(null)
    var disconnecting by mutableStateOf(false)
    var removing by mutableStateOf<ServerChoice.Entry?>(null)
    var mesh by mutableStateOf<MeshPage?>(null)
    internal var join by mutableStateOf<MeshJoinCode?>(null)
    var error by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false)
    var copied by mutableStateOf(false)
    /** Advanced (Shared links): folded, like the web's. */
    var advanced by mutableStateOf(false)

    suspend fun loadMesh() { runCatching { api.mesh() }.onSuccess { mesh = it; error = null }.onFailure { error = it.message } }

    fun add(kind: String) = scope.launch {
        busy = true
        runCatching { api.meshJoin(kind) }
            .onSuccess { join = MeshJoinCode(kind, it.code, runCatching { java.time.Instant.parse(it.expires) }.getOrNull()); copied = false; error = null }
            .onFailure { error = it.message }
        busy = false
    }
}

/** The network blocks' state for this pairing: loads the server's kind and the Taskdesk network, and while a code is
 *  shown reads the network again (a new device shows up on Environments once it joined; the code stays until Done). */
@Composable
fun rememberNetworkBlocks(api: Api, pairing: Pairing): NetworkBlocks {
    val scope = rememberCoroutineScope()
    val b = remember(pairing.host, pairing.port) { NetworkBlocks(api, scope) }
    LaunchedEffect(b) {
        if (pairing.isDemo) return@LaunchedEffect
        launch { b.isServerNow = runCatching { api.version() }.getOrNull()?.let { it.mode != "mac" } }
        launch { b.loadMesh() }
    }
    LaunchedEffect(b.join) { while (b.join != null) { delay(4000); b.loadMesh() } }
    return b
}

/** The network blocks as items of Environments' list (see NetworkBlocks). */
internal fun LazyListScope.networkBlocks(
    b: NetworkBlocks, api: Api, pairing: Pairing, me: Me?, offline: Boolean, onDisconnect: () -> Unit,
    servers: ServerChoice? = null,
) {
    if (pairing.isDemo) {
        item { Spacer8() }
        item { Plain(tr("The demo: sample tasks, nothing runs.")) }
        item { SettingsRow(tr("Leave the demo"), danger = true, chevron = false, onClick = onDisconnect) }
        item { SetFoot(tr("To use your own Taskdesk, leave the demo and connect to it with a code from Taskdesk on your computer.")) }
        return
    }
    val n = SettingsTree.Places
    val isServer = b.isServerNow ?: (me?.multiplayer == true)

    // Taskdesk network: a one-time code for a phone (QR code) or a computer (pasted into the desktop app), as the web's.
    item { Head(tr(n.MESH)) }
    val m = b.mesh
    when {
        m == null -> item { CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp) }
        !m.on -> item { Foot(tr("The Taskdesk network is off on this server. Devices reach it through Tailscale.")) }
        else -> item {
            Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { b.add("phone") }, enabled = !b.busy, modifier = Modifier.weight(1f)) { Text(tr(n.ADD_PHONE)) }
                OutlinedButton(onClick = { b.add("desktop") }, enabled = !b.busy, modifier = Modifier.weight(1f)) { Text(tr(n.ADD_COMPUTER)) }
            }
        }
    }
    // The code (or an error) right below the buttons, where the tap was.
    b.error?.let { e -> item { Text(e, color = LocalPalette.current.danger, modifier = Modifier.padding(16.dp)) } }
    b.join?.let { j ->
        item { Head(if (j.kind == "phone") tr("Scan it with the other phone's Taskdesk app") else tr("Paste it into the desktop app on the computer")) }
        item {
            val clipboard = androidx.compose.ui.platform.LocalClipboardManager.current
            val ctx = androidx.compose.ui.platform.LocalContext.current
            Panel {
                if (j.kind == "phone") {
                    val qr = remember(j.code) { qrBitmap(j.code) }
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Image(qr.asImageBitmap(), tr("Invite link for the Taskdesk network"), Modifier.size(240.dp), filterQuality = FilterQuality.None)
                    }
                } else {
                    Text(j.code, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodySmall, maxLines = 4)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { clipboard.setText(AnnotatedString(j.code)); b.copied = true }, modifier = Modifier.weight(1f)) { Text(if (b.copied) tr("Copied") else tr("Copy the code")) }
                        OutlinedButton(onClick = {
                            val send = android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, j.code)
                            ctx.startActivity(android.content.Intent.createChooser(send, tr("Send it to the computer")))
                        }) { Text(tr("Send")) }
                    }
                }
                TextButton(onClick = { b.join = null; b.copied = false }) { Text(tr("Done")) }
            }
        }
        item {
            val until = j.expires?.let { java.time.format.DateTimeFormatter.ofPattern("HH:mm").withZone(java.time.ZoneId.systemDefault()).format(it) }
            Foot((if (until != null) tr("Valid once, until {time}. Keep it private: whoever uses it acts as you.", "time" to until) else tr("Valid once. Keep it private: whoever uses it acts as you.")) + if (j.kind == "phone") "" else " " + tr("On the computer: the desktop app's start page, or its menu File › Server › Add Server…"))
        }
    }

    // Connection: the server this phone uses, its saved servers, how it is reached, Disconnect.
    item { Head(tr(n.CONNECTION)) }
    item { InfoRow(tr(n.ADDRESS), pairing.mesh?.let { pairing.host } ?: "${pairing.host}:${pairing.port}") }
    // The servers this phone is connected to: tap one to switch, add another, remove one.
    if (servers != null) {
        item { Text(tr(n.YOUR_SERVERS), color = LocalPalette.current.ink, modifier = Modifier.padding(start = 16.dp, top = 12.dp, bottom = 4.dp)) }
        servers.entries.forEach { e -> item(key = "server:" + e.id) { ServerRow(e, e.id == servers.current, onSwitch = { servers.onSwitch(e.id) }, onRemove = { b.removing = e }) } }
        item { SettingsRow(tr("Add server")) { servers.onAdd() } }
    }
    item { InfoRow(tr("Connected via"), ServerInfo.connectionWord(pairing.mesh != null)) }
    item { InfoRow(tr("Status"), if (offline) tr("Offline (view only)") else tr("Connected")) }
    val more = (servers?.entries?.size ?: 0) > 1
    item { SettingsRow(if (isServer) tr("Disconnect from the server") else tr("Disconnect from Taskdesk"), danger = true, chevron = false) { b.disconnecting = true } }
    item {
        SetFoot(
            listOf(
                if (pairing.mesh != null) tr("Reached over the Taskdesk network, through the app's own connection.")
                else tr("Reached over Tailscale: keep it on, on this phone and where Taskdesk runs."),
                if (more) tr("Tap a server to switch to it. Disconnect: this phone forgets this server and goes on with the next one.")
                else tr("Disconnect: this phone forgets it. Your tasks stay where they are."),
            ).joinToString(" "),
        )
    }

    // Advanced: Shared links, folded like the web's (CarePage's fold).
    item {
        Row(Modifier.fillMaxWidth().clickable { b.advanced = !b.advanced }, verticalAlignment = Alignment.CenterVertically) {
            Head(tr("Advanced"))
            Text(if (b.advanced) "▾" else "▸", color = LocalPalette.current.inkFaint, modifier = Modifier.padding(start = 6.dp, top = 18.dp)) // i18n-ignore: a fold mark
        }
    }
    if (b.advanced) sharedLinksBlock(api)
}

/** The network blocks' questions: remove a saved server, disconnect from the current one. */
@Composable
internal fun NetworkDialogs(b: NetworkBlocks, me: Me?, onDisconnect: () -> Unit, servers: ServerChoice?, onRemove: (String) -> Unit) {
    val p = LocalPalette.current
    val isServer = b.isServerNow ?: (me?.multiplayer == true)
    b.removing?.let { e ->
        val last = (servers?.entries?.size ?: 1) <= 1
        AlertDialog(
            onDismissRequest = { b.removing = null },
            title = { Text(tr("Remove {name}?", "name" to e.label)) },
            text = {
                Text(
                    if (last) tr("Your tasks stay on the server. This phone forgets it and shows the connect screen; connect again any time.")
                    else if (e.id == servers?.current) tr("Your tasks stay on the server. This phone forgets it and switches to the next server in the list.")
                    else tr("Your tasks stay on the server. This phone forgets it; connect again any time."),
                )
            },
            confirmButton = { TextButton(onClick = { b.removing = null; if (last) onDisconnect() else onRemove(e.id) }) { Text(tr("Remove"), color = p.danger) } },
            dismissButton = { TextButton(onClick = { b.removing = null }) { Text(tr("Cancel")) } },
        )
    }

    if (b.disconnecting) AlertDialog(
        onDismissRequest = { b.disconnecting = false },
        title = { Text(if (isServer) tr("Disconnect from the server?") else tr("Disconnect from Taskdesk?")) },
        text = { Text(if (isServer) tr("Your tasks stay on the server. Connect this phone again, or to another server, any time.") else tr("Your tasks stay in Taskdesk. Connect this phone again, or to another server, any time.")) },
        confirmButton = { TextButton(onClick = { b.disconnecting = false; onDisconnect() }) { Text(tr("Disconnect"), color = p.danger) } },
        dismissButton = { TextButton(onClick = { b.disconnecting = false }) { Text(tr("Cancel")) } },
    )
}

/** A one-time code of the Taskdesk network on screen: for a phone (a QR code) or a computer (text), until when. */
internal data class MeshJoinCode(val kind: String, val code: String, val expires: java.time.Instant?)

private fun waitLine(u: ServerUpdate): String {
    var s = u.working?.let { if (it == 1) tr("1 task works") else tr("{n} tasks work", "n" to it) } ?: tr("Waits for no task working")
    u.waitUntil?.let { s += ", " + tr("by {time} at the latest", "time" to DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(it.toLong()))) }
    return s
}
