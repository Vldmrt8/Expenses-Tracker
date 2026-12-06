/*
 * HomeOps PC hub: one shared copy of the records, used by the PC window and
 * by phones on the same Wi-Fi. scripts/serve.js turns it on when DATA_DIR is
 * set (the desktop app sets it to %LOCALAPPDATA%\HomeOps\data).
 *
 * It runs the app's own assets/js/local-db.js (in a sandbox, in memory), so a
 * query sent from a phone behaves exactly as it would on the device. After
 * every change the records are written to DATA_DIR\homeops-data.json (same
 * format as a backup file), and the first change of each day keeps a copy of
 * the day before in DATA_DIR\backups (the newest 14 are kept).
 *
 * Who may use it:
 *   - this PC (requests from 127.0.0.1) always;
 *   - a phone only after pairing: the PC shows a 6-digit code (valid 10
 *     minutes, one use, 5 wrong tries cancel it); the phone then gets its own
 *     pass, stored hashed in DATA_DIR\devices.json. "Disconnect all phones"
 *     on the PC clears them.
 * Every /api request must carry the X-HomeOps header and an IP-address or
 * localhost Host, so other websites open in a browser can't call it.
 *
 * The iPhone app keeps its own records and syncs with POST /api/sync
 * { batch, changes, since }: the PC applies the phone's changes (merged with
 * LocalDB.applyChanges, see local-db.js) and answers with its full copy, or
 * { same: true } when nothing changed since revision `since`. Batch ids already
 * applied are remembered (in the data file), so a resent batch isn't applied twice.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const os = require("os");
const crypto = require("crypto");

const QUERY_METHODS = new Set([
  "select", "insert", "update", "upsert", "delete",
  "eq", "neq", "gt", "gte", "lt", "lte", "in", "is", "like", "ilike",
  "match", "or", "filter", "order", "limit", "single", "maybeSingle",
]);
const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const KEEP_BACKUPS = 14;
const MAX_BODY = 25 * 1024 * 1024;
const KEEP_BATCHES = 500;

module.exports = async function createHub({ root, dataDir, port }) {
  const backupsDir = path.join(dataDir, "backups");
  fs.mkdirSync(backupsDir, { recursive: true });
  const DATA = path.join(dataDir, "homeops-data.json");
  const DEVICES = path.join(dataDir, "devices.json");

  // ---------- the records: the app's own database code, in memory ----------
  const sandbox = { console, structuredClone, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, "assets", "js", "local-db.js"), "utf8"), sandbox, { filename: "local-db.js" });
  const db = sandbox.LocalDB;
  await db.init({ server: true });

  let rev = 0;
  let batches = []; // ids of phone sync batches already applied (newest last)
  if (fs.existsSync(DATA)) {
    const saved = JSON.parse(fs.readFileSync(DATA, "utf8"));
    rev = Number(saved.rev) || 0;
    if (Array.isArray(saved.syncBatches)) batches = saved.syncBatches.slice(-KEEP_BATCHES);
    if (saved.tables) await db.importAll(saved, { mode: "replace" });
  }

  let wrote = false;
  db.onChange(() => {
    wrote = true;
  });

  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function keepDailyCopy() {
    if (!fs.existsSync(DATA)) return;
    const copy = path.join(backupsDir, `homeops-${today()}.json`);
    if (fs.existsSync(copy)) return;
    fs.copyFileSync(DATA, copy);
    const old = fs.readdirSync(backupsDir).filter((f) => /^homeops-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    old.slice(0, Math.max(0, old.length - KEEP_BACKUPS)).forEach((f) => fs.unlinkSync(path.join(backupsDir, f)));
  }

  function save() {
    keepDailyCopy();
    const snap = db.exportAll();
    snap.rev = rev;
    snap.syncBatches = batches;
    fs.writeFileSync(DATA + ".tmp", JSON.stringify(snap));
    fs.renameSync(DATA + ".tmp", DATA);
  }

  function snapshot() {
    return { rev, tables: db.exportAll().tables };
  }

  // One change at a time, in arrival order
  let queue = Promise.resolve();
  function serial(fn) {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  }

  function changed() {
    rev++;
    save();
  }

  // ---------- devices and pairing ----------
  let devices = [];
  try {
    devices = JSON.parse(fs.readFileSync(DEVICES, "utf8")).devices || [];
  } catch (_) {}
  const saveDevices = () => fs.writeFileSync(DEVICES, JSON.stringify({ devices }, null, 2));
  const hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

  let pairing = null; // { code, expires, tries }

  // Addresses a phone on the Wi-Fi can use (virtual adapters like WSL/Hyper-V/VPNs left out)
  const VIRTUAL = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Docker|Loopback|Bluetooth|Tailscale|ZeroTier|VPN/i;
  function phoneUrls() {
    const ips = Object.entries(os.networkInterfaces())
      .filter(([name]) => !VIRTUAL.test(name))
      .flatMap(([, list]) => list || [])
      .filter((i) => i && i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254."))
      .map((i) => i.address);
    const rank = (ip) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : 2);
    return [...new Set(ips)].sort((a, b) => rank(a) - rank(b)).map((ip) => `http://${ip}:${port}`);
  }

  // ---------- request checks ----------
  function isLocal(req) {
    const a = req.socket.remoteAddress || "";
    return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
  }

  function hostOk(req) {
    const host = String(req.headers.host || "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || host.endsWith(".local");
  }

  function device(req) {
    const m = /^Bearer\s+(\S+)$/.exec(req.headers.authorization || "");
    if (!m) return null;
    const h = hash(m[1]);
    return devices.find((d) => d.hash === h) || null;
  }

  function send(res, status, obj) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(obj));
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on("data", (c) => {
        size += c.length;
        if (size > MAX_BODY) {
          reject(Object.assign(new Error("That's too much data to send at once."), { status: 413 }));
          req.destroy();
        } else chunks.push(c);
      });
      req.on("end", () => {
        if (!chunks.length) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (_) {
          reject(Object.assign(new Error("The request wasn't valid JSON."), { status: 400 }));
        }
      });
      req.on("error", reject);
    });
  }

  const fail = (status, message) => Object.assign(new Error(message), { status });

  // ---------- routes ----------
  async function route(req, urlPath) {
    const local = isLocal(req);
    const dev = local ? null : device(req);
    const allowed = local || !!dev;
    const post = req.method === "POST";

    if (urlPath === "/api/hello" && !post) {
      if (dev) {
        dev.lastSeen = new Date().toISOString();
        saveDevices();
      }
      return { app: "HomeOps-hub", paired: allowed, local, pc: os.hostname() };
    }

    if (urlPath === "/api/pair" && post) {
      const body = await readBody(req);
      if (!pairing || Date.now() > pairing.expires) throw fail(403, "There's no pairing code right now. On your PC, open HomeOps → Backup & data to get one.");
      if (String(body.code || "") !== pairing.code) {
        pairing.tries++;
        if (pairing.tries >= MAX_TRIES) {
          pairing = null;
          throw fail(403, "Too many wrong codes, so that code was cancelled. Get a new one on your PC.");
        }
        throw fail(403, "That code doesn't match. Check the code shown on your PC.");
      }
      pairing = null;
      const token = crypto.randomBytes(32).toString("hex");
      const now = new Date().toISOString();
      devices.push({ hash: hash(token), name: String(body.name || "Phone").slice(0, 40), added: now, lastSeen: now });
      saveDevices();
      return { token };
    }

    if (urlPath === "/api/pairing" && !post) {
      if (!local) throw fail(403, "Pairing codes are shown on the PC only.");
      if (!pairing || Date.now() > pairing.expires - 60 * 1000) {
        pairing = { code: String(crypto.randomInt(0, 1000000)).padStart(6, "0"), expires: Date.now() + CODE_MINUTES * 60 * 1000, tries: 0 };
      }
      return {
        code: pairing.code,
        expiresAt: new Date(pairing.expires).toISOString(),
        urls: phoneUrls(),
        devices: devices.map((d) => ({ name: d.name, added: d.added, lastSeen: d.lastSeen })),
      };
    }

    if (urlPath === "/api/unpair-all" && post) {
      if (!local) throw fail(403, "Phones can be disconnected from the PC only.");
      devices = [];
      pairing = null;
      saveDevices();
      return { ok: true };
    }

    if (!allowed) throw fail(401, "This device isn't connected to the PC.");

    if (urlPath === "/api/rev" && !post) return { rev };
    if (urlPath === "/api/snapshot" && !post) return snapshot();

    if (urlPath === "/api/query" && post) {
      const body = await readBody(req);
      return serial(async () => {
        if (!db.TABLES.includes(body.table)) throw fail(400, "Unknown table.");
        if (!Array.isArray(body.ops)) throw fail(400, "Bad query.");
        let q = db.from(body.table);
        for (const op of body.ops) {
          if (!Array.isArray(op) || !QUERY_METHODS.has(op[0]) || !Array.isArray(op[1])) throw fail(400, "Bad query.");
          q[op[0]](...op[1]);
        }
        const prevRev = rev;
        wrote = false;
        const result = await q._run();
        const didWrite = wrote;
        if (didWrite) changed();
        return { result, wrote: didWrite, rev, prevRev };
      });
    }

    if (urlPath === "/api/sync" && post) {
      const body = await readBody(req);
      if (dev && Date.now() - Date.parse(dev.lastSeen || 0) > 60 * 1000) {
        dev.lastSeen = new Date().toISOString();
        saveDevices();
      }
      return serial(async () => {
        const changes = Array.isArray(body.changes) ? body.changes : [];
        const batch = typeof body.batch === "string" ? body.batch.slice(0, 80) : "";
        const seen = !!batch && batches.includes(batch);
        if (changes.length && !seen) {
          const touched = db.applyChanges(changes);
          if (batch) batches = batches.concat(batch).slice(-KEEP_BATCHES);
          if (touched.length || batch) changed();
        }
        if (body.since !== null && body.since !== undefined && Number(body.since) === rev) return { same: true, rev, pc: os.hostname() };
        return { ...snapshot(), pc: os.hostname() };
      });
    }

    if (urlPath === "/api/import" && post) {
      const body = await readBody(req);
      return serial(async () => {
        let count;
        try {
          count = await db.importAll(body.json, { mode: body.mode === "merge" ? "merge" : "replace" });
        } catch (err) {
          throw fail(400, err.message);
        }
        changed();
        return { count, ...snapshot() };
      });
    }

    if (urlPath === "/api/wipe" && post) {
      return serial(async () => {
        await db.wipe();
        changed();
        return snapshot();
      });
    }

    throw fail(404, "Not found.");
  }

  return {
    devices: () => devices.length,
    async handle(req, res, urlPath) {
      if (!hostOk(req) || req.headers["x-homeops"] !== "1") return send(res, 403, { error: "Forbidden." });
      try {
        send(res, 200, await route(req, urlPath));
      } catch (err) {
        if (!err.status) console.error("[hub]", err);
        send(res, err.status || 500, { error: err.status ? err.message : "Something went wrong on the PC. Nothing was saved." });
      }
    },
  };
};
