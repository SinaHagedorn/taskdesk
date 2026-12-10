import XCTest
@testable import Taskdesk

/// The old-list note (Store.staleSince): an old copy of the list says from when it is while no new one is in.
final class StaleListTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    func testOldListWhileWaitingSaysItsTime() {
        let at = now.addingTimeInterval(-8 * 3600)
        XCTAssertEqual(Store.staleSince(listAt: at, waiting: true, now: now), at)
    }

    func testFreshListShowsNoNote() {
        XCTAssertNil(Store.staleSince(listAt: now.addingTimeInterval(-10), waiting: true, now: now))
    }

    func testNotWaitingShowsNoNote() {
        XCTAssertNil(Store.staleSince(listAt: now.addingTimeInterval(-8 * 3600), waiting: false, now: now))
    }

    func testNoListYetShowsNoNote() {
        XCTAssertNil(Store.staleSince(listAt: nil, waiting: true, now: now))
    }

    func testShadowRowsOnlyWhileAnOldListWaitsForANewOne() {
        XCTAssertTrue(Store.shadowing(updating: true, waitedLong: false, offline: false, stale: true))
        XCTAssertFalse(Store.shadowing(updating: true, waitedLong: false, offline: false, stale: false), "a current list shows at once")
        XCTAssertFalse(Store.shadowing(updating: true, waitedLong: true, offline: false, stale: true), "after a while the old list shows with its time")
        XCTAssertFalse(Store.shadowing(updating: true, waitedLong: false, offline: true, stale: true), "offline: the old list, view only")
        XCTAssertFalse(Store.shadowing(updating: false, waitedLong: false, offline: false, stale: true))
    }
}
