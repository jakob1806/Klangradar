// Erstellt von Claude Code (07.12.2026)
import XCTest
@testable import KlangradarNative

final class MusicTasteTests: XCTestCase {
    func testListenedHidesArtistsWithoutKlangradarEntity() throws {
        let data = Data("""
        {"listened":[
          {"name":"Ohne Eintrag","rank":1,"person_id":null,"ensemble_id":null},
          {"name":"Anton Bruckner","rank":2,"person_id":"11111111-1111-1111-1111-111111111111"},
          {"name":"BRSO","rank":3,"ensemble_id":"22222222-2222-2222-2222-222222222222"}
        ]}
        """.utf8)
        let taste = try XCTUnwrap(MusicTaste(json: JSONDecoder().decode(JSONObject.self, from: data)))
        XCTAssertEqual(taste.listened.map(\.name), ["Anton Bruckner", "BRSO"])
    }

    func testJournalEntryWithoutTitleUsesWorkThenVenue() {
        var entry = ConcertJournalEntry()
        XCTAssertEqual(entry.displayTitle, "Konzertabend")
        entry.venue = JournalPick(kind: .venue, entityID: nil, name: "Isarphilharmonie")
        XCTAssertEqual(entry.displayTitle, "Isarphilharmonie")
        entry.program = [JournalPick(kind: .work, entityID: nil, name: "Sinfonie Nr. 7")]
        XCTAssertEqual(entry.displayTitle, "Sinfonie Nr. 7")
        entry.title = "Mein Abend"
        XCTAssertEqual(entry.displayTitle, "Mein Abend")
    }
}
