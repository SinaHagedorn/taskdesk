import SwiftUI

/// The network blocks at the end of Settings › Environments (DevicesView), in the spec's blocks (SettingsTree.Places,
/// web/settings.cases.json): Taskdesk network (a one-time code to add a phone, a QR code its app scans, or a computer,
/// text to paste into the desktop app; server/mesh.ts, docs/mesh.md; only the person makes a code, agents get 403; the
/// code shows right below), Connection (the Taskdesk this phone is paired with: its address, how the app reaches it, and
/// Your servers: switch, add, remove; Servers.swift; Disconnect) and Shared links (local ports of the server shared only
/// on its network). In the demo only Leave the demo. Sections only: DevicesView's List holds them. Android's
/// `networkBlocks` (ui/ServerPage.kt) is the same.
struct NetworkSections: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    /// Goes up when the page is pulled to refresh: the blocks load again.
    var reload = 0
    /// The Taskdesk network as loaded here (a new device after a code): My devices above shows it too.
    var onMesh: (MeshPage) -> Void = { _ in }
    @State private var confirmDisconnect = false
    @State private var adding = false
    @State private var removing: SavedServer?
    /// The Taskdesk network (GET /api/mesh): on or off, and the devices (a new one ends the code below).
    @State private var mesh: MeshPage?
    @State private var join: (kind: String, code: String, expires: Date?)?
    /// How many devices the network had when the code was made: one more, and the code did its job.
    @State private var devicesAtJoin = 0
    @State private var error: String?
    @State private var busy = false
    @State private var copied = false
    /// Shared links (GET /api/mesh/shares): local ports of the server shared on its network; nil: not loaded.
    @State private var shares: [MeshShareItem]?
    private let timer = Timer.publish(every: 4, on: .main, in: .common).autoconnect()
    private typealias N = SettingsTree.Places

    // The page's modifiers sit on one section (the Taskdesk network's, there whenever the blocks are): on a Group they
    // would run once per section.
    var body: some View {
        if store.pairing?.isDemo == true {
            Section {
                Text(tr("The demo: sample tasks, nothing runs."))
                Button(tr("Leave the demo"), role: .destructive) { store.unpair(); dismiss() }
            } header: { Text(tr("Demo")) } footer: {
                Text(tr("To use your own Taskdesk, leave the demo and connect to it: open Settings › Environments › Taskdesk network › Add a phone in Taskdesk on your computer and scan the code."))
            }
        } else {
            networkSection
                .confirmationDialog(Host.isServer ? tr("Disconnect from the server?") : tr("Disconnect from Taskdesk?"), isPresented: $confirmDisconnect, titleVisibility: .visible) {
                    Button(tr("Disconnect"), role: .destructive) {
                        // Another saved server takes over and this page shows it; the last one leads to the pairing screen.
                        let last = store.servers.count <= 1
                        store.unpair()
                        if last { dismiss() }
                    }
                    Button(tr("Cancel"), role: .cancel) {}
                } message: {
                    Text(Host.isServer ? tr("Your tasks stay on the server. Connect this {device} again, or to another server, any time.", ["device": Device.name]) : tr("Your tasks stay in Taskdesk. Connect this {device} again, or to another server, any time.", ["device": Device.name]))
                }
                .sheet(isPresented: $adding) {
                    NavigationStack { PairView(onClose: { adding = false }) }.environmentObject(store)
                }
                // Another server became current: what the blocks show is read again from it.
                .task(id: store.pairing?.id) {
                    mesh = nil; shares = nil; join = nil; error = nil
                    await load()
                }
                .onChange(of: reload) { _, _ in Task { await load() } }
                // A new device ends the code once it joined.
                .onReceive(timer) { _ in if join != nil { Task { await loadMesh() } } }
                .onChange(of: mesh?.devices.count ?? 0) { _, n in if join != nil, n > devicesAtJoin { join = nil; copied = false } }
            // The code (or an error) right below Add a phone / Add a computer, where the tap was.
            if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) } }
            if let join { joinSection(join) }
            serverSection
            serversSection
            Section {
                Button(role: .destructive) { confirmDisconnect = true } label: {
                    Label(Host.isServer ? tr("Disconnect from the server") : tr("Disconnect from Taskdesk"), systemImage: "rectangle.portrait.and.arrow.right")
                }
            } footer: {
                Text(store.servers.count > 1
                    ? (Host.isServer ? tr("This {device} forgets the server and switches to the next saved one.", ["device": Device.name]) : tr("This {device} forgets this Taskdesk and switches to the next saved server.", ["device": Device.name]))
                    : (Host.isServer ? tr("This {device} forgets the server. Connect it again, or to another server, any time.", ["device": Device.name]) : tr("This {device} forgets Taskdesk. Connect it again, or to another server, any time.", ["device": Device.name])))
            }
            sharesSection
        }
    }

    /// Connection: the address first, then how the app reaches it.
    @ViewBuilder private var serverSection: some View {
        if let p = store.pairing {
            Section {
                LabeledContent(tr(N.address), value: p.mesh?.controlHost ?? "\(p.host):\(p.port)")
                LabeledContent(tr("Connected via"), value: ServerInfo.connectionWord(mesh: p.mesh != nil))
                LabeledContent(tr("Status"), value: store.offline ? tr("Offline (view only)") : tr("Connected"))
            } header: { Text(tr(N.connection)) } footer: {
                Text(p.mesh != nil
                    ? (Host.isServer ? tr("The app reaches the server over the Taskdesk network, through its own connection in the app. Nothing else to keep on.") : tr("The app reaches Taskdesk over the Taskdesk network, through its own connection in the app. Nothing else to keep on."))
                    : (Host.isServer ? tr("The app reaches the server over Tailscale. Keep Tailscale on, on this {device} and where Taskdesk runs.", ["device": Device.name]) : tr("The app reaches Taskdesk over Tailscale. Keep Tailscale on, on this {device} and where Taskdesk runs.", ["device": Device.name])))
            }
        }
    }

    /// The saved servers: tap one to switch to it, swipe to remove it, Add server to pair another one. The current one
    /// has the checkmark. The names come from Servers.labels (the host when there is none).
    @ViewBuilder private var serversSection: some View {
        let list = store.servers
        let labels = Servers.labels(list)
        let current = store.pairing?.id
        Section {
            ForEach(Array(list.enumerated()), id: \.element.id) { i, s in
                Button {
                    if s.id != current { Haptics.selection(); store.switchServer(s.id) }
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(labels[i]).foregroundStyle(Palette.ink)
                            Text(ServerInfo.connectionWord(mesh: s.mesh != nil))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if s.id == current { Image(systemName: "checkmark").foregroundStyle(Palette.live).accessibilityLabel(tr("Current server")) }
                    }
                }
                .swipeActions(edge: .trailing) {
                    Button(role: .destructive) { removing = s } label: { Label(tr("Remove"), systemImage: "trash") }
                }
            }
            Button { adding = true } label: { Label(tr("Add server"), systemImage: "plus") }
        } header: { Text(tr(N.yourServers)) } footer: {
            Text(tr("Tap a server to switch to it. Notifications come from every saved server."))
        }
        // On the section, not the page: the page has its own dialog (Disconnect).
        .confirmationDialog(tr("Remove this server?"), isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible, presenting: removing) { s in
            Button(tr("Remove"), role: .destructive) { store.removeServer(s.id); removing = nil }
            Button(tr("Cancel"), role: .cancel) { removing = nil }
        } message: { s in
            Text(tr("This {device} forgets {server}. Your tasks stay there; add it again any time.", ["device": Device.name, "server": label(of: s)]))
        }
    }

    private func label(of s: SavedServer) -> String {
        guard let i = store.servers.firstIndex(where: { $0.id == s.id }) else { return s.name.isEmpty ? s.host : s.name }
        return Servers.labels(store.servers)[i]
    }

    /// Taskdesk network: a one-time code for a phone (QR code) or a computer (pasted into the desktop app), as the web's.
    @ViewBuilder private var networkSection: some View {
        Section {
            if let m = mesh {
                if m.on {
                    Button { Task { await add("phone") } } label: { Label(tr(N.addPhone), systemImage: "iphone") }.disabled(busy)
                    Button { Task { await add("desktop") } } label: { Label(tr(N.addComputer), systemImage: "laptopcomputer") }.disabled(busy)
                } else {
                    Text(tr("The Taskdesk network is off on this server. Devices reach it through Tailscale.")).foregroundStyle(.secondary).font(.subheadline)
                }
            } else {
                ProgressView()
            }
        } header: { Text(tr(N.network)) }
    }

    /// Shared links: local ports of the server shared only on its network (an agent's share_port, a preview), as on
    /// the web (web/Network.tsx): Open (in the app's preview, NetLinks), Copy link, Stop.
    @ViewBuilder private var sharesSection: some View {
        Section {
            if let shares {
                if shares.isEmpty { Text(tr("No shared links open.")).foregroundStyle(.secondary) }
                ForEach(shares) { s in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(s.label)
                        Text(s.people.isEmpty ? tr("Port {port} · Only you", ["port": s.port]) : tr("Port {port} · {people}", ["port": s.port, "people": s.people.joined(separator: ", ")]))
                            .font(.caption).foregroundStyle(.secondary)
                        HStack(spacing: 16) {
                            Button(tr("Open")) { if let u = URL(string: s.link) { openURL(u) } }
                            Button(tr("Copy link")) { UIPasteboard.general.string = s.link }
                            Button(tr("Stop"), role: .destructive) { Task { await stopShare(s) } }
                        }
                        .buttonStyle(.borderless).font(.subheadline)
                    }
                }
            } else {
                ProgressView()
            }
        } header: { Text(tr(N.sharedLinks)) } footer: {
            Text(tr("Local ports shared only on this server's network. They do not work outside the network."))
        }
    }

    private func joinSection(_ j: (kind: String, code: String, expires: Date?)) -> some View {
        Section {
            if j.kind == "phone" {
                if let img = qr(j.code) {
                    Image(uiImage: img).interpolation(.none).resizable().scaledToFit().frame(maxWidth: 240).frame(maxWidth: .infinity)
                }
            } else {
                Text(j.code).font(.caption.monospaced()).textSelection(.enabled).lineLimit(4)
                Button(copied ? tr("Copied") : tr("Copy the code"), systemImage: copied ? "checkmark" : "doc.on.doc") {
                    UIPasteboard.general.setItems([[UIPasteboard.typeAutomatic: j.code]], options: [.expirationDate: j.expires ?? Date().addingTimeInterval(1800), .localOnly: false])
                    copied = true
                }
                ShareLink(item: j.code) { Label(tr("Send it to the computer"), systemImage: "square.and.arrow.up") }
            }
            Button(tr("Done"), role: .cancel) { join = nil; copied = false }
        } header: {
            Text(j.kind == "phone" ? tr("Scan it with the other phone's Taskdesk app") : tr("Paste it into the desktop app on the computer"))
        } footer: {
            Text(joinFooter(j))
        }
    }

    /// Under the invite link: how long it holds, keep it private, and where it goes on a computer.
    private func joinFooter(_ j: (kind: String, code: String, expires: Date?)) -> String {
        var parts: [String] = []
        if let e = j.expires {
            let time: String = e.formatted(Date.FormatStyle(date: .omitted, time: .shortened).locale(L10n.shared.locale))
            parts.append(tr("Valid once, until {time}.", ["time": time]))
        } else {
            parts.append(tr("Valid once."))
        }
        parts.append(tr("Keep it private: whoever uses it acts as you."))
        if j.kind != "phone" { parts.append(tr("On the computer: the desktop app's start page, or its menu File › Server › Add Server…")) }
        return parts.joined(separator: " ")
    }

    private func qr(_ text: String) -> UIImage? { QRImage.make(text) }

    private func load() async {
        guard store.pairing?.isDemo != true else { return }
        async let a: Void = loadMesh()
        async let b: Void = loadShares()
        _ = await (a, b)
    }

    private func loadMesh() async {
        guard let api = store.api else { return }
        do {
            let m = try await api.mesh()
            mesh = m; error = nil
            onMesh(m)
        } catch { self.error = error.localizedDescription }
    }

    private func loadShares() async {
        guard let api = store.api else { return }
        if let r = try? await api.meshShares() { shares = r } else if shares == nil { shares = [] }
    }

    private func stopShare(_ s: MeshShareItem) async {
        guard let api = store.api else { return }
        do {
            try await api.stopMeshShare(s.id)
            shares?.removeAll { $0.id == s.id }
            error = nil
        } catch { self.error = error.localizedDescription }
        await loadShares()
    }

    private func add(_ kind: String) async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            let r = try await api.meshJoin(kind)
            let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            join = (kind, r.code, f.date(from: r.expires) ?? ISO8601DateFormatter().date(from: r.expires))
            copied = false
            devicesAtJoin = mesh?.devices.count ?? 0
            error = nil
        } catch { self.error = error.localizedDescription }
    }

}
