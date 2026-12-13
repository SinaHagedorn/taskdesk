import CoreImage.CIFilterBuiltins
import SwiftUI

/// Settings › Environments, as the web's Settings › Environments and the spec's blocks (SettingsTree.Places): Map or List with Add
/// environment, in the list the server (one per Taskdesk network) and My devices, then Where new tasks run (Use my
/// computer for tasks and how many at once, with a paired computer; web/Mac.tsx `ComputerPlacement`), then the network
/// blocks (`NetworkSections`, NetworkView.swift): Taskdesk network with Add a phone / Add a computer, Connection (the
/// server, Your servers, Disconnect) and Shared links; in the demo Leave the demo. The Tailscale banner is on top. My devices shows each machine once: the person's devices on the server's own Taskdesk network (server/mesh.ts, docs/mesh.md; a one-time code to add one,
/// removing one) and the computers and SSH machines that run tasks (an admin adds an SSH machine, removes one and picks the default, as on the
/// web). A computer that is both is one row (DeviceGroups.swift). Android's DevicesScreen is the same page.
struct DevicesView: View {
    @EnvironmentObject var store: Store
    @State private var mesh: MeshPage?
    @State private var places: [PlaceItem]?
    @State private var removing: MeshDevice?
    @State private var error: String?
    @State private var busy = false
    @State private var addingPlace = false
    @State private var placeName = ""
    @State private var placeSSH = ""
    @State private var removingPlace: PlaceItem?
    @State private var checking = false
    /// Map (the default) or List, kept like the web's `taskdesk-environments-view`.
    @AppStorage("taskdesk-environments-view") private var viewMode = "map"
    /// Where new tasks run: the paired computer (GET /api/mac) and the person's placement switches (useMac, macTasks).
    @State private var mac: MacPage?
    @State private var personal: PersonalSettings?
    /// Pull to refresh: the network blocks load again too.
    @State private var reloadNetwork = 0
    private typealias P = SettingsTree.Places
    private var admin: Bool { !store.multiplayer || store.me?.admin == true }

    var body: some View {
        // An error shows at the top, while the rows that cause one sit further down: scroll up to it, or the tap looks
        // like it did nothing.
        ScrollViewReader { proxy in
            List {
                // Transition banner while the pairing is over Tailscale; remove with the Tailscale code (TAS-298).
                if store.pairing?.isDemo != true, let text = ServerInfo.tailscaleNotice(tailscale: store.pairing?.overTailscale == true) {
                    Section { TailscaleNote(text: text) }
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
                if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) }.id("top-error") }
                Section {
                    Picker(tr("Environments"), selection: $viewMode) {
                        Text(tr("Map")).tag("map")
                        Text(tr("List")).tag("list")
                    }.pickerStyle(.segmented)
                    if admin {
                        Button { placeName = ""; placeSSH = ""; addingPlace = true } label: { Label(tr(P.addEnvironment), systemImage: "plus") }
                    }
                }
                if viewMode == "list" {
                    serverSection
                    devicesSection
                } else {
                    mapSection
                }
                if let m = mac, m.paired != nil { placementSection(m) }
                NetworkSections(reload: reloadNetwork, onMesh: { mesh = $0 })
            }
            .onChange(of: error) { _, e in if e != nil { withAnimation { proxy.scrollTo("top-error", anchor: .top) } } }
        }
        .navigationTitle(tr("Environments"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { reloadNetwork += 1; await load() }
        .confirmationDialog(removing.map { tr("Remove {name}?", ["name": $0.name]) } ?? "", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), titleVisibility: .visible, presenting: removing) { d in
            Button(tr("Remove"), role: .destructive) { Task { await remove(d) } }
        } message: { _ in
            Text(tr("It can no longer reach this server until you add it again."))
        }
        .confirmationDialog(removingPlace.map { tr("Remove {name}?", ["name": $0.name]) } ?? "", isPresented: Binding(get: { removingPlace != nil }, set: { if !$0 { removingPlace = nil } }), titleVisibility: .visible, presenting: removingPlace) { p in
            Button(tr("Remove"), role: .destructive) { Task { await removePlace(p) } }
        } message: { _ in
            Text(tr("New tasks no longer run there. Add it again any time."))
        }
        .sheet(isPresented: $addingPlace) { addPlaceSheet }
    }

    /// The server (one per Taskdesk network), then My devices: every machine once, a computer that is both a device of the network and a
    /// place for tasks as one row (DeviceGroups.swift, web/devicegroups.cases.json).
    private var groups: (server: [PlaceItem], rows: [DeviceGroups.Row])? {
        places.map { DeviceGroups.group(places: $0, devices: mesh?.devices ?? []) }
    }

    /// The route the phone takes to the server, as the line between the two says: Taskdesk network, Tailscale or Internet.
    private var route: String {
        guard let p = store.pairing else { return "Internet" }
        if p.mesh != nil { return "Taskdesk network" }
        return EnvMap.routeOf(p.host) == "tailscale" ? "Tailscale" : "Internet"
    }

    @ViewBuilder private var mapSection: some View {
        Section {
            EnvMapView(places: places, admin: admin, route: route, onDefault: { p in Task { await makeDefault(p) } }, onRemove: { p in Task { await removePlace(p) } })
                .listRowInsets(EdgeInsets(top: 6, leading: 12, bottom: 6, trailing: 12))
        } footer: {
            Text(admin ? tr("Tap a machine for its details. An admin makes one the default for new tasks or removes one no task runs on.") : tr("An admin of the server adds machines and picks the default."))
        }
    }

    @ViewBuilder private var serverSection: some View {
        Section {
            if let g = groups {
                ForEach(g.server) { p in machineRow(place: p, device: nil, name: p.name) }
            } else {
                ProgressView()
            }
        } header: { Text(tr(P.server)) }
    }

    @ViewBuilder private var devicesSection: some View {
        Section {
            if let g = groups, mesh != nil {
                if g.rows.isEmpty {
                    Text(mesh?.on == true ? tr("No device yet. Add your computer or a phone.") : tr("The Taskdesk network is off on this server. Devices reach it through Tailscale."))
                        .foregroundStyle(.secondary).font(.subheadline)
                }
                ForEach(g.rows) { r in machineRow(place: r.place, device: r.device, name: r.name) }
                Button { Task { await checkAll() } } label: {
                    HStack { Label(tr("Check again"), systemImage: "arrow.clockwise"); Spacer(); if checking { ProgressView() } }
                }.disabled(checking)
            } else {
                ProgressView()
            }
        } header: { Text(tr(P.myDevices)) } footer: {
            Text(admin
                ? tr("Swipe left on a machine to make it the default for new tasks, or to remove it. Each device reaches only this server, never another person's devices.")
                : tr("An admin of the server adds machines and picks the default. Each device reaches only this server, never another person's devices."))
        }
    }

    /// One machine: the server, a device of the network, a computer or SSH machine that runs tasks, or a computer that is both.
    private func machineRow(place p: PlaceItem?, device d: MeshDevice?, name: String) -> some View {
        let own = p != nil && (p?.mac == true || p?.ssh != nil)
        let line: String? = d.map { state($0) } ?? (p?.status?.ok == false ? (p?.status?.error ?? tr("Not reachable")) : nil)
        let sub = [line, (p?.status?.ok == false ? nil : p?.subtitle).flatMap { $0.isEmpty ? nil : $0 }, p?.ssh.map { "ssh \($0)" }].compactMap { $0 }.joined(separator: " · ")
        return HStack {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(name)
                    if p?.default == true { Text(tr("New tasks")).font(.caption2.weight(.semibold)).foregroundStyle(.secondary) }
                    if own && p?.status?.ok != false { Text(tr("Runs agents")).font(.caption2.weight(.semibold)).foregroundStyle(.secondary) }
                }
                if !sub.isEmpty { Text(sub).font(.caption).foregroundStyle(p?.status?.ok == false ? Color.red : (d?.online == false ? Color.secondary : Color.green)) }
            }
            Spacer()
            if let n = p?.tasks, n > 0 { Text(n == 1 ? tr("1 task") : tr("{n} tasks", ["n": n])).font(.caption).foregroundStyle(.secondary) }
        }
        .swipeActions {
            if let p, canRemove(p) { Button(tr("Remove"), role: .destructive) { removingPlace = p } }
            if let d { Button(tr("Remove from the network"), role: .destructive) { removing = d } }
            if let p, canDefault(p) { Button(tr("Default")) { Task { await makeDefault(p) } }.tint(Palette.live) }
        }
        .contextMenu {
            if let p, canDefault(p) { Button(tr("Default for new tasks"), systemImage: "star") { Task { await makeDefault(p) } } }
            if let p, canRemove(p) { Button(tr("Remove"), systemImage: "trash", role: .destructive) { removingPlace = p } }
            if let d { Button(tr("Remove from the network"), systemImage: "trash", role: .destructive) { removing = d } }
        }
    }

    private func canDefault(_ p: PlaceItem) -> Bool { admin && !p.default && p.mac != true }
    private func canRemove(_ p: PlaceItem) -> Bool { admin && p.ssh != nil && (p.tasks ?? 0) == 0 }

    /// USE_MAC of web/Mac.tsx: the choice, its label and what it does.
    private static let useMacChoices: [(id: String, label: String, hint: String)] = [
        ("off", "Off", "New tasks always start on this server"), // i18n-ignore: translated where shown
        ("busy", "When the server is busy", "A new task or a message to an idle task goes to your computer while the server is busy (CPU over 80 % for 5 min, under 20 % of its memory free) and your computer has room (its CPU and memory under 80 %, fewer tasks there than your limit)"), // i18n-ignore: translated where shown
        ("prefer", "Prefer my computer", "New tasks and messages to idle tasks go to your computer whenever it has room"), // i18n-ignore: translated where shown
    ]

    /// Where new tasks run (web/Mac.tsx `ComputerPlacement`): not for a Windows PC (as the web), and only from a server
    /// that sends the switch.
    @ViewBuilder private func placementSection(_ m: MacPage) -> some View {
        let canUse = (m.macs ?? []).isEmpty || (m.macs ?? []).contains { ($0.platform ?? "mac") != "windows" }
        let mode = personal?.useMac ?? "off"
        if canUse, personal?.useMac != nil {
            Section {
                Picker(tr(P.useComputer), selection: Binding(get: { mode }, set: { v in Task { await setPersonal("useMac", v) } })) {
                    ForEach(Self.useMacChoices, id: \.id) { c in Text(tr(c.label)).tag(c.id) }
                }
                if mode != "off" {
                    let limit = personal?.macTasks
                    Toggle(tr("No limit"), isOn: Binding(get: { limit == nil }, set: { on in Task { await setPersonal("macTasks", on ? NSNull() as Any : 3 as Any) } }))
                        .tint(Palette.live)
                    if let n = limit {
                        Stepper(value: Binding(get: { n }, set: { v in Task { await setPersonal("macTasks", v) } }), in: 1 ... 999) {
                            LabeledContent(tr(P.tasksAtOnce), value: "\(n)") // i18n-ignore
                        }
                    } else {
                        LabeledContent(tr(P.tasksAtOnce), value: tr("No limit"))
                    }
                }
            } header: { Text(tr(P.whereNewTasks)) } footer: {
                if let c = Self.useMacChoices.first(where: { $0.id == mode }) {
                    Text(tr(c.hint) + ". " + tr("Bots, workflows, browser work and folders with work that is not pushed stay on this server.")) // i18n-ignore
                }
            }
        }
    }

    private func setPersonal(_ key: String, _ value: Any) async {
        guard let api = store.api else { return }
        do {
            personal = try await api.setPersonal(key, value)
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    private var addPlaceSheet: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(tr("Name"), text: $placeName, prompt: Text(tr("Build server"))).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField(tr("SSH host"), text: $placeSSH, prompt: Text(tr("my-server or user@host"))).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                } footer: {
                    Text(tr("A machine the server reaches with SSH (key login, an alias from its ~/.ssh/config or user@host), with an AI CLI installed and signed in. Taskdesk checks it right away."))
                }
                if let error { Section { Text(error).foregroundStyle(.red).font(.subheadline) } }
            }
            .navigationTitle(tr("Add a place"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(tr("Cancel")) { addingPlace = false } }
                ToolbarItem(placement: .confirmationAction) {
                    if busy { ProgressView() } else {
                        Button(tr("Add and check")) { Task { await addPlace() } }
                            .disabled(placeName.trimmingCharacters(in: .whitespaces).isEmpty || placeSSH.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
        }
        .presentationDetents([.medium])
    }

    private func state(_ d: MeshDevice) -> String {
        if d.online { return tr("Online") }
        if let s = d.lastSeen, let at = ISO8601DateFormatter().date(from: s) ?? { let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f.date(from: s) }() {
            return tr("Seen {when}", ["when": at.formatted(Date.RelativeFormatStyle(presentation: .named, locale: L10n.shared.locale))])
        }
        return tr("Offline")
    }

    private func load() async {
        async let a: Void = loadMesh()
        async let b: Void = loadPlaces()
        async let c: Void = loadPlacement()
        _ = await (a, b, c)
    }

    /// Where new tasks run: only from a server with a paired computer (a single computer runs its own tasks).
    private func loadPlacement() async {
        guard Host.isServer, let api = store.api else { return }
        mac = try? await api.mac()
        if mac?.paired != nil { personal = try? await api.personalSettings() }
    }

    private func loadMesh() async {
        guard let api = store.api else { return }
        do { mesh = try await api.mesh(); error = nil } catch { self.error = error.localizedDescription }
    }

    private func checkAll() async {
        checking = true
        defer { checking = false }
        async let a: Void = loadMesh()
        async let b: Void = checkPlaces()
        _ = await (a, b)
    }

    private func loadPlaces() async {
        guard let api = store.api else { return }
        if let p = try? await api.places() { places = p }
    }

    private func checkPlaces() async {
        guard let api = store.api else { return }
        checking = true
        defer { checking = false }
        if let p = try? await api.places(fresh: true) { places = p }
    }

    private func addPlace() async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            let p = try await api.addPlace(name: placeName.trimmingCharacters(in: .whitespaces), ssh: placeSSH.trimmingCharacters(in: .whitespaces))
            addingPlace = false
            await loadPlaces()
            error = p.status?.ok == false ? "\(p.name): \(p.status?.error ?? tr("not reachable"))" : nil
        } catch { self.error = error.localizedDescription }
    }

    private func removePlace(_ p: PlaceItem) async {
        guard let api = store.api else { return }
        do {
            try await api.removePlace(p.id)
            places?.removeAll { $0.id == p.id }
            error = nil
        } catch { self.error = error.localizedDescription }
        removingPlace = nil
        await loadPlaces()
    }

    private func makeDefault(_ p: PlaceItem) async {
        guard let api = store.api else { return }
        do {
            try await api.defaultPlace(p.id)
            error = nil
        } catch { self.error = error.localizedDescription }
        await loadPlaces()
    }

    private func remove(_ d: MeshDevice) async {
        guard let api = store.api else { return }
        do {
            try await api.meshRemove(d.id)
            mesh?.devices.removeAll { $0.id == d.id }
            await loadMesh()
        } catch { self.error = error.localizedDescription }
        removing = nil
    }
}

/// A QR code of a text (a join code), sharp at any size (draw it with `.interpolation(.none)`). Also the setup
/// checklist's computer code (OnboardingChecklist.swift).
enum QRImage {
    static func make(_ text: String) -> UIImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8)
        f.correctionLevel = "M"
        guard let out = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)), let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}
