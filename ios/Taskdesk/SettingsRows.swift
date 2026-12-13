import PhotosUI
import SwiftUI

// Rows of Settings pages that need more than a toggle: the profile picture, the default folder of new tasks, and the
// dictation test, languages, dictionary and snippets. Their labels and places are the spec's (SettingsTree,
// web/settings.cases.json); what they read and write is what the web's Settings does (server/routes/settings.ts
// `/api/settings/personal`, `/api/speech/prefs`, `/api/profile-picture`).

/// Settings › Profile › Profile picture (a shared server only: the person's picture everyone sees next to their tasks).
struct ProfilePictureRow: View {
    @EnvironmentObject var store: Store
    @State private var pic: ProfilePictureState?
    @State private var picked: PhotosPickerItem?
    @State private var busy = false
    /// The result or the error, for the page's footer.
    var report: (String?) -> Void

    var body: some View {
        LabeledContent(tr(SettingsTree.Profile.picture)) {
            HStack(spacing: 10) {
                if let id = store.me?.person, let p = store.people[id] { PersonAvatar(person: p, size: 28) }
                PhotosPicker(selection: $picked, matching: .images) { Text(tr("Upload…")) }
                    .buttonStyle(.borderless)
                    .disabled(busy || pic == nil)
                if pic?.sso == true && pic?.mode != "sso" {
                    Button(tr("Use account picture")) { Task { await save(sso: true) } }
                        .buttonStyle(.borderless)
                        .disabled(busy)
                }
            }
        }
        .task { pic = try? await store.api?.profilePicture() }
        .onChange(of: picked) { _, item in
            guard let item else { return }
            picked = nil
            Task { await upload(item) }
        }
    }

    private func upload(_ item: PhotosPickerItem) async {
        guard let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data), let jpeg = Self.square(image).jpegData(compressionQuality: 0.85) else {
            report(tr("Not a picture"))
            return
        }
        await save(jpeg: jpeg)
    }

    private func save(jpeg: Data? = nil, sso: Bool = false) async {
        guard let api = store.api else { return }
        busy = true
        defer { busy = false }
        do {
            pic = try await api.setProfilePicture(jpeg: jpeg, sso: sso)
            report(sso ? tr("Using the picture of your sign-in account") : tr("Profile picture saved"))
            await store.loadMe() // the people list brings the new picture's address
        } catch {
            report(error.localizedDescription)
        }
    }

    /// The middle square of the picture at 512 pixels (the web crops the same way).
    private static func square(_ image: UIImage) -> UIImage {
        let side = min(image.size.width, image.size.height)
        let target: CGFloat = min(512, side)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: target, height: target), format: format).image { _ in
            let f = target / side
            image.draw(in: CGRect(x: (target - image.size.width * f) / 2, y: (target - image.size.height * f) / 2, width: image.size.width * f, height: image.size.height * f))
        }
    }
}

/// Settings › Sessions › New tasks › Default folder: where a new task with the Automatic folder starts when its
/// message names no project. One of the person's folders, or none (their projects folder).
struct DefaultFolderRow: View {
    @EnvironmentObject var store: Store
    let value: String?
    let pick: (String?) -> Void
    @State private var folders: [Folder] = []

    var body: some View {
        LabeledContent(tr(SettingsTree.Behavior.defaultFolder)) {
            Menu {
                Button(tr("No default folder")) { pick(nil) }
                ForEach(folders, id: \.path) { f in
                    Button(Self.name(f.path)) { pick(f.path) }
                }
            } label: {
                Text(value.map(Self.name) ?? tr("No default folder")).foregroundStyle(.secondary)
            }
        }
        .task { folders = (try? await store.api?.folders()) ?? [] }
    }

    static func name(_ path: String) -> String {
        let n = (path as NSString).lastPathComponent
        return n.isEmpty ? path : n
    }
}

/// Settings › Voice › Test dictation: record a few words and see the text Taskdesk makes of them, with the same
/// engine and clean-up a dictation in a message uses.
struct DictationTestRow: View {
    @EnvironmentObject var store: Store
    @StateObject private var dictation = Dictation()
    @State private var result: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            LabeledContent(tr(SettingsTree.Voice.test)) {
                if dictation.state == .recording {
                    Button(tr("Stop")) { Task { result = await dictation.finish(api: store.api) ?? tr("(no text)") } }
                        .buttonStyle(.borderless)
                } else {
                    Button { result = nil; Task { await dictation.start() } } label: { Label(tr("Record"), systemImage: "mic") }
                        .buttonStyle(.borderless)
                        .disabled(dictation.busy || store.api == nil)
                }
            }
            if dictation.state == .recording {
                Text(dictation.live.isEmpty ? tr("Speak now, then press Stop.") : dictation.live).font(.footnote).foregroundStyle(.secondary)
            } else if dictation.busy {
                Text(tr("Transcribing…")).font(.footnote).foregroundStyle(.secondary)
            } else if case .failed(let message) = dictation.state {
                Text(message).font(.footnote).foregroundStyle(Palette.danger)
            } else if let result {
                Text(result).font(.callout).textSelection(.enabled)
            }
        }
        .onDisappear { dictation.cancel() }
    }
}

/// Settings › Voice › Languages: the languages you speak. None picked: only the app's language. One: always
/// transcribed as that language. Several: the engine detects which of them you speak.
struct DictationLanguagesView: View {
    @EnvironmentObject var store: Store
    let appLanguage: String
    @Binding var languages: [String]
    @State private var error: String?

    /// Languages most speech engines know (the web's list, web/speech.ts COMMON_LANGUAGES).
    private static let common = ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "tr", "sv", "da", "no", "fi", "cs", "ru", "uk", "ja", "zh", "ko", "ar", "hi"]
    private var mine: [String] { languages.isEmpty ? [appLanguage] : languages }

    static func name(_ code: String) -> String { Locale(identifier: L10n.shared.lang.rawValue).localizedString(forLanguageCode: code) ?? code }
    static func summary(_ languages: [String], app: String) -> String { (languages.isEmpty ? [app] : languages).map(name).joined(separator: ", ") }

    var body: some View {
        Form {
            Section {
                ForEach(mine, id: \.self) { code in
                    HStack {
                        Text(Self.name(code))
                        Spacer()
                        if mine.count > 1 {
                            Button { Task { await set(mine.filter { $0 != code }) } } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                                .buttonStyle(.borderless)
                                .accessibilityLabel(tr("Remove {name}", ["name": Self.name(code)]))
                        }
                    }
                }
            } footer: {
                Text(error ?? (mine.count == 1
                    ? tr("Always transcribed as {lang}. Add a language if you also speak another one.", ["lang": Self.name(mine[0])])
                    : tr("Taskdesk detects which of these languages you speak.")))
            }
            Section {
                ForEach(Self.common.filter { !mine.contains($0) }, id: \.self) { code in
                    Button(Self.name(code)) { Task { await set(mine + [code]) } }
                }
            } header: { Text(tr("Add a language")) }
        }
        .navigationTitle(tr(SettingsTree.Voice.languages))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func set(_ next: [String]) async {
        guard let api = store.api else { return }
        let before = languages
        let value = next.count == 1 && next[0] == appLanguage ? [] : next
        languages = value
        error = nil
        do {
            languages = try await api.saveDictationPrefs(["languages": value, "language": "auto"]).languages
            await LiveText.shared.refreshLanguages(api)
        } catch {
            languages = before
            self.error = error.localizedDescription
        }
    }
}

/// Settings › Voice › Your dictionary: names and terms to spell your way; words you correct after dictating are added too.
struct DictionarySection: View {
    @EnvironmentObject var store: Store
    @Binding var words: [SpeechWord]
    @State private var term = ""
    @State private var error: String?

    var body: some View {
        Section {
            ForEach(words) { w in
                HStack {
                    Text(w.term)
                    if w.learned == true { Text(tr("Learned from a correction")).font(.caption).foregroundStyle(.secondary) }
                }
            }
            .onDelete { at in
                let next = words.enumerated().filter { !at.contains($0.offset) }.map(\.element)
                Task { await save(next) }
            }
            HStack {
                TextField(tr("Add a word or name"), text: $term).submitLabel(.done).onSubmit { add() }
                Button(tr("Add")) { add() }.buttonStyle(.borderless).disabled(term.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        } header: { Text(tr(SettingsTree.Voice.dictionary)) } footer: {
            Text(error ?? tr("Names and terms to spell your way; words you correct after dictating are added automatically."))
        }
    }

    private func add() {
        let t = term.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return }
        term = ""
        let existing = words.first { $0.term.lowercased() == t.lowercased() }
        let rest = words.filter { $0.term.lowercased() != t.lowercased() }
        Task { await save(rest + [SpeechWord(term: t, aliases: existing?.aliases ?? [], learned: nil)]) }
    }

    private func save(_ next: [SpeechWord]) async {
        guard let api = store.api else { return }
        let before = words
        words = next
        error = nil
        do {
            words = try await api.saveDictationPrefs(["words": next.map(\.json)]).words
        } catch {
            words = before
            self.error = error.localizedDescription
        }
    }
}

/// Settings › Voice › Your snippets: say the cue while dictating and its text goes in instead.
struct SnippetsSection: View {
    @EnvironmentObject var store: Store
    @Binding var snippets: [SpeechSnippet]
    @State private var cue = ""
    @State private var text = ""
    @State private var error: String?

    private var cueClean: String { cue.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
    private var canAdd: Bool { cueClean.count >= 2 && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        Section {
            ForEach(snippets) { s in
                VStack(alignment: .leading, spacing: 2) {
                    Text(s.cue)
                    Text(s.text.count > 80 ? String(s.text.prefix(80)) + "…" : s.text).font(.footnote).foregroundStyle(.secondary)
                }
            }
            .onDelete { at in
                let next = snippets.enumerated().filter { !at.contains($0.offset) }.map(\.element)
                Task { await save(next) }
            }
            TextField(tr("Cue, e.g. my calendar link"), text: $cue)
            TextField(tr("Text"), text: $text)
            Button(tr("Add")) { add() }.disabled(!canAdd)
        } header: { Text(tr(SettingsTree.Voice.snippets)) } footer: {
            Text(error ?? tr("Say the cue while dictating and its text goes in instead; a dictation of only the cue becomes the whole text."))
        }
    }

    private func add() {
        let c = cueClean
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard canAdd else { return }
        cue = ""
        text = ""
        let next = (snippets.filter { $0.cue.lowercased() != c.lowercased() } + [SpeechSnippet(cue: c, text: t)]).sorted { $0.cue.localizedCompare($1.cue) == .orderedAscending }
        Task { await save(next) }
    }

    private func save(_ next: [SpeechSnippet]) async {
        guard let api = store.api else { return }
        let before = snippets
        snippets = next
        error = nil
        do {
            snippets = try await api.saveDictationPrefs(["snippets": next.map(\.json)]).snippets
        } catch {
            snippets = before
            self.error = error.localizedDescription
        }
    }
}
