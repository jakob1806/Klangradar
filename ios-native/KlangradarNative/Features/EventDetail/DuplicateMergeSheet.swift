import SwiftUI

// 15.12.2026: Doppelte Konzerteinträge direkt in der App zusammenführen –
// ohne Freigabe der Redaktion. Server prüft selben Tag/Ort, protokolliert
// und erlaubt 24 h lang das Zurücknehmen.

struct DuplicateSuggestion: Identifiable, Hashable, Sendable {
    let id: UUID
    let title: String
    let start: Date?
    let venue: String?
    let imageURL: URL?
    let likely: Bool
}

extension UserRepository {
    func duplicateSuggestions(eventID: UUID, token: String) async throws -> [DuplicateSuggestion] {
        let rows: [JSONObject] = try await client.rpc(
            "event_duplicate_suggestions", parameters: ["p_event_id": .string(eventID.uuidString)], accessToken: token)
        return rows.compactMap { row in
            guard let id = row.uuid("id"), let title = row.string("title") else { return nil }
            return DuplicateSuggestion(id: id, title: title, start: row.date("start_datetime"),
                                       venue: row.string("venue_name"), imageURL: row.url("image_url"),
                                       likely: row.bool("likely") ?? false)
        }
    }

    /// Liefert die ID des behaltenen Termins.
    func mergeEvents(_ eventID: UUID, with otherID: UUID, token: String) async throws -> UUID? {
        let value: JSONValue = try await client.rpc("user_merge_events", parameters: [
            "p_event_id": .string(eventID.uuidString), "p_other_id": .string(otherID.uuidString),
        ], accessToken: token)
        if case let .string(id) = value { return UUID(uuidString: id) }
        return nil
    }

    func undoEventMerge(keptID: UUID, token: String) async throws {
        let _: JSONValue = try await client.rpc("user_undo_event_merge",
                                                parameters: ["p_kept_id": .string(keptID.uuidString)], accessToken: token)
    }
}

struct DuplicateMergeSheet: View {
    let event: ConcertEvent
    /// Wird mit der ID des behaltenen Termins aufgerufen.
    var onMerged: (UUID) -> Void

    @EnvironmentObject private var reportStore: ReportStore
    @Environment(\.dismiss) private var dismiss
    @State private var suggestions: [DuplicateSuggestion] = []
    @State private var loaded = false
    @State private var pending: DuplicateSuggestion?
    @State private var busy = false
    @State private var error: String?
    @State private var keptID: UUID?

    var body: some View {
        NavigationStack {
            List {
                if let keptID {
                    Section {
                        Label("Zusammengeführt", systemImage: "checkmark.circle.fill")
                            .font(.headline).foregroundStyle(.green)
                        Text("Favoriten, Programm und Besetzung wurden übernommen.")
                            .font(.subheadline).foregroundStyle(.secondary)
                        Button("Rückgängig machen", systemImage: "arrow.uturn.backward") {
                            Task { await undo(keptID) }
                        }
                        .disabled(busy)
                    }
                } else {
                    Section {
                        Text("Gleiches Konzert mehrfach in Klangradar? Wähle den doppelten Eintrag – beide werden sofort zu einem zusammengeführt.")
                            .font(.subheadline).foregroundStyle(.secondary)
                    }
                    if loaded && suggestions.isEmpty {
                        ContentUnavailableView("Keine anderen Termine", systemImage: "square.on.square",
                                               description: Text("Am selben Tag und Ort gibt es keinen weiteren Eintrag."))
                    }
                    let likely = suggestions.filter(\.likely)
                    let others = suggestions.filter { !$0.likely }
                    if !likely.isEmpty { Section("Wahrscheinlich doppelt") { ForEach(likely) { row($0) } } }
                    if !others.isEmpty { Section("Am selben Tag und Ort") { ForEach(others) { row($0) } } }
                }
            }
            .overlay { if !loaded { ProgressView() } }
            .navigationTitle("Doppelter Eintrag?")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Fertig") {
                        if let keptID { onMerged(keptID) }
                        dismiss()
                    }
                }
            }
            .confirmationDialog("Mit diesem Eintrag zusammenführen?", isPresented: Binding(
                get: { pending != nil }, set: { if !$0 { pending = nil } }
            ), titleVisibility: .visible, presenting: pending) { other in
                Button("Zusammenführen") { Task { await merge(other) } }
                Button("Abbrechen", role: .cancel) {}
            } message: { other in
                Text("„\(other.title)“ und „\(event.title)“ werden zu einem Termin.")
            }
            .alert("Hat nicht geklappt", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button("OK", role: .cancel) {}
            } message: { Text(error ?? "") }
            .task { await load() }
        }
        .presentationDetents([.medium, .large])
    }

    private func row(_ item: DuplicateSuggestion) -> some View {
        Button { pending = item } label: {
            HStack(spacing: 12) {
                AsyncImage(url: item.imageURL) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Rectangle().fill(.quaternary).overlay(Image(systemName: "music.note").foregroundStyle(.secondary))
                }
                .frame(width: 48, height: 48).clipShape(RoundedRectangle(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.title).font(.subheadline.weight(.semibold)).foregroundStyle(.primary).lineLimit(2)
                    Text([item.start?.formatted(date: .omitted, time: .shortened), item.venue].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer(minLength: 0)
                Image(systemName: "arrow.triangle.merge").foregroundStyle(.tint)
            }
        }
        .disabled(busy)
    }

    private func load() async {
        defer { loaded = true }
        guard let repository = reportStore.repository, let token = reportStore.auth.accessToken else { return }
        suggestions = (try? await repository.duplicateSuggestions(eventID: event.id, token: token)) ?? []
    }

    private func merge(_ other: DuplicateSuggestion) async {
        guard let repository = reportStore.repository, let token = reportStore.auth.accessToken else { return }
        busy = true
        defer { busy = false }
        do {
            keptID = try await repository.mergeEvents(event.id, with: other.id, token: token) ?? event.id
        } catch {
            self.error = "Die Einträge konnten nicht zusammengeführt werden. \(error.localizedDescription)"
        }
    }

    private func undo(_ id: UUID) async {
        guard let repository = reportStore.repository, let token = reportStore.auth.accessToken else { return }
        busy = true
        defer { busy = false }
        do {
            try await repository.undoEventMerge(keptID: id, token: token)
            keptID = nil
            await load()
        } catch {
            self.error = "Rückgängig machen hat nicht geklappt."
        }
    }
}
