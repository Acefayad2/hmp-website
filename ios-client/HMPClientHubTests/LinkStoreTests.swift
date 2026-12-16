import XCTest
@testable import HMPClientHub

final class LinkStoreTests: XCTestCase {
    func testPrivateLinkCanBeSavedLoadedAndForgotten() {
        let store = LinkStore()
        store.forget()
        defer { store.forget() }
        let link = ClientLink("https://hmpeds.com/conversation#token=" + String(repeating: "T", count: 43))!
        XCTAssertTrue(store.save(link))
        XCTAssertEqual(store.load(), link)
        store.forget()
        XCTAssertNil(store.load())
    }
}
