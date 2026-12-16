import XCTest
@testable import HMPClientHub

final class ClientLinkTests: XCTestCase {
    let token = String(repeating: "A", count: 43)

    func testAcceptsExactPrivateLink() {
        XCTAssertNotNil(ClientLink("https://hmpeds.com/conversation#token=\(token)"))
        XCTAssertNotNil(ClientLink(" https://hmpeds.com/conversation#token=\(token)&section=invoices "))
    }

    func testRejectsWrongOriginAndScheme() {
        XCTAssertNil(ClientLink("http://hmpeds.com/conversation#token=\(token)"))
        XCTAssertNil(ClientLink("https://hmpeds.com.evil.test/conversation#token=\(token)"))
        XCTAssertNil(ClientLink("https://seating.hmpeds.com/conversation#token=\(token)"))
    }

    func testRejectsMalformedOrMissingToken() {
        XCTAssertNil(ClientLink("https://hmpeds.com/conversation"))
        XCTAssertNil(ClientLink("https://hmpeds.com/conversation#token=short"))
        XCTAssertNil(ClientLink("https://hmpeds.com/admin#token=\(token)"))
    }
}
