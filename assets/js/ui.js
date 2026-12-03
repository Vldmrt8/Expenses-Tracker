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

async function refreshDataSummary() {
  const counts = localDb.counts();
  const records =
    counts.expense_ledger + counts.groceries + counts.recurring_bills + counts.transport_expenses +
    counts.personal_expenses + counts.piggery_expenses + counts.cash_transactions + counts.pigs;
  const parts = [`${records.toLocaleString()} records`, `${counts.accounts} wallets`];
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
}

async function downloadBackup() {
  const payload = localDb.exportAll();
  const stamp = formatLocalDate(new Date());
  const fileName = `homeops-backup-${stamp}.json`;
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
      message: `Everything currently on this device will be replaced with the backup${when}. This can't be undone.`,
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
    message: "This deletes every record, wallet and pig profile stored on this device. Download a backup first if you might need them.",
    color: "rose",
    onConfirm: async () => {
      await localDb.wipe();
      await reloadState();
      switchTab("dashboard");
      showToast("All data erased from this device.", "warning");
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
