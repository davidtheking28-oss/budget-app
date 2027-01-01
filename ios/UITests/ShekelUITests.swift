import XCTest

final class ShekelUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() { continueAfterFailure = true }

    private func shot(_ name: String) throws {
        Thread.sleep(forTimeInterval: 1.2)
        let folder = ProcessInfo.processInfo.environment["SHOTS"]!
        try XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(filePath: folder).appending(path: name + ".png"))
    }

    private func launchDemo(theme: String = "light", run: String = "") {
        app.launchEnvironment["SHEKEL_URL"] = "http://localhost:8642/index.html"
        app.launchEnvironment["SHEKEL_SEED"] = """
        (() => {
          if (localStorage.budget_tx) return;
          const d = new Date(), day = n => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(n).padStart(2, '0');
          const rows = [['income','שכר','משכורת',14500],['expense','מזון לבית','סופר',640],['expense','אוכל בחוץ ובילויים','מסעדה',215],['expense','דלק וחניה','תחנת דלק',280],['expense','ביגוד והנעלה','נעליים',349],['expense','פארם','בית מרקחת',96],['expense','בריאות','רופא שיניים',420]];
          localStorage.budget_tx = JSON.stringify(rows.map(([type, cat, desc, amount], i) => ({ id: 100 + i, type, cat, desc, amount, date: day(1), recurring: false })));
          localStorage.budget_limits = JSON.stringify({ 'מזון לבית': 2500, 'אוכל בחוץ ובילויים': 800, 'דלק וחניה': 900 });
          localStorage.budget_settings = JSON.stringify({ name: 'דנה', businessMode: true });
          localStorage.budget_onboarded = '1';
        })();
        addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#authScreen{display:none!important}'; document.head.append(s); setInterval(() => document.querySelectorAll('main[inert]').forEach(m => document.querySelector('.sheet-overlay.open') || _authInert(false)), 200); });
        localStorage.budget_theme = '\(theme)';
        """
        app.launchEnvironment["SHEKEL_RUN"] = run
        app.launch()
    }

    private func tabButton(_ title: String) -> XCUIElement { app.tabBars.buttons[title] }

    private var monthButton: XCUIElement {
        app.buttons.matching(NSPredicate(format: "label MATCHES %@", ".+ 20[0-9]{2}")).firstMatch
    }

    private func waitForHome() {
        let greeting = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "היי דנה")).firstMatch
        XCTAssertTrue(greeting.waitForExistence(timeout: 180))
        XCTAssertTrue(tabButton("ראשי").waitForExistence(timeout: 60))
        XCTAssertTrue(app.descendants(matching: .any)["splash"].waitForNonExistence(timeout: 30))
        XCTAssertGreaterThan(greeting.frame.minY, monthButton.frame.maxY)
    }

    func test0WarmUp() throws {
        launchDemo()
        waitForHome()
        for title in ["תזרים", "סיכום", "משימות", "ראשי"] {
            tabButton(title).tap()
            Thread.sleep(forTimeInterval: 1.5)
        }
    }

    func test1Demo() throws {
        launchDemo()
        waitForHome()
        try shot("01-home")
        for (name, title) in [("02-transactions", "תזרים"), ("03-summary", "סיכום"), ("04-tasks", "משימות")] {
            tabButton(title).tap()
            XCTAssertTrue(tabButton(title).isSelected, title)
            try shot(name)
            app.webViews.firstMatch.swipeUp()
        }
        tabButton("ראשי").tap()

        let label = monthButton
        let before = label.label
        app.buttons["חודש קודם"].tap()
        XCTAssertTrue(NSPredicate(format: "label != %@", before).evaluate(with: label) || label.waitForExistence(timeout: 2))
        Thread.sleep(forTimeInterval: 1)
        XCTAssertNotEqual(label.label, before)
        app.buttons["חודש הבא"].tap()
        Thread.sleep(forTimeInterval: 1)
        XCTAssertEqual(label.label, before)

        label.tap()
        XCTAssertTrue(app.buttons["אפריל"].waitForExistence(timeout: 5))
        try shot("05-month-picker")
        app.buttons["אפריל"].tap()
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertTrue(label.label.hasPrefix("אפריל"), label.label)
    }

    func test2AddExpenseAndMenus() throws {
        launchDemo()
        waitForHome()
        app.buttons["החלפת חשבון"].tap()
        XCTAssertTrue(app.buttons["עסקי"].waitForExistence(timeout: 5))
        try shot("06-account-menu")
        app.buttons["פרטי"].tap()
        XCTAssertTrue(app.buttons["עסקי"].waitForNonExistence(timeout: 15))
        Thread.sleep(forTimeInterval: 1)

        app.buttons["הגדרות"].firstMatch.tap()
        XCTAssertTrue(app.buttons["סגירה"].waitForExistence(timeout: 5))
        try shot("07-settings")
        app.buttons["סגירה"].tap()
        XCTAssertTrue(app.buttons["הגדרות"].waitForExistence(timeout: 5))

        let add = tabButton("רשום הוצאה")
        XCTAssertLessThan(add.frame.midX, tabButton("תזרים").frame.minX)
        XCTAssertGreaterThan(add.frame.midX, tabButton("סיכום").frame.maxX)
        add.tap()
        let field = app.webViews.textFields["תיאור הוצאה"]
        XCTAssertTrue(field.waitForExistence(timeout: 8))
        XCTAssertFalse(tabButton("ראשי").isHittable)
        try shot("08-add-expense")
        field.tap()
        field.typeText("סופר")
        app.webViews.buttons["הבא"].firstMatch.tap()
        let amount = app.webViews.buttons["סכום 50 שקלים"]
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        amount.tap()
        try shot("08b-add-amount")
        app.webViews.buttons["שמור עסקה"].tap()
        let total = app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "2,050")).firstMatch
        XCTAssertTrue(total.waitForExistence(timeout: 10))
        XCTAssertTrue(tabButton("ראשי").waitForExistence(timeout: 5))
        XCTAssertTrue(tabButton("ראשי").isSelected)
        try shot("08c-added")
    }

    func test3Dialogs() throws {
        launchDemo(run: "setTimeout(async () => { const ok = await confirmSheet({ title: 'למחוק את ההוצאה?', message: 'אי אפשר לבטל את הפעולה.', confirmText: 'מחיקה', danger: true }); showToast(ok ? '✓ ההוצאה נמחקה' : 'בוטל'); }, 5000);")
        XCTAssertTrue(app.alerts.buttons["מחיקה"].waitForExistence(timeout: 60))
        try shot("09-confirm")
        app.alerts.buttons["מחיקה"].tap()
        XCTAssertTrue(app.staticTexts["✓ ההוצאה נמחקה"].waitForExistence(timeout: 3))
        try shot("10-toast")
    }

    func test4Export() throws {
        launchDemo(run: "setTimeout(exportCSV, 5000);")
        let sheet = app.otherElements["ActivityListView"]
        XCTAssertTrue(sheet.waitForExistence(timeout: 60))
        try shot("11-export")
    }

    func test5Dark() throws {
        launchDemo(theme: "dark")
        waitForHome()
        try shot("12-dark-home")
        tabButton("תזרים").tap()
        try shot("13-dark-transactions")
    }

    func test6Live() throws {
        app.launch()
        XCTAssertTrue(app.webViews.textFields["כתובת מייל"].waitForExistence(timeout: 90))
        XCTAssertFalse(tabButton("ראשי").exists && tabButton("ראשי").isHittable)
        try shot("14-live-login")
        app.webViews.textFields["כתובת מייל"].tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10))
        try shot("14b-keyboard")
        XCUIDevice.shared.press(.home)
        try shot("15-home-screen")
    }
}
