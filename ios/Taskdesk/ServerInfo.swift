import Foundation

/// GET /api/server-update (server/serverupdate.ts `ServerUpdate`, with `admin`, `admins` and `version`).
struct ServerUpdate: Codable, Equatable {
    var installed: Bool
    var running: String?
    var channel: String?
    var auto: Bool?
    var state: String?
    var message: String?
    var checkedAt: Double?
    var updatedAt: Double?
    var working: Int?
    var waitUntil: Double?
    var pending: Bool?
    var admin: Bool?
    var admins: [String]?
    var version: VersionInfo?
}

/// GET /api/version (server/serverversion.ts): the code this Taskdesk runs and how far it is behind its channel.
struct VersionInfo: Codable, Equatable {
    struct Behind: Codable, Equatable {
        var commits: Int
        var days: Double?
        var latest: String?
        var stale: Bool?
    }
    var mode: String?
    var channel: String?
    var commit: String?
    var at: Double?
    var behind: Behind?
}

/// GET /api/track (server/track.ts `TrackReport`): SERVER = DESKTOP = MOBILE. Whether this app's build can be on the
/// server's channel and, when not, the warning and what to do about it.
struct TrackReport: Codable, Equatable {
    struct Action: Codable, Equatable {
        var kind: String // switch | link
        var label: String
        var channel: String?
        var url: String?
    }
    var server: String
    var state: String // ok | mismatch | unknown
    var warning: String?
    var actions: [Action]
    var mismatch: Bool { state == "mismatch" }
}

/// Where this app came from, as far as iOS tells: the public beta and the team's test build carry a sandbox receipt.
/// An App Store build looks like a build installed from Xcode, so only TestFlight is named (server/track.ts `Source`).
enum TrackSource {
    static var current: String {
        Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt" ? "testflight" : "unknown"
    }
    static var build: Int { Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "") ?? 0 }
}

/// The server's state in a few words: web/serverinfo.ts, the same cases (web/serverinfo.cases.json) run by
/// ServerInfoTests here and Android's ServerInfoTest. Change them together.
enum ServerInfo {
    struct Label: Equatable, Decodable { var text: String; var tone: String } // tone: ok | now | warn

    static func updateLabel(_ s: ServerUpdate?) -> Label? {
        guard let s else { return nil }
        if !s.installed { return Label(text: "Not set up", tone: "warn") }
        if s.pending == true { return Label(text: "Starting…", tone: "now") }
        switch s.state {
        case "updating": return Label(text: "Updating…", tone: "now")
        case "waiting": return Label(text: "New version waits", tone: "now")
        case "failed": return Label(text: "Last update failed", tone: "warn")
        case "off": return Label(text: "Paused", tone: "warn")
        default: return Label(text: "Up to date", tone: "ok")
        }
    }

    static func behindLabel(_ commits: Int?) -> String? {
        let n = commits ?? 0
        if n <= 0 { return nil }
        return "\(n) \(n == 1 ? "change" : "changes") behind"
    }

    static func summary(offline: Bool, update: ServerUpdate?, behind: VersionInfo.Behind?) -> String {
        if offline { return "Offline" }
        if let u = updateLabel(update), !["Up to date", "Not set up", "Paused"].contains(u.text) { return u.text }
        if behind?.stale == true { return behindLabel(behind?.commits) ?? "Connected" }
        return "Connected"
    }

    static func connectionWord(mesh: Bool) -> String { mesh ? "Taskdesk network" : "Tailscale" }

    /// The channel's name, as the web's channelName (web/care.ts); `trunk` is edge's old name.
    static func channelName(_ c: String?) -> String {
        switch c {
        case "beta": return "Beta"
        case "edge", "trunk": return "Edge"
        default: return "Stable"
        }
    }

    /// The channels with their help, as the web's CHANNEL_CHOICES (web/care.ts).
    static let channels: [(id: String, label: String, tip: String)] = [
        ("stable", "Stable", "Releases only, the safest choice"),
        ("beta", "Beta", "Tested builds a few days before stable"),
        ("edge", "Edge", "Every change as it is merged, for the people who build Taskdesk"),
    ]
}
