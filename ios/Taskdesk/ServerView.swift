import SwiftUI

/// Settings › Server: the Taskdesk this phone is paired with, in one place. How the app reaches it (Tailscale or the
/// Taskdesk network), who is signed in, the version and how far it is behind, the server's updates (Update now, and for
/// an admin automatic updates and the channel), and Disconnect, which is also how to switch to another server.
/// Android's ServerPage (ui/ServerPage.kt) is the same page; the words come from ServerInfo (web/serverinfo.ts).
struct ServerView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var update: ServerUpdate?
    @State private var version: VersionInfo?
    @State private var track: TrackReport?
    @Environment(\.openURL) private var openURL
    @State private var busy = false
    @State private var note: (ok: Bool, text: String)?
    @State private var confirmDisconnect = false
    private let timer = Timer.publish(every: 5, on: .main, in: .common).autoconnect()

    var body: some View {
        Form {
            if let note {
                Section { Label(note.text, systemImage: note.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill").foregroundStyle(note.ok ? Color.green : Color.red).font(.subheadline) }
            }
            if let t = track, t.mismatch { trackSection(t) }
            if let p = store.pairing {
                Section {
                    LabeledContent("Address", value: p.mesh?.controlHost ?? "\(p.host):\(p.port)")
                    LabeledContent("Connected via", value: ServerInfo.connectionWord(mesh: p.mesh != nil))
                    LabeledContent("Status", value: store.offline ? "Offline (view only)" : "Connected")
                    if let me = store.me, me.multiplayer, let name = me.name {
                        LabeledContent("Signed in as", value: me.admin == true ? "\(name) · admin" : name)
                    }
                } header: { Text("Connection") } footer: {
                    Text(p.mesh != nil
                        ? "The app reaches \(Host.name) over the Taskdesk network, through its own connection in the app. Nothing else to keep on."
                        : "The app reaches \(Host.name) over Tailscale. Keep Tailscale on, on this \(Device.name) and where Taskdesk runs.")
                }
            }
            if let v = version ?? update?.version, v.commit != nil {
                Section {
                    if let c = v.commit {
                        LabeledContent("Running") {
                            HStack(spacing: 6) {
                                Text(String(c.prefix(7))).font(.body.monospaced())
                                if let at = v.at { Text("· \(Date(timeIntervalSince1970: at / 1000), format: .dateTime.day().month())") }
                            }
                        }
                    }
                    LabeledContent("Channel", value: ServerInfo.channelName(update?.channel ?? v.channel))
                    LabeledContent("Newest", value: ServerInfo.behindLabel(v.behind?.commits) ?? "Up to date")
                } header: { Text("Version") } footer: {
                    if let b = v.behind, b.commits > 0, let latest = b.latest {
                        Text("Compared with the newest Taskdesk of its channel on GitHub (\(latest)).")
                    }
                }
            }
            if Host.isServer, let u = update { updates(u) }
            Section {
                Button(role: .destructive) { confirmDisconnect = true } label: {
                    Label("Disconnect from \(Host.name)", systemImage: "rectangle.portrait.and.arrow.right")
                }
            } header: { Text("Switch or disconnect") } footer: {
                Text("This \(Device.name) forgets \(Host.name). To switch to another server, disconnect and connect to it: press ⇧I in Taskdesk on your computer and scan the code, or open a join code of the Taskdesk network.")
            }
        }
        .navigationTitle(Host.isServer ? "Server" : "Taskdesk")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Disconnect from \(Host.name)?", isPresented: $confirmDisconnect, titleVisibility: .visible) {
            Button("Disconnect", role: .destructive) { store.unpair(); dismiss() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your tasks stay \(Host.on). Connect this \(Device.name) again, or to another server, any time.")
        }
        .task { await load() }
        .refreshable { await load() }
        .onReceive(timer) { _ in
            // Follow an update while it runs; otherwise the page shows what it loaded.
            if update?.pending == true || update?.state == "updating" || update?.state == "waiting" { Task { await load() } }
        }
    }

    @ViewBuilder private func updates(_ u: ServerUpdate) -> some View {
        Section {
            if let l = ServerInfo.updateLabel(u) {
                LabeledContent("State") {
                    Text(l.text).foregroundStyle(l.tone == "warn" ? Color.orange : l.tone == "now" ? Palette.live : .secondary)
                }
            }
            if u.state == "waiting" {
                LabeledContent("Why it waits", value: waitLine(u))
            }
            if u.state == "failed", let m = u.message, !m.isEmpty {
                Text(m).font(.footnote).foregroundStyle(.secondary)
            }
            if let at = u.checkedAt {
                LabeledContent("Last check") { Text(Date(timeIntervalSince1970: at / 1000), style: .relative) }
            }
            if u.installed {
                Button {
                    Task { await ask(["now": true], done: "Update started. Working tasks resume after the restart.") }
                } label: {
                    HStack {
                        Text(u.state == "waiting" ? "Update now, tasks resume" : "Update now")
                        Spacer()
                        if busy { ProgressView() }
                    }
                }
                .disabled(busy || store.offline || u.pending == true || u.state == "updating")
            }
            if u.admin == true, u.installed {
                Toggle("Update automatically", isOn: Binding(get: { u.auto != false }, set: { on in
                    Task { await ask(["auto": on], done: on ? "Automatic updates on" : "Automatic updates paused (Update now still works)") }
                }))
                .tint(Palette.live)
                .disabled(busy || store.offline)
                Picker("Channel", selection: Binding(get: { u.channel == "trunk" ? "edge" : (u.channel ?? "stable") }, set: { c in
                    Task { await ask(["channel": c], done: "Channel: \(ServerInfo.channelName(c)). The server follows it from the next check.") }
                })) {
                    ForEach(ServerInfo.channels, id: \.id) { c in Text(c.label).tag(c.id) }
                }
                .disabled(busy || store.offline)
            } else if u.installed {
                LabeledContent("Updates", value: "\(u.auto == false ? "Paused" : "Automatic") · \(ServerInfo.channelName(u.channel))")
            }
        } header: { Text("Updates") } footer: {
            if !u.installed {
                Text("Automatic updates are not set up on this server yet. Once as root on the server: sudo /opt/taskdesk-deploy/scripts/update-server.sh. After that every update goes through Taskdesk.")
            } else if u.admin == true {
                Text("Checks every 5 minutes. A new version that restarts the service waits up to 10 minutes for a moment without a working task; tasks resume after it. " + (ServerInfo.channels.first { $0.id == (u.channel ?? "stable") }?.tip ?? ""))
            } else {
                Text("Everyone of the server can update it now. " + (u.admins?.isEmpty == false ? "\(u.admins!.joined(separator: ", ")) can change the channel and automatic updates." : "An admin of the server can change the channel and automatic updates."))
            }
        }
    }

    /// SERVER = DESKTOP = MOBILE: this app is not on the server's channel. Switching moves the server and the desktop app
    /// to this app's channel (an admin; the desktop app follows the server); or move this app: store, beta or the team's test.
    @ViewBuilder private func trackSection(_ t: TrackReport) -> some View {
        Section {
            Label(t.warning ?? "This app is not on the server's channel.", systemImage: "exclamationmark.triangle.fill")
                .foregroundStyle(Color.orange).font(.subheadline)
            ForEach(Array(t.actions.enumerated()), id: \.offset) { _, a in
                if a.kind == "switch", let c = a.channel {
                    Button(a.label) { Task { await ask(["channel": c], done: "Channel: \(ServerInfo.channelName(c)). The server and the desktop app follow it from the next check.") } }
                        .disabled(busy || store.offline || update?.admin != true)
                } else if let u = a.url, let url = URL(string: u) {
                    Button(a.label) { openURL(url) }
                }
            }
        } header: { Text("One track") } footer: {
            Text("Server, desktop app and phone app belong on the same channel. \(update?.admin == true ? "" : "Only an admin can switch the server and the desktop app. ")")
        }
    }

    private func waitLine(_ u: ServerUpdate) -> String {
        var s = u.working.map { $0 == 1 ? "1 task works" : "\($0) tasks work" } ?? "Waits for no task working"
        if let w = u.waitUntil { s += ", by \(Date(timeIntervalSince1970: w / 1000).formatted(date: .omitted, time: .shortened)) at the latest" }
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
            update = try await api.askServerUpdate(body)
            note = (true, done)
            // The answer has no version: keep the one we have, and read it all again once the request is picked up.
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            await load()
        } catch {
            note = (false, error.localizedDescription)
        }
    }
}
