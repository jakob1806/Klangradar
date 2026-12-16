// Erstellt von Claude Code (16.12.2026): Gedächtnis der Platzerkennung.
//
// Korrigiert jemand nach dem Ticket-Scan Bereich/Reihe/Platz/Eingang, sucht
// SeatMemory im erkannten Ticket-Text die Bezeichnung direkt vor dem
// korrigierten Wert („Stuhl 12“ → „stuhl“ = Platz) und merkt sie sich:
//  * lokal sofort (nächster Scan erkennt die Bezeichnung),
//  * gemeinsam auf dem Server – nur die Bezeichnung und ihre Art, nie Werte,
//    Namen oder Ticketnummern. Ab zwei Personen gilt eine Bezeichnung für alle.
import Foundation

final class SeatMemory: @unchecked Sendable {
    static let shared = SeatMemory()

    private let lock = NSLock()
    private var labels: [String: SeatParser.Kind]
    private static let storageKey = "seatMemory.labels"

    /// Text des letzten Scans (für den Abgleich beim Speichern).
    private(set) var lastScan: (text: String, parsed: ConcertSeat)?

    init(defaults: UserDefaults = .standard) {
        let raw = defaults.dictionary(forKey: Self.storageKey) as? [String: String] ?? [:]
        labels = raw.compactMapValues(SeatParser.Kind.init(rawValue:))
    }

    func kind(for key: String) -> SeatParser.Kind? {
        lock.lock(); defer { lock.unlock() }
        return labels[key]
    }

    func remember(scanText: String, parsed: ConcertSeat) {
        lock.lock(); lastScan = (scanText, parsed); lock.unlock()
    }

    func merge(_ remote: [String: SeatParser.Kind]) {
        lock.lock()
        for (key, kind) in remote where SeatParser.dictionary[key] == nil { labels[key] = kind }
        lock.unlock()
        persist()
    }

    @discardableResult
    func learn(_ label: String, as kind: SeatParser.Kind) -> Bool {
        let key = SeatParser.key(label)
        guard Self.isLearnable(key), SeatParser.dictionary[key] == nil else { return false }
        lock.lock()
        let changed = labels[key] != kind
        labels[key] = kind
        lock.unlock()
        if changed { persist() }
        return changed
    }

    private func persist() {
        lock.lock(); let raw = labels.mapValues(\.rawValue); lock.unlock()
        UserDefaults.standard.set(raw, forKey: Self.storageKey)
    }

    static func isLearnable(_ key: String) -> Bool {
        key.count >= 2 && key.count <= 20
            && key.range(of: #"^[a-zäöüß\-]+$"#, options: .regularExpression) != nil
            && !SeatParser.stopwords.contains(key)
            && !SeatParser.exclusions.contains(where: { key.contains($0) })
    }

    private func isLearnableLabel(_ key: String, _ kind: SeatParser.Kind) -> Bool {
        Self.isLearnable(key) && SeatParser.dictionary[key] == nil && self.kind(for: key) != kind
    }

    /// Bezeichnungen, die sich aus der Korrektur ableiten lassen.
    static func lessons(scanText: String, parsed: ConcertSeat, final: ConcertSeat) -> [(label: String, kind: SeatParser.Kind)] {
        let fields: [(SeatParser.Kind, String, String)] = [
            (.area, final.block, parsed.block), (.row, final.row, parsed.row),
            (.seat, final.seat, parsed.seat), (.entrance, final.entrance, parsed.entrance),
        ]
        var result: [(String, SeatParser.Kind)] = []
        let lines = scanText.components(separatedBy: .newlines)
        for (kind, value, before) in fields {
            let v = value.trimmingCharacters(in: .whitespaces)
            guard !v.isEmpty, v != before.trimmingCharacters(in: .whitespaces), v.count <= 12 else { continue }
            for line in lines {
                let tokens = line.split(whereSeparator: { " \t|/,;".contains($0) }).map(String.init)
                guard let index = tokens.firstIndex(where: { SeatParser.key($0) == SeatParser.key(v) }), index > 0 else { continue }
                let label = SeatParser.key(tokens[index - 1])
                if isLearnable(label), SeatParser.dictionary[label] != kind { result.append((label, kind)); break }
            }
        }
        return result
    }

    /// Nach dem Speichern im Ticket-Editor aufrufen.
    func learnFromCorrection(final: ConcertSeat, repository: UserRepository?, token: String?) {
        guard let scan = lastScan else { return }
        var lessons = Self.lessons(scanText: scan.text, parsed: scan.parsed, final: final)
        // Selbst eingetragene Bezeichnungen („Stuhl“, „Loge“) gelten auch.
        for (label, kind) in [(final.seatLabel, SeatParser.Kind.seat), (final.rowLabel, .row),
                              (final.blockLabel, .area), (final.entranceLabel, .entrance)] {
            let key = SeatParser.key(label)
            if !key.isEmpty, isLearnableLabel(key, kind) { lessons.append((key, kind)) }
        }
        guard !lessons.isEmpty else { return }
        let provider = SeatParser.provider(of: scan.text).rawValue
        for lesson in lessons { learn(lesson.label, as: lesson.kind) }
        guard let repository, let token else { return }
        Task.detached {
            for lesson in lessons {
                let _: JSONValue? = try? await repository.client.rpc("learn_seat_label", parameters: [
                    "p_label": .string(lesson.label), "p_kind": .string(lesson.kind.rawValue), "p_provider": .string(provider),
                ], accessToken: token)
            }
        }
    }

    /// Gemeinsam gelernte Bezeichnungen laden (einmal pro App-Start).
    private var loadedRemote = false
    private func markLoaded() -> Bool {
        lock.lock(); defer { lock.unlock() }
        let skip = loadedRemote; loadedRemote = true; return skip
    }
    func loadShared(repository: UserRepository?) async {
        let skip = markLoaded()
        guard !skip, let repository else { return }
        let rows: [JSONObject] = (try? await repository.client.rpc("seat_label_dictionary")) ?? []
        var remote: [String: SeatParser.Kind] = [:]
        for row in rows {
            if let label = row.string("label"), let kind = row.string("kind").flatMap(SeatParser.Kind.init(rawValue:)) {
                remote[label] = kind
            }
        }
        if !remote.isEmpty { merge(remote) }
    }
}
