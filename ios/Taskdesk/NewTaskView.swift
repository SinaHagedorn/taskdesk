import SwiftUI

struct NewTaskView: View {
    let onCreated: (String) -> Void
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var prompt = ""
    @State private var folders: [Folder] = []
    /// "auto": Taskdesk picks the folder from the task, or makes a new one. The default for every new task.
    @State private var cwd = "auto"
    @State private var place = ""
    /// Incognito: the agent runs in an empty box and knows nothing of the person. No folder, no place.
    @State private var incognito = false
    @State private var error: String?
    @FocusState private var focused: Bool
    // Held, not observed (see TaskDetailView): only the voice row below observes them.
    @State private var dictation = Dictation()
    @State private var voice = VoiceNote()
    @StateObject private var files = AttachmentDraft()
    /// Voice tasks whose start failed: their recordings wait here to be sent again.
    @ObservedObject private var voiceOutbox = VoiceOutbox.shared

    var body: some View {
        NavigationStack {
            Form {
                if store.offline { Section { OfflineNote() }.listRowBackground(Color.clear).listRowInsets(EdgeInsets()) }
                Section("Task") {
                    TextField("What should the agent do?", text: $prompt, axis: .vertical)
                        .lineLimit(4 ... 12).focused($focused)
                        .pastesFiles(into: files, api: store.api, focused: focused)
                    // As in the reply box: tap the mic to speak the task, then ↑ starts it with the voice message at
                    // once (Taskdesk transcribes it); the I-beam puts the text into the box instead.
                    VoiceObserving(voice: voice, dictation: dictation) {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .center, spacing: 8) {
                            if voice.phase == .idle {
                                AttachButton(files: files, api: store.api).composerSlot()
                                DictationStatus(dictation: dictation, quietWhileRecording: true)
                                Spacer()
                            } else {
                                VoiceRecordingBar(voice: voice, dictation: dictation, edit: editVoice)
                            }
                            if dictation.busy && voice.phase == .idle {
                                ProgressView().frame(width: 34, height: 34)
                            } else if store.me?.micShown != false {
                                VoiceMicButton(voice: voice, dictation: dictation, prepare: { focused = false; dictation.prefix = prompt },
                                               send: sendVoice, stop: editVoice)
                                .composerSlot()
                            }
                        }
                        .animation(.easeOut(duration: 0.18), value: voice.phase)
                    }
                    }
                    if !files.isEmpty { AttachmentChips(files: files) }
                }
                if !voiceOutbox.unsentNewTasks.isEmpty {
                    Section {
                        ForEach(voiceOutbox.unsentNewTasks) { it in unsentRow(it) }
                    } header: { Text("Not started") } footer: {
                        Text("These voice tasks could not start. The recordings are kept on this \(Device.name) until you send or delete them.")
                    }
                }
                if store.me?.incognito == true {
                    Section {
                        Toggle(isOn: $incognito) { Label("Incognito", systemImage: "eyeglasses") }
                            .tint(Palette.live) // the global tint (ink) is near white in dark mode: the white knob would vanish
                    } footer: {
                        Text(incognito ? "The agent runs in an empty box. It knows nothing of you, your files, memory or connectors, and nothing of the server." : "An agent that knows nothing of you.")
                    }
                }
                if !incognito {
                Section {
                    Picker("Folder", selection: $cwd) {
                        Text("Automatic").tag("auto")
                        ForEach(folders, id: \.path) { f in
                            Text((f.path as NSString).lastPathComponent + (f.recent ? "" : " ·")).tag(f.path)
                        }
                    }
                    .pickerStyle(.navigationLink)
                    if !cwd.isEmpty && cwd != "auto" { Text(cwd).font(.caption).foregroundStyle(.secondary) }
                } footer: {
                    if cwd == "auto" { Text("Taskdesk picks the folder from the task, or makes a new one.") }
                }
                }
                if store.places.count > 1 && !incognito {
                    Section {
                        Picker("Runs on", selection: $place) {
                            ForEach(store.places) { p in
                                VStack(alignment: .leading) {
                                    Text(p.name)
                                    Text(p.subtitle).font(.caption).foregroundStyle(.secondary)
                                }.tag(p.id)
                            }
                        }
                        .pickerStyle(.navigationLink)
                    } header: { Text("Place") } footer: {
                        Text("Every place has the same account, connectors and logins.")
                    }
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle("New task")
            .scrollDismissesKeyboard(.interactively)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Start") { create() }
                        .disabled(prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || cwd.isEmpty || store.offline)
                }
            }
            // A share that came while New task is open already.
            .onChange(of: store.shared) { _, _ in takeShared() }
            .task {
                if let d = store.newTaskDraft, prompt.isEmpty { prompt = d; store.newTaskDraft = nil }
                takeShared()
                #if DEBUG
                // `-demoNewVoice holding|locked`: the voice states on this screen for screenshots (no microphone in the simulator).
                if let v = UserDefaults.standard.string(forKey: "demoNewVoice") {
                    voice.begin()
                    voice.started = Date().addingTimeInterval(-5)
                    for i in 0 ..< 80 { voice.push(Float(0.2 + 0.6 * abs(sin(Double(i) * 0.41)))) }
                    dictation.state = .recording
                    if v == "locked" { voice.phase = .locked }
                    return
                }
                #endif
                focused = true
                guard let api = store.api else { return }
                do {
                    folders = try await api.folders()
                } catch { self.error = error.localizedDescription }
                await store.loadPlaces()
                if place.isEmpty { place = store.places.first { $0.default }?.id ?? store.places.first?.id ?? "" }
            }
        }
    }

    /// What another app shared: its text goes into the box (after what is there), its files are attached and uploaded.
    private func takeShared() {
        guard let s = store.shared else { return }
        store.shared = nil
        if !s.text.isEmpty { prompt = prompt.isEmpty ? s.text : prompt + "\n\n" + s.text }
        if !s.files.isEmpty {
            files.addFiles(s.files, api: store.api)
            for f in s.files { try? FileManager.default.removeItem(at: f) }
        }
    }

    /// "Edit as text" in the recording bar: the speech becomes text in the box; Start starts the task.
    private func editVoice() {
        withAnimation { voice.reset() }
        Task { prompt = dictation.boxText(await dictation.finish(api: store.api)) }
    }

    /// Send in the recording bar: the task starts at once with the voice message (and the typed text, if any); nobody
    /// waits for the transcript. Only silence: nothing starts, the box keeps its text.
    private func sendVoice() {
        withAnimation { voice.reset() }
        guard let file = dictation.finishRecording() else { return }
        create(voice: file)
    }

    /// A voice task that did not start: Send tries it again (same task id, so it never starts twice), Delete drops it.
    private func unsentRow(_ it: VoiceOutbox.Item) -> some View {
        HStack(spacing: 10) {
            Image(systemName: "waveform").font(.system(size: 12, weight: .bold)).foregroundStyle(Palette.info)
                .frame(width: 26, height: 26).background(Palette.info.opacity(0.14), in: Circle())
            VStack(alignment: .leading, spacing: 2) {
                Text(it.typed.isEmpty ? "Voice message · \(VoiceBubble.clock(it.seconds))" : it.typed).lineLimit(1)
                Text(it.failed ?? "").font(.caption).foregroundStyle(.secondary).lineLimit(2)
            }
            Spacer()
            Button("Delete") { withAnimation { voiceOutbox.discard(it.id) } }.buttonStyle(.borderless).foregroundStyle(Palette.inkMuted)
            Button("Send") {
                guard let n = it.newTask else { return }
                store.add(pendingTask(id: it.taskId, text: it.typed, voice: true, cwd: n.cwd, place: n.place ?? "", incognito: n.incognito))
                voiceOutbox.retry(it.id, store: store)
                dismiss()
                onCreated(it.taskId)
            }
            .buttonStyle(.borderless).fontWeight(.semibold).disabled(store.offline)
        }
    }

    /// The task as the list shows it until Taskdesk has it.
    private func pendingTask(id: String, text: String, voice: Bool, cwd: String, place: String, incognito: Bool) -> TaskItem {
        let now = Date().timeIntervalSince1970 * 1000
        let first = text.split(separator: "\n", maxSplits: 1).first.map(String.init) ?? ""
        // The server's title for a voice task until its transcript is in (routes/tasks.ts VOICE_TITLE).
        let title = first.count > 80 ? String(first.prefix(77)) + "…" : (first.isEmpty ? (voice ? "Voice message" : "New task") : first)
        return TaskItem(id: id, title: title, prompt: text, cwd: cwd == "auto" || incognito ? "~" : cwd, status: "working", busy: true, pending: nil, updatedAt: now, createdAt: now, place: place.isEmpty || incognito ? nil : place, owner: store.me?.person, incognito: incognito ? true : nil)
    }

    /// Instant: the task shows and opens at once; uploads still running and the create call go on in the background
    /// (the app picks the task id, like web/NewSession.tsx). A failure takes it out again and brings the text back.
    /// `voice`: a recording (Dictation.finishRecording) that goes with the task; VoiceOutbox sends it, and keeps it when
    /// the task cannot start.
    private func create(voice file: URL? = nil) {
        let text = prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        let id = String(format: "%08x", UInt32.random(in: .min ... .max))
        let t = pendingTask(id: id, text: text, voice: file != nil, cwd: cwd, place: place, incognito: incognito)
        let files = self.files
        let cwd = self.cwd, place = self.place, incognito = self.incognito
        if let file {
            let st = store
            store.add(t)
            dismiss()
            onCreated(id)
            Task {
                let full = await files.composeWhenReady(text)
                VoiceOutbox.shared.send(taskId: id, file: file, typed: full, newTask: .init(cwd: cwd, place: place.isEmpty ? nil : place, incognito: incognito), store: st)
            }
            return
        }
        guard let api = store.api else { return }
        store.add(t)
        dismiss()
        onCreated(id)
        Task {
            do {
                let full = await files.composeWhenReady(text)
                _ = try await api.newTask(prompt: full, cwd: incognito ? "" : cwd, place: place.isEmpty ? nil : place, id: id, incognito: incognito)
                _ = await store.refresh()
            } catch {
                store.drop(id)
                store.newTaskDraft = text
                store.failure = "The task did not start: \(error.localizedDescription)"
            }
        }
    }
}

struct SettingsView: View {
    @EnvironmentObject var store: Store
    @ObservedObject private var push = Push.shared
    /// Usage limits across Claude accounts and other providers (it lived in the list's toolbar; it is looked at rarely).
    @State private var showUsage = false
    @AppStorage(Store.autoNextKey) private var autoNext = false
    @AppStorage(Store.chatFullscreenKey) private var chatFullscreen = false
    @AppStorage(LinkOpening.key) private var linksInApp = false
    /// Settings › Behavior (every switch of how Taskdesk acts, on one page). `-demoBehavior 1` opens it (screenshots).
    @State private var showBehavior = UserDefaults.standard.bool(forKey: "demoBehavior")
    /// Settings › Notifications (the main switch and one switch per kind). `-demoNotifications 1` opens it (screenshots).
    @State private var showNotifications = UserDefaults.standard.bool(forKey: "demoNotifications")
    /// Server mode: the Mac's state for the Your Mac row (the page itself is MacView).
    @State private var mac: MacPage?
    /// The server's updates, for the Server row's short state (ServerInfo.summary).
    @State private var serverUpdate: ServerUpdate?
    /// SERVER = DESKTOP = MOBILE: set when this app is not on the server's channel (server/track.ts).
    @State private var track: TrackReport?
    @Environment(\.dismiss) private var dismiss

    /// In the Settings tab of the list (its own stack is the list's): a large title and no Done.
    var inTab = false

    var body: some View {
        if inTab { content } else { NavigationStack { content } }
    }

    private var content: some View {
            Form {
                // The same groups as the web's Settings: App, AI, Access, Devices, then this phone's connection.
                Section {
                    Button { showBehavior = true } label: {
                        HStack {
                            Label("Behavior", systemImage: "slider.horizontal.3")
                            Spacer()
                            Text(behaviorSummary).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                        }
                    }
                    .foregroundStyle(Palette.ink)
                    Button { showNotifications = true } label: {
                        HStack {
                            Label("Notifications", systemImage: "bell.badge")
                            Spacer()
                            Text(notificationSummary).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                        }
                    }
                    .foregroundStyle(Palette.ink)
                } header: { Text("App") } footer: {
                    Text("How Taskdesk acts for you (cards, the list, voice, links), and which notifications reach this \(Device.name).")
                }
                // Settings › Care, as on the web: updates, repairs, the nightly care run, bug reports and what failed lately.
                if store.pairing != nil, store.pairing?.isDemo != true {
                    Section {
                        NavigationLink { CareView() } label: { Label("Care", systemImage: "stethoscope") }
                    } footer: {
                        Text("How Taskdesk keeps itself healthy: updates, repairs at once, the nightly care run, bug reports and what failed lately.")
                    }
                } else if store.pairing != nil {
                    BugReportsSection()
                }
                Section {
                    Button { showUsage = true } label: {
                        HStack {
                            Label("Usage", systemImage: "gauge.with.dots.needle.50percent")
                            Spacer()
                            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                        }
                    }
                    .foregroundStyle(Palette.ink)
                } header: { Text("AI") } footer: {
                    Text("Your AI accounts and providers: how much of each limit is used, and what the work cost.")
                }
                if store.multiplayer || store.showProtected {
                Section {
                    if store.multiplayer {
                        NavigationLink { LoginsView() } label: {
                            HStack {
                                Label("Connectors", systemImage: "point.3.connected.trianglepath.dotted")
                                Spacer()
                                if store.brokenLogins > 0 { Text("\(store.brokenLogins) need you").font(.caption.weight(.semibold)).foregroundStyle(.red) }
                            }
                        }
                    }
                    if store.showProtected {
                        NavigationLink { VaultView() } label: { Label("Protected", systemImage: "lock.shield") }
                    }
                } header: { Text("Access") } footer: {
                    Text(store.multiplayer
                        ? "Connectors: everything your agents use on the server (mail, payments, code), by how it signs in. Fix a login or replace a key here." + (store.showProtected ? " Protected: your private accounts. Nothing reaches them without your \(Biometry.name)." : "")
                        : store.showProtected ? "Protected: your private accounts. Nothing reaches them without your \(Biometry.name)." : "")
                }
                }
                Section {
                    // Only with a paired computer: pairing starts on the computer, and without one this row has nothing to do.
                    if Host.isServer, let m = mac, m.paired != nil {
                        NavigationLink { MacView() } label: {
                            HStack {
                                Label("Your computer", systemImage: "laptopcomputer")
                                Spacer()
                                Text(m.online == true ? "Connected" : "Offline").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    NavigationLink { DevicesView() } label: { Label("Places", systemImage: "desktopcomputer.and.iphone") }
                } header: { Text("Devices") } footer: {
                    Text("Your computer: Run on my computer without asking and the Computer guard. Places: where agents run, and your computers and phones on the Taskdesk network.")
                }
                if store.pairing?.isDemo == true {
                    Section {
                        Text("The demo: sample tasks, nothing runs.")
                        Button("Leave the demo", role: .destructive) { store.unpair(); dismiss() }
                    } header: { Text("Demo") } footer: {
                        Text("To use your own Taskdesk, leave the demo and connect to it: press ⇧I in Taskdesk on your computer and scan the code.")
                    }
                } else if store.pairing != nil {
                    // One row for the server (or the computer) this phone is connected to: ServerView has the connection,
                    // the version, updates and Disconnect (Android's ServerPage is the same page).
                    Section {
                        NavigationLink { ServerView() } label: {
                            HStack {
                                Label(Host.isServer ? "Server" : "Taskdesk", systemImage: "server.rack")
                                Spacer()
                                if track?.mismatch == true {
                                    Text("Not on the server's channel").font(.caption).foregroundStyle(Color.orange).lineLimit(1)
                                } else {
                                    Text(ServerInfo.summary(offline: store.offline, update: serverUpdate, behind: serverUpdate?.version?.behind))
                                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                }
                            }
                        }
                    } header: { Text("Server") } footer: {
                        Text("The \(Host.isServer ? "server" : "Taskdesk") this \(Device.name) is connected to: how it is reached, its version and updates. Disconnect there, also to switch to another server.")
                    }
                }
                // The privacy policy, always reachable in the app (as Android's Settings, ui/Privacy.kt).
                Section {
                    Link(destination: Privacy.url) { Label("Privacy policy", systemImage: "hand.raised") }
                }
            }
            .navigationTitle("Settings")
            .task { await push.refreshPermission() }
            .task { if Host.isServer, let api = store.api { mac = try? await api.mac() } }
            .task { if Host.isServer, store.pairing?.isDemo != true, let api = store.api { serverUpdate = try? await api.serverUpdate() } }
            .task { if store.pairing?.isDemo != true, let api = store.api { track = try? await api.track() } }
            .sheet(isPresented: $showUsage) { UsageView() }
            .navigationDestination(isPresented: $showBehavior) { BehaviorView() }
            .navigationDestination(isPresented: $showNotifications) { NotificationsView() }
            .navigationBarTitleDisplayMode(inTab ? .large : .inline)
            .toolbar { if !inTab { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } } }
    }

    /// The Behavior row's hint: what differs from the defaults, else "Default".
    private var behaviorSummary: String {
        var on: [String] = []
        if autoNext { on.append("Next task") }
        if store.me?.workingChip == true { on.append("Working chip") }
        if store.me?.voice == false { on.append("Voice off") }
        if linksInApp { on.append("Links in app") }
        return on.isEmpty ? "Default" : on.joined(separator: " · ")
    }

    /// The Notifications row's hint: off, a problem, or how many kinds are off.
    private var notificationSummary: String {
        if push.permission == .denied { return "Off in iOS Settings" }
        if !push.enabled { return "Off" }
        if push.buildHasNoPush { return "Not in this build" }
        let off = Push.kinds.filter { push.off.contains($0.id) }.count
        return off == 0 ? "All" : "\(Push.kinds.count - off) of \(Push.kinds.count)"
    }
}

/// Settings › Notifications: this phone's main switch and one switch per kind (they made the Settings list long).
struct NotificationsView: View {
    @ObservedObject private var push = Push.shared
    @State private var testResult: String?

    var body: some View {
        Form {
            Section {
                Toggle("Notifications", isOn: Binding(get: { push.enabled && push.permission != .denied }, set: { on in
                    if on && push.permission == .denied {
                        if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
                    } else {
                        testResult = nil
                        Task { await push.setEnabled(on) }
                    }
                }))
                .tint(Palette.live) // the global tint (ink) is near white in dark mode: the white knob would vanish
                if let problem = pushProblem { LabeledContent("Status", value: problem) }
                if push.permission == .denied {
                    Button("Open iOS Settings") { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }
                } else if push.enabled && !push.buildHasNoPush {
                    Button("Send a test notification") { Task { testResult = await push.test() } }
                }
            } footer: {
                Text(testResult ?? (push.buildHasNoPush
                    ? "This build of the app has no push notifications (it was built without a paid Apple developer team). Everything else works: open the app to see what needs you. For push, build it with a paid team and give Taskdesk an Apple push key (docs/iphone.md)."
                    : push.serverReady == false && push.enabled
                    ? "Taskdesk cannot reach this phone: it has no Apple push key for this app and its push relay is off or not reachable. Its admin adds a key with scripts/push-key.sh or leaves TASKDESK_PUSH_RELAY on (docs/iphone.md). Open the app to see what needs you."
                    : push.enabled ? "A tap opens the task or the request." : "Off: Taskdesk sends this \(Device.name) no notifications. Requests for your computer and protected accounts still wait in the app."))
            }
            if push.enabled && push.permission != .denied && !push.buildHasNoPush {
                Section {
                    ForEach(Push.kinds) { k in
                        Toggle(isOn: Binding(get: { !push.off.contains(k.id) }, set: { on in Task { await push.setKind(k.id, on: on) } })) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(k.title)
                                Text(k.detail).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        .tint(Palette.live)
                    }
                } header: { Text("What reaches this \(Device.name)") } footer: {
                    Text("Each kind on its own, for this \(Device.name) only. What you turn off still waits in the app.")
                }
            }
        }
        .navigationTitle("Notifications")
        .navigationBarTitleDisplayMode(.inline)
        .task { await push.refreshPermission() }
    }

    /// Only what needs saying next to the switch (nil: all fine).
    private var pushProblem: String? {
        switch push.permission {
        case .denied: return "Off in iOS Settings"
        case .notDetermined: return push.enabled ? "Not asked yet" : nil
        default:
            if !push.enabled { return nil }
            if push.buildHasNoPush { return "Not in this build" }
            if let p = push.problem { return "No push: \(p)" }
            if push.serverReady == false { return "Taskdesk has no push key" }
            return nil
        }
    }
}

/// Settings › Behavior: every switch of how Taskdesk acts, on one page (they used to fill the Settings list).
struct BehaviorView: View {
    @EnvironmentObject var store: Store
    @ObservedObject private var liveText = LiveText.shared
    @AppStorage(Store.autoNextKey) private var autoNext = false
    @AppStorage(Store.chatFullscreenKey) private var chatFullscreen = false
    @AppStorage(LinkOpening.key) private var linksInApp = false
    @AppStorage(QuickLink.key) private var quickLink = QuickLink.fallback
    @State private var chipError: String?
    @State private var voiceError: String?

    var body: some View {
        Form {
            Section {
                Toggle("Open the next task after a decision", isOn: $autoNext)
                    .tint(Palette.live)
            } header: { Text("After a decision") } footer: {
                Text("Off (default): after an answer, Archive or a reminder the chat stays open, and the note has a Next button. On: the next task that needs you opens by itself. This device only.")
            }
            Section {
                Toggle("Chat full width by default", isOn: $chatFullscreen)
                    .tint(Palette.live)
            } header: { Text("Wide screen") } footer: {
                Text("On a wide screen (the Duo opened or turned, an iPad) a task opens with the chat over the full width and the list hidden. The button at the top left of the chat shows the list again. Off (default): list and chat side by side. This device only.")
            }
            if store.me != nil {
                Section {
                    Toggle("Working as its own chip", isOn: Binding(get: { store.me?.workingChip == true }, set: { on in Task { await setWorkingChip(on: on) } }))
                        .tint(Palette.live)
                } header: { Text("List") } footer: {
                    Text(chipError ?? "On: the list has the chips Needs you and Working. Off (default): one chip, Active, with Working below Needs you. Your own setting, on all your devices.")
                }
                Section {
                    Toggle("Voice input", isOn: Binding(get: { store.me?.voice != false }, set: { on in Task { await setVoice(on: on) } }))
                        .tint(Palette.live)
                    if store.me?.voice != false {
                        Picker("Live text", selection: $liveText.language) { ForEach(LiveText.languages, id: \.id) { Text($0.name).tag($0.id) } }
                    }
                } header: { Text("Voice") } footer: {
                    Text(voiceError ?? "The mic in the reply box and in New task, ⌃⌥R and hold fn in the desktop app. Off when you dictate with another tool, e.g. Wispr Flow or the keyboard's own mic. Your own setting, on all your devices. Live text: while you speak, this \(Device.name) shows a quick preview in this language; the final text from \(Host.name) replaces it.")
                }
            }
            if store.me != nil { BugOffersSection() }
            Section {
                Picker("Open links", selection: $linksInApp) {
                    Text("In your browser").tag(false)
                    Text("In the app").tag(true)
                }
            } header: { Text("Links") } footer: {
                Text("Links on cards and in messages. In your browser (default): they open in your default browser, e.g. Safari or Chrome. In the app: they open above the chat, with an X at the top to close them again. Hold a link on a card to open it the other way once. This device only.")
            }
            Section {
                TextField("https://…", text: $quickLink).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            } header: { Text("Quick link") } footer: {
                Text("A page one tap away in the list (the building icon), e.g. your intranet. It opens here in the app, not in the server browser. Empty: no button.")
            }
        }
        .navigationTitle("Behavior")
        .navigationBarTitleDisplayMode(.inline)
    }

    /// Instant like setWorkingChip.
    private func setVoice(on: Bool) async {
        guard let api = store.api, store.me != nil else { return }
        let before = store.me?.voice
        store.me?.voice = on
        voiceError = nil
        do {
            store.me?.voice = try await api.setVoice(on: on)
        } catch {
            store.me?.voice = before
            voiceError = error.localizedDescription
        }
    }

    /// Instant: the switch moves at once; a failed call moves it back and shows the error.
    private func setWorkingChip(on: Bool) async {
        guard let api = store.api, let before = store.me?.workingChip else { return }
        store.me?.workingChip = on
        chipError = nil
        do {
            store.me?.workingChip = try await api.setWorkingChip(on: on)
        } catch {
            store.me?.workingChip = before
            chipError = error.localizedDescription
        }
    }
}

/// The privacy policy's address (the same page as Android's ui/Privacy.kt and the website's privacy.html).
enum Privacy {
    static let url = URL(string: "https://taskdesk.dev/privacy.html")!
}
