import SwiftUI

/// Settings › AI cost of the web (web/Usage.tsx) on the phone: what you pay (plans + pay per use), by provider, and the
/// work per day (stacked by provider), per person (admins on a shared server) and per task, from GET /api/usage (read only; admins
/// see everyone, others their own tasks). The split comes from the server (server/usagelog.ts `costSplit`). Picking a
/// Claude account's plan stays on the web. The pure parts (`UsageReport`) are tested in UsageReportTests.swift.
struct UsageSummary: Codable {
    struct Total: Codable { var cost: Double; var paid: Double; var perUse: Double?; var subscriptions: Double?; var calls: Double; var tokens: Double? }
    struct Fee: Codable, Identifiable {
        var id: String
        var vendor: String?
        var label: String
        var owner: String?
        var plan: String?
        var planName: String?
        /// api: the vendor says so; manual: picked by hand (maybe out of date).
        var source: String?
        var setAt: Double?
        var setBy: String?
        var monthly: Double?
        var inPeriod: Double
    }
    /// `stale`: the list is older than 3 days (every refresh failed); its last prices still count, with a note.
    struct PlanList: Codable { var source: String; var fetched: Double?; var error: String?; var stale: Bool? }
    /// One provider (server/usagelog.ts `ProviderCost`): `paidAs` subscription, perUse, mixed or local.
    struct Provider: Codable, Identifiable { var kind: String; var label: String; var paidAs: String; var cost: Double; var share: Double; var calls: Double?; var value: Double?; var id: String { kind } }
    struct Day: Codable, Identifiable { var day: String; var cost: Double; var byProvider: [String: Double]; var id: String { day } }
    struct Share: Codable, Identifiable { var id: String; var label: String; var person: String?; var cost: Double; var share: Double }

    var days: Int
    var scope: String?
    var total: Total
    var fees: [Fee]?
    var feesEditable: Bool?
    var plans: [String: PlanList]?
    // Older servers have no split: the page then shows only the total.
    var providers: [Provider]?
    var perDay: [Day]?
    var perPerson: [Share]?
    var perTask: [Share]?
    var otherAgents: [String]?
}

/// The page's words and numbers, the same rules as web/Usage.tsx.
enum UsageReport {
    static let vendorName: [String: String] = ["claude": "Anthropic", "openai": "OpenAI", "google": "Google"]
    /// How many tasks show before "Show more".
    static let tasksFirst = 5

    static func money(_ x: Double) -> String {
        if x >= 1000 { return "$" + Int(x.rounded()).formatted(.number.locale(Locale(identifier: "en_US"))) }
        if x == x.rounded() { return "$\(Int(x))" }
        return String(format: "$%.2f", x)
    }
    static func pct(_ x: Double) -> String { "\(Int((x * 100).rounded())) %" }

    /// A day in the app's language, like the web's `toLocaleDateString(uiLocale())`.
    static func dateText(_ ms: Double) -> String {
        Date(timeIntervalSince1970: ms / 1000).formatted(Date.FormatStyle(date: .numeric, time: .omitted).locale(L10n.shared.locale))
    }

    /// The badge of a provider row.
    static func paidAs(_ p: UsageSummary.Provider) -> String {
        switch p.paidAs {
        case "perUse": return tr("Pay per use")
        case "mixed": return tr("Plan + per use")
        case "local": return tr("Local")
        default: return tr("Subscription")
        }
    }

    /// A provider's cost: Free for a local model.
    static func cost(_ p: UsageSummary.Provider) -> String { p.paidAs == "local" ? tr("Free") : money(p.cost) }

    /// The Claude row needs a plan nobody knows yet (picked on the web).
    static func planUnknown(_ s: UsageSummary, kind: String) -> Bool {
        kind == "claude" && (s.fees ?? []).contains { ($0.vendor ?? "claude") == "claude" && $0.plan == nil } && s.plans?["claude"]?.error == nil
    }

    /// What may be wrong with the plan prices (web `planNotes`): a vendor's page that can't be read, an old price list,
    /// Claude accounts without a known plan. Empty when all is well: then the page shows no note.
    static func planNotes(_ s: UsageSummary) -> [String] {
        let fees = s.fees ?? []
        var used: [String] = []
        for f in fees where !used.contains(f.vendor ?? "claude") { used.append(f.vendor ?? "claude") }
        var notes = used.filter { s.plans?[$0]?.error != nil }.map { v in
            tr("Plan prices can't be read from {source} right now ({error}). {vendor} subscriptions don't count until an update fixes it.", ["source": s.plans?[v]?.source ?? v, "error": s.plans?[v]?.error ?? "", "vendor": vendorName[v] ?? v])
        }
        for v in used {
            guard let p = s.plans?[v], p.stale == true, let at = p.fetched else { continue }
            notes.append(tr("Prices from {date}, the pricing page could not be read ({source}). {vendor} subscriptions count at the last known prices.", ["date": dateText(at), "source": p.source, "vendor": vendorName[v] ?? v]))
        }
        if planUnknown(s, kind: "claude") {
            notes.append(s.feesEditable == true
                ? tr("Anthropic doesn't tell Taskdesk the plan of some Claude accounts. Pick it in Settings › AI cost on the web.")
                : tr("Anthropic doesn't tell Taskdesk the plan of some Claude accounts. An admin can pick it on the web."))
        }
        return notes
    }

    /// The tasks the page lists: those that cost something, the first five unless all are shown.
    static func tasks(_ s: UsageSummary, all: Bool) -> [UsageSummary.Share] {
        let list = (s.perTask ?? []).filter { $0.cost > 0 }
        return all ? list : Array(list.prefix(tasksFirst))
    }

    /// Per person only for an admin with several people (as on the web).
    static func people(_ s: UsageSummary) -> [UsageSummary.Share] {
        s.scope == "all" && (s.perPerson ?? []).count > 1 ? s.perPerson ?? [] : []
    }

    /// The day's split, read out for VoiceOver (the web's hover tip): "Dec 10: $3.69 · Claude $3.18 · …".
    static func dayText(_ d: UsageSummary.Day, _ s: UsageSummary) -> String {
        let parts = (s.providers ?? []).filter { (d.byProvider[$0.kind] ?? 0) > 0 }.map { "\($0.label) \(money(d.byProvider[$0.kind]!))" }
        return ([String(d.day.suffix(5)) + ": " + money(d.cost)] + parts).joined(separator: " · ")
    }

    /// `YYYY-MM` of now (UTC, like the ledger's days) and the month `by` steps away.
    static func monthOf(_ d: Date = Date()) -> String {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        let m = c.dateComponents([.year, .month], from: d)
        return String(format: "%04d-%02d", m.year ?? 2026, m.month ?? 1)
    }
    static func shiftMonth(_ m: String, _ by: Int) -> String {
        let y = Int(m.prefix(4)) ?? 2026, mo = Int(m.suffix(2)) ?? 1
        let n = y * 12 + (mo - 1) + by
        return String(format: "%04d-%02d", n / 12, n % 12 + 1)
    }
}

struct UsageReportView: View {
    @EnvironmentObject var store: Store
    /// 7, 30, or 0 for a calendar month.
    @State private var days = 30
    @State private var month = UsageReport.monthOf()
    @State private var summary: UsageSummary?
    @State private var error: String?
    @State private var valueOpen = false
    @State private var allTasks = false
    private typealias U = SettingsTree.Usage

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                Picker(tr("Period"), selection: $days) {
                    Text(tr("{n} days", ["n": 7])).tag(7)
                    Text(tr("{n} days", ["n": 30])).tag(30)
                    Text(tr("Month")).tag(0)
                }
                .pickerStyle(.segmented)
                if days == 0 { monthStepper }
                if let error {
                    Label(error, systemImage: "wifi.exclamationmark").font(.footnote).foregroundStyle(Palette.danger)
                }
                if let s = summary {
                    content(s)
                } else if error == nil {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
                }
            }
            .padding(16)
        }
        .background(Palette.bg)
        .refreshable { await load() }
        .task(id: "\(days)|\(month)") { await load() }
        .navigationTitle(tr(SettingsTree.entry("usage").key))
        .navigationBarTitleDisplayMode(.inline)
    }

    private var monthStepper: some View {
        let now = UsageReport.monthOf()
        return HStack(spacing: 12) {
            Button { month = UsageReport.shiftMonth(month, -1) } label: { Image(systemName: "chevron.left") }
                .accessibilityLabel(tr("Previous month"))
            Text(monthName(month)).font(.subheadline.weight(.semibold)).frame(minWidth: 140)
            Button { month = UsageReport.shiftMonth(month, 1) } label: { Image(systemName: "chevron.right") }
                .accessibilityLabel(tr("Next month"))
                .disabled(month >= now)
            Spacer()
            if month != now { Button(tr("This month")) { month = now }.font(.subheadline) }
        }
        .tint(Palette.ink)
    }

    private func monthName(_ m: String) -> String {
        var c = DateComponents()
        c.year = Int(m.prefix(4)); c.month = Int(m.suffix(2)); c.day = 15
        let d = Calendar(identifier: .gregorian).date(from: c) ?? Date()
        return d.formatted(Date.FormatStyle().month(.wide).year().locale(L10n.shared.locale))
    }

    @ViewBuilder private func content(_ s: UsageSummary) -> some View {
        let notes = UsageReport.planNotes(s)
        // The blocks in the spec's order (SettingsTree.Usage, web/settings.cases.json): What you pay, By provider,
        // Per day, Per person, Per task.
        ReportGroup(title: tr(U.whatYouPay), note: notes.isEmpty ? nil : notes.joined(separator: " ")) {
            VStack(alignment: .leading, spacing: 4) {
                Text(UsageReport.money(s.total.paid)).font(.largeTitle.weight(.bold).monospacedDigit()).foregroundStyle(Palette.ink)
                Text(tr("Plans {plans} + pay per use {perUse}", ["plans": UsageReport.money(s.total.subscriptions ?? 0), "perUse": UsageReport.money(s.total.perUse ?? s.total.paid)]))
                    .font(.subheadline.monospacedDigit()).foregroundStyle(Palette.ink)
                DisclosureGroup(isExpanded: $valueOpen) {
                    Text(tr("At pay-per-token API prices this work would cost {cost}.", ["cost": UsageReport.money(s.total.cost)]))
                        .font(.subheadline).foregroundStyle(Palette.ink).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 4)
                } label: {
                    Text(tr("Value at API prices")).font(.subheadline).foregroundStyle(Palette.inkMuted)
                }
                .tint(Palette.inkMuted)
            }
        }
        if let providers = s.providers, !providers.isEmpty {
            ReportGroup(title: tr(U.byProvider)) {
                ForEach(providers) { p in ProviderRow(p: p, unknown: UsageReport.planUnknown(s, kind: p.kind)) }
            }
        }
        // Per day, Per person and Per task show the work in one measure (plan calls at API prices, pay per use as paid):
        // a plan's fee is the same every day and would say nothing about the day.
        if let days = s.perDay, days.reduce(0, { $0 + $1.cost }) > 0 {
            ReportGroup(title: tr(U.perDay), tip: tr("Plans count at API prices here, so each day shows how much was done; pay per use counts as paid.")) { DayChart(s: s, days: days) }
        }
        let people = UsageReport.people(s)
        if !people.isEmpty {
            ReportGroup(title: tr(U.perPerson)) {
                ForEach(people) { p in ShareRow(name: p.label, share: p.share, cost: p.cost) }
            }
        }
        let tasks = UsageReport.tasks(s, all: allTasks)
        if !tasks.isEmpty {
            ReportGroup(title: tr(U.perTask)) {
                ForEach(tasks) { t in ShareRow(name: t.label, share: t.share, cost: t.cost) }
                if UsageReport.tasks(s, all: true).count > UsageReport.tasksFirst {
                    Button(allTasks ? tr("Show less") : tr("Show more")) { withAnimation(.snappy) { allTasks.toggle() } }
                        .font(.subheadline).tint(Palette.inkMuted)
                }
            }
        }
        NavigationLink { AIModelsView() } label: {
            Text(tr("Limits are on AI providers ›")).font(.subheadline).foregroundStyle(Palette.inkMuted)
        }
        if let other = s.otherAgents, !other.isEmpty {
            Text(tr("Not counted: {agents}. They report no usage.", ["agents": other.joined(separator: ", ")]))
                .font(.caption).foregroundStyle(Palette.inkFaint)
        }
    }

    private func load() async {
        guard let api = store.api else { return }
        do {
            let s = days == 0 ? try await api.usage(month: month) : try await api.usage(days: days)
            withAnimation(.snappy) { summary = s; error = nil }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

private struct ReportGroup<Content: View>: View {
    let title: String
    /// Something to check (plan prices): in the warn colour.
    var note: String? = nil
    /// How to read the block, when it is not obvious: quiet.
    var tip: String? = nil
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.footnote.weight(.semibold)).foregroundStyle(Palette.inkMuted)
            VStack(alignment: .leading, spacing: 12) { content }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .raisedCard()
            if let note { Label(note, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(Palette.warn).fixedSize(horizontal: false, vertical: true) }
            if let tip { Text(tip).font(.caption).foregroundStyle(Palette.inkFaint).fixedSize(horizontal: false, vertical: true) }
        }
    }
}

/// A thin share bar in a colour.
private struct ShareBar: View {
    let share: Double
    var color: Color = Palette.inkMuted
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(Palette.surfaceStrong)
                Capsule().fill(color).frame(width: g.size.width * min(1, max(0, share)))
            }
        }
        .frame(height: 4)
    }
}

/// One provider: its logo, name, how it is paid and its cost; a thin bar of its share under the name. No second line.
private struct ProviderRow: View {
    let p: UsageSummary.Provider
    let unknown: Bool
    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            ProviderLogo(key: p.kind, size: 16)
                .frame(width: 28, height: 28)
                .background(Palette.surfaceStrong, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(p.label).font(.subheadline.weight(.medium)).foregroundStyle(Palette.ink).lineLimit(1)
                    Badge(text: UsageReport.paidAs(p), kind: "")
                    Spacer(minLength: 4)
                    if unknown { Image(systemName: "exclamationmark.triangle").font(.caption).foregroundStyle(Palette.warn).accessibilityLabel(tr("Plan unknown")) }
                    Text(UsageReport.cost(p)).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Palette.ink)
                }
                if p.paidAs != "local" { ShareBar(share: p.share, color: Palette.provider(p.kind)) }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(tr("{share} of what you pay", ["share": UsageReport.pct(p.share)]))
    }
}

private struct ShareRow: View {
    let name: String
    let share: Double
    let cost: Double
    var body: some View {
        HStack(spacing: 10) {
            Text(name).font(.subheadline).foregroundStyle(Palette.ink).lineLimit(1)
            Spacer(minLength: 4)
            ShareBar(share: share).frame(width: 64)
            Text(UsageReport.money(cost)).font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Palette.ink)
        }
        .accessibilityElement(children: .combine)
    }
}

/// One bar per day, stacked by provider (biggest at the bottom); no axis, a few day numbers under it.
private struct DayChart: View {
    let s: UsageSummary
    let days: [UsageSummary.Day]
    var body: some View {
        // 10 % headroom: the tallest day never touches the top.
        let max = (days.map(\.cost).max().flatMap { $0 > 0 ? $0 : nil } ?? 1) * 1.1
        let order = (s.providers ?? []).map(\.kind)
        let dense = days.count > 14
        HStack(alignment: .bottom, spacing: dense ? 2 : 5) {
            ForEach(Array(days.enumerated()), id: \.element.id) { i, d in
                VStack(spacing: 4) {
                    GeometryReader { g in
                        VStack(spacing: 0) {
                            Spacer(minLength: 0)
                            VStack(spacing: 1) {
                                ForEach(order.reversed().filter { (d.byProvider[$0] ?? 0) > 0 }, id: \.self) { k in
                                    Rectangle().fill(Palette.provider(k)).frame(height: g.size.height * (d.byProvider[k] ?? 0) / max)
                                }
                            }
                            .clipShape(UnevenRoundedRectangle(topLeadingRadius: 3, topTrailingRadius: 3))
                        }
                    }
                    .frame(height: 96)
                    let n = Int(d.day.suffix(2)) ?? 0
                    Text(!dense || n == 1 || n % 7 == 1 || i == days.count - 1 ? "\(n)" : " ").font(.system(size: 9).monospacedDigit()).foregroundStyle(Palette.inkFaint).lineLimit(1).fixedSize()
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(UsageReport.dayText(d, s))
            }
        }
    }
}
