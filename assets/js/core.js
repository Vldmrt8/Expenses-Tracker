// --- 1. ON-DEVICE DATABASE ---
// All data is stored locally on this device (IndexedDB) via LocalDB.
// See assets/js/local-db.js. Nothing is sent to any server.
const localDb = window.LocalDB;

let currentUser = null;

// --- 2. SINGLE IN-MEMORY RUNTIME STATE ---
const defaultInitialState = {
  monthlyPool: 30000,
  groceries: [],
  bills: [],
  expenses: [],
  expenseItems: [],
  personalExpenses: [],
  transportExpenses: [],
  accounts: [],
  cashTransactions: [],
  piggeryExpenses: [],
  pigs: [],
  feedConsumptionLogs: [],
  piggeryRation: {
    growerQuotaKg: 2.2,
    starterQuotaKg: 1.5,
    finisherQuotaKg: 2.8,
    frequencyPerDay: 2
  },
  credits: [],
  // Optional trackers the household can switch off (Settings → Trackers)
  trackers: { piggery: true },
  // Pesos for one unit of another currency, typed by the owner: { USD: { rate, date } }
  fxRates: {}
};

function trackerOn(name) {
  return !appState.trackers || appState.trackers[name] !== false;
}

// Hides an optional tracker's buttons, tab and tiles everywhere (CSS: body.no-piggery)
function applyTrackerVisibility() {
  document.body.classList.toggle("no-piggery", !trackerOn("piggery"));
  if (!trackerOn("piggery") && typeof currentTab !== "undefined" && currentTab === "piggery") switchTab("dashboard");
}

let appState = JSON.parse(JSON.stringify(defaultInitialState));

const standardCategories = [
  "Personal Hygiene Kits",
  "Cooking Kit & Spices",
  "Pantry Staples",
  "Meat & Poultry",
  "Vegetables & Fresh Produce",
  "Beverages & Dairy",
  "Snacks & Confectionery",
  "Baby & Child Care",
  "Fresh & Chilled",
  "Cleaning & Laundry",
  "Others"
];

// --- 3. UTILITIES & DATE ENGINE ---
function formatLocalDate(d = new Date()) {
  // Accept "YYYY-MM-DD" strings and timestamps as well as Date objects
  if (!(d instanceof Date)) d = (typeof d === "string" ? parseLocalDate(d) : (d ? new Date(d) : null)) || new Date(NaN);
  if (isNaN(d.getTime())) return "—";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDate(dateStr) {
  if (!dateStr) return null;
  const parts = String(dateStr).split("T")[0].split("-");
  if (parts.length === 3) {
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

function getTodayString() {
  return formatLocalDate(new Date());
}

function getPastDate(dAgo) {
  const d = new Date();
  d.setDate(d.getDate() - dAgo);
  return formatLocalDate(d);
}

function getFutureDate(dAhead) {
  const d = new Date();
  d.setDate(d.getDate() + dAhead);
  return formatLocalDate(d);
}

function getCurrentRealTime() {
  return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
}

function getCleanTimeString() {
  return getCurrentRealTime().replace(/\u202f/g, " ");
}

function getCurrentMonthString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Hides internal link tags like "[ref:bill:12]" from what people read
function cleanRefTag(str) {
  return String(str || "").replace(/\s*\[ref:[^\]]+\]\s*/g, " ").trim();
}

function formatPHP(val) {
  return "₱" + Number(val || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ---------- currencies ----------
// Everything in the ledger, budget and totals is in pesos. A wallet can hold
// another currency: its balance and its wallet movements stay in that currency,
// and each record keeps the rate it was saved with, so changing today's rate
// never rewrites the past.
const CURRENCIES = {
  PHP: { sign: "₱", name: "Philippine peso", plural: "pesos", icon: "peso" },
  USD: { sign: "$", name: "US dollar", plural: "dollars", icon: "dollar" },
};
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function currencyOf(acc) {
  return acc && CURRENCIES[acc.currency] ? acc.currency : "PHP";
}
function formatMoney(val, currency = "PHP") {
  const n = Number(val || 0);
  return (n < 0 ? "−" : "") + (CURRENCIES[currency] || CURRENCIES.PHP).sign + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
/** Pesos for one unit of a currency, as last typed by the owner. 0 when never set. */
function rateFor(currency) {
  if (!currency || currency === "PHP") return 1;
  return Number((appState.fxRates || {})[currency]?.rate || 0);
}
function rateText(rate) {
  return "₱" + Number(rate || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}
function toPHP(amount, currency, rate = rateFor(currency)) {
  return currency === "PHP" || !currency ? Number(amount || 0) : round2(Number(amount || 0) * rate);
}
/** A peso amount in the wallet's own currency (what leaves or enters the wallet). */
function inWalletCurrency(acc, php, rate) {
  const cur = currencyOf(acc);
  if (cur === "PHP") return Number(php || 0);
  const r = rate || rateFor(cur);
  return r > 0 ? round2(Number(php || 0) / r) : 0;
}
/** A wallet's balance in pesos at today's rate. */
function walletInPHP(acc) {
  return toPHP(acc.balance, currencyOf(acc));
}
async function saveRate(currency, rate) {
  const value = { ...(appState.fxRates || {}), [currency]: { rate, date: getTodayString() } };
  await localDb.from("system_settings").upsert({ user_id: currentUser.id, key: "fx_rates", value }, { onConflict: "user_id,key" });
  appState.fxRates = value;
}

// Relative date formatter for Groceries
function formatRelativeDate(dateStr) {
  if (!dateStr) return "Never";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  const diffTime = today.getTime() - target.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1 && diffDays <= 7) return `${diffDays} days ago`;
  const m = target.toLocaleString('default', { month: 'short' });
  const d = String(target.getDate()).padStart(2, '0');
  const y = target.getFullYear();
  return `${m} ${d}, ${y}`;
}

// Standardized timestamp formatter: YYYY-MM-DD • hh:mm A
function formatDateTime(ts) {
  const d = ts ? new Date(ts) : new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const hh = String(hours).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} • ${hh}:${minutes} ${ampm}`;
}
const formatDateTimePill = formatDateTime;

// Convert 24-hour time string ("07:00", "16:30") or timestamp to 12-hour AM/PM format
function formatTimeAMPM(timeStr) {
  if (!timeStr) return "Scheduled Time";
  const s = String(timeStr).trim();
  if (s.toLowerCase().includes("am") || s.toLowerCase().includes("pm")) {
    return s;
  }
  const parts = s.split(":");
  if (parts.length >= 2) {
    let hours = parseInt(parts[0], 10);
    const minutes = parts[1].padStart(2, '0');
    if (isNaN(hours)) return s;
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${hours}:${minutes} ${ampm}`;
  }
  return s;
}

// Universal Pagination Helper




// Universal Sorting Engine






// --- 4. LOCAL STORAGE STARTUP ---
// There is no login any more: the app opens straight into the owner's data
// stored on this device. enforceAuthGuard() keeps its old name so the boot
// sequence reads the same, but it now just opens the local database.
async function enforceAuthGuard() {
  try {
    await localDb.init();
    // Served by the desktop app: connect to the PC first (phones pair once)
    if (typeof runHubGate === "function") await runHubGate();
    currentUser = localDb.user;
    return true;
  } catch (err) {
    console.error("Local storage failed to open:", err);
    showToast("Couldn't open on-device storage. Try reloading the app.", "danger");
    return false;
  }
}

// --- 5. MODAL HELPERS & NOTIFICATIONS ---
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
  if (typeof syncOverlayHistory === "function") syncOverlayHistory();
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");

  // Reset form
  const form = el?.querySelector("form");
  if (form) form.reset();

  // Clear hidden IDs
  ["bf-id", "pig-id", "eg-id"].forEach(hid => {
    const input = document.getElementById(hid);
    if (input) input.value = "";
  });

  // Hide any open typeahead dropdowns
  document.querySelectorAll(".typeahead-dropdown").forEach(dd => dd.classList.add("hidden"));
  if (typeof syncOverlayHistory === "function") syncOverlayHistory();
}

// Universal Backdrop Click Dismissal
window.addEventListener("click", (e) => {
  if (e.target && e.target.classList && e.target.classList.contains("fixed") && e.target.id && (e.target.id.endsWith("-modal") || e.target.classList.contains("modal-backdrop"))) {
    closeModal(e.target.id);
  }
});

let pendingConfirmAction = null;
function openConfirmModal({ title, message, color = "forest", onConfirm, confirmText = "Confirm", cancelText = "Cancel", iconName }) {
  document.getElementById("confirm-title").innerText = title;
  document.getElementById("confirm-message").innerText = message;
  const tone = color === "rose" ? "rose" : color === "amber" ? "amber" : "forest";
  const iconBox = document.getElementById("confirm-icon-box");
  if (iconBox) iconBox.className = `confirm-icon ${tone === "rose" ? "tone-bad" : tone === "amber" ? "tone-warn" : "tone-pri"}`;
  const iconEl = document.getElementById("confirm-icon");
  if (iconEl) {
    const svg = iconBox.querySelector("svg, i");
    const fresh = document.createElement("i");
    fresh.id = "confirm-icon";
    fresh.className = "w-6 h-6";
    fresh.setAttribute("data-lucide", iconName || (tone === "rose" ? "alert-octagon" : "alert-triangle"));
    if (svg) svg.replaceWith(fresh);
  }
  const okBtn = document.getElementById("confirm-action-btn");
  if (okBtn) {
    okBtn.textContent = confirmText;
    okBtn.className = `btn-primary ${tone === "rose" ? "is-danger" : ""}`;
  }
  const cancelBtn = document.getElementById("confirm-cancel-btn");
  if (cancelBtn) {
    cancelBtn.textContent = cancelText || "";
    cancelBtn.classList.toggle("hidden", !cancelText);
    cancelBtn.parentElement.classList.toggle("grid-cols-2", !!cancelText);
  }
  pendingConfirmAction = onConfirm;
  openModal("confirm-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

// A blocking message with a single OK button (used for errors the person must read)
function showErrorPrompt(title, message) {
  openConfirmModal({ title, message, color: "rose", confirmText: "OK", cancelText: "", iconName: "wallet", onConfirm: () => {} });
  const panel = document.querySelector("#confirm-modal > div");
  if (panel) {
    panel.classList.remove("shake");
    void panel.offsetWidth;
    panel.classList.add("shake");
  }
}

// ---------- Wallets ----------
// A record's payment field holds a wallet's name, or "" when it isn't
// linked to any wallet. Only an exact name match moves a balance.
const NO_WALLET = "";

function findWallet(method) {
  const key = String(method || "").trim().toLowerCase();
  if (!key) return null;
  return (appState.accounts || []).find((a) => (a.name || "").trim().toLowerCase() === key) || null;
}

/**
 * Checks that the chosen wallet can cover `amount`.
 * Returns true when no wallet is linked or the balance is enough;
 * otherwise shows an error prompt and returns false so the save stops.
 */
function ensureWalletFunds(method, amount, what = "this", credit = 0, { rate, native = false } = {}) {
  const acc = findWallet(method);
  if (!acc) return true;
  const cur = currencyOf(acc);
  if (cur !== "PHP" && !(rate || rateFor(cur))) {
    showErrorPrompt("Set the dollar rate first", `${acc.name} holds ${CURRENCIES[cur].plural}. Open Wallets and type today's rate, then try again.`);
    return false;
  }
  // `amount` is in pesos unless native says it's already in the wallet's currency
  const need = native ? Number(amount || 0) : inWalletCurrency(acc, amount, rate);
  const have = Number(acc.balance || 0) + Number(credit || 0);
  if (need <= have + 0.0001) return true;
  showErrorPrompt(
    `Not enough in ${acc.name}`,
    `${acc.name} has ${formatMoney(have, cur)}, but ${what} needs ${formatMoney(need, cur)} (short by ${formatMoney(need - have, cur)}).\n\n${native ? "Move a smaller amount" : 'Pick another wallet, choose "No wallet"'}, or add money to ${acc.name} first.`
  );
  return false;
}

function closeConfirmModal(proceed = false) {
  closeModal("confirm-modal");
  if (proceed && typeof pendingConfirmAction === "function") pendingConfirmAction();
  pendingConfirmAction = null;
}

document.getElementById("confirm-action-btn")?.addEventListener("click", () => closeConfirmModal(true));

function showToast(message, type = "success", { actionLabel, onAction } = {}) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  // One action toast at a time (e.g. a newer Undo replaces an older one)
  if (actionLabel) container.querySelectorAll("[data-has-action]").forEach((t) => t.remove());
  const toast = document.createElement("div");
  const tone = type === "danger" ? "is-bad-toast" : "";
  toast.className = `toast ${tone} text-white pointer-events-auto`;
  if (actionLabel) toast.dataset.hasAction = "1";
  const iconName = type === "success" ? "check-circle" : type === "warning" ? "info" : "x-circle";
  toast.innerHTML = `
    <div class="flex items-center gap-2.5 min-w-0">
      <i data-lucide="${iconName}" class="w-5 h-5 shrink-0"></i>
      <span class="text-[14px] font-semibold leading-snug"></span>
    </div>
    <div class="flex items-center gap-1 shrink-0">
      ${actionLabel ? `<button type="button" class="toast-action">${actionLabel}</button>` : ""}
      <button type="button" class="w-8 h-8 flex items-center justify-center text-white/70" aria-label="Dismiss"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>`;
  toast.querySelector("span").textContent = message;
  const remove = () => {
    toast.classList.add("is-leaving");
    setTimeout(() => toast.remove(), 220);
  };
  toast.querySelector('[aria-label="Dismiss"]').onclick = remove;
  if (actionLabel) {
    toast.querySelector(".toast-action").onclick = () => {
      remove();
      if (typeof onAction === "function") onAction();
    };
  }
  container.appendChild(toast);
  if (typeof lucide !== "undefined") lucide.createIcons();
  setTimeout(remove, actionLabel ? 7000 : 3200);
}

// --- 6. UNIFIED FILTERING & TAB NAVIGATION ---








let currentTab = "dashboard";

function switchTab(tabId) {
  const normId = (tabId || "").startsWith("tab-") ? tabId : `tab-${tabId}`;
  let baseKey = normId.replace("tab-", "");
  if (baseKey === "bill") baseKey = "bills";
  if (baseKey === "expense") baseKey = "expenses";
  if (baseKey === "piggery" && !trackerOn("piggery")) baseKey = "dashboard";
  const changed = baseKey !== currentTab;
  currentTab = baseKey;

  document.querySelectorAll(".tab-content").forEach((tab) => {
    tab.classList.add("hidden");
    tab.classList.remove("page-enter");
  });
  const target = document.getElementById(`tab-${baseKey}`);
  if (target) {
    target.classList.remove("hidden");
    // restart the entrance animation
    void target.offsetWidth;
    target.classList.add("page-enter");
  }

  document.querySelectorAll(".nav-btn, .mobile-nav-btn").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.tab === baseKey);
  });
  const moreBtn = document.getElementById("dock-more-btn");
  if (moreBtn) moreBtn.classList.toggle("is-active", (moreBtn.dataset.moreTabs || "").split(",").includes(baseKey));
  const mainEl = document.getElementById("app-main");
  if (mainEl && changed) mainEl.scrollTop = 0;

  renderView(baseKey, { animate: true });
}

// --- 7. LOCAL DATA LOADER ---
async function reloadState() {
  if (!localDb || !currentUser) {
    appState = JSON.parse(JSON.stringify(defaultInitialState));
    populateAllPaymentMethodDropdowns();
    renderAll();
    return;
  }


  try {
    const uid = currentUser.id;

    const [
      groceriesRes, billsRes, expensesRes, expenseItemsRes, personalRes,
      transportRes, accountsRes, cashTxRes, piggeryExpRes,
      pigsRes, feedLogsRes, settingsRes, creditsRes
    ] = await Promise.all([
      localDb.from("groceries").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("created_at", { ascending: false }),
      localDb.from("recurring_bills").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("due_date", { ascending: true }),
      localDb.from("expense_ledger").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("date", { ascending: false }),
      localDb.from("expense_items").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("id", { ascending: true }),
      localDb.from("personal_expenses").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("date", { ascending: false }),
      localDb.from("transport_expenses").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("date", { ascending: false }),
      localDb.from("accounts").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("id", { ascending: true }),
      localDb.from("cash_transactions").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("date", { ascending: false }),
      localDb.from("piggery_expenses").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("date", { ascending: false }),
      localDb.from("pigs").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("id", { ascending: true }),
      localDb.from("feed_consumption_logs").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("date", { ascending: false }),
      localDb.from("system_settings").select("*").or(`user_id.eq.${uid},user_id.is.null`).in("key", ["monthly_expense_pool", "piggery_ration", "trackers", "fx_rates"]),
      // A PC hub that hasn't been restarted since the update doesn't know this table yet
      Promise.resolve(localDb.from("credits").select("*").or(`user_id.eq.${uid},user_id.is.null`).order("id", { ascending: true })).catch((err) => {
        console.warn("Credit records unavailable:", err && err.message);
        return { data: [] };
      })
    ]);

    appState = JSON.parse(JSON.stringify(defaultInitialState));

    // Map expense_items by expense_id
    const itemsByExpenseId = {};
    if (expenseItemsRes && expenseItemsRes.data) {
      appState.expenseItems = expenseItemsRes.data.map(item => ({
        id: item.id,
        expenseId: item.expense_id,
        expense_id: item.expense_id,
        name: item.name,
        category: item.category,
        cat: item.category,
        price: Number(item.price || 0),
        quantity: Number(item.quantity || 1),
        qty: Number(item.quantity || 1),
        description: item.description || "",
        notes: item.description || "",
        estDepletion: item.est_depletion
      }));
      appState.expenseItems.forEach(it => {
        const eid = String(it.expense_id || it.expenseId);
        if (!itemsByExpenseId[eid]) itemsByExpenseId[eid] = [];
        itemsByExpenseId[eid].push(it);
      });
    } else {
      appState.expenseItems = [];
    }

    if (groceriesRes.data) {
      appState.groceries = groceriesRes.data.map(g => ({
        id: g.id, name: g.name, category: g.category, initialPrice: Number(g.initial_price || 0),
        estPrice: Number(g.est_price || 0), lastBought: g.last_bought, lastQuantity: Number(g.last_quantity || 1),
        estDepletion: g.est_depletion, description: g.description, paymentMethod: g.payment_method
      }));
    }

    if (billsRes.data) {
      appState.bills = billsRes.data.map(b => ({
        id: b.id, name: b.name, frequency: b.frequency, status: b.status, budgeted: Number(b.budgeted || 0),
        actual: b.actual ? Number(b.actual) : null, startDate: b.start_date, dueDate: b.due_date,
        paidAt: b.paid_at ? new Date(b.paid_at).getTime() : null, paymentMethod: b.payment_method
      }));
    }

    if (expensesRes.data) {
      appState.expenses = expensesRes.data.map(e => {
        const directItems = itemsByExpenseId[String(e.id)] || [];
        let items = e.items;
        if (typeof items === "string") {
          try { items = JSON.parse(items); } catch (_) { items = []; }
        }
        if (!Array.isArray(items)) items = [];
        const combined = directItems.length > 0 ? directItems : items;
        return {
          id: e.id, date: e.date, time: e.time, category: e.category, desc: e.description,
          method: e.payment_method, amount: Number(e.amount || 0), items: combined,
          refType: e.ref_type || null, refId: e.ref_id ?? null,
          // Paid from or into a wallet in another currency: what moved there, and at what rate
          fxAmount: e.fx_amount ? Number(e.fx_amount) : null, fxCurrency: e.fx_currency || null, fxRate: e.fx_rate ? Number(e.fx_rate) : null,
          // Credit payments: how many installments this payment covers
          units: e.units === undefined || e.units === null ? 1 : Number(e.units)
        };
      });
    }

    if (personalRes.data) {
      appState.personalExpenses = personalRes.data.map(p => ({
        id: p.id, person: p.person || "Household", category: p.category || "", item: p.item, price: Number(p.price || 0), quantity: Number(p.quantity || 1),
        totalAmount: Number(p.total_amount || 0), date: p.date, method: p.payment_method, notes: p.notes
      }));
    }

    if (transportRes.data) {
      appState.transportExpenses = transportRes.data.map(t => ({
        id: t.id, mode: t.mode, route: t.route, amount: Number(t.amount || 0), date: t.date,
        method: t.payment_method, notes: t.notes
      }));
    }

    if (accountsRes.data) {
      appState.accounts = accountsRes.data.map(a => ({
        id: a.id, name: a.name, type: a.type, balance: Number(a.balance || 0),
        currency: CURRENCIES[a.currency] ? a.currency : "PHP", group: a.wallet_group || ""
      }));
    }

    if (cashTxRes.data) {
      appState.cashTransactions = cashTxRes.data.map(c => ({
        id: c.id, type: c.type, accountId: c.account_id, accountName: c.account_name, amount: Number(c.amount || 0),
        category: c.category, person: c.person, date: c.date, notes: c.notes, refId: c.ref_id, refType: c.ref_type,
        // amount is in the wallet's currency; php is the same money in pesos
        currency: c.currency || "PHP", php: c.php_amount === undefined || c.php_amount === null ? Number(c.amount || 0) : Number(c.php_amount),
        // Transfers: what arrived (after any fee or conversion) and the fee itself
        received: c.received === undefined || c.received === null ? Number(c.amount || 0) : Number(c.received),
        receivedCurrency: c.received_currency || c.currency || "PHP", fee: Number(c.fee || 0)
      }));
    }

    if (piggeryExpRes.data) {
      appState.piggeryExpenses = piggeryExpRes.data.map(pe => ({
        id: pe.id, category: pe.category, item: pe.item, amount: Number(pe.amount || 0),
        weightKg: Number(pe.weight_kg || 0), date: pe.date, method: pe.payment_method, notes: pe.notes
      }));
    }

    if (pigsRes.data) {
      appState.pigs = pigsRes.data.map(pig => ({
        id: pig.id, name: pig.name, dob: pig.dob, feedType: pig.feed_type, notes: pig.notes,
        schedules: pig.schedules || [], lastFedDate: pig.last_fed_date
      }));
    }

    if (feedLogsRes.data) {
      appState.feedConsumptionLogs = feedLogsRes.data.map(l => ({
        id: l.id, pigId: l.pig_id, pigName: l.pig_name, feedType: l.feed_type,
        kg: Number(l.kg || 0), mealLabel: l.meal_label, date: l.date
      }));
    }

    if (settingsRes.data) {
      const list = Array.isArray(settingsRes.data) ? settingsRes.data : [settingsRes.data];
      const poolRow = list.find(s => s && s.key === "monthly_expense_pool");
      if (poolRow?.value !== undefined) appState.monthlyPool = Number(poolRow.value);
      const rationRow = list.find(s => s && s.key === "piggery_ration");
      if (rationRow?.value) {
        try {
          appState.piggeryRation = typeof rationRow.value === "string" ? JSON.parse(rationRow.value) : rationRow.value;
        } catch(e) {}
      }
      const fxRow = list.find(s => s && s.key === "fx_rates");
      if (fxRow?.value) {
        try {
          appState.fxRates = typeof fxRow.value === "string" ? JSON.parse(fxRow.value) : fxRow.value;
        } catch(e) {}
      }
      const trackersRow = list.find(s => s && s.key === "trackers");
      if (trackersRow?.value) {
        try {
          const t = typeof trackersRow.value === "string" ? JSON.parse(trackersRow.value) : trackersRow.value;
          appState.trackers = { ...appState.trackers, ...t };
        } catch(e) {}
      }
    }

    if (creditsRes && creditsRes.data) {
      appState.credits = creditsRes.data.map(c => ({
        id: c.id, kind: c.kind || "borrowed", party: c.party || "", title: c.title || "",
        principal: Number(c.principal || 0), plan: c.plan === "once" || c.plan === "flexible" ? c.plan : "installments",
        each: Number(c.installment_amount || 0), count: Number(c.installment_count || 0),
        frequency: c.frequency || "Monthly", firstDue: c.first_due || null, dueDate: c.due_date || null,
        total: Number(c.total || 0), priorPaid: Number(c.prior_paid || 0), priorAmount: Number(c.prior_amount || 0),
        startDate: c.start_date || null, downPayment: Number(c.down_payment || 0),
        notes: c.notes || "", createdAt: c.created_at || null
      }));
    }

    applyTrackerVisibility();

    // Run Automated Idempotent Daily Feed Quota Deduction (paused while the piggery is switched off)
    if (trackerOn("piggery")) {
      try { await runAutomatedDailyFeedDeduction(); } catch (e) { console.warn(e); }
    }

    populateAllPaymentMethodDropdowns();
    renderAll();

  } catch (err) {
    console.error("Local data load failure:", err);
    renderAll();
    showToast("Some saved data couldn't be read.", "danger");
  }
}



