// Erstellt von Claude Code (13.12.2026): eigene Erinnerungen pro Konzert –
// Zeitpunkt frei wählbar (Schnellauswahl oder Datum/Uhrzeit), optional mit
// Notiz. Lokale Mitteilungen auf dem iPhone, kein Server nötig.
import SwiftUI
import UserNotifications

struct ConcertReminder: Codable, Identifiable, Hashable {
    var id: String { "concert-reminder-\(eventID.uuidString)-\(Int(date.timeIntervalSince1970))" }
    let eventID: UUID
    let date: Date
    var note: String?
}

@MainActor
enum ConcertReminderStore {
    private static let key = "concertReminders"

    static func all() -> [ConcertReminder] {
        guard let data = UserDefaults.standard.data(forKey: key),
              let list = try? JSONDecoder().decode([ConcertReminder].self, from: data) else { return [] }
        return list.filter { $0.date > .now }
    }

    static func reminders(for eventID: UUID) -> [ConcertReminder] {
        all().filter { $0.eventID == eventID }.sorted { $0.date < $1.date }
    }

    private static func save(_ list: [ConcertReminder]) {
        if let data = try? JSONEncoder().encode(list) { UserDefaults.standard.set(data, forKey: key) }
    }

    static func add(_ reminder: ConcertReminder, title: String, venue: String?, start: Date?, slug: String) async -> Bool {
        let center = UNUserNotificationCenter.current()
        let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        guard granted else { return false }
        let content = UNMutableNotificationContent()
        content.title = title
        var lines: [String] = []
        if let start {
            lines.append(KlangradarDateTime.string(start, format: "EEEE, d. MMMM · HH:mm") + " Uhr" + (venue.map { " · \($0)" } ?? ""))
        }
        if let note = reminder.note, !note.isEmpty { lines.append(note) }
        content.body = lines.joined(separator: "\n")
        content.sound = .default
        content.userInfo = ["route": "/event/\(slug)"]
        content.threadIdentifier = "concert-\(reminder.eventID.uuidString)"
        let components = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: reminder.date)
        let request = UNNotificationRequest(identifier: reminder.id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: components, repeats: false))
        do { try await center.add(request) } catch { return false }
        var list = all().filter { $0.id != reminder.id }
        list.append(reminder)
        save(list)
        return true
    }

    static func remove(_ reminder: ConcertReminder) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [reminder.id])
        save(all().filter { $0.id != reminder.id })
    }
}

struct ConcertReminderSheet: View {
    let event: ConcertEvent
    var onChange: () -> Void = {}
    @Environment(\.dismiss) private var dismiss
    @State private var reminders: [ConcertReminder] = []
    @State private var customDate = Date.now.addingTimeInterval(3600)
    @State private var note = ""
    @State private var showsDenied = false
    @State private var justAdded: Date?

    private struct Preset: Identifiable {
        let id: String
        let label: String
        let symbol: String
        let date: (Date) -> Date?
    }

    private var presets: [Preset] {
        [
            Preset(id: "1w", label: "1 Woche vorher", symbol: "calendar", date: { $0.addingTimeInterval(-7 * 86_400) }),
            Preset(id: "3d", label: "3 Tage vorher", symbol: "calendar.badge.clock", date: { $0.addingTimeInterval(-3 * 86_400) }),
            Preset(id: "1d", label: "Am Vortag, 18:00", symbol: "moon.stars", date: { start in
                Calendar.current.date(bySettingHour: 18, minute: 0, second: 0, of: start.addingTimeInterval(-86_400))
            }),
            Preset(id: "day", label: "Am Konzerttag, 10:00", symbol: "sun.max", date: { start in
                Calendar.current.date(bySettingHour: 10, minute: 0, second: 0, of: start)
            }),
            Preset(id: "3h", label: "3 Stunden vorher", symbol: "clock", date: { $0.addingTimeInterval(-3 * 3600) }),
            Preset(id: "1h", label: "1 Stunde vorher", symbol: "figure.walk", date: { $0.addingTimeInterval(-3600) }),
        ]
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 14) {
                        CachedAsyncImage(url: event.primaryImageURL, maxPixel: 200) { phase in
                            if let image = phase.image { image.resizable().scaledToFill() }
                            else { KlangradarTheme.accent.opacity(0.15).overlay { Image(systemName: "music.note").foregroundStyle(KlangradarTheme.accent) } }
                        }
                        .frame(width: 60, height: 60)
                        .clipShape(.rect(cornerRadius: 12, style: .continuous))
                        VStack(alignment: .leading, spacing: 3) {
                            Text(event.title).font(.headline).lineLimit(2)
                            if let start = event.startDate {
                                Text(KlangradarDateTime.string(start, format: "EEEE, d. MMMM · HH:mm") + " Uhr")
                                    .font(.subheadline).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                }

                if !reminders.isEmpty {
                    Section("Deine Erinnerungen") {
                        ForEach(reminders) { reminder in
                            HStack(spacing: 12) {
                                Image(systemName: "bell.fill")
                                    .foregroundStyle(.white)
                                    .frame(width: 32, height: 32)
                                    .background(KlangradarTheme.accent, in: .rect(cornerRadius: 8, style: .continuous))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(KlangradarDateTime.string(reminder.date, format: "EEEE, d. MMMM · HH:mm") + " Uhr").font(.body.weight(.medium))
                                    Text(relative(reminder.date)).font(.caption).foregroundStyle(.secondary)
                                    if let note = reminder.note, !note.isEmpty {
                                        Text(note).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                                    }
                                }
                                Spacer()
                                if justAdded == reminder.date {
                                    Image(systemName: "checkmark.circle.fill").foregroundStyle(.green).transition(.scale.combined(with: .opacity))
                                }
                            }
                            .swipeActions {
                                Button("Löschen", systemImage: "trash", role: .destructive) { remove(reminder) }
                            }
                        }
                    }
                }

                if let start = event.startDate {
                    Section {
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                            ForEach(presets) { preset in
                                let date = preset.date(start)
                                let available = date.map { $0 > .now } ?? false
                                let active = date.map { d in reminders.contains { abs($0.date.timeIntervalSince(d)) < 60 } } ?? false
                                Button {
                                    guard let date else { return }
                                    if let existing = reminders.first(where: { abs($0.date.timeIntervalSince(date)) < 60 }) { remove(existing) }
                                    else { Task { await add(date) } }
                                } label: {
                                    VStack(alignment: .leading, spacing: 8) {
                                        Image(systemName: active ? "checkmark.circle.fill" : preset.symbol)
                                            .font(.title3)
                                            .foregroundStyle(active ? Color.white : KlangradarTheme.accent)
                                        Text(preset.label).font(.subheadline.weight(.semibold))
                                            .foregroundStyle(active ? Color.white : Color.primary)
                                            .multilineTextAlignment(.leading)
                                    }
                                    .frame(maxWidth: .infinity, minHeight: 74, alignment: .topLeading)
                                    .padding(12)
                                    .background(active ? AnyShapeStyle(KlangradarTheme.accent) : AnyShapeStyle(Color(uiColor: .tertiarySystemFill)), in: .rect(cornerRadius: 14, style: .continuous))
                                }
                                .buttonStyle(.plain)
                                .disabled(!available)
                                .opacity(available ? 1 : 0.35)
                            }
                        }
                        .listRowInsets(EdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12))
                        .listRowBackground(Color.clear)
                    } header: {
                        Text("Schnell wählen")
                    }

                    Section {
                        DatePicker("Zeitpunkt", selection: $customDate, in: Date.now...start, displayedComponents: [.date, .hourAndMinute])
                            .datePickerStyle(.graphical)
                            .tint(KlangradarTheme.accent)
                        TextField("Notiz (optional), z. B. „Karten ausdrucken“", text: $note, axis: .vertical)
                            .lineLimit(1...3)
                        Button {
                            Task { await add(customDate, note: note) }
                        } label: {
                            Label("Erinnerung hinzufügen", systemImage: "bell.badge.fill")
                                .font(.headline).frame(maxWidth: .infinity).frame(height: 44)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(KlangradarTheme.accent)
                        .listRowSeparator(.hidden)
                    } header: {
                        Text("Eigene Zeit")
                    } footer: {
                        Text("Die Erinnerung kommt als Mitteilung auf dieses iPhone – auch ohne Internet.")
                    }
                }
            }
            .navigationTitle("Erinnerung")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }
            .alert("Mitteilungen sind aus", isPresented: $showsDenied) {
                Button("Einstellungen öffnen") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
                Button("Abbrechen", role: .cancel) {}
            } message: {
                Text("Erlaube Klangradar Mitteilungen in den iPhone-Einstellungen, damit Erinnerungen ankommen.")
            }
            .onAppear {
                reminders = ConcertReminderStore.reminders(for: event.id)
                if let start = event.startDate { customDate = max(.now.addingTimeInterval(3600), start.addingTimeInterval(-86_400)) }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private func relative(_ date: Date) -> String {
        guard let start = event.startDate else { return "" }
        let minutes = Int(start.timeIntervalSince(date) / 60)
        if minutes < 60 { return "\(minutes) Min. vor Beginn" }
        if minutes < 24 * 60 { return "\(minutes / 60) Std. vor Beginn" }
        let days = minutes / (24 * 60)
        return days == 1 ? "1 Tag vor Beginn" : "\(days) Tage vor Beginn"
    }

    private func add(_ date: Date, note: String? = nil) async {
        let trimmed = note?.trimmingCharacters(in: .whitespacesAndNewlines)
        let reminder = ConcertReminder(eventID: event.id, date: date, note: trimmed?.isEmpty == false ? trimmed : nil)
        let ok = await ConcertReminderStore.add(reminder, title: "Erinnerung: \(event.title)", venue: event.venues?.name, start: event.startDate, slug: event.slug)
        guard ok else { showsDenied = true; return }
        Haptics.confirm()
        self.note = ""
        withAnimation(.snappy) {
            reminders = ConcertReminderStore.reminders(for: event.id)
            justAdded = date
        }
        onChange()
    }

    private func remove(_ reminder: ConcertReminder) {
        ConcertReminderStore.remove(reminder)
        Haptics.soft()
        withAnimation(.snappy) { reminders = ConcertReminderStore.reminders(for: event.id) }
        onChange()
    }
}
