import Foundation

/// GET /api/care (server/routes/care.ts `careStatus`): Settings › Care's one status. The web's `CareStatus` (web/care.ts).
struct CareStatus: Decodable, Equatable {
    struct Settings: Decodable, Equatable { var repair: Bool; var reports: String }
    struct Nightly: Decodable, Equatable {
        var available: Bool
        var on: Bool
        var taskId: String?
        var cron: String?
        var nextRunAt: Double?
        var lastRunAt: Double?
        var last: String?
        var why: String?
        var summary: String?
        var summaryAt: Double?
    }
    struct Update: Decodable, Equatable {
        var mode: String
        var installed: Bool?
        var auto: Bool?
        var state: String?
        var channel: String?
        var message: String?
        var version: VersionInfo?
    }
    struct Summary: Decodable, Equatable { var total: Int; var open: Int; var fixed: Int; var repairs: Int; var reported: Int; var taskdesk: Int }
    var settings: Settings
    var nightly: Nightly
    var update: Update
    var summary: Summary
    var failures: [CareFailure]
    var repo: String
    var github: String?
    var sending: Bool
}

/// One entry of the failure log (server/care.ts `Failure`).
struct CareFailure: Decodable, Equatable, Identifiable {
    struct Repair: Decodable, Equatable { var state: String; var at: Double; var why: String? }
    struct Report: Decodable, Equatable { var at: Double; var via: String; var url: String?; var status: String? }
    var id: String
    var at: Double
    var last: Double
    var count: Int
    var kind: String
    var task: String
    var title: String
    var job: String?
    var cron: String?
    var text: String
    var repair: Repair?
    var cause: String?
    var note: String?
    var fixedAt: Double?
    var report: Report?
}

/// Settings › Care's words: web/care.ts, the same cases (web/care.cases.json) run by CareTests here, web/care.test.ts
/// and Android's CareTest. Change them together.
enum CareRules {
    /// tone: ok | now | warn | muted.
    struct Label: Equatable, Decodable { var text: String; var tone: String }
    struct Line: Equatable, Decodable { var text: String; var warn: Bool }

    static var reports: [(id: String, label: String, tip: String)] { [
        ("issue", tr("Issue"), tr("A GitHub issue for each problem in Taskdesk itself, masked, after a search for the same one (default)")),
        ("issue+pr", tr("Issue and fix"), tr("Also a pull request with the fix and a test from a fork or a worktree; never merged by itself")),
        ("off", tr("Off"), tr("Nothing leaves by itself; Report a bug still works")),
    ] }

    static func kindLabel(_ k: String) -> String {
        switch k {
        case "run-failed": return tr("Run failed")
        case "gate-error": return tr("Gate failed")
        case "gate-timeout": return tr("Gate too slow")
        case "paused": return tr("Job paused")
        case "stuck": return tr("Bot stuck")
        case "turn-error": return tr("Error")
        default: return k
        }
    }

    /// The one-word state of a failure: fixed, repairing, reported, open.
    static func failureState(_ f: CareFailure) -> Label {
        if let at = f.fixedAt, at != 0 { return Label(text: f.report != nil ? tr("Fixed · reported") : tr("Fixed"), tone: "ok") }
        if f.repair?.state == "started" { return Label(text: tr("Repairing"), tone: "now") }
        if f.repair?.state == "queued" { return Label(text: tr("Repair waits"), tone: "now") }
        if f.report != nil { return Label(text: tr("Reported"), tone: "muted") }
        return Label(text: tr("Open##state"), tone: "warn")
    }

    /// The update line: up to date, behind, failed or off (a server or a single computer).
    static func updateLine(_ u: CareStatus.Update) -> Line {
        let server = u.mode == "server"
        if server && u.installed == false { return Line(text: tr("Not set up on this server (one root command, see General)"), warn: true) }
        if u.state == "failed" { return Line(text: (u.message ?? "").isEmpty ? tr("The last update failed") : tr("The last update failed: {message}", ["message": u.message!]), warn: true) }
        if server && u.auto == false { return Line(text: tr("Automatic updates are off"), warn: true) }
        if let b = u.version?.behind, b.commits > 0 {
            let gap = b.commits == 1 ? tr("{n} change behind", ["n": b.commits]) : tr("{n} changes behind", ["n": b.commits])
            return Line(text: server ? gap : tr("{gap}; this computer updates within 5 minutes", ["gap": gap]), warn: b.stale == true)
        }
        if server, let c = u.channel, !c.isEmpty { return Line(text: tr("Up to date · automatic · {channel}", ["channel": ServerInfo.channelName(c).lowercased()]), warn: false) }
        return Line(text: tr("Up to date · automatic"), warn: false)
    }

    /// What the last nightly care run did, in one line. `now` in milliseconds.
    static func nightlyLine(_ n: CareStatus.Nightly, now: Double = Date().timeIntervalSince1970 * 1000) -> String {
        if !n.available { return n.why ?? tr("Not on this install") }
        if !n.on { return tr("Off") }
        func when(_ t: Double) -> String {
            let h = Int(((now - t) / 3_600_000).rounded())
            return h < 1 ? tr("less than an hour ago") : h < 48 ? tr("{n} h ago", ["n": h]) : tr("{n} days ago", ["n": Int((Double(h) / 24).rounded())])
        }
        if let s = n.summary, !s.isEmpty, let at = n.summaryAt, at != 0 { return "\(when(at)): \(s)" }
        if let at = n.lastRunAt, at != 0 { return when(at) + ((n.last ?? "").isEmpty ? "" : ": \(n.last!)") }
        return tr("Not run yet; every night at 03:30")
    }
}
