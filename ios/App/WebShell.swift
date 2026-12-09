import SwiftUI
import WebKit
import WidgetKit

/// Loads the screens from the mailbox worker (so the look can change without a new build).
/// If the worker can't be reached, it loads the copy bundled inside the app.
struct WebShell: UIViewRepresentable {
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
    func makeCoordinator() -> Bridge { Bridge() }
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(context.coordinator, name: "native")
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
        context.coordinator.loadRemote()
        return wv
    }
    func updateUIView(_ v: WKWebView, context: Context) {}
}

final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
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
        var r = URLRequest(url: URL(string: "/index.html", relativeTo: Keys.workerURL)!, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 8)
        r.setValue("app", forHTTPHeaderField: "x-dash-shell")
        web?.load(r)
    }
    func loadBundled() {
        guard !usedFallback, let dir = Bundle.main.url(forResource: "web", withExtension: nil) else { return }
        usedFallback = true
        web?.loadFileURL(dir.appendingPathComponent("index.html"), allowingReadAccessTo: dir)
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { loadBundled() }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { loadBundled() }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if let h = a.response as? HTTPURLResponse, h.statusCode >= 400, a.isForMainFrame { decisionHandler(.cancel); loadBundled(); return }
        decisionHandler(.allow)
    }
    // Links out of the app are never followed inside it.
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, a.navigationType == .linkActivated, u.host != Keys.workerURL.host { decisionHandler(.cancel); return }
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
        guard let b = m.body as? [String: Any], let id = b["id"] as? Int, let op = b["op"] as? String else { return }
        let a = b["args"] as? [String: Any] ?? [:]
        Task {
            do { reply(id, ok: true, try await handle(op, a), status: op == "status") }
            catch { reply(id, ok: false, error.localizedDescription, status: op == "status") }
        }
    }

    func handle(_ op: String, _ a: [String: Any]) async throws -> Any {
        switch op {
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
            guard let r = Keys.request(path, method: method, body: method == "GET" ? nil : (a["body"] ?? [:])) else { return ["status": 401, "data": ["error": "not paired"]] }
            let (data, resp) = try await URLSession.shared.data(for: r)
            return ["status": (resp as? HTTPURLResponse)?.statusCode ?? 0, "data": (try? JSONSerialization.jsonObject(with: data)) ?? [:]]
        case "command":
            if a["reauth"] as? Bool == true, !(await Lock.confirm("Confirm this action on your Mac")) { throw Msg("Not confirmed.") }
            let (cid, body) = try Keys.signedCommand(kind: a["kind"] as? String ?? "", args: a["args"] as? [String: Any] ?? [:])
            guard let r = Keys.request("/api/cmd", method: "POST", body: body) else { throw Msg("not paired") }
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
