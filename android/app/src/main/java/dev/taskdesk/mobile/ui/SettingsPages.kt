package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import dev.taskdesk.mobile.BugReports
import dev.taskdesk.mobile.I18n
import dev.taskdesk.mobile.Lang
import dev.taskdesk.mobile.LinkOpening
import dev.taskdesk.mobile.RemindTimes
import dev.taskdesk.mobile.SettingsRules
import dev.taskdesk.mobile.TaskdeskApp
import dev.taskdesk.mobile.api.AccountUsage
import dev.taskdesk.mobile.api.BugReportRow
import dev.taskdesk.mobile.api.BugReportsPage
import dev.taskdesk.mobile.api.Me
import dev.taskdesk.mobile.api.ProviderUsage
import dev.taskdesk.mobile.push.Push
import kotlinx.coroutines.launch

/** Whether Android shows this app's notifications, read again each time the app comes back (from system settings). */
@Composable
internal fun rememberSystemNotifications(): Boolean {
    val ctx = LocalContext.current
    var on by remember { mutableStateOf(Push.osAllowed(ctx)) }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val o = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) on = Push.osAllowed(ctx) }
        owner.lifecycle.addObserver(o)
        onDispose { owner.lifecycle.removeObserver(o) }
    }
    return on
}

/** Settings › Behavior, like the iPhone's BehaviorView: every switch of how Taskdesk acts, on one page. */
@Composable
internal fun BehaviorPage(me: Me?, autoNext: Boolean, offline: Boolean, bugReports: BugReportsPage?, actions: SettingsActions, onBack: () -> Unit) {
    val ctx = LocalContext.current
    val inApp by LinkOpening.inApp.collectAsState()
    val quick by LinkOpening.quickLink.collectAsState()
    val liveLang by dev.taskdesk.mobile.LiveText.language.collectAsState()
    SettingsPage(tr("Behavior"), onBack) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize()) {
            // The app's language, the person's own setting (the web's Settings › Language): here at once, then on the server.
            item { Head(tr("Language")) }
            item { RadioRow("English", I18n.lang == Lang.EN) { setLanguage(ctx, "en") } } // i18n-ignore: language names stay as written
            item { RadioRow("Deutsch", I18n.lang == Lang.DE) { setLanguage(ctx, "de") } } // i18n-ignore: language names stay as written
            item { SetFoot(tr("The language of this app and of Taskdesk on the web. Your own setting, on all your devices.")) }
            item { Head(tr("After a decision")) }
            item { SwitchRow(tr("Open the next task after a decision"), null, autoNext, true, actions.autoNext) }
            item { SetFoot(tr("Off (default): after an answer, Archive or a reminder the chat stays open, and the note has a Next button. On: the next task that needs you opens by itself. This phone only.")) }
            // Wide screen (WideFrame.kt): this device's own setting, kept by Wide.kt like the iPhone's chatFullscreen.
            item { Head(tr("Wide screen")) }
            item {
                val full by dev.taskdesk.mobile.Wide.fullWidth(ctx).collectAsState()
                SwitchRow(tr("Chat full width by default"), null, full, true) { dev.taskdesk.mobile.Wide.setFullWidth(ctx, it) }
            }
            item { SetFoot(tr("On a wide screen (a tablet, an opened foldable, your phone turned) a task opens with the chat over the full width and the list hidden. The button at the top left of the chat shows the list again. Off (default): list and chat side by side. This device only.")) }
            if (me != null) {
                item { Head(tr("List")) }
                item { SwitchRow(tr("Working as its own chip"), null, me.workingChip, !offline, actions.workingChip) }
                item { SetFoot(tr("On: the list has the chips Needs you and Working. Off (default): one chip, Active, with Working below Needs you. Your own setting, on all your devices.")) }
                item { Head(tr("Voice")) }
                item { SwitchRow(tr("Voice input"), null, me.voice != false, !offline, actions.voice) }
                if (me.voice != false) item { LanguageRow(liveLang) { dev.taskdesk.mobile.LiveText.set(ctx, it) } }
                item { SetFoot(if (me.multiplayer == true) tr("The mic in the reply box and in New task, ⌃⌥R and hold fn in the desktop app. Off when you dictate with another tool, e.g. the keyboard's own mic. Your own setting, on all your devices. Live text: while you speak, this phone shows a quick preview in this language; the final text from the server replaces it.")
                    else tr("The mic in the reply box and in New task, ⌃⌥R and hold fn in the desktop app. Off when you dictate with another tool, e.g. the keyboard's own mic. Your own setting, on all your devices. Live text: while you speak, this phone shows a quick preview in this language; the final text from Taskdesk replaces it.")) }
                item { Head(tr("Bug reports")) }
                item { SwitchRow(tr("Offer bug reports on errors"), null, bugReports?.offers != false, bugReports != null && !offline, actions.bugOffers) }
                item { SetFoot(tr("On (default): when a task ends in an error of Taskdesk itself, a card asks whether to send a report to the Taskdesk team. Nothing leaves without your tap. Your own setting, on all your devices.")) }
            }
            item { Head(tr("Links")) }
            item { RadioRow(tr("In your browser"), !inApp) { LinkOpening.setInApp(ctx, false) } }
            item { RadioRow(tr("In the app"), inApp) { LinkOpening.setInApp(ctx, true) } }
            item { SetFoot(tr("Links on cards and in messages. In your browser (default): they open in your default browser, e.g. Chrome. In the app: they open above the chat, with an X at the top to close them again. Hold a link on a card to open it the other way once. This phone only.")) }
            item { Head(tr("Quick link")) }
            item {
                var text by remember { mutableStateOf(quick) }
                OutlinedTextField(
                    value = text, onValueChange = { text = it; LinkOpening.setQuickLink(ctx, it) },
                    placeholder = { Text("https://…") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                )
            }
            item { SetFoot(tr("A page one tap away in the task list (the building icon), e.g. your intranet. It opens here in the app, not in the server browser. Empty: no button.")) }
            item { Spacer8() }
        }
    }
}

@Composable
private fun RadioRow(title: String, selected: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected = selected, onClick = onClick)
        Text(title, color = LocalPalette.current.ink)
    }
}

/** Settings › Usage, like the iPhone's UsageView: every AI provider as an equal, Claude accounts and the others by vendor. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun UsagePage(me: Me?, accounts: List<AccountUsage>, providers: List<ProviderUsage>, offline: Boolean, refreshing: Boolean, actions: SettingsActions, onBack: () -> Unit) {
    val p = LocalPalette.current
    LaunchedEffect(Unit) { actions.loadUsage() }
    val shown = SettingsRules.shownAccounts(accounts)
    val sections = SettingsRules.usageSections(shown, providers)
    SettingsPage(tr("Usage"), onBack, actions = {
        actions.addAccount?.let { a -> IconButton(onClick = a) { Icon(Icons.Filled.Add, tr("Add account")) } }
    }) { pad ->
        PullToRefreshBox(isRefreshing = refreshing, onRefresh = { if (!offline) actions.refreshUsage() }, modifier = Modifier.padding(pad).fillMaxSize()) {
            LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item { Box(Modifier.height(4.dp)) }
                actions.usageReport?.let { u ->
                    item {
                        UsageCardBox(Modifier.clickable(onClick = u)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(tr("Cost"), fontWeight = FontWeight.SemiBold, color = p.ink)
                                    Text(tr("List price, actually paid, subscriptions, per day, kind and task"), style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                                }
                                Icon(androidx.compose.material.icons.Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = p.inkFaint)
                            }
                        }
                    }
                }
                if (accounts.isEmpty() && providers.isEmpty()) {
                    item { Box(Modifier.fillMaxWidth().padding(top = 40.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = p.inkFaint) } }
                } else {
                    if (sections.isEmpty()) item {
                        Text(tr(SettingsRules.NO_PROVIDER), color = p.inkFaint, modifier = Modifier.padding(top = 24.dp))
                    }
                    // Claude is a section like the others: shown only with accounts, in the same order (ready first, then by name).
                    sections.forEach { section ->
                        item(key = "s-" + section.key) { SectionHeading(section.label) }
                        when (section) {
                            is SettingsRules.UsageSection.Claude -> {
                                items(section.accounts, key = { "a-" + (it.id ?: it.email) }) { a -> AccountCard(a) }
                                actions.switchAccount?.takeIf { section.accounts.size > 1 }?.let { a ->
                                    item(key = "switch") {
                                        UsageCardBox(Modifier.clickable(onClick = a)) {
                                            Row(verticalAlignment = Alignment.CenterVertically) {
                                                Column(Modifier.weight(1f)) {
                                                    Text(tr("Switch account"), fontWeight = FontWeight.SemiBold, color = p.ink)
                                                    Text(tr("Put another account first for new tasks; tasks that wait on a usage limit go on with it"), style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                                                }
                                                Icon(androidx.compose.material.icons.Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = p.inkFaint)
                                            }
                                        }
                                    }
                                }
                                item(key = "order-note") {
                                    Text(tr("Your tasks use the first account in your order that has room. Pull down to check every account now."),
                                        style = MaterialTheme.typography.bodySmall, color = p.inkFaint, modifier = Modifier.padding(horizontal = 4.dp))
                                }
                            }
                            is SettingsRules.UsageSection.Vendor ->
                                items(section.vendor.providers, key = { "p-" + it.id }) { pr -> ProviderCard(pr) }
                        }
                    }
                    actions.addAccount?.let { a ->
                        item(key = "add") {
                            UsageCardBox(Modifier.clickable(onClick = a)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Filled.Add, null, tint = p.inkMuted, modifier = Modifier.padding(end = 10.dp))
                                    Text(tr("Add an account or key"), fontWeight = FontWeight.SemiBold, color = p.ink)
                                }
                            }
                        }
                    }
                }
                item { Box(Modifier.height(16.dp)) }
            }
        }
    }
}

@Composable
private fun SectionHeading(title: String) {
    Text(title, style = MaterialTheme.typography.labelLarge, color = LocalPalette.current.inkMuted, modifier = Modifier.padding(start = 4.dp, top = 6.dp))
}

@Composable
private fun UsageCardBox(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val p = LocalPalette.current
    Column(
        Modifier.fillMaxWidth().background(p.surface, RoundedCornerShape(14.dp)).then(modifier).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) { content() }
}

@Composable
private fun Badge(text: String, bad: Boolean, strong: Boolean = false) {
    val p = LocalPalette.current
    Text(
        text, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold,
        color = if (bad) p.danger else if (strong) p.onInk else p.inkMuted,
        modifier = Modifier.background(if (bad) p.danger.copy(alpha = 0.12f) else if (strong) p.ink else p.surfaceStrong, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 3.dp),
    )
}

/**
 * One Claude account: state, problem, bars, the tasks running on it and when it was checked. `onUse`/`onRelogin`: the
 * account switch of a task's limit row puts its buttons here (none on the Usage page).
 */
@Composable
internal fun AccountCard(a: AccountUsage, onUse: (() -> Unit)? = null, onRelogin: (() -> Unit)? = null, below: @Composable () -> Unit = {}) {
    val p = LocalPalette.current
    val state = SettingsRules.accountState(a)
    UsageCardBox {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f).padding(end = 8.dp)) {
                Text(a.title, fontWeight = FontWeight.SemiBold, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                a.plan?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkFaint) }
            }
            val (text, bad) = SettingsRules.accountBadge(a)
            Badge(text, bad, strong = !bad && a.active == true)
        }
        SettingsRules.accountProblem(a)?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.danger) }
        if (state == "limited") a.limitedUntil?.let { Text(tr("Usable again {when}", "when" to RemindTimes.text(it.toLong())), style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (a.usage?.noFiveHour == true) {
                Bar(tr("Week"), a.usage.sevenDay?.pct, a.usage.sevenDay?.resetsAt)
                Text(tr("Claude reports no 5-hour limit"), style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
            } else {
                Bar(tr("5 hours"), a.usage?.fiveHour?.pct, a.usage?.fiveHour?.resetsAt)
                Bar(tr("Week"), a.usage?.sevenDay?.pct, a.usage?.sevenDay?.resetsAt)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            val n = a.tasks?.size ?: 0
            if (n > 0) Dot(DotTone.ok, PartSize.sm, modifier = Modifier.padding(end = 6.dp))
            Text(SettingsRules.tasksRunning(n), style = MaterialTheme.typography.bodySmall, color = if (n > 0) p.inkMuted else p.inkFaint, modifier = Modifier.weight(1f))
            Text(SettingsRules.checkedAgo(a.checkedAt ?: a.usage?.at), style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
        }
        below()
    }
}

@Composable
private fun ProviderCard(pr: ProviderUsage) {
    val p = LocalPalette.current
    val groups = if (pr.ready) SettingsRules.groups(pr) else emptyList()
    val limit = if (pr.ready) SettingsRules.limit(pr) else null
    UsageCardBox {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f).padding(end = 8.dp)) {
                Text(pr.name.ifBlank { pr.id }, fontWeight = FontWeight.SemiBold, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (pr.status.isNotBlank()) Text(pr.status, style = MaterialTheme.typography.bodySmall, color = if (pr.ready) p.inkFaint else p.danger)
            }
            Badge(if (!pr.ready) tr("Not ready") else if (limit != null) tr("Limited") else tr("Ready"), bad = !pr.ready || limit != null)
        }
        limit?.resetsAt?.let { Text(tr("Usable again {when}", "when" to RemindTimes.text(it.toLong())), style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
        if (groups.size == 1) groups[0].windows.forEach { w -> Bar(w.label, w.pct, w.resetsAt) }
        else groups.forEachIndexed { i, g ->
            if (i > 0) androidx.compose.material3.HorizontalDivider(color = p.line)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(g.name, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = p.ink, modifier = Modifier.weight(1f))
                if (g.limited) Badge(tr("Limited"), true)
            }
            if (g.limited) g.limitedUntil?.let { Text(tr("Usable again {when}", "when" to RemindTimes.text(it.toLong())), style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
            g.windows.forEach { w -> Bar(w.label, w.pct, w.resetsAt) }
        }
    }
}

@Composable
private fun Bar(label: String, pct: Double?, resetsAt: Double?) {
    val p = LocalPalette.current
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = p.inkMuted, modifier = Modifier.weight(1f))
            if (pct != null) {
                resetsAt?.takeIf { it > System.currentTimeMillis() }?.let {
                    Text(tr("resets {when}", "when" to RemindTimes.text(it.toLong())), style = MaterialTheme.typography.labelSmall, color = p.inkFaint, modifier = Modifier.padding(end = 8.dp))
                }
                Text("${Math.round(pct)}%", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = if (pct >= 90) p.danger else p.ink)
            } else Text(tr("not checked yet"), style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
        }
        Progress(pct, if ((pct ?: 0.0) >= 90) ProgressTone.bad else ProgressTone.neutral)
    }
}

/** Settings › Bug reports › Show all reported bugs (the iPhone's BugReportsList). */
@Composable
internal fun BugReportsListPage(reports: List<BugReportRow>, openTask: (String) -> Unit, onBack: () -> Unit) {
    SettingsPage(tr("Bug reports"), onBack) { pad ->
        LazyColumn(Modifier.padding(pad).fillMaxSize()) {
            items(reports.sortedByDescending { it.at }, key = { "r-" + it.id }) { r ->
                ReportRow(r, r.githubTask?.takeIf { r.status == "github" }?.let { t -> { openTask(t) } })
            }
        }
    }
}

/** One sent report: its words (or the error), kind, when, and its state. */
@Composable
private fun ReportRow(r: BugReportRow, onOpen: (() -> Unit)?) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().then(if (onOpen != null) Modifier.clickable(onClick = onOpen) else Modifier).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(r.text.ifBlank { r.summary.orEmpty() }.ifBlank { if (r.kind == "idea") tr("Idea") else tr("Bug") }, color = p.ink, maxLines = 2)
            Row {
                Text((if (r.kind == "idea") tr("Idea") else tr("Bug")) + " · " + RemindTimes.text(r.at.toLong()) + " · ", style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
                Text(tr(BugReports.statusLabel(r.status)), style = MaterialTheme.typography.labelSmall,
                    color = if (r.status == "refused") p.danger else if (r.status == "sent" || r.status == "github") p.live else p.inkFaint)
            }
        }
        if (onOpen != null) Icon(androidx.compose.material.icons.Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = p.inkFaint)
    }
    Divider()
}

/** Settings › Behavior › Quick link: its button in the task list's bar, the page in a Custom Tab (it keeps its sign-ins). */
@Composable
internal fun QuickLinkButton() {
    val ctx = LocalContext.current
    val quick by LinkOpening.quickLink.collectAsState()
    val url = SettingsRules.quickLink(quick) ?: return
    IconButton(onClick = { LinkOpening.open(ctx, url, inApp = true) }) { Icon(Glyphs.Building, SettingsRules.hostOf(url)) }
}


/** Settings › Behavior › Language: Store.setLanguage of this activity (the same Store MainActivity holds). */
private fun setLanguage(ctx: android.content.Context, code: String) {
    var c: android.content.Context? = ctx
    while (c is android.content.ContextWrapper) {
        if (c is androidx.activity.ComponentActivity) {
            androidx.lifecycle.ViewModelProvider(c)[dev.taskdesk.mobile.Store::class.java].setLanguage(ctx, code)
            return
        }
        c = c.baseContext
    }
    I18n.set(ctx, code)
}

