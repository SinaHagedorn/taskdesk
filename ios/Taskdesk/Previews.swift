import SwiftUI
import UIKit
import WebKit

// The preview on the phone: the pages an agent opened "in the preview next to the chat" (`ui` open_artifact). The
// server keeps them on the task (`previews`, newest first, at most 8; server/store.ts addPreview); the desktop app
// shows them in its pane (web/Artifact.tsx, web/Previews.tsx). Here a toolbar button in the chat opens them: on two
// pages (the open iPhone Duo, an iPad) in the right page next to the chat (`PreviewPane`, like the desktop app's
// pane), else full screen (`PreviewsSheet`): the one page, or a list when there are several. A page the agent opens
// while the chat is open shows beside it at once on two pages, else as a banner over the chat (TaskDetailView).
//
// Where a page can load from the phone (`PreviewLink.resolve`, tested in PreviewLinkTests):
// - `/preview/<token>/…`: a task's files Taskdesk serves itself (server/preview.ts). The web view asks for them at
//   `taskdesk-preview://task/preview/…` and `PreviewScheme` fetches each one (the page, its pictures, scripts and
//   relative links) through the app's own connection: the bearer token, and on the Taskdesk network the node's proxy
//   with its per-start secret (MeshNet.swift), so they load over Tailscale and the Taskdesk network alike. The
//   server's headers (the sandbox CSP) come along; the phone listener checks the person may read the task.
// - an https page (a tailnet host, claude.ai): straight in the web view.
// - localhost / 127.0.0.1: runs on the person's computer, out of the phone's reach: a note.

extension EnvironmentValues {
    /// Set where the screen shows two pages (the open iPhone Duo, an iPad; TaskListView): the open task's previews
    /// show on the right page next to the chat instead of full screen. The value is the page to open (its url; nil:
    /// the only page, or the list of several).
    @Entry var previewBeside: ((String?) -> Void)? = nil
}

struct TaskPreview: Codable, Equatable, Hashable {
    var url: String
    var label: String
    var at: Double

    init(url: String, label: String, at: Double) { self.url = url; self.label = label; self.at = at }
    private enum CodingKeys: String, CodingKey { case url, label, at }
    /// Lenient: a row without a label or time still reads (a bad row must never fail the whole task list).
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        url = try c.decode(String.self, forKey: .url)
        label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? ""
        at = (try? c.decodeIfPresent(Double.self, forKey: .at)) ?? 0
    }
}

enum PreviewLink: Equatable {
    /// Loads in the web view.
    case web(URL)
    /// Cannot load on the phone: why, in words.
    case note(String)

    static let onComputer = "This page runs on your computer, which the phone cannot reach. Open it there."
    static let unknown = "This page cannot open here. Open it on your computer."

    /// Where `raw` loads from the phone. `paired`: the app has a server (its files come through `PreviewScheme`).
    static func resolve(_ raw: String, paired: Bool) -> PreviewLink {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("/preview/") {
            guard paired, let u = PreviewScheme.url(s) else { return .note(unknown) }
            return .web(u)
        }
        guard let u = URL(string: s), let scheme = u.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = u.host?.lowercased(), !host.isEmpty else { return .note(unknown) }
        if isLocal(host) { return .note(onComputer) }
        return .web(u)
    }

    /// The person's own computer: loopback names and addresses.
    static func isLocal(_ host: String) -> Bool {
        let h = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        return h == "localhost" || h.hasSuffix(".localhost") || h == "::1" || h == "0.0.0.0" || h.hasPrefix("127.")
    }

    /// What a row says: the agent's label, else the page's host and path (web/previews.ts previewName).
    static func name(url: String, label: String) -> String {
        let l = label.trimmingCharacters(in: .whitespacesAndNewlines)
        if !l.isEmpty { return l }
        return detail(url)
    }

    /// The second line of a row: the host (first part) and path, or the file's name for a Taskdesk file preview.
    static func detail(_ url: String) -> String {
        if url.hasPrefix("/preview/") {
            let parts = url.split(separator: "/", omittingEmptySubsequences: true)
            let file = parts.count > 2 ? parts[2...].joined(separator: "/") : ""
            return file.isEmpty ? "Files of this task" : (file.removingPercentEncoding ?? file)
        }
        guard let u = URLComponents(string: url), let host = u.host else { return url }
        let short = host.split(separator: ".").first.map(String.init) ?? host
        return "\(short)\(u.port.map { ":\($0)" } ?? "")\(u.path == "/" ? "" : u.path)"
    }

    /// How long ago, short: now, 5 min, 2 h, 3 d (web/previews.ts previewAgo).
    static func ago(_ at: Double, now: Double) -> String {
        let m = Int(((now - at) / 60_000).rounded())
        if m < 1 { return "now" }
        if m < 60 { return "\(m) min" }
        let h = Int((Double(m) / 60).rounded())
        return h < 24 ? "\(h) h" : "\(Int((Double(h) / 24).rounded())) d"
    }

    /// `ago` in the app's language (`ago` itself stays English: PicksTests checks it).
    static func agoShown(_ at: Double, now: Double) -> String {
        let m = Int(((now - at) / 60_000).rounded())
        if m < 1 { return tr("now") }
        if m < 60 { return tr("{n} min", ["n": m]) }
        let h = Int((Double(m) / 60).rounded())
        return h < 24 ? tr("{n} h", ["n": h]) : tr("{n} d", ["n": Int((Double(h) / 24).rounded())])
    }

    /// `detail` in the app's language (only its fixed text changes).
    static func detailShown(_ url: String) -> String {
        let d = detail(url)
        return url.hasPrefix("/preview/") && d == "Files of this task" ? tr("Files of this task") : d
    }

    /// A `.note`'s reason in the app's language (the notes stay English: PicksTests compares them).
    static func noteShown(_ why: String) -> String {
        switch why {
        case onComputer: return tr("This page runs on your computer, which the phone cannot reach. Open it there.")
        case unknown: return tr("This page cannot open here. Open it on your computer.")
        default: return why
        }
    }
}

// MARK: - The sheet, the pane beside the chat

/// Full screen (one page: an iPhone, the closed Duo): the one page, or the list of the task's pages (newest first)
/// that opens one.
struct PreviewsSheet: View {
    let previews: [TaskPreview]
    let api: API?
    @Environment(\.dismiss) private var dismiss
    @State private var path: [TaskPreview] = []

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if previews.count == 1, let p = previews.first {
                    PreviewPage(preview: p, api: api, close: { dismiss() })
                } else {
                    List(previews, id: \.self) { p in NavigationLink(value: p) { PreviewRow(preview: p, api: api) } }
                        .navigationTitle(tr("Previews"))
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button { dismiss() } label: { Label(tr("Close"), systemImage: "xmark") }.keyboardShortcut(.cancelAction)
                            }
                        }
                }
            }
            .navigationDestination(for: TaskPreview.self) { p in PreviewPage(preview: p, api: api, close: { dismiss() }) }
        }
        .onAppear {
            #if DEBUG
            // Screenshots: `-demoPreviewPage <n>` opens the n-th page of the list at once.
            if previews.count > 1, let n = Int(UserDefaults.standard.string(forKey: "demoPreviewPage") ?? ""), previews.indices.contains(n) { path = [previews[n]] }
            #endif
        }
    }
}

/// Two pages (the open iPhone Duo, an iPad): the right page next to the chat, like the desktop app's pane. Its own
/// head and buttons, no navigation bar (the split view's detail column does not reliably show one; LiveBrowserView
/// does the same). It follows the task's list live: a page the agent opens later shows here at once.
struct PreviewPane: View {
    @EnvironmentObject var store: Store
    let taskId: String
    /// The page to show first (its url); nil: the newest when there is one, else the list.
    let start: String?
    var onClose: () -> Void
    @State private var open: TaskPreview?
    @State private var list = false

    private var previews: [TaskPreview] { store.task(taskId)?.previews ?? [] }

    var body: some View {
        Group {
            if !list, let p = open ?? pick(start) {
                PreviewPage(preview: p, api: store.api, close: onClose, inline: true,
                            back: previews.count > 1 ? { list = true } : nil)
                    .id(p)
            } else {
                VStack(spacing: 0) {
                    PreviewHead(title: tr("Previews"), back: nil, close: onClose) { EmptyView() }
                    Divider()
                    if previews.isEmpty {
                        ContentUnavailableView(tr("No previews"), systemImage: "macwindow", description: Text(tr("Pages the agent opens show here.")))
                    } else {
                        List(previews, id: \.self) { p in
                            Button { open = p; list = false } label: { PreviewRow(preview: p, api: store.api) }
                                .foregroundStyle(Palette.ink)
                        }
                        .listStyle(.plain)
                    }
                }
            }
        }
        .background(Palette.bg)
        // A new `start` (the agent opened another page): that one.
        .onChange(of: start) { _, s in open = pick(s); list = false }
    }

    /// The page named (else the newest); with no name, the only page (several: the list).
    private func pick(_ url: String?) -> TaskPreview? {
        if let url { return previews.first { $0.url == url } ?? previews.first }
        return previews.count == 1 ? previews.first : nil
    }
}

/// Over the chat (one page on screen): the agent just opened a page in the preview. Open shows it full screen.
struct PreviewBanner: View {
    let preview: TaskPreview
    var open: () -> Void
    var dismiss: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "macwindow").foregroundStyle(Palette.info)
            VStack(alignment: .leading, spacing: 1) {
                Text(tr("Opened in the preview")).font(.caption).foregroundStyle(Palette.inkMuted)
                Text(PreviewLink.name(url: preview.url, label: preview.label)).font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.ink).lineLimit(1).truncationMode(.middle)
            }
            Spacer(minLength: 6)
            Button(tr("Open"), action: open)
                .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.onInk)
                .padding(.horizontal, 14).frame(height: 32)
                .background(Palette.ink, in: Capsule())
                .keyboardShortcut("v", modifiers: [.command, .shift])
            Button(action: dismiss) { Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(Palette.inkMuted) }
                .accessibilityLabel(tr("Not now"))
        }
        .padding(.leading, 12).padding(.trailing, 12).padding(.vertical, 8)
        .background(Palette.infoSoft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Palette.line))
        .contentShape(Rectangle())
        .onTapGesture(perform: open)
    }
}

/// One row of the list: icon, name, where it is, how long ago.
struct PreviewRow: View {
    let preview: TaskPreview
    let api: API?

    var body: some View {
        let now = Date().timeIntervalSince1970 * 1000
        HStack(spacing: 12) {
            Image(systemName: icon).font(.body).foregroundStyle(Palette.inkMuted).frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(PreviewLink.name(url: preview.url, label: preview.label)).font(.body).foregroundStyle(Palette.ink).lineLimit(2)
                Text(PreviewLink.detailShown(preview.url)).font(.caption).foregroundStyle(Palette.inkFaint).lineLimit(1).truncationMode(.middle)
            }
            Spacer(minLength: 8)
            Text(PreviewLink.agoShown(preview.at, now: now)).font(.caption).foregroundStyle(Palette.inkFaint).monospacedDigit()
        }
        .padding(.vertical, 2)
        .contentShape(Rectangle())
    }

    private var icon: String {
        if case .note = PreviewLink.resolve(preview.url, paired: api != nil) { return "laptopcomputer" }
        return preview.url.hasPrefix("/preview/") ? "doc.richtext" : "globe"
    }
}

/// The pane's head (beside the chat): back to the list, the title, extra buttons, Close.
struct PreviewHead<Extra: View>: View {
    let title: String
    var back: (() -> Void)?
    var close: () -> Void
    @ViewBuilder var extra: () -> Extra

    var body: some View {
        HStack(spacing: 14) {
            if let back {
                Button(action: back) { Label(tr("Previews"), systemImage: "chevron.backward").labelStyle(.iconOnly) }
                    .keyboardShortcut("[", modifiers: .command)
            }
            Text(title).font(.headline).foregroundStyle(Palette.ink).lineLimit(1).truncationMode(.tail)
            Spacer(minLength: 8)
            extra()
            Button(action: close) { Label(tr("Close"), systemImage: "xmark").labelStyle(.iconOnly) }
                .keyboardShortcut(.cancelAction)
        }
        .font(.body.weight(.medium))
        .tint(Palette.ink)
        .padding(.horizontal, 16)
        .frame(height: 48)
    }
}

/// One page: the web view with Back, Forward, Reload, the start page, Share and Close; or the note why it cannot load.
/// `inline`: in the pane beside the chat, with its own head and button row instead of the navigation bar's.
struct PreviewPage: View {
    let preview: TaskPreview
    let api: API?
    var close: () -> Void
    var inline = false
    /// Inline with several pages: back to their list.
    var back: (() -> Void)? = nil
    @StateObject private var web = PreviewWeb()

    private var link: PreviewLink { PreviewLink.resolve(preview.url, paired: api != nil) }
    private var start: URL? { if case .web(let u) = link { return u }; return nil }
    private var title: String {
        let t = web.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? PreviewLink.name(url: preview.url, label: preview.label) : t
    }

    var body: some View {
        VStack(spacing: 0) {
            if inline {
                PreviewHead(title: title, back: back, close: close) { if start != nil { shareMenu } }
                Divider()
            }
            content
            if inline, start != nil {
                Divider()
                HStack { navButtons }.padding(.horizontal, 24).frame(height: 46).tint(Palette.ink)
            }
        }
        .navigationTitle(inline ? "" : title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !inline {
                ToolbarItem(placement: .cancellationAction) {
                    Button { close() } label: { Label(tr("Close"), systemImage: "xmark") }.keyboardShortcut(.cancelAction)
                }
                if start != nil {
                    ToolbarItem(placement: .primaryAction) { shareMenu }
                    ToolbarItemGroup(placement: .bottomBar) { navButtons }
                }
            }
        }
    }

    @ViewBuilder private var content: some View {
        switch link {
        case .web(let u):
            PreviewWebView(web: web, api: api)
                .overlay { if let e = web.failed { failure(e) } }
                .overlay(alignment: .top) {
                    if web.loading { PartProgress(value: web.progress * 100, size: .xs) }
                }
                .onAppear { web.attach(api); web.open(u) }
        case .note(let why):
            ContentUnavailableView {
                Label(PreviewLink.name(url: preview.url, label: preview.label), systemImage: "laptopcomputer")
            } description: {
                Text(PreviewLink.noteShown(why))
            } actions: {
                Button { UIPasteboard.general.string = preview.url } label: { Label(tr("Copy link"), systemImage: "doc.on.doc") }
            }
            .frame(maxHeight: .infinity)
        }
    }

    /// Share, open in the browser, copy: for pages with a web address (a task's files have none outside the app).
    @ViewBuilder private var shareMenu: some View {
        Menu {
            if let u = web.url ?? start, u.scheme != PreviewScheme.scheme {
                ShareLink(item: u) { Label(tr("Share"), systemImage: "square.and.arrow.up") }
                Button { UIApplication.shared.open(u) } label: { Label(tr("Open in browser"), systemImage: "safari") }
                Button { UIPasteboard.general.url = u } label: { Label(tr("Copy link"), systemImage: "doc.on.doc") }
            } else {
                Button { UIPasteboard.general.string = preview.url } label: { Label(tr("Copy link"), systemImage: "doc.on.doc") }
            }
        } label: { Label(tr("Share"), systemImage: "square.and.arrow.up") }
    }

    @ViewBuilder private var navButtons: some View {
        Button { web.view.goBack() } label: { Label(tr("Back"), systemImage: "chevron.backward") }
            .disabled(!web.canGoBack).keyboardShortcut("[", modifiers: [.command, .option])
        Spacer()
        Button { web.view.goForward() } label: { Label(tr("Forward"), systemImage: "chevron.forward") }
            .disabled(!web.canGoForward).keyboardShortcut("]", modifiers: [.command, .option])
        Spacer()
        Button { if web.loading { web.view.stopLoading() } else { web.reload() } } label: {
            Label(web.loading ? tr("Stop") : tr("Reload"), systemImage: web.loading ? "xmark" : "arrow.clockwise")
        }
        .keyboardShortcut("r", modifiers: .command)
        Spacer()
        // The page the agent opened, after the person navigated away from it.
        Button { if let start { web.open(start) } } label: { Label(tr("Start page"), systemImage: "house") }
            .disabled(!web.awayFrom(start))
            .keyboardShortcut("h", modifiers: [.command, .shift])
    }

    private func failure(_ e: String) -> some View {
        ContentUnavailableView {
            Label(tr("The page did not load"), systemImage: "exclamationmark.triangle")
        } description: {
            Text(e)
        } actions: {
            Button(tr("Try again")) { web.reload() }
        }
        .background(Palette.bg)
    }
}

/// The web view and what the toolbar shows of it (title, address, back/forward, loading).
@MainActor final class PreviewWeb: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    let view: WKWebView
    /// Loads `taskdesk-preview://` (a task's files) through the app's connection.
    private let files = PreviewScheme()
    @Published var title = ""
    @Published var url: URL?
    @Published var canGoBack = false
    @Published var canGoForward = false
    @Published var loading = false
    @Published var progress = 0.0
    @Published var failed: String?
    private var watches: [NSKeyValueObservation] = []
    private var opened: URL?

    override init() {
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        c.websiteDataStore = .nonPersistent() // nothing of a page stays on the phone
        c.setURLSchemeHandler(files, forURLScheme: PreviewScheme.scheme)
        view = WKWebView(frame: .zero, configuration: c)
        view.allowsBackForwardNavigationGestures = true
        #if DEBUG
        view.isInspectable = true
        #endif
        super.init()
        view.navigationDelegate = self
        view.uiDelegate = self
        watches = [
            view.observe(\.title) { [weak self] v, _ in MainActor.assumeIsolated { self?.title = v.title ?? "" } },
            view.observe(\.url) { [weak self] v, _ in MainActor.assumeIsolated { self?.url = v.url } },
            view.observe(\.canGoBack) { [weak self] v, _ in MainActor.assumeIsolated { self?.canGoBack = v.canGoBack } },
            view.observe(\.canGoForward) { [weak self] v, _ in MainActor.assumeIsolated { self?.canGoForward = v.canGoForward } },
            view.observe(\.isLoading) { [weak self] v, _ in MainActor.assumeIsolated { self?.loading = v.isLoading } },
            view.observe(\.estimatedProgress) { [weak self] v, _ in MainActor.assumeIsolated { self?.progress = v.estimatedProgress } },
        ]
    }

    /// The connection the task's files come through.
    func attach(_ api: API?) { files.api = api }

    /// Opens `u` once (the view appears again after a push back), or again when asked (the start page button).
    func open(_ u: URL) {
        if opened != nil, u == opened, view.url != nil, !awayFrom(u) { return }
        opened = u
        failed = nil
        view.load(URLRequest(url: u))
    }

    func reload() {
        failed = nil
        if view.url == nil, let opened { view.load(URLRequest(url: opened)) } else { view.reload() }
    }

    /// The person left the page the agent opened (another page, not only another #anchor).
    func awayFrom(_ start: URL?) -> Bool {
        guard let start, let now = url else { return false }
        func plain(_ u: URL) -> String {
            var c = URLComponents(url: u, resolvingAgainstBaseURL: true)
            c?.fragment = nil
            return c?.string ?? u.absoluteString
        }
        return plain(now) != plain(start)
    }

    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { fail(e) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { fail(e) }
    func webView(_ w: WKWebView, didCommit n: WKNavigation!) { failed = nil }

    private func fail(_ e: Error) {
        let ns = e as NSError
        // A stopped load or a page that replaced itself is no failure.
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorCancelled { return }
        if ns.domain == "WebKitErrorDomain" && ns.code == 102 { return } // frame load interrupted (a download)
        failed = e.localizedDescription
    }

    /// target=_blank and window.open: in this same view (a sandboxed page may open popups).
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if a.targetFrame == nil, let u = a.request.url { w.load(URLRequest(url: u)) }
        return nil
    }
}

private struct PreviewWebView: UIViewRepresentable {
    @ObservedObject var web: PreviewWeb
    let api: API?
    func makeUIView(context: Context) -> WKWebView { web.attach(api); return web.view }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

// MARK: - A task's files through the app's connection

/// `taskdesk-preview://task/preview/<token>/…`: each request of the web view (the page, its pictures, scripts, styles,
/// relative links) goes to the server's `/preview/…` through `API.previewFile`: the bearer token, and on the Taskdesk
/// network the node's proxy and secret, which a web view cannot add itself. The server's answer goes back with its
/// headers (the sandbox CSP, the type), so the page runs as on the web: without an origin of its own, no storage,
/// no requests out but to its own files.
@MainActor final class PreviewScheme: NSObject, WKURLSchemeHandler {
    static let scheme = "taskdesk-preview"
    static let host = "task"
    var api: API?
    private var running: [ObjectIdentifier: Task<Void, Never>] = [:]

    /// The web view's address for a `/preview/…` path.
    nonisolated static func url(_ path: String) -> URL? {
        guard path.hasPrefix("/preview/") else { return nil }
        return URL(string: "\(scheme)://\(host)\(path)")
    }

    /// The server's path (with the query) for a web view address; nil for anything but `/preview/…` of this scheme.
    nonisolated static func serverPath(_ u: URL) -> String? {
        guard u.scheme == scheme, u.host == host, let c = URLComponents(url: u, resolvingAgainstBaseURL: false),
              c.percentEncodedPath.hasPrefix("/preview/"), !c.percentEncodedPath.contains("/../") else { return nil }
        return c.percentEncodedPath + (c.percentEncodedQuery.map { "?" + $0 } ?? "")
    }

    /// A web view cannot be handed a redirect by a scheme handler: a page that goes on at once instead (the server
    /// redirects a folder's address to the one with a slash, so its relative links work).
    nonisolated static func redirectPage(to location: String, from: URL) -> Data? {
        guard let next = URL(string: location, relativeTo: from)?.absoluteURL, next.scheme == scheme else { return nil }
        let to = next.absoluteString.replacingOccurrences(of: "\"", with: "%22")
        return Data("<!doctype html><meta http-equiv=\"refresh\" content=\"0;url=\(to)\">".utf8)
    }

    /// The headers that go to the server: what says which part and kind of file the page wants.
    nonisolated static func forwarded(_ r: URLRequest) -> [String: String] {
        var h: [String: String] = [:]
        for k in ["Range", "Accept", "If-None-Match", "If-Modified-Since"] { if let v = r.value(forHTTPHeaderField: k) { h[k] = v } }
        // The page itself or one of its fetches (server/preview.ts renders Markdown and text only as a page).
        h["Sec-Fetch-Dest"] = r.url == r.mainDocumentURL ? "document" : "empty"
        return h
    }

    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        let id = ObjectIdentifier(t)
        guard let url = t.request.url, let path = Self.serverPath(url), let api else {
            t.didFailWithError(URLError(.unsupportedURL))
            return
        }
        let headers = Self.forwarded(t.request)
        running[id] = Task { @MainActor [weak self] in
            defer { self?.running[id] = nil }
            do {
                var (data, resp) = try await api.previewFile(path, headers: headers)
                guard !Task.isCancelled else { return }
                var fields: [String: String] = [:]
                for (k, v) in resp.allHeaderFields { if let k = k as? String, let v = v as? String { fields[k.lowercased()] = v } }
                var code = resp.statusCode
                if (300 ..< 400).contains(code), let loc = fields["location"], let page = Self.redirectPage(to: loc, from: url) {
                    data = page
                    code = 200
                    fields = ["content-type": "text/html; charset=utf-8", "cache-control": "no-store"]
                }
                // URLSession has already unpacked a compressed body.
                fields["content-encoding"] = nil
                fields["transfer-encoding"] = nil
                fields["content-length"] = String(data.count)
                guard let out = HTTPURLResponse(url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: fields) else {
                    throw URLError(.badServerResponse)
                }
                t.didReceive(out)
                t.didReceive(data)
                t.didFinish()
            } catch {
                guard !Task.isCancelled else { return }
                t.didFailWithError(error)
            }
        }
    }

    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {
        running.removeValue(forKey: ObjectIdentifier(t))?.cancel()
    }
}

// MARK: - Elements picked in the preview

/// The block the desktop app's element picker adds to a message (web/picker.ts pickBlock): hidden from the bubble,
/// shown as a short list instead. The same rule as web/picker.ts splitPicks; both run web/picker.cases.json.
enum PickedBlock {
    static let head = "Elements picked in the preview (each one's screenshot is the image named):"
    private static let attached = "Attached files (open them with the Read tool):"

    /// One picked element: its image number (0: none), its first line, where it is written, selector and page.
    struct Shown: Equatable, Decodable {
        var n: Int
        var what: String
        var source: String
        var selector: String
        var url: String
    }

    /// A message's text without its block, and the elements in it.
    static func split(_ text: String) -> (body: String, picks: [Shown]) {
        let at: String.Index
        if let r = text.range(of: "\n\(head)\n") { at = text.index(after: r.lowerBound) }
        else if text.hasPrefix("\(head)\n") { at = text.startIndex }
        else { return (text, []) }
        let rest = String(text[text.index(at, offsetBy: head.count + 1)...])
        let end = rest.range(of: "\n\n\(attached)")
        let block = end.map { String(rest[..<$0.lowerBound]) } ?? rest
        let after = end.map { String(rest[$0.lowerBound...]) } ?? ""
        var picks: [Shown] = []
        for line in block.components(separatedBy: "\n") {
            if let m = line.wholeMatch(of: #/- (?:\[image #(\d+)\]|element): (.*)/#) {
                picks.append(Shown(n: m.1.flatMap { Int($0) } ?? 0, what: String(m.2), source: "", selector: "", url: ""))
                continue
            }
            guard !picks.isEmpty, let kv = line.wholeMatch(of: #/  ([A-Za-z0-9_]+): (.*)/#) else { continue }
            let key = String(kv.1), value = String(kv.2)
            switch key {
            case "selector": picks[picks.count - 1].selector = value
            case "page": picks[picks.count - 1].url = value.components(separatedBy: " · ").last ?? ""
            case "react", "vue", "svelte", "angular":
                picks[picks.count - 1].source = value.firstMatch(of: #/ · (?:written )?at (\S+)/#).map { String($0.1) } ?? ""
            default: break
            }
        }
        var before = String(text[..<at])
        while before.hasSuffix("\n") { before.removeLast() }
        return ((before + after).trimmingCharacters(in: .whitespacesAndNewlines), picks)
    }
}

/// Under the person's text: one row per picked element (its image number, what it is, where it is written), like the
/// web's `PickedList` (web/Chat.tsx).
struct PickedList: View {
    let picks: [PickedBlock.Shown]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(picks.enumerated()), id: \.offset) { _, p in
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: "cursorarrow.rays").font(.caption2).foregroundStyle(Palette.inkFaint)
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 5) {
                            if p.n > 0 {
                                Text(tr("image #{n}", ["n": p.n])).font(.caption2.weight(.semibold)).foregroundStyle(Palette.inkMuted)
                                    .padding(.horizontal, 5).padding(.vertical, 1)
                                    .background(Palette.surfaceStrong, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
                            }
                            Text(p.what).font(.caption).foregroundStyle(Palette.ink).lineLimit(2).truncationMode(.tail)
                        }
                        if !p.source.isEmpty {
                            Text(p.source).font(.caption2.monospaced()).foregroundStyle(Palette.inkMuted).lineLimit(1).truncationMode(.middle)
                        }
                    }
                }
                .accessibilityElement(children: .combine)
                .contextMenu {
                    if !p.selector.isEmpty { Button { UIPasteboard.general.string = p.selector } label: { Label(tr("Copy selector"), systemImage: "doc.on.doc") } }
                    if !p.source.isEmpty { Button { UIPasteboard.general.string = p.source } label: { Label(tr("Copy source"), systemImage: "chevron.left.forwardslash.chevron.right") } }
                }
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .frame(maxWidth: 320, alignment: .leading)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Palette.line))
    }
}
