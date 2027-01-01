import SwiftUI
import WebKit

@MainActor
@Observable
final class WebModel: NSObject {
    static let home = URL(string: "https://davidtheking28-oss.github.io/budget-app/")!

    private(set) var state = PageState()
    private(set) var tab = AppTab.dashboard
    private(set) var adding = false
    private(set) var toast: String?
    private(set) var loadFailed = false
    private(set) var ready = false
    var confirm: ConfirmRequest?
    var sharedFile: SharedFile?

    @ObservationIgnored let webView: WKWebView
    @ObservationIgnored private var toastTask: Task<Void, Never>?
    @ObservationIgnored private var popup: WKWebView?
    @ObservationIgnored private var downloadURL: URL?
    @ObservationIgnored private let start: URL
    @ObservationIgnored private var retries = 0

    var isOnTab: Bool { AppTab(rawValue: state.page) != nil }

    var colorScheme: ColorScheme? {
        switch state.theme {
        case "dark": .dark
        case "light": .light
        default: nil
        }
    }

    override init() {
        let config = WKWebViewConfiguration()
        config.limitsNavigationsToAppBoundDomains = true
        config.allowsInlineMediaPlayback = true
        config.applicationNameForUserAgent = "ShekelShekel-iOS"
        let scripts = config.userContentController
        var home = Self.home
        #if DEBUG
        let env = ProcessInfo.processInfo.environment
        if let url = env["SHEKEL_URL"].flatMap(URL.init(string:)) { home = url }
        if let seed = env["SHEKEL_SEED"] {
            scripts.addUserScript(WKUserScript(source: seed, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        #endif
        start = home
        scripts.addUserScript(Self.script("start", at: .atDocumentStart))
        scripts.addUserScript(Self.script("bridge", at: .atDocumentEnd))
        #if DEBUG
        if let run = env["SHEKEL_RUN"] {
            scripts.addUserScript(WKUserScript(source: run, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        #endif
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()

        scripts.add(self, name: "app")
        scripts.addScriptMessageHandler(self, contentWorld: .page, name: "confirm")
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = UIColor(named: "LaunchBackground")
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        #if DEBUG
        webView.isInspectable = true
        #endif
    }

    private static func script(_ name: String, at time: WKUserScriptInjectionTime) -> WKUserScript {
        let url = Bundle.main.url(forResource: name, withExtension: "js")!
        return WKUserScript(source: try! String(contentsOf: url, encoding: .utf8), injectionTime: time, forMainFrameOnly: true)
    }

    func load() {
        loadFailed = false
        retries = 0
        webView.load(URLRequest(url: start))
    }

    func select(_ tab: AppTab) {
        adding = false
        self.tab = tab
        show(tab.rawValue)
    }

    func openSettings() { show("settings") }
    func addExpense() {
        adding = true
        call("hideFabHint();openAddTx();")
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            if !state.blocked { adding = false }
        }
    }
    func shiftMonth(_ delta: Int) { call("shiftMonth(delta)", ["delta": delta]) }
    func setMonth(year: Int, month: Int) { call("currentYear=y;currentMonth=m;refreshAll();", ["y": year, "m": month]) }
    func setMode(_ mode: String) { call("pickMode(mode)", ["mode": mode]) }

    private func show(_ page: String) {
        call("showPage(page,document.getElementById('nav-'+page)||undefined)", ["page": page])
    }

    private func call(_ body: String, _ arguments: [String: Any] = [:]) {
        webView.callAsyncJavaScript(body, arguments: arguments, in: nil, in: .page)
    }

    private func showToast(_ text: String) {
        toastTask?.cancel()
        toast = text
        AccessibilityNotification.Announcement(text).post()
        toastTask = Task {
            try? await Task.sleep(for: .seconds(2.5))
            if !Task.isCancelled { toast = nil }
        }
    }

    private func printPage(_ source: WKWebView) {
        let controller = UIPrintInteractionController.shared
        controller.printFormatter = source.viewPrintFormatter()
        controller.present(animated: true) { [weak self] _, _, _ in
            source.evaluateJavaScript("window.dispatchEvent(new Event('afterprint'))")
            if source === self?.popup {
                source.removeFromSuperview()
                self?.popup = nil
            }
        }
    }
}

extension WebModel: WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "state":
            guard let json = body["value"] as? String,
                  let next = try? JSONDecoder().decode(PageState.self, from: Data(json.utf8)) else { return }
            if state.blocked && !next.blocked { adding = false }
            state = next
            if let tab = AppTab(rawValue: next.page) { self.tab = tab }
            if !ready {
                Task {
                    try? await Task.sleep(for: .milliseconds(400))
                    ready = true
                }
            }
        case "toast":
            showToast(body["value"] as? String ?? "")
        case "haptic":
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "print":
            if let source = message.webView { printPage(source) }
        default:
            break
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let body = message.body as? [String: Any] ?? [:]
        confirm?.reply(false)
        confirm = ConfirmRequest(
            title: body["title"] as? String ?? "אישור",
            message: body["message"] as? String ?? "",
            confirm: body["confirm"] as? String ?? "אישור",
            cancel: body["cancel"] as? String,
            danger: body["danger"] as? Bool ?? false,
            reply: { replyHandler($0, nil) }
        )
    }
}

extension WebModel: WKNavigationDelegate, WKUIDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = action.request.url, action.targetFrame?.isMainFrame == true,
              !["about", "blob", "data"].contains(url.scheme ?? ""),
              url.host() != start.host() else { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, ["http", "https"].contains(url.scheme ?? "") {
            UIApplication.shared.open(url)
            return nil
        }
        let view = WKWebView(frame: webView.bounds, configuration: configuration)
        webView.superview?.insertSubview(view, at: 0)
        popup?.removeFromSuperview()
        popup = view
        return view
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        NSLog("load failed: %@", error as NSError)
        guard (error as? URLError)?.code != .cancelled else { return }
        guard retries < 2 else { return loadFailed = true }
        retries += 1
        Task {
            try? await Task.sleep(for: .seconds(2))
            webView.load(URLRequest(url: start))
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        load()
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
}

extension WebModel: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping @MainActor (URL?) -> Void) {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        downloadURL = folder.appending(path: suggestedFilename)
        completionHandler(downloadURL)
    }

    func downloadDidFinish(_ download: WKDownload) {
        sharedFile = downloadURL.map(SharedFile.init)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        showToast("הורדת הקובץ נכשלה")
    }
}
