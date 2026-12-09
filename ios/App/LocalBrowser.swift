import UIKit
import WebKit

/// A separate, persistent WebKit session for local development sites.
final class LocalBrowser: UIViewController, WKUIDelegate, WKNavigationDelegate {
    private let webView: WKWebView
    private let address: String
    private let progress = UIProgressView(progressViewStyle: .default)
    private var observations: [NSKeyValueObservation] = []
    private let green = UIColor(red: 61/255, green: 1, blue: 122/255, alpha: 1)
    private let black = UIColor(red: 2/255, green: 6/255, blue: 4/255, alpha: 1)
    private var backButton: UIButton!
    private var forwardButton: UIButton!

    init(url: URL, port: Int, title: String) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: config)
        address = "localhost:\(port) · \(title)"
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
        webView.load(URLRequest(url: url))
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = black
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.backgroundColor = black
        webView.scrollView.backgroundColor = black

        let close = button("✕", action: #selector(closeBrowser))
        backButton = button("‹", action: #selector(goBack))
        forwardButton = button("›", action: #selector(goForward))
        let reload = button("↻", action: #selector(reloadPage))
        let label = UILabel()
        label.text = address
        label.textColor = green
        label.font = .monospacedSystemFont(ofSize: 12, weight: .medium)
        label.lineBreakMode = .byTruncatingTail
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let bar = UIStackView(arrangedSubviews: [close, backButton, forwardButton, reload, label])
        bar.axis = .horizontal
        bar.alignment = .center
        bar.spacing = 4
        bar.isLayoutMarginsRelativeArrangement = true
        bar.layoutMargins = UIEdgeInsets(top: 0, left: 4, bottom: 0, right: 12)
        progress.progressTintColor = green
        progress.trackTintColor = black
        [bar, progress, webView].forEach { $0.translatesAutoresizingMaskIntoConstraints = false; view.addSubview($0) }
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor), bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.heightAnchor.constraint(equalToConstant: 48),
            progress.topAnchor.constraint(equalTo: bar.bottomAnchor), progress.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            progress.trailingAnchor.constraint(equalTo: view.trailingAnchor), progress.heightAnchor.constraint(equalToConstant: 2),
            webView.topAnchor.constraint(equalTo: progress.bottomAnchor), webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor), webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        observations = [
            webView.observe(\.estimatedProgress, options: [.initial, .new]) { [weak self] web, _ in
                self?.progress.progress = Float(web.estimatedProgress)
                self?.progress.isHidden = web.estimatedProgress >= 1
            },
            webView.observe(\.canGoBack, options: [.initial, .new]) { [weak self] web, _ in self?.backButton.isEnabled = web.canGoBack },
            webView.observe(\.canGoForward, options: [.initial, .new]) { [weak self] web, _ in self?.forwardButton.isEnabled = web.canGoForward }
        ]
    }

    private func button(_ text: String, action: Selector) -> UIButton {
        let button = UIButton(type: .system)
        button.setTitle(text, for: .normal)
        button.titleLabel?.font = .systemFont(ofSize: 25)
        button.tintColor = green
        button.addTarget(self, action: action, for: .touchUpInside)
        button.widthAnchor.constraint(equalToConstant: 44).isActive = true
        button.heightAnchor.constraint(equalToConstant: 44).isActive = true
        return button
    }

    @objc private func closeBrowser() { dismiss(animated: true) }
    @objc private func goBack() { webView.goBack() }
    @objc private func goForward() { webView.goForward() }
    @objc private func reloadPage() { webView.reload() }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil { webView.load(navigationAction.request) }
        return nil
    }
}
