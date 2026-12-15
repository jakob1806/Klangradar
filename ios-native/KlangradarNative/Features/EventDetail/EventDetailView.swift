import SwiftUI
import UIKit
import CoreLocation

struct EventDetailView: View {
    let event: ConcertEvent
    let repository: any EventRepository
    let contentRepository: any ContentRepository

    @State private var detail: JSONObject?
    @State private var showsShareToFriends = false
    @State private var isLoading = true
    @State private var loadError: String?
    @State private var isOfflineCopy = false
    @State private var showsRecap = false
    @State private var showsReminder = false
    @State private var showsDuplicateMerge = false
    @State private var hasReminders = false
    @State private var fullScreenImage: FullScreenImageReference?
    @State private var showsAllOtherDates = false
    @State private var showsAllParticipants = false
    @State private var isAttended = false
    @State private var planComposer: PlanComposerMode?
    @State private var calendarTrigger = false

    enum PlanComposerMode: Int, Identifiable {
        case plan, ask
        var id: Int { rawValue }
    }
    @State private var isUpdatingAttendance = false
    @State private var attendanceError: String?
    /// Anreise und Wetter nur bei Konzerten, die man besucht (geplant, Abo
    /// oder Platz/Ticket hinterlegt) – Nutzerwunsch 02.11.2026.
    @State private var willAttend = false
    @State private var locationRequester = LocationRequester()
    @State private var showsLocationConfirmation = false
    @EnvironmentObject private var favorites: FavoriteStore
    @EnvironmentObject private var reportStore: ReportStore
    @EnvironmentObject private var genreFilter: GenreFilterRouter
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        GeometryReader { screen in
            ScrollView {
                VStack(spacing: 0) {
                    detailHero(
                        // iPad/breite Fenster: höher, damit Porträts nicht nur
                        // als schmaler Streifen erscheinen.
                        height: (screen.size.width > 700 ? 460 : 305) + max(screen.safeAreaInsets.top, 20),
                        topInset: max(screen.safeAreaInsets.top, 20)
                    )

                    // CollapsingVStack statt LazyVStack: leere Abschnitte (kein
                    // Programm, keine Termine …) erzeugen keine 28-pt-Lücken.
                    CollapsingVStack(spacing: 28) {
                        titleBlock

                        if let detail {
                            // In einem Block ohne Zwischenabstand: leere Zeilen
                            // (keine Freunde/Bewertungen) erzeugten sonst je 28 pt
                            // Leerraum (Nutzermeldung 25.10.2026).
                            // Leere Bausteine (kein Hinweis, kein Abo, kein
                            // Tagebuch) dürfen keinen Abstand erzeugen –
                            // sonst klafft zwischen Kategorie und Ort eine
                            // große Lücke (Nutzermeldung 27.10.2026).
                            CollapsingVStack(spacing: 14) {
                                // 08.11.2026: Am Konzerttag steht das Ticket ganz oben.
                                if SeatCard.isConcertDay(event) {
                                    SeatCard(event: event, detail: detail, placement: .concertDay)
                                }
                                VStack(alignment: .leading, spacing: 0) {
                                    FriendsAttendingRow(event: event, shareURL: (detail.string("ticket_url") ?? detail.string("website_url")).flatMap(URL.init(string:)))
                                    EventRatingSection(event: event)
                                    FriendTasteRow(event: event)
                                    genres(detail)
                                }
                                CastChangeBanner(eventID: event.id)
                                EventSubscriptionsRow(event: event, repository: repository, contentRepository: contentRepository)
                                DiaryEntryCard(event: event)
                                essentialFacts(detail)
                            }

                            if let description = detail.string("description_de"), !description.isEmpty {
                                section("Zum Konzert") {
                                    Text(description).font(.body).lineSpacing(4)
                                }
                            }

                            otherDates(detail)
                            program(detail)
                            PrepareSection(event: event, detail: detail)
                            // Bis zu 4 Mitwirkende stehen schon unter "Wer spielt?".
                            if !PerformerBriefs.replacesParticipantList(detail) { participants(detail) }
                            ticketDetails(detail)
                            if isOfflineCopy {
                                Label("Offline – gespeicherter Stand. Ticket und Platz sind auf deinem iPhone.", systemImage: "wifi.slash")
                                    .font(.subheadline).foregroundStyle(.secondary)
                                    .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Color(uiColor: .secondarySystemGroupedBackground), in: .rect(cornerRadius: 14, style: .continuous))
                                    .padding(.horizontal, 16)
                            }
                            CalendarConflictNote(event: event).padding(.horizontal, 16)
                            SeatCard(event: event, detail: detail)
                            // 14.11.2026: auch bei gemerkten Konzerten (Merken = „ich gehe
                            // wahrscheinlich hin“) – sonst fehlten Route und Restaurants.
                            if willAttend || favorites.ids.contains(event.id) {
                                EveningPlanSection(event: event, detail: detail)
                            }
                            accessibility(detail)
                            venue(detail)
                            similarEvents(detail)
                            source(detail)
                            ReportContentLink(entityType: "event", entityID: event.id.uuidString)
                        } else if isLoading {
                            ProgressView("Details werden geladen …")
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 40)
                        } else {
                            ContentUnavailableView(
                                "Details nicht verfügbar",
                                systemImage: "exclamationmark.triangle",
                                description: Text(loadError ?? "Für diese Veranstaltung liegen derzeit keine Detaildaten vor.")
                            )
                        }
                    }
                    .padding(KlangradarTheme.pagePadding)
                    .padding(.bottom, 36)
                    .frame(maxWidth: 760)
                    .frame(maxWidth: .infinity)
                }
                .containerRelativeFrame(.horizontal)
            }
            .ignoresSafeArea(edges: .top)
        }
        .background { KlangradarBackground().ignoresSafeArea() }
        .background { SwipeBackEnabler().allowsHitTesting(false) }
        .edgeSwipeBack { dismiss() }
        .sheet(isPresented: $showsShareToFriends) {
            ShareEventToFriendsSheet(eventID: event.id, eventTitle: event.title)
        }
        .coachContext(CoachContext(kind: .event, title: event.title,
                                   detail: [event.startDate.map { KlangradarDateTime.string($0, format: "d. MMMM yyyy, HH:mm") }, event.venues?.name].compactMap { $0 }.joined(separator: ", ")))
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let detail { ticketBar(detail) }
        }
        .navigationBarBackButtonHidden()
        .toolbar(.hidden, for: .navigationBar)
        .toolbar(.hidden, for: .tabBar)
        .fullScreenCover(item: $fullScreenImage) { FullScreenImageViewer(image: $0) }
        .confirmationDialog("Standort stimmt mit der Spielstätte überein", isPresented: $showsLocationConfirmation, titleVisibility: .visible) {
            Button("Ja, als besucht markieren") { Task { await confirmLocationAttendance() } }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Warst du bei diesem Konzert? Der Standort allein bestätigt keinen Besuch.")
        }
        .alert("Besuch konnte nicht gespeichert werden", isPresented: Binding(
            get: { attendanceError != nil },
            set: { if !$0 { attendanceError = nil } }
        )) { Button("OK", role: .cancel) { attendanceError = nil } } message: {
            Text(attendanceError ?? "Bitte versuche es erneut.")
        }
        .sheet(isPresented: $showsReminder) {
            ConcertReminderSheet(event: event) { hasReminders = !ConcertReminderStore.reminders(for: event.id).isEmpty }
        }
        .sheet(isPresented: $showsDuplicateMerge) {
            DuplicateMergeSheet(event: event) { keptID in
                // Dieser Eintrag wurde ausgeblendet: zurück zur Liste.
                if keptID != event.id { dismiss() }
            }
        }
        .onAppear { hasReminders = !ConcertReminderStore.reminders(for: event.id).isEmpty }
        .sheet(isPresented: $showsRecap) {
            ConcertRecapSheet(event: event, program: recapProgram)
        }
        .task {
            EngagementLogger.shared.logView(eventID: event.id)
            async let attendance: Void = loadAttendance()
            async let attending: Void = loadWillAttend()
            do {
                if let base = try await repository.eventDetailBase(slug: event.slug) {
                    detail = base
                    isLoading = false
                    let enriched = await repository.enrichingDetail(base)
                    detail = enriched
                    // Konzerttag offline (18.11.2026): gemerkte/geplante Konzerte der
                    // nächsten Tage lokal sichern.
                    if OfflineConcertCache.shouldKeep(start: event.startDate),
                       willAttend || favorites.ids.contains(event.id) || SharedSeatStore.seat(forSlug: event.slug) != nil {
                        OfflineConcertCache.save(enriched, slug: event.slug)
                    }
                }
            } catch {
                if let cached = OfflineConcertCache.load(slug: event.slug) {
                    detail = cached
                    isOfflineCopy = true
                } else {
                    loadError = error.localizedDescription
                }
            }
            isLoading = false
            await attendance
            await attending
        }
    }

    /// Auf breiten Bildschirmen (iPad) würde ein bildschirmbreites Füllbild
    /// Porträts auf Brust/Schultern zuschneiden (Nutzermeldung 27.10.2026).
    /// Dort: unscharfe Füllung über die volle Breite, das eigentliche Bild
    /// scharf in Inhaltsbreite darüber.
    @ViewBuilder private func heroArtwork(width: CGFloat, height: CGFloat) -> some View {
        if width > 700 {
            ZStack {
                EventHeroArtwork(event: event)
                    .frame(width: width, height: height)
                    .blur(radius: 40)
                    .overlay(Color.black.opacity(0.12))
                    .clipped()
                EventHeroArtwork(event: event)
                    .frame(width: min(width, max(760, height * 1.5)), height: height)
                    .clipped()
                    .shadow(color: .black.opacity(0.25), radius: 24)
            }
            .frame(width: width, height: height)
            .clipped()
        } else {
            EventHeroArtwork(event: event)
                .frame(width: width, height: height)
                .clipped()
        }
    }

    private func detailHero(height: CGFloat, topInset: CGFloat) -> some View {
        GeometryReader { proxy in
            heroArtwork(width: proxy.size.width, height: height)
                .contentShape(.rect)
                .onTapGesture {
                    if let url = event.primaryImageURL {
                        fullScreenImage = FullScreenImageReference(url: url, title: event.title)
                    }
                }
                .accessibilityAddTraits(.isButton)
                .accessibilityLabel("Bild von \(event.title) vergrößern")
                .overlay {
                    LinearGradient(
                        colors: [.black.opacity(0.56), .clear, .black.opacity(0.18)],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                }
                .overlay(alignment: .top) {
                    HStack(spacing: 10) {
                        heroButton(systemImage: "chevron.left", label: "Zurück") { dismiss() }
                        Spacer()
                        ShareLink(item: event.shareURL, subject: Text(event.title), message: Text(shareText)) {
                            heroButtonLabel(systemImage: "square.and.arrow.up").offset(y: -1.5)
                        }
                        .accessibilityLabel("Teilen")
                        heroButton(
                            systemImage: favorites.ids.contains(event.id) ? "heart.fill" : "heart",
                            label: "Favorit"
                        ) { Task { await favorites.toggle(event.id) } }
                        // 13.12.2026: eigene Erinnerung mit frei wählbarer Zeit.
                        if (event.startDate ?? .distantPast) > .now {
                            heroButton(
                                systemImage: hasReminders ? "bell.badge.fill" : "bell",
                                label: hasReminders ? "Erinnerungen bearbeiten" : "Erinnerung einstellen"
                            ) { showsReminder = true }
                        }
                        // Nutzerwunsch 24.10.2026: Kalender, Teilen und Freunde
                        // in einem "…"-Menü statt drei einzelner Knöpfe.
                        Menu {
                            if (event.startDate ?? .distantPast) > .now && reportStore.auth.userID != nil {
                                Section("Mit Freunden") {
                                    Button("An Freunde senden", systemImage: "paperplane") { showsShareToFriends = true }
                                    Button("Konzertabend planen", systemImage: "person.2") { planComposer = .plan }
                                    Button("Wer kommt mit?", systemImage: "questionmark.bubble") { planComposer = .ask }
                                }
                            }
                            if calendarEventInput() != nil {
                                Button("Zum Kalender hinzufügen", systemImage: "calendar.badge.plus") { calendarTrigger = true }
                            }
                            // SharePlay (02.11.2026): im FaceTime-Anruf öffnet sich
                            // die Konzertseite bei allen Teilnehmenden.
                            Button("Per SharePlay ansehen", systemImage: "shareplay") {
                                Task { await ConcertTogetherActivity(slug: event.slug, title: event.title).startOrShare() }
                            }
                            if isAttended || (event.startDate ?? .distantFuture) < .now {
                                Button("Rückblick teilen", systemImage: "photo.on.rectangle.angled") { showsRecap = true }
                            }
                            if (event.startDate ?? .distantPast) > .now {
                                Button(favorites.ids.contains(event.id) ? "Restkarten-Alarm an" : "Bei Restkarten melden",
                                       systemImage: favorites.ids.contains(event.id) ? "bell.fill" : "bell") {
                                    Task { await favorites.toggle(event.id) }
                                }
                            }
                            if reportStore.auth.userID != nil {
                                Button("Doppelter Eintrag?", systemImage: "square.on.square") { showsDuplicateMerge = true }
                            }
                        } label: {
                            heroButtonLabel(systemImage: "ellipsis")
                        }
                        .accessibilityLabel("Weitere Aktionen")
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, topInset + 10)
                    .frame(width: proxy.size.width)
                }
        }
        .frame(height: height)
        .accessibilityHidden(false)
    }

    private func heroButton(systemImage: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { heroButtonLabel(systemImage: systemImage) }
            .accessibilityLabel(label)
    }

    // Nutzerfeedback: "etwas mehr im Apple-Stil, z.B. Liquid Glass" — nutzt
    // jetzt dieselbe LiquidGlassSurface-Komponente wie die Buttons auf der
    // Karte statt eines eigens hier gebauten Material+Scrim-Stapels; die
    // dunkle Abdunkelung über dem Foto bleibt über den tint-Parameter erhalten.
    private func heroButtonLabel(systemImage: String) -> some View {
        Image(systemName: systemImage)
            .font(.headline)
            .foregroundStyle(.white)
            .frame(width: 44, height: 44)
            .background {
                LiquidGlassSurface(cornerRadius: 22, tint: .black.opacity(0.22), isInteractive: true) { Color.clear }
            }
    }

    private var titleBlock: some View {
        titleBlockContent
            .sheet(item: $planComposer) { mode in
                NavigationStack { PlanComposerView(event: event, quickAsk: mode == .ask) }
            }
            .modifier(AddToCalendarPresenter(input: calendarEventInput(), trigger: $calendarTrigger))
    }

    private func titleFont(for title: String) -> Font {
        switch title.count {
        case ..<50: return .title.bold()
        case ..<90: return .system(size: 25, weight: .bold)
        default: return .system(size: 23, weight: .bold)
        }
    }

    private var titleBlockContent: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(event.title)
                // Nutzerfeedback: Überschrift in der Detailansicht war zu
                // groß — .title statt .largeTitle, bleibt fett/prominent,
                // wirkt aber weniger überdimensioniert bei langen Titeln.
                // 06.11.2026: lange Titel (z. B. BRSO-Programmtitel) eine bzw.
                // zwei Stufen kleiner, nie gekürzt.
                .font(titleFont(for: event.title))
                .fixedSize(horizontal: false, vertical: true)
            if let subtitle = event.subtitle, !subtitle.isEmpty {
                Text(subtitle).font(.title3).foregroundStyle(.secondary)
            }
            if let date = event.startDate {
                Label(
                    KlangradarDateTime.string(date, format: "EEEE, d. MMMM yyyy, HH:mm"),
                    systemImage: "calendar"
                )
                .font(.headline)
            }
        }
    }

    /// Komponisten des Programms für die Rückblick-Karte.
    private var recapProgram: String? {
        guard let detail else { return nil }
        var names: [String] = []
        for row in detail.objects("event_works") {
            guard let full = row.object("works")?.object("persons")?.string("full_name"),
                  let last = full.split(separator: " ").last.map(String.init), !names.contains(last) else { continue }
            names.append(last)
        }
        return names.isEmpty ? nil : names.prefix(4).joined(separator: " · ")
    }

    @MainActor
    private func loadWillAttend() async {
        guard (event.startDate ?? .distantPast) > .now.addingTimeInterval(-4 * 3600) else { return }
        if SharedSeatStore.seat(forSlug: event.slug) != nil { willAttend = true; return }
        if await PlannerAPI.plannedEventIDs().contains(event.id) { willAttend = true; return }
        willAttend = await PlannerAPI.subscriptionEventIDs()[event.id] != nil
    }

    private func loadAttendance() async {
        guard let repository = reportStore.repository,
              let userID = reportStore.auth.userID,
              let token = reportStore.auth.accessToken else { return }
        isAttended = (try? await repository.hasAttended(eventID: event.id, userID: userID, token: token)) ?? false
    }

    /// Generated by Claude Code — ersetzt den früheren separaten
    /// "Standort"-Button: Beim Markieren als besucht wird, sofern eine
    /// Spielstätte mit Koordinaten vorliegt, zuerst der Standort geprüft
    /// (führt bei Übereinstimmung zum Bestätigungsdialog); ohne
    /// Standortdaten oder beim Zurücknehmen wird weiterhin direkt
    /// umgeschaltet.
    @MainActor
    private func markAttended() async {
        if !isAttended, event.venues?.id != nil {
            await checkLocation()
        } else {
            await toggleAttendance()
        }
    }

    @MainActor
    private func toggleAttendance() async {
        guard !isUpdatingAttendance,
              let repository = reportStore.repository,
              let userID = reportStore.auth.userID,
              let token = reportStore.auth.accessToken else { return }
        let newValue = !isAttended
        isUpdatingAttendance = true
        isAttended = newValue
        defer { isUpdatingAttendance = false }
        do {
            try await repository.setAttended(eventID: event.id, attended: newValue, attendedAt: event.startDate, userID: userID, token: token)
            // Generated by Claude Code — Check-in ist ein besonderer Moment
            // für Nutzer:innen, entsprechend deutliches Feedback nur beim
            // Markieren als besucht, nicht beim Zurücknehmen.
            if newValue { Haptics.strong() }
        } catch {
            isAttended.toggle()
            attendanceError = error.localizedDescription
        }
    }

    @MainActor
    private func checkLocation() async {
        guard let venueID = event.venues?.id, let repository = reportStore.repository else { return }
        isUpdatingAttendance = true
        defer { isUpdatingAttendance = false }
        do {
            async let venueTask = repository.venueLocation(id: venueID)
            let coordinate = try await locationRequester.requestOnce()
            guard let venue = try await venueTask else { throw LocationRequestError.unavailable }
            let current = CLLocation(latitude: coordinate.latitude, longitude: coordinate.longitude)
            let destination = CLLocation(latitude: venue.latitude, longitude: venue.longitude)
            let distance = current.distance(from: destination)
            guard distance <= 500 else {
                attendanceError = "Du bist ungefähr \(Int(distance.rounded())) Meter von der Spielstätte entfernt. Manuell markieren ist weiterhin möglich."
                return
            }
            showsLocationConfirmation = true
        } catch { attendanceError = error.localizedDescription }
    }

    @MainActor
    private func confirmLocationAttendance() async {
        guard let repository = reportStore.repository,
              let userID = reportStore.auth.userID,
              let token = reportStore.auth.accessToken else { return }
        isUpdatingAttendance = true
        defer { isUpdatingAttendance = false }
        do {
            try await repository.setAttended(eventID: event.id, attended: true, attendedAt: event.startDate, verificationType: "location", userID: userID, token: token)
            isAttended = true
            Haptics.strong()
        } catch { attendanceError = error.localizedDescription }
    }

    /// Nutzeranfrage: Genre-Chips sollen antippbar sein — ein Tap filtert die
    /// Suche auf dieses Genre (Parität zur Flutter-App, siehe
    /// GenreFilterRouter). Nur echte Genres aus event_genres haben eine ID
    /// und sind deshalb tappbar; `category` ist ein freies Textfeld ohne
    /// eigene ID und bleibt als reines Label stehen.
    @ViewBuilder private func genres(_ value: JSONObject) -> some View {
        let tappableGenres: [(id: UUID, label: String)] = {
            var seen = Set<String>()
            return value.objects("event_genres").compactMap { row -> (id: UUID, label: String)? in
                guard let genre = row.object("genres"),
                      let idString = genre.string("id"), let id = UUID(uuidString: idString),
                      let label = genre.string("label_de"), !label.isEmpty
                else { return nil }
                return (id, label)
            }
            .filter { seen.insert($0.label).inserted }
            .sorted { $0.label < $1.label }
        }()
        let category = value.string("category").flatMap { $0.isEmpty ? nil : $0 }
        let showsCategory = category.map { c in !tappableGenres.contains { $0.label == c } } ?? false

        if !tappableGenres.isEmpty || showsCategory {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    if showsCategory, let category {
                        genreChip(category, tappable: false)
                    }
                    ForEach(tappableGenres, id: \.id) { genre in
                        Button { genreFilter.request(id: genre.id, label: genre.label) } label: {
                            genreChip(genre.label, tappable: true)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
    }

    /// `tappable` steuert nur die Optik (Akzentfarbe statt neutralem
    /// Material) — sichtbare Unterscheidung, welche Chips zur gefilterten
    /// Suche führen und welche (category, ohne eigene ID) reine Labels sind.
    private func genreChip(_ label: String, tappable: Bool) -> some View {
        Text(label)
            .font(.caption.weight(.semibold))
            .foregroundStyle(tappable ? KlangradarTheme.accent : .primary)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(tappable ? KlangradarTheme.accent.opacity(0.14) : .clear, in: .capsule)
            .background(.thinMaterial, in: .capsule)
    }

    private func essentialFacts(_ value: JSONObject) -> some View {
        LiquidGlassSurface(cornerRadius: 24) {
            VStack(spacing: 0) {
                if let venue = value.object("venues") {
                    factRow(
                        icon: "mappin.and.ellipse",
                        title: venue.string("name") ?? event.venueName,
                        subtitle: address(venue)
                    )
                }
                if value.object("venues") != nil, value.integer("duration_minutes") != nil { Divider().padding(.leading, 54) }
                if let minutes = value.integer("duration_minutes") {
                    factRow(
                        icon: "clock",
                        title: "\(minutes) Minuten",
                        subtitle: value.bool("has_intermission") == true ? "Mit Pause" : nil
                    )
                }
                if isOperaEvent(value), let language = value.string("performance_language") {
                    Divider().padding(.leading, 54)
                    factRow(icon: "captions.bubble", title: "Sprache", subtitle: language)
                }
                if let audience = value.string("target_audience") {
                    Divider().padding(.leading, 54)
                    factRow(icon: "person.2", title: "Publikum", subtitle: audience)
                }
            }
        }
    }

    private func factRow(icon: String, title: String, subtitle: String?) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon)
                .font(.headline)
                .foregroundStyle(KlangradarTheme.accent)
                .frame(width: 28)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.headline)
                if let subtitle, !subtitle.isEmpty { Text(subtitle).font(.subheadline).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 0)
        }
        .padding(16)
    }

    @ViewBuilder private func otherDates(_ value: JSONObject) -> some View {
        let rows = value.objects("_other_dates")
        if !rows.isEmpty {
            section("Weitere Termine") {
                LiquidGlassSurface(cornerRadius: 22) {
                    VStack(spacing: 0) {
                        let visibleRows = showsAllOtherDates ? rows : Array(rows.prefix(5))
                        ForEach(Array(visibleRows.enumerated()), id: \.offset) { index, row in
                            if let otherEvent = event(from: row), let date = otherEvent.startDate {
                                NavigationLink(value: otherEvent) {
                                    HStack(spacing: 14) {
                                        Image(systemName: "calendar")
                                            .foregroundStyle(KlangradarTheme.accent)
                                            .frame(width: 28)
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(KlangradarDateTime.string(date, format: "EEEE"))
                                                .font(.headline)
                                            Text(KlangradarDateTime.string(date, format: "d. MMMM yyyy"))
                                                .font(.subheadline).foregroundStyle(.secondary)
                                        }
                                        Spacer()
                                        Text(KlangradarDateTime.string(date, format: "HH:mm"))
                                            .font(.headline.monospacedDigit())
                                        Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
                                    }
                                    .padding(16)
                                    .contentShape(.rect)
                                }
                                .buttonStyle(.plain)
                                if index < visibleRows.count - 1 { Divider().padding(.leading, 58) }
                            }
                        }
                        if rows.count > 5 {
                            Divider().padding(.leading, 58)
                            Button(showsAllOtherDates ? "Weniger Termine anzeigen" : "Alle \(rows.count) Termine anzeigen") {
                                withAnimation { showsAllOtherDates.toggle() }
                            }
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(KlangradarTheme.accent)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(16)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder private func program(_ value: JSONObject) -> some View {
        let works = value.objects("event_works").sorted { ($0.integer("position") ?? 0) < ($1.integer("position") ?? 0) }
        let notes = value.string("program_notes_de")
        // Bei vielen Quellen enthält description_de bereits eine Komma-
        // Aufzählung der Werke/Komponisten als Fließtext (keine KI-Erfindung,
        // steht so auf der Quellwebsite) — die wird oben in "Zum Konzert"
        // ohnehin schon gezeigt. Ohne strukturiertes Programm hier zusätzlich
        // "Programm wird geprüft" anzuzeigen ist irreführend, da die
        // Information faktisch schon sichtbar ist (Parität zu Flutter, das
        // description_de exakt für diesen Fall als Programm-Ersatz zeigt).
        let hasDescriptionFallback = (value.string("description_de")?.isEmpty == false)
        if !works.isEmpty || notes != nil {
            section("Programm") {
                if !works.isEmpty {
                    LiquidGlassSurface(cornerRadius: 24) {
                        VStack(spacing: 0) {
                            ForEach(Array(works.enumerated()), id: \.offset) { index, link in
                                // Nutzerwunsch 30.10.2026: Pause als eigener Programmpunkt.
                                if link.bool("after_intermission") == true,
                                   index == 0 || works[index - 1].bool("after_intermission") != true {
                                    intermissionRow
                                }
                                programRow(link)
                                // Kein Trenner direkt vor der Pause – die Pause bringt ihre eigenen Linien mit.
                                if index < works.count - 1, !startsSecondHalf(works, at: index + 1) {
                                    Divider().padding(.leading, 18)
                                }
                            }
                        }
                    }
                }
                if let notes, !notes.isEmpty {
                    Text(notes).font(.body).foregroundStyle(.secondary).lineSpacing(4)
                }
            }
        } else if !hasDescriptionFallback {
            section("Programm") {
                VStack(spacing: 14) {
                    if value.string("program_extraction_status") == "not_published" {
                        ContentUnavailableView(
                            "Programm noch nicht veröffentlicht",
                            systemImage: "music.note.list",
                            description: Text("Der Veranstalter nennt derzeit noch keine konkreten Einzelwerke. Klangradar prüft die Quelle regelmäßig erneut.")
                        )
                    } else {
                        ContentUnavailableView(
                            "Programm wird geprüft",
                            systemImage: "music.note.list",
                            description: Text("Die offizielle Quelle wird gerade auf konkrete Einzelwerke geprüft.")
                        )
                    }
                    if let rawURL = value.string("website_url") ?? value.string("ticket_url"),
                       let url = URL(string: rawURL) {
                        Link(destination: url) {
                            Label("Offizielles Programm öffnen", systemImage: "arrow.up.right.square")
                        }
                            .buttonStyle(.bordered)
                    }
                }
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity)
                .background(.thinMaterial, in: .rect(cornerRadius: 22))
            }
        }
    }

    private func startsSecondHalf(_ works: [JSONObject], at index: Int) -> Bool {
        guard works.indices.contains(index), works[index].bool("after_intermission") == true else { return false }
        return index == 0 || works[index - 1].bool("after_intermission") != true
    }

    /// Pause als eigener Programmpunkt (Nutzerfeedback 01.11.2026: graues
    /// Band wirkte wie ein Fehler): Linie – Kapsel "Pause" – Linie, in der
    /// Akzentfarbe, mit Luft nach oben und unten.
    private var intermissionRow: some View {
        HStack(spacing: 12) {
            Capsule().fill(KlangradarTheme.accent.opacity(0.22)).frame(height: 1)
            Text("Pause")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(KlangradarTheme.accent)
                .padding(.horizontal, 14)
                .padding(.vertical, 7)
                .background(KlangradarTheme.accent.opacity(0.1), in: .capsule)
                .fixedSize()
            Capsule().fill(KlangradarTheme.accent.opacity(0.22)).frame(height: 1)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Pause")
    }

    @ViewBuilder private func programRow(_ link: JSONObject) -> some View {
        if let work = link.object("works") {
            VStack(alignment: .leading, spacing: 7) {
                if let composer = work.object("composer"), let name = composer.string("full_name") {
                    if let route = entityRoute(from: composer, kind: .person) {
                        NavigationLink(value: route) {
                            HStack(spacing: 5) {
                                Text(name)
                                Image(systemName: "chevron.right").font(.caption2.bold())
                            }
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(KlangradarTheme.accent)
                        }
                        .buttonStyle(.plain)
                    } else {
                        Text(name)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(KlangradarTheme.accent)
                    }
                }
                Text((work.string("title") ?? "Werk ohne Titel").cleanedWorkTitle)
                    .font(.title3.weight(.semibold))
                    .fixedSize(horizontal: false, vertical: true)

                let details = [work.string("catalog_number"), work.string("key_signature")].compactMap { $0 }.filter { !$0.isEmpty }
                if !details.isEmpty {
                    Text(details.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
                }

                let movements = work.strings("movements")
                if !movements.isEmpty {
                    VStack(alignment: .leading, spacing: 5) {
                        ForEach(Array(movements.enumerated()), id: \.offset) { index, movement in
                            HStack(alignment: .firstTextBaseline, spacing: 9) {
                                Text("\(index + 1).")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(.tertiary)
                                    .frame(width: 20, alignment: .trailing)
                                // Quellen liefern Sätze teils schon nummeriert ("1. Allegro",
                                // "III. Lento", "2. Satz: Adagio") – sonst stünde "1. 1. …" da.
                                Text(movement.replacingOccurrences(of: #"^\s*(\d+|[IVX]+)\.\s*(Satz:\s*)?"#, with: "", options: .regularExpression))
                                    .font(.subheadline)
                            }
                        }
                    }
                    .padding(.top, 3)
                }

            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder private func participants(_ value: JSONObject) -> some View {
        let rows = value.objects("event_participants")
        // Bis zu vier Mitwirkende bleiben eine ruhige Liste; darüber wechselt
        // die Darstellung auf zwei Spalten, damit lange Besetzungen nicht
        // eine endlose Liste ergeben. Auch dort lässt sich alles ein-/
        // ausklappen.
        let listLimit = 4
        let usesGrid = rows.count > listLimit
        let compactLimit = usesGrid ? 6 : listLimit
        let visibleRows = showsAllParticipants ? rows : Array(rows.prefix(compactLimit))
        if !rows.isEmpty {
            section("Mitwirkende") {
                VStack(spacing: 12) {
                    if usesGrid {
                        LazyVGrid(
                            columns: [GridItem(.flexible(), spacing: 10, alignment: .top), GridItem(.flexible(), spacing: 10, alignment: .top)],
                            spacing: 10
                        ) {
                            ForEach(Array(visibleRows.enumerated()), id: \.offset) { _, row in
                                participantGridCell(row)
                            }
                        }
                    } else {
                        LiquidGlassSurface(cornerRadius: 22) {
                            VStack(spacing: 0) {
                                ForEach(Array(visibleRows.enumerated()), id: \.offset) { index, row in
                                    participantLink(row) { participant in participantLabel(row, participant: participant) }
                                    if index < visibleRows.count - 1 { Divider().padding(.leading, 56) }
                                }
                            }
                        }
                    }

                    if rows.count > compactLimit {
                        Button {
                            withAnimation(.easeInOut(duration: 0.24)) {
                                showsAllParticipants.toggle()
                            }
                        } label: {
                            Label(
                                showsAllParticipants ? "Weniger anzeigen" : "Alle \(rows.count) Mitwirkenden anzeigen",
                                systemImage: showsAllParticipants ? "chevron.up" : "chevron.down"
                            )
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.large)
                    }
                }
            }
        }
    }

    @ViewBuilder private func participantLink<Label: View>(
        _ row: JSONObject,
        @ViewBuilder label: (_ participant: (kind: EntityKind, value: JSONObject)) -> Label
    ) -> some View {
        if let participant = participantEntity(row), let route = entityRoute(from: participant.value, kind: participant.kind) {
            NavigationLink(value: route) {
                label(participant)
            }
            .buttonStyle(.plain)
        } else if let participant = participantEntity(row) {
            label(participant)
        }
    }

    private func participantGridCell(_ row: JSONObject) -> some View {
        participantLink(row) { participant in
            LiquidGlassSurface(cornerRadius: 16) {
                HStack(alignment: .top, spacing: 9) {
                    AsyncImage(url: participant.value.string("photo_url").flatMap(URL.init(string:))) { image in
                        image.resizable().scaledToFill()
                    } placeholder: {
                        Circle()
                            .fill(.quaternary)
                            .overlay {
                                Text(initials(participantName(row)))
                                    .font(.caption2.bold())
                                    .foregroundStyle(KlangradarTheme.accent)
                            }
                    }
                    .frame(width: 38, height: 38)
                    .clipShape(.circle)

                    VStack(alignment: .leading, spacing: 2) {
                        Text(participantName(row))
                            .font(.footnote.weight(.semibold))
                            .multilineTextAlignment(.leading)
                            .lineLimit(2)
                        Text(participantRole(row))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.leading)
                            .lineLimit(1)
                        if let parentEnsembleName = parentEnsembleName(row) {
                            Text("Teil von \(parentEnsembleName)")
                                .font(.caption2)
                                .foregroundStyle(.tertiary)
                                .lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .topLeading)
                .contentShape(.rect)
            }
        }
    }

    private func participantLabel(
        _ row: JSONObject,
        participant: (kind: EntityKind, value: JSONObject)
    ) -> some View {
        HStack(spacing: 12) {
            AsyncImage(url: participant.value.string("photo_url").flatMap(URL.init(string:))) { image in
                image.resizable().scaledToFill()
            } placeholder: {
                Circle()
                    .fill(.quaternary)
                    .overlay {
                        Text(initials(participantName(row)))
                            .font(.caption.bold())
                            .foregroundStyle(KlangradarTheme.accent)
                    }
            }
            .frame(width: 44, height: 44)
            .clipShape(.circle)

            VStack(alignment: .leading, spacing: 3) {
                Text(participantName(row)).font(.headline)
                Text(participantRole(row)).font(.subheadline).foregroundStyle(.secondary)
                if let parentEnsembleName = parentEnsembleName(row) {
                    Text("Teil von \(parentEnsembleName)").font(.caption).foregroundStyle(.tertiary)
                }
            }
            Spacer(minLength: 8)
            Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
        }
        .padding(16)
        .contentShape(.rect)
    }

    @ViewBuilder private func ticketDetails(_ value: JSONObject) -> some View {
        let details = [value.string("doors_info"), value.string("discount_info"), value.string("presale_fee_info"), value.string("age_restriction")]
            .compactMap { $0 }.filter { !$0.isEmpty }
        if !details.isEmpty {
            section("Ticketinformationen") {
                LiquidGlassSurface(cornerRadius: 22) {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(details, id: \.self) { Label($0, systemImage: "info.circle") }
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        let links = value.objects("_ticket_links")
        if !links.isEmpty {
            section(links.count > 1 ? "Tickets vergleichen" : "Tickets") {
                VStack(spacing: 10) {
                    ForEach(Array(links.enumerated()), id: \.offset) { _, link in
                        if let rawURL = link.string("url"), let url = URL(string: rawURL) {
                            Link(destination: url) {
                                LiquidGlassSurface(cornerRadius: 18) {
                                    HStack(spacing: 12) {
                                        Image(systemName: "ticket.fill").foregroundStyle(KlangradarTheme.accent)
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(link.object("ticket_providers")?.string("name") ?? "Ticketanbieter").font(.headline).foregroundStyle(.primary)
                                            Text(ticketLinkSummary(link)).font(.caption).foregroundStyle(.secondary)
                                            if let note = link.string("discount_notes"), !note.isEmpty { Text(note).font(.caption2).foregroundStyle(.secondary) }
                                        }
                                        Spacer(); Image(systemName: "arrow.up.right").font(.caption.bold())
                                    }.padding(15)
                                }
                            }.buttonStyle(.plain)
                            .simultaneousGesture(TapGesture().onEnded { EngagementLogger.shared.logTicketClick(eventID: event.id) })
                        }
                    }
                }
            }
        }
    }

    private func ticketLinkSummary(_ link: JSONObject) -> String {
        var parts: [String] = []
        if let min = link.number("price_min"), let max = link.number("price_max"), min != max { parts.append("\(min.formatted())–\(max.formatted()) \(link.string("currency") ?? "EUR")") }
        else if let price = link.number("price_min") ?? link.number("price_max") { parts.append("ab \(price.formatted()) \(link.string("currency") ?? "EUR")") }
        let status: [String: String] = ["available":"Verfügbar", "few_left":"Wenige Tickets", "sold_out":"Ausverkauft", "box_office_only":"Nur Abendkasse", "unknown":"Stand unbekannt"]
        if let raw = link.string("availability_status") { parts.append(status[raw] ?? raw) }
        let discounts = link.strings("discount_categories").map { $0 == "u30" ? "U30" : ($0 == "student" ? "Studierende" : ($0 == "schueler" ? "Schüler:innen" : $0)) }
        if !discounts.isEmpty { parts.append(discounts.joined(separator: ", ")) }
        if let stamp = link.string("price_updated_at").flatMap(FlexibleDateParser.date(from:)) { parts.append("Stand \(KlangradarDateTime.string(stamp, format: "d. MMM, HH:mm"))") }
        return parts.isEmpty ? "Preis und Verfügbarkeit beim Anbieter" : parts.joined(separator: " · ")
    }

    @ViewBuilder private func accessibility(_ value: JSONObject) -> some View {
        if let access = value.object("accessibility") {
            let labels = [
                ("wheelchair", "Rollstuhlgerecht", "figure.roll"),
                ("hearing_loop", "Induktive Höranlage", "ear.badge.waveform"),
                ("sign_language", "Gebärdensprache", "hands.and.sparkles")
            ].filter { access.bool($0.0) == true }
            if !labels.isEmpty {
                section("Barrierefreiheit") {
                    ViewThatFits {
                        HStack { ForEach(labels, id: \.0) { Label($0.1, systemImage: $0.2) } }
                        VStack(alignment: .leading, spacing: 10) { ForEach(labels, id: \.0) { Label($0.1, systemImage: $0.2) } }
                    }
                    .font(.subheadline)
                }
            }
        }
    }

    @ViewBuilder private func venue(_ value: JSONObject) -> some View {
        if let venue = value.object("venues") {
            section("Veranstaltungsort") {
                if let route = entityRoute(from: venue, kind: .venue) {
                    NavigationLink(value: route) {
                        venueLabel(venue)
                    }
                    .buttonStyle(.plain)
                } else {
                    venueLabel(venue)
                }
            }
        }
    }

    private func venueLabel(_ venue: JSONObject) -> some View {
        LiquidGlassSurface(cornerRadius: 24) {
            HStack(alignment: .top, spacing: 14) {
                AsyncImage(url: venue.string("photo_url").flatMap(URL.init(string:))) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Color.secondary.opacity(0.12).overlay { Image(systemName: "building.columns") }
                }
                .frame(width: 82, height: 82)
                .clipShape(.rect(cornerRadius: 18))

                VStack(alignment: .leading, spacing: 5) {
                    Text(venue.string("name") ?? event.venueName).font(.headline)
                    let venueAddress = address(venue)
                    if !venueAddress.isEmpty { Text(venueAddress).font(.subheadline).foregroundStyle(.secondary) }
                    if let description = venue.string("description_de") {
                        Text(description).font(.caption).foregroundStyle(.secondary).lineLimit(3)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.tertiary)
            }
            .padding(16)
            .contentShape(.rect)
        }
    }

    @ViewBuilder private func similarEvents(_ value: JSONObject) -> some View {
        let rows = value.objects("_similar_events")
        let events = rows.compactMap(event(from:))
        if !events.isEmpty {
            section("Ähnliche Veranstaltungen") {
                ScrollView(.horizontal) {
                    LazyHStack(alignment: .top, spacing: 14) {
                        ForEach(events) { item in
                            NavigationLink(value: item) {
                                VStack(alignment: .leading, spacing: 8) {
                                    EventArtwork(event: item)
                                        .frame(width: 200, height: 120)
                                        .clipped()
                                        .clipShape(.rect(cornerRadius: 18))
                                    Text(item.title).font(.headline).lineLimit(2)
                                    Text(item.dateLine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                }
                                .frame(width: 200, alignment: .leading)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
        }
    }

    @ViewBuilder private func source(_ value: JSONObject) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            if let notice = value.string("attribution_notice") {
                if let licenseURLString = value.string("attribution_license_url"), let licenseURL = URL(string: licenseURLString) {
                    Link(notice, destination: licenseURL)
                } else {
                    Text(notice)
                }
            } else {
                Text("Fotograf/Quelle nicht bekannt").italic()
            }
            if let rawDate = value.string("last_verified_at"), let date = FlexibleDateParser.date(from: rawDate) {
                Text("Zuletzt geprüft: \(KlangradarDateTime.string(date, format: "dd.MM.yyyy"))")
            }
            // Generated by Claude Code — Herkunftsangabe der Veranstaltungs-
            // daten (Nutzervorgabe 2026-09-03: "Quellenangaben bei den
            // Konzerten ganz unten, woher es gescraped wurde"). Manuell
            // erfasste Events ohne Quelle zeigen diese Zeile einfach nicht.
            if let sourceName = value.string("_source_name") {
                if let sourceURLString = value.string("_source_url"), let sourceURL = URL(string: sourceURLString) {
                    Link("Veranstaltungsdaten von \(sourceName)", destination: sourceURL)
                } else {
                    Text("Veranstaltungsdaten von \(sourceName)")
                }
            }
        }
        .font(.caption)
        .foregroundStyle(.tertiary)
    }

    /// Ticketleiste (Nutzerwunsch 25.10.2026): links "Besucht", rechts EIN
    /// Ticket-Knopf, der Preis und Verfügbarkeit gleich mit enthält.
    private func ticketBar(_ value: JSONObject) -> some View {
        HStack(spacing: 12) {
            if reportStore.auth.userID != nil { attendanceButton }
            Spacer(minLength: 0)
            ticketButton(value)
        }
        .padding(.horizontal, KlangradarTheme.pagePadding)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial)
        .overlay(alignment: .top) { Divider() }
    }

    /// Kapsel wie der Ticket-Knopf (gleiche Ecken), zurückhaltend; gefüllt
    /// grün, wenn besucht (Nutzerwunsch 25.10.2026).
    private var attendanceButton: some View {
        Button {
            Task { await toggleAttendance() }
        } label: {
            Label(isAttended ? "Besucht" : "Besucht?", systemImage: isAttended ? "checkmark.circle.fill" : "checkmark.circle")
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 16)
                .frame(height: 50)
                .foregroundStyle(isAttended ? Color.white : Color.primary)
                .background(isAttended ? AnyShapeStyle(Color.green) : AnyShapeStyle(Color(uiColor: .systemBackground)), in: .capsule)
                .overlay(Capsule().stroke(isAttended ? Color.clear : Color.primary.opacity(0.12), lineWidth: 1))
                .contentShape(.capsule)
                .animation(.snappy, value: isAttended)
        }
        .buttonStyle(.plain)
        .disabled(isUpdatingAttendance)
        .accessibilityLabel(isAttended ? "Als besucht markiert" : "Als besucht markieren")
    }

    @ViewBuilder private func ticketButton(_ value: JSONObject) -> some View {
        let rawURL = value.string("ticket_url") ?? value.string("website_url")
        let detailLine = [priceText(value), ticketStatus(value.string("remaining_tickets_status"))]
            .compactMap { $0 }.joined(separator: " · ")
        if let rawURL, let url = URL(string: rawURL) {
            // Partnerprogramme (affiliate_rules): Link ggf. umschreiben und als
            // Partnerlink kennzeichnen.
            let link = PartnerStore.shared.ticketLink(for: url)
            Link(destination: link.url) {
                HStack(spacing: 12) {
                    Image(systemName: "ticket.fill").font(.title3)
                    VStack(alignment: .leading, spacing: 1) {
                        // Immer "Tickets kaufen" (Nutzerwunsch 25.10.2026).
                        Text("Tickets kaufen").font(.headline)
                        if !detailLine.isEmpty || link.isAffiliate {
                            Text([detailLine.isEmpty ? nil : detailLine, link.isAffiliate ? "Partnerlink" : nil].compactMap { $0 }.joined(separator: " · "))
                                .font(.caption.weight(.medium))
                                .opacity(0.85)
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                        }
                    }
                }
                .foregroundStyle(.white)
                .padding(.leading, 18)
                .padding(.trailing, 20)
                .frame(height: 50)
                .background(KlangradarTheme.accent, in: .capsule)
            }
            .simultaneousGesture(TapGesture().onEnded { EngagementLogger.shared.logTicketClick(eventID: event.id) })
            .accessibilityLabel(link.isAffiliate ? "Tickets kaufen, Partnerlink" : "Tickets kaufen")
        } else {
            Text("Keine Ticketseite")
                .font(.headline)
                .foregroundStyle(.secondary)
                .padding(.horizontal, 20)
                .frame(height: 50)
                .background(Color(uiColor: .secondarySystemBackground), in: .capsule)
        }
    }

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title2.bold())
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func address(_ venue: JSONObject) -> String {
        [
            venue.string("address_street"),
            [venue.string("address_zip"), venue.string("address_city")].compactMap { $0 }.joined(separator: " ")
        ]
        .compactMap { $0 }
        .filter { !$0.isEmpty }
        .joined(separator: ", ")
    }

    private func participantName(_ row: JSONObject) -> String {
        row.object("persons")?.string("full_name") ?? row.object("ensembles")?.string("name") ?? "Unbekannt"
    }

    private func participantEntity(_ row: JSONObject) -> (kind: EntityKind, value: JSONObject)? {
        if let person = row.object("persons") { return (.person, person) }
        if let ensemble = row.object("ensembles") { return (.ensemble, ensemble) }
        return nil
    }

    /// Nutzeranfrage: Verknüpfung zu einem übergeordneten Ensemble soll auch
    /// hier in der Mitwirkenden-Liste erkennbar sein, nicht erst auf der
    /// eigenen Detailseite der Person/des Ensembles.
    private func parentEnsembleName(_ row: JSONObject) -> String? {
        row.object("persons")?.object("member_of")?.string("name")
            ?? row.object("ensembles")?.object("parent")?.string("name")
    }

    private func initials(_ name: String) -> String {
        name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
    }

    private func entityRoute(from value: JSONObject, kind: EntityKind) -> EntityRoute? {
        guard let identifier = value.string("slug") ?? value.string("id"), !identifier.isEmpty else { return nil }
        return EntityRoute(kind: kind, identifier: identifier)
    }

    private func isOperaEvent(_ value: JSONObject) -> Bool {
        let labels = [value.string("category")]
            + value.objects("event_genres").flatMap { genre in
                [genre.object("genres")?.string("slug"), genre.object("genres")?.string("label_de")]
            }
        return labels.compactMap { $0 }.contains { $0.localizedCaseInsensitiveContains("oper") }
    }

    private func participantRole(_ row: JSONObject) -> String {
        if let roleLabel = row.string("role_label"), !roleLabel.isEmpty { return roleLabel }
        if row.object("ensembles") != nil { return "Ensemble" }
        switch row.string("role") {
        case "dirigent": return "Dirigent:in"
        case "solist": return "Solist:in"
        case "komponist": return "Komponist:in"
        case "chorleiter": return "Chorleitung"
        case "moderator": return "Moderation"
        case let role?: return role.capitalized
        case nil: return "Mitwirkend"
        }
    }

    private func event(from row: JSONObject) -> ConcertEvent? {
        guard
            let id = row.string("id").flatMap(UUID.init(uuidString:)),
            let slug = row.string("slug"),
            let title = row.string("title"),
            let start = row.string("start_datetime")
        else { return nil }

        let venue = row.object("venues")
        let venueID = venue?.string("id").flatMap(UUID.init(uuidString:))
            ?? row.string("venue_id").flatMap(UUID.init(uuidString:))
        let summary = venueID.map {
            VenueSummary(id: $0, name: venue?.string("name") ?? "Ort folgt", photoUrl: venue?.string("photo_url"))
        }
        return ConcertEvent(
            id: id,
            slug: slug,
            title: title,
            subtitle: row.string("subtitle"),
            startDatetime: start,
            imageUrls: row.strings("image_urls"),
            status: row.string("status"),
            venues: summary
        )
    }

    private func ticketStatus(_ status: String?) -> String? {
        switch status {
        case "available": "Tickets verfügbar"
        case "few_left": "Nur noch wenige Tickets"
        case "sold_out": "Ausverkauft"
        case "box_office_only": "Nur Abendkasse"
        default: nil
        }
    }

    private func priceText(_ value: JSONObject) -> String? {
        if value.bool("is_free") == true { return "Kostenlos" }
        guard let minimum = value.number("price_min") else { return nil }
        let currency = value.string("price_currency") ?? "EUR"
        if let maximum = value.number("price_max"), maximum != minimum {
            return "\(formatPrice(minimum))–\(formatPrice(maximum)) \(currency)"
        }
        return "ab \(formatPrice(minimum)) \(currency)"
    }

    private func formatPrice(_ value: Double) -> String {
        value.formatted(.number.precision(.fractionLength(value.rounded() == value ? 0 : 2)))
    }

    private var shareText: String { "\(event.title) · \(event.dateLine)" }

    /// Nutzerwunsch: Kalender-Export für ein einzelnes angeklicktes Konzert.
    /// `detail` liefert Ort/Ticket-Link erst nach dem Laden — vorher wird
    /// der Button einfach ausgeblendet, statt mit unvollständigen Daten zu
    /// exportieren.
    private func calendarEventInput() -> CalendarEventInput? {
        guard let start = event.startDate else { return nil }
        let venueRow = detail?.object("venues")
        let location = venueRow.map { row in
            [row.string("name"), address(row)].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
        } ?? event.venueName
        return CalendarEventInput(
            title: event.title,
            start: start,
            notes: detail?.string("description_de"),
            location: location,
            url: (detail?.string("ticket_url") ?? detail?.string("website_url")).flatMap(URL.init(string:))
        )
    }
}

struct EdgeSwipeBackModifier: ViewModifier {
    let action: () -> Void

    func body(content: Content) -> some View {
        content.simultaneousGesture(
            DragGesture(minimumDistance: 12, coordinateSpace: .global)
                .onEnded { value in
                    let beganAtLeftEdge = value.startLocation.x <= 32
                    let movedRight = value.translation.width >= 70
                    let projectedRight = value.predictedEndTranslation.width >= 110
                    let mostlyHorizontal = abs(value.translation.height) < 90

                    if beganAtLeftEdge, movedRight, projectedRight, mostlyHorizontal {
                        action()
                    }
                }
        )
    }
}

extension View {
    func edgeSwipeBack(action: @escaping () -> Void) -> some View {
        modifier(EdgeSwipeBackModifier(action: action))
    }
}

struct SwipeBackEnabler: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Controller { Controller() }
    func updateUIViewController(_ uiViewController: Controller, context: Context) {
        uiViewController.enableGesture()
    }

    final class Controller: UIViewController {
        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            enableGesture()
        }

        func enableGesture() {
            navigationController?.interactivePopGestureRecognizer?.delegate = nil
            navigationController?.interactivePopGestureRecognizer?.isEnabled = true
        }
    }
}

struct EventHeroArtwork: View {
    let event: ConcertEvent

    var body: some View {
        AsyncImage(url: event.primaryImageURL) { phase in
            switch phase {
            case let .success(image):
                ZStack {
                    Color.black
                    image
                        .resizable()
                        .scaledToFill()
                        .blur(radius: 24)
                        .scaleEffect(1.16)
                        .opacity(0.65)
                    image
                        .resizable()
                        .scaledToFit()
                }
            case .empty:
                placeholder.overlay { ProgressView().tint(.white) }
            case .failure:
                placeholder
            @unknown default:
                placeholder
            }
        }
        .accessibilityHidden(true)
    }

    private var placeholder: some View {
        LinearGradient(
            colors: [KlangradarTheme.deepInk, KlangradarTheme.accent],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
        .overlay {
            Image(systemName: "music.note.list")
                .font(.scaled(46, weight: .light))
                .foregroundStyle(.white.opacity(0.8))
        }
    }
}

/// VStack, der für unsichtbare (0 pt hohe) Kinder keinen Abstand einfügt –
/// für Bausteine, die erst nach dem Laden entscheiden, ob sie etwas zeigen.
struct CollapsingVStack: Layout {
    var spacing: CGFloat = 12

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width
        let sizes = subviews.map { $0.sizeThatFits(ProposedViewSize(width: width, height: nil)) }
        let visible = sizes.filter { $0.height > 0.5 }
        let height = visible.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(visible.count - 1, 0))
        return CGSize(width: width ?? (visible.map(\.width).max() ?? 0), height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        var placedAny = false
        for subview in subviews {
            let size = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            guard size.height > 0.5 else {
                subview.place(at: CGPoint(x: bounds.minX, y: y), proposal: ProposedViewSize(width: bounds.width, height: 0))
                continue
            }
            if placedAny { y += spacing }
            subview.place(at: CGPoint(x: bounds.minX, y: y), proposal: ProposedViewSize(width: bounds.width, height: size.height))
            y += size.height
            placedAny = true
        }
    }
}
