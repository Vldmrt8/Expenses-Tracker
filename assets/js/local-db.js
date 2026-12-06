/*
 * HomeOps local database
 * ---------------------------------------------------------------
 * On-device storage that replaces the old Supabase cloud backend.
 *
 * Data lives in the phone/browser's IndexedDB (falls back to
 * localStorage if IndexedDB is unavailable). Every table is kept in
 * memory for instant reads and written through to disk on change.
 *
 * It exposes the same small query-builder API the app already used
 * (from().select().eq().order(), insert, update, upsert, delete, ilike,
 * or, in ...) so the feature code did not have to be rewritten.
 *
 * PC hub (sync between the PC and phones): when the page is served by the
 * HomeOps desktop app (scripts/hub.js answers /api/hello), every query is
 * sent to the PC instead, which runs this same file on one shared copy of
 * the records. The PC window and every connected phone see the same data,
 * IDs are handed out in one place, and nothing has to be merged. Records
 * already on a device stay in its own storage, untouched, while it uses the PC.
 *
 * iPhone app sync with the PC (offline first): the app keeps its own records and
 * a list of every row it changed (the "outbox": row before / row after). When
 * the PC can be reached, it sends that list to /api/sync; the PC applies it
 * with applyChanges() and answers with its full copy, which the phone takes,
 * re-applying anything it saved while the request was on its way.
 *   - Rows the phone creates get large unique ids (>= BIG_ID), so they never
 *     clash with the PC's own 1, 2, 3… ids.
 *   - Edits are merged field by field (the newest edit wins); a wallet balance
 *     is merged by adding the change, so money moved on both sides adds up.
 *   - Every batch has an id the PC remembers, so a resend is never applied twice.
 */
(function () {
  "use strict";

  const DB_NAME = "homeops";
  const DB_VERSION = 1;
  const STORE = "tables";
  const LS_PREFIX = "homeops:table:";
  const BACKUP_FORMAT = "homeops-backup";
  const BACKUP_VERSION = 1;

  const TABLES = [
    "groceries",
    "recurring_bills",
    "expense_ledger",
    "expense_items",
    "personal_expenses",
    "transport_expenses",
    "accounts",
    "cash_transactions",
    "piggery_expenses",
    "pigs",
    "feed_consumption_logs",
    "system_settings",
    "credits",
  ];

  const LOCAL_USER = Object.freeze({
    id: "local-user",
    email: "Saved on this device",
  });

  // Ids from this number up are unique ids made by a syncing phone; the
  // ordinary 1, 2, 3… counter ignores them.
  const BIG_ID = 1e14;
  let lastUid = 0;
  function uniqueId() {
    lastUid = Math.max(lastUid + 1, Date.now() * 1000 + Math.floor(Math.random() * 100));
    return lastUid;
  }

  // ---------- low-level persistence ----------
  let idb = null;
  let backend = "memory";
  const cache = {}; // table -> array of rows (in hub mode: a copy of the PC's, for counts and backups)
  const seq = {}; // table -> next numeric id
  const listeners = new Set();

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return reject(new Error("IndexedDB unavailable"));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbGet(key) {
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE, "readonly");
      const r = tx.objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  function idbPut(key, value) {
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  // iPhone app (ios/): the app saves each table as a file in its own storage,
  // which iOS never clears the way it can clear a web view's storage.
  // ios/HomeOps/NativeBridge.swift answers these messages.
  function nativeBridge() {
    try {
      return (typeof window !== "undefined" && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.homeops) || null;
    } catch (_) {
      return null;
    }
  }

  async function readTable(name) {
    if (backend === "native") {
      const text = await nativeBridge().postMessage({ op: "read", table: name });
      return text ? JSON.parse(text) : [];
    }
    if (backend === "idb") return (await idbGet(name)) || [];
    if (backend === "ls") {
      try {
        return JSON.parse(localStorage.getItem(LS_PREFIX + name) || "[]");
      } catch (_) {
        return [];
      }
    }
    return [];
  }

  async function writeTable(name) {
    const rows = cache[name] || [];
    if (backend === "native") return nativeBridge().postMessage({ op: "write", table: name, data: JSON.stringify(rows) });
    if (backend === "idb") return idbPut(name, rows);
    if (backend === "ls") {
      localStorage.setItem(LS_PREFIX + name, JSON.stringify(rows));
    }
  }

  function recomputeSeq(name) {
    let max = 0;
    for (const r of cache[name]) {
      const n = Number(r.id);
      if (Number.isFinite(n) && n < BIG_ID && n > max) max = n;
    }
    seq[name] = max + 1;
  }

  function clone(v) {
    if (v === undefined) return v;
    return typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v));
  }

  function emit(table, op) {
    listeners.forEach((fn) => {
      try {
        fn({ table, op });
      } catch (_) {}
    });
  }

  // ---------- filtering helpers ----------
  const s = (v) => (v === null || v === undefined ? "" : String(v));

  function likeToRegex(pattern, insensitive) {
    const src = s(pattern)
      .split("")
      .map((ch) => {
        if (ch === "%") return ".*";
        if (ch === "_") return ".";
        return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    return new RegExp("^" + src + "$", insensitive ? "is" : "s");
  }

  function cmp(a, b) {
    const na = Number(a);
    const nb = Number(b);
    if (a !== "" && b !== "" && a !== null && b !== null && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return s(a).localeCompare(s(b));
  }

  function makePredicate(col, op, val) {
    switch (op) {
      case "eq":
        return (r) => r[col] !== null && r[col] !== undefined && s(r[col]) === s(val);
      case "neq":
        return (r) => s(r[col]) !== s(val);
      case "gt":
        return (r) => cmp(r[col], val) > 0;
      case "gte":
        return (r) => cmp(r[col], val) >= 0;
      case "lt":
        return (r) => cmp(r[col], val) < 0;
      case "lte":
        return (r) => cmp(r[col], val) <= 0;
      case "in": {
        const set = new Set((val || []).map(s));
        return (r) => set.has(s(r[col]));
      }
      case "is":
        if (val === null || s(val).toLowerCase() === "null") return (r) => r[col] === null || r[col] === undefined;
        if (s(val).toLowerCase() === "true") return (r) => r[col] === true;
        if (s(val).toLowerCase() === "false") return (r) => r[col] === false;
        return (r) => r[col] === val;
      case "like": {
        const re = likeToRegex(val, false);
        return (r) => re.test(s(r[col]));
      }
      case "ilike": {
        const re = likeToRegex(val, true);
        return (r) => re.test(s(r[col]));
      }
      default:
        throw new Error(`Unsupported filter operator: ${op}`);
    }
  }

  // Parses PostgREST-style "col.op.value,col.op.value" used by .or()
  function parseOr(expr) {
    const preds = [];
    let depth = 0;
    let cur = "";
    const parts = [];
    for (const ch of expr) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur);
        cur = "";
      } else cur += ch;
    }
    if (cur) parts.push(cur);
    for (const p of parts) {
      const m = p.trim().match(/^([^.]+)\.([a-z]+)\.(.*)$/);
      if (!m) continue;
      let [, col, op, val] = m;
      if (op === "in") val = val.replace(/^\(|\)$/g, "").split(",");
      preds.push(makePredicate(col, op, val));
    }
    return (r) => preds.some((p) => p(r));
  }

  // ---------- query builder ----------
  class Query {
    constructor(table) {
      if (!cache[table]) cache[table] = [];
      if (seq[table] === undefined) recomputeSeq(table);
      this.table = table;
      this.ops = []; // the builder calls, replayed on the PC in hub mode
      this.depth = 0;
      this.action = "select";
      this.filters = [];
      this.orders = [];
      this.limitN = null;
      this.returning = false;
      this.singleMode = null;
      this.payload = null;
      this.options = {};
    }

    select() {
      if (this.action !== "select") this.returning = true;
      return this;
    }
    insert(rows) {
      this.action = "insert";
      this.payload = Array.isArray(rows) ? rows : [rows];
      return this;
    }
    update(values) {
      this.action = "update";
      this.payload = values || {};
      return this;
    }
    upsert(rows, options = {}) {
      this.action = "upsert";
      this.payload = Array.isArray(rows) ? rows : [rows];
      this.options = options;
      return this;
    }
    delete() {
      this.action = "delete";
      return this;
    }

    eq(c, v) { this.filters.push(makePredicate(c, "eq", v)); return this; }
    neq(c, v) { this.filters.push(makePredicate(c, "neq", v)); return this; }
    gt(c, v) { this.filters.push(makePredicate(c, "gt", v)); return this; }
    gte(c, v) { this.filters.push(makePredicate(c, "gte", v)); return this; }
    lt(c, v) { this.filters.push(makePredicate(c, "lt", v)); return this; }
    lte(c, v) { this.filters.push(makePredicate(c, "lte", v)); return this; }
    in(c, v) { this.filters.push(makePredicate(c, "in", v)); return this; }
    is(c, v) { this.filters.push(makePredicate(c, "is", v)); return this; }
    like(c, v) { this.filters.push(makePredicate(c, "like", v)); return this; }
    ilike(c, v) { this.filters.push(makePredicate(c, "ilike", v)); return this; }
    match(obj) { Object.entries(obj || {}).forEach(([c, v]) => this.eq(c, v)); return this; }
    or(expr) { this.filters.push(parseOr(expr)); return this; }
    filter(c, op, v) { this.filters.push(makePredicate(c, op, v)); return this; }
    order(col, { ascending = true } = {}) { this.orders.push({ col, ascending }); return this; }
    limit(n) { this.limitN = n; return this; }
    single() { this.singleMode = "single"; return this; }
    maybeSingle() { this.singleMode = "maybe"; return this; }

    then(resolve, reject) {
      return this._run().then(resolve, reject);
    }
    catch(reject) {
      return this._run().catch(reject);
    }

    _matches(row) {
      return this.filters.every((f) => f(row));
    }

    _shape(rows) {
      let out = rows;
      if (this.orders.length) {
        out = [...out].sort((a, b) => {
          for (const { col, ascending } of this.orders) {
            const c = cmp(a[col], b[col]);
            if (c !== 0) return ascending ? c : -c;
          }
          return 0;
        });
      }
      if (this.limitN !== null) out = out.slice(0, this.limitN);
      out = clone(out);
      if (this.singleMode) {
        if (out.length === 0) {
          return this.singleMode === "single"
            ? { data: null, error: { message: "No rows found" } }
            : { data: null, error: null };
        }
        return { data: out[0], error: null };
      }
      return { data: out, error: null, count: out.length };
    }

    _newRow(input) {
      const row = clone(input) || {};
      if (row.id === undefined || row.id === null || row.id === "") row.id = link.on ? uniqueId() : seq[this.table]++;
      else {
        const n = Number(row.id);
        if (Number.isFinite(n) && n < BIG_ID && n >= seq[this.table]) seq[this.table] = n + 1;
      }
      if (!row.created_at) row.created_at = new Date().toISOString();
      if (row.user_id === undefined) row.user_id = LOCAL_USER.id;
      return row;
    }

    async _run() {
      // Hub mode: the PC runs the query. A failure throws (not { error }),
      // so a save that didn't reach the PC never looks like it worked.
      if (hub.on) return hubQuery(this);
      try {
        const rows = cache[this.table];
        const t = this.table;

        if (this.action === "select") {
          return this._shape(rows.filter((r) => this._matches(r)));
        }

        let affected = [];
        const befores = []; // row before each change (null = new row), for sync

        if (this.action === "insert") {
          affected = this.payload.map((p) => this._newRow(p));
          rows.push(...affected);
          affected.forEach(() => befores.push(null));
        } else if (this.action === "update") {
          for (const r of rows) {
            if (this._matches(r)) {
              if (link.on) befores.push(clone(r));
              Object.assign(r, clone(this.payload));
              r.updated_at = new Date().toISOString();
              affected.push(r);
            }
          }
        } else if (this.action === "upsert") {
          const keys = (this.options.onConflict || "id").split(",").map((k) => k.trim());
          for (const p of this.payload) {
            const existing = rows.find((r) => keys.every((k) => s(r[k]) === s(p[k] === undefined && k === "user_id" ? LOCAL_USER.id : p[k])));
            if (existing) {
              if (link.on) befores.push(clone(existing));
              Object.assign(existing, clone(p));
              existing.updated_at = new Date().toISOString();
              affected.push(existing);
            } else {
              const nr = this._newRow(p);
              rows.push(nr);
              affected.push(nr);
              befores.push(null);
            }
          }
        } else if (this.action === "delete") {
          const keep = [];
          for (const r of rows) (this._matches(r) ? affected : keep).push(r);
          cache[t] = keep;
        }

        if (affected.length) {
          if (link.on) {
            if (this.action === "delete") affected.forEach((r) => addChange(t, r.id, clone(r), null));
            else affected.forEach((r, i) => addChange(t, r.id, befores[i] || null, clone(r)));
          }
          await writeTable(t);
          if (link.on) await outboxChanged();
          emit(t, this.action);
        }

        if (this.returning || this.singleMode) return this._shapeReturn(affected);
        return { data: null, error: null, count: affected.length };
      } catch (err) {
        console.error(`[LocalDB] ${this.action} on ${this.table} failed`, err);
        return { data: null, error: { message: err.message || String(err) } };
      }
    }

    _shapeReturn(affected) {
      const out = clone(affected);
      if (this.singleMode) return { data: out[0] || null, error: null };
      return { data: out, error: null, count: out.length };
    }
  }

  // Record each builder call (outermost only: match() calls eq() itself) so
  // the PC can rebuild the exact same query.
  const QUERY_METHODS = [
    "select", "insert", "update", "upsert", "delete",
    "eq", "neq", "gt", "gte", "lt", "lte", "in", "is", "like", "ilike",
    "match", "or", "filter", "order", "limit", "single", "maybeSingle",
  ];
  QUERY_METHODS.forEach((name) => {
    const original = Query.prototype[name];
    Query.prototype[name] = function (...args) {
      if (this.depth === 0) this.ops.push([name, clone(args)]);
      this.depth++;
      try {
        return original.apply(this, args);
      } finally {
        this.depth--;
      }
    };
  });

  // ---------- PC hub client ----------
  const HUB_FLAG = "homeops:hub"; // this address is served by the PC hub
  const HUB_TOKEN = "homeops:hubToken"; // this phone's pass, from pairing
  const DOWN_MSG =
    "Can't reach HomeOps on your PC, so nothing was saved. Check that the PC is on, HomeOps is running, and this device is on the same Wi-Fi.";
  // The PC's server loads the database code once, when it starts: after an update it
  // doesn't know new tables (or /api/sync) until HomeOps is restarted there.
  const OUTDATED_MSG =
    'HomeOps on your PC is still running the older version, so this wasn\'t saved. On the PC, right-click the HomeOps icon near the clock, choose "Stop HomeOps and quit", then open HomeOps again from the Desktop icon.';
  const hub = { on: false, state: "off", local: false, pcName: "", rev: null, token: null, timer: null, refreshing: null };
  const hubListeners = new Set();

  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
    del(k) { try { localStorage.removeItem(k); } catch (_) {} },
  };

  function setHubState(state) {
    if (hub.state === state) return;
    hub.state = state;
    hubListeners.forEach((fn) => {
      try { fn(state); } catch (_) {}
    });
  }

  async function api(path, { method = "GET", body, timeout = 10000 } = {}) {
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
    const headers = { "X-HomeOps": "1" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (hub.token) headers.Authorization = "Bearer " + hub.token;
    let res;
    try {
      res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
    } catch (_) {
      if (hub.on) setHubState("down");
      throw new Error(DOWN_MSG);
    } finally {
      if (timer) clearTimeout(timer);
    }
    let json = null;
    try { json = await res.json(); } catch (_) {}
    if (res.status === 401 && hub.on) {
      hub.token = null;
      ls.del(HUB_TOKEN);
      setHubState("pair");
      throw new Error("This device isn't connected to your PC any more. Connect it again with a new code.");
    }
    if (res.status === 400 && json && json.error === "Unknown table.") throw new Error(OUTDATED_MSG);
    if (!res.ok) throw new Error((json && json.error) || `HomeOps on your PC answered with an error (${res.status}).`);
    return json || {};
  }

  function applySnapshot(snap) {
    TABLES.forEach((t) => {
      cache[t] = Array.isArray(snap.tables && snap.tables[t]) ? snap.tables[t] : [];
      recomputeSeq(t);
    });
    hub.rev = snap.rev;
  }

  function clearMirror() {
    TABLES.forEach((t) => {
      cache[t] = [];
      recomputeSeq(t);
    });
  }

  // Fetches the PC's records; tells the app to reload when they changed
  // since this device last looked (someone saved on another device).
  function refreshFromHub(announce) {
    if (hub.refreshing) return hub.refreshing;
    const before = hub.rev;
    hub.refreshing = api("/api/snapshot")
      .then((snap) => {
        applySnapshot(snap);
        if (hub.state !== "ready") setHubState("ready");
        if (announce && snap.rev !== before) emit("*", "sync");
      })
      .finally(() => {
        hub.refreshing = null;
      });
    return hub.refreshing;
  }

  async function checkHub() {
    if (!hub.on || hub.state === "pair") return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    try {
      if (hub.state === "down") {
        await refreshFromHub(true);
        return;
      }
      const { rev } = await api("/api/rev", { timeout: 6000 });
      if (rev !== hub.rev) await refreshFromHub(true);
    } catch (_) {
      // api() has already switched to "down" or "pair"
    }
  }

  function startHubWatch() {
    if (hub.timer) return;
    hub.timer = setInterval(checkHub, 4000);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", checkHub);
    if (typeof window.addEventListener === "function") {
      window.addEventListener("focus", checkHub);
      window.addEventListener("online", checkHub);
    }
  }

  async function hubQuery(q) {
    if (hub.state === "pair") throw new Error("Connect this device to your PC first.");
    const r = await api("/api/query", { method: "POST", body: { table: q.table, ops: q.ops } });
    if (r.wrote) {
      const missed = r.prevRev !== hub.rev; // another device saved in between
      hub.rev = r.rev;
      // Keep the copy used for counts and backups current, quietly
      setTimeout(() => refreshFromHub(missed).catch(() => {}), 300);
    }
    if (hub.state === "down") refreshFromHub(true).catch(() => {});
    return r.result;
  }

  // Is this page served by the PC hub? 404 = an ordinary server (npm run dev).
  async function detectHub() {
    if (typeof location === "undefined" || !/^https?:$/.test(location.protocol) || typeof fetch !== "function") return;
    let hello = null;
    let reachable = true;
    try {
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 3000) : null;
      hub.token = ls.get(HUB_TOKEN);
      const headers = { "X-HomeOps": "1" };
      if (hub.token) headers.Authorization = "Bearer " + hub.token;
      const res = await fetch("/api/hello", { headers, cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
      if (timer) clearTimeout(timer);
      if (res.ok) hello = await res.json().catch(() => null);
    } catch (_) {
      reachable = false;
    }

    if (hello && hello.app === "HomeOps-hub") {
      hub.on = true;
      hub.local = !!hello.local;
      hub.pcName = hello.pc || "";
      ls.set(HUB_FLAG, "1");
      if (!hello.paired) {
        hub.token = null;
        ls.del(HUB_TOKEN);
        clearMirror();
        hub.state = "pair";
      } else {
        try {
          applySnapshot(await api("/api/snapshot"));
          hub.state = "ready";
        } catch (_) {
          clearMirror();
          if (hub.state === "off") hub.state = "down";
        }
      }
      startHubWatch();
    } else if (!reachable && ls.get(HUB_FLAG) === "1") {
      // Opened from the saved copy while the PC can't be reached
      hub.on = true;
      hub.state = "down";
      clearMirror();
      startHubWatch();
    } else if (reachable) {
      ls.del(HUB_FLAG);
    }
  }

  // ---------- merging changes from another device (PC hub and phone) ----------
  // Rows that mean "the same thing" even with different ids: a second copy
  // made on another device is folded into the first.
  const NATURAL_KEYS = {
    system_settings: { keys: ["user_id", "key"], merge: true },
    feed_consumption_logs: { keys: ["pig_id", "date", "meal_label"], only: (r) => r.meal_label === "Daily Quota" },
  };
  const sameValue = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

  /** Applies [{ t, id, before, after }] to the records; returns the tables it changed. */
  function applyChanges(list) {
    const touched = new Set();
    for (const ch of Array.isArray(list) ? list : []) {
      if (!ch || !TABLES.includes(ch.t) || ch.id === undefined || ch.id === null) continue;
      const rows = cache[ch.t] || (cache[ch.t] = []);
      const idx = rows.findIndex((r) => s(r.id) === s(ch.id));
      const after = ch.after && typeof ch.after === "object" ? ch.after : null;
      const before = ch.before && typeof ch.before === "object" ? ch.before : null;

      if (!after) {
        if (idx >= 0) {
          rows.splice(idx, 1);
          touched.add(ch.t);
        }
        continue;
      }
      if (!before) {
        if (idx >= 0) Object.assign(rows[idx], clone(after));
        else {
          const nat = NATURAL_KEYS[ch.t];
          const dup = nat && (!nat.only || nat.only(after))
            ? rows.find((r) => (!nat.only || nat.only(r)) && nat.keys.every((k) => s(r[k]) === s(after[k])))
            : null;
          if (dup) {
            if (!nat.merge) continue;
            const keepId = dup.id;
            Object.assign(dup, clone(after));
            dup.id = keepId;
          } else rows.push(clone(after));
        }
        touched.add(ch.t);
        continue;
      }
      if (idx < 0) continue; // deleted on the other side: that wins
      const row = rows[idx];
      // Both sides changed the same field: the later edit wins (updated_at), not the later sync
      const otherIsNewer = s(row.updated_at) > s(after.updated_at);
      new Set([...Object.keys(before), ...Object.keys(after)]).forEach((k) => {
        if (k === "id" || k === "updated_at" || sameValue(before[k], after[k])) return;
        if (ch.t === "accounts" && k === "balance") {
          row.balance = Math.round((Number(row.balance || 0) + Number(after.balance || 0) - Number(before.balance || 0)) * 100) / 100;
          return;
        }
        if (otherIsNewer && !sameValue(row[k], before[k])) return;
        if (after[k] === undefined) delete row[k];
        else row[k] = clone(after[k]);
      });
      if (s(after.updated_at) > s(row.updated_at)) row.updated_at = after.updated_at;
      touched.add(ch.t);
    }
    touched.forEach((t) => recomputeSeq(t));
    return [...touched];
  }

  // ---------- iPhone app: sync with the PC ----------
  const LINK_FILE = "sync_link";
  const OUTBOX_FILE = "sync_outbox";
  const OFFLINE_MSG = "Can't reach HomeOps on your PC. Check that the PC is on, HomeOps is running there, and this phone is on the same Wi-Fi.";
  const link = { on: false, url: "", token: "", pcName: "", lastRev: null, lastSync: null, state: "off", error: "", busy: null, timer: null, soon: null, pending: null };
  const outbox = { inflight: null, pending: [] };
  const linkListeners = new Set();

  function setLinkState(state) {
    link.state = state;
    linkListeners.forEach((fn) => {
      try { fn(LocalDB.link); } catch (_) {}
    });
  }

  async function writeValue(name, value) {
    await nativeBridge().postMessage({ op: "write", table: name, data: JSON.stringify(value === undefined ? null : value) });
  }
  async function readValue(name) {
    try {
      const text = await nativeBridge().postMessage({ op: "read", table: name });
      return text ? JSON.parse(text) : null;
    } catch (_) {
      return null;
    }
  }

  function addChange(t, id, before, after) {
    const c = outbox.pending.find((x) => x.t === t && s(x.id) === s(id));
    if (!c) outbox.pending.push({ t, id, before, after });
    else if (c.before === null && after === null) outbox.pending.splice(outbox.pending.indexOf(c), 1); // made and removed offline
    else c.after = after; // keep the oldest "before"
  }

  async function saveOutbox() {
    await writeValue(OUTBOX_FILE, outbox);
  }
  async function saveLink() {
    await writeValue(LINK_FILE, link.on ? { url: link.url, token: link.token, pcName: link.pcName, lastRev: link.lastRev, lastSync: link.lastSync } : null);
  }

  async function outboxChanged() {
    await saveOutbox();
    if (link.state !== "syncing") setLinkState(link.state === "unpaired" ? "unpaired" : "waiting");
    syncSoon(1500);
  }

  function waitingCount() {
    return outbox.pending.length + (outbox.inflight ? outbox.inflight.changes.length : 0);
  }

  // "192.168.1.5:5180", "http://192.168.1.5:5180/" → "http://192.168.1.5:5180"
  function normalizeAddress(text) {
    let a = String(text || "").trim().replace(/\s+/g, "");
    if (!a) return "";
    if (!/^https?:\/\//i.test(a)) a = "http://" + a;
    try {
      const u = new URL(a);
      return `${u.protocol}//${u.hostname}:${u.port || "5180"}`;
    } catch (_) {
      return "";
    }
  }

  // Requests go through the app (NativeBridge "http"), not the page, so the
  // web view's cross-site rules don't apply.
  async function pcRequest(base, token, path, body, timeout = 10000) {
    const headers = { "X-HomeOps": "1" };
    if (token) headers.Authorization = "Bearer " + token;
    const msg = { op: "http", url: base + path, method: body === undefined ? "GET" : "POST", headers, timeout };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      msg.body = JSON.stringify(body);
    }
    let r;
    try {
      r = await nativeBridge().postMessage(msg);
    } catch (_) {
      throw Object.assign(new Error(OFFLINE_MSG), { offline: true });
    }
    let json = null;
    try { json = JSON.parse((r && r.body) || "null"); } catch (_) {}
    const status = Number(r && r.status) || 0;
    if (status === 401) throw Object.assign(new Error("Your PC doesn't recognize this phone any more. Connect it again with a new code."), { unpaired: true });
    if (status === 403 && json && json.error === "Forbidden.") throw new Error("Your PC refused the connection. Use the address shown in HomeOps on the PC.");
    if ((status === 404 && path === "/api/sync") || (status === 400 && json && json.error === "Unknown table.")) throw new Error(OUTDATED_MSG.replace("so this wasn't saved", "so it can't sync yet"));
    if (status < 200 || status >= 300) throw new Error((json && json.error) || `HomeOps on your PC answered with an error (${status}).`);
    return json || {};
  }

  /** Replaces the records with the PC's, then re-applies changes still waiting to be sent. */
  async function takeSnapshot(tables) {
    const old = {};
    for (const t of TABLES) {
      old[t] = JSON.stringify(cache[t] || []);
      cache[t] = Array.isArray(tables && tables[t]) ? tables[t] : [];
      recomputeSeq(t);
    }
    applyChanges(outbox.pending);
    let changed = false;
    for (const t of TABLES) {
      if (old[t] === JSON.stringify(cache[t])) continue;
      changed = true;
      await writeTable(t);
    }
    return changed;
  }

  async function syncNow({ timeout = 10000 } = {}) {
    if (!link.on) return false;
    if (link.busy) return link.busy;
    link.busy = (async () => {
      setLinkState("syncing");
      try {
        if (!outbox.inflight && outbox.pending.length) {
          outbox.inflight = { batch: `b${uniqueId()}${Math.random().toString(36).slice(2, 8)}`, changes: outbox.pending };
          outbox.pending = [];
          await saveOutbox();
        }
        const sending = outbox.inflight;
        const r = await pcRequest(link.url, link.token, "/api/sync", { batch: sending ? sending.batch : null, changes: sending ? sending.changes : [], since: link.lastRev }, timeout);
        if (sending) outbox.inflight = null;
        let changed = false;
        if (!r.same) changed = await takeSnapshot(r.tables);
        link.lastRev = r.rev;
        link.lastSync = Date.now();
        link.error = "";
        if (r.pc) link.pcName = r.pc;
        await saveOutbox();
        await saveLink();
        setLinkState(outbox.pending.length ? "waiting" : "synced");
        if (changed) emit("*", "sync");
        if (outbox.pending.length) syncSoon(300);
        return true;
      } catch (err) {
        link.error = err.message || OFFLINE_MSG;
        setLinkState(err.unpaired ? "unpaired" : err.offline ? "offline" : "error");
        return false;
      } finally {
        link.busy = null;
      }
    })();
    return link.busy;
  }

  function syncSoon(ms) {
    if (!link.on) return;
    clearTimeout(link.soon);
    link.soon = setTimeout(() => syncNow().catch(() => {}), ms);
  }

  function visible() {
    return typeof document === "undefined" || document.visibilityState !== "hidden";
  }

  function onWake() {
    if (link.on && visible()) syncSoon(200);
  }

  function startLinkWatch() {
    if (link.timer) return;
    // Every 15 seconds while the app is open (a quick "anything new?" when nothing is waiting)
    link.timer = setInterval(() => {
      if (link.on && visible()) syncNow().catch(() => {});
    }, 15000);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onWake);
    if (typeof window.addEventListener === "function") window.addEventListener("online", onWake);
  }

  function stopLinkWatch() {
    clearInterval(link.timer);
    clearTimeout(link.soon);
    link.timer = null;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onWake);
    if (typeof window.removeEventListener === "function") window.removeEventListener("online", onWake);
  }

  function countRecords(tables) {
    return TABLES.filter((t) => t !== "system_settings").reduce((n, t) => n + ((tables && tables[t]) || []).length, 0);
  }

  function deviceName() {
    const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
    if (/iPhone/.test(ua)) return "iPhone";
    if (/iPad/.test(ua)) return "iPad";
    if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
    if (/Windows/.test(ua)) return "Windows PC";
    if (/Mac OS X/.test(ua)) return "Mac";
    return "Browser";
  }

  // ---------- public API ----------
  const LocalDB = {
    TABLES,
    user: LOCAL_USER,
    get backend() {
      return backend;
    },

    async init(opts = {}) {
      if (opts.server) {
        // The PC's copy (scripts/hub.js): plain memory, the hub saves it to disk
        backend = "memory";
        TABLES.forEach((t) => {
          cache[t] = [];
          recomputeSeq(t);
        });
        return this;
      }
      if (nativeBridge()) {
        // iPhone app: files in the app's own storage (a failure here must not
        // fall back to empty storage that would then be saved over the files)
        backend = "native";
        for (const t of TABLES) {
          cache[t] = (await readTable(t)) || [];
          recomputeSeq(t);
        }
        const saved = await readValue(LINK_FILE);
        if (saved && saved.url && saved.token) {
          Object.assign(link, { on: true, url: saved.url, token: saved.token, pcName: saved.pcName || "", lastRev: saved.lastRev ?? null, lastSync: saved.lastSync || null, state: "waiting" });
          const box = await readValue(OUTBOX_FILE);
          if (box) {
            outbox.inflight = box.inflight || null;
            outbox.pending = Array.isArray(box.pending) ? box.pending : [];
          }
          startLinkWatch();
          syncSoon(400); // in the background: the app opens at once, even away from home
        }
        return this;
      }
      try {
        idb = await openIdb();
        backend = "idb";
      } catch (err) {
        console.warn("[LocalDB] IndexedDB unavailable, using localStorage", err);
        try {
          localStorage.setItem("homeops:probe", "1");
          localStorage.removeItem("homeops:probe");
          backend = "ls";
        } catch (_) {
          backend = "memory";
        }
      }
      for (const t of TABLES) {
        cache[t] = (await readTable(t)) || [];
        recomputeSeq(t);
      }
      // Ask the browser not to evict our data under storage pressure
      try {
        if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
      } catch (_) {}
      await detectHub();
      return this;
    },

    // True inside the iPhone app (ios/)
    get native() {
      return backend === "native";
    },

    // iPhone app: a small value kept in the app's own files, outside the tables
    // (so it is never in a backup). Used for the receipt-scan key. No-op elsewhere.
    async keepDeviceValue(name, value) {
      if (backend !== "native") return;
      await nativeBridge().postMessage({ op: "write", table: name, data: JSON.stringify(value === undefined ? null : value) });
    },
    async readDeviceValue(name) {
      if (backend !== "native") return null;
      try {
        const text = await nativeBridge().postMessage({ op: "read", table: name });
        return text ? JSON.parse(text) : null;
      } catch (_) {
        return null;
      }
    },

    // ---------- iPhone app: sync with the PC ----------
    // { on, state: "off" | "syncing" | "synced" | "waiting" | "offline" | "error" | "unpaired",
    //   pcName, address, lastSync (ms), waiting (changes not sent yet), error }
    get link() {
      return { on: link.on, state: link.on ? link.state : "off", pcName: link.pcName, address: link.url.replace(/^https?:\/\//, ""), lastSync: link.lastSync, waiting: waitingCount(), error: link.error };
    },

    onLinkState(fn) {
      linkListeners.add(fn);
      return () => linkListeners.delete(fn);
    },

    /** Step 1: pair with the code shown on the PC and look at both sides' records. */
    async linkStart(address, code) {
      if (backend !== "native") throw new Error("Syncing with the PC is for the HomeOps iPhone app.");
      const url = normalizeAddress(address);
      if (!url) throw new Error("Type the address shown on your PC, like 192.168.1.5:5180.");
      let token;
      try {
        ({ token } = await pcRequest(url, "", "/api/pair", { code: String(code || "").replace(/\D/g, ""), name: "iPhone app" }, 12000));
      } catch (err) {
        if (err.offline) throw new Error(`Can't reach ${url.replace(/^https?:\/\//, "")}. Check the address, that HomeOps is running on the PC, and that this phone is on the same Wi-Fi. If the iPhone asked about Local Network access, tap Allow and try again.`);
        throw err;
      }
      const hello = await pcRequest(url, token, "/api/hello", undefined, 8000).catch(() => ({}));
      const snap = await pcRequest(url, token, "/api/sync", { batch: null, changes: [], since: null }, 30000);
      link.pending = { url, token, pcName: (hello && hello.pc) || snap.pc || "", snap };
      return { pcName: link.pending.pcName, pcRecords: countRecords(snap.tables), phoneRecords: countRecords(cache) };
    },

    /** Step 2: keep the PC's records ("pc") or this phone's ("phone"), then stay in sync. */
    async linkFinish(keep) {
      const p = link.pending;
      if (!p) throw new Error("Start again: type the address and a new code.");
      let snap = p.snap;
      if (keep === "phone") {
        const r = await pcRequest(p.url, p.token, "/api/import", { json: this.exportAll(), mode: "replace" }, 60000);
        snap = { rev: r.rev, tables: r.tables };
      }
      outbox.inflight = null;
      outbox.pending = [];
      Object.assign(link, { on: true, url: p.url, token: p.token, pcName: p.pcName, lastRev: snap.rev, lastSync: Date.now(), error: "", pending: null });
      await takeSnapshot(snap.tables);
      await saveOutbox();
      await saveLink();
      startLinkWatch();
      setLinkState("synced");
      emit("*", "sync");
      return true;
    },

    /** Stop syncing. The records stay on this phone; changes not sent yet stay only here. */
    async unlink() {
      stopLinkWatch();
      Object.assign(link, { on: false, url: "", token: "", pcName: "", lastRev: null, lastSync: null, error: "", pending: null });
      outbox.inflight = null;
      outbox.pending = [];
      if (backend === "native") {
        await writeValue(LINK_FILE, null);
        await saveOutbox();
      }
      setLinkState("off");
    },

    /** Send waiting changes and fetch the PC's now. Resolves true when it worked. */
    syncNow() {
      return syncNow();
    },

    // The PC hub applies a phone's changes with this (scripts/hub.js)
    applyChanges(list) {
      return applyChanges(list);
    },

    // iPhone app: hand a file to the iOS share sheet (Save to Files, AirDrop, Messenger…).
    // Resolves "saved" or "cancelled".
    shareFile(name, text) {
      return nativeBridge().postMessage({ op: "share", name, text });
    },

    // ---------- PC hub (sync) ----------
    // { on, state: "off" | "ready" | "pair" | "down", local: this is the PC itself, pcName }
    get hub() {
      return { on: hub.on, state: hub.state, local: hub.local, pcName: hub.pcName };
    },

    onHubState(fn) {
      hubListeners.add(fn);
      return () => hubListeners.delete(fn);
    },

    // A phone types the 6-digit code shown on the PC
    async pair(code) {
      const r = await api("/api/pair", { method: "POST", body: { code: String(code || "").replace(/\D/g, ""), name: deviceName() } });
      hub.token = r.token;
      ls.set(HUB_TOKEN, r.token);
      hub.state = "pairing";
      await refreshFromHub(false);
      return true;
    },

    // Try the PC again now (the app also checks every few seconds)
    async retryHub() {
      await refreshFromHub(true);
    },

    // Make sure counts() and exportAll() reflect the PC's latest records
    async sync() {
      if (hub.on && hub.state !== "pair") await refreshFromHub(true);
    },

    // On the PC only: the phone address, a fresh pairing code, connected phones
    pairingInfo() {
      return api("/api/pairing");
    },

    unpairAll() {
      return api("/api/unpair-all", { method: "POST", body: {} });
    },

    from(table) {
      return new Query(table);
    },

    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    // Supabase-compatible auth stub: there is exactly one user, the device owner.
    auth: {
      async getSession() {
        return { data: { session: { user: LOCAL_USER } }, error: null };
      },
      async signOut() {
        return { error: null };
      },
    },

    counts() {
      const out = {};
      TABLES.forEach((t) => (out[t] = (cache[t] || []).length));
      return out;
    },

    async estimateUsage() {
      if (hub.on) return null; // the records are on the PC, not in this browser
      try {
        if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate();
      } catch (_) {}
      return null;
    },

    exportAll() {
      const tables = {};
      TABLES.forEach((t) => (tables[t] = clone(cache[t] || [])));
      return {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        app: "HomeOps",
        exportedAt: new Date().toISOString(),
        tables,
      };
    },

    /**
     * Restores a backup. Accepts this app's backup file or a raw
     * { tables: { table_name: [...] } } / { table_name: [...] } object
     * (e.g. the cloud export tool's output).
     */
    async importAll(json, { mode = "replace" } = {}) {
      if (link.on) {
        // Restoring on a syncing phone restores the PC too (or the next sync would undo it)
        const r = await pcRequest(link.url, link.token, "/api/import", { json, mode }, 60000);
        outbox.inflight = null;
        outbox.pending = [];
        link.lastRev = r.rev;
        await takeSnapshot(r.tables);
        await saveOutbox();
        await saveLink();
        emit("*", "import");
        return r.count;
      }
      if (hub.on) {
        const r = await api("/api/import", { method: "POST", body: { json, mode }, timeout: 60000 });
        applySnapshot(r);
        emit("*", "import");
        return r.count;
      }
      const src = json && json.tables ? json.tables : json;
      if (!src || typeof src !== "object") throw new Error("This file isn't a HomeOps backup.");
      const known = TABLES.filter((t) => Array.isArray(src[t]));
      if (!known.length) throw new Error("No HomeOps tables were found in this file.");
      for (const t of TABLES) {
        const incoming = Array.isArray(src[t]) ? clone(src[t]) : null;
        if (mode === "replace") cache[t] = incoming || [];
        else if (incoming) {
          const ids = new Set(cache[t].map((r) => s(r.id)));
          incoming.forEach((r) => {
            if (!ids.has(s(r.id))) cache[t].push(r);
          });
        }
        // Rows exported from the old cloud account carry that account's
        // user id; on this device everything belongs to the local owner.
        cache[t].forEach((r) => {
          r.user_id = LOCAL_USER.id;
        });
        recomputeSeq(t);
        await writeTable(t);
      }
      emit("*", "import");
      return known.length;
    },

    async wipe() {
      if (link.on) {
        const r = await pcRequest(link.url, link.token, "/api/wipe", {}, 30000);
        outbox.inflight = null;
        outbox.pending = [];
        link.lastRev = r.rev;
        await takeSnapshot(r.tables);
        await saveOutbox();
        await saveLink();
        emit("*", "wipe");
        return;
      }
      if (hub.on) {
        applySnapshot(await api("/api/wipe", { method: "POST", body: {} }));
        emit("*", "wipe");
        return;
      }
      for (const t of TABLES) {
        cache[t] = [];
        seq[t] = 1;
        await writeTable(t);
      }
      emit("*", "wipe");
    },
  };

  window.LocalDB = LocalDB;
})();
