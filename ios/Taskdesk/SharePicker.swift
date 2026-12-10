import SwiftUI

/// "Share to…": what another app shared (TaskdeskShare, ShareInbox.swift) goes into a new task or into one of my tasks,
/// like WhatsApp's chat picker. Picking a task opens its chat with the files attached and the text in the reply box,
/// so I write my message and send it there.
/// The list is web/sharetargets.ts written again; every case of web/sharetargets.cases.json runs in ShareTargetsTests
/// (and on the web and Android): change them together.
enum ShareTargets {
    struct Item: Equatable {
        var id: String
        var title: String
        var cwd: String?
        var status: String
        var updatedAt: Double
        var viewAt: Double?
        var pinned: Double?
        var channel: String?
        var sideOf: String?
    }

    static func ids(_ tasks: [Item], query: String = "") -> [String] {
        let want = query.lowercased().split(whereSeparator: \.isWhitespace).map(String.init)
        func when(_ t: Item) -> Double { t.viewAt ?? t.updatedAt }
        func pin(_ t: Item) -> Double { (t.pinned ?? 0) > 0 ? t.pinned! : 0 }
        func folder(_ cwd: String?) -> String { (cwd ?? "").split(separator: "/").last.map(String.init) ?? "" }
        return tasks
            .filter { $0.status != "archived" && ($0.channel ?? "").isEmpty && ($0.sideOf ?? "").isEmpty }
            .filter { t in
                let hay = "\(t.title) \(folder(t.cwd))".lowercased()
                return want.allSatisfy { hay.contains($0) }
            }
            .sorted { a, b in
                let pa = pin(a), pb = pin(b)
                if pa > 0 || pb > 0 {
                    if pa > 0 && pb > 0 && pa != pb { return pa < pb }
                    if (pa > 0) != (pb > 0) { return pa > 0 }
                }
                return when(a) > when(b)
            }
            .map(\.id)
    }
}

/// The sheet that opens when something was shared: New task on top, then my tasks (ShareTargets), with a search.
struct SharePicker: View {
    @EnvironmentObject var store: Store
    let share: Store.SharedDraft
    /// New task with the share (NewTaskView takes it).
    let newTask: () -> Void
    /// Into this task: its chat opens with the share in the reply box.
    let into: (String) -> Void
    let cancel: () -> Void
    @State private var query = ""

    private var tasks: [TaskItem] {
        let mine = store.tasks.filter { store.shown($0) }
        let items = mine.map {
            ShareTargets.Item(id: $0.id, title: $0.rowTitle, cwd: $0.cwd, status: $0.status, updatedAt: $0.updatedAt,
                              viewAt: $0.viewAt, pinned: Pins.at($0, store.pinWho))
        }
        let byId = Dictionary(mine.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return ShareTargets.ids(items, query: query).compactMap { byId[$0] }
    }

    var body: some View {
        NavigationStack {
            List {
                Section { SharePreview(share: share) }
                if query.isEmpty {
                    Section {
                        Button(action: newTask) {
                            Label(tr("New task"), systemImage: "square.and.pencil").font(.body.weight(.semibold))
                        }
                        .accessibilityHint(tr("Starts a new task with what you shared"))
                    }
                }
                Section(tasks.isEmpty ? "" : tr("Add to a task")) {
                    ForEach(tasks) { t in
                        Button { into(t.id) } label: {
                            TaskRow(task: t, unread: store.isUnread(t)).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    if tasks.isEmpty && !query.isEmpty {
                        Text(tr("No task matches “{query}”.", ["query": query])).foregroundStyle(.secondary)
                    }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: tr("Search tasks"))
            .navigationTitle(tr("Share to…"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel"), action: cancel) } }
            .task { if store.tasks.isEmpty { await store.refresh() } }
        }
    }
}

/// What was shared, in one row: the files' names (an image's thumbnail) and the start of the text.
private struct SharePreview: View {
    let share: Store.SharedDraft

    var body: some View {
        HStack(spacing: 12) {
            if let img = share.files.lazy.compactMap({ UIImage(contentsOfFile: $0.path)?.preparingThumbnail(of: CGSize(width: 88, height: 88)) }).first {
                Image(uiImage: img).resizable().scaledToFill().frame(width: 44, height: 44).clipShape(RoundedRectangle(cornerRadius: 8))
            } else {
                Image(systemName: share.files.isEmpty ? "text.alignleft" : "doc").font(.title3).foregroundStyle(Palette.inkMuted)
                    .frame(width: 44, height: 44).background(Palette.inkMuted.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
            }
            VStack(alignment: .leading, spacing: 2) {
                if !share.files.isEmpty {
                    Text(share.files.count == 1 ? share.files[0].lastPathComponent : tr("{count} files", ["count": "\(share.files.count)"]))
                        .font(.subheadline.weight(.semibold)).lineLimit(1)
                }
                if !share.text.isEmpty { Text(share.text).font(.footnote).foregroundStyle(.secondary).lineLimit(2) }
            }
        }
        .accessibilityElement(children: .combine)
    }
}
