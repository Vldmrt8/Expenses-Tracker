import UIKit
import WebKit

/// The page's line to the app (`window.webkit.messageHandlers.homeops.postMessage(...)`,
/// used by assets/js/local-db.js). Every call returns a Promise in the page.
///
///   { op: "read",  table }          → the table's JSON text, or null if it was never saved
///   { op: "write", table, data }    → saves the table's JSON text (atomically)
///   { op: "share", name, text }     → shows the iOS share sheet with that file; "saved" or "cancelled"
///
/// Records live in Application Support/HomeOps/tables/<table>.json: private to the app,
/// never cleared by iOS, and included in the phone's iCloud / computer backups.
final class NativeBridge: NSObject, WKScriptMessageHandlerWithReply {

    static let name = "homeops"

    weak var presenter: UIViewController?

    private let tablesDir: URL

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

        case "share":
            guard let text = body["text"] as? String else { replyHandler(nil, "Nothing to share."); return }
            share(name: body["name"] as? String ?? "homeops-backup.json", text: text, reply: replyHandler)

        default:
            replyHandler(nil, "Unknown request.")
        }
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
