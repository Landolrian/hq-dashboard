import SwiftUI
import WebKit
import WidgetKit
import AVFoundation
import UserNotifications

/// Loads the screens from the mailbox worker (so the look can change without a new build).
/// If the worker can't be reached, it loads the copy bundled inside the app.
struct WebShell: UIViewRepresentable {
    let workspace: Workspace
    static weak var current: Bridge?
    static var pendingTargets: [String] = []
    static var unlocked = false
    static func openTarget(_ target: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(target),
              let data = try? JSONSerialization.data(withJSONObject: target),
              let json = String(data: data, encoding: .utf8) else { return }
        pendingTargets.append(json)
        current?.flushTargets()
    }
    func makeCoordinator() -> Bridge { Bridge(workspace: workspace) }
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        if workspace.kind == "mac" { cfg.userContentController.add(context.coordinator, name: "native") }
        if workspace.kind == "cloud", let token = Workspaces.shared.token(workspace.id),
           let url = URL(string: workspace.workerURL), let host = url.host,
           let data = try? JSONSerialization.data(withJSONObject: [token, host, url.scheme ?? "https", url.port.map(String.init) ?? ""]),
           let args = String(data: data, encoding: .utf8) {
            let script = """
            (() => { const a = \(args); if (location.hostname === a[1] && location.protocol === a[2] + ':' && location.port === a[3]) { sessionStorage.cloudSession = a[0]; window.__dashboardCloudNative = true; } })();
            """
            cfg.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        if workspace.kind == "demo" { cfg.userContentController.addUserScript(WKUserScript(source: "window.__dashboardNativeDemo = true;", injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.isOpaque = false
        wv.backgroundColor = UIColor(red: 7/255, green: 8/255, blue: 12/255, alpha: 1)
        wv.scrollView.backgroundColor = wv.backgroundColor
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        wv.scrollView.bounces = false
        wv.navigationDelegate = context.coordinator
        #if DEBUG
        if #available(iOS 16.4, *) { wv.isInspectable = true }
        #endif
        context.coordinator.web = wv
        WebShell.current = context.coordinator
        if workspace.kind == "demo" { context.coordinator.loadBundled() } else { context.coordinator.loadRemote() }
        return wv
    }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    let workspace: Workspace
    let synthesizer = AVSpeechSynthesizer()
    init(workspace: Workspace) { self.workspace = workspace; super.init() }
    weak var web: WKWebView?
    let voice = Voice()
    var usedFallback = false
    var pageReady = false
    weak var browser: LocalBrowser?

    func webView(_ w: WKWebView, didStartProvisionalNavigation n: WKNavigation!) { pageReady = false }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { pageReady = true; flushTargets() }
    func flushTargets() {
        guard WebShell.unlocked, pageReady, let web = web else { return }
        while !WebShell.pendingTargets.isEmpty {
            let target = WebShell.pendingTargets.removeFirst()
            // start() waits for native status, and the boot animation and initial state
            // can outlive navigation. A window sheet needs that state to exist.
            web.evaluateJavaScript("""
                (() => {
                  const target = \(target), deadline = Date.now() + 20000;
                  const deliver = () => {
                    if (!window.__dashboardNativeStarted || (typeof booting !== 'undefined' && booting) ||
                        (target.win && typeof S !== 'undefined' && !S && Date.now() < deadline)) {
                      setTimeout(deliver, 100); return;
                    }
                    window.openTarget && openTarget(target);
                  };
                  deliver();
                })()
                """)
        }
    }

    func loadRemote() {
        guard let base = URL(string: workspace.workerURL), let url = URL(string: workspace.kind == "mac" ? "/index.html?mac=1" : "/", relativeTo: base) else { return }
        var r = URLRequest(url: url, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 8)
        r.setValue("app", forHTTPHeaderField: "x-dash-shell")
        web?.load(r)
    }
    func loadBundled() {
        guard !usedFallback, let dir = Bundle.main.url(forResource: "web", withExtension: nil) else { return }
        usedFallback = true
        var url = dir.appendingPathComponent("index.html")
        if workspace.kind == "demo", var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) { parts.query = "demo"; url = parts.url ?? url }
        web?.loadFileURL(url, allowingReadAccessTo: dir)
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { if workspace.kind == "mac" { loadBundled() } }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { if workspace.kind == "mac" { loadBundled() } }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if let h = a.response as? HTTPURLResponse, h.statusCode >= 400, a.isForMainFrame { decisionHandler(.cancel); if workspace.kind == "mac" { loadBundled() }; return }
        decisionHandler(.allow)
    }
    // Links out of the app are never followed inside it.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, u.scheme != "file", a.targetFrame?.isMainFrame != false,
           (u.scheme != URL(string: workspace.workerURL)?.scheme || u.host != URL(string: workspace.workerURL)?.host || u.port != URL(string: workspace.workerURL)?.port) { decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }
    func resume() { web?.evaluateJavaScript("window.appResume && window.appResume()") }

    func reply(_ id: Int, ok: Bool, _ data: Any, status: Bool = false) {
        let obj: Any = ok ? data : ["error": "\(data)"]
        let json = (try? JSONSerialization.data(withJSONObject: ["v": obj])).flatMap { String(data: $0, encoding: .utf8) } ?? "{\"v\":null}"
        DispatchQueue.main.async { self.web?.evaluateJavaScript("window.__nativeCb(\(id), \(ok), (\(json)).v);" + (status ? "window.__dashboardNativeStarted = true;" : "")) }
    }
    func js(_ s: String) { DispatchQueue.main.async { self.web?.evaluateJavaScript(s) } }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard Workspaces.shared.activeID == workspace.id, workspace.kind == "mac", let b = m.body as? [String: Any], let id = b["id"] as? Int, let op = b["op"] as? String else { return }
        let a = b["args"] as? [String: Any] ?? [:]
        Task {
            do { reply(id, ok: true, try await handle(op, a), status: op == "status") }
            catch { reply(id, ok: false, error.localizedDescription, status: op == "status") }
        }
    }

    func handle(_ op: String, _ a: [String: Any]) async throws -> Any {
        switch op {
        case "speak":
            guard let text = a["text"] as? String, !text.isEmpty else { throw Msg("Nothing to read.") }
            await MainActor.run { self.synthesizer.speak(AVSpeechUtterance(string: text)) }
            return ["ok": true]
        case "remind":
            guard let text = a["text"] as? String, !text.isEmpty, let at = a["at"] as? Double, at / 1000 > Date().timeIntervalSince1970 else { throw Msg("Invalid reminder.") }
            let center = UNUserNotificationCenter.current()
            guard try await center.requestAuthorization(options: [.alert, .sound]) else { throw Msg("Notifications are disabled.") }
            let content = UNMutableNotificationContent(); content.title = "Reminder"; content.body = text; content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, at / 1000 - Date().timeIntervalSince1970), repeats: false)
            try await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: trigger))
            return ["ok": true]
        case "browser":
            guard let raw = a["url"] as? String, let url = URL(string: raw),
                  let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme),
                  url.host != nil, let port = a["port"] as? Int, (1...65535).contains(port),
                  let title = a["title"] as? String else { throw Msg("Invalid browser arguments") }
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                DispatchQueue.main.async {
                    guard WebShell.unlocked, self.browser == nil, let presenter = self.web?.window?.rootViewController,
                          presenter.presentedViewController == nil else {
                        continuation.resume(throwing: Msg("Unable to present browser")); return
                    }
                    let browser = LocalBrowser(url: url, port: port, title: title)
                    self.browser = browser
                    presenter.present(browser, animated: true) { continuation.resume() }
                }
            }
            return ["ok": true]
        case "browserClose":
            await MainActor.run { self.browser?.dismiss(animated: true) }
            return ["ok": true]
        case "status":
            return ["paired": Keys.master() != nil, "device": UIDevice.current.name]
        case "pair":
            try await Keys.pair(code: a["code"] as? String ?? "")
            await MainActor.run { AppDelegate.askForPush() }
            return ["ok": true]
        case "api":
            let path = a["path"] as? String ?? "/api/state", method = a["method"] as? String ?? "GET"
            guard let r = Keys.request(path, method: method, body: method == "GET" ? nil : (a["body"] ?? [:]), workerURL: URL(string: workspace.workerURL)) else { return ["status": 401, "data": ["error": "not paired"]] }
            let (data, resp) = try await URLSession.shared.data(for: r)
            return ["status": (resp as? HTTPURLResponse)?.statusCode ?? 0, "data": (try? JSONSerialization.jsonObject(with: data)) ?? [:]]
        case "command":
            if a["reauth"] as? Bool == true, !(await Lock.confirm("Confirm this action on your Mac")) { throw Msg("Not confirmed.") }
            let (cid, body) = try Keys.signedCommand(kind: a["kind"] as? String ?? "", args: a["args"] as? [String: Any] ?? [:])
            guard let r = Keys.request("/api/cmd", method: "POST", body: body, workerURL: URL(string: workspace.workerURL)) else { throw Msg("not paired") }
            let (data, resp) = try await URLSession.shared.data(for: r)
            guard (resp as? HTTPURLResponse)?.statusCode == 200 else {
                throw Msg(((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["error"] as? String ?? "mailbox refused")
            }
            return ["ok": true, "id": cid]
        case "voiceStart":
            let text = try await voice.listen { partial in
                let q = (try? JSONSerialization.data(withJSONObject: [partial])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
                self.js("window.onVoicePartial && window.onVoicePartial(\(q)[0])")
            }
            return ["text": text]
        case "voiceStop":
            voice.stop(); return ["ok": true]
        case "haptic":
            await MainActor.run {
                let s = a["style"] as? String
                UIImpactFeedbackGenerator(style: s == "medium" ? .medium : s == "heavy" ? .heavy : .light).impactOccurred()
            }
            return ["ok": true]
        case "celebrate":
            await MainActor.run {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                let h = UIImpactFeedbackGenerator(style: .heavy)
                for (i, t) in [0.28, 0.42, 0.9].enumerated() {
                    DispatchQueue.main.asyncAfter(deadline: .now() + t) { h.impactOccurred(intensity: i == 2 ? 0.6 : 1) }
                }
            }
            return ["ok": true]
        case "widget":
            WidgetCenter.shared.reloadAllTimelines()
            return ["ok": true]
        default:
            throw Msg("unknown op \(op)")
        }
    }
}
