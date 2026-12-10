import SwiftUI
import UIKit

/// Markdown like the Mac app (marked, GFM, line breaks kept): headings, lists (nested, numbered, task boxes),
/// tables, quotes, rules, code blocks; inline bold, italic, code, links.
struct Markdown: View {
    let text: String

    indirect enum Block {
        case heading(String)
        case list([Item])
        case table([String], [[String]])
        case quote([Block])
        case rule
        case code(String)
        case paragraph(String)
    }

    struct Item {
        var marker: String // "•", "1." or a task box
        var level: Int
        var text: String
    }

    var body: some View {
        BlocksView(blocks: Self.parse(text))
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Parser

    static func parse(_ text: String) -> [Block] {
        let lines = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\t", with: "    ").components(separatedBy: "\n")
        var out: [Block] = []
        var para: [String] = []
        var items: [Item] = []
        var i = 0
        func flushPara() { if !para.isEmpty { out.append(.paragraph(para.joined(separator: "\n"))); para = [] } }
        func flushList() { if !items.isEmpty { out.append(.list(items)); items = [] } }
        func flush() { flushPara(); flushList() }

        while i < lines.count {
            let raw = lines[i]
            let line = raw.trimmingCharacters(in: .whitespaces)
            let indent = raw.prefix { $0 == " " }.count

            if line.hasPrefix("```") || line.hasPrefix("~~~") {
                flush()
                let fence = String(line.prefix(3))
                var code: [String] = []
                i += 1
                while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix(fence) { code.append(lines[i]); i += 1 }
                out.append(.code(code.joined(separator: "\n")))
                i += 1
                continue
            }
            if line.isEmpty {
                flushPara()
                // A blank line ends a list unless the next line goes on with it.
                if !items.isEmpty, let next = lines[(i + 1)...].first(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }),
                   listItem(next) == nil, next.prefix(while: { $0 == " " }).count < 2 { flushList() }
                i += 1
                continue
            }
            if line.range(of: #"^([-*_])(\s*\1){2,}$"#, options: .regularExpression) != nil {
                flush(); out.append(.rule); i += 1; continue
            }
            if line.hasPrefix("#"), let m = line.firstMatch(of: /^#{1,6}\s+(.*?)\s*#*$/) {
                flush(); out.append(.heading(String(m.1))); i += 1; continue
            }
            if line.hasPrefix(">") {
                flush()
                var q: [String] = []
                while i < lines.count {
                    let l = lines[i].trimmingCharacters(in: .whitespaces)
                    guard l.hasPrefix(">") else { break }
                    q.append(String(l.dropFirst().drop { $0 == " " }))
                    i += 1
                }
                out.append(.quote(parse(q.joined(separator: "\n"))))
                continue
            }
            if line.contains("|"), i + 1 < lines.count, isTableRule(lines[i + 1]) {
                flush()
                let head = cells(line)
                var rows: [[String]] = []
                i += 2
                while i < lines.count {
                    let l = lines[i].trimmingCharacters(in: .whitespaces)
                    guard l.contains("|"), !l.isEmpty else { break }
                    rows.append(cells(l))
                    i += 1
                }
                out.append(.table(head, rows))
                continue
            }
            if var item = listItem(raw) {
                flushPara()
                item.level = items.isEmpty ? 0 : min(levelFor(indent: indent, in: items), 4)
                items.append(item)
                i += 1
                continue
            }
            if !items.isEmpty, para.isEmpty {
                // A line that goes on with the list item above.
                items[items.count - 1].text += "\n" + line
                i += 1
                continue
            }
            para.append(line)
            i += 1
        }
        flush()
        return out
    }

    /// Nesting from the indent: 2 or more spaces deeper than the item before is one level down.
    private static func levelFor(indent: Int, in items: [Item]) -> Int {
        guard let last = items.last else { return 0 }
        let lastIndent = last.level * 3 // rough: marked accepts 2–4 spaces per level
        if indent >= lastIndent + 2 { return last.level + 1 }
        if indent < lastIndent { return max(0, indent / 3) }
        return last.level
    }

    private static func listItem(_ raw: String) -> Item? {
        let line = raw.trimmingCharacters(in: .whitespaces)
        if let m = line.firstMatch(of: /^[-*+•]\s+\[( |x|X)\]\s+(.*)$/) {
            return Item(marker: m.1 == " " ? "☐" : "☑", level: 0, text: String(m.2))
        }
        if let m = line.firstMatch(of: /^[-*+•]\s+(.*)$/) { return Item(marker: "•", level: 0, text: String(m.1)) }
        if let m = line.firstMatch(of: /^(\d{1,3})[.)]\s+(.*)$/) { return Item(marker: "\(m.1).", level: 0, text: String(m.2)) }
        return nil
    }

    private static func isTableRule(_ raw: String) -> Bool {
        raw.contains("|") && raw.trimmingCharacters(in: .whitespaces).range(of: #"^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$"#, options: .regularExpression) != nil
    }

    private static func cells(_ line: String) -> [String] {
        var l = line.trimmingCharacters(in: .whitespaces)
        if l.hasPrefix("|") { l.removeFirst() }
        if l.hasSuffix("|") { l.removeLast() }
        return l.replacingOccurrences(of: "\\|", with: "\u{1}").components(separatedBy: "|")
            .map { $0.replacingOccurrences(of: "\u{1}", with: "|").trimmingCharacters(in: .whitespaces) }
    }

    /// Bold, italic, code (with a soft background), links (underlined).
    static func inline(_ s: String) -> AttributedString {
        var a = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
        for run in a.runs {
            if run.link != nil { a[run.range].underlineStyle = .single }
            if let p = run.inlinePresentationIntent, p.contains(.code) {
                a[run.range].font = .system(.footnote, design: .monospaced)
                a[run.range].backgroundColor = Palette.surfaceStrong
            }
        }
        return a
    }
}

private struct BlocksView: View {
    let blocks: [Markdown.Block]
    /// Off where the message has a long-press menu of its own (Reply, Copy): TaskDetailView's EventView.
    @Environment(\.textSelectable) private var selectable

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, b in block(b) }
        }
    }

    @ViewBuilder private func block(_ b: Markdown.Block) -> some View {
        switch b {
        case let .heading(t):
            Text(Markdown.inline(t)).fontWeight(.semibold).padding(.top, 6)
        case let .paragraph(t):
            if let line = CopyLine.of(t) {
                CopyLineView(line: line)
            } else {
                Text(Markdown.inline(t)).lineSpacing(3).selectableUnless(!selectable)
            }
        case let .list(items):
            VStack(alignment: .leading, spacing: 5) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, it in
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Text(it.level > 0 && it.marker == "•" ? "◦" : it.marker)
                            .monospacedDigit().foregroundStyle(Palette.inkFaint)
                            .frame(minWidth: it.marker.count > 1 ? 20 : 10, alignment: .trailing)
                        if let line = CopyLine.of(it.text) {
                            CopyLineView(line: line)
                        } else {
                            Text(Markdown.inline(it.text)).lineSpacing(3).selectableUnless(!selectable)
                        }
                    }
                    .padding(.leading, CGFloat(it.level) * 20)
                }
            }
        case let .table(head, rows):
            TableView(head: head, rows: rows)
        case let .quote(inner):
            BlocksView(blocks: inner)
                .foregroundStyle(Palette.inkMuted)
                .padding(.leading, 12)
                .overlay(alignment: .leading) { RoundedRectangle(cornerRadius: 1.5).fill(Palette.line).frame(width: 3) }
        case .rule:
            Rectangle().fill(Palette.line).frame(height: 1).padding(.vertical, 4)
        case let .code(t):
            CodeBlock(text: t)
        }
    }
}

/// Copy lines: a paragraph or list item that is only inline code, with an optional "(note)" after it, is text the
/// person copies somewhere. The same rule as web/copyline.ts; both run the cases of web/copyline.cases.json.
struct CopyLine: Equatable {
    var code: String
    var note: String

    private static let rule = try! NSRegularExpression(pattern: "^`([^`\\n]{1,400})`(?:[ \\t]+\\(([^\\n`]{1,160})\\))?[ \\t]*$")

    static func of(_ src: String) -> CopyLine? {
        let s = src.trimmingCharacters(in: .whitespacesAndNewlines)
        let ns = s as NSString
        guard let m = rule.firstMatch(in: s, range: NSRange(location: 0, length: ns.length)) else { return nil }
        let code = ns.substring(with: m.range(at: 1))
        guard !code.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        let note = m.range(at: 2).location == NSNotFound ? "" : ns.substring(with: m.range(at: 2)).trimmingCharacters(in: .whitespaces)
        return CopyLine(code: code, note: note)
    }
}

/// A copy line: the text on a tinted line, the note muted, the Copy button on the right; a tap on the line copies too.
private struct CopyLineView: View {
    let line: CopyLine
    @State private var copied = false

    var body: some View {
        HStack(spacing: 10) {
            Text(line.code).font(.footnote.monospaced()).fontWeight(.regular).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
            if !line.note.isEmpty {
                Text(line.note).font(.caption).fontWeight(.regular).foregroundStyle(Palette.inkFaint).multilineTextAlignment(.trailing)
            }
            Button(action: copy) {
                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(copied ? Palette.live : Palette.inkFaint)
                    .frame(width: 30, height: 30)
                    .background(Palette.surface, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(copied ? tr("Copied") : tr("Copy"))
        }
        .padding(.leading, 12).padding(.trailing, 5).padding(.vertical, 4)
        .frame(minHeight: 38)
        .background(Palette.surfaceHover, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).stroke(Palette.line, lineWidth: 1))
        .contentShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .onTapGesture { copy() }
    }

    private func copy() {
        UIPasteboard.general.string = line.code
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        copied = true
        Task { try? await Task.sleep(for: .seconds(1.2)); copied = false }
    }
}

/// A code block with a copy button (like the Mac app); a tap on the block copies it too.
private struct CodeBlock: View {
    let text: String
    @State private var copied = false

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            Text(text).font(.footnote.monospaced()).lineSpacing(2).textSelection(.enabled)
                .padding(.leading, 14).padding(.trailing, 44).padding(.vertical, 12)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.surfaceHover, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .onTapGesture { copy() }
        .overlay(alignment: .topTrailing) {
            Button(action: copy) {
                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(copied ? Palette.live : Palette.inkFaint)
                    .frame(width: 30, height: 30)
                    .background(Palette.surface, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(copied ? tr("Copied") : tr("Copy code"))
            .padding(6)
        }
    }

    private func copy() {
        UIPasteboard.general.string = text
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        copied = true
        Task { try? await Task.sleep(for: .seconds(1.2)); copied = false }
    }
}

/// A table like on the Mac: muted header, a thin line under each row. Columns fit the width: short columns keep their
/// width, long ones share the rest and wrap, each row as tall as its tallest cell. Too many columns for the width:
/// it scrolls sideways.
private struct TableView: View {
    let head: [String]
    let rows: [[String]]
    @State private var width: CGFloat = 0

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            TableLayout(columns: head.count, available: width) {
                ForEach(Array(head.enumerated()), id: \.offset) { c, h in
                    cell(Text(Markdown.inline(h)).font(.caption.weight(.semibold)).foregroundStyle(Palette.inkMuted), last: c == head.count - 1)
                }
                ForEach(Array(rows.enumerated()), id: \.offset) { _, r in
                    ForEach(0 ..< head.count, id: \.self) { c in
                        cell(Text(Markdown.inline(c < r.count ? r[c] : "")).font(.footnote).lineSpacing(2), last: c == head.count - 1)
                    }
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .onGeometryChange(for: CGFloat.self, of: { $0.size.width }) { width = $0 }
    }

    /// A cell fills its row's height, so the line under it runs along the whole row.
    private func cell(_ t: some View, last: Bool) -> some View {
        t.padding(.vertical, 6).padding(.trailing, last ? 0 : 14)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .overlay(alignment: .bottom) { Rectangle().fill(Palette.line).frame(height: 1) }
    }
}

/// Lays out table cells (row by row, header first) in `columns` columns for the `available` width.
struct TableLayout: Layout {
    let columns: Int
    let available: CGFloat
    /// The narrowest a wrapping column gets before the table scrolls instead.
    static let minWrap: CGFloat = 110

    struct Sizes { var widths: [CGFloat]; var heights: [CGFloat] }

    func makeCache(subviews _: Subviews) -> Sizes? { nil }
    func updateCache(_ cache: inout Sizes?, subviews _: Subviews) { cache = nil }

    func sizeThatFits(proposal _: ProposedViewSize, subviews: Subviews, cache: inout Sizes?) -> CGSize {
        let s = sizes(subviews, &cache)
        return CGSize(width: s.widths.reduce(0, +), height: s.heights.reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache: inout Sizes?) {
        let s = sizes(subviews, &cache)
        var y = bounds.minY
        for (r, h) in s.heights.enumerated() {
            var x = bounds.minX
            for c in 0 ..< columns {
                let i = r * columns + c
                guard i < subviews.count else { break }
                subviews[i].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: s.widths[c], height: h))
                x += s.widths[c]
            }
            y += h
        }
    }

    private func sizes(_ subviews: Subviews, _ cache: inout Sizes?) -> Sizes {
        if let cache { return cache }
        let n = max(columns, 1)
        let rowCount = (subviews.count + n - 1) / n
        var ideal = [CGFloat](repeating: 0, count: n)
        for (i, v) in subviews.enumerated() { ideal[i % n] = max(ideal[i % n], ceil(v.sizeThatFits(.unspecified).width)) }
        let widths = Self.columnWidths(ideal: ideal, available: available > 0 ? available : 320)
        var heights = [CGFloat](repeating: 0, count: rowCount)
        for (i, v) in subviews.enumerated() {
            heights[i / n] = max(heights[i / n], ceil(v.sizeThatFits(ProposedViewSize(width: widths[i % n], height: nil)).height))
        }
        let s = Sizes(widths: widths, heights: heights)
        cache = s
        return s
    }

    /// Each column its one-line width when all fit; else the short columns keep theirs and the long ones share what is
    /// left (never under `minWrap`, then the table is wider than `available` and scrolls).
    static func columnWidths(ideal: [CGFloat], available: CGFloat) -> [CGFloat] {
        if ideal.reduce(0, +) <= available { return ideal }
        var widths = ideal
        var left = available
        var open = Array(ideal.indices).sorted { ideal[$0] < ideal[$1] }
        while let c = open.first {
            let share = left / CGFloat(open.count)
            if ideal[c] <= share {
                widths[c] = ideal[c]
                left -= ideal[c]
                open.removeFirst()
            } else {
                for o in open { widths[o] = max(minWrap, min(ideal[o], share)) }
                break
            }
        }
        return widths
    }
}

extension EnvironmentValues {
    /// Whether a message's paragraphs can be selected; off where its long press opens Reply and Copy.
    @Entry var textSelectable: Bool = true
}
