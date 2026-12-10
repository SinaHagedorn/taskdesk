import SwiftUI
import XCTest
@testable import Taskdesk

/// The shared parts (Notice, Chip, Dot, Progress in Theme.swift) against web/ui/parts.cases.json, the spec
/// web/ui/parts.test.ts checks the web's CSS with and android PartsTest the Android parts.
final class PartsTests: XCTestCase {
    private func spec() throws -> [String: Any] {
        let url = try XCTUnwrap(Bundle(for: PartsTests.self).url(forResource: "parts.cases", withExtension: "json"))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }
    private func obj(_ o: Any?) -> [String: Any] { o as? [String: Any] ?? [:] }
    private func num(_ o: Any?) -> Double? { (o as? NSNumber)?.doubleValue }

    func testDot() throws {
        let dot = obj(try spec()["dot"])
        let sizes = obj(dot["sizes"]), tones = obj(dot["tones"])
        XCTAssertEqual(Set(sizes.keys), Set(PartSize.allCases.map(\.rawValue)))
        for s in PartSize.allCases { XCTAssertEqual(Double(Dot.side(s)), num(sizes[s.rawValue]), s.rawValue) }
        XCTAssertEqual(Set(tones.keys), Set(DotTone.allCases.map(\.rawValue)))
        for t in DotTone.allCases {
            let want = obj(tones[t.rawValue])
            XCTAssertEqual(t.token, want["token"] as? String, t.rawValue)
            XCTAssertEqual(t.ring, want["ring"] as? Bool ?? false, t.rawValue)
            XCTAssertNotNil(PartColor.of(t.token), t.token)
        }
    }

    func testProgress() throws {
        let p = obj(try spec()["progress"])
        XCTAssertEqual(PartProgress.track, p["track"] as? String)
        let sizes = obj(p["sizes"]), tones = obj(p["tones"])
        XCTAssertEqual(Set(sizes.keys), Set(ProgressSize.allCases.map(\.rawValue)))
        for s in ProgressSize.allCases { XCTAssertEqual(Double(s.height), num(sizes[s.rawValue]), s.rawValue) }
        XCTAssertEqual(Set(tones.keys), Set(ProgressTone.allCases.map(\.rawValue)))
        for t in ProgressTone.allCases {
            XCTAssertEqual(t.token, tones[t.rawValue] as? String, t.rawValue)
            XCTAssertNotNil(PartColor.of(t.token), t.token)
        }
        for c in p["clamp"] as? [[String: Any]] ?? [] {
            XCTAssertEqual(PartProgress.clamp(num(c["in"])), num(c["out"]))
        }
        XCTAssertEqual(PartProgress.clamp(.nan), 0)
    }

    func testChip() throws {
        let c = obj(try spec()["chip"])
        let sizes = obj(c["sizes"])
        XCTAssertEqual(Set(sizes.keys), Set(PartSize.allCases.map(\.rawValue)))
        for s in PartSize.allCases { XCTAssertEqual(Double(Chip<EmptyView>.height(s)), num(sizes[s.rawValue]), s.rawValue) }
        let on = obj(c["on"]), off = obj(c["off"])
        XCTAssertEqual(Chip<EmptyView>.onColors.fill, on["fill"] as? String)
        XCTAssertEqual(Chip<EmptyView>.onColors.text, on["text"] as? String)
        XCTAssertEqual(Chip<EmptyView>.offColors.fill, off["fill"] as? String)
        XCTAssertEqual(Chip<EmptyView>.offColors.text, off["text"] as? String)
        XCTAssertEqual(Chip<EmptyView>.offColors.border, off["border"] as? String)
        for t in [on["fill"], on["text"], off["fill"], off["text"], off["border"]] {
            XCTAssertNotNil(PartColor.of(t as? String ?? ""), "\(String(describing: t))")
        }
    }

    func testNotice() throws {
        let n = obj(try spec()["notice"])
        let tones = obj(n["tones"])
        XCTAssertEqual(Set(tones.keys), Set(NoticeTone.allCases.map(\.rawValue)))
        for t in NoticeTone.allCases {
            let want = obj(tones[t.rawValue])
            XCTAssertEqual(t.text, want["text"] as? String, t.rawValue)
            XCTAssertEqual(t.fill, want["fill"] as? String, t.rawValue)
            XCTAssertEqual(t.fillPercent, (want["fillPercent"] as? NSNumber)?.intValue, t.rawValue)
            XCTAssertNotNil(PartColor.of(t.text), t.text)
            XCTAssertNotNil(PartColor.of(t.fill), t.fill)
        }
        for c in n["role"] as? [[String: Any]] ?? [] {
            let tone = try XCTUnwrap(NoticeTone(rawValue: c["tone"] as? String ?? ""))
            XCTAssertEqual(tone.role, c["role"] as? String, tone.rawValue)
        }
    }
}
