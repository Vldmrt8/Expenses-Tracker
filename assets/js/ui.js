// ==========================================
// PART 6: MOBILE SHELL — sheets, search, backup/restore, responsive tables
// ==========================================

// ---------- Bottom sheets ----------
function openSheet(id) {
  closeSheets();
  const el = document.getElementById(id);
  if (!el) return;
  const panel = el.querySelector(".sheet-panel");
  if (panel) {
    panel.classList.remove("is-expanded", "is-dragging", "is-settling");
    panel.style.transform = "";
  }
  el.classList.add("is-open");
  document.body.classList.add("sheet-open");
  if (typeof lucide !== "undefined") lucide.createIcons();
  syncOverlayHistory();
}

function closeSheets() {
  // A form closes through closeForm so its cleanup runs (e.g. a receipt scan is cancelled)
  if (typeof FORM !== "undefined" && FORM && document.getElementById("form-sheet").classList.contains("is-open")) closeForm();
  document.querySelectorAll(".sheet.is-open").forEach((el) => el.classList.remove("is-open"));
  document.body.classList.remove("sheet-open", "add-open");
  syncOverlayHistory();
}

function openAddSheet() {
  // The + button doubles as the close button while the sheet is open
  if (document.body.classList.contains("add-open")) {
    closeSheets();
    return;
  }
  openSheet("add-sheet");
  document.body.classList.add("add-open");
}

function openMoreSheet() {
  const poolEl = document.getElementById("more-pool-value");
  if (poolEl) poolEl.textContent = formatPHP(appState.monthlyPool);
  const trackersEl = document.getElementById("more-trackers-value");
  if (trackersEl) trackersEl.textContent = trackerOn("piggery") ? "All shown" : "Piggery hidden";
  openSheet("more-sheet");
}

// Runs one of the existing "open … modal" functions from a sheet tile
function sheetAction(fnName) {
  closeSheets();
  // Look the opener up on window first, then in the shared script scope
  // (names declared with const don't live on window).
  let fn = window[fnName];
  if (typeof fn !== "function") {
    try {
      fn = new Function(`return typeof ${fnName} === "function" ? ${fnName} : null`)();
    } catch (_) {
      fn = null;
    }
  }
  if (typeof fn === "function") fn();
  else {
    console.error("Missing action:", fnName);
    showToast("Couldn't open that form. Reload the app and try again.", "danger");
  }
}

function sheetTab(tab) {
  closeSheets();
  switchTab(tab);
}

// ---------- Back button and Esc ----------
// While any sheet, form or dialog is open, one history entry sits on top, so
// the phone's Back button closes it instead of leaving the app.
const OVERLAY_HISTORY = { pushed: false, skipPop: false, timer: 0 };

function anyOverlayOpen() {
  const confirm = document.getElementById("confirm-modal");
  return !!document.querySelector(".sheet.is-open") || !!(confirm && !confirm.classList.contains("hidden"));
}

// Batched to the end of the current task, so closing one sheet and opening
// the next (a tile in the Add sheet opening a form) keeps the same entry
function syncOverlayHistory() {
  clearTimeout(OVERLAY_HISTORY.timer);
  OVERLAY_HISTORY.timer = setTimeout(() => {
    const open = anyOverlayOpen();
    if (open && !OVERLAY_HISTORY.pushed) {
      history.pushState({ homeopsOverlay: true }, "");
      OVERLAY_HISTORY.pushed = true;
    } else if (!open && OVERLAY_HISTORY.pushed) {
      OVERLAY_HISTORY.pushed = false;
      OVERLAY_HISTORY.skipPop = true;
      history.back();
    }
  }, 0);
}

// Closes whatever is on top: a dialog, then a form (asking first if it has
// unsaved changes), then any sheet
function dismissTopOverlay() {
  const confirm = document.getElementById("confirm-modal");
  if (confirm && !confirm.classList.contains("hidden")) closeConfirmModal(false);
  else if (document.getElementById("form-sheet").classList.contains("is-open")) requestCloseForm();
  else closeSheets();
}

window.addEventListener("popstate", () => {
  if (OVERLAY_HISTORY.skipPop) {
    OVERLAY_HISTORY.skipPop = false;
    return;
  }
  if (!OVERLAY_HISTORY.pushed) return;
  OVERLAY_HISTORY.pushed = false;
  dismissTopOverlay();
  syncOverlayHistory(); // still open (kept editing)? put the entry back
});

window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !anyOverlayOpen()) return;
  e.preventDefault();
  dismissTopOverlay();
});

// ---------- Drag the grip: down to close, up (or tap) to expand ----------
(function initSheetDrag() {
  let drag = null;
  const isPhone = () => window.matchMedia("(max-width: 767px)").matches;

  document.addEventListener("pointerdown", (e) => {
    const handle = e.target.closest("[data-drag-handle]");
    if (!handle || !isPhone()) return;
    if (e.target.closest("button, input, select, textarea, a, label")) return;
    const panel = handle.closest(".sheet-panel");
    if (!panel) return;
    drag = { panel, startY: e.clientY, dy: 0, id: e.pointerId, onGrip: !!e.target.closest(".sheet-handle"), t: Date.now() };
    panel.classList.add("is-dragging");
    try {
      handle.setPointerCapture(e.pointerId);
    } catch (_) {}
  });

  document.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.dy = e.clientY - drag.startY;
    // pull down follows the finger; pull up is resisted until it expands
    const y = drag.dy > 0 ? drag.dy : Math.max(drag.dy / 4, -24);
    drag.panel.style.transform = `translateY(${y}px)`;
    if (drag.dy < -50 && !drag.panel.classList.contains("is-expanded")) drag.panel.classList.add("is-expanded");
  });

  const end = (e) => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const { panel, dy, onGrip, t } = drag;
    drag = null;
    panel.classList.remove("is-dragging");
    const fast = Date.now() - t < 250;
    if (dy > 110 || (fast && dy > 50)) {
      panel.classList.add("is-settling");
      panel.style.transform = "translateY(100%)";
      setTimeout(() => {
        panel.classList.remove("is-settling");
        panel.style.transform = "";
        if (panel.id === "form-panel") requestCloseForm();
        else closeSheets();
      }, 200);
      return;
    }
    if (Math.abs(dy) < 6 && onGrip) panel.classList.toggle("is-expanded");
    panel.classList.add("is-settling");
    panel.style.transform = "";
    setTimeout(() => panel.classList.remove("is-settling"), 260);
  };
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
})();

// ---------- Mobile search ----------
function openMobileSearch() {
  const wrap = document.getElementById("global-search-wrap");
  if (!wrap) return;
  document.body.classList.add("search-open");
  wrap.classList.remove("hidden");
  const input = document.getElementById("global-search-input");
  if (input) setTimeout(() => input.focus(), 30);
}

function closeMobileSearch() {
  const wrap = document.getElementById("global-search-wrap");
  const input = document.getElementById("global-search-input");
  if (input) input.value = "";
  if (typeof closeGlobalSearch === "function") closeGlobalSearch();
  document.body.classList.remove("search-open");
  if (wrap && window.matchMedia("(max-width: 767px)").matches) wrap.classList.add("hidden");
}

// Close the mobile search once a result is picked
document.addEventListener("click", (e) => {
  if (!document.body.classList.contains("search-open")) return;
  if (e.target.closest && e.target.closest("#global-search-results button, #global-search-results [onclick]")) {
    setTimeout(closeMobileSearch, 0);
  }
});

// ---------- Backup & data ----------
const LAST_BACKUP_KEY = "homeops:lastBackupAt";

function readLastBackup() {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY);
  } catch (_) {
    return null;
  }
}

// ---------- PC hub (sync with phones) ----------
// When the desktop app serves HomeOps, records live on the PC (see local-db.js).
// A phone pairs once with a 6-digit code; after that both show the same data.
let hubGateWaiters = [];
let hubSyncTimer = null;
let hubPanelTimer = null;

function showHubGate(state) {
  const gate = document.getElementById("hub-gate");
  if (!gate) return;
  const pair = state === "pair";
  document.getElementById("hub-gate-pair").classList.toggle("hidden", !pair);
  document.getElementById("hub-gate-down").classList.toggle("hidden", pair);
  const msg = document.getElementById("hub-gate-down-msg");
  if (msg && localDb.hub.local) {
    msg.textContent = "HomeOps keeps your records on this PC, and its server isn't running. Click the HomeOps icon on your Desktop to start it.";
  }
  gate.classList.remove("hidden");
  if (pair) setTimeout(() => document.getElementById("hub-code")?.focus(), 50);
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function hideHubGate() {
  document.getElementById("hub-gate")?.classList.add("hidden");
}

function onHubState(state) {
  if (state === "ready") {
    hideHubGate();
    const waiting = hubGateWaiters;
    hubGateWaiters = [];
    waiting.forEach((resolve) => resolve());
  } else if (state === "pair" || state === "down") {
    showHubGate(state);
  }
}

// Another device saved: reload what's on screen
function reloadAfterSync({ op }) {
  if (op !== "sync") return;
  clearTimeout(hubSyncTimer);
  hubSyncTimer = setTimeout(() => {
    if (currentUser) reloadState();
    if (isDataSheetOpen()) refreshDataSummary();
  }, 150);
}

// Called once at startup, before the records are loaded
async function runHubGate() {
  const h = localDb.hub;
  if (localDb.native) {
    // iPhone app: records synced from the PC arrive in the background
    localDb.onChange(reloadAfterSync);
    localDb.onLinkState(() => {
      // Don't redraw the connect form while it's being typed in
      if (isDataSheetOpen() && (localDb.link.on || !document.getElementById("link-address"))) renderHubPanel();
    });
  }
  if (!h.on) return;
  localDb.onHubState(onHubState);
  localDb.onChange(reloadAfterSync);
  if (h.state === "ready") return;
  showHubGate(h.state);
  await new Promise((resolve) => hubGateWaiters.push(resolve));
}

async function submitHubCode(e) {
  e.preventDefault();
  const input = document.getElementById("hub-code");
  const err = document.getElementById("hub-code-error");
  const btn = document.getElementById("hub-code-submit");
  const code = (input.value || "").replace(/\D/g, "");
  const fail = (msg) => {
    err.textContent = msg;
    err.classList.remove("hidden");
    input.focus();
  };
  if (code.length !== 6) return fail("Type the 6 digits shown on your PC.");
  err.classList.add("hidden");
  btn.disabled = true;
  try {
    await localDb.pair(code);
    input.value = "";
    showToast("Connected to your PC.", "success");
  } catch (ex) {
    fail(ex.message || "Couldn't connect. Try again.");
  } finally {
    btn.disabled = false;
  }
}

async function retryHubNow(btn) {
  if (btn) btn.disabled = true;
  try {
    await localDb.retryHub();
  } catch (_) {
    showToast("Still can't reach your PC.", "warning");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function isDataSheetOpen() {
  const el = document.getElementById("data-sheet");
  return !!el && getComputedStyle(el).display !== "none";
}

function whereRecordsLive() {
  if (localDb.link.on) return "on this phone and your PC";
  const h = localDb.hub;
  if (!h.on) return "on this device";
  return h.local ? "on this PC" : "on your PC";
}

async function renderHubPanel() {
  const el = document.getElementById("hub-panel");
  if (!el) return;
  if (localDb.native) return renderLinkPanel(el);
  const h = localDb.hub;
  if (!h.on) {
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");

  if (!h.local) {
    el.innerHTML = `
      <div class="hub-card flex items-start gap-3">
        <i data-lucide="link" class="w-4 h-4 text-forest-700 mt-0.5 shrink-0"></i>
        <div class="min-w-0">
          <p class="text-[13px] font-bold text-ink">Connected to your PC${h.pcName ? ` (${escapeHtml(h.pcName)})` : ""}</p>
          <p class="text-[12px] text-slate-600 leading-relaxed mt-1">Saves go straight to the PC, and changes made on other devices show up here within a few seconds. Works on the same Wi-Fi as the PC while HomeOps is running there.</p>
        </div>
      </div>`;
    if (typeof lucide !== "undefined") lucide.createIcons();
    return;
  }

  let info;
  try {
    info = await localDb.pairingInfo();
  } catch (err) {
    el.innerHTML = `<div class="hub-card text-[12px] text-slate-600">${escapeHtml(err.message || "Couldn't get a pairing code.")}</div>`;
    return;
  }
  const [url, ...others] = info.urls || [];
  const code = String(info.code || "");
  const devices = info.devices || [];
  const seen = (d) => (d.lastSeen ? `, last seen ${formatDateTime(d.lastSeen)}` : "");
  el.innerHTML = `
    <div class="hub-card">
      <div class="flex items-center gap-2 mb-3">
        <i data-lucide="smartphone" class="w-4 h-4 text-forest-700"></i>
        <p class="text-[13px] font-bold text-ink">Use HomeOps on your phone</p>
      </div>
      ${url ? `
      <ol class="hub-steps text-[13px]">
        <li>Connect the phone to the same Wi-Fi as this PC.</li>
        <li>Open <span class="hub-url">${escapeHtml(url)}</span> in Safari (iPhone) or Chrome (Android).</li>
        <li>Type this code. It works once, for the next 10 minutes:<div class="hub-code mt-2">${escapeHtml(code.slice(0, 3))} ${escapeHtml(code.slice(3))}</div></li>
        <li>Tap <b>Share → Add to Home Screen</b> so it opens like an app.</li>
      </ol>
      <p class="text-[12px] text-slate-600 mt-3 leading-relaxed">Using the <b>HomeOps iPhone app</b>? In the app, open <b>Backup &amp; data → Sync with your PC</b> and type <span class="hub-url">${escapeHtml(url.replace(/^https?:\/\//, ""))}</span> and the code above. It works offline and catches up whenever it's on this Wi-Fi.</p>
      ${others.length ? `<p class="text-[12px] text-slate-500 mt-3">If that address doesn't open, try ${others.map((u) => `<span class="hub-url">${escapeHtml(u)}</span>`).join(" or ")}. If none open, allow Node.js through Windows Firewall on private networks.</p>` : `<p class="text-[12px] text-slate-500 mt-3">If it doesn't open, allow Node.js through Windows Firewall on private networks.</p>`}
      ` : `<p class="text-[13px] text-slate-600">This PC isn't connected to a network right now, so phones can't reach it.</p>`}
      <div class="border-t border-forest-100 mt-4 pt-3 flex items-center justify-between gap-3">
        <p class="text-[12px] text-slate-600 min-w-0">${devices.length
          ? `Connected: ${devices.map((d) => `${escapeHtml(d.name)}${escapeHtml(seen(d))}`).join("; ")}`
          : "No phones connected yet."}</p>
        ${devices.length ? `<button type="button" onclick="promptUnpairAll()" class="shrink-0 text-[12px] font-bold text-rose-700">Disconnect all</button>` : ""}
      </div>
    </div>`;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

// ---------- iPhone app: sync with the PC (see local-db.js) ----------
const LINK_ADDR_KEY = "homeops:linkAddress";
let pendingLinkInfo = null;

function linkAgo(ms) {
  if (!ms) return "not yet";
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  return formatDateTime(ms);
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function renderLinkPanel(el) {
  const k = localDb.link;
  el.classList.remove("hidden");
  if (!k.on) {
    let last = "";
    try { last = localStorage.getItem(LINK_ADDR_KEY) || ""; } catch (_) {}
    el.innerHTML = `
      <div class="hub-card">
        <div class="flex items-center gap-2 mb-2">
          <i data-lucide="refresh-cw" class="w-4 h-4 text-forest-700"></i>
          <p class="text-[13px] font-bold text-ink">Sync with your PC</p>
        </div>
        <p class="text-[12.5px] text-slate-600 leading-relaxed">Keep this phone and HomeOps on your PC in step. The app keeps working anywhere, and what you log is sent to the PC whenever both are on the same Wi-Fi.</p>
        <ol class="hub-steps text-[13px] mt-3">
          <li>On the PC, open <b>HomeOps</b> and tap <b>Backup &amp; data</b>.</li>
          <li>Type the address and the 6-digit code shown there.</li>
        </ol>
        <form onsubmit="submitLinkForm(event)" class="mt-4 grid gap-3" novalidate>
          <label class="f-field"><span class="f-lbl">PC address</span>
            <input id="link-address" class="f-input bg-white" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="192.168.1.5:5180" value="${escapeHtml(last)}" /></label>
          <label class="f-field"><span class="f-lbl">Code</span>
            <input id="link-code" class="f-input hub-code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000 000" /></label>
          <p id="link-error" class="form-error hidden" role="alert"></p>
          <button id="link-submit" type="submit" class="btn-primary w-full"><i data-lucide="link" class="w-4 h-4 text-mint-400"></i><span>Connect</span></button>
        </form>
      </div>`;
    if (typeof lucide !== "undefined") lucide.createIcons();
    return;
  }

  const pc = k.pcName ? escapeHtml(k.pcName) : "your PC";
  const waiting = k.waiting ? plural(k.waiting, "change") : "";
  const view = {
    syncing: ["is-busy", "Syncing…", waiting ? `Sending ${waiting} to ${pc}.` : `Checking ${pc} for changes.`],
    synced: ["is-ok", `In sync with ${pc}`, `Last synced ${linkAgo(k.lastSync)}. Changes made on either side show up here within about 15 seconds while the app is open.`],
    waiting: ["is-busy", `${waiting || "Changes"} waiting to send`, `They go to ${pc} in a moment.`],
    offline: ["is-off", `Can't reach ${pc} right now`, `${waiting ? `${waiting} will be sent` : "It catches up"} when this phone is on the same Wi-Fi as the PC and HomeOps is running there. Last synced ${linkAgo(k.lastSync)}.`],
    error: ["is-bad", "Sync stopped", `${escapeHtml(k.error || "Something went wrong.")}${waiting ? ` ${waiting} are kept on this phone.` : ""}`],
    unpaired: ["is-bad", `${pc} doesn't recognize this phone any more`, `Someone chose "Disconnect all" on the PC. Connect again with a new code.${waiting ? ` ${waiting} not sent yet stay only on this phone.` : ""}`],
  }[k.state] || ["is-busy", "Starting…", ""];
  const [tone, title, sub] = view;
  el.innerHTML = `
    <div class="hub-card">
      <div class="flex items-start gap-3">
        <span class="link-dot ${tone}" aria-hidden="true"></span>
        <div class="min-w-0 flex-1">
          <p class="text-[13px] font-bold text-ink">${title}</p>
          <p class="text-[12px] text-slate-600 leading-relaxed mt-0.5">${sub}</p>
          <p class="text-[11.5px] text-slate-500 mt-1.5">PC address: <span class="font-semibold text-slate-600">${escapeHtml(k.address)}</span></p>
        </div>
      </div>
      <div class="flex gap-2 mt-3.5">
        ${k.state === "unpaired"
          ? `<button type="button" class="btn-primary flex-1" onclick="reconnectLink()"><i data-lucide="link" class="w-4 h-4 text-mint-400"></i><span>Connect again</span></button>`
          : `<button type="button" class="btn-secondary flex-1" onclick="syncLinkNow(this)" ${k.state === "syncing" ? "disabled" : ""}><i data-lucide="refresh-cw" class="w-4 h-4"></i><span>Sync now</span></button>`}
        <button type="button" class="btn-ghost" onclick="promptUnlink()">Stop syncing</button>
      </div>
    </div>`;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

async function submitLinkForm(e) {
  e.preventDefault();
  const addr = (document.getElementById("link-address").value || "").trim();
  const code = (document.getElementById("link-code").value || "").replace(/\D/g, "");
  const err = document.getElementById("link-error");
  const btn = document.getElementById("link-submit");
  const fail = (msg) => {
    err.textContent = msg;
    err.classList.remove("hidden");
  };
  if (!addr) return fail("Type the address shown on your PC, like 192.168.1.5:5180.");
  if (code.length !== 6) return fail("Type the 6 digits shown on your PC.");
  err.classList.add("hidden");
  btn.disabled = true;
  btn.querySelector("span").textContent = "Connecting…";
  try {
    try { localStorage.setItem(LINK_ADDR_KEY, addr); } catch (_) {}
    const info = await localDb.linkStart(addr, code);
    pendingLinkInfo = info;
    if (info.pcRecords && info.phoneRecords) {
      closeSheets();
      openLinkChoice(info);
    } else {
      await finishLink(info.pcRecords || !info.phoneRecords ? "pc" : "phone");
    }
  } catch (ex) {
    fail(ex.message || "Couldn't connect. Try again.");
  } finally {
    if (document.body.contains(btn)) {
      btn.disabled = false;
      btn.querySelector("span").textContent = "Connect";
    }
  }
}

function openLinkChoice(info) {
  const pc = info.pcName || "your PC";
  openRecordSheet({
    iconName: "refresh-cw",
    tone: "bg-forest-100 text-forest-700",
    title: "Which records do you keep?",
    subtitle: `This phone and ${pc} both have records. Syncing starts from one of them.`,
    fields: [],
    extraHTML: `<div class="grid gap-2.5 mt-1">
      <button type="button" class="choice" onclick="closeSheets(); finishLink('pc')"><span class="choice-title">Keep the PC's records (${info.pcRecords.toLocaleString()})</span><span class="choice-sub">This phone's ${plural(info.phoneRecords, "record")} ${info.phoneRecords === 1 ? "is" : "are"} replaced by the PC's. Download a backup on this phone first if you might need them.</span></button>
      <button type="button" class="choice" onclick="closeSheets(); finishLink('phone')"><span class="choice-title">Keep this phone's records (${info.phoneRecords.toLocaleString()})</span><span class="choice-sub">The PC's ${plural(info.pcRecords, "record")} ${info.pcRecords === 1 ? "is" : "are"} replaced by this phone's. The PC keeps a daily copy for two weeks.</span></button>
      <button type="button" class="btn-ghost w-full" onclick="closeSheets(); downloadBackup()"><i data-lucide="download" class="w-4 h-4"></i><span>Download this phone's backup first</span></button>
    </div>`,
  });
}

async function finishLink(keep) {
  const pc = (pendingLinkInfo && pendingLinkInfo.pcName) || "your PC";
  try {
    await localDb.linkFinish(keep);
    try { await migrateLedgerLinks(); } catch (_) {}
    await reloadState();
    showToast(keep === "phone" ? `Connected. ${pc} now has this phone's records.` : `Connected to ${pc}. Both now show the same records.`, "success");
  } catch (ex) {
    showToast(ex.message || "Couldn't connect. Try again with a new code.", "danger");
  }
  if (isDataSheetOpen()) {
    renderHubPanel();
    refreshDataSummary();
  }
}

async function syncLinkNow(btn) {
  if (btn) btn.disabled = true;
  const ok = await localDb.syncNow();
  if (ok) showToast("Up to date with your PC.", "success");
  else showToast(localDb.link.error || "Couldn't reach your PC.", "warning");
  if (isDataSheetOpen()) renderHubPanel();
}

async function reconnectLink() {
  await localDb.unlink();
  renderHubPanel();
}

function promptUnlink() {
  const n = localDb.link.waiting;
  closeSheets();
  openConfirmModal({
    title: "Stop syncing with your PC?",
    message: n
      ? `${plural(n, "change")} made on this phone haven't reached the PC yet and will stay only here. Your records stay on both, they just stop updating each other.`
      : "Your records stay on this phone and on the PC; they just stop updating each other. You can connect again anytime with a new code.",
    color: "amber",
    confirmText: "Stop syncing",
    onConfirm: async () => {
      await localDb.unlink();
      showToast("This phone no longer syncs with your PC.", "warning");
    },
  });
}

function promptUnpairAll() {
  closeSheets();
  openConfirmModal({
    title: "Disconnect all phones?",
    message: "Connected phones will need a new code to use HomeOps again. Your records stay on this PC.",
    color: "rose",
    confirmText: "Disconnect",
    onConfirm: async () => {
      try {
        await localDb.unpairAll();
        showToast("Phones disconnected.", "warning");
      } catch (err) {
        showToast(err.message || "Couldn't disconnect the phones.", "danger");
      }
    },
  });
}

function escapeHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function refreshDataSummary() {
  const h = localDb.hub;
  if (h.on) {
    try { await localDb.sync(); } catch (_) {}
    const intro = document.getElementById("data-intro");
    if (intro) {
      intro.textContent = h.local
        ? "Your records are kept on this PC and shared with the phones you connect. The PC also keeps a daily copy for two weeks; download a backup now and then to keep one somewhere else too."
        : "Your records are kept on your PC and shared with this phone. Download a backup now and then to keep a copy somewhere else too.";
    }
    const where = document.getElementById("data-where");
    if (where) where.textContent = h.local ? "Stored on this PC" : `Stored on your PC${h.pcName ? ` (${h.pcName})` : ""}`;
    const icon = document.getElementById("data-where-icon");
    if (icon && icon.getAttribute("data-lucide") !== "monitor") {
      icon.outerHTML = '<i id="data-where-icon" data-lucide="monitor" class="w-5 h-5"></i>';
      if (typeof lucide !== "undefined") lucide.createIcons();
    }
    const note = document.getElementById("data-restore-note");
    if (note) note.textContent = "Restoring replaces the records on the PC with the backup, for every connected device. Backups made on a phone or another computer work too.";
    const erase = document.getElementById("data-erase-label");
    if (erase) erase.textContent = h.local ? "Erase all data on this PC" : "Erase all data on your PC";
  } else if (localDb.native) {
    const k = localDb.link;
    const set = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    set("data-intro", k.on
      ? `Everything is saved in the HomeOps app on this phone and kept in sync with ${k.pcName || "your PC"} whenever both are on the same Wi-Fi. Download a backup now and then too.`
      : "Everything is saved in the HomeOps app on this phone. Download a backup now and then: it opens the share sheet, so you can save it to Files or send it to yourself.");
    set("data-where", k.on ? "In the app, synced with your PC" : "Stored in the HomeOps app");
    set("data-restore-note", k.on
      ? "Restoring replaces the records on this phone and on your PC with the backup, so the PC has to be reachable."
      : "Restoring replaces what's on this phone with the backup. Backups made on the PC or in a browser work too.");
    set("data-erase-label", k.on ? "Erase all data on this phone and your PC" : "Erase all data on this phone");
  }

  const counts = localDb.counts();
  const records =
    counts.expense_ledger + counts.groceries + counts.recurring_bills + counts.transport_expenses +
    counts.personal_expenses + counts.piggery_expenses + counts.cash_transactions + counts.pigs + (counts.credits || 0);
  const parts = [`${records.toLocaleString()} record${records === 1 ? "" : "s"}`, `${counts.accounts} wallet${counts.accounts === 1 ? "" : "s"}`];
  const est = await localDb.estimateUsage();
  if (est && est.usage) parts.push(`${(est.usage / 1024 / 1024).toFixed(1)} MB used`);
  const sumEl = document.getElementById("data-summary");
  if (sumEl) sumEl.textContent = parts.join(", ");

  const last = readLastBackup();
  const lastEl = document.getElementById("data-last-backup");
  if (lastEl) {
    lastEl.textContent = last ? `Last backup downloaded ${formatDateTime(Number(last))}.` : "No backup downloaded yet.";
  }
}

function openDataSheet() {
  openSheet("data-sheet");
  refreshDataSummary();
  renderHubPanel();
  // On the PC, keep the code and the connected phones current while it's open
  clearInterval(hubPanelTimer);
  if (localDb.hub.on && localDb.hub.local) {
    hubPanelTimer = setInterval(() => {
      if (isDataSheetOpen()) renderHubPanel();
      else clearInterval(hubPanelTimer);
    }, 5000);
  }
}

async function downloadBackup() {
  if (localDb.hub.on) {
    try {
      await localDb.sync();
    } catch (err) {
      showToast(err.message || "Couldn't reach your PC.", "danger");
      return;
    }
  }
  const payload = localDb.exportAll();
  const stamp = formatLocalDate(new Date());
  const fileName = `homeops-backup-${stamp}.json`;

  // iPhone app: the iOS share sheet (Save to Files, AirDrop, Messenger…)
  if (localDb.native) {
    try {
      const result = await localDb.shareFile(fileName, JSON.stringify(payload, null, 2));
      if (result !== "saved") return;
      try {
        localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
      } catch (_) {}
      refreshDataSummary();
      showToast("Backup saved.", "success");
    } catch (err) {
      console.error(err);
      showToast("Couldn't create the backup file.", "danger");
    }
    return;
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });

  try {
    // On phones, the share sheet lets you send the file to Drive, Messenger, email…
    const file = new File([blob], fileName, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && window.matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ files: [file], title: "HomeOps backup" });
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    try {
      localStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
    } catch (_) {}
    refreshDataSummary();
    showToast("Backup saved.", "success");
  } catch (err) {
    if (err && err.name === "AbortError") return; // user closed the share sheet
    console.error(err);
    showToast("Couldn't create the backup file.", "danger");
  }
}

function handleRestoreFile(input) {
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    let json;
    try {
      json = JSON.parse(reader.result);
    } catch (_) {
      showToast("That file isn't a valid backup (not JSON).", "danger");
      return;
    }
    const when = json.exportedAt ? ` from ${formatDateTime(json.exportedAt)}` : "";
    closeSheets();
    openConfirmModal({
      title: "Restore this backup?",
      message: `Everything currently stored ${whereRecordsLive()} will be replaced with the backup${when}${localDb.hub.on || localDb.link.on ? ", for every connected device" : ""}. This can't be undone.`,
      color: "amber",
      onConfirm: async () => {
        try {
          await localDb.importAll(json, { mode: "replace" });
          try { await migrateLedgerLinks(); } catch (e) { console.warn(e); }
          await reloadState();
          switchTab("dashboard");
          showToast("Backup restored.", "success");
        } catch (err) {
          showToast(err.message || "Couldn't restore that backup.", "danger");
        }
      },
    });
  };
  reader.onerror = () => showToast("Couldn't read that file.", "danger");
  reader.readAsText(file);
}

function promptEraseAllData() {
  closeSheets();
  openConfirmModal({
    title: "Erase all data?",
    message: `This deletes every record, wallet and pig profile stored ${whereRecordsLive()}${localDb.hub.on || localDb.link.on ? ", for every connected device" : ""}. Download a backup first if you might need them.`,
    color: "rose",
    onConfirm: async () => {
      try {
        await localDb.wipe();
      } catch (err) {
        showToast(err.message || "Couldn't erase the data.", "danger");
        return;
      }
      await reloadState();
      switchTab("dashboard");
      showToast(`All data erased ${whereRecordsLive()}.`, "warning");
    },
  });
}

// ---------- Responsive tables → cards on phones ----------
// Copies each column header into its cells as data-label so CSS can show
// "Label ...... value" rows instead of a sideways-scrolling table.




// ---------- Boot hooks ----------
window.addEventListener("DOMContentLoaded", () => {
  // Keep the header search visible on desktop, collapsible on phones
  const mq = window.matchMedia("(max-width: 767px)");
  const syncSearch = () => {
    const wrap = document.getElementById("global-search-wrap");
    if (!wrap) return;
    if (!mq.matches) {
      document.body.classList.remove("search-open");
      wrap.classList.remove("hidden");
    } else if (!document.body.classList.contains("search-open")) {
      wrap.classList.add("hidden");
    }
  };
  mq.addEventListener ? mq.addEventListener("change", syncSearch) : mq.addListener(syncSearch);
  syncSearch();
});


Object.assign(window, {
  openSheet,
  closeSheets,
  openAddSheet,
  openMoreSheet,
  sheetAction,
  sheetTab,
  openMobileSearch,
  closeMobileSearch,
  openDataSheet,
  downloadBackup,
  handleRestoreFile,
  promptEraseAllData,
});

// ---------- Installable app, opens without the server ----------
// Browsers only allow this on https or on this computer (localhost / 127.0.0.1);
// on a phone over plain http (Wi-Fi address) it is skipped and the app still works.
// The iPhone app (ios/) skips it too: its files are already on the phone.
const inIosApp = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.homeops);
if ("serviceWorker" in navigator && window.isSecureContext && !inIosApp) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => console.warn("Offline mode is off:", err.message));
  });
}
