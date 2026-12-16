import CoreLocation
import UserNotifications

/// Kandidat für die passive Besuchs-Erkennung: ein gemerktes Event mit
/// bekannter Spielstätte, dessen Beginn innerhalb des Überwachungsfensters
/// liegt (siehe `UserRepository.upcomingFavoritesWithVenue`).
struct AttendanceCandidate: Sendable {
    let eventID: UUID
    let title: String
    let startDate: Date
    let venueID: UUID
}

/// Nutzerwunsch: statt eines Standort-Checks, der das manuelle "Als besucht
/// markieren" blockiert (siehe EventDetailView), läuft die Standort-
/// Erkennung jetzt passiv im Hintergrund per Geofencing. Seit 16.12.2026
/// (Nutzerwunsch): Ist man bei einem gemerkten Konzert zur Konzertzeit vor
/// Ort, zählt es automatisch als erlebt; nach dem Konzert folgt eine
/// Mitteilung, die den Tagebuch-Eintrag vorbefüllt öffnet.
///
/// Bewusst kein fortlaufendes Standort-Tracking: `startMonitoring(for:)`
/// weckt die App nur beim Betreten einer der (max. 20 gleichzeitig
/// erlaubten) überwachten Regionen, unabhängig davon, ob die App läuft.
@MainActor
final class AttendanceLocationMonitor: NSObject, CLLocationManagerDelegate, ObservableObject {
    static let shared = AttendanceLocationMonitor()

    nonisolated static let notificationCategoryID = "ATTENDANCE_CONFIRM"
    nonisolated static let eventIDUserInfoKey = "attendanceEventID"
    nonisolated static let eventTitleUserInfoKey = "attendanceTitle"
    nonisolated static let journalCategoryID = "ATTENDANCE_JOURNAL"
    nonisolated static let journalStartUserInfoKey = "attendanceStart"
    private static let metaKey = "attendance.regionMeta"

    struct PendingConfirmation: Identifiable {
        let eventID: UUID
        let title: String
        var id: UUID { eventID }
    }

    @Published var pendingConfirmation: PendingConfirmation?
    /// Nach dem Konzert: Tagebuch-Eintrag vorbefüllt öffnen.
    @Published var pendingJournal: ConcertJournalEntry?

    private let manager = CLLocationManager()
    private var repository: UserRepository?
    private weak var auth: AuthStore?
    private var regionMeta: [String: (eventID: UUID, title: String, start: Date)] = [:]

    private override init() {
        super.init()
        loadMeta()
        manager.delegate = self
        // WICHTIG: `allowsBackgroundLocationUpdates = true` NICHT setzen —
        // das ist nur für fortlaufende Standort-Updates (startUpdatingLocation)
        // im Hintergrund nötig und stürzt ohne den Background-Mode
        // "location" im Info.plist sofort ab (NSInternalInconsistencyException,
        // bereits einmal live reproduziert). Geofencing per
        // startMonitoring(for:) braucht das NICHT — laut Apple weckt
        // CoreLocation die App beim Betreten einer überwachten Region auch
        // im Hintergrund/nach Terminierung, unabhängig von diesem Flag.
    }

    func configure(repository: UserRepository?, auth: AuthStore) {
        self.repository = repository
        self.auth = auth
    }

    func requestAlwaysAuthorizationIfNeeded() {
        switch manager.authorizationStatus {
        case .notDetermined, .authorizedWhenInUse:
            manager.requestAlwaysAuthorization()
        default:
            break
        }
    }

    /// Aktualisiert die überwachten Regionen anhand der gemerkten,
    /// bevorstehenden Events der Nutzerin. iOS erlaubt maximal 20 gleich-
    /// zeitig überwachte Regionen pro App — deshalb bewusst auf Events
    /// begrenzt, die in den nächsten 24h beginnen oder gerade laufen.
    func refresh() async {
        for region in manager.monitoredRegions { manager.stopMonitoring(for: region) }
        regionMeta.removeAll()

        guard manager.authorizationStatus == .authorizedAlways,
              let repository, let auth, let userID = auth.userID, let token = auth.accessToken else { return }
        let candidates = (try? await repository.upcomingFavoritesWithVenue(userID: userID, token: token)) ?? []

        var resolvedVenues: [UUID: VenueLocation] = [:]
        for candidate in candidates.prefix(18) {
            let venue: VenueLocation?
            if let cached = resolvedVenues[candidate.venueID] {
                venue = cached
            } else {
                venue = try? await repository.venueLocation(id: candidate.venueID)
                if let venue { resolvedVenues[candidate.venueID] = venue }
            }
            guard let venue else { continue }
            let identifier = "attendance-\(candidate.eventID.uuidString)"
            let region = CLCircularRegion(center: venue.coordinate, radius: 150, identifier: identifier)
            region.notifyOnEntry = true
            region.notifyOnExit = false
            manager.startMonitoring(for: region)
            regionMeta[identifier] = (candidate.eventID, candidate.title, candidate.startDate)
            // Schon vor Ort, wenn die Überwachung startet → kein „Betreten“.
            manager.requestState(for: region)
        }
        saveMeta()
    }

    // Die App kann beim Betreten neu gestartet werden — Zuordnung merken.
    private func saveMeta() {
        let list = regionMeta.map { ["id": $0.key, "event": $0.value.eventID.uuidString, "title": $0.value.title, "start": $0.value.start.timeIntervalSince1970] as [String: Any] }
        UserDefaults.standard.set(list, forKey: Self.metaKey)
    }

    private func loadMeta() {
        let list = UserDefaults.standard.array(forKey: Self.metaKey) as? [[String: Any]] ?? []
        for item in list {
            guard let id = item["id"] as? String, let event = (item["event"] as? String).flatMap(UUID.init(uuidString:)),
                  let title = item["title"] as? String, let start = item["start"] as? Double else { continue }
            regionMeta[id] = (event, title, Date(timeIntervalSince1970: start))
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didDetermineState state: CLRegionState, for region: CLRegion) {
        guard state == .inside else { return }
        let identifier = region.identifier
        Task { @MainActor in await handleEntry(identifier: identifier) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        let identifier = region.identifier
        Task { @MainActor in await handleEntry(identifier: identifier) }
    }

    @MainActor
    private func handleEntry(identifier: String) async {
        guard let meta = regionMeta[identifier] else { return }
        let now = Date()
        // Wunsch 16.12.2026: Gemerkt + zur Konzertzeit vor Ort = erlebt.
        // Fenster: 1h vor bis 3h nach Beginn (Einlass bis Schluss), damit
        // ein späterer Besuch am selben Ort nicht zählt.
        guard now >= meta.start.addingTimeInterval(-3600), now <= meta.start.addingTimeInterval(3 * 3600) else { return }
        guard let repository, let auth, let userID = auth.userID, let token = auth.accessToken else { return }
        if (try? await repository.hasAttended(eventID: meta.eventID, userID: userID, token: token)) != true {
            try? await repository.setAttended(eventID: meta.eventID, attended: true, attendedAt: meta.start, verificationType: "location", userID: userID, token: token)
        }
        await scheduleJournalReminder(eventID: meta.eventID, title: meta.title, start: meta.start)
    }

    /// Nach dem Konzert (ca. Beginn + 2½ h) einmalig ans Tagebuch erinnern.
    private func scheduleJournalReminder(eventID: UUID, title: String, start: Date) async {
        let identifier = "attendance-journal-\(eventID.uuidString)"
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests()
        guard !pending.contains(where: { $0.identifier == identifier }) else { return }
        let content = UNMutableNotificationContent()
        content.title = "Wie war „\(title)“?"
        content.body = "Du warst dort — als erlebt eingetragen. Halte deine Eindrücke im Konzerttagebuch fest."
        content.sound = .default
        content.categoryIdentifier = Self.journalCategoryID
        content.userInfo = [Self.eventIDUserInfoKey: eventID.uuidString, Self.eventTitleUserInfoKey: title,
                            Self.journalStartUserInfoKey: String(start.timeIntervalSince1970)]
        let fire = max(start.addingTimeInterval(150 * 60), Date().addingTimeInterval(60))
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: fire.timeIntervalSinceNow, repeats: false)
        try? await center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: trigger))
    }

    func presentJournal(title: String, start: Date) {
        pendingJournal = ConcertJournalEntry(title: title, startsAt: start)
    }

    func presentConfirmation(eventID: UUID, title: String) {
        pendingConfirmation = PendingConfirmation(eventID: eventID, title: title)
    }

    func confirmPendingAttendance(accepted: Bool) async {
        guard let pending = pendingConfirmation else { return }
        pendingConfirmation = nil
        guard accepted, let repository, let auth, let userID = auth.userID, let token = auth.accessToken else { return }
        try? await repository.setAttended(eventID: pending.eventID, attended: true, attendedAt: nil, verificationType: "location", userID: userID, token: token)
        Haptics.strong()
    }
}
