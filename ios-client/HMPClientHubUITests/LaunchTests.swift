import XCTest

final class LaunchTests: XCTestCase {
    func testPrivateLinkEntryAndValidation() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.staticTexts["Your Event Hub"].waitForExistence(timeout: 10))
        app.buttons["openClientHubButton"].tap()
        XCTAssertTrue(app.alerts["That link is not valid"].waitForExistence(timeout: 5))
        app.alerts.buttons["OK"].tap()
        XCTAssertTrue(app.textFields["privateLinkField"].exists)
    }
}
