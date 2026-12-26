import UIKit
import WebKit

/// Shows the HomeOps web app (bundled in `www/`, the same files the browser and the desktop app
/// use) full screen. Files load over `homeops://app.local/…` (LocalSchemeHandler), so the app needs
/// no server and no internet, except for the optional AI receipt scan, which calls Gemini directly.
/// Records are saved by NativeBridge as files in the app's own storage.
final class WebAppViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {

    /// The dark of the Home screen's top (#111816), shown behind the page while it loads
    static let canvas = UIColor(red: 17.0 / 255.0, green: 24.0 / 255.0, blue: 22.0 / 255.0, alpha: 1.0)

    private var webView: WKWebView!
    private let schemeHandler = LocalSchemeHandler()
    private let bridge = NativeBridge()

    /// The page's theme-color says what is under the clock: dark on Home, silver on the other screens
    private var themeWatch: NSKeyValueObservation?
    private var darkTop = true

    override var preferredStatusBarStyle: UIStatusBarStyle { darkTop ? .lightContent : .darkContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.canvas

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.setURLSchemeHandler(schemeHandler, forURLScheme: LocalSchemeHandler.scheme)
        bridge.presenter = self
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: NativeBridge.name)

        let webView = WKWebView(frame: view.bounds, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = Self.canvas
        webView.scrollView.backgroundColor = Self.canvas
        // The page lays itself out around the notch and home bar (viewport-fit=cover + env(safe-area-inset-*))
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        if #available(iOS 16.4, *) {
            webView.isInspectable = true // Safari › Develop on a Mac can inspect it
        }

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
        self.webView = webView
        themeWatch = webView.observe(\.themeColor, options: [.new]) { [weak self] view, _ in
            var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0
            guard let self = self, let color = view.themeColor, color.getRed(&r, green: &g, blue: &b, alpha: nil) else { return }
            self.darkTop = (r + g + b) / 3 < 0.5
            self.setNeedsStatusBarAppearanceUpdate()
        }

        if let start = URL(string: "\(LocalSchemeHandler.scheme)://\(LocalSchemeHandler.host)/index.html") {
            webView.load(URLRequest(url: start))
        }
    }

    // MARK: - Navigation: the app's own pages stay inside, everything else opens outside

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == LocalSchemeHandler.scheme, url.host?.lowercased() == LocalSchemeHandler.host {
            decisionHandler(.allow)
            return
        }
        if scheme == "about" || scheme == "blob" || scheme == "data" {
            decisionHandler(.allow)
            return
        }
        openOutside(url)
        decisionHandler(.cancel)
    }

    // Links with target="_blank" (e.g. "Get a Gemini key") open in Safari
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url { openOutside(url) }
        return nil
    }

    private func openOutside(_ url: URL) {
        let scheme = url.scheme?.lowercased() ?? ""
        guard ["http", "https", "mailto", "tel"].contains(scheme) else { return }
        UIApplication.shared.open(url)
    }

    // iOS may stop the page's process to free memory: load it again
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: - alert() / confirm() as native dialogs

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
