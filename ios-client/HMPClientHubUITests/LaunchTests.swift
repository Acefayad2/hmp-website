import XCTest

final class LaunchTests: XCTestCase {
    func testPrivateLinkEntryAndValidation() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.staticTexts["Your Event Hub"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Private HMP link"].exists)
        XCTAssertTrue(app.staticTexts["Your six-digit PIN is still required. Keep your private link confidential."].exists)
        app.buttons["openClientHubButton"].tap()
        XCTAssertTrue(app.alerts["That link is not valid"].waitForExistence(timeout: 5))
        app.alerts.buttons["OK"].tap()
        XCTAssertTrue(app.textFields["privateLinkField"].exists)
    }
}
