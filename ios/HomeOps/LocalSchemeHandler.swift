import Foundation
import WebKit

/// Serves the bundled web app from `Bundle.main/www` at `homeops://app.local/…`.
/// Requests outside `www` are refused, and anything missing answers 404
/// (so the app's check for a PC hub at /api/hello simply finds none).
final class LocalSchemeHandler: NSObject, WKURLSchemeHandler {

    static let scheme = "homeops"
    static let host = "app.local"

    private let root: URL?

    override init() {
        root = Bundle.main.resourceURL?
            .appendingPathComponent("www", isDirectory: true)
            .standardizedFileURL
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url, let root = root else {
            respond(urlSchemeTask, status: 500, type: "text/plain; charset=utf-8", body: Data("The app's files are missing.".utf8))
            return
        }

        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let relative = normalize(path)
        let file = root.appendingPathComponent(relative, isDirectory: false).standardizedFileURL

        guard file.path.hasPrefix(root.path + "/") else {
            respond(urlSchemeTask, status: 403, type: "text/plain; charset=utf-8", body: Data("Forbidden".utf8))
            return
        }
        guard let data = try? Data(contentsOf: file, options: [.mappedIfSafe]) else {
            respond(urlSchemeTask, status: 404, type: "text/plain; charset=utf-8", body: Data("Not found".utf8))
            return
        }
        respond(urlSchemeTask, status: 200, type: mimeType(file.pathExtension.lowercased()), body: data)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Every response is sent at once in start(), so there is nothing to cancel.
    }

    private func respond(_ task: WKURLSchemeTask, status: Int, type: String, body: Data) {
        guard let url = task.request.url,
              let response = HTTPURLResponse(
                  url: url,
                  statusCode: status,
                  httpVersion: "HTTP/1.1",
                  headerFields: [
                      "Content-Type": type,
                      "Content-Length": String(body.count),
                      "Cache-Control": "no-cache",
                  ]
              ) else {
            task.didFailWithError(NSError(domain: "HomeOps.LocalSchemeHandler", code: status))
            return
        }
        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }

    /// "/a/./b/../c" → "a/c"; never climbs above www
    private func normalize(_ raw: String) -> String {
        var parts: [String] = []
        for segment in raw.split(separator: "/") {
            let s = String(segment)
            if s.isEmpty || s == "." { continue }
            if s == ".." {
                if !parts.isEmpty { parts.removeLast() }
            } else {
                parts.append(s)
            }
        }
        return parts.isEmpty ? "index.html" : parts.joined(separator: "/")
    }

    private func mimeType(_ ext: String) -> String {
        switch ext {
        case "html", "htm": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "webmanifest": return "application/manifest+json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "ico": return "image/x-icon"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        default: return "application/octet-stream"
        }
    }
}
