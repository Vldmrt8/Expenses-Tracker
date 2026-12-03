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
  ];

  const LOCAL_USER = Object.freeze({
    id: "local-user",
    email: "Saved on this device",
  });

  // ---------- low-level persistence ----------
  let idb = null;
  let backend = "memory";
  const cache = {}; // table -> array of rows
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

  async function readTable(name) {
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
    if (backend === "idb") return idbPut(name, rows);
    if (backend === "ls") {
      localStorage.setItem(LS_PREFIX + name, JSON.stringify(rows));
    }
  }

  function recomputeSeq(name) {
    let max = 0;
    for (const r of cache[name]) {
      const n = Number(r.id);
      if (Number.isFinite(n) && n > max) max = n;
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
      if (row.id === undefined || row.id === null || row.id === "") row.id = seq[this.table]++;
      else {
        const n = Number(row.id);
        if (Number.isFinite(n) && n >= seq[this.table]) seq[this.table] = n + 1;
      }
      if (!row.created_at) row.created_at = new Date().toISOString();
      if (row.user_id === undefined) row.user_id = LOCAL_USER.id;
      return row;
    }

    async _run() {
      try {
        const rows = cache[this.table];
        const t = this.table;

        if (this.action === "select") {
          return this._shape(rows.filter((r) => this._matches(r)));
        }

        let affected = [];

        if (this.action === "insert") {
          affected = this.payload.map((p) => this._newRow(p));
          rows.push(...affected);
        } else if (this.action === "update") {
          for (const r of rows) {
            if (this._matches(r)) {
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
              Object.assign(existing, clone(p));
              existing.updated_at = new Date().toISOString();
              affected.push(existing);
            } else {
              const nr = this._newRow(p);
              rows.push(nr);
              affected.push(nr);
            }
          }
        } else if (this.action === "delete") {
          const keep = [];
          for (const r of rows) (this._matches(r) ? affected : keep).push(r);
          cache[t] = keep;
        }

        if (affected.length) {
          await writeTable(t);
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

  // ---------- public API ----------
  const LocalDB = {
    TABLES,
    user: LOCAL_USER,
    get backend() {
      return backend;
    },

    async init() {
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
      return this;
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
