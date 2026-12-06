import UIKit
import WebKit

/// The page's line to the app (`window.webkit.messageHandlers.homeops.postMessage(...)`,
/// used by assets/js/local-db.js). Every call returns a Promise in the page.
///
///   { op: "read",  table }          → the table's JSON text, or null if it was never saved
///   { op: "write", table, data }    → saves the table's JSON text (atomically)
///   { op: "share", name, text }     → shows the iOS share sheet with that file; "saved" or "cancelled"
///   { op: "http", url, method, headers, body, timeout }
///                                   → { status, body }: a request to HomeOps on the PC (sync), made
///                                     here so the page's cross-site rules don't block it. Only plain
///                                     IP / .local addresses and /api/ paths; fails if the PC can't be reached.
///
/// Records live in Application Support/HomeOps/tables/<table>.json: private to the app,
/// never cleared by iOS, and included in the phone's iCloud / computer backups.
final class NativeBridge: NSObject, WKScriptMessageHandlerWithReply {

    static let name = "homeops"

    weak var presenter: UIViewController?

    private let tablesDir: URL

    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.waitsForConnectivity = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config)
    }()

    override init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        tablesDir = support.appendingPathComponent("HomeOps/tables", isDirectory: true)
        try? FileManager.default.createDirectory(at: tablesDir, withIntermediateDirectories: true)
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        // Only the app's own page may use it
        guard message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.protocol == LocalSchemeHandler.scheme,
              let body = message.body as? [String: Any],
              let op = body["op"] as? String else {
            replyHandler(nil, "Not allowed.")
            return
        }

        switch op {
        case "read":
            guard let file = tableFile(body["table"]) else { replyHandler(nil, "Unknown table."); return }
            if let data = try? Data(contentsOf: file) {
                replyHandler(String(decoding: data, as: UTF8.self), nil)
            } else {
                replyHandler(nil, nil) // never saved yet
            }

        case "write":
            guard let file = tableFile(body["table"]), let text = body["data"] as? String else {
                replyHandler(nil, "Unknown table.")
                return
            }
            do {
                try Data(text.utf8).write(to: file, options: [.atomic])
                replyHandler(true, nil)
            } catch {
                replyHandler(nil, "Couldn't save on this phone: \(error.localizedDescription)")
            }

        case "http":
            request(body, reply: replyHandler)

        case "share":
            guard let text = body["text"] as? String else { replyHandler(nil, "Nothing to share."); return }
            share(name: body["name"] as? String ?? "homeops-backup.json", text: text, reply: replyHandler)

        default:
            replyHandler(nil, "Unknown request.")
        }
    }

    /// Sync with HomeOps on the PC (assets/js/local-db.js). The PC is on the home network, so only
    /// IP addresses and .local names are allowed, and only HomeOps' /api/ paths.
    private func request(_ body: [String: Any], reply: @escaping (Any?, String?) -> Void) {
        guard let text = body["url"] as? String,
              let url = URL(string: text),
              let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = url.host?.lowercased(),
              host.range(of: #"^[0-9]{1,3}(\.[0-9]{1,3}){3}$"#, options: .regularExpression) != nil || host.hasSuffix(".local"),
              url.path.hasPrefix("/api/") else {
            reply(nil, "That address isn't allowed.")
            return
        }
        let timeout = (body["timeout"] as? Double).map { max(1, min($0 / 1000, 120)) } ?? 10
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        req.httpMethod = (body["method"] as? String) == "POST" ? "POST" : "GET"
        (body["headers"] as? [String: String])?.forEach { req.setValue($0.value, forHTTPHeaderField: $0.key) }
        if let payload = body["body"] as? String { req.httpBody = Data(payload.utf8) }

        session.dataTask(with: req) { data, response, error in
            DispatchQueue.main.async {
                if let error = error {
                    reply(nil, error.localizedDescription)
                    return
                }
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                let result: [String: Any] = ["status": status, "body": String(decoding: data ?? Data(), as: UTF8.self)]
                reply(result, nil)
            }
        }.resume()
    }

    /// Table names are plain lowercase words (groceries, expense_ledger…), so no path tricks
    private func tableFile(_ value: Any?) -> URL? {
        guard let table = value as? String,
              table.range(of: "^[a-z_]{1,40}$", options: .regularExpression) != nil else { return nil }
        return tablesDir.appendingPathComponent(table + ".json", isDirectory: false)
    }

    private func share(name: String, text: String, reply: @escaping (Any?, String?) -> Void) {
        guard let presenter = presenter else { reply(nil, "The app isn't ready."); return }

        let safeName = String(name.unicodeScalars.map { scalar -> Character in
            CharacterSet.alphanumerics.contains(scalar) || "-_.".unicodeScalars.contains(scalar) ? Character(scalar) : "-"
        })
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(safeName.isEmpty ? "homeops-backup.json" : safeName)
        do {
            try Data(text.utf8).write(to: file, options: [.atomic])
        } catch {
            reply(nil, "Couldn't create the backup file: \(error.localizedDescription)")
            return
        }

        var answered = false
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, completed, _, error in
            guard !answered else { return }
            answered = true
            if let error = error {
                reply(nil, error.localizedDescription)
            } else {
                reply(completed ? "saved" : "cancelled", nil)
            }
        }
        // iPad shows it as a popover, which needs an anchor
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        presenter.present(sheet, animated: true)
    }
}
