package dev.taskdesk.mobile.ui

import dev.taskdesk.mobile.tr
import androidx.compose.foundation.background
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.combinedClickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.taskdesk.mobile.Cards
import dev.taskdesk.mobile.api.ChatEvent

/** What the open card can do (Store's actions for the open task). */
class CardActions(
    val pick: (ChatEvent, List<Int>) -> Unit,
    val explain: (cardId: String, index: Int) -> Unit,
    val remindOption: (ChatEvent, Int) -> Unit,
    val remindStep: (Int) -> Unit,
    val run: (ChatEvent, Int) -> Unit,
    val next: (ChatEvent, List<Int>) -> Unit,
    val todo: (Int, Boolean) -> Unit,
    val archive: () -> Unit,
    val openUrl: (String) -> Unit,
    /** The server browser's live view, on the card's sign-in page (null: what is open). */
    val openBrowser: (String?) -> Unit = {},
)

/** The open card folded to one line (Cards.cardFolded): the person sent something while it stays open, so their
 *  message and the agent's answer show right above it. A tap shows the whole card (iPhone DockLine, web FoldedOpenCard). */
@Composable
fun FoldedOpenCard(text: String, onOpen: () -> Unit) {
    val p = LocalPalette.current
    Row(
        Modifier.fillMaxWidth().heightIn(min = 44.dp).background(p.surface, RoundedCornerShape(14.dp)).border(1.dp, p.line, RoundedCornerShape(14.dp))
            .clickable(onClickLabel = tr("Show the whole card"), onClick = onOpen).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Dot(DotTone.accent)
        Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = p.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Icon(Icons.Filled.KeyboardArrowUp, null, tint = p.inkMuted, modifier = Modifier.size(18.dp))
    }
}

/** The raised card of the Mac app (Theme.swift raisedCard) with its head. */
@Composable
fun RaisedCard(title: String, strong: Boolean, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val p = LocalPalette.current
    Column(
        modifier.fillMaxWidth().background(p.surface, RoundedCornerShape(12.dp))
            .border(if (strong) 1.dp else 0.5.dp, if (strong) p.ink.copy(alpha = 0.35f) else p.line, RoundedCornerShape(12.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(title, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = if (strong) p.ink else p.inkMuted)
        content()
    }
}

/** The open question card (or a "Taskdesk suggests" proposal): one tap on an option sends it; a `multi` card ticks
 *  boxes and sends them together; "?" asks the agent to explain an option; reminders are bell chips. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OpenAskCard(card: ChatEvent, a: CardActions) {
    val p = LocalPalette.current
    val proposal = card.proposal != null
    val multi = card.multi == true && !proposal
    var ticked by rememberSaveable(card.id) { mutableStateOf(listOf<Int>()) }
    val opts = card.options.orEmpty()
    RaisedCard(if (proposal) tr("Taskdesk suggests") else tr("Needs you"), strong = true) {
        Markdown(card.question.orEmpty())
        card.context?.takeIf { it.isNotBlank() }?.let { Markdown(it, muted = true) }
        if (Cards.wantsText(card)) Text(card.input?.placeholder?.let { tr("Answer below: {hint}", "hint" to it) } ?: tr("Answer in the reply box below."), color = p.inkMuted, style = MaterialTheme.typography.bodySmall)
        val choices = opts.filter { !it.isRemind }
        val markFirst = card.approval == null && choices.size > 1 && choices.none { RECOMMEND.containsMatchIn(it.label + (it.description ?: "")) }
        opts.forEachIndexed { i, o ->
            if (o.isRemind) return@forEachIndexed
            val on = i in ticked
            val (label, rec) = recommended(o.label)
            val tag = rec || (markFirst && o === choices.first())
            Row(
                Modifier.fillMaxWidth().border(1.dp, if (on) p.ink else p.line, RoundedCornerShape(10.dp))
                    .clickable { if (multi) ticked = if (on) ticked - i else (ticked + i).sorted() else a.pick(card, listOf(i)) }
                    .padding(start = 10.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (multi) Checkbox(checked = on, onCheckedChange = { ticked = if (on) ticked - i else (ticked + i).sorted() })
                Column(Modifier.weight(1f).padding(vertical = 4.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(label, fontWeight = FontWeight.Medium, color = p.ink, modifier = Modifier.weight(1f, fill = false))
                        if (tag) RecommendedTag()
                    }
                    o.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
                }
                if (!proposal) IconButton(onClick = { a.explain(card.id, i) }) { Icon(Glyphs.Help, tr("Explain"), tint = p.inkFaint.copy(alpha = 0.7f), modifier = Modifier.size(18.dp)) }
            }
        }
        if (multi && ticked.isNotEmpty()) Button(onClick = { a.pick(card, ticked); ticked = emptyList() }) { Text(if (ticked.size == 1) tr("Send") else tr("Send {n}", "n" to ticked.size)) }
        val reminds = opts.indices.filter { opts[it].isRemind }
        if (reminds.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            reminds.forEach { i -> AssistChip(onClick = { a.remindOption(card, i) }, label = { Text(opts[i].label) }, leadingIcon = { Icon(Icons.Filled.Notifications, null, Modifier.size(16.dp)) }) }
        }
        card.commands.orEmpty().forEachIndexed { i, c ->
            Row(
                Modifier.fillMaxWidth().background(p.bg, RoundedCornerShape(10.dp)).border(1.dp, p.line, RoundedCornerShape(10.dp))
                    .padding(start = 12.dp, top = 10.dp, bottom = 10.dp, end = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(c.label, fontWeight = FontWeight.Medium, color = p.ink, style = MaterialTheme.typography.bodyMedium)
                    if (c.secret != true) Text(c.command, fontFamily = GeistMono, style = MaterialTheme.typography.bodySmall, color = p.inkMuted, maxLines = 4, overflow = TextOverflow.Ellipsis)
                    else Text(tr("Asks for a secret: run it from the web."), style = MaterialTheme.typography.bodySmall, color = p.inkFaint)
                }
                if (c.secret != true) TextButton(onClick = { a.run(card, i) }) { Text(if (c.where == "mac") tr("Run on computer") else tr("Run"), fontWeight = FontWeight.SemiBold) }
            }
        }
        card.approval?.takeIf { it.done == null }?.let { ap ->
            val clock = { ms: Double -> java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(ms.toLong())) }
            if (ap.gone()) Text(tr("The request expired at {time}. Pick New request below for a fresh one.", "time" to clock(ap.expires ?: ap.expired ?: 0.0)), style = MaterialTheme.typography.bodySmall, color = p.warn)
            else {
                Button(onClick = { a.openUrl(ap.url) }) { Text(ap.label?.let { tr("Approve: {label}", "label" to it) } ?: tr("Open the approval page")) }
                ap.expires?.let { Text(tr("Valid until {time}.", "time" to clock(it)), style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
            }
        }
        card.browser?.let { u -> LiveBrowserButton(u) { a.openBrowser(u) } }
        Links(card, a)
    }
}

/** A card's link chips: a tap opens the link the set way (Settings › Behavior › Open links), holding it the other way once. */
@OptIn(ExperimentalLayoutApi::class, androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun Links(card: ChatEvent, a: CardActions) {
    val links = card.links.orEmpty()
    if (links.isEmpty()) return
    val ctx = androidx.compose.ui.platform.LocalContext.current
    FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        links.forEach { l ->
            Text(
                l.label.ifBlank { l.url }, maxLines = 1, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge,
                modifier = Modifier.clip(androidx.compose.foundation.shape.RoundedCornerShape(20.dp))
                    .combinedClickable(
                        onClick = { a.openUrl(l.url) },
                        onLongClick = { dev.taskdesk.mobile.LinkOpening.open(ctx, l.url, inApp = !dev.taskdesk.mobile.LinkOpening.inApp.value) },
                        onLongClickLabel = tr("Open it the other way"),
                    )
                    .padding(horizontal = 12.dp, vertical = 10.dp),
            )
        }
    }
}

/** The open done card: the summary, the to-dos, the next steps as one list with boxes (one tap ticks, Go on sends the
 *  ticked ones together), "?" per step, reminders as bell chips, Archive below. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun OpenDoneCard(card: ChatEvent, a: CardActions) {
    val p = LocalPalette.current
    val steps = card.nextSteps.orEmpty()
    val s = Cards.doneSteps(steps)
    var ticked by rememberSaveable(card.id) { mutableStateOf(listOf<Int>()) }
    RaisedCard(tr("Done"), strong = true) {
        Markdown(card.summary.orEmpty())
        Links(card, a)
        if (!card.todos.isNullOrEmpty()) Section(tr("Your to-dos"))
        card.todos.orEmpty().forEachIndexed { i, t ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = t.done == true, onCheckedChange = { a.todo(i, it) })
                Text(t.text, color = if (t.done == true) p.inkFaint else p.ink, style = MaterialTheme.typography.bodyMedium)
            }
        }
        if (s.primary != null) Section(tr("Next steps"))
        listOfNotNull(s.primary).plus(s.more).forEach { i ->
            val st = steps[i]
            val on = i in ticked
            Row(
                Modifier.fillMaxWidth().border(1.dp, if (on) p.ink else p.line, RoundedCornerShape(10.dp))
                    .clickable { ticked = if (on) ticked - i else (ticked + i).sorted() }.padding(vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Checkbox(checked = on, onCheckedChange = { ticked = if (on) ticked - i else (ticked + i).sorted() })
                Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(recommended(st.label).first, fontWeight = FontWeight.Medium, color = p.ink, modifier = Modifier.weight(1f, fill = false))
                        if (i == s.primary && steps.size > 1) RecommendedTag()
                    }
                    st.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
                    if (st.kind == "new") Text(tr("New task"), style = MaterialTheme.typography.labelSmall, color = p.inkFaint)
                }
                IconButton(onClick = { a.explain(card.id, i) }) { Icon(Glyphs.Help, tr("Explain"), tint = p.inkFaint.copy(alpha = 0.7f), modifier = Modifier.size(18.dp)) }
            }
        }
        if (s.remind.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            s.remind.forEach { i -> AssistChip(onClick = { a.remindStep(i) }, label = { Text(steps[i].label) }, leadingIcon = { Icon(Icons.Filled.Notifications, null, Modifier.size(16.dp)) }) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (ticked.isNotEmpty()) Button(onClick = { a.next(card, ticked); ticked = emptyList() }) { Text(if (ticked.size == 1) tr("Go on") else tr("Go on with {n}", "n" to ticked.size)) }
            OutlinedButton(onClick = a.archive) { Text(tr("Archive##verb")) }
        }
    }
}

/** A past question card, folded to the question and how it was answered; a tap shows it whole with the pick ticked. */
@Composable
fun PastAskCard(e: ChatEvent, answer: Cards.Answer?) {
    val p = LocalPalette.current
    var open by rememberSaveable(e.id) { mutableStateOf(false) }
    val opts = e.options.orEmpty()
    val how = when {
        e.closed != null -> tr("Closed: {reason}", "reason" to e.closed)
        answer == null && e.answered != true -> tr("Not answered")
        answer == null -> tr("Answered")
        answer.picked.isNotEmpty() -> "→ " + answer.picked.joinToString(", ") { opts[it].label }
        else -> tr("You replied below")
    }
    Column(
        Modifier.fillMaxWidth().border(0.5.dp, p.line, RoundedCornerShape(12.dp)).clickable { open = !open }.padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (open) Markdown(e.question.orEmpty()) else Text(e.question.orEmpty().replace(Regex("[*_`#]"), ""), color = p.inkMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (open) opts.forEachIndexed { i, o ->
            if (!o.isRemind) Text((if (answer?.picked?.contains(i) == true) "✓ " else "   ") + o.label, color = if (answer?.picked?.contains(i) == true) p.ink else p.inkFaint, style = MaterialTheme.typography.bodyMedium)
        }
        Text(how, style = MaterialTheme.typography.labelMedium, color = p.ink, fontWeight = FontWeight.Medium)
        answer?.note?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
    }
}

/** An older done card: the summary's first sentence and the picked step(s) with the note; a tap shows it whole. */
@Composable
fun PastDoneCard(e: ChatEvent, answer: Cards.DoneAnswer?) {
    val p = LocalPalette.current
    var open by rememberSaveable(e.id) { mutableStateOf(false) }
    val steps = e.nextSteps.orEmpty()
    val picked = (if (!e.chosenMany.isNullOrEmpty()) e.chosenMany else listOfNotNull(e.chosen)).mapNotNull { steps.getOrNull(it)?.label }
    Column(
        Modifier.fillMaxWidth().border(0.5.dp, p.line, RoundedCornerShape(12.dp)).clickable { open = !open }.padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(tr("Done"), style = MaterialTheme.typography.labelMedium, color = p.inkMuted, fontWeight = FontWeight.SemiBold)
        if (open) Markdown(e.summary.orEmpty()) else Text(Cards.firstSentence(e.summary.orEmpty()), color = p.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (picked.isNotEmpty()) Text("→ " + picked.joinToString(", "), style = MaterialTheme.typography.labelMedium, color = p.ink, fontWeight = FontWeight.Medium)
        answer?.note?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = p.inkMuted) }
        if (open && picked.isEmpty()) steps.forEach { Text("→ ${it.label}", color = p.inkFaint, style = MaterialTheme.typography.bodySmall) }
    }
}

@Composable
private fun Section(label: String) {
    Text(label.uppercase(), style = MaterialTheme.typography.labelSmall, color = LocalPalette.current.inkFaint, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.padding(top = 6.dp))
}

private val RECOMMEND = Regex("recommend", RegexOption.IGNORE_CASE)
private val RECOMMEND_SUFFIX = Regex("\\s*[(\\[]\\s*recommended\\s*[)\\]]\\s*$|\\s*[·-]\\s*recommended\\s*$", RegexOption.IGNORE_CASE)

/** An option label without its "(Recommended)" suffix, and whether it had one: the card shows a tag instead. */
internal fun recommended(label: String): Pair<String, Boolean> {
    val m = RECOMMEND_SUFFIX.find(label) ?: return label to false
    return label.removeRange(m.range).trimEnd() to true
}

/** The small "Recommended" tag of the web's dock (dock-rec). */
@Composable
private fun RecommendedTag() {
    val p = LocalPalette.current
    Text(tr("Recommended"), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Medium, color = p.inkMuted,
        modifier = Modifier.background(p.surfaceStrong, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp))
}
