import XCTest

/// Real taps through every screen in the simulator. Screenshots go to SHOTS_DIR (host path).
/// Pairing code comes from PAIR_CODE (made by `node mac-helper/helper.mjs pair`).
extension XCUIElement {
    /// Long-press the money number: the app's built-in preview of the sale celebration.
    func evaluate_previewSale(_ app: XCUIApplication) {
        let money = staticTexts.matching(NSPredicate(format: "label BEGINSWITH '$' OR label == 'not set'")).firstMatch
        if money.exists { money.press(forDuration: 1.0) }
    }
}

final class TapThrough: XCTestCase {
    let dir = ProcessInfo.processInfo.environment["SHOTS_DIR"] ?? NSTemporaryDirectory()
    func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        try? png.write(to: URL(fileURLWithPath: dir).appendingPathComponent(name + ".png"))
    }
    func testTapThrough() throws {
        addUIInterruptionMonitor(withDescription: "alerts") { a in if a.buttons["Allow"].exists { a.buttons["Allow"].tap(); return true }; return false }
        let app = XCUIApplication(); app.launchArguments = ["-uitestSkipLock"]; app.launch()
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 20))
        let ready = NSPredicate(format: "exists == true")
        let games = web.buttons["Games"], field = app.textFields.firstMatch
        let t0 = Date(); while Date().timeIntervalSince(t0) < 60 && !games.exists && !field.exists { usleep(500_000) }
        shot("0-start")
        _ = ready
        if field.exists {
            shot("0-pair")
            let f = app.textFields.firstMatch; f.tap()
            f.typeText(ProcessInfo.processInfo.environment["PAIR_CODE"] ?? "")
            web.buttons["Connect"].tap()
            XCTAssertTrue(games.waitForExistence(timeout: 40), "pairing did not finish")
            sleep(4)
            app.tap(); sleep(2)   // lets the notification-permission alert be answered
        }
        shot("1-home")
        web.buttons["Games"].tap(); sleep(2); shot("2-games")
        web.buttons["Tiny Tavern"].firstMatch.tap(); sleep(1); shot("3-games-tiny-tavern")
        web.buttons["Terminal"].tap(); sleep(2)
        let tin = web.textViews.firstMatch; tin.tap(); sleep(1); tin.typeText("echo sim-test-ok; date"); shot("4a-typed")
        web.buttons["Send"].tap(); sleep(12); shot("4-terminal")
        web.buttons["Actions"].tap(); sleep(3); shot("5-actions")
        web.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Stop all windows")).firstMatch.tap(); sleep(1); shot("6-confirm")
        web.buttons["Cancel"].tap(); sleep(1)
        web.buttons["Home"].tap(); sleep(3)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.72, dy: 0.21)).press(forDuration: 1.0); usleep(700_000); shot("8-sale-mid"); sleep(3); shot("9-sale-after")
        app.swipeUp(); sleep(1); shot("7-home-bottom")
    }
}
