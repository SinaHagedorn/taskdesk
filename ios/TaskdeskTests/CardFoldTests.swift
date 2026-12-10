import XCTest
@testable import Taskdesk

/// The open card folds to one line once the person sends something while it stays open: every case of
/// web/cardfold.cases.json, the same cases web/dock.test.ts runs against sentAfterCard and cardFolded (web/dock.ts).
final class CardFoldTests: XCTestCase {
    struct Cases: Decodable { var sent: [Sent]; var folded: [Folded] }
    struct Sent: Decodable { var name: String; var card: String; var n: Int; var events: [Event] }
    /// A chat event of a case; `hidden` ones are left out, as the phone listener leaves out rewound events.
    struct Event: Decodable {
        var event: ChatEvent
        var hidden: String?
        init(from decoder: Decoder) throws {
            event = try ChatEvent(from: decoder)
            hidden = try decoder.container(keyedBy: Key.self).decodeIfPresent(String.self, forKey: .hidden)
        }
        enum Key: String, CodingKey { case hidden }
    }
    struct Opened: Decodable { var id: String; var n: Int }
    struct Folded: Decodable { var name: String; var card: String; var sent: Int; var fold: String?; var opened: Opened?; var folded: Bool }

    func testSharedCases() throws {
        let url = try XCTUnwrap(Bundle(for: CardFoldTests.self).url(forResource: "cardfold.cases", withExtension: "json"))
        let cases = try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
        XCTAssertGreaterThanOrEqual(cases.sent.count, 5)
        for c in cases.sent {
            let events = c.events.filter { $0.hidden == nil }.map(\.event)
            XCTAssertEqual(CardFold.sentAfter(events, card: c.card), c.n, c.name)
        }
        for c in cases.folded {
            XCTAssertEqual(CardFold.folded(card: c.card, sent: c.sent, fold: c.fold, opened: c.opened.map { (id: $0.id, n: $0.n) }), c.folded, c.name)
        }
    }
}
