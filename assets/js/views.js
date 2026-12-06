// ==========================================
// VIEWS: every screen's layout, lists, boards and filters.
// Data and saving live in the other files; this file only reads
// appState and draws it.
// ==========================================

// ---------- small helpers ----------
const esc = (v) =>
  String(v === null || v === undefined ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const jsArg = (v) => esc(String(v === null || v === undefined ? "" : v).replace(/\\/g, "\\\\").replace(/'/g, "\\'"));

function icon(name, cls = "") {
  return `<i data-lucide="${name}" class="${cls}"></i>`;
}

function monthLabel(ym, long = false) {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: long ? "long" : "short", year: "numeric" });
}

function shiftYm(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function daysBetweenToday(dateStr) {
  return calculateBillProximity(dateStr); // + future, - past
}

function dayLabel(dateStr) {
  const n = daysBetweenToday(dateStr);
  if (n === 0) return "Today";
  if (n === -1) return "Yesterday";
  const d = parseLocalDate(dateStr);
  if (!d) return "No date";
  const opts = { weekday: "short", month: "short", day: "numeric" };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("en-US", opts);
}

function shortDate(dateStr) {
  const d = parseLocalDate(dateStr);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—";
}

function dueText(dateStr) {
  const n = daysBetweenToday(dateStr);
  if (n < -1) return `${Math.abs(n)} days overdue`;
  if (n === -1) return "1 day overdue";
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  return `Due in ${n} days`;
}

function sumBy(list, fn) {
  return list.reduce((s, x) => s + Number(fn(x) || 0), 0);
}

function walletLabel(method) {
  if (!method || method === "Unlinked") return "No wallet";
  return method;
}

function countUp(el, to, fmt = formatPHP) {
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce || !to) {
    el.textContent = fmt(to);
    return;
  }
  const start = performance.now();
  const dur = 650;
  const step = (now) => {
    const t = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = fmt(to * eased);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Category look-ups shared by ledger, home and detail sheets
const CATEGORY_STYLE = {
  Groceries: { icon: "shopping-basket", tone: "bg-mint-100 text-mint-700", color: "#1DBF72", label: "Groceries" },
  "Utilities & Bills": { icon: "calendar-clock", tone: "bg-sky-100 text-sky-700", color: "#0EA5E9", label: "Bills" },
  Transportation: { icon: "bus", tone: "bg-orange-100 text-orange-700", color: "#F97316", label: "Transport" },
  "Personal Use": { icon: "user-round", tone: "bg-pink-100 text-pink-700", color: "#EC4899", label: "Personal" },
  "Piggery & Feeds": { icon: "piggy-bank", tone: "bg-sun-100 text-sun-700", color: "#F2AE14", label: "Piggery" },
  "Cash Inflow": { icon: "arrow-down-left", tone: "bg-forest-100 text-forest-700", color: "#165F41", label: "Money in" },
  "Credit & Loans": { icon: "landmark", tone: "bg-indigo-100 text-indigo-700", color: "#6366F1", label: "Credit" },
};
function catStyle(cat) {
  return CATEGORY_STYLE[cat] || { icon: "receipt-text", tone: "bg-slate-100 text-slate-600", color: "#94A3B8", label: cat || "Other" };
}

// ---------- per-screen view state ----------
const VIEW = {
  dashboard: { month: getCurrentMonthString() },
  expenses: { month: getCurrentMonthString(), today: false, search: "", filters: { category: "all", wallet: "all", flow: "all" }, sort: "recent", limit: 30 },
  cashflow: { month: getCurrentMonthString(), today: false, search: "", filters: { type: "all", wallet: "all" }, sort: "recent", limit: 30 },
  grocery: { month: getCurrentMonthString(), today: false, search: "", filters: { category: "all", stock: "all" }, sort: "recent", view: "list", limit: 30, allTime: true },
  // Board columns need width; on a phone the bills open as a list
  bills: { search: "", filters: { frequency: "all" }, sort: "due", view: window.matchMedia("(min-width: 768px)").matches ? "board" : "list", limit: 50 },
  transport: { month: getCurrentMonthString(), today: false, search: "", filters: { mode: "all", wallet: "all" }, sort: "recent", limit: 30 },
  personal: { month: getCurrentMonthString(), today: false, search: "", filters: { person: "all", wallet: "all" }, sort: "recent", limit: 30 },
  piggery: { month: getCurrentMonthString(), today: false, search: "", filters: { category: "all" }, sort: "recent", limit: 30, sub: "overview" },
  credit: { search: "", filters: { type: "all" }, sort: "due", limit: 60 },
};

const SORTS = {
  recent: "Newest first",
  oldest: "Oldest first",
  amount: "Amount: high to low",
  name: "Name A–Z",
  due: "Due date",
  runout: "Runs out first",
};

function walletNames() {
  return (appState.accounts || []).map((a) => a.name);
}
function distinct(list, fn) {
  return [...new Set(list.map(fn).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

// Filter definitions: what each screen lets you narrow by
function filterDefs(tab) {
  switch (tab) {
    case "expenses":
      return {
        today: true,
        groups: [
          { key: "flow", label: "Type", options: [["all", "All"], ["out", "Spending"], ["in", "Money in"]] },
          { key: "category", label: "Category", options: [["all", "All"], ...distinct(getUnifiedExpensesList(), (e) => e.category).map((c) => [c, catStyle(c).label])] },
          { key: "wallet", label: "Wallet", options: [["all", "All"], ["none", "No wallet"], ...walletNames().map((w) => [w, w])] },
        ],
        sorts: ["recent", "oldest", "amount"],
      };
    case "cashflow":
      return {
        today: true,
        groups: [
          { key: "type", label: "Type", options: [["all", "All"], ["Inflow", "Money in"], ["Outflow", "Spending"], ["Transfer", "Transfers"]] },
          { key: "wallet", label: "Wallet", options: [["all", "All"], ...walletNames().map((w) => [w, w])] },
        ],
        sorts: ["recent", "oldest", "amount"],
      };
    case "grocery":
      return {
        today: true,
        allTime: true,
        groups: [
          { key: "stock", label: "Stock", options: [["all", "All"], ["out", "Run out"], ["soon", "This week"], ["ok", "Stocked"]] },
          { key: "category", label: "Category", options: [["all", "All"], ...standardCategories.map((c) => [c, c])] },
        ],
        sorts: ["recent", "runout", "name", "amount"],
      };
    case "bills":
      return {
        groups: [{ key: "frequency", label: "Repeats", options: [["all", "All"], ["Daily", "Daily"], ["Weekly", "Weekly"], ["Monthly", "Monthly"], ["Yearly", "Yearly"]] }],
        sorts: ["due", "amount", "name"],
      };
    case "transport":
      return {
        today: true,
        groups: [
          { key: "mode", label: "Mode", options: [["all", "All"], ...distinct(appState.transportExpenses || [], (t) => t.mode).map((m) => [m, m])] },
          { key: "wallet", label: "Wallet", options: [["all", "All"], ["none", "No wallet"], ...walletNames().map((w) => [w, w])] },
        ],
        sorts: ["recent", "oldest", "amount"],
      };
    case "personal":
      return {
        today: true,
        groups: [
          { key: "person", label: "Person", options: [["all", "Everyone"], ...distinct(appState.personalExpenses || [], (p) => p.person).map((m) => [m, m])] },
          { key: "wallet", label: "Wallet", options: [["all", "All"], ["none", "No wallet"], ...walletNames().map((w) => [w, w])] },
        ],
        sorts: ["recent", "oldest", "amount"],
      };
    case "credit":
      return {
        groups: [{ key: "type", label: "Show", options: [["all", "All"], ["owe", "I owe"], ["owed", "Owed to me"]] }],
        sorts: ["due", "amount", "name"],
      };
    case "piggery":
      return {
        today: true,
        groups: [{ key: "category", label: "Category", options: [["all", "All"], ...distinct(appState.piggeryExpenses || [], (p) => p.category).map((c) => [c, c])] }],
        sorts: ["recent", "oldest", "amount"],
      };
    default:
      return { groups: [], sorts: [] };
  }
}

const SEARCH_HINT = {
  expenses: "Search ledger",
  cashflow: "Search activity",
  grocery: "Search items",
  bills: "Search bills",
  transport: "Search trips",
  personal: "Search items",
  piggery: "Search purchases",
  credit: "Search credit",
};

const VIEW_MODES = {
  grocery: [["list", "list", "List"], ["board", "columns-3", "Board"]],
  bills: [["board", "columns-3", "Board"], ["list", "list", "List"]],
};

function activeFilterCount(tab) {
  const st = VIEW[tab];
  let n = Object.values(st.filters || {}).filter((v) => v !== "all").length;
  if (st.today) n++;
  return n;
}

// ---------- period stepper ----------
function renderPeriod(tab) {
  const host = document.querySelector(`[data-period="${tab}"]`);
  if (!host) return;
  const st = VIEW[tab];
  const isToday = !!st.today;
  const label = isToday ? "Today" : tab === "grocery" && st.allTime ? "All time" : monthLabel(st.month);
  host.innerHTML = `
    <div class="period ${isToday ? "is-today" : ""}">
      <button type="button" onclick="shiftMonth('${tab}',-1)" aria-label="Previous month">${icon("chevron-left", "w-4 h-4")}</button>
      <label class="period-label">
        <span>${label}</span>
        <input type="month" value="${st.month || ""}" onchange="setMonth('${tab}', this.value)" aria-label="Pick a month" />
      </label>
      <button type="button" onclick="shiftMonth('${tab}',1)" aria-label="Next month">${icon("chevron-right", "w-4 h-4")}</button>
    </div>`;
}

function shiftMonth(tab, delta) {
  const st = VIEW[tab];
  if (st.today || st.allTime) {
    st.today = false;
    st.allTime = false;
    if (delta < 0) st.month = getCurrentMonthString();
    else st.month = getCurrentMonthString();
  } else {
    st.month = shiftYm(st.month || getCurrentMonthString(), delta);
  }
  st.limit = 30;
  renderView(tab, { animate: true });
}

function setMonth(tab, value) {
  if (!value) return;
  const st = VIEW[tab];
  st.month = value;
  st.today = false;
  st.allTime = false;
  st.limit = 30;
  renderView(tab, { animate: true });
}

// ---------- toolbar (search + filters + view switch) ----------
function ensureToolbar(tab) {
  const host = document.querySelector(`[data-toolbar="${tab}"]`);
  if (!host) return;
  if (!host.dataset.ready) {
    const modes = VIEW_MODES[tab];
    host.innerHTML = `
      <div class="toolbar">
        <div class="search-field">
          ${icon("search")}
          <input type="search" id="${tab}-q" placeholder="${SEARCH_HINT[tab] || "Search"}" autocomplete="off" enterkeyhint="search"
            oninput="onViewSearch('${tab}', this.value)" />
        </div>
        <button type="button" class="tool-btn" onclick="openFilterSheet('${tab}')" aria-label="Filter and sort">
          ${icon("sliders-horizontal", "w-4 h-4")}<span class="hidden sm:inline">Filter</span><span class="badge" style="display:none" id="${tab}-fbadge"></span>
        </button>
        ${
          modes
            ? `<div class="seg" id="${tab}-modes">${modes
                .map(([k, ic, lbl]) => `<button type="button" data-mode="${k}" onclick="setViewMode('${tab}','${k}')" aria-label="${lbl} view">${icon(ic, "w-4 h-4")}<span class="hidden lg:inline">${lbl}</span></button>`)
                .join("")}</div>`
            : ""
        }
      </div>
      <div class="chips mt-2.5 empty:hidden" id="${tab}-chips"></div>`;
    host.dataset.ready = "1";
  }
  // badge, chips and mode state
  const n = activeFilterCount(tab);
  const badge = document.getElementById(`${tab}-fbadge`);
  if (badge) {
    badge.textContent = n;
    badge.style.display = n ? "" : "none";
  }
  const modesEl = document.getElementById(`${tab}-modes`);
  if (modesEl) modesEl.querySelectorAll("button").forEach((b) => b.classList.toggle("is-on", b.dataset.mode === VIEW[tab].view));
  renderChips(tab);
}

function renderChips(tab) {
  const host = document.getElementById(`${tab}-chips`);
  if (!host) return;
  const st = VIEW[tab];
  const defs = filterDefs(tab);
  const chips = [];
  if (st.today) chips.push(`<button class="chip" onclick="setTodayFilter('${tab}', false)">Today ${icon("x")}</button>`);
  (defs.groups || []).forEach((g) => {
    const val = st.filters[g.key];
    if (val && val !== "all") {
      const opt = g.options.find((o) => o[0] === val);
      chips.push(`<button class="chip" onclick="setFilter('${tab}','${g.key}','all')">${esc(opt ? opt[1] : val)} ${icon("x")}</button>`);
    }
  });
  host.innerHTML = chips.join("");
}

let searchTimer = null;
function onViewSearch(tab, value) {
  VIEW[tab].search = value.toLowerCase().trim();
  VIEW[tab].limit = 30;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => renderView(tab), 120);
}

function setViewMode(tab, mode) {
  VIEW[tab].view = mode;
  renderView(tab, { animate: true });
}

function setFilter(tab, key, value) {
  VIEW[tab].filters[key] = value;
  VIEW[tab].limit = 30;
  renderView(tab, { animate: true });
  if (document.getElementById("filter-sheet").classList.contains("is-open")) buildFilterSheet(tab);
}

function setTodayFilter(tab, on) {
  VIEW[tab].today = on;
  if (on) VIEW[tab].allTime = false;
  VIEW[tab].limit = 30;
  renderView(tab, { animate: true });
  if (document.getElementById("filter-sheet").classList.contains("is-open")) buildFilterSheet(tab);
}

function setAllTime(tab, on) {
  VIEW[tab].allTime = on;
  if (on) VIEW[tab].today = false;
  renderView(tab, { animate: true });
  if (document.getElementById("filter-sheet").classList.contains("is-open")) buildFilterSheet(tab);
}

function setSort(tab, sort) {
  VIEW[tab].sort = sort;
  renderView(tab, { animate: true });
  buildFilterSheet(tab);
}

let filterSheetTab = null;
function openFilterSheet(tab) {
  filterSheetTab = tab;
  buildFilterSheet(tab);
  openSheet("filter-sheet");
}

function buildFilterSheet(tab) {
  const body = document.getElementById("filter-sheet-body");
  if (!body) return;
  const st = VIEW[tab];
  const defs = filterDefs(tab);
  let html = "";
  if (defs.today || defs.allTime) {
    html += `<div class="f-group space-y-3">`;
    if (defs.today)
      html += `<div class="flex items-center justify-between"><div><p class="text-[14px] font-semibold text-ink">Today only</p><p class="text-[12px] text-slate-500">Hide everything except today's records</p></div>
        <button type="button" class="switch ${st.today ? "is-on" : ""}" onclick="setTodayFilter('${tab}', ${!st.today})" aria-label="Today only"></button></div>`;
    if (defs.allTime)
      html += `<div class="flex items-center justify-between"><div><p class="text-[14px] font-semibold text-ink">All time</p><p class="text-[12px] text-slate-500">Show every item, not just this month's</p></div>
        <button type="button" class="switch ${st.allTime ? "is-on" : ""}" onclick="setAllTime('${tab}', ${!st.allTime})" aria-label="All time"></button></div>`;
    html += `</div>`;
  }
  (defs.groups || []).forEach((g) => {
    if (g.options.length <= 1) return;
    html += `<div class="f-group"><p class="f-label">${g.label}</p><div class="f-options">${g.options
      .map(([v, l]) => `<button type="button" class="f-opt ${st.filters[g.key] === v ? "is-on" : ""}" onclick="setFilter('${tab}','${g.key}','${jsArg(v)}')">${esc(l)}</button>`)
      .join("")}</div></div>`;
  });
  if ((defs.sorts || []).length) {
    html += `<div class="f-group"><p class="f-label">Sort</p><div class="f-options">${defs.sorts
      .map((k) => `<button type="button" class="f-opt ${st.sort === k ? "is-on" : ""}" onclick="setSort('${tab}','${k}')">${SORTS[k]}</button>`)
      .join("")}</div></div>`;
  }
  body.innerHTML = html;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function resetFilters() {
  const tab = filterSheetTab;
  if (!tab) return;
  const st = VIEW[tab];
  Object.keys(st.filters).forEach((k) => (st.filters[k] = "all"));
  st.today = false;
  if (tab === "grocery") st.allTime = true;
  st.sort = filterDefs(tab).sorts[0] || st.sort;
  renderView(tab, { animate: true });
  buildFilterSheet(tab);
}

// ---------- shared list pieces ----------
function inScope(tab, dateStr) {
  const st = VIEW[tab];
  if (st.today) return (dateStr || "").startsWith(getTodayString());
  if (st.allTime) return true;
  return (dateStr || "").startsWith(st.month);
}

function matchWallet(filterVal, method) {
  if (!filterVal || filterVal === "all") return true;
  if (filterVal === "none") return !findWallet(method);
  return (method || "").toLowerCase() === filterVal.toLowerCase();
}

function sortList(list, sort, { date, amount, name, due }) {
  const by = {
    recent: (a, b) => String(date(b) || "").localeCompare(String(date(a) || "")),
    oldest: (a, b) => String(date(a) || "").localeCompare(String(date(b) || "")),
    amount: (a, b) => Number(amount(b) || 0) - Number(amount(a) || 0),
    name: (a, b) => String(name(a) || "").localeCompare(String(name(b) || "")),
    due: (a, b) => String(due ? due(a) : "").localeCompare(String(due ? due(b) : "")),
    runout: (a, b) => String(due ? due(a) || "9999" : "").localeCompare(String(due ? due(b) || "9999" : "")),
  };
  return [...list].sort(by[sort] || by.recent);
}

function rowHTML(r, i = 0) {
  return `
    <button type="button" class="row anim-in" style="--i:${Math.min(i, 12)}" onclick="${r.onclick}">
      <span class="row-icon ${r.tone}">${icon(r.icon)}</span>
      <span class="row-main">
        <span class="row-title block">${esc(r.title)}</span>
        <span class="row-sub block">${r.subHTML || esc(r.sub || "")}</span>
      </span>
      ${(r.cols || []).map((c) => `<span class="row-col">${c}</span>`).join("")}
      <span class="row-end">
        <span class="row-amount block ${r.amountClass || ""}">${r.amount}</span>
        ${r.meta ? `<span class="row-meta block">${r.meta}</span>` : ""}
      </span>
      ${icon("chevron-right", "row-chevron")}
    </button>`;
}

function headHTML(cols) {
  return `<div class="row-head"><span class="w-10 shrink-0"></span><span class="flex-1">${cols[0]}</span>${cols
    .slice(1, -1)
    .map((c) => `<span class="w-36 shrink-0">${c}</span>`)
    .join("")}<span class="text-right">${cols[cols.length - 1]}</span><span class="w-4"></span></div>`;
}

// Groups rows by day with a daily total
function groupedListHTML(tab, items, { date, amount, row, head }) {
  const st = VIEW[tab];
  const shown = items.slice(0, st.limit);
  const groups = [];
  shown.forEach((it) => {
    const d = (date(it) || "").slice(0, 10);
    let g = groups[groups.length - 1];
    if (!g || g.date !== d) {
      g = { date: d, items: [] };
      groups.push(g);
    }
    g.items.push(it);
  });
  const byDateSort = st.sort === "recent" || st.sort === "oldest";
  let i = 0;
  let html = "";
  if (byDateSort) {
    html = groups
      .map(
        (g, gi) => `
      <div class="group-label anim-in" style="--i:${Math.min(i, 12)}"><span>${dayLabel(g.date)}</span><span class="amount">${formatPHP(sumBy(g.items, amount))}</span></div>
      <div class="list">${head && gi === 0 ? headHTML(head) : ""}${g.items.map((it) => row(it, i++)).join("")}</div>`
      )
      .join("");
  } else {
    html = `<div class="list">${head ? headHTML(head) : ""}${shown.map((it) => row(it, i++)).join("")}</div>`;
  }
  if (items.length > st.limit) {
    html += `<button type="button" class="more-btn" onclick="showMore('${tab}')">Show ${Math.min(30, items.length - st.limit)} more</button>`;
  }
  return html;
}

function showMore(tab) {
  VIEW[tab].limit += 30;
  renderView(tab);
}

function emptyHTML({ iconName, title, text, action, actionLabel }) {
  return `
    <div class="empty anim-in">
      <span class="empty-icon">${icon(iconName, "w-6 h-6")}</span>
      <p class="empty-title">${title}</p>
      <p class="empty-text">${text}</p>
      ${action ? `<button type="button" class="btn-primary mt-4" onclick="${action}">${icon("plus", "w-4 h-4 text-mint-300")}<span>${actionLabel}</span></button>` : ""}
    </div>`;
}

function statHTML(label, value, note = "", lead = false, i = 0) {
  return `<div class="stat anim-in ${lead ? "is-lead" : ""}" style="--i:${i}"><span class="stat-label">${label}</span><span class="stat-value">${value}</span>${note ? `<span class="stat-note">${note}</span>` : ""}</div>`;
}

function scopeText(tab) {
  const st = VIEW[tab];
  if (st.today) return "today";
  if (st.allTime) return "all time";
  return `in ${monthLabel(st.month, true).split(" ")[0]}`;
}

// ---------- router ----------
function renderView(tab, { animate = false } = {}) {
  const fns = {
    dashboard: renderHome,
    expenses: renderLedgerView,
    cashflow: renderWalletsView,
    grocery: renderGroceryView,
    bills: renderBillsView,
    transport: renderTransportView,
    personal: renderPersonalView,
    piggery: renderPiggeryView,
    credit: renderCreditView,
  };
  const fn = fns[tab];
  if (!fn) return;
  if (VIEW[tab] && "month" in VIEW[tab]) renderPeriod(tab);
  if (document.querySelector(`[data-toolbar="${tab}"]`)) ensureToolbar(tab);
  try {
    fn();
  } catch (err) {
    console.error(`Rendering ${tab} failed`, err);
  }
  if (!animate) {
    // re-renders while typing or after a save shouldn't replay entrances
    document.querySelectorAll(`#tab-${tab} .anim-in`).forEach((el) => el.classList.remove("anim-in"));
  }
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function refreshCurrentView() {
  const pool = document.getElementById("top-bar-pool");
  if (pool) pool.textContent = formatPHP(appState.monthlyPool);
  renderView(typeof currentTab !== "undefined" ? currentTab : "dashboard");
}

// Older code calls these after saving; they now just refresh what's on screen.
function renderAll() {
  populateAllPaymentMethodDropdowns();
  try {
    runBillCycleResetChecks();
  } catch (e) {
    console.warn(e);
  }
  refreshCurrentView();
}
const renderDashboardStats = refreshCurrentView;
const renderOverview = refreshCurrentView;
const renderGroceries = refreshCurrentView;
const renderBills = refreshCurrentView;
const renderTransportExpenses = refreshCurrentView;
const renderPersonalExpenses = refreshCurrentView;
const renderCashFlow = refreshCurrentView;
const renderCashFlowTransactions = refreshCurrentView;
const renderPiggeryModule = refreshCurrentView;
const renderPiggeryStats = refreshCurrentView;
const renderPiggeryExpenses = refreshCurrentView;
const renderPigsList = refreshCurrentView;
const renderFeedsInventory = refreshCurrentView;
const renderExpenses = refreshCurrentView;

// =====================================================
// HOME
// =====================================================
function monthSpending(ym) {
  return getUnifiedExpensesList().filter((e) => !e.isInflow && (e.date || "").startsWith(ym));
}

function renderHome() {
  const ym = VIEW.dashboard.month;
  const isCurrent = ym === getCurrentMonthString();
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const g = document.getElementById("home-greeting");
  if (g) g.textContent = `${greet} · ${new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}`;

  const spendRows = monthSpending(ym);
  const spent = sumBy(spendRows, (e) => e.amount);
  const moneyIn = sumBy(getUnifiedExpensesList().filter((e) => e.isInflow && (e.date || "").startsWith(ym)), (e) => e.amount);
  const budget = Number(appState.monthlyPool || 0);
  const left = budget - spent;
  const pct = budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;
  const [y, m] = ym.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const daysLeft = isCurrent ? daysInMonth - new Date().getDate() + 1 : 0;
  const perDay = daysLeft > 0 && left > 0 ? left / daysLeft : 0;
  const over = budget > 0 && left < 0;

  const hero = document.getElementById("home-hero");
  if (hero) {
    hero.innerHTML = `
      <div class="hero anim-in">
        <svg class="hero-pattern" viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden="true">
          ${[0, 1, 2, 3, 4, 5, 6]
            .map((k) => `<path d="M-10 ${60 + k * 22} C 80 ${30 + k * 22}, 160 ${95 + k * 22}, 250 ${58 + k * 22} S 380 ${40 + k * 22}, 420 ${70 + k * 22}" fill="none" stroke="currentColor" stroke-width="1.5"/>`)
            .join("")}
        </svg>
        <div class="relative">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-[13px] font-semibold text-forest-200">Spent in ${monthLabel(ym, true).split(" ")[0]}</p>
              <p id="home-spent" class="font-display text-[38px] md:text-[44px] leading-none font-bold mt-2 tabular">${formatPHP(0)}</p>
            </div>
            <button type="button" onclick="openBudgetCeilingModal()" class="pressable shrink-0 h-9 px-3 rounded-full bg-white/10 text-[12px] font-bold text-mint-200 flex items-center gap-1.5">${icon("gauge", "w-4 h-4")}Budget</button>
          </div>
          ${
            budget > 0
              ? `<div class="meter mt-5"><span style="width:${pct}%; ${over ? "background:#FDA4AF" : ""}"></span></div>
                 <div class="flex items-center justify-between mt-2.5 text-[12.5px]">
                   <span class="${over ? "text-rose-200" : "text-mint-200"} font-semibold">${over ? `${formatPHP(-left)} over budget` : `${formatPHP(left)} left`}</span>
                   <span class="text-forest-200">of ${formatPHP(budget)}</span>
                 </div>`
              : `<button type="button" onclick="openBudgetCeilingModal()" class="mt-4 text-[13px] font-semibold text-mint-200 underline underline-offset-4">Set a monthly budget</button>`
          }
          <div class="grid grid-cols-2 gap-2 mt-4">
            <div class="rounded-2xl bg-white/10 px-3.5 py-3">
              <p class="text-[11.5px] text-forest-200">${isCurrent ? "Safe to spend a day" : "Records"}</p>
              <p class="font-display text-[17px] font-bold mt-0.5 tabular">${isCurrent ? (budget > 0 ? formatPHP(perDay) : "—") : spendRows.length}</p>
            </div>
            <div class="rounded-2xl bg-white/10 px-3.5 py-3">
              <p class="text-[11.5px] text-forest-200">Money in</p>
              <p class="font-display text-[17px] font-bold mt-0.5 tabular text-mint-300">${formatPHP(moneyIn)}</p>
            </div>
          </div>
        </div>
      </div>`;
    countUp(document.getElementById("home-spent"), spent);
  }

  // Wallets
  const accounts = appState.accounts || [];
  const walletsHost = document.getElementById("home-wallets");
  if (walletsHost) {
    const total = sumBy(accounts, (a) => a.balance);
    walletsHost.innerHTML = accounts.length
      ? `<div class="flex items-baseline justify-between px-1 mb-2.5">
           <h3 class="card-title">Wallets</h3>
           <button type="button" class="btn-ghost -mr-2" onclick="switchTab('cashflow')">${formatPHP(total)} total ${icon("chevron-right", "w-4 h-4")}</button>
         </div>
         <div class="grid grid-flow-col auto-cols-[46%] sm:auto-cols-[30%] lg:auto-cols-[23%] gap-2.5 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
           ${accounts.map((a, i) => walletCardHTML(a, i, true)).join("")}
         </div>`
      : `<button type="button" onclick="openAccountModal()" class="pressable w-full flex items-center gap-3 p-4 rounded-[22px] border border-dashed border-forest-200 bg-white text-left anim-in">
           <span class="w-11 h-11 rounded-2xl bg-forest-50 text-forest-700 flex items-center justify-center shrink-0">${icon("wallet", "w-5 h-5")}</span>
           <span class="flex-1"><span class="block text-[14px] font-semibold text-ink">Track a wallet (optional)</span><span class="block text-[12px] text-slate-500">Add a bank, e-wallet or cash so linked records update its balance.</span></span>
           ${icon("plus", "w-5 h-5 text-forest-600")}
         </button>`;
  }

  // Coming up
  const up = [];
  (appState.bills || []).forEach((b) => {
    if (b.status === "Paid") return;
    const n = daysBetweenToday(b.dueDate);
    if (n <= 7) up.push({ n, html: miniRow({ iconName: "calendar-clock", tone: n < 0 ? "bg-rose-100 text-rose-700" : "bg-sky-100 text-sky-700", title: b.name, sub: dueText(b.dueDate), right: formatPHP(b.actual || b.budgeted), onclick: `inspectBill('${jsArg(b.id)}')`, tag: n < 0 ? "tag-bad" : n <= 2 ? "tag-warn" : "" }) });
  });
  (appState.groceries || []).forEach((gr) => {
    if (!gr.estDepletion) return;
    const n = daysBetweenToday(gr.estDepletion);
    if (n <= 3) up.push({ n: n + 0.5, html: miniRow({ iconName: "shopping-basket", tone: "bg-mint-100 text-mint-700", title: gr.name, sub: n < 0 ? "Probably ran out" : n === 0 ? "Runs out today" : `Runs out in ${n} day${n === 1 ? "" : "s"}`, right: formatPHP(gr.estPrice || gr.initialPrice), onclick: `inspectGrocery('${jsArg(gr.id)}')` }) });
  });
  (appState.credits || []).forEach((c) => {
    const s = creditState(c);
    if (s.done || s.daysToDue === null || s.daysToDue > 7) return;
    const n = s.daysToDue;
    up.push({
      n: n + 0.1,
      html: miniRow({
        iconName: s.owe ? "landmark" : "hand-coins",
        tone: n < 0 ? "bg-rose-100 text-rose-700" : "bg-indigo-100 text-indigo-700",
        title: s.owe ? creditName(c) : `Collect from ${c.party}`,
        sub: `${s.inst ? `${s.owe ? "Payment" : "Repayment"} ${s.paidUnits + 1} of ${c.count} · ` : ""}${dueText(s.nextDue)}`,
        right: formatPHP(s.nextAmount),
        onclick: `inspectCredit('${jsArg(c.id)}')`,
        tag: n < 0 ? "tag-bad" : n <= 2 ? "tag-warn" : "",
      }),
    });
  });
  const feed = feedOutlook();
  if (trackerOn("piggery") && feed.daily > 0 && feed.daysLeft <= 7) {
    up.push({ n: feed.daysLeft - 0.2, html: miniRow({ iconName: "wheat", tone: "bg-sun-100 text-sun-700", title: "Lawog stock", sub: feed.daysLeft <= 0 ? "Out of feed — restock" : `About ${feed.daysLeft} day${feed.daysLeft === 1 ? "" : "s"} left`, right: `${feed.stock.toFixed(1)} kg`, onclick: "switchTab('piggery'); setPiggerySub('feeds')" }) });
  }
  up.sort((a, b) => a.n - b.n);
  const upHost = document.getElementById("home-upcoming");
  if (upHost) {
    upHost.innerHTML = `
      <div class="card-head"><h3 class="card-title">Coming up</h3><span class="tag ${up.length ? "tag-warn" : "tag-ok"}">${up.length ? `${up.length} to watch` : "All clear"}</span></div>
      ${up.length ? `<div class="-mx-1">${up.slice(0, 6).map((u) => u.html).join("")}</div>` : `<p class="text-[13px] text-slate-500 py-4">No bills or payments due, collections, or groceries running out this week.</p>`}`;
  }

  // Last 7 days
  const days = [];
  for (let k = 6; k >= 0; k--) {
    const ds = getPastDate(k);
    days.push({ ds, total: sumBy(getUnifiedExpensesList().filter((e) => !e.isInflow && (e.date || "").startsWith(ds)), (e) => e.amount) });
  }
  const maxDay = Math.max(1, ...days.map((d) => d.total));
  const weekHost = document.getElementById("home-week");
  if (weekHost) {
    weekHost.innerHTML = `
      <div class="card-head"><h3 class="card-title">Last 7 days</h3><span class="text-[13px] font-bold text-ink tabular">${formatPHP(sumBy(days, (d) => d.total))}</span></div>
      <div class="bars">
        ${days
          .map((d, i) => {
            const h = d.total > 0 ? Math.max(8, (d.total / maxDay) * 100) : 6;
            const isT = i === 6;
            return `<div class="bar ${isT ? "is-today" : ""} ${d.total > 0 ? "has-spend" : ""}" title="${dayLabel(d.ds)}: ${formatPHP(d.total)}">
              <span class="text-[10.5px] font-semibold ${isT ? "text-forest-800" : "text-slate-500"} tabular">${d.total > 0 ? compactPHP(d.total) : ""}</span>
              <span class="bar-fill" style="height:${h}%; animation-delay:${i * 40}ms"></span>
              <span class="bar-label">${isT ? "Today" : parseLocalDate(d.ds).toLocaleDateString("en-US", { weekday: "narrow" })}</span>
            </div>`;
          })
          .join("")}
      </div>`;
  }

  // Where it went
  const byCat = {};
  spendRows.forEach((e) => (byCat[e.category || "Other"] = (byCat[e.category || "Other"] || 0) + e.amount));
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const catHost = document.getElementById("home-cats");
  if (catHost) {
    catHost.innerHTML = `
      <div class="card-head"><h3 class="card-title">Where it went</h3><button class="btn-ghost -mr-2" onclick="switchTab('expenses')">Ledger ${icon("chevron-right", "w-4 h-4")}</button></div>
      ${
        cats.length
          ? `<div class="split mb-4">${cats.map(([c, v], i) => `<span style="width:${(v / spent) * 100}%; background:${catStyle(c).color}; animation-delay:${i * 60}ms"></span>`).join("")}</div>
             <div class="space-y-2.5">${cats
               .map(
                 ([c, v]) => `<div class="flex items-center gap-3 text-[13.5px]">
                   <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${catStyle(c).color}"></span>
                   <span class="flex-1 font-medium text-ink">${esc(catStyle(c).label)}</span>
                   <span class="text-slate-500 tabular text-[12px]">${Math.round((v / spent) * 100)}%</span>
                   <span class="font-semibold tabular w-24 text-right">${formatPHP(v)}</span>
                 </div>`
               )
               .join("")}</div>`
          : `<p class="text-[13px] text-slate-500 py-4">Nothing spent ${isCurrent ? "yet this month" : "in this month"}.</p>`
      }`;
  }

  // Recent activity
  const recent = getUnifiedExpensesList()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || Number(b.id || 0) - Number(a.id || 0))
    .slice(0, 6);
  const recentHost = document.getElementById("home-recent");
  if (recentHost) {
    recentHost.innerHTML = `
      <div class="card-head"><h3 class="card-title">Recent</h3><button class="btn-ghost -mr-2" onclick="switchTab('expenses')">See all ${icon("chevron-right", "w-4 h-4")}</button></div>
      ${recent.length ? `<div class="-mx-4 md:-mx-5 -mb-4 md:-mb-5 border-t border-slate-100">${recent.map((e, i) => ledgerRow(e, i, { withDay: true })).join("")}</div>` : `<p class="text-[13px] text-slate-500 py-4">Your latest records will show up here. Tap + to add one.</p>`}`;
  }
}

function compactPHP(v) {
  if (v >= 1000) return "₱" + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + "k";
  return "₱" + Math.round(v);
}

function miniRow({ iconName, tone, title, sub, right, onclick, tag }) {
  return `<button type="button" class="row rounded-2xl" onclick="${onclick}">
    <span class="row-icon ${tone}">${icon(iconName)}</span>
    <span class="row-main"><span class="row-title block">${esc(title)}</span><span class="row-sub block">${tag ? `<span class="tag ${tag} mr-1">${esc(sub)}</span>` : esc(sub)}</span></span>
    <span class="row-amount">${right}</span>
  </button>`;
}

function walletClass(a) {
  const t = (a.type || "").toLowerCase();
  if (t.includes("e-wallet")) return "wallet-ewallet";
  if (t.includes("bank")) return "wallet-bank";
  if (t.includes("cash") || t.includes("physical")) return "wallet-cash";
  return "wallet-other";
}

// Stored wallet types are kept as-is; this is how they read on screen
const WALLET_TYPE_LABELS = { "e-wallet": "E-wallet", "physical wallet": "Cash", "bank account": "Bank", "emergency stash": "Savings jar" };
function walletTypeLabel(type) {
  return WALLET_TYPE_LABELS[String(type || "").trim().toLowerCase()] || type || "Wallet";
}

function walletCardHTML(a, i = 0, compact = false) {
  return `<button type="button" class="wallet-card ${walletClass(a)} anim-in" style="--i:${i}" onclick="openWalletSheet('${jsArg(a.id)}')">
    <span class="w-ring"></span>
    <span class="relative"><span class="w-type block">${esc(walletTypeLabel(a.type))}</span><span class="w-name block mt-0.5">${esc(a.name)}</span></span>
    <span class="relative w-bal ${compact ? "" : "text-[22px]"}">${formatPHP(a.balance)}</span>
  </button>`;
}

// =====================================================
// LEDGER
// =====================================================
// Piggery lines are saved as "Category: item (kg)"; the category already shows below the title
function ledgerTitle(e, fallback) {
  const desc = e.desc || "";
  if (e.refType === "piggery") return desc.replace(/^[^:]+:\s*/, "") || fallback;
  return desc || fallback;
}

// withDay: for lists with no day headings (Home → Recent), show the day instead of the time
function ledgerRow(e, i, { withDay = false } = {}) {
  const cs = catStyle(e.isInflow ? "Cash Inflow" : e.category);
  const isToday = daysBetweenToday(e.date) === 0;
  const meta = withDay && !isToday ? dayLabel(e.date) : e.time ? esc(String(e.time).replace(/ /g, " ")) : "";
  return rowHTML(
    {
      icon: cs.icon,
      tone: cs.tone,
      title: ledgerTitle(e, cs.label),
      sub: `${cs.label} · ${walletLabel(e.method || e.payment_method)}`,
      cols: [esc(cs.label), esc(walletLabel(e.method || e.payment_method))],
      amount: `${e.isInflow ? "+" : "−"}${formatPHP(e.amount)}`,
      amountClass: e.isInflow ? "text-mint-600" : "",
      meta,
      onclick: `inspectExpense('${jsArg(e.id)}')`,
    },
    i
  );
}

function renderLedgerView() {
  const st = VIEW.expenses;
  let list = getUnifiedExpensesList().filter((e) => inScope("expenses", e.date));
  const scoped = list;
  if (st.filters.flow === "in") list = list.filter((e) => e.isInflow);
  if (st.filters.flow === "out") list = list.filter((e) => !e.isInflow);
  if (st.filters.category !== "all") list = list.filter((e) => e.category === st.filters.category);
  list = list.filter((e) => matchWallet(st.filters.wallet, e.method || e.payment_method));
  if (st.search) list = list.filter((e) => `${e.desc} ${e.category} ${e.method}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (e) => `${e.date || ""} ${String(e.id).padStart(8, "0")}`, amount: (e) => e.amount, name: (e) => e.desc });

  const out = sumBy(scoped.filter((e) => !e.isInflow), (e) => e.amount);
  const inn = sumBy(scoped.filter((e) => e.isInflow), (e) => e.amount);
  document.getElementById("expenses-stats").innerHTML =
    statHTML(`Spent ${scopeText("expenses")}`, formatPHP(out), `${scoped.filter((e) => !e.isInflow).length} records`, true, 0) +
    statHTML("Money in", formatPHP(inn), "Deposits and income", false, 1) +
    statHTML("Net", `${inn - out >= 0 ? "+" : "−"}${formatPHP(Math.abs(inn - out))}`, inn - out >= 0 ? "You're ahead" : "More out than in", false, 2);

  document.getElementById("expenses-view").innerHTML = list.length
    ? groupedListHTML("expenses", list, { date: (e) => e.date, amount: (e) => (e.isInflow ? 0 : e.amount), row: ledgerRow, head: ["Description", "Category", "Wallet", "Amount"] })
    : emptyHTML({ iconName: "receipt-text", title: "Nothing here yet", text: st.search || activeFilterCount("expenses") ? "No records match your search or filters." : `No records ${scopeText("expenses")}. Tap + to log one.`, action: "openAddSheet()", actionLabel: "Add record" });
}

// =====================================================
// WALLETS
// =====================================================
function renderWalletsView() {
  const st = VIEW.cashflow;
  const accounts = appState.accounts || [];
  const total = sumBy(accounts, (a) => a.balance);
  const host = document.getElementById("cashflow-wallets");
  host.innerHTML = accounts.length
    ? `<div class="rounded-[28px] bg-white border border-forest-100/70 p-4 anim-in">
         <div class="flex items-baseline justify-between mb-3 px-1">
           <span class="text-[13px] font-semibold text-slate-500">All wallets</span>
           <span id="wallet-total" class="font-display text-[26px] font-bold text-ink tabular">${formatPHP(total)}</span>
         </div>
         <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5">${accounts.map((a, i) => walletCardHTML(a, i)).join("")}</div>
       </div>`
    : emptyHTML({ iconName: "wallet", title: "No wallets yet — that's fine", text: "Records work without a wallet. Add one if you want its balance to go down when you link a record to it, and to get warned when it can't cover a purchase.", action: "openAccountModal()", actionLabel: "Add a wallet" });

  let list = getUnifiedCashTransactionsList().filter((t) => inScope("cashflow", t.date));
  const scoped = list;
  if (st.filters.type !== "all") list = list.filter((t) => t.type === st.filters.type);
  if (st.filters.wallet !== "all") list = list.filter((t) => (t.accountName || "").toLowerCase() === st.filters.wallet.toLowerCase() || (t.type === "Transfer" && walletNameById(t.refId) === st.filters.wallet));
  if (st.search) list = list.filter((t) => `${t.category} ${t.notes} ${t.accountName} ${t.person}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (t) => `${t.date || ""} ${String(t.id).padStart(8, "0")}`, amount: (t) => t.amount, name: (t) => t.category });

  const inn = sumBy(scoped.filter((t) => t.type === "Inflow"), (t) => t.amount);
  const out = sumBy(scoped.filter((t) => t.type === "Outflow"), (t) => t.amount);
  document.getElementById("cashflow-stats").innerHTML =
    statHTML(`Money in ${scopeText("cashflow")}`, formatPHP(inn), `${scoped.filter((t) => t.type === "Inflow").length} deposits`, true, 0) +
    statHTML("Paid from wallets", formatPHP(out), "Linked records", false, 1) +
    statHTML("Transfers", String(scoped.filter((t) => t.type === "Transfer").length), "Between wallets", false, 2);

  document.getElementById("cashflow-view").innerHTML = list.length
    ? groupedListHTML("cashflow", list, { date: (t) => t.date, amount: (t) => (t.type === "Outflow" ? t.amount : 0), row: cashRow, head: ["Activity", "Wallet", "Type", "Amount"] })
    : emptyHTML({ iconName: "arrow-left-right", title: "No wallet activity", text: `Nothing moved in or out of a wallet ${scopeText("cashflow")}.` });
}

function walletNameById(id) {
  const a = (appState.accounts || []).find((x) => String(x.id) === String(id));
  return a ? a.name : "";
}

function cashRow(t, i) {
  const isIn = t.type === "Inflow";
  const isTr = t.type === "Transfer";
  const title = isTr ? `${t.accountName || "Wallet"} → ${walletNameById(t.refId) || "Wallet"}` : t.category || (isIn ? "Money in" : "Payment");
  const sub = isTr ? (t.notes || "Transfer") : `${t.accountName || "No wallet"}${t.notes ? " · " + t.notes : ""}`;
  return rowHTML(
    {
      icon: isTr ? "arrow-left-right" : isIn ? "arrow-down-left" : "arrow-up-right",
      tone: isTr ? "bg-sky-100 text-sky-700" : isIn ? "bg-mint-100 text-mint-700" : "bg-rose-50 text-rose-600",
      title,
      sub,
      cols: [esc(t.accountName || "—"), esc(isTr ? "Transfer" : isIn ? "Money in" : "Spending")],
      amount: `${isTr ? "" : isIn ? "+" : "−"}${formatPHP(t.amount)}`,
      amountClass: isIn ? "text-mint-600" : "",
      onclick: `openCashRecord('${jsArg(t.id)}')`,
    },
    i
  );
}

function openCashRecord(id) {
  const t = getUnifiedCashTransactionsList().find((x) => String(x.id) === String(id));
  if (!t) return;
  // Wallet rows from records open the ledger line they belong to
  if (t.type !== "Transfer" && t.refType === "ledger" && (appState.expenses || []).some((e) => String(e.id) === String(t.refId))) return inspectExpense(t.refId);
  const isTr = t.type === "Transfer";
  openRecordSheet({
    iconName: isTr ? "arrow-left-right" : t.type === "Inflow" ? "arrow-down-left" : "arrow-up-right",
    tone: isTr ? "bg-sky-100 text-sky-700" : t.type === "Inflow" ? "bg-mint-100 text-mint-700" : "bg-rose-50 text-rose-600",
    title: isTr ? "Transfer" : t.category || t.type,
    amount: formatPHP(t.amount),
    fields: [
      ["Date", dayLabel(t.date)],
      ...(isTr ? [["From", t.accountName], ["To", walletNameById(t.refId) || "—"]] : [["Wallet", t.accountName || "No wallet"], ["Type", t.type === "Inflow" ? "Money in" : "Spending"]]),
      ...(t.notes ? [["Note", t.notes]] : []),
    ],
    actions: isTr ? [{ label: "Undo transfer", iconName: "undo-2", style: "btn-danger-soft", onclick: `confirmDelete('transfer', '${jsArg(t.id)}')` }] : [],
  });
}

function openWalletSheet(id) {
  const a = (appState.accounts || []).find((x) => String(x.id) === String(id));
  if (!a) return;
  const tx = (appState.cashTransactions || []).filter((t) => String(t.accountId) === String(a.id) || (t.accountName || "").toLowerCase() === a.name.toLowerCase());
  const monthIn = sumBy(tx.filter((t) => t.type === "Inflow" && (t.date || "").startsWith(getCurrentMonthString())), (t) => t.amount);
  const monthOut = sumBy(tx.filter((t) => t.type === "Outflow" && (t.date || "").startsWith(getCurrentMonthString())), (t) => t.amount);
  openRecordSheet({
    iconName: "wallet",
    tone: "bg-forest-100 text-forest-700",
    title: a.name,
    subtitle: walletTypeLabel(a.type),
    amount: formatPHP(a.balance),
    fields: [
      ["In this month", formatPHP(monthIn)],
      ["Out this month", formatPHP(monthOut)],
      ["Activity", `${tx.length} record${tx.length === 1 ? "" : "s"}`],
    ],
    actions: [
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openWalletForm('${jsArg(a.id)}')` },
      { label: "Activity", iconName: "list", style: "btn-secondary", onclick: `closeSheets(); VIEW.cashflow.filters.wallet='${jsArg(a.name)}'; switchTab('cashflow')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('wallet', '${jsArg(a.id)}')` },
    ],
  });
}

// =====================================================
// GROCERIES (list + board)
// =====================================================
function groceryStock(gr) {
  if (!gr.estDepletion) return "ok";
  const n = daysBetweenToday(gr.estDepletion);
  if (n <= 0) return "out";
  if (n <= 7) return "soon";
  return "ok";
}
const STOCK_TEXT = { out: ["Run out", "tag-bad"], soon: ["This week", "tag-warn"], ok: ["Stocked", "tag-ok"] };

function renderGroceryView() {
  const st = VIEW.grocery;
  let list = (appState.groceries || []).filter((g) => inScope("grocery", g.lastBought));
  if (st.filters.category !== "all") list = list.filter((g) => (g.category || "").toLowerCase() === st.filters.category.toLowerCase());
  if (st.filters.stock !== "all") list = list.filter((g) => groceryStock(g) === st.filters.stock);
  if (st.search) list = list.filter((g) => `${g.name} ${g.description} ${g.category}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (g) => g.lastBought, amount: (g) => g.estPrice || g.initialPrice, name: (g) => g.name, due: (g) => g.estDepletion });

  const all = appState.groceries || [];
  const monthSpend = sumBy(getUnifiedExpensesList().filter((e) => e.category === "Groceries" && (e.date || "").startsWith(getCurrentMonthString())), (e) => e.amount);
  document.getElementById("grocery-stats").innerHTML =
    statHTML("Spent this month", formatPHP(monthSpend), `${all.length} items tracked`, true, 0) +
    statHTML("Run out", String(all.filter((g) => groceryStock(g) === "out").length), "Time to restock", false, 1) +
    statHTML("Running low", String(all.filter((g) => groceryStock(g) === "soon").length), "Within 7 days", false, 2);

  const host = document.getElementById("grocery-view");
  if (!list.length) {
    host.innerHTML = emptyHTML({ iconName: "shopping-basket", title: "No groceries to show", text: st.search || activeFilterCount("grocery") ? "Nothing matches your search or filters." : "Log a grocery run and each item shows up here with when it'll run out.", action: "openBundleModal()", actionLabel: "Grocery run" });
    return;
  }

  if (st.view === "board") {
    const lanes = [
      ["out", "Run out", "bg-rose-50", "bg-rose-500"],
      ["soon", "Running low", "bg-sun-50", "bg-sun-500"],
      ["ok", "Stocked", "bg-mint-50", "bg-mint-500"],
    ];
    let i = 0;
    host.innerHTML = `<div class="board">${lanes
      .map(([k, title, bg, dot]) => {
        const items = list.filter((g) => groceryStock(g) === k);
        return `<div class="lane ${bg} ${items.length ? "" : "is-empty"}">
          <div class="lane-head"><span class="lane-title"><span class="lane-dot ${dot}"></span>${title}</span><span class="lane-count">${items.length}</span></div>
          ${items.length ? items.map((g) => groceryCard(g, i++)).join("") : `<p class="lane-empty">Nothing here</p>`}
        </div>`;
      })
      .join("")}</div>`;
    return;
  }

  let i = 0;
  host.innerHTML = `<div class="list">${headHTML(["Item", "Category", "Runs out", "Last price"])}${list.slice(0, st.limit).map((g) => groceryRow(g, i++)).join("")}</div>${
    list.length > st.limit ? `<button class="more-btn" onclick="showMore('grocery')">Show more</button>` : ""
  }`;
}

function groceryRunout(g) {
  if (!g.estDepletion) return "—";
  const n = daysBetweenToday(g.estDepletion);
  if (n < 0) return `${Math.abs(n)}d ago`;
  if (n === 0) return "Today";
  return `in ${n}d`;
}

function groceryRow(g, i) {
  const [txt, cls] = STOCK_TEXT[groceryStock(g)];
  return rowHTML(
    {
      icon: "shopping-basket",
      tone: "bg-mint-100 text-mint-700",
      title: g.name,
      subHTML: `<span class="tag ${cls} mr-1.5">${txt}</span>${esc(formatRelativeDate(g.lastBought))}`,
      cols: [esc(g.category || "—"), esc(groceryRunout(g))],
      amount: formatPHP(g.estPrice || g.initialPrice),
      meta: g.lastQuantity > 1 ? `× ${g.lastQuantity}` : "",
      onclick: `inspectGrocery('${jsArg(g.id)}')`,
    },
    i
  );
}

function groceryCard(g, i) {
  return `<button type="button" class="kcard anim-in" style="--i:${Math.min(i, 12)}" onclick="inspectGrocery('${jsArg(g.id)}')">
    <div class="kcard-top"><span class="kcard-title">${esc(g.name)}</span><span class="text-[13px] font-bold tabular">${formatPHP(g.estPrice || g.initialPrice)}</span></div>
    <div class="kcard-foot"><span class="text-[12px] text-slate-500 truncate">${esc(g.category || "")}</span><span class="text-[12px] font-semibold text-slate-600 whitespace-nowrap">${groceryRunout(g) === "—" ? "" : "Runs out " + groceryRunout(g)}</span></div>
  </button>`;
}

// =====================================================
// BILLS (kanban + list)
// =====================================================
function billLane(b) {
  if (b.status === "Paid") return "paid";
  const n = daysBetweenToday(b.dueDate);
  if (n < 0) return "overdue";
  if (n <= 7) return "soon";
  return "later";
}

// Credit payments you owe also show in Bills as reminders (they're entered once, in Credit)
function creditDuesForBills() {
  const st = VIEW.bills;
  if (st.filters.frequency !== "all") return [];
  return (appState.credits || [])
    .map((c) => ({ c, s: creditState(c) }))
    .filter(({ c, s }) => s.owe && !s.done && s.nextDue && (!st.search || `${c.title} ${c.party}`.toLowerCase().includes(st.search)))
    .sort((a, b) => String(a.s.nextDue).localeCompare(String(b.s.nextDue)));
}

function creditDueLane(s) {
  if (s.daysToDue < 0) return "overdue";
  if (s.daysToDue <= 7) return "soon";
  return "later";
}

function creditDueCard({ c, s }, i) {
  const lane = creditDueLane(s);
  return `<div class="kcard anim-in cursor-pointer" style="--i:${Math.min(i, 12)}" role="button" tabindex="0" onclick="inspectCredit('${jsArg(c.id)}')" onkeydown="if(event.key==='Enter'){inspectCredit('${jsArg(c.id)}')}">
    <div class="kcard-top"><span class="kcard-title">${esc(creditName(c))}</span><span class="tag tag-credit">${icon("landmark", "w-3 h-3")}Credit</span></div>
    <div class="kcard-amount">${formatPHP(s.nextAmount)}</div>
    <div class="kcard-foot">
      <span class="text-[12px] font-semibold ${lane === "overdue" ? "text-rose-600" : "text-slate-500"}">${dueText(s.nextDue)}${s.inst ? ` · ${s.paidUnits + 1}/${c.count}` : ""}</span>
      <button type="button" class="pressable h-8 px-3 rounded-full bg-forest-800 text-white text-[12px] font-bold" onclick="event.stopPropagation(); openCreditPayForm('${jsArg(c.id)}')">Pay</button>
    </div>
  </div>`;
}

function creditDueRow({ c, s }, i) {
  const lane = creditDueLane(s);
  return rowHTML(
    {
      icon: "landmark",
      tone: lane === "overdue" ? "bg-rose-100 text-rose-700" : "bg-indigo-100 text-indigo-700",
      title: creditName(c),
      sub: `Credit · ${s.inst ? `payment ${s.paidUnits + 1} of ${c.count} · ` : ""}${dueText(s.nextDue)}`,
      cols: [esc(c.party || "—"), esc(shortDate(s.nextDue))],
      amount: formatPHP(s.nextAmount),
      onclick: `inspectCredit('${jsArg(c.id)}')`,
    },
    i
  );
}

function renderBillsView() {
  const st = VIEW.bills;
  let list = [...(appState.bills || [])];
  if (st.filters.frequency !== "all") list = list.filter((b) => b.frequency === st.filters.frequency);
  if (st.search) list = list.filter((b) => (b.name || "").toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (b) => b.dueDate, amount: (b) => b.actual || b.budgeted, name: (b) => b.name, due: (b) => b.dueDate });
  const dues = creditDuesForBills();

  const all = appState.bills || [];
  const pending = all.filter((b) => b.status !== "Paid");
  document.getElementById("bills-stats").innerHTML =
    statHTML("Still to pay", formatPHP(sumBy(pending, (b) => b.budgeted)), `${pending.length} bill${pending.length === 1 ? "" : "s"}`, true, 0) +
    statHTML("Overdue", String(all.filter((b) => billLane(b) === "overdue").length), "Past due date", false, 1) +
    statHTML("Paid this cycle", formatPHP(sumBy(all.filter((b) => b.status === "Paid"), (b) => b.actual || b.budgeted)), `${all.filter((b) => b.status === "Paid").length} settled`, false, 2);

  const host = document.getElementById("bills-view");
  if (!list.length && !dues.length) {
    host.innerHTML = emptyHTML({ iconName: "calendar-clock", title: "No bills yet", text: st.search || activeFilterCount("bills") ? "No bills match your search or filters." : "Add power, water or internet once. Each time you pay, it moves to the next due date.", action: "openAddBillModal()", actionLabel: "New bill" });
    return;
  }
  const lanes = [
    ["overdue", "Overdue", "bg-rose-50", "bg-rose-500"],
    ["soon", "Due this week", "bg-sun-50", "bg-sun-500"],
    ["later", "Later", "bg-forest-50", "bg-forest-400"],
    ["paid", "Paid", "bg-mint-50", "bg-mint-500"],
  ];
  let i = 0;
  if (st.view === "board") {
    host.innerHTML = `<div class="board">${lanes
      .map(([k, title, bg, dot]) => {
        const items = list.filter((b) => billLane(b) === k);
        const credit = dues.filter((d) => k !== "paid" && creditDueLane(d.s) === k);
        const n = items.length + credit.length;
        const sum = sumBy(items, (b) => (k === "paid" ? b.actual || b.budgeted : b.budgeted)) + sumBy(credit, (d) => d.s.nextAmount);
        return `<div class="lane ${bg} ${n ? "" : "is-empty"}">
          <div class="lane-head"><span class="lane-title"><span class="lane-dot ${dot}"></span>${title}</span><span class="lane-count">${n}</span></div>
          ${n ? `<p class="lane-sum">${formatPHP(sum)}</p>` : ""}
          ${n ? items.map((b) => billCard(b, i++)).join("") + credit.map((d) => creditDueCard(d, i++)).join("") : `<p class="lane-empty">Nothing here</p>`}
        </div>`;
      })
      .join("")}</div>`;
  } else {
    host.innerHTML = lanes
      .map(([k, title]) => {
        const items = list.filter((b) => billLane(b) === k);
        const credit = dues.filter((d) => k !== "paid" && creditDueLane(d.s) === k);
        if (!items.length && !credit.length) return "";
        return `<div class="group-label"><span>${title}</span><span class="amount">${formatPHP(sumBy(items, (b) => b.actual || b.budgeted) + sumBy(credit, (d) => d.s.nextAmount))}</span></div>
          <div class="list">${items.map((b) => billRow(b, i++)).join("")}${credit.map((d) => creditDueRow(d, i++)).join("")}</div>`;
      })
      .join("");
  }
}

function billCard(b, i) {
  const lane = billLane(b);
  const paid = lane === "paid";
  return `<div class="kcard anim-in cursor-pointer" style="--i:${Math.min(i, 12)}" role="button" tabindex="0" onclick="inspectBill('${jsArg(b.id)}')">
    <div class="kcard-top"><span class="kcard-title">${esc(b.name)}</span><span class="tag tag-muted">${esc(b.frequency || "")}</span></div>
    <div class="kcard-amount">${formatPHP(paid ? b.actual || b.budgeted : b.budgeted)}</div>
    <div class="kcard-foot">
      <span class="text-[12px] font-semibold ${lane === "overdue" ? "text-rose-600" : "text-slate-500"}">${paid ? `Next due ${shortDate(b.dueDate)}` : dueText(b.dueDate)}</span>
      ${paid ? `<span class="tag tag-ok">${icon("check", "w-3 h-3")}Paid</span>` : `<button type="button" class="pressable h-8 px-3 rounded-full bg-forest-800 text-white text-[12px] font-bold" onclick="event.stopPropagation(); promptPayBill('${jsArg(b.id)}')">Pay</button>`}
    </div>
  </div>`;
}

function billRow(b, i) {
  const lane = billLane(b);
  return rowHTML(
    {
      icon: "calendar-clock",
      tone: lane === "overdue" ? "bg-rose-100 text-rose-700" : lane === "paid" ? "bg-mint-100 text-mint-700" : "bg-sky-100 text-sky-700",
      title: b.name,
      sub: `${b.frequency} · ${lane === "paid" ? "Next due " + shortDate(b.dueDate) : dueText(b.dueDate)}`,
      cols: [esc(walletLabel(b.paymentMethod)), esc(shortDate(b.dueDate))],
      amount: formatPHP(lane === "paid" ? b.actual || b.budgeted : b.budgeted),
      onclick: `inspectBill('${jsArg(b.id)}')`,
    },
    i
  );
}

// =====================================================
// TRANSPORT
// =====================================================
const MODE_ICON = { jeepney: "bus", bus: "bus-front", tricycle: "bike", motorcycle: "bike", taxi: "car-taxi-front", grab: "car", car: "car", fuel: "fuel", gas: "fuel", parking: "square-parking", train: "train-front", boat: "ship" };
function modeIcon(mode) {
  const k = (mode || "").toLowerCase();
  const hit = Object.keys(MODE_ICON).find((m) => k.includes(m));
  return hit ? MODE_ICON[hit] : "route";
}

function renderTransportView() {
  const st = VIEW.transport;
  let list = (appState.transportExpenses || []).filter((t) => inScope("transport", t.date));
  const scoped = list;
  if (st.filters.mode !== "all") list = list.filter((t) => t.mode === st.filters.mode);
  list = list.filter((t) => matchWallet(st.filters.wallet, t.method));
  if (st.search) list = list.filter((t) => `${t.route} ${t.mode} ${t.notes}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (t) => `${t.date} ${String(t.id).padStart(8, "0")}`, amount: (t) => t.amount, name: (t) => t.route });

  const modes = {};
  scoped.forEach((t) => (modes[t.mode] = (modes[t.mode] || 0) + 1));
  const top = Object.entries(modes).sort((a, b) => b[1] - a[1])[0];
  document.getElementById("transport-stats").innerHTML =
    statHTML(`Spent ${scopeText("transport")}`, formatPHP(sumBy(scoped, (t) => t.amount)), "Fares, fuel and tolls", true, 0) +
    statHTML("Trips", String(scoped.length), "Logged", false, 1) +
    statHTML("Most used", top ? esc(top[0]) : "—", top ? `${top[1]} trip${top[1] === 1 ? "" : "s"}` : "", false, 2);

  const row = (t, i) =>
    rowHTML(
      {
        icon: modeIcon(t.mode),
        tone: "bg-orange-100 text-orange-700",
        title: t.route || t.mode,
        sub: `${t.mode} · ${walletLabel(t.method)}`,
        cols: [esc(t.mode), esc(walletLabel(t.method))],
        amount: formatPHP(t.amount),
        onclick: `openTransportRecord('${jsArg(t.id)}')`,
      },
      i
    );
  document.getElementById("transport-view").innerHTML = list.length
    ? groupedListHTML("transport", list, { date: (t) => t.date, amount: (t) => t.amount, row, head: ["Route", "Mode", "Wallet", "Fare"] })
    : emptyHTML({ iconName: "bus", title: "No trips", text: st.search || activeFilterCount("transport") ? "No trips match your search or filters." : `No trips logged ${scopeText("transport")}.`, action: "openTransportModal()", actionLabel: "Log trip" });
}

function openTransportRecord(id) {
  const t = (appState.transportExpenses || []).find((x) => String(x.id) === String(id));
  if (!t) return;
  openRecordSheet({
    iconName: modeIcon(t.mode),
    tone: "bg-orange-100 text-orange-700",
    title: t.route || t.mode,
    subtitle: t.mode,
    amount: formatPHP(t.amount),
    fields: [["Date", dayLabel(t.date)], ["Wallet", walletLabel(t.method)], ...(t.notes ? [["Note", t.notes]] : [])],
    actions: [
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openTransportForm('${jsArg(t.id)}')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('transport', '${jsArg(t.id)}')` },
    ],
  });
}

// =====================================================
// PERSONAL
// =====================================================
function renderPersonalView() {
  const st = VIEW.personal;
  let list = (appState.personalExpenses || []).filter((p) => inScope("personal", p.date));
  const scoped = list;
  if (st.filters.person !== "all") list = list.filter((p) => p.person === st.filters.person);
  list = list.filter((p) => matchWallet(st.filters.wallet, p.method));
  if (st.search) list = list.filter((p) => `${p.item} ${p.person} ${p.notes}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (p) => `${p.date} ${String(p.id).padStart(8, "0")}`, amount: (p) => p.totalAmount, name: (p) => p.item });

  const people = {};
  scoped.forEach((p) => (people[p.person || "Household"] = (people[p.person || "Household"] || 0) + Number(p.totalAmount || 0)));
  const top = Object.entries(people).sort((a, b) => b[1] - a[1])[0];
  document.getElementById("personal-stats").innerHTML =
    statHTML(`Spent ${scopeText("personal")}`, formatPHP(sumBy(scoped, (p) => p.totalAmount)), `${scoped.length} item${scoped.length === 1 ? "" : "s"}`, true, 0) +
    statHTML("Top spender", top ? esc(top[0]) : "—", top ? formatPHP(top[1]) : "", false, 1) +
    statHTML("Biggest item", scoped.length ? formatPHP(Math.max(...scoped.map((p) => Number(p.totalAmount || 0)))) : "—", "", false, 2);

  const row = (p, i) =>
    rowHTML(
      {
        icon: "user-round",
        tone: "bg-pink-100 text-pink-700",
        title: p.item,
        sub: `${p.person || "Household"}${p.quantity > 1 ? ` · ${p.quantity}×` : ""} · ${walletLabel(p.method)}`,
        cols: [esc(p.person || "Household"), esc(walletLabel(p.method))],
        amount: formatPHP(p.totalAmount),
        onclick: `openPersonalRecord('${jsArg(p.id)}')`,
      },
      i
    );
  document.getElementById("personal-view").innerHTML = list.length
    ? groupedListHTML("personal", list, { date: (p) => p.date, amount: (p) => p.totalAmount, row, head: ["Item", "Person", "Wallet", "Amount"] })
    : emptyHTML({ iconName: "user-round", title: "No personal spending", text: st.search || activeFilterCount("personal") ? "Nothing matches your search or filters." : `Nothing logged ${scopeText("personal")}.`, action: "openPersonalModal()", actionLabel: "Log spending" });
}

function openPersonalRecord(id) {
  const p = (appState.personalExpenses || []).find((x) => String(x.id) === String(id));
  if (!p) return;
  openRecordSheet({
    iconName: "user-round",
    tone: "bg-pink-100 text-pink-700",
    title: p.item,
    subtitle: p.person || "Household",
    amount: formatPHP(p.totalAmount),
    fields: [["Date", dayLabel(p.date)], ["Quantity", `${p.quantity} × ${formatPHP(p.price)}`], ["Wallet", walletLabel(p.method)], ...(p.notes ? [["Note", p.notes]] : [])],
    actions: [
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openPersonalForm('${jsArg(p.id)}')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('personal', '${jsArg(p.id)}')` },
    ],
  });
}

// =====================================================
// CREDIT — loans, installments and money lent out
// =====================================================
const CREDIT_EVERY = { Weekly: "a week", "Every 2 weeks": "every 2 weeks", Monthly: "a month", Quarterly: "every 3 months", Yearly: "a year" };

function creditName(c) {
  return c.title || CREDIT_KIND_TEXT[c.kind]?.short || "Credit";
}

function longDate(dateStr) {
  const d = parseLocalDate(dateStr);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
}

function creditPlanText(c) {
  if (c.plan === "flexible") return `Any amount, anytime · ${formatPHP(c.total)}`;
  if (c.plan !== "installments") return `Pay back once · ${formatPHP(c.total)}`;
  return `${formatPHP(c.each)} ${CREDIT_EVERY[c.frequency] || c.frequency.toLowerCase()} × ${c.count}`;
}

/**
 * Progress ring. Installment plans get one segment per payment (paid = green,
 * the next one = yellow, or red when it's late); long plans and one-time
 * paybacks get a single arc. Segments fill in one after another on open.
 */
function creditRing(c, s, size = 64, big = false) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const segs = s.inst && c.count > 1 && c.count <= 60 ? c.count : 0;
  let arcs = "";
  if (segs) {
    const step = C / segs;
    const gap = Math.min(3.2, step * 0.28);
    const len = Math.max(0.6, step - gap);
    for (let i = 0; i < segs; i++) {
      const state = i < s.paidUnits ? "paid" : i === s.paidUnits && !s.done ? (s.overdue ? "late" : "next") : "todo";
      arcs += `<circle class="cr-seg is-${state}" cx="60" cy="60" r="${R}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-i * step).toFixed(2)}" style="--d:${Math.min(i, 40) * 22}ms"/>`;
    }
  } else {
    arcs = `<circle class="cr-track" cx="60" cy="60" r="${R}"/>`;
    if (s.pct > 0) arcs += `<circle class="cr-fill ${s.overdue ? "is-late" : ""}" cx="60" cy="60" r="${R}" stroke-dasharray="${(s.pct * C).toFixed(2)} ${C.toFixed(2)}"/>`;
  }
  let pct = Math.round(s.pct * 100);
  if (!s.done && pct >= 100) pct = 99;
  const label = s.done ? icon("check", big ? "w-7 h-7" : "w-5 h-5") : `${pct}<span class="cr-pct">%</span>`;
  return `<span class="cr-ring ${big ? "is-big" : ""} ${s.done ? "is-done" : ""}" style="width:${size}px;height:${size}px" role="img" aria-label="${s.done ? "Paid off" : `${pct}% paid${s.inst ? `, ${s.paidUnits} of ${c.count} payments` : ""}`}">
    <svg viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(-90 60 60)">${arcs}</g></svg>
    <span class="cr-center"><span class="cr-num">${label}</span>${big && s.inst && !s.done ? `<span class="cr-count">${s.paidUnits} of ${c.count}</span>` : ""}</span>
  </span>`;
}

function creditCard(c, s, i) {
  const kind = CREDIT_KIND_TEXT[c.kind] || CREDIT_KIND_TEXT.borrowed;
  const late = s.overdue;
  const progress = s.inst ? `${s.paidUnits} of ${c.count} ${s.owe ? "paid" : "collected"}` : `${formatPHP(s.paidAmount)} of ${formatPHP(s.total)}`;
  const foot = s.done
    ? `<span class="tag tag-ok">${icon("check", "w-3 h-3")}Paid off</span><span class="text-[12px] text-slate-500">${s.lastPaid ? `Last ${shortDate(s.lastPaid)}` : ""}</span>`
    : s.flex
    ? `<span class="min-w-0">
         <span class="block text-[11.5px] text-slate-500">${s.owe ? "Pay any amount" : "Collect any amount"}</span>
         <span class="block text-[14px] font-bold text-ink tabular truncate">${s.lastPaid ? `Last ${shortDate(s.lastPaid)}` : "Nothing yet"}${s.target ? ` <span class="font-semibold text-slate-500 text-[12px]">· aim ${esc(shortDate(s.target))}</span>` : ""}</span>
       </span>
       <button type="button" class="pressable cc-pay ${s.owe ? "" : "is-collect"}" onclick="event.stopPropagation(); openCreditPayForm('${jsArg(c.id)}')">${s.owe ? "Pay" : "Collect"}</button>`
    : `<span class="min-w-0">
         <span class="block text-[11.5px] text-slate-500">${s.owe ? "Next payment" : "Next collection"}</span>
         <span class="block text-[14px] font-bold text-ink tabular truncate">${formatPHP(s.nextAmount)} <span class="font-semibold ${late ? "text-rose-600" : "text-slate-500"} text-[12px]">· ${esc(dueText(s.nextDue))}</span></span>
       </span>
       <button type="button" class="pressable cc-pay ${s.owe ? "" : "is-collect"}" onclick="event.stopPropagation(); openCreditPayForm('${jsArg(c.id)}')">${s.owe ? "Pay" : "Collect"}</button>`;
  return `<div class="credit-card ${late ? "is-late" : ""} ${s.done ? "is-done" : ""} anim-in" style="--i:${Math.min(i, 12)}" role="button" tabindex="0"
      onclick="inspectCredit('${jsArg(c.id)}')" onkeydown="if(event.key==='Enter'){inspectCredit('${jsArg(c.id)}')}">
    <div class="flex items-center gap-3.5">
      ${creditRing(c, s, 64)}
      <div class="min-w-0 flex-1">
        <span class="cc-kind ${s.owe ? "" : "is-owed"}">${icon(kind.icon, "w-3 h-3")}${s.owe ? (c.kind === "financed" ? "Installment" : "I owe") : "Owed to me"}</span>
        <span class="block text-[15px] font-semibold text-ink leading-snug truncate mt-1">${esc(creditName(c))}</span>
        <span class="block text-[12px] text-slate-500 truncate">${esc(c.party || "—")} · ${esc(creditPlanText(c))}</span>
      </div>
    </div>
    <div class="cc-progress"><span>${progress}</span><span class="tabular">${s.done ? formatPHP(s.total) : `${formatPHP(s.remaining)} left`}</span></div>
    <div class="cc-foot">${foot}</div>
  </div>`;
}

function renderCreditView() {
  const st = VIEW.credit;
  const all = (appState.credits || []).map((c) => ({ c, s: creditState(c) }));
  const active = all.filter((x) => !x.s.done);
  const owe = active.filter((x) => x.s.owe);
  const owed = active.filter((x) => !x.s.owe);
  const ym = getCurrentMonthString();
  const dueMonth = sumBy(owe, (x) => creditDueByMonthEnd(x.c, x.s, ym));
  const people = new Set(owed.map((x) => (x.c.party || "").toLowerCase())).size;
  document.getElementById("credit-stats").innerHTML =
    statHTML("You still owe", formatPHP(sumBy(owe, (x) => x.s.remaining)), `${owe.length} active`, true, 0) +
    statHTML("Owed to you", formatPHP(sumBy(owed, (x) => x.s.remaining)), owed.length ? `${people} ${people === 1 ? "person" : "people"}` : "Nothing lent out", false, 1) +
    statHTML(`Due by end of ${monthLabel(ym, true).split(" ")[0]}`, formatPHP(dueMonth), "Your payments, late ones included", false, 2);

  let list = all;
  if (st.filters.type === "owe") list = list.filter((x) => x.s.owe);
  if (st.filters.type === "owed") list = list.filter((x) => !x.s.owe);
  if (st.search) list = list.filter((x) => `${x.c.title} ${x.c.party} ${x.c.notes}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (x) => x.s.nextDue || "9999", amount: (x) => x.s.remaining, name: (x) => creditName(x.c), due: (x) => (x.s.done ? "9999" : x.s.nextDue || "9998") });

  const host = document.getElementById("credit-view");
  if (!list.length) {
    host.innerHTML = emptyHTML({
      iconName: "landmark",
      title: all.length ? "Nothing matches" : "No credit yet",
      text: all.length ? "No loans or installments match your search or filters." : "Log money you borrowed or lent, or something you're paying in installments. Each payment fills its ring until it's paid off.",
      action: "openCreditForm()",
      actionLabel: "New credit",
    });
    return;
  }
  const groups = [
    ["Overdue", list.filter((x) => !x.s.done && x.s.overdue)],
    ["In progress", list.filter((x) => !x.s.done && !x.s.overdue)],
    ["Paid off", list.filter((x) => x.s.done)],
  ];
  let i = 0;
  host.innerHTML = groups
    .filter(([, items]) => items.length)
    .map(
      ([title, items]) => `<div class="group-label"><span>${title}</span><span class="amount">${title === "Paid off" ? `${items.length} done` : `${formatPHP(sumBy(items, (x) => x.s.remaining))} left`}</span></div>
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">${items.map((x) => creditCard(x.c, x.s, i++)).join("")}</div>`
    )
    .join("");
}

function inspectCredit(id) {
  const c = (appState.credits || []).find((x) => String(x.id) === String(id));
  if (!c) return;
  const s = creditState(c);
  const kind = CREDIT_KIND_TEXT[c.kind] || CREDIT_KIND_TEXT.borrowed;
  const extra = c.principal > 0 ? s.total + c.downPayment - c.principal : 0;
  const fields = [
    ["Type", kind.label],
    [kind.who, c.party || "—"],
    ["Plan", creditPlanText(c)],
    ...(s.inst ? [["Payments", `${s.paidUnits} of ${c.count} ${s.owe ? "paid" : "collected"}`]] : []),
    ...(!s.done && s.nextDue ? [["Next due", `${longDate(s.nextDue)} · ${dueText(s.nextDue)}`]] : []),
    ...(s.inst && s.lastDue ? [["Last payment due", longDate(s.lastDue)]] : []),
    ...(s.flex && s.target ? [["Aim to finish by", longDate(s.target)]] : []),
    ...(s.flex && s.payments.length ? [[s.owe ? "Payments made" : "Repayments", `${s.payments.length} · last ${longDate(s.lastPaid)}`]] : []),
    ...(c.principal > 0 ? [[c.kind === "financed" ? "Item price" : c.kind === "lent" ? "Lent" : "Borrowed", formatPHP(c.principal)]] : []),
    ...(c.downPayment > 0 ? [["Down payment", formatPHP(c.downPayment)]] : []),
    ...(extra > 0.005 ? [[s.owe ? "Interest & fees" : "Interest earned", formatPHP(extra)]] : []),
    ...(c.startDate ? [["Started", longDate(c.startDate)]] : []),
    ...(c.notes ? [["Note", c.notes]] : []),
  ];
  const moves = [...s.payments].reverse().map((p) => {
    const n = creditPaymentNumber(c, s, p.id);
    const label = s.inst ? (p.units === 1 ? `${s.owe ? "Payment" : "Repayment"} ${n} of ${c.count}` : p.units === 0 ? "Partial payment" : `Payments ${n - p.units + 1}–${n} of ${c.count}`) : s.owe ? "Payment" : "Repayment";
    return { e: p, title: label, sign: s.owe ? "−" : "+", cls: s.owe ? "" : "text-mint-600" };
  });
  if (s.start) moves.push({ e: s.start, title: c.kind === "borrowed" ? "Money borrowed" : c.kind === "lent" ? "Money lent" : "Down payment", sign: c.kind === "borrowed" ? "+" : "−", cls: c.kind === "borrowed" ? "text-mint-600" : "" });
  const movesHTML = moves.length
    ? `<div class="list mt-2">${moves
        .map((m) => `<button type="button" class="row" onclick="inspectExpense('${jsArg(m.e.id)}')">
            <span class="row-main"><span class="row-title block">${esc(m.title)}</span><span class="row-sub block">${esc(dayLabel(m.e.date))} · ${esc(walletLabel(m.e.method))}</span></span>
            <span class="row-amount ${m.cls}">${m.sign}${formatPHP(m.e.amount)}</span>
          </button>`)
        .join("")}</div>`
    : `<p class="text-[13px] text-slate-500 mt-2">No money has moved yet.</p>`;
  const body = `
    <div class="credit-hero">
      ${creditRing(c, s, 132, true)}
      <div class="min-w-0">
        <p class="text-[12.5px] font-semibold text-slate-500">${s.owe ? "Paid so far" : "Collected so far"}</p>
        <p class="font-display text-[28px] font-bold text-ink tabular leading-tight">${formatPHP(s.paidAmount)}</p>
        <p class="text-[13px] text-slate-500 mt-0.5">of ${formatPHP(s.total)}${s.done ? "" : ` · <b class="text-ink">${formatPHP(s.remaining)}</b> left`}</p>
        ${s.done ? `<span class="tag tag-ok mt-2.5">${icon("check", "w-3 h-3")}Paid off</span>` : s.flex ? `<span class="tag tag-muted mt-2.5">${icon("coins", "w-3 h-3")}Any amount, anytime</span>` : `<span class="tag ${s.overdue ? "tag-bad" : s.daysToDue <= 7 ? "tag-warn" : "tag-muted"} mt-2.5">${esc(dueText(s.nextDue))} · ${formatPHP(s.nextAmount)}</span>`}
      </div>
    </div>
    <dl class="detail-fields mt-4">${fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    <p class="text-[12.5px] font-semibold text-slate-500 mt-5">Money moved</p>
    ${movesHTML}
    ${s.prior ? `<p class="text-[12px] text-slate-500 mt-2">Plus ${s.prior} payment${s.prior === 1 ? "" : "s"} (${formatPHP(s.prior * c.each)}) made before you started tracking it here.</p>` : ""}
    ${!s.inst && s.priorAmount > 0 ? `<p class="text-[12px] text-slate-500 mt-2">Plus ${formatPHP(s.priorAmount)} ${s.owe ? "paid" : "collected"} before you started tracking it here.</p>` : ""}`;
  openRecordSheet({
    iconName: kind.icon,
    tone: s.overdue ? "bg-rose-100 text-rose-700" : "bg-indigo-100 text-indigo-700",
    title: creditName(c),
    subtitle: `${s.owe ? (c.kind === "financed" ? "Installment" : "I owe") : "Owed to me"} · ${c.party || ""}`,
    bodyHTML: body,
    actions: [
      ...(s.done ? [] : [{ label: s.owe ? "Pay" : "Collect", iconName: s.owe ? "check" : "hand-coins", style: "btn-primary", onclick: `closeSheets(); openCreditPayForm('${jsArg(c.id)}')` }]),
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openCreditForm('${jsArg(c.id)}')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `closeSheets(); openCreditDeleteChoice('${jsArg(c.id)}')` },
    ],
  });
}

// =====================================================
// PIGGERY
// =====================================================
function feedOutlook() {
  const daily = sumBy(appState.pigs || [], (p) => sumBy(p.scheduleRows || p.schedules || [], (s) => s.kg));
  const stock = typeof computeFeedStockKg === "function" ? computeFeedStockKg() : 0;
  const daysLeft = daily > 0 ? Math.floor(stock / daily) : 0;
  return { daily, stock, daysLeft };
}

function setPiggerySub(sub) {
  VIEW.piggery.sub = sub;
  document.querySelectorAll("[data-pig-sub]").forEach((b) => b.classList.toggle("is-on", b.dataset.pigSub === sub));
  ["overview", "pigs", "feeds"].forEach((s) => document.getElementById(`piggery-sub-${s}`)?.classList.toggle("hidden", s !== sub));
  const period = document.querySelector('[data-period="piggery"]');
  if (period) period.classList.toggle("invisible", sub !== "overview");
  renderView("piggery", { animate: true });
}

function renderPiggeryView() {
  const st = VIEW.piggery;
  const feed = feedOutlook();
  const monthRows = (appState.piggeryExpenses || []).filter((p) => inScope("piggery", p.date));
  const feedSpend = sumBy(monthRows.filter((p) => p.category === "Feeds (Lawog)"), (p) => p.amount);
  const runOut = feed.daily > 0 && feed.daysLeft > 0 ? parseLocalDate(getFutureDate(feed.daysLeft)).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  document.getElementById("piggery-stats").innerHTML =
    statHTML("Lawog in stock", `${feed.stock.toFixed(1)} kg`, feed.daily > 0 ? (feed.daysLeft > 0 ? `${feed.daysLeft} days left · ${runOut}` : "Restock now") : "Set rations to see days left", true, 0) +
    statHTML(`Spent ${scopeText("piggery")}`, formatPHP(sumBy(monthRows, (p) => p.amount)), `${formatPHP(feedSpend)} on feeds`, false, 1) +
    statHTML("Eats per day", `${feed.daily.toFixed(1)} kg`, `${(appState.pigs || []).length} pig${(appState.pigs || []).length === 1 ? "" : "s"}`, false, 2);

  if (st.sub === "pigs") return renderPigsSub();
  if (st.sub === "feeds") return renderFeedsSub();

  let list = monthRows;
  if (st.filters.category !== "all") list = list.filter((p) => p.category === st.filters.category);
  if (st.search) list = list.filter((p) => `${p.item} ${p.category} ${p.notes}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (p) => `${p.date} ${String(p.id).padStart(8, "0")}`, amount: (p) => p.amount, name: (p) => p.item });
  const row = (p, i) =>
    rowHTML(
      {
        icon: p.category === "Feeds (Lawog)" ? "wheat" : "package",
        tone: "bg-sun-100 text-sun-700",
        title: p.item || p.category,
        sub: `${p.category}${p.weightKg ? ` · ${p.weightKg} kg` : ""}`,
        cols: [esc(p.category), esc(walletLabel(p.method))],
        amount: formatPHP(p.amount),
        onclick: `openPiggeryRecord('${jsArg(p.id)}')`,
      },
      i
    );
  document.getElementById("piggery-view").innerHTML = list.length
    ? groupedListHTML("piggery", list, { date: (p) => p.date, amount: (p) => p.amount, row, head: ["Purchase", "Category", "Wallet", "Amount"] })
    : emptyHTML({ iconName: "wheat", title: "No piggery purchases", text: st.search || activeFilterCount("piggery") ? "Nothing matches your search or filters." : `No feeds, meds or supplies logged ${scopeText("piggery")}.`, action: "openPiggeryModal()", actionLabel: "Log purchase" });
}

function openPiggeryRecord(id) {
  const p = (appState.piggeryExpenses || []).find((x) => String(x.id) === String(id));
  if (!p) return;
  openRecordSheet({
    iconName: p.category === "Feeds (Lawog)" ? "wheat" : "package",
    tone: "bg-sun-100 text-sun-700",
    title: p.item || p.category,
    subtitle: p.category,
    amount: formatPHP(p.amount),
    fields: [["Date", dayLabel(p.date)], ...(p.weightKg ? [["Weight", `${p.weightKg} kg`]] : []), ["Wallet", walletLabel(p.method)], ...(p.notes ? [["Note", p.notes]] : [])],
    actions: [
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openPiggeryForm('${jsArg(p.id)}')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('piggery', '${jsArg(p.id)}')` },
    ],
  });
}

function pigAge(dob) {
  const d = parseLocalDate(dob);
  if (!d) return "Age unknown";
  const days = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
  if (days < 60) return `${days} days old`;
  const months = Math.floor(days / 30.44);
  return `${months} month${months === 1 ? "" : "s"} old`;
}

function renderPigsSub() {
  const host = document.getElementById("piggery-sub-pigs");
  const pigs = appState.pigs || [];
  const r = appState.piggeryRation || {};
  const hasRation = r.morningKg !== undefined;
  const rationCard = `
    <div class="card anim-in">
      <div class="card-head"><h3 class="card-title">Daily ration guide</h3><button class="btn-ghost -mr-2" onclick="openRationForm()">${icon("pencil", "w-4 h-4")}Edit</button></div>
      ${
        hasRation
          ? `<div class="grid grid-cols-3 gap-2 text-center">
              ${[["Morning", r.morningKg], ["Afternoon", r.afternoonKg], ["Snack", r.snackKg]].map(([l, v]) => `<div class="rounded-2xl bg-canvas py-3"><p class="text-[11.5px] text-slate-500">${l}</p><p class="font-display text-[18px] font-bold tabular">${Number(v || 0).toFixed(1)} kg</p></div>`).join("")}
            </div>
            ${r.snackDesc ? `<p class="text-[12.5px] text-slate-500 mt-3">Snack: ${esc(r.snackDesc)}</p>` : ""}`
          : `<p class="text-[13px] text-slate-500">Set how much each pig gets per meal.</p>`
      }
    </div>`;
  host.innerHTML = `
    <div class="space-y-4 mt-1">
      ${rationCard}
      <div class="flex items-center justify-between px-1"><h3 class="card-title">${pigs.length} pig${pigs.length === 1 ? "" : "s"}</h3><button class="btn-ghost -mr-2" onclick="openAddPigModal()">${icon("plus", "w-4 h-4")}Add pig</button></div>
      ${
        pigs.length
          ? `<div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">${pigs
              .map((p, i) => {
                const daily = sumBy(p.scheduleRows || p.schedules || [], (s) => s.kg);
                const meals = (p.scheduleRows || p.schedules || []).length;
                return `<button type="button" class="pig-card anim-in" style="--i:${i}" onclick="inspectPigDetail('${jsArg(p.id)}')">
                  <div class="flex items-center gap-3"><span class="pig-avatar">${icon("piggy-bank", "w-5 h-5")}</span>
                    <span class="min-w-0"><span class="block text-[15px] font-semibold text-ink truncate">${esc(p.name)}</span><span class="block text-[12px] text-slate-500">${pigAge(p.dob)}</span></span></div>
                  <div class="grid grid-cols-3 gap-2">
                    <div><p class="text-[11px] text-slate-500">Feed</p><p class="text-[12.5px] font-semibold truncate">${esc(p.feedType || "—")}</p></div>
                    <div><p class="text-[11px] text-slate-500">Per day</p><p class="text-[12.5px] font-semibold tabular">${daily.toFixed(1)} kg</p></div>
                    <div><p class="text-[11px] text-slate-500">Meals</p><p class="text-[12.5px] font-semibold">${meals}</p></div>
                  </div>
                </button>`;
              })
              .join("")}</div>`
          : emptyHTML({ iconName: "piggy-bank", title: "No pigs yet", text: "Add each pig with its feed and meal schedule. The app deducts what they eat from your lawog stock every day.", action: "openAddPigModal()", actionLabel: "Add pig" })
      }
    </div>`;
}

function renderFeedsSub() {
  const host = document.getElementById("piggery-sub-feeds");
  const map = {};
  (appState.piggeryExpenses || [])
    .filter((p) => p.category === "Feeds (Lawog)" && p.item)
    .forEach((p) => {
      const name = p.item.trim();
      if (!map[name]) map[name] = { name, bought: 0, spend: 0, last: "" };
      map[name].bought += Number(p.weightKg || 0);
      map[name].spend += Number(p.amount || 0);
      if ((p.date || "") > map[name].last) map[name].last = p.date;
    });
  const feeds = Object.values(map).map((f) => {
    const eaten = sumBy((appState.feedConsumptionLogs || []).filter((l) => (l.feedType || "").toLowerCase() === f.name.toLowerCase()), (l) => l.kg);
    const pigs = (appState.pigs || []).filter((p) => (p.feedType || "").toLowerCase() === f.name.toLowerCase());
    const daily = sumBy(pigs, (p) => sumBy(p.scheduleRows || p.schedules || [], (s) => s.kg));
    const left = Math.max(0, f.bought - eaten);
    return { ...f, eaten, left, pigs: pigs.length, daily, days: daily > 0 ? Math.floor(left / daily) : null };
  });
  feeds.sort((a, b) => a.left - b.left);
  host.innerHTML = `
    <div class="space-y-3 mt-1">
      <div class="flex items-center justify-between px-1"><h3 class="card-title">Feed stock</h3><button class="btn-ghost -mr-2" onclick="openPiggeryModal()">${icon("plus", "w-4 h-4")}Restock</button></div>
      ${
        feeds.length
          ? `<div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">${feeds
              .map((f, i) => {
                const pct = f.bought > 0 ? (f.left / f.bought) * 100 : 0;
                const low = f.days !== null ? f.days <= 3 : f.left <= 10;
                return `<button type="button" class="pig-card anim-in" style="--i:${i}" onclick="openFeedForm('${jsArg(f.name)}')">
                  <div class="flex items-start justify-between gap-2"><span class="text-[15px] font-semibold text-ink">${esc(f.name)}</span><span class="tag ${low ? "tag-bad" : "tag-ok"}">${f.days !== null ? `${f.days} days` : "Not in use"}</span></div>
                  <div><div class="flex items-baseline justify-between mb-1.5"><span class="font-display text-[22px] font-bold tabular">${f.left.toFixed(1)} kg</span><span class="text-[12px] text-slate-500">of ${f.bought.toFixed(0)} kg bought</span></div>
                  <div class="stock-bar"><span style="width:${pct}%; background:${low ? "#F43F5E" : "#1DBF72"}"></span></div></div>
                  <div class="flex justify-between text-[12px] text-slate-500"><span>${f.pigs} pig${f.pigs === 1 ? "" : "s"} · ${f.daily.toFixed(1)} kg/day</span><span>${formatPHP(f.spend)}</span></div>
                </button>`;
              })
              .join("")}</div>`
          : emptyHTML({ iconName: "wheat", title: "No feed bought yet", text: "Log a Feeds (Lawog) purchase with its weight to start tracking stock.", action: "openPiggeryModal()", actionLabel: "Log feed" })
      }
    </div>`;
}

// =====================================================
// Record detail sheet (shared)
// =====================================================
function openRecordSheet({ iconName, tone, title, subtitle, amount, fields = [], actions = [], extraHTML = "", note = "", bodyHTML = null }) {
  document.getElementById("record-sheet-head").innerHTML = `
    <div class="flex items-start gap-3">
      <span class="row-icon ${tone} w-12 h-12">${icon(iconName, "w-5 h-5")}</span>
      <div class="flex-1 min-w-0">
        <h3 id="record-sheet-title" class="sheet-title leading-tight">${esc(title)}</h3>
        ${subtitle ? `<p class="text-[13px] text-slate-500 mt-0.5">${esc(subtitle)}</p>` : ""}
      </div>
      <button onclick="closeSheets()" class="sheet-close" aria-label="Close">${icon("x", "w-4 h-4")}</button>
    </div>`;
  const body = document.getElementById("record-sheet-body");
  body.innerHTML = `
    ${bodyHTML !== null ? bodyHTML : `${amount ? `<p class="font-display text-[34px] font-bold text-ink tabular mb-4">${amount}</p>` : ""}
    ${fields.length ? `<dl class="detail-fields">${fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
    ${extraHTML}`}
    ${note ? `<p class="text-[12.5px] text-slate-500 mt-3">${note}</p>` : ""}
    ${actions.length ? `<div class="sheet-actions ${actions.length === 3 ? "is-three" : ""} mt-5">${actions.map((a) => `<button type="button" class="${a.style}" onclick="${a.onclick}">${icon(a.iconName, "w-4 h-4")}<span>${a.label}</span></button>`).join("")}</div>` : ""}`;
  body.parentElement.scrollTop = 0;
  openSheet("record-sheet");
}

// ---------- Detail sheets for groceries, bills, ledger entries and pigs ----------
function inspectGrocery(id) {
  const g = (appState.groceries || []).find((x) => String(x.id) === String(id));
  if (!g) return;
  const [txt] = STOCK_TEXT[groceryStock(g)];
  openRecordSheet({
    iconName: "shopping-basket",
    tone: "bg-mint-100 text-mint-700",
    title: g.name,
    subtitle: g.category,
    amount: formatPHP(g.estPrice || g.initialPrice),
    fields: [
      ["Last bought", g.lastBought ? `${dayLabel(g.lastBought)} (${formatRelativeDate(g.lastBought)})` : "—"],
      ["Quantity", String(g.lastQuantity || 1)],
      ["Runs out", g.estDepletion ? `${shortDate(g.estDepletion)} · ${txt}` : "—"],
      ["Paid from", walletLabel(g.paymentMethod)],
      ...(g.description ? [["Note", g.description]] : []),
    ],
    actions: [
      { label: "Buy again", iconName: "shopping-basket", style: "btn-primary", onclick: `closeSheets(); openGroceryRunForm(); setTimeout(() => { const n = document.querySelector('.rline-name'); n.value = '${jsArg(g.name)}'; receiptAutofill(n); }, 30)` },
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openGroceryItemForm('${jsArg(g.id)}')` },
      { label: "Remove", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('grocery', '${jsArg(g.id)}')` },
    ],
  });
}

function inspectBill(id) {
  const b = (appState.bills || []).find((x) => String(x.id) === String(id));
  if (!b) return;
  const lane = billLane(b);
  const paid = lane === "paid";
  openRecordSheet({
    iconName: "calendar-clock",
    tone: lane === "overdue" ? "bg-rose-100 text-rose-700" : paid ? "bg-mint-100 text-mint-700" : "bg-sky-100 text-sky-700",
    title: b.name,
    subtitle: `${b.frequency} bill`,
    amount: formatPHP(paid ? b.actual || b.budgeted : b.budgeted),
    fields: [
      ["Status", paid ? "Paid" : dueText(b.dueDate)],
      [paid ? "Next due" : "Due", shortDate(b.dueDate)],
      ["Budgeted", formatPHP(b.budgeted)],
      ...(b.actual ? [["Last paid", formatPHP(b.actual)]] : []),
      ...(b.paidAt ? [["Paid on", formatDateTime(b.paidAt)]] : []),
      ["Pays from", walletLabel(b.paymentMethod)],
    ],
    actions: [
      ...(paid ? [] : [{ label: "Pay", iconName: "check", style: "btn-primary", onclick: `closeSheets(); openPayBillForm('${jsArg(b.id)}')` }]),
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openBillForm('${jsArg(b.id)}')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `closeSheets(); openBillDeleteChoice('${jsArg(b.id)}')` },
    ],
  });
}


// ---------- Store-style receipt for a ledger entry ----------
const money2 = (v) => Number(v || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function barcodeStyle(seed) {
  // deterministic stripes from the record id, stretched to the full width
  let x = 0;
  for (const ch of String(seed)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  const widths = [];
  for (let i = 0; i < 48; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    widths.push(1 + ((x >>> 16) % 4));
  }
  const total = widths.reduce((a, w) => a + w, 0);
  let pos = 0;
  const stops = widths.map((w, i) => {
    const from = (pos / total) * 100;
    pos += w;
    return `${i % 2 ? "transparent" : "#0F241B"} ${from.toFixed(2)}% ${((pos / total) * 100).toFixed(2)}%`;
  });
  return `background: linear-gradient(90deg, ${stops.join(", ")})`;
}

function receiptData(e) {
  const ref = e.refType;
  const find = (list) => (list || []).find((x) => String(x.id) === String(e.refId));
  const wallet = walletLabel(e.method || e.payment_method);
  let header = "HOUSEHOLD EXPENSE", sub = catStyle(e.category).label, lines = [], totalLabel = "TOTAL", docLabel = "OR#";
  if (ref === "grocery-run" || (e.category === "Groceries" && !ref)) {
    header = (cleanRefTag(e.desc).replace(/\s*\(\d+ items?\)$/i, "") || "Grocery run").toUpperCase();
    sub = "Grocery run";
    lines = (e.items || []).map((it) => {
      const qty = Number(it.qty || it.quantity || 1);
      const amt = Number(it.price || 0);
      return { name: it.name, detail: qty > 1 ? `${qty} x ${money2(amt / qty)}` : "", amount: amt };
    });
  } else if (ref === "transport") {
    const t = find(appState.transportExpenses);
    header = "TRANSPORT FARE";
    sub = t ? t.mode : "Transport";
    lines = [{ name: t ? t.route || t.mode : e.desc, detail: t && /⇄/.test(t.route || "") ? "Round trip" : "", amount: e.amount }];
    docLabel = "TKT#";
  } else if (ref === "personal") {
    const p = find(appState.personalExpenses);
    header = "PERSONAL SPENDING";
    sub = p ? `For ${p.person || "Household"}` : "Personal";
    lines = [{ name: p ? p.item : e.desc, detail: p && p.quantity > 1 ? `${p.quantity} x ${money2(p.price)}` : p && p.category ? p.category : "", amount: e.amount }];
  } else if (ref === "piggery") {
    const p = find(appState.piggeryExpenses);
    header = "PIGGERY SUPPLY";
    sub = p ? p.category : "Piggery";
    lines = [{ name: p ? p.item : e.desc, detail: p && p.weightKg ? `${p.weightKg} kg @ ${money2(e.amount / p.weightKg)}/kg` : "", amount: e.amount }];
  } else if (ref === "bill") {
    const b = find(appState.bills);
    header = "OFFICIAL RECEIPT";
    sub = b ? b.name : cleanRefTag(e.desc);
    lines = [{ name: `${b ? b.name : "Bill"} payment`, detail: b ? `${b.frequency} bill` : "", amount: e.amount }];
  } else if (ref === "credit" || ref === "credit-start") {
    const c = find(appState.credits);
    const s = c ? creditState(c) : null;
    const name = c ? creditName(c) : cleanRefTag(e.desc);
    const party = c ? c.party : "";
    if (ref === "credit-start") {
      const kind = c ? c.kind : e.isInflow ? "borrowed" : "lent";
      header = kind === "borrowed" ? "LOAN RECEIVED" : kind === "lent" ? "CASH LOANED OUT" : "DOWN PAYMENT";
      sub = kind === "borrowed" ? `From ${party}` : kind === "lent" ? `To ${party}` : party;
      lines = [{ name, detail: c && c.plan === "installments" ? creditPlanText(c) : "", amount: e.amount }];
    } else {
      const n = c ? creditPaymentNumber(c, s, e.id) : null;
      const units = e.units;
      const which = s && s.inst && n ? (units === 1 ? `${n} of ${c.count}` : units > 1 ? `${n - units + 1}–${n} of ${c.count}` : "partial") : "";
      header = e.isInflow ? "ACKNOWLEDGMENT RECEIPT" : "PAYMENT RECEIPT";
      sub = e.isInflow ? `From ${party}` : party || "Credit";
      lines = [{ name, detail: which ? `${e.isInflow ? "Repayment" : "Payment"} ${which}` : "", amount: e.amount }];
    }
    if (e.isInflow) {
      totalLabel = "AMOUNT RECEIVED";
      docLabel = "AR#";
    }
  } else if (e.isInflow || ref === "money-in") {
    header = "ACKNOWLEDGMENT RECEIPT";
    sub = "Money in";
    lines = [{ name: cleanRefTag(e.desc).replace(/^Money in:\s*/i, "") || "Money in", detail: "", amount: e.amount }];
    totalLabel = "AMOUNT RECEIVED";
    docLabel = "AR#";
  } else {
    lines = [{ name: cleanRefTag(e.desc), detail: "", amount: e.amount }];
  }
  if (!lines.length) lines = [{ name: cleanRefTag(e.desc), detail: "", amount: e.amount }];
  return { header, sub, lines, totalLabel, docLabel, wallet };
}

function receiptHTML(e) {
  const r = receiptData(e);
  const d = parseLocalDate(e.date);
  const dateTxt = d ? `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}` : "";
  const time = e.time ? String(e.time).replace(/\u202f/g, " ") : "";
  const sum = sumBy(r.lines, (l) => l.amount);
  const count = r.lines.length;
  return `
    <div class="rc-tray">
      <div class="rc-paper">
        <div class="rc-center">
          <img src="assets/img/logo.svg" alt="" class="rc-logo" />
          <p class="rc-store">${esc(r.header)}</p>
          <p class="rc-dim">${esc(r.sub)}</p>
          <p class="rc-dim">HomeOps household ledger</p>
        </div>
        <div class="rc-rule"></div>
        <div class="rc-row"><span>${r.docLabel} ${String(e.id).padStart(6, "0")}</span><span>${dateTxt}</span></div>
        <div class="rc-row"><span>${esc(catStyle(e.isInflow ? "Cash Inflow" : e.category).label.toUpperCase())}</span><span>${esc(time)}</span></div>
        <div class="rc-rule"></div>
        ${r.lines
          .map(
            (l) => `<div class="rc-item">
              <div class="rc-row"><span class="rc-name">${esc(String(l.name || "").toUpperCase())}</span>${l.detail ? "" : `<span>${money2(l.amount)}</span>`}</div>
              ${l.detail ? `<div class="rc-row rc-detail"><span>${esc(l.detail)}</span><span>${money2(l.amount)}</span></div>` : ""}
            </div>`
          )
          .join("")}
        <div class="rc-rule"></div>
        ${count > 1 ? `<div class="rc-row"><span>${count} ITEMS</span><span></span></div><div class="rc-row"><span>SUBTOTAL</span><span>${money2(sum)}</span></div>` : ""}
        <div class="rc-row rc-total"><span>${r.totalLabel}</span><span>₱${money2(e.amount)}</span></div>
        <div class="rc-row"><span>${esc((r.wallet === "No wallet" ? "NOT LINKED TO A WALLET" : r.wallet).toUpperCase())}</span><span>${r.wallet === "No wallet" ? "" : money2(e.amount)}</span></div>
        <div class="rc-rule"></div>
        <div class="rc-barcode" style="${barcodeStyle(e.id + e.date)}" aria-hidden="true"></div>
        <p class="rc-center rc-dim mt-1">${String(e.id).padStart(12, "0")}</p>
        <p class="rc-center rc-thanks">THANK YOU!</p>
        <p class="rc-center rc-dim">Saved on this device</p>
      </div>
    </div>`;
}

const REF_TAB = { transport: ["transport", "Transport"], personal: ["personal", "Personal"], piggery: ["piggery", "Piggery"], bill: ["bills", "Bills"], "grocery-run": ["grocery", "Groceries"], "money-in": ["cashflow", "Wallets"], credit: ["credit", "Credit"], "credit-start": ["credit", "Credit"] };

function inspectExpense(id) {
  const e = getUnifiedExpensesList().find((x) => String(x.id) === String(id));
  if (!e) return;
  const cs = catStyle(e.isInflow ? "Cash Inflow" : e.category);
  const ref = e.refType;
  const exists = (list) => (list || []).some((x) => String(x.id) === String(e.refId));
  const actions = [];
  if (ref === "transport" && exists(appState.transportExpenses)) {
    actions.push({ label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openTransportForm('${jsArg(e.refId)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('transport', '${jsArg(e.refId)}')` });
  } else if (ref === "personal" && exists(appState.personalExpenses)) {
    actions.push({ label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openPersonalForm('${jsArg(e.refId)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('personal', '${jsArg(e.refId)}')` });
  } else if (ref === "piggery" && exists(appState.piggeryExpenses)) {
    actions.push({ label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openPiggeryForm('${jsArg(e.refId)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('piggery', '${jsArg(e.refId)}')` });
  } else if (ref === "bill") {
    if (exists(appState.bills)) actions.push({ label: "Open bill", iconName: "calendar-clock", style: "btn-secondary", onclick: `closeSheets(); inspectBill('${jsArg(e.refId)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('bill-payment', '${jsArg(e.id)}')` });
  } else if (ref === "grocery-run") {
    actions.push({ label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); editGroceryRun('${jsArg(e.id)}')` });
    actions.push({ label: "Delete run", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('grocery-run', '${jsArg(e.id)}')` });
  } else if (ref === "credit" || ref === "credit-start") {
    if (exists(appState.credits)) actions.push({ label: "Open credit", iconName: "landmark", style: "btn-secondary", onclick: `closeSheets(); inspectCredit('${jsArg(e.refId)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('${ref === "credit" ? "credit-payment" : "ledger"}', '${jsArg(e.id)}')` });
  } else if (ref === "money-in") {
    actions.push({ label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openMoneyInForm('${jsArg(e.id)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('money-in', '${jsArg(e.id)}')` });
  } else {
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('ledger', '${jsArg(e.id)}')` });
  }
  const from = REF_TAB[ref];
  openRecordSheet({
    iconName: cs.icon,
    tone: cs.tone,
    title: e.desc || cs.label,
    subtitle: `${dayLabel(e.date)}${from ? ` · from ${from[1]}` : ""}`,
    bodyHTML: receiptHTML(e),
    note: ref === "grocery-run" ? "Deleting the run removes its items from the ledger. Your grocery list keeps the items." : "",
    actions,
  });
}

function inspectPigDetail(id) {
  const p = (appState.pigs || []).find((x) => String(x.id) === String(id));
  if (!p) return;
  const sched = p.scheduleRows || p.schedules || [];
  const daily = sumBy(sched, (s) => s.kg);
  const feedBuys = (appState.piggeryExpenses || []).filter((x) => x.category === "Feeds (Lawog)" && (x.item || "").toLowerCase() === (p.feedType || "").toLowerCase());
  const kg = sumBy(feedBuys, (x) => x.weightKg);
  const perKg = kg > 0 ? sumBy(feedBuys, (x) => x.amount) / kg : 0;
  const mealsHTML = sched.length
    ? `<p class="text-[12.5px] font-semibold text-slate-500 mt-5 mb-2">Meals</p>
       <div class="grid grid-cols-2 gap-2">${sched
         .map((s, i) => `<div class="rounded-2xl bg-canvas px-3.5 py-2.5"><p class="text-[11.5px] text-slate-500">Meal ${i + 1} · ${esc(formatTimeAMPM(s.time))}</p><p class="font-display text-[16px] font-bold tabular">${Number(s.kg || 0).toFixed(2)} kg</p></div>`)
         .join("")}</div>`
    : "";
  openRecordSheet({
    iconName: "piggy-bank",
    tone: "bg-sun-100 text-sun-700",
    title: p.name,
    subtitle: pigAge(p.dob),
    fields: [
      ["Feed", p.feedType || "—"],
      ["Eats per day", `${daily.toFixed(2)} kg`],
      ...(perKg ? [["Feed cost per day", `${formatPHP(daily * perKg)} (at ${formatPHP(perKg)}/kg)`]] : []),
      ["Born", p.dob ? shortDate(p.dob) + ", " + parseLocalDate(p.dob).getFullYear() : "—"],
      ...(p.notes ? [["Note", p.notes]] : []),
    ],
    extraHTML: mealsHTML,
    actions: [
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openPigForm('${jsArg(p.id)}')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('pig', '${jsArg(p.id)}')` },
    ],
  });
}
