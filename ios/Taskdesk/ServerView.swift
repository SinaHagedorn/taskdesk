import SwiftUI

/// Settings › Maintenance, its first two blocks (SettingsTree.Care, web/settings.cases.json): the updates (on a server
/// their state and Update now; on a single computer the care run's line), then Update settings (for an admin automatic
/// updates and the channel; the version and how far it is behind). Above them, when this app is not on the server's
/// channel, One track. Sections only: CareView puts them on top of its Form. Android's CarePage (ui/CarePage.kt) shows
/// the same blocks; the words come from ServerInfo (web/serverinfo.ts).
struct ServerUpdatesSections: View {
    @EnvironmentObject var store: Store
    /// Settings › Maintenance's care state: its updates line where the phone is not paired with a server.
    let care: CareStatus?
    @State private var update: ServerUpdate?
    @State private var version: VersionInfo?
    @State private var track: TrackReport?
    @Environment(\.openURL) private var openURL
    @State private var busy = false
    @State private var note: (ok: Bool, text: String)?
    private let timer = Timer.publish(every: 5, on: .main, in: .common).autoconnect()
    private typealias C = SettingsTree.Care

    var body: some View {
        Group {
            if let note {
                Section { Label(note.text, systemImage: note.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill").foregroundStyle(note.ok ? Color.green : Color.red).font(.subheadline) }
            }
            if let t = track, t.mismatch { trackSection(t) }
            if Host.isServer, let u = update {
                updates(u)
            } else if let c = care {
                let up = CareRules.updateLine(c.update)
                Section {
                    LabeledContent(tr(C.updates)) {
                        Text(up.text).foregroundStyle(up.warn ? Color.orange : .secondary).multilineTextAlignment(.trailing)
                    }
                }
            }
            updateSettings
        }
        // Another server became current: what the blocks show is read again from it.
        .task(id: store.pairing?.id) {
            update = nil; version = nil; track = nil; note = nil
            await load()
        }
        .onReceive(timer) { _ in
            // Follow an update while it runs; otherwise the blocks show what they loaded.
            if update?.pending == true || update?.state == "updating" || update?.state == "waiting" { Task { await load() } }
        }
    }

    /// Update settings: for an admin automatic updates and the channel, for everyone the version and how far it is behind.
    @ViewBuilder private var updateSettings: some View {
        let v = version ?? update?.version
        let u = Host.isServer ? update : nil
        if u?.installed == true || v?.commit != nil {
            Section {
                if let u, u.installed {
                    if u.admin == true {
                        Toggle(tr("Update automatically"), isOn: Binding(get: { u.auto != false }, set: { on in
                            Task { await ask(["auto": on], done: on ? tr("Automatic updates on") : tr("Automatic updates paused (Update now still works)")) }
                        }))
                        .tint(Palette.live)
                        .disabled(busy || store.offline)
                        Picker(tr("Channel"), selection: Binding(get: { ServerInfo.channelId(u.channel) }, set: { c in
                            if c != ServerInfo.channelId(u.channel) {
                                Task { await ask(["channel": c], done: tr("Channel: {channel}. The server follows it from the next check.", ["channel": ServerInfo.channelName(c)])) }
                            }
                        })) {
                            ForEach(ServerInfo.channels, id: \.id) { c in Text(c.label).tag(c.id) }
                        }
                        .disabled(busy || store.offline)
                    } else {
                        LabeledContent(tr("Update automatically"), value: u.auto == false ? tr("Paused") : tr("On"))
                    }
                }
                if let v, let c = v.commit {
                    LabeledContent(tr("Running")) {
                        HStack(spacing: 6) {
                            Text(ServerInfo.serverVersion(v.version, commit: c) ?? String(c.prefix(7))).font(.body.monospaced())
                            if let at = v.at { Text("· \(Date(timeIntervalSince1970: at / 1000), format: .dateTime.day().month())") } // i18n-ignore: a date only
                        }
                    }
                    if let app = ServerInfo.thisApp { LabeledContent(tr("This app"), value: app) }
                    // When the person can switch the channel above, don't show a duplicate display-only Channel row (#1325).
                    if !(Host.isServer && ServerInfo.canSwitchChannel(update)) {
                        LabeledContent(tr("Channel"), value: ServerInfo.channelName(update?.channel ?? v.channel))
                    }
                    LabeledContent(tr("Newest"), value: ServerInfo.behindLabel(v.behind?.commits) ?? tr("Up to date"))
                }
            } header: { Text(tr(C.updateSettings)) } footer: {
                Text(updateSettingsNote(u, v))
            }
        }
    }

    private func updateSettingsNote(_ u: ServerUpdate?, _ v: VersionInfo?) -> String {
        var parts: [String] = []
        if let u, u.installed {
            if u.admin == true {
                parts.append(tr("Checks every 5 minutes. A new version that restarts the service waits up to 10 minutes for a moment without a working task; tasks resume after it.") + " " + (ServerInfo.channels.first { $0.id == ServerInfo.channelId(u.channel) }?.tip ?? ""))
            } else {
                parts.append(u.admins?.isEmpty == false ? tr("{admins} can change the channel and automatic updates.", ["admins": u.admins!.joined(separator: ", ")]) : tr("An admin of the server can change the channel and automatic updates."))
            }
        }
        if let b = v?.behind, b.commits > 0, let latest = b.latest {
            parts.append(tr("Compared with the newest Taskdesk of its channel on GitHub ({latest}).", ["latest": latest]))
        }
        return parts.joined(separator: " ")
    }

    /// The updates of a server, first on the page: their state and Update now (everyone of the server). Automatic updates
    /// and the channel are in Update settings.
    @ViewBuilder private func updates(_ u: ServerUpdate) -> some View {
        Section {
            if let l = ServerInfo.updateLabel(u) {
                LabeledContent(tr(C.updates)) {
                    Text(l.text).foregroundStyle(l.tone == "warn" ? Color.orange : l.tone == "now" ? Palette.live : .secondary)
                }
            }
            if u.state == "waiting" {
                LabeledContent(tr("Why it waits"), value: waitLine(u))
            }
            if u.state == "failed", let m = u.message, !m.isEmpty {
                Text(m).font(.footnote).foregroundStyle(.secondary)
            }
            if let at = u.checkedAt {
                LabeledContent(tr("Last check")) { Text(Date(timeIntervalSince1970: at / 1000), style: .relative) }
            }
            if u.installed {
                Button {
                    Task { await ask(["now": true], done: tr("Update started. Working tasks resume after the restart.")) }
                } label: {
                    HStack {
                        Text(u.state == "waiting" ? tr("Update now, tasks resume") : tr("Update now"))
                        Spacer()
                        if busy { ProgressView() }
                    }
                }
                .disabled(busy || store.offline || u.pending == true || u.state == "updating")
            }
        } footer: {
            if !u.installed {
                Text(tr("Automatic updates are not set up on this server yet. Once as root on the server: sudo /opt/taskdesk-deploy/scripts/update-server.sh. After that every update goes through Taskdesk."))
            } else if u.admin != true {
                Text(tr("Everyone of the server can update it now."))
            }
        }
    }

    /// SERVER = DESKTOP = MOBILE: this app is not on the server's channel. Switching moves the server and the desktop app
    /// to this app's channel (an admin; the desktop app follows the server); or move this app: store, beta or the team's test.
    @ViewBuilder private func trackSection(_ t: TrackReport) -> some View {
        Section {
            Label(t.warning ?? tr("This app is not on the server's channel."), systemImage: "exclamationmark.triangle.fill")
                .foregroundStyle(Color.orange).font(.subheadline)
            ForEach(Array(t.actions.enumerated()), id: \.offset) { _, a in
                if a.kind == "switch", let c = a.channel {
                    Button(a.label) { Task { await ask(["channel": c], done: tr("Channel: {name}. The server and the desktop app follow it from the next check.", ["name": ServerInfo.channelName(c)])) } }
                        .disabled(busy || store.offline || update?.admin != true)
                } else if let u = a.url, let url = URL(string: u) {
                    Button(a.label) { openURL(url) }
                }
            }
        } header: { Text(tr("One track")) } footer: {
            Text(update?.admin == true ? tr("Server, desktop app and phone app belong on the same channel.") : tr("Server, desktop app and phone app belong on the same channel. Only an admin can switch the server and the desktop app."))
        }
    }

    private func waitLine(_ u: ServerUpdate) -> String {
        var s = u.working.map { $0 == 1 ? tr("1 task works") : tr("{n} tasks work", ["n": $0]) } ?? tr("Waits for no task working")
        if let w = u.waitUntil { s += tr(", by {time} at the latest", ["time": Date(timeIntervalSince1970: w / 1000).formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.shared.locale))]) }
        return s
    }

    private func load() async {
        guard let api = store.api, store.pairing?.isDemo != true else { return }
        if Host.isServer { update = try? await api.serverUpdate() }
        if update?.version == nil { version = try? await api.version() }
        track = try? await api.track()
    }

    private func ask(_ body: [String: Any], done: String) async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            var next = try await api.askServerUpdate(body)
            if let picked = body["channel"] as? String {
                // The server writes the channel request to disk and updates status.json asynchronously: show the picked channel right away.
                next.channel = picked
            }
            update = next
            note = (true, done)
            // The answer has no version: keep the one we have, and read it all again once the request is picked up.
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            await load()
        } catch {
            note = (false, error.localizedDescription)
        }
    }
}
