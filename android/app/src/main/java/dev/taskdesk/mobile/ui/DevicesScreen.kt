package dev.taskdesk.mobile.ui

import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import dev.taskdesk.mobile.api.Api
import dev.taskdesk.mobile.api.MeshDevice
import dev.taskdesk.mobile.api.Me
import dev.taskdesk.mobile.api.MeshPage
import dev.taskdesk.mobile.api.Place
import dev.taskdesk.mobile.DeviceGroups
import dev.taskdesk.mobile.Pairing
import dev.taskdesk.mobile.ServerInfo
import dev.taskdesk.mobile.tr
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Settings › Environments (the iPhone's DevicesView, the web's Settings › Environments): the server (one per Taskdesk network), then
 * My devices, each machine once: the person's devices on the server's own Taskdesk network (server/mesh.ts, docs/mesh.md;
 * removing one) and the computers and SSH machines that run tasks (an admin adds an SSH machine, removes one and picks
 * the default, as on the web). A computer that is both is one row (DeviceGroups.kt). Then Where new tasks run: whether
 * new tasks go to your computer, and how many at once (with a paired computer). Then the network blocks
 * (`networkBlocks`, ServerPage.kt): the Taskdesk network with Add a phone / Add a computer, the Connection (the server,
 * your servers, Disconnect) and Shared links under Advanced; in the demo Leave the demo. The Tailscale banner is on top.
 * `windowsOnly`: every paired computer is a Windows PC, where placement does not send tasks.
 */
@Composable
fun DevicesScreen(
    api: Api, pairing: Pairing, me: Me? = null, route: String = "Internet", windowsOnly: Boolean = false,
    offline: Boolean = false, onDisconnect: () -> Unit = {}, servers: ServerChoice? = null, onRemove: (String) -> Unit = {},
    onBack: () -> Unit,
) {
    val p = LocalPalette.current
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var mesh by remember { mutableStateOf<MeshPage?>(null) }
    var places by remember { mutableStateOf<List<Place>?>(null) }
    var removing by remember { mutableStateOf<MeshDevice?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var addingPlace by remember { mutableStateOf(false) }
    var placeName by remember { mutableStateOf("") }
    var placeSsh by remember { mutableStateOf("") }
    var removingPlace by remember { mutableStateOf<Place?>(null) }
    var checking by remember { mutableStateOf(false) }
    val admin = me?.multiplayer != true || me.admin == true
    // Map (the default) or List, kept like the web's `taskdesk-environments-view`.
    val prefs = remember { ctx.getSharedPreferences("taskdesk-ui", android.content.Context.MODE_PRIVATE) }
    var viewMode by remember { mutableStateOf(if (prefs.getString("taskdesk-environments-view", "map") == "list") "list" else "map") }
    fun pickView(m: String) { viewMode = m; prefs.edit().putString("taskdesk-environments-view", m).apply() }

    suspend fun loadMesh() { runCatching { api.mesh() }.onSuccess { mesh = it; error = null }.onFailure { error = it.message } }
    // The network blocks at the end; a device that joined with their code shows up in My devices too.
    val net = rememberNetworkBlocks(api, pairing)
    LaunchedEffect(net.mesh) { net.mesh?.let { mesh = it } }
    LaunchedEffect(Unit) {
        launch { loadMesh() }
        launch { runCatching { api.places() }.onSuccess { places = it } }
    }
    suspend fun loadPlaces(fresh: Boolean = false) { runCatching { api.places(fresh) }.onSuccess { places = it } }
    fun placeAction(block: suspend () -> Unit) = scope.launch {
        runCatching { block() }.onSuccess { error = null }.onFailure { error = it.message }
        loadPlaces()
    }
    // An error shows at the top of the page: scroll up to it, or the tap looks like it did nothing.
    val list = rememberLazyListState()
    LaunchedEffect(error) { if (error != null) list.animateScrollToItem(0) }

    val P = dev.taskdesk.mobile.SettingsTree.Places
    // The spec's blocks (web/settings.cases.json "places"): Map or List with Add environment, in the list the server and My
    // devices, then Where new tasks run, then the Taskdesk network, Connection and Shared links (networkBlocks).
    Page(tr(dev.taskdesk.mobile.SettingsTree.section("places").key), onBack, list) {
        // Transition banner while the pairing is over Tailscale; remove with the Tailscale code (TAS-298).
        if (!pairing.isDemo) ServerInfo.tailscaleNotice(pairing.overTailscale)?.let { t -> item { TailscaleNote(t) } }
        error?.let { e -> item { Text(e, color = p.danger, modifier = Modifier.padding(16.dp)) } }
        // Map or List, with Add environment (an admin), as the web's page head.
        item {
            Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((mode, label) in listOf("map" to tr("Map"), "list" to tr("List"))) {
                    if (viewMode == mode) Button(onClick = { pickView(mode) }, modifier = Modifier.weight(1f)) { Text(label) }
                    else OutlinedButton(onClick = { pickView(mode) }, modifier = Modifier.weight(1f)) { Text(label) }
                }
            }
        }
        if (admin) item {
            OutlinedButton(onClick = { placeName = ""; placeSsh = ""; addingPlace = true }, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth()) { Text(tr(P.ADD_ENVIRONMENT)) }
        }
        val m = mesh
        if (viewMode == "map") {
            item { EnvMapView(places, admin, route, onDefault = { pl -> placeAction { api.defaultPlace(pl.id) } }, onRemove = { pl -> placeAction { api.removePlace(pl.id) } }) }
            item { Foot(if (admin) tr("Tap a machine for its details. An admin makes one the default for new tasks or removes one no task runs on.") else tr("An admin of the server adds machines and picks the default.")) }
        } else {
            // The server (one per Taskdesk network), then My devices: every machine once, a computer that is both a device of the network and
            // a place for tasks as one row (DeviceGroups.kt, web/devicegroups.cases.json).
            val groups = places?.let { DeviceGroups.group(it, m?.devices ?: emptyList()) }
            item { Head(tr(P.SERVER)) }
            if (groups == null) item { CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp) }
            else groups.server.forEach { pl -> item(key = "s-" + pl.id) { MachinePanel(pl, null, pl.name, admin, onDefault = { placeAction { api.defaultPlace(pl.id) } }, onRemovePlace = { removingPlace = pl }, onRemoveDevice = {}) } }

            item { Head(tr(P.MY_DEVICES)) }
            if (groups == null || m == null) item { CircularProgressIndicator(Modifier.padding(16.dp).size(20.dp), strokeWidth = 2.dp) }
            else {
                if (groups.rows.isEmpty()) item { Foot(if (m.on) tr("No device yet. Add your computer or a phone.") else tr("The Taskdesk network is off on this server. Devices reach it through Tailscale.")) }
                groups.rows.forEach { r -> item(key = r.key) { MachinePanel(r.place, r.device, r.name, admin, onDefault = { r.place?.let { pl -> placeAction { api.defaultPlace(pl.id) } } }, onRemovePlace = { removingPlace = r.place }, onRemoveDevice = { removing = r.device }) } }
                item {
                    OutlinedButton(onClick = { scope.launch { checking = true; loadPlaces(fresh = true); loadMesh(); checking = false } }, enabled = !checking, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) { Text(if (checking) tr("Checking…") else tr("Check again")) }
                }
                item { Foot(if (admin) tr("Make a machine the default for new tasks, or remove one no task runs on. Each device reaches only this server, never another person's devices.") else tr("An admin of the server adds machines and picks the default. Each device reaches only this server, never another person's devices.")) }
            }
        }

        // Where new tasks run: the person's placement settings (server/placement.ts), with a computer linked.
        if (places?.any { it.mac == true } == true && !windowsOnly) {
            item { Head(tr(P.WHERE_NEW_TASKS)) }
            item { PlacementRows({ path, method, body -> api.call(path, method, body) }, windowsOnly) }
        }

        networkBlocks(net, api, pairing, me, offline, onDisconnect, servers)
    }
    NetworkDialogs(net, me, onDisconnect, servers, onRemove)

    removingPlace?.let { pl ->
        AlertDialog(
            onDismissRequest = { removingPlace = null },
            title = { Text(tr("Remove {name}?", "name" to pl.name)) },
            text = { Text(tr("New tasks no longer run there. Add it again any time.")) },
            confirmButton = { TextButton(onClick = { removingPlace = null; placeAction { api.removePlace(pl.id) } }) { Text(tr("Remove"), color = p.danger) } },
            dismissButton = { TextButton(onClick = { removingPlace = null }) { Text(tr("Cancel")) } },
        )
    }
    if (addingPlace) AlertDialog(
        onDismissRequest = { if (!busy) addingPlace = false },
        title = { Text(tr("Add a place")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(placeName, { placeName = it }, label = { Text(tr("Name")) }, placeholder = { Text(tr("Build server")) }, singleLine = true)
                OutlinedTextField(placeSsh, { placeSsh = it }, label = { Text(tr("SSH host")) }, placeholder = { Text(tr("my-server or user@host")) }, singleLine = true)
                Text(tr("A machine the server reaches with SSH (key login, an alias from its ~/.ssh/config or user@host), with an AI CLI installed and signed in. Taskdesk checks it right away."), style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && placeName.isNotBlank() && placeSsh.isNotBlank(), onClick = {
                scope.launch {
                    busy = true
                    runCatching { api.addPlace(placeName.trim(), placeSsh.trim()) }
                        .onSuccess { pl -> addingPlace = false; error = if (pl.status?.ok == false) "${pl.name}: ${pl.status.error ?: tr("not reachable")}" else null }
                        .onFailure { error = it.message }
                    busy = false
                    loadPlaces()
                }
            }) { Text(if (busy) tr("Checking…") else tr("Add and check")) }
        },
        dismissButton = { TextButton(onClick = { addingPlace = false }, enabled = !busy) { Text(tr("Cancel")) } },
    )
    removing?.let { d ->
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text(tr("Remove {name}?", "name" to d.name)) },
            text = { Text(tr("It can no longer reach this server until you add it again.")) },
            confirmButton = {
                TextButton(onClick = {
                    removing = null
                    scope.launch { runCatching { api.meshRemove(d.id) }.onSuccess { loadMesh() }.onFailure { error = it.message } }
                }) { Text(tr("Remove"), color = p.danger) }
            },
            dismissButton = { TextButton(onClick = { removing = null }) { Text(tr("Cancel")) } },
        )
    }
}

/** One machine of the page: the server, a device of the network, a computer or SSH machine that runs tasks, or a computer that is both. */
@Composable
private fun MachinePanel(pl: Place?, d: MeshDevice?, name: String, admin: Boolean, onDefault: () -> Unit, onRemovePlace: () -> Unit, onRemoveDevice: () -> Unit) {
    val p = LocalPalette.current
    val own = pl != null && (pl.mac == true || pl.ssh != null)
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(name + (if (pl?.default == true) " · " + tr("New tasks") else "") + (if (own && pl?.status?.ok != false) " · " + tr("Runs agents") else ""), color = p.ink)
                val state = when {
                    d != null -> stateOf(d)
                    pl?.status?.ok == false -> pl.status.error ?: tr("Not reachable")
                    else -> null
                }
                val sub = listOfNotNull(state, pl?.let { x -> x.subtitle.takeIf { it.isNotEmpty() && x.status?.ok != false } }, pl?.ssh?.let { "ssh $it" }).joinToString(" · ")
                if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.labelSmall, color = if (pl?.status?.ok == false || d?.online == false) p.inkFaint else p.live)
            }
            pl?.tasks?.takeIf { it > 0 }?.let { n -> Text(if (n == 1) tr("1 task") else tr("{n} tasks", "n" to n), style = MaterialTheme.typography.labelSmall, color = p.inkFaint) }
        }
        val canDefault = admin && pl != null && !pl.default && pl.mac != true
        val canRemovePlace = admin && pl?.ssh != null && (pl.tasks ?: 0) == 0
        if (canDefault || canRemovePlace || d != null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (canDefault) TextButton(onClick = onDefault) { Text(tr("Default for new tasks")) }
            if (canRemovePlace) TextButton(onClick = onRemovePlace) { Text(tr("Remove"), color = p.danger) }
            if (d != null) TextButton(onClick = onRemoveDevice) { Text(tr("Remove from the network"), color = p.danger) }
        }
    }
}


private fun stateOf(d: MeshDevice): String {
    if (d.online) return tr("Online")
    val at = d.lastSeen?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return tr("Offline")
    val ago = Duration.between(at, Instant.now())
    return when {
        ago.toMinutes() < 60 -> tr("Seen {n} min ago", "n" to ago.toMinutes().coerceAtLeast(1))
        ago.toHours() < 24 -> tr("Seen {n} h ago", "n" to ago.toHours())
        else -> tr("Seen {n} d ago", "n" to ago.toDays())
    }
}

internal fun qrBitmap(text: String): Bitmap {
    val m = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 2))
    val scale = 8
    val bmp = Bitmap.createBitmap(m.width * scale, m.height * scale, Bitmap.Config.ARGB_8888)
    for (y in 0 until m.height) for (x in 0 until m.width) {
        val c = if (m.get(x, y)) android.graphics.Color.BLACK else android.graphics.Color.WHITE
        for (dy in 0 until scale) for (dx in 0 until scale) bmp.setPixel(x * scale + dx, y * scale + dy, c)
    }
    return bmp
}
