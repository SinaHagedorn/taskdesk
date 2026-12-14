import XCTest
@testable import Taskdesk

/// The chat holds still while the person reads: every case of web/chatscroll.cases.json, the same cases
/// web/chatscroll.test.ts and the Android app's ChatScrollTest run.
final class ChatScrollTests: XCTestCase {
    struct Cases: Decodable {
        var atBottom: [AtBottom]
        var newSince: [NewSince]
        var cardTop: [CardTop]
        struct AtBottom: Decodable { var name: String; var scrollHeight: Double; var scrollTop: Double; var clientHeight: Double; var want: Bool }
        struct Ev: Decodable { var kind: String; var hidden: String? }
        struct NewSince: Decodable { var name: String; var seen: Int?; var events: [Ev]; var want: Int }
        struct CardTop: Decodable { var name: String; var offsetTop: Double; var height: Double; var clientHeight: Double; var want: Double? }
    }

    private func cases() throws -> Cases {
        let url = try XCTUnwrap(Bundle(for: ChatScrollTests.self).url(forResource: "chatscroll.cases", withExtension: "json"))
        return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
    }

    func testAtBottom() throws {
        for c in try cases().atBottom {
            XCTAssertEqual(ChatScroll.atBottom(scrollHeight: c.scrollHeight, scrollTop: c.scrollTop, clientHeight: c.clientHeight), c.want, c.name)
        }
    }

    func testNewSince() throws {
        for c in try cases().newSince {
            // The phone listener leaves rewound rows out before they reach the app.
            let kinds = c.events.filter { $0.hidden == nil }.map(\.kind)
            let seen = c.seen.map { s in c.events.prefix(s).filter { $0.hidden == nil }.count }
            XCTAssertEqual(ChatScroll.newSince(kinds, seen: seen), c.want, c.name)
        }
    }

    func testCardTop() throws {
        for c in try cases().cardTop {
            XCTAssertEqual(ChatScroll.cardTop(offsetTop: c.offsetTop, height: c.height, clientHeight: c.clientHeight).map { Double($0) }, c.want, c.name)
        }
    }
}
