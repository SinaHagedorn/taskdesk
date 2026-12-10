package dev.taskdesk.mobile

/**
 * "Share to…": what another app shared goes into a new task or into one of my tasks, like WhatsApp's chat picker
 * (ui/SharePickerScreen.kt). The list is web/sharetargets.ts written again; every case of web/sharetargets.cases.json
 * runs in ShareTargetsTest (and on the web and the iPhone, `ShareTargets` in SharePicker.swift): change them together.
 */
object ShareTargets {
    data class Item(
        val id: String,
        val title: String,
        val cwd: String? = null,
        val status: String,
        val updatedAt: Double,
        val viewAt: Double? = null,
        val pinned: Double? = null,
        val channel: String? = null,
        val sideOf: String? = null,
    )

    fun ids(tasks: List<Item>, query: String = ""): List<String> {
        val want = query.lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        fun pin(t: Item) = t.pinned?.takeIf { it > 0 } ?: 0.0
        fun folder(cwd: String?) = cwd.orEmpty().split('/').lastOrNull { it.isNotEmpty() }.orEmpty()
        val order = Comparator<Item> { a, b ->
            val pa = pin(a); val pb = pin(b)
            when {
                pa > 0 && pb > 0 && pa != pb -> pa.compareTo(pb)
                pa > 0 && pb == 0.0 -> -1
                pb > 0 && pa == 0.0 -> 1
                else -> (b.viewAt ?: b.updatedAt).compareTo(a.viewAt ?: a.updatedAt)
            }
        }
        return tasks
            .filter { it.status != "archived" && it.channel.isNullOrEmpty() && it.sideOf.isNullOrEmpty() }
            .filter { t -> "${t.title} ${folder(t.cwd)}".lowercase().let { hay -> want.all { hay.contains(it) } } }
            .sortedWith(order)
            .map { it.id }
    }
}
