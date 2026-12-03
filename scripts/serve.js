#!/usr/bin/env node
/*
 * Small server for HomeOps.
 *   npm run serve        → serves the app on port 5173 (this computer and phones on the same Wi-Fi)
 *   npm run dev          → same, and rebuilds CSS when you edit classes
 * Each browser keeps its own records here (no sync).
 *
 * The desktop app (desktop-app/HomeOps.exe) runs it with PORT=5180 and
 * DATA_DIR=%LOCALAPPDATA%\HomeOps\data, which turns on the PC hub
 * (scripts/hub.js): one shared copy of the records for the PC window and
 * connected phones.
 *
 * Only the app's own files are served (index.html, manifest, sw.js, assets/),
 * so phones on the Wi-Fi can't read the project's other files.
 * tools/ (the one-time cloud export) is served to this computer only.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawn } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = process.env.DATA_DIR || "";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};
const TOP_FILES = new Set(["/index.html", "/manifest.webmanifest", "/sw.js", "/favicon.ico"]);

function isLocal(req) {
  const a = req.socket.remoteAddress || "";
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}

function servable(urlPath, req) {
  if (TOP_FILES.has(urlPath) || urlPath.startsWith("/assets/")) return true;
  return urlPath.startsWith("/tools/") && isLocal(req);
}

async function main() {
  const hub = DATA_DIR ? await require("./hub")({ root: ROOT, dataDir: DATA_DIR, port: PORT }) : null;

  const server = http.createServer((req, res) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    } catch (_) {
      res.writeHead(400).end("Bad request");
      return;
    }
    if (urlPath === "/") urlPath = "/index.html";

    if (urlPath.startsWith("/api/")) {
      if (hub) hub.handle(req, res, urlPath);
      // No hub: the app asks once at startup, then keeps records in the browser
      else if (urlPath === "/api/hello") res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end('{"app":"HomeOps","hub":false}');
      else res.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"Not a HomeOps hub"}');
      return;
    }

    const file = path.normalize(path.join(ROOT, urlPath));
    if (!file.startsWith(ROOT + path.sep) || !servable(urlPath, req)) {
      res.writeHead(404).end("Not found");
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end("Not found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      res.end(data);
    });
  });

  server.listen(PORT, HOST, () => {
    const lan = HOST !== "0.0.0.0" ? [] : Object.entries(os.networkInterfaces())
      .filter(([name]) => !/vEthernet|WSL|Hyper-V|VirtualBox|VMware|Docker|Loopback|Bluetooth/i.test(name))
      .flatMap(([, list]) => list || [])
      .filter((i) => i && i.family === "IPv4" && !i.internal)
      .map((i) => `http://${i.address}:${PORT}`);
    console.log(`\n  HomeOps is running${hub ? " (PC hub: records saved in " + DATA_DIR + ")" : ""}\n`);
    console.log(`  On this computer:  http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
    lan.forEach((u) => console.log(`  On your phone:     ${u}   (same Wi-Fi)`));
    console.log("");
  });
}

main().catch((err) => {
  console.error("HomeOps server could not start:", err);
  process.exit(1);
});

if (process.argv.includes("--watch-css")) {
  const bin = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "tailwindcss.cmd" : "tailwindcss");
  spawn(bin, ["-c", "tailwind.config.js", "-i", "src/app.css", "-o", "assets/css/app.css", "--watch"], {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}
