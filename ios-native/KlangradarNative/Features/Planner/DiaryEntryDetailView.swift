// Erstellt von Claude Code (07.12.2026): Leseansicht für Tagebucheinträge,
// aufgebaut wie die Konzertseite (Bild oben, Titel, Fakten, Abschnitte).
// Bearbeitet wird über das Drei-Punkte-Menü oben rechts.
import SwiftUI

/// Eigener Eintrag (Konzert, das nicht in Klangradar steht).
struct JournalEntryDetailView: View {
    let entryID: UUID
    @State private var entry: ConcertJournalEntry?
    @State private var photos: [UUID: URL] = [:]
    @State private var isLoading = true
    @State private var showsEditor = false

    init(entryID: UUID, initial: ConcertJournalEntry? = nil) {
        self.entryID = entryID
        _entry = State(initialValue: initial)
    }

    var body: some View {
        DiaryDetailScaffold(title: entry?.displayTitle ?? "", date: entry?.startsAt, photoPaths: entry?.photoPaths ?? [],
                            onEdit: entry == nil ? nil : { showsEditor = true }) {
            fallbackArtwork
        } content: {
            if let entry {
                facts(entry)
                DiaryNoteSection(note: entry.note)
                if !entry.program.isEmpty { program(entry.program) }
                if !entry.participants.isEmpty { participants(entry.participants) }
            } else if isLoading {
                ProgressView("Eintrag wird geladen …").frame(maxWidth: .infinity).padding(.vertical, 40)
            } else {
                ContentUnavailableView("Eintrag nicht verfügbar", systemImage: "book.closed",
                                       description: Text("Der Eintrag konnte nicht geladen werden. Bitte versuche es erneut."))
            }
        }
        .sheet(isPresented: $showsEditor) {
            NavigationStack { ConcertJournalEditor(existing: entry) { Task { await load() } } }
        }
        .task { await load() }
    }

    private func load() async {
        if let fresh = await JournalAPI.entries().first(where: { $0.id == entryID }) { entry = fresh }
        isLoading = false
        if let entry { photos = await JournalAPI.photoURLs(for: entry.participants) }
    }

    @ViewBuilder private var fallbackArtwork: some View {
        if let url = entry?.participants.lazy.compactMap({ $0.entityID.flatMap { photos[$0] } }).first {
            CachedAsyncImage(url: url) { phase in
                if let image = phase.image { image.resizable().scaledToFill() } else { DiaryPlaceholderArtwork() }
            }
        } else {
            DiaryPlaceholderArtwork()
        }
    }

    @ViewBuilder private func facts(_ entry: ConcertJournalEntry) -> some View {
        if entry.venue != nil || entry.durationMinutes != nil {
            LiquidGlassSurface(cornerRadius: 24) {
                VStack(spacing: 0) {
                    if let venue = entry.venue {
                        link(venue) { DiaryFactRow(icon: "mappin.and.ellipse", title: venue.name, subtitle: venue.detail, showsChevron: venue.entityID != nil) }
                    }
                    if entry.venue != nil, entry.durationMinutes != nil { Divider().padding(.leading, 54) }
                    if let minutes = entry.durationMinutes {
                        DiaryFactRow(icon: "clock", title: ConcertJournalEditor.durationText(minutes), subtitle: nil)
                    }
                }
            }
        }
    }

    private func program(_ works: [JournalPick]) -> some View {
        DiarySection("Programm") {
            LiquidGlassSurface(cornerRadius: 24) {
                VStack(spacing: 0) {
                    ForEach(Array(works.enumerated()), id: \.offset) { index, work in
                        link(work) {
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 7) {
                                    if let detail = work.detail {
                                        Text(detail).font(.subheadline.weight(.semibold)).foregroundStyle(KlangradarTheme.accent)
                                    }
                                    Text(work.name.cleanedWorkTitle).font(.title3.weight(.semibold))
                                        .multilineTextAlignment(.leading)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                                Spacer(minLength: 0)
                                if work.entityID != nil { chevron }
                            }
                            .padding(18)
                            .contentShape(.rect)
                        }
                        if index < works.count - 1 { Divider().padding(.leading, 18) }
                    }
                }
            }
        }
    }

    private func participants(_ people: [JournalPick]) -> some View {
        DiarySection("Mitwirkende") {
            LiquidGlassSurface(cornerRadius: 22) {
                VStack(spacing: 0) {
                    ForEach(Array(people.enumerated()), id: \.offset) { index, person in
                        link(person) {
                            HStack(spacing: 12) {
                                SocialAvatar(name: person.name, url: person.entityID.flatMap { photos[$0] }, size: 44)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(person.name).font(.headline).multilineTextAlignment(.leading)
                                    if let role = person.role ?? (person.kind == .ensemble ? "Ensemble" : nil) {
                                        Text(role).font(.subheadline).foregroundStyle(.secondary)
                                    }
                                }
                                Spacer(minLength: 8)
                                if person.entityID != nil { chevron }
                            }
                            .padding(16)
                            .contentShape(.rect)
                        }
                        if index < people.count - 1 { Divider().padding(.leading, 72) }
                    }
                }
            }
        }
    }

    private var chevron: some View {
        Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
    }

    /// Nur Einträge mit Stammdaten führen weiter; frei eingetippte Namen nicht.
    @ViewBuilder private func link<Label: View>(_ pick: JournalPick, @ViewBuilder label: () -> Label) -> some View {
        if let id = pick.entityID {
            NavigationLink(value: EntityRoute(kind: pick.kind, identifier: id.uuidString.lowercased())) { label() }
                .buttonStyle(.plain)
        } else {
            label()
        }
    }
}

/// Eintrag zu einem Konzert aus Klangradar.
struct EventDiaryDetailView: View {
    let event: ConcertEvent
    /// Von der Konzertseite aus geöffnet führt „Zum Konzert“ nur im Kreis.
    var showsEventLink = true
    var onChange: (DiaryEntry) -> Void = { _ in }
    @State private var entry: DiaryEntry
    @State private var stars = 0
    @State private var showsEditor = false

    init(event: ConcertEvent, entry: DiaryEntry, showsEventLink: Bool = true, onChange: @escaping (DiaryEntry) -> Void = { _ in }) {
        self.event = event
        self.showsEventLink = showsEventLink
        self.onChange = onChange
        _entry = State(initialValue: entry)
    }

    var body: some View {
        DiaryDetailScaffold(title: event.title, subtitle: event.subtitle, date: event.startDate, photoPaths: entry.photoPaths,
                            onEdit: { showsEditor = true }) {
            EventHeroArtwork(event: event)
        } content: {
            if stars > 0 {
                HStack(spacing: 4) {
                    ForEach(1...5, id: \.self) { index in
                        Image(systemName: index <= stars ? "star.fill" : "star").foregroundStyle(.orange)
                    }
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Deine Bewertung: \(stars) von 5 Sternen")
            }
            facts
            DiaryNoteSection(note: entry.note)
            if showsEventLink {
                NavigationLink(value: event) {
                    LiquidGlassSurface(cornerRadius: 22) {
                        DiaryFactRow(icon: "music.note.list", title: "Zum Konzert", subtitle: "Programm, Mitwirkende und Spielstätte", showsChevron: true)
                    }
                }
                .buttonStyle(.plain)
            }
        }
        .sheet(isPresented: $showsEditor) {
            NavigationStack {
                DiaryEditorView(event: event) { saved in
                    entry = saved
                    onChange(saved)
                    Task { await loadStars() }
                }
            }
        }
        .task {
            if let fresh = await PlannerAPI.diaryEntry(eventID: event.id) { entry = fresh }
            await loadStars()
        }
    }

    private var facts: some View {
        let rows = [("mappin.and.ellipse", event.venueName, "Spielstätte"),
                    ("person.2", entry.companions, "Begleitung"),
                    ("fork.knife", entry.restaurant, "Essen"),
                    ("figure.walk", entry.otherPlaces, "Weitere Orte")].filter { !$0.1.isEmpty }
        return LiquidGlassSurface(cornerRadius: 24) {
            VStack(spacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                    DiaryFactRow(icon: row.0, title: row.1, subtitle: row.2)
                    if index < rows.count - 1 { Divider().padding(.leading, 54) }
                }
            }
        }
    }

    private func loadStars() async {
        guard let repository = SocialStore.shared.repository, let token = SocialStore.shared.token,
              let ratings = try? await repository.eventRatings(event.id, token: token) else { return }
        stars = ratings.mine?.stars ?? 0
    }
}

// MARK: - Bausteine

/// Gemeinsames Gerüst: gleiche Maße, Abstände und Knöpfe wie EventDetailView.
private struct DiaryDetailScaffold<Artwork: View, Content: View>: View {
    let title: String
    var subtitle: String? = nil
    let date: Date?
    let photoPaths: [String]
    let onEdit: (() -> Void)?
    @ViewBuilder let artwork: () -> Artwork
    @ViewBuilder let content: () -> Content
    @State private var photoURLs: [String: URL] = [:]
    @State private var fullScreenImage: FullScreenImageReference?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        GeometryReader { screen in
            let topInset = max(screen.safeAreaInsets.top, 20)
            ScrollView {
                VStack(spacing: 0) {
                    hero(width: screen.size.width, height: (screen.size.width > 700 ? 460 : 305) + topInset, topInset: topInset)
                    VStack(alignment: .leading, spacing: 28) {
                        titleBlock
                        content()
                        if photoPaths.count > 1 { gallery }
                    }
                    .padding(KlangradarTheme.pagePadding)
                    .padding(.bottom, 36)
                    .frame(maxWidth: 760, alignment: .leading)
                    .frame(maxWidth: .infinity)
                }
                .containerRelativeFrame(.horizontal)
            }
            .ignoresSafeArea(edges: .top)
        }
        .background { KlangradarBackground().ignoresSafeArea() }
        .background { SwipeBackEnabler().allowsHitTesting(false) }
        .edgeSwipeBack { dismiss() }
        .navigationBarBackButtonHidden()
        .toolbar(.hidden, for: .navigationBar)
        .toolbar(.hidden, for: .tabBar)
        .fullScreenCover(item: $fullScreenImage) { FullScreenImageViewer(image: $0) }
        .task(id: photoPaths) {
            for path in photoPaths where photoURLs[path] == nil { photoURLs[path] = await PlannerAPI.signedPhotoURL(path) }
        }
    }

    private func hero(width: CGFloat, height: CGFloat, topInset: CGFloat) -> some View {
        Group {
            if let path = photoPaths.first {
                photo(path)
            } else {
                artwork()
            }
        }
        .frame(width: width, height: height)
        .clipped()
        .overlay {
            LinearGradient(colors: [.black.opacity(0.56), .clear, .black.opacity(0.18)], startPoint: .top, endPoint: .bottom)
                .allowsHitTesting(false)
        }
        .contentShape(.rect)
        .onTapGesture { if let path = photoPaths.first { open(path) } }
        .overlay(alignment: .top) {
            HStack(spacing: 10) {
                Button { dismiss() } label: { heroIcon("chevron.left") }.accessibilityLabel("Zurück")
                Spacer()
                if let onEdit {
                    Menu {
                        Button("Bearbeiten", systemImage: "pencil", action: onEdit)
                    } label: { heroIcon("ellipsis") }
                    .accessibilityLabel("Weitere Aktionen")
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, topInset + 10)
        }
    }

    private func heroIcon(_ name: String) -> some View {
        Image(systemName: name).font(.headline).foregroundStyle(.white).frame(width: 44, height: 44)
            .background { LiquidGlassSurface(cornerRadius: 22, tint: .black.opacity(0.22), isInteractive: true) { Color.clear } }
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(title.count < 50 ? .title.bold() : .title2.bold()).fixedSize(horizontal: false, vertical: true)
            if let subtitle, !subtitle.isEmpty { Text(subtitle).font(.title3).foregroundStyle(.secondary) }
            if let date {
                Label(KlangradarDateTime.string(date, format: "EEEE, d. MMMM yyyy, HH:mm"), systemImage: "calendar").font(.headline)
            }
        }
    }

    private var gallery: some View {
        DiarySection("Fotos") {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                ForEach(photoPaths, id: \.self) { path in
                    Button { open(path) } label: {
                        Color.clear.aspectRatio(1, contentMode: .fit)
                            .overlay { photo(path) }
                            .clipShape(.rect(cornerRadius: 14, style: .continuous))
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Foto vergrößern")
                }
            }
        }
    }

    private func photo(_ path: String) -> some View {
        CachedAsyncImage(url: photoURLs[path]) { phase in
            if let image = phase.image { image.resizable().scaledToFill() } else { Color.secondary.opacity(0.15) }
        }
    }

    private func open(_ path: String) {
        if let url = photoURLs[path] { fullScreenImage = FullScreenImageReference(url: url, title: title) }
    }
}

private struct DiarySection<Content: View>: View {
    let title: String
    let content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title2.bold())
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct DiaryNoteSection: View {
    let note: String

    var body: some View {
        if !note.isEmpty {
            DiarySection("Gedanken") {
                Text(note).font(.system(.body, design: .serif)).lineSpacing(4).textSelection(.enabled)
            }
        }
    }
}

private struct DiaryFactRow: View {
    let icon: String
    let title: String
    let subtitle: String?
    var showsChevron = false

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon).font(.headline).foregroundStyle(KlangradarTheme.accent).frame(width: 28)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.headline).multilineTextAlignment(.leading)
                if let subtitle, !subtitle.isEmpty { Text(subtitle).font(.subheadline).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 0)
            if showsChevron { Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary) }
        }
        .padding(16)
        .contentShape(.rect)
    }
}

private struct DiaryPlaceholderArtwork: View {
    var body: some View {
        LinearGradient(colors: [KlangradarTheme.accent, .purple.opacity(0.7)], startPoint: .topLeading, endPoint: .bottomTrailing)
            .overlay { Image(systemName: "book.closed.fill").font(.system(size: 64)).foregroundStyle(.white.opacity(0.6)) }
    }
}
