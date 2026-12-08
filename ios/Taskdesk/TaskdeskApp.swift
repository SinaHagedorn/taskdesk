import SwiftUI

@main
struct TaskdeskApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var store = Store()
    @Environment(\.scenePhase) private var phase
    @State private var offer: Pairing?
    @State private var code: CodeLink?

    init() {
        KeychainNames.migrate()  // before anything reads a key: older builds named the items differently
        URLProtocol.registerClass(DemoURLProtocol.self) // the demo's calls through URLSession.shared too (push, vault)
        #if DEBUG
        // Simulator walkthroughs: `-demoPair taskdesk://pair?…` pairs without the alert (debug builds only).
        if let s = UserDefaults.standard.string(forKey: "demoPair"), let url = URL(string: s), let p = Pairing.from(url: url) { p.save() }
        // `-demoApp 1`: the built-in demo ("Try the demo"), so screenshots need no Taskdesk of their own.
        if UserDefaults.standard.bool(forKey: "demoApp") { Demo.reset(); Demo.pairing.save() }
        #endif
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if store.pairing == nil { PairView() } else { TaskListView() }
            }
            .environmentObject(store)
            .tint(Palette.ink)
            // Every link (cards, messages): Safari, or Safari's in-app view when Settings › Behavior says so.
            .environment(\.openURL, OpenURLAction { LinkOpening.handle($0) })
            .onOpenURL { url in
                // otpauth://: a verification code to keep (a site's QR code, iOS's "Set Up Verification Codes Using").
                if url.scheme?.lowercased() == "otpauth" {
                    if store.pairing != nil { code = CodeLink(url: url.absoluteString) }
                    return
                }
                // The share sheet's Taskdesk (TaskdeskShare): New task with what was shared.
                if url.scheme?.lowercased() == "taskdesk", url.host == "share" {
                    store.takeShared(id: URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "id" }?.value)
                    return
                }
                offer = Pairing.from(url: url)
            }
            .sheet(item: $code) { c in
                if let link = PwOtpLink(c.url) { AddCodeSheet(link: link).environmentObject(store) }
                else { BadCodeLink() }
            }
            .alert("Connect to this Taskdesk?", isPresented: Binding(get: { offer != nil }, set: { if !$0 { offer = nil } }), presenting: offer) { p in
                Button("Connect") { store.pair(p) }
                Button("Cancel", role: .cancel) {}
            } message: { p in
                Text("Taskdesk at \(p.label). Connect only to your own Taskdesk or your team's server.")
            }
            .onChange(of: phase, initial: true) { _, p in
                if p == .active {
                    MeshNet.cameToFront()
                    store.start()
                    // A share the extension could not open the app for: it waits in the App Group.
                    store.takeShared()
                    if let p = store.pairing, !p.isDemo {
                        Task { await Push.shared.checkVault() }
                        ApprovalCenter.shared.start()
                    }
                    LiveText.removeOldModel()
                    #if DEBUG
                    Dictation.runDemoIfRequested()
                    #endif
                } else {
                    store.stop()
                    ApprovalCenter.shared.stop()
                    // The Taskdesk network's node ends in the background (the next request starts it again).
                    if p == .background { MeshNet.stop() }
                }
            }
        }
    }
}

/// First start: pair with Taskdesk (a computer or a shared server). ⇧I in Taskdesk there shows a QR code of a
/// taskdesk://pair?… link; this screen scans it with the camera right away. Typing the values in is the fallback below
/// (opened by itself when the camera is off or denied).
struct PairView: View {
    @EnvironmentObject var store: Store
    @Environment(\.scenePhase) private var phase
    @State private var camera = CameraAccess.current
    @State private var manual = false
    @State private var notPairing = false
    @State private var badLink = false
    @State private var host = ""
    @State private var port = "5272"
    @State private var token = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("Scan the QR code your server's setup showed you (the join link). A new one: Settings › Taskdesk network › Add a phone, on a computer that is in already. No Tailscale needed. Server in your tailnet instead? Press **⇧I** on your computer and scan that code, with Tailscale on, on this \(Device.name) too.")
                        .font(.callout)
                    scanner
                        .listRowInsets(EdgeInsets())
                }
                Section {
                    DisclosureGroup("Enter the details instead", isExpanded: $manual) {
                        TextField("Address, e.g. 100.64.0.1", text: $host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        TextField("Port", text: $port).keyboardType(.numberPad)
                        SecureField("Token", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button("Connect") {
                            store.pair(Pairing(host: host.trimmingCharacters(in: .whitespaces), port: Int(port) ?? 5272, token: token.trimmingCharacters(in: .whitespaces)))
                        }
                        .disabled(!Pairing.isTailnet(host.trimmingCharacters(in: .whitespaces)) || token.count < 32)
                        Button("Paste the link") { pasteLink() }
                        if badLink {
                            Text("The clipboard holds no connection link of a Taskdesk on your tailnet or a Taskdesk network.")
                                .font(.footnote).foregroundStyle(Palette.danger)
                        }
                    }
                }
                Section {
                    Button("Try the demo") { store.startDemo() }
                } footer: {
                    Text("No Taskdesk yet? The demo shows the app with sample tasks. Nothing runs and nothing leaves this \(Device.name); leave it in Settings.")
                }
            }
            .navigationTitle("Connect to Taskdesk")
            .task {
                camera = await CameraAccess.request()
                if camera != .granted { manual = true }
            }
            // Back from Settings with the camera allowed: scan at once.
            .onChange(of: phase) { _, p in if p == .active { camera = CameraAccess.current } }
        }
    }

    @ViewBuilder private var scanner: some View {
        switch camera {
        case .granted:
            QRScanner { code in scanned(code) }
                .aspectRatio(1, contentMode: .fit)
                .overlay(alignment: .bottom) {
                    if notPairing {
                        Text("Not a Taskdesk connection code")
                            .font(.footnote.weight(.semibold))
                            .padding(.horizontal, 12).padding(.vertical, 6)
                            .background(.regularMaterial, in: Capsule())
                            .padding(12)
                    }
                }
                .accessibilityLabel("Camera, scanning for the connection QR code")
        case .unknown:
            Color.black.aspectRatio(1, contentMode: .fit)
        case .denied:
            VStack(alignment: .leading, spacing: 8) {
                Text("Taskdesk may not use the camera, so it cannot scan the code. Allow it in Settings, or enter the details below.")
                    .font(.callout).foregroundStyle(Palette.inkMuted)
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
            }
            .padding()
        case .unavailable:
            Text("This \(Device.name) has no camera to scan with. Enter the details below.")
                .font(.callout).foregroundStyle(Palette.inkMuted)
                .padding()
        }
    }

    /// A code in the picture: a pairing link pairs at once (scanning it here is the person's own choice, unlike a link
    /// opened from elsewhere, which asks first in `TaskdeskApp`); anything else shows a short note and scanning goes on.
    private func scanned(_ code: String) {
        guard let url = URL(string: code.trimmingCharacters(in: .whitespacesAndNewlines)), let p = Pairing.from(url: url) else {
            notPairing = true
            return
        }
        notPairing = false
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        store.pair(p)
    }

    private func pasteLink() {
        if let s = UIPasteboard.general.string, let url = URL(string: s.trimmingCharacters(in: .whitespacesAndNewlines)), let p = Pairing.from(url: url) {
            badLink = false
            store.pair(p)
        } else {
            badLink = true
        }
    }
}

/// An otpauth:// link the app was opened with (AddCodeSheet).
struct CodeLink: Identifiable { var url: String; var id: String { url } }

struct BadCodeLink: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            ContentUnavailableView("Not a code Taskdesk can keep", systemImage: "exclamationmark.triangle", description: Text("Only time-based one-time codes (TOTP) work. Ask the site for an authenticator-app code."))
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("OK") { dismiss() } } }
        }
    }
}
