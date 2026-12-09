package dev.taskdesk.mobile

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.os.Build
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/**
 * The Taskdesk network on this phone (docs/mesh.md, "The client contract"): the Go node of `mesh/mobile`, built with
 * gomobile into taskdesk-net.aar (scripts/mesh-android.sh). Userspace, no VpnService: it carries only this app's own
 * requests. The node opens a proxy on 127.0.0.1:<port> to the server's phone listener; every request there carries
 * the per-start secret in `X-Taskdesk-Net` (`Api`).
 *
 * The node runs while the app is in front (`foreground`, from the process lifecycle in TaskdeskApp) and stops in the
 * background. A call from the background (a notification's action, the push token) starts it for that call; it stops
 * again after [IDLE_MS] without a call. Its keys live in the app's no-backup files, one folder per server; the join
 * key is used only for the first start (pairing) and never stored. A change of the phone's network does not start it
 * again: the running node is told ([networkChanged]).
 */
object MeshNode {
    /** The Go side, swappable in tests. */
    interface Engine {
        fun start(control: String, key: String, stateDir: String, hostname: String, target: String): String
        fun stop()
        /** Tells the running node that the phone's network changed (`mobile.NetworkChanged`). */
        fun networkChanged(ifName: String, gateway: String)
    }

    @Serializable
    data class Running(val listen: String, val secret: String, val ip: String = "")

    const val HEADER = "X-Taskdesk-Net"
    const val IDLE_MS = 30_000L

    private val json = Json { ignoreUnknownKeys = true }
    private val lock = Mutex()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    /** The app's no-backup files folder (`init`). */
    private var root: File? = null
    var engine: Engine = GoEngine
    @Volatile private var running: Running? = null
    @Volatile private var runningFor: MeshLink? = null
    @Volatile var foreground = false
        private set
    private var idleStop: Job? = null

    fun init(ctx: Context) {
        root = ctx.noBackupFilesDir
        watchNetwork(ctx)
    }

    /** Tests: the folder that holds the nodes' keys. */
    internal fun initForTest(dir: File) { root = dir }

    /** The answer of `mobile.Start`: {"listen":"127.0.0.1:<port>","secret":"…","ip":"…"}; only a loopback address. */
    fun parseAnswer(text: String): Running {
        val r = json.decodeFromString(Running.serializer(), text)
        val port = r.listen.removePrefix("127.0.0.1:").toIntOrNull()
        if (!r.listen.startsWith("127.0.0.1:") || port == null || port !in 1..65535 || r.secret.length < 16) {
            throw IOException("The Taskdesk network answered an address that is not this phone's own")
        }
        return r
    }

    /** This phone's name on the network: "android-<model>", lower case letters, digits and dashes. */
    fun hostname(model: String = Build.MODEL ?: ""): String {
        val m = model.lowercase().map { if (it in 'a'..'z' || it in '0'..'9') it else '-' }.joinToString("")
            .replace(Regex("-+"), "-").trim('-')
        return ("android" + if (m.isEmpty()) "" else "-$m").take(48).trimEnd('-')
    }

    /** One folder per server (its control URL), in the app's files that are never backed up. */
    fun stateDir(root: File, link: MeshLink): File {
        val h = MessageDigest.getInstance("SHA-256").digest(link.control.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(root, "mesh/" + h.take(16))
    }

    /** The local proxy's base URL for a pairing on the network, starting the node when it is not running. Blocks. */
    suspend fun base(link: MeshLink): String = "http://" + ensure(link, null).listen

    /** The same for code that runs on a worker thread already (media, the live view's socket). */
    fun baseBlocking(link: MeshLink): String = runBlocking { base(link) }

    /** The secret of the running node for this link (null when it is not running). */
    fun secretFor(link: MeshLink): String? = running?.takeIf { runningFor == link }?.secret

    /**
     * Starts the node for `link` (with `key` only when pairing) or returns the running one. A node of another server
     * stops first.
     */
    suspend fun ensure(link: MeshLink, key: String?): Running = lock.withLock {
        val r = running?.takeIf { runningFor == link } ?: withContext(Dispatchers.IO) {
            val home = root ?: throw IOException("The app has not started yet")
            if (running != null) stopLocked()
            val dir = stateDir(home, link)
            // Without a key the node can only come back with its saved keys; never wait for a login that cannot come.
            if (key.isNullOrEmpty() && dir.list().isNullOrEmpty()) throw IOException("This phone has left the Taskdesk network. Connect it again.")
            dir.mkdirs()
            val text = try {
                engine.start(link.control, key.orEmpty(), dir.path, hostname(), link.target)
            } catch (e: Exception) {
                // gomobile turns a Go error into an Exception; its text names no secret.
                throw IOException("Cannot join the Taskdesk network: ${e.message}")
            }
            parseAnswer(text).also { running = it; runningFor = link }
        }
        if (!foreground) scheduleIdleStop()
        r
    }

    /** The app came to the front (start the node of the paired server) or went to the background (stop it). */
    fun setForeground(on: Boolean, link: MeshLink?) {
        foreground = on
        idleStop?.cancel()
        if (on && link != null) scope.launch { runCatching { ensure(link, null) } }
        if (!on) scope.launch { stop() }
    }

    suspend fun stop() = lock.withLock { withContext(Dispatchers.IO) { stopLocked() } }

    /** Unpair: the node stops and its keys go. */
    suspend fun forget(link: MeshLink) {
        stop()
        root?.let { stateDir(it, link).deleteRecursively() }
    }

    private fun stopLocked() {
        if (running == null) return
        running = null; runningFor = null
        runCatching { engine.stop() }
    }

    /**
     * Starts the node again when a request through it got no answer (`Api`): at most every [RETRY_GAP_MS] (a server
     * that is really down does not make it start again and again) and never within [SETTLE_MS] of a network change
     * (the running node is finding its new path then; a start would only cut it off for longer). `reason` goes into
     * the error log. False: not running for this server, too soon, or settling.
     */
    suspend fun restart(link: MeshLink, reason: String, force: Boolean = false, startAgain: Boolean = true, now: Long = System.currentTimeMillis()): Boolean {
        val did = lock.withLock {
            if (running == null || runningFor != link) return@withLock false
            if (!force && now - lastRestart < RETRY_GAP_MS) return@withLock false
            if (!force && now - lastChange < SETTLE_MS) return@withLock false
            lastRestart = now
            withContext(Dispatchers.IO) { stopLocked() }
            true
        }
        if (!did) return false
        ErrorLog.add("Taskdesk network: started again ($reason)")
        // Right away, so the next request finds it ready; in the background the next call starts it.
        if (startAgain && foreground) scope.launch { runCatching { ensure(link, null) } }
        return true
    }

    const val RETRY_GAP_MS = 15_000L
    const val SETTLE_MS = 10_000L
    @Volatile private var lastRestart = 0L
    @Volatile private var lastChange = 0L
    @Volatile private var lastNetwork: String? = null

    /** The phone's network changed within the last [SETTLE_MS]: a read that failed is worth one more try on the same
     *  node after a moment (`Api`). */
    fun settling(now: Long = System.currentTimeMillis()): Boolean = now - lastChange < SETTLE_MS

    private val changes = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    /** One item after the node was told of a network change with a usable network: the list and the open chat load
     *  at once (`Store`), so the app does not stay offline until its next poll. */
    val changed: SharedFlow<Unit> = changes

    /**
     * A report of the phone's default network: an id of it (network, interface, addresses), or "none"; `ifName` and
     * `gateway` from its LinkProperties. The first one is only remembered. A different one while a node runs is told
     * to the node, which keeps running with the same port and secret: the Go node learns nothing of Android's network
     * by itself (it would look again only after 10 minutes) and would hang on the address that is gone. As the
     * Tailscale app does. Measured with scripts/mesh-netswitch.sh: requests go on about 2 s after a 2 s gap, against
     * 4 to 6 s untold (on Android much longer) and 5 s plus the gap for a stop and start.
     */
    fun networkChanged(network: String, usable: Boolean, ifName: String = "", gateway: String = "", now: Long = System.currentTimeMillis()) {
        val before = lastNetwork
        lastNetwork = network
        if (before == null || before == network || runningFor == null) return
        lastChange = now
        ErrorLog.add("Taskdesk network: the phone's network changed (${if (usable) ifName.ifEmpty { "usable" } else "none"})")
        scope.launch {
            runCatching { engine.networkChanged(if (usable) ifName else "", if (usable) gateway else "") }
            if (usable) changes.tryEmit(Unit)
        }
    }

    /** Tests: forget the last network, the last start-again and the last change. */
    internal fun resetWatchForTest() { lastNetwork = null; lastRestart = 0L; lastChange = 0L }

    private fun watchNetwork(ctx: Context) {
        val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return
        runCatching {
            cm.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                // Also called right after a new default network is available: covers a switch and a new address.
                override fun onLinkPropertiesChanged(network: Network, lp: LinkProperties) {
                    val gateway = lp.routes.firstOrNull { it.isDefaultRoute && it.gateway != null }?.gateway?.hostAddress.orEmpty()
                    val ifName = lp.interfaceName.orEmpty()
                    networkChanged("$network|$ifName|" + lp.linkAddresses.mapNotNull { it.address.hostAddress }.sorted().joinToString(","), true, ifName, gateway)
                }
                override fun onLost(network: Network) = networkChanged("none", false)
            })
        }
    }

    private fun scheduleIdleStop() {
        idleStop?.cancel()
        idleStop = scope.launch {
            delay(IDLE_MS)
            if (!foreground) stop()
        }
    }

    private object GoEngine : Engine {
        override fun start(control: String, key: String, stateDir: String, hostname: String, target: String): String =
            dev.taskdesk.mesh.mobile.Mobile.start(control, key, stateDir, hostname, target)
        override fun stop() = dev.taskdesk.mesh.mobile.Mobile.stop()
        override fun networkChanged(ifName: String, gateway: String) = dev.taskdesk.mesh.mobile.Mobile.networkChanged(ifName, gateway)
    }
}
