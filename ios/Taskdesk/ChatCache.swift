import Foundation
import SwiftUI

/// The chats of tasks, kept on the iPhone (memory and the Caches folder), so a task opens at once.
/// The copy from the Mac replaces it as soon as it comes in.
@MainActor
enum ChatCache {
    private static var memory: [String: [ChatEvent]] = [:]
    /// `updatedAt` of the task when its chat was last loaded, so the background load skips chats that did not change.
    private static var loadedAt: [String: Double] = [:]
    private static let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("chats", isDirectory: true)

    private static func file(_ id: String) -> URL { dir.appendingPathComponent("\(id.filter { $0.isLetter || $0.isNumber || $0 == "-" }).json") }

    static func get(_ id: String) -> [ChatEvent]? {
        if let m = memory[id] { return m }
        guard let data = try? Data(contentsOf: file(id)), let list = try? JSONDecoder().decode([ChatEvent].self, from: data) else { return nil }
        memory[id] = list
        return list
    }

    static func set(_ id: String, _ events: [ChatEvent], updatedAt: Double? = nil) {
        if let updatedAt { loadedAt[id] = updatedAt }
        guard memory[id] != events else { return }
        memory[id] = events
        let url = file(id), folder = dir
        Task.detached(priority: .utility) {
            guard let data = try? JSONEncoder().encode(events) else { return }
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? data.write(to: url, options: .atomic)
        }
    }

    private static var prefetching = false

    /// Loads the chats of the newest tasks in the background, one after the other, so opening them needs no wait.
    static func prefetch(_ tasks: [TaskItem], api: API) {
        guard !prefetching else { return }
        let todo = tasks.filter { $0.status != "archived" && loadedAt[$0.id] != $0.updatedAt }
            .sorted { $0.updatedAt > $1.updatedAt }.prefix(12)
        guard !todo.isEmpty else { return }
        prefetching = true
        Task {
            defer { prefetching = false }
            for t in todo {
                guard let list = try? await api.events(t.id) else { return } // offline: stop, the next poll tries again
                set(t.id, list, updatedAt: t.updatedAt)
            }
        }
    }
}

/// The loading look of a chat: grey shapes of messages with a light that moves over them.
struct ChatSkeleton: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            bubble(width: 230, height: 40)
            lines([1, 0.9, 0.55])
            bubble(width: 150, height: 40)
            lines([0.95, 0.8, 0.85, 0.4])
            bubble(width: 190, height: 40)
            lines([0.9, 0.6])
        }
        .shimmer()
        .accessibilityLabel(Text(tr("Loading the chat")))
    }

    private func bubble(width: CGFloat, height: CGFloat) -> some View {
        HStack {
            Spacer(minLength: 48)
            RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Palette.surfaceStrong).frame(width: width, height: height)
        }
    }

    private func lines(_ widths: [CGFloat]) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            ForEach(Array(widths.enumerated()), id: \.offset) { _, w in
                GeometryReader { g in
                    RoundedRectangle(cornerRadius: 5, style: .continuous).fill(Palette.surfaceStrong).frame(width: g.size.width * w)
                }
                .frame(height: 13)
            }
        }
    }
}

private struct Shimmer: ViewModifier {
    @State private var x: CGFloat = -1

    func body(content: Content) -> some View {
        content
            .overlay {
                GeometryReader { g in
                    LinearGradient(colors: [.clear, Palette.bg.opacity(0.75), .clear], startPoint: .leading, endPoint: .trailing)
                        .frame(width: g.size.width * 0.5)
                        .offset(x: x * g.size.width)
                }
                .mask(content)
                .allowsHitTesting(false)
            }
            .onAppear { withAnimation(.linear(duration: 1.3).repeatForever(autoreverses: false)) { x = 1.5 } }
    }
}

extension View {
    func shimmer() -> some View { modifier(Shimmer()) }
}
