import SwiftUI

/// The chat holds still while the person reads (web/chatscroll.ts has the why): only a chat scrolled to the very
/// bottom follows what comes in; scrolled up even a little, nothing moves, and a pill counts the messages that came in
/// meanwhile. Every case of web/chatscroll.cases.json runs in ChatScrollTests (the web and Android run the same):
/// change them together. Pure, tested.
enum ChatScroll {
    /// How far from the bottom still counts as at the bottom: rounding only, not a real scroll.
    static let bottomSlack: CGFloat = 4

    static func atBottom(scrollHeight: CGFloat, scrollTop: CGFloat, clientHeight: CGFloat) -> Bool {
        scrollHeight - scrollTop - clientHeight <= bottomSlack
    }

    /// A row the pill counts: what the agent writes, a card, a done report, an error (not tools, status rows or the
    /// person's own messages). The phone listener leaves rewound rows out already.
    static func isNewMessage(_ kind: String) -> Bool {
        kind == "assistant" || kind == "ask" || kind == "done" || kind == "error"
    }

    /// How many messages came in after the first `seen` rows (the count when the person left the bottom; nil: at it).
    static func newSince(_ kinds: [String], seen: Int?) -> Int {
        guard let seen else { return 0 }
        return kinds.dropFirst(max(0, seen)).filter(isNewMessage).count
    }

    static func pillText(_ n: Int) -> String {
        n == 1 ? tr("1 new message") : tr("{n} new messages", ["n": n])
    }

    /// A card that just opened while the chat follows the bottom: the scroll position that shows it from its top when
    /// it is taller than the chat (nil: it fits, the bottom stays).
    static func cardTop(offsetTop: CGFloat, height: CGFloat, clientHeight: CGFloat, gap: CGFloat = 12) -> CGFloat? {
        height + gap <= clientHeight ? nil : max(0, offsetTop - gap)
    }
}


/// Where the chat's scroll position sits when sizes change. At the bottom it stays at the bottom (new rows, the
/// keyboard); scrolled up, the top stays, so the text in view never moves (iOS 18: a scroll anchor per role, and the
/// exact bottom from the scroll geometry). iOS 17 keeps the plain bottom anchor; there TaskDetailView reads the bottom
/// from the end row's place.
struct ChatFollow: ViewModifier {
    let atEnd: Bool
    let changed: (Bool) -> Void

    func body(content: Content) -> some View {
        if #available(iOS 18, *) {
            content
                .defaultScrollAnchor(.bottom, for: .initialOffset)
                .defaultScrollAnchor(.bottom, for: .alignment)
                .defaultScrollAnchor(atEnd ? .bottom : .top, for: .sizeChanges)
                .onScrollGeometryChange(for: Bool.self, of: { g in
                    ChatScroll.atBottom(scrollHeight: g.contentSize.height + g.contentInsets.top + g.contentInsets.bottom,
                                        scrollTop: g.contentOffset.y + g.contentInsets.top,
                                        clientHeight: g.containerSize.height)
                }, action: { _, v in changed(v) })
        } else {
            content.defaultScrollAnchor(.bottom)
        }
    }
}

/// "2 new messages" in the middle above the reply box while the chat is scrolled up; a tap goes to the newest.
struct NewMessagesPill: View {
    let text: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label(text, systemImage: "arrow.down")
                .font(.footnote.weight(.semibold))
                .padding(.horizontal, 14).padding(.vertical, 8)
                .foregroundStyle(Palette.bg)
                .background(Capsule().fill(Palette.ink.opacity(0.92)))
                .shadow(color: .black.opacity(0.18), radius: 8, y: 3)
        }
        .buttonStyle(.plain)
        .accessibilityHint(tr("Goes to the newest message"))
    }
}
