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
  Groceries: { icon: "shopping-basket", tone: "tone-groc", color: "groc", label: "Groceries" },
  "Utilities & Bills": { icon: "calendar-clock", tone: "tone-bill", color: "bill", label: "Bills" },
  Transportation: { icon: "bus", tone: "tone-tran", color: "tran", label: "Transport" },
  "Personal Use": { icon: "user-round", tone: "tone-pers", color: "pers", label: "Personal" },
  "Piggery & Feeds": { icon: "piggy-bank", tone: "tone-pig", color: "pig", label: "Piggery" },
  "Cash Inflow": { icon: "arrow-down-left", tone: "tone-pri", color: "pri", label: "Money in" },
  "Credit & Loans": { icon: "credit", tone: "tone-cred", color: "cred", label: "Credit" },
  "Transfer fees": { icon: "percent", tone: "tone-fee", color: "fee", label: "Transfer fees" },
};
function catStyle(cat) {
  return CATEGORY_STYLE[cat] || { icon: "receipt-text", tone: "tone-fee", color: "fee", label: cat || "Other" };
}

// ---------- per-screen view state ----------
const VIEW = {
  dashboard: { month: getCurrentMonthString() },
  expenses: { month: getCurrentMonthString(), today: false, search: "", filters: { category: "all", wallet: "all", flow: "all" }, sort: "recent", limit: 30 },
  cashflow: { month: getCurrentMonthString(), today: false, search: "", filters: { type: "all", wallet: "all" }, sort: "recent", limit: 30 },
  grocery: { month: getCurrentMonthString(), today: false, search: "", filters: { category: "all", stock: "all" }, sort: "runout", view: "list", limit: 30, allTime: true },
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
  const hosts = document.querySelectorAll(`[data-period="${tab}"]`);
  if (!hosts.length) return;
  const st = VIEW[tab];
  const isToday = !!st.today;
  const label = isToday ? "Today" : tab === "grocery" && st.allTime ? "All time" : monthLabel(st.month);
  const html = `
    <div class="period ${isToday ? "is-today" : ""}">
      <button type="button" onclick="shiftMonth('${tab}',-1)" aria-label="Previous month">${icon("chevron-left", "w-4 h-4")}</button>
      <label class="period-label">
        <span>${label}</span>
        <input type="month" value="${st.month || ""}" onchange="setMonth('${tab}', this.value)" aria-label="Pick a month" />
      </label>
      <button type="button" onclick="shiftMonth('${tab}',1)" aria-label="Next month">${icon("chevron-right", "w-4 h-4")}</button>
    </div>`;
  hosts.forEach((host) => (host.innerHTML = html));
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
  if (tab === "expenses") {
    // Categories are one tap away on the ledger
    const cat = st.filters.category;
    const names = defs.groups.find((g) => g.key === "category").options;
    chips.push(...names.map(([v, l]) => `<button type="button" class="chip is-choice ${v === cat ? "is-on" : ""}" aria-pressed="${v === cat}" onclick="setFilter('expenses','category','${jsArg(v)}')">${v === "all" ? "" : icon(catStyle(v).icon)}${esc(l)}</button>`));
  }
  if (st.today) chips.push(`<button class="chip" onclick="setTodayFilter('${tab}', false)">Today ${icon("x")}</button>`);
  (defs.groups || []).forEach((g) => {
    const val = st.filters[g.key];
    if (val && val !== "all" && !(tab === "expenses" && g.key === "category")) {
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

// r.action adds a small button at the end of the row: { label, onclick }
function rowHTML(r, i = 0) {
  const open = r.action
    ? `<div role="button" tabindex="0" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();this.click()}"`
    : `<button type="button"`;
  return `
    ${open} class="row anim-in" style="--i:${Math.min(i, 12)}" onclick="${r.onclick}">
      <span class="row-icon ${r.tone}">${icon(r.icon)}</span>
      <span class="row-main">
        <span class="row-title block">${esc(r.title)}</span>
        <span class="row-sub block">${r.subHTML || esc(r.sub || "")}</span>
      </span>
      ${(r.cols || []).map((c) => `<span class="row-col">${c}</span>`).join("")}
      <span class="row-end">
        <span class="row-amount block ${r.amountClass || ""}">${r.amount}</span>
        ${r.tag ? `<span class="tag ${r.tagClass}">${esc(r.tag)}</span>` : r.meta ? `<span class="row-meta block">${r.meta}</span>` : ""}
      </span>
      ${r.action ? `<button type="button" class="btn-mini" onclick="event.stopPropagation(); ${r.action.onclick}">${r.action.label}</button>` : ""}
    ${r.action ? "</div>" : "</button>"}`;
}

function headHTML(cols) {
  return `<div class="row-head"><span class="w-10 shrink-0"></span><span class="flex-1">${cols[0]}</span>${cols
    .slice(1, -1)
    .map((c) => `<span class="w-36 shrink-0">${c}</span>`)
    .join("")}<span class="text-right">${cols[cols.length - 1]}</span></div>`;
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

// prev: a screen with months; offers the month before when the current one is empty
function emptyHTML({ iconName, title, text, action, actionLabel, prev = "" }) {
  const st = prev && VIEW[prev];
  const back = st && !st.today && !st.allTime && !st.search && !activeFilterCount(prev) ? monthLabel(shiftYm(st.month, -1), true).split(" ")[0] : "";
  return `
    <div class="empty anim-in">
      <span class="empty-icon">${icon(iconName, "w-10 h-10")}</span>
      <p class="empty-title">${title}</p>
      <p class="empty-text">${text}</p>
      ${action ? `<button type="button" class="btn-primary mt-4" onclick="${action}">${icon("plus", "w-4 h-4")}<span>${actionLabel}</span></button>` : ""}
      ${back ? `<button type="button" class="link mt-4" onclick="shiftMonth('${prev}',-1)">See ${back}</button>` : ""}
    </div>`;
}

function statHTML(label, value, note = "", lead = false, i = 0) {
  return `<div class="stat anim-in ${lead ? "is-lead" : ""}" style="--i:${i}"><span class="stat-label">${label}</span><span class="stat-value">${String(value).replace(/^([^<]*₱[\d,]+)\.(\d\d)$/, (_, whole, c) => (c === "00" ? whole : `${whole}<span class="cents">.${c}</span>`))}</span>${note ? `<span class="stat-note">${note}</span>` : ""}</div>`;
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
  document.body.dataset.tab = tab; // the laptop's month stepper and the phone's dark Home bar follow this
  const title = document.getElementById("appbar-title");
  if (title) title.textContent = document.querySelector(`.nav-btn[data-tab="${tab}"] span`)?.textContent || "";
  syncThemeColor();
  updateBadges();
  if (VIEW[tab] && "month" in VIEW[tab]) renderPeriod(tab);
  if (document.querySelector(`[data-toolbar="${tab}"]`)) ensureToolbar(tab);
  try {
    fn(animate);
  } catch (err) {
    console.error(`Rendering ${tab} failed`, err);
  }
  if (!animate) {
    // re-renders while typing or after a save shouldn't replay entrances
    document.querySelectorAll(`#tab-${tab} .anim-in`).forEach((el) => el.classList.remove("anim-in"));
  }
  if (typeof lucide !== "undefined") lucide.createIcons();
}

// The phone's status bar takes the colour under it: dark on Home, silver elsewhere
function syncThemeColor() {
  const dark = document.body.dataset.tab === "dashboard" && window.matchMedia("(max-width: 767px)").matches;
  document.querySelector('meta[name="theme-color"]').content = dark ? "#111816" : "#d9dddb";
}
window.addEventListener("resize", () => {
  syncThemeColor();
  // A chart that had no room before may have it now
  if (currentTab === "dashboard" && [...document.querySelectorAll("#tab-dashboard .chart")].some((el) => el.offsetWidth && !el.childElementCount)) {
    clearTimeout(refreshCurrentView.timer);
    refreshCurrentView.timer = setTimeout(refreshCurrentView, 150);
  }
});

function refreshCurrentView() {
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

/** A big amount with its cents set small, or left out when there are none. */
function bigMoney(v, currency = "PHP") {
  const [whole, cents] = formatMoney(v, currency).split(".");
  return cents && cents !== "00" ? `${whole}<span class="cents">.${cents}</span>` : whole;
}
/** Whole pesos, for headlines and tight spots */
const roundMoney = (v) => formatMoney(Math.round(v)).split(".")[0];

/** Unpaid bills, credit payments and collections that are late or due within 7 days. */
function dueSoon() {
  const bills = (appState.bills || []).filter((b) => b.status !== "Paid" && daysBetweenToday(b.dueDate) <= 7);
  const credits = (appState.credits || []).map((c) => ({ c, s: creditState(c) })).filter(({ s }) => !s.done && s.daysToDue !== null && s.daysToDue <= 7);
  return { bills, credits };
}

// Red counts beside Bills and Credit, in the sidebar and the More sheet
function updateBadges() {
  const due = dueSoon();
  document.querySelectorAll("[data-badge]").forEach((el) => {
    const n = el.dataset.badge === "bills" ? due.bills.length : due.credits.length;
    el.textContent = n || "";
    el.classList.toggle("hidden", !n);
    el.setAttribute("aria-label", `${n} due this week`);
  });
}

const BILL_ICONS = [
  [/electric|power|meralco|kuryente|energy|coop/, "zap"],
  [/water|tubig|maynilad/, "droplets"],
  [/internet|wifi|wi-fi|fiber|fibr|pldt|converge|broadband/, "wifi"],
  [/netflix|cable|tv|cignal|disney|stream|youtube/, "tv"],
  [/gas|lpg/, "flame"],
  [/insur|philhealth|sss|pag-?ibig|hmo/, "shield"],
  [/rent|house|home|condo|dorm/, "house"],
  [/phone|mobile|load|postpaid|globe|smart|dito/, "smartphone"],
  [/school|tuition/, "graduation-cap"],
];
function billIcon(name) {
  const hit = BILL_ICONS.find(([re]) => re.test(String(name || "").toLowerCase()));
  return hit ? hit[1] : "calendar-clock";
}

function shortDue(n) {
  if (n < 0) return `${-n} day${n === -1 ? "" : "s"} late`;
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  return `${n} days`;
}

const dueDay = (d) => dayLabel(d).replace(/^(Today|Yesterday|Tomorrow)$/, (w) => w.toLowerCase());

function renderHome(animate = false) {
  const ym = VIEW.dashboard.month;
  const isCurrent = ym === getCurrentMonthString();
  const now = new Date();
  const spendRows = monthSpending(ym);
  const spent = sumBy(spendRows, (e) => e.amount);
  const inRows = getUnifiedExpensesList().filter((e) => e.isInflow && (e.date || "").startsWith(ym));
  const moneyIn = sumBy(inRows, (e) => e.amount);
  const budget = Number(appState.monthlyPool || 0);
  const left = budget - spent;
  const [y, m] = ym.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const today = isCurrent ? now.getDate() : ym < getCurrentMonthString() ? daysInMonth : 0;
  const daysLeft = isCurrent ? daysInMonth - now.getDate() + 1 : 0;
  const perDay = daysLeft > 0 && left > 0 ? left / daysLeft : 0;
  const over = budget > 0 && left < 0;
  const monthName = monthLabel(ym, true).split(" ")[0];

  // Headline: the money first, then what needs doing
  const due = dueSoon();
  const owed = due.credits.filter(({ s }) => s.owe);
  const late = due.bills.filter((b) => daysBetweenToday(b.dueDate) < 0).length + owed.filter(({ s }) => s.daysToDue < 0).length;
  const dueCount = due.bills.length + owed.length;
  const noun = owed.length ? "payment" : "bill";
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const second = !isCurrent
    ? `${monthName} ${y}.`
    : late
    ? `${plural(late, noun)} overdue.`
    : dueCount
    ? `${plural(dueCount, noun)} due this week.`
    : "Nothing due this week.";
  const first = budget <= 0 ? `${roundMoney(spent)} spent.` : over ? `${roundMoney(-left)} over.` : `${roundMoney(left)} left.`;
  const nextBill = [...due.bills].sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0];

  // Running total against an even pace
  const byDay = {};
  spendRows.forEach((e) => {
    const d = Number((e.date || "").slice(8, 10));
    byDay[d] = (byDay[d] || 0) + e.amount;
  });
  const short = monthLabel(ym).split(" ")[0];
  let run = 0;
  const pace = Array.from({ length: daysInMonth }, (_, i) => {
    const d = i + 1;
    run += byDay[d] || 0;
    return { day: `${short} ${d}`, you: d <= today ? round2(run) : null, pace: Math.round((budget / daysInMonth) * d) };
  });
  const paceNow = budget > 0 && today ? (budget / daysInMonth) * today : 0;
  const paceTitle = budget <= 0 ? "Spending this month" : spent <= paceNow ? "Under your budget pace" : "Ahead of your budget pace";
  const legend = `<div class="leg"><span><i class="leg-you"></i>Your spending</span>${budget > 0 ? `<span><i class="leg-pace"></i>Budget pace</span>` : ""}</div>`;
  const pct = budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;

  const hero = document.getElementById("home-hero");
  if (!hero) return;
  hero.innerHTML = `
    <div class="hero on-hero">
      <div class="hero-main">
        <div class="hero-top"><p class="hero-date">${isCurrent ? now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) : monthLabel(ym, true)}</p><div class="md:hidden" data-period="dashboard"></div></div>
        <h2 class="hero-line"><span class="${over ? "is-over" : "is-left"}">${first}</span> <span>${second}</span></h2>
        ${
          budget > 0
            ? `<div class="hero-meter">
                <div class="meter ${over ? "is-over" : ""}" role="img" aria-label="${Math.round(pct)}% of the budget spent"><span style="width:${pct}%"></span>${isCurrent ? `<b style="left:${(today / daysInMonth) * 100}%"></b>` : ""}</div>
                <div class="hero-meter-text"><span>${roundMoney(spent)} spent</span><span>${roundMoney(budget)} budget</span></div>
                ${perDay ? `<p class="hero-perday"><b>${roundMoney(perDay)} a day</b> for ${daysLeft === 1 ? "today" : `${daysLeft} more days`}</p>` : ""}
              </div>`
            : ""
        }
        <div class="hero-actions">
          <button type="button" class="btn-primary" onclick="openAddSheet()">${icon("plus", "w-5 h-5")}<span>Add record</span></button>
          ${budget <= 0 ? `<button type="button" class="btn-hero" onclick="openBudgetForm()">Set a monthly budget</button>` : nextBill && isCurrent ? `<button type="button" class="btn-hero" onclick="openPayBillForm('${jsArg(nextBill.id)}')"><span class="truncate">Pay ${esc(nextBill.name)}</span></button>` : `<button type="button" class="btn-hero" onclick="switchTab('expenses')">Open ledger</button>`}
        </div>
      </div>
      <div class="hero-chart"><div class="hero-chart-head"><h3>${paceTitle}</h3>${legend}</div><div id="chart-pace-hero" class="chart" role="img" aria-label="${paceTitle}: ${roundMoney(spent)} spent${budget > 0 ? ` of ${roundMoney(budget)}` : ""}"></div></div>
    </div>`;

  // Wallet total, in pesos
  const accounts = appState.accounts || [];
  const total = sumBy(accounts, walletInPHP);
  const hasUSD = accounts.some((a) => currencyOf(a) === "USD");
  const biggestIn = [...inRows].sort((a, b) => b.amount - a.amount)[0];
  const inNote = biggestIn ? (biggestIn.fxCurrency ? `${formatMoney(biggestIn.fxAmount, biggestIn.fxCurrency)} into ${biggestIn.method}` : `${plural(inRows.length, "deposit")}`) : `Nothing yet in ${monthName}`;
  const box = (label, value, note, onclick, good) => `<button type="button" class="hstat" onclick="${onclick}"><span class="hstat-label">${label}</span><span class="hstat-value">${value}</span><span class="hstat-note ${good ? "is-good" : ""}">${note}</span></button>`;
  document.getElementById("home-stats").innerHTML =
    box("Spent", bigMoney(spent), budget > 0 ? `of ${roundMoney(budget)} budget` : plural(spendRows.length, "record"), "switchTab('expenses')") +
    (isCurrent && budget > 0
      ? box("Safe to spend a day", roundMoney(perDay), perDay ? `for ${plural(daysLeft, "more day")}` : "The budget is used up", "openBudgetForm()", !!perDay)
      : box("Records", String(spendRows.length), `in ${monthName}`, "switchTab('expenses')")) +
    box("Money in", bigMoney(moneyIn), esc(inNote), "switchTab('expenses')") +
    box("All wallets", bigMoney(total), hasUSD ? `at ${rateText(rateFor("USD"))} a dollar` : accounts.length ? plural(accounts.length, "wallet") : "Add your first wallet", "switchTab('cashflow')");

  // Needs action
  const up = [];
  const act = (o) => up.push({ n: o.n, html: rowHTML({ ...o, tag: o.tag || shortDue(o.n), tagClass: o.n < 0 ? "tag-bad" : o.n <= 2 ? "tag-warn" : "tag-muted" }) });
  due.bills.forEach((b) => act({ n: daysBetweenToday(b.dueDate), icon: billIcon(b.name), tone: "tone-bill", title: b.name, sub: `Due ${dueDay(b.dueDate)}`, amount: bigMoney(b.budgeted), onclick: `inspectBill('${jsArg(b.id)}')` }));
  due.credits.forEach(({ c, s }) =>
    act({ n: s.daysToDue, icon: s.owe ? "credit" : "hand-coins", tone: "tone-cred", title: s.owe ? creditName(c) : `Collect from ${c.party}`, sub: s.inst ? `${s.owe ? "Payment" : "Repayment"} ${s.paidUnits + 1} of ${c.count}` : `Due ${dueDay(s.nextDue)}`, amount: bigMoney(s.nextAmount), onclick: `inspectCredit('${jsArg(c.id)}')` })
  );
  (appState.groceries || []).forEach((g) => {
    if (!g.estDepletion) return;
    const n = daysBetweenToday(g.estDepletion);
    if (n <= 3) act({ n, icon: "shopping-basket", tone: "tone-groc", title: g.name, sub: n < 0 ? "Probably ran out" : n === 0 ? "Runs out today" : `Runs out in about ${plural(n, "day")}`, amount: bigMoney(g.estPrice || g.initialPrice), tag: "Restock", onclick: `inspectGrocery('${jsArg(g.id)}')` });
  });
  const feed = feedOutlook();
  if (trackerOn("piggery") && feed.daily > 0 && feed.daysLeft <= 7) {
    act({ n: feed.daysLeft, icon: "wheat", tone: "tone-pig", title: "Lawog stock", sub: feed.daysLeft <= 0 ? "Out of feed" : `About ${plural(feed.daysLeft, "day")} left`, amount: `${feed.stock.toFixed(1)} kg`, tag: "Restock", onclick: "switchTab('piggery'); setPiggerySub('feeds')" });
  }
  up.sort((a, b) => a.n - b.n);
  const calm = (iconName, title, text) => `<div class="card-calm"><span class="calm-icon">${icon(iconName, "w-6 h-6")}</span><div><p class="calm-title">${title}</p><p class="calm-text">${text}</p></div></div>`;
  document.getElementById("home-upcoming").innerHTML = `
    <div class="card-head"><h3 class="card-title is-big">Needs action</h3>${up.length ? `<span class="tag tag-warn">${up.length} this week</span>` : ""}</div>
    ${up.length ? `<div class="rows">${up.slice(0, 7).map((u) => u.html).join("")}</div>${up.length > 7 ? `<button type="button" class="link mt-3" onclick="switchTab('bills')">${up.length - 7} more</button>` : ""}` : calm("circle-check", "All clear", "No bills, payments, collections or restocks this week.")}`;

  // Wallets
  document.getElementById("home-wallets").innerHTML = `
    <div class="card-head"><h3 class="card-title">Wallets</h3><button type="button" class="link" onclick="switchTab('cashflow')">Open wallets</button></div>
    ${accounts.length ? `<div class="rows">${walletEntries().map((w) => rowHTML(w)).join("")}</div>` : `${calm("wallet", "No wallets yet", "Add cash, a bank or Wise, and linked records keep its balance right.")}<button type="button" class="btn-secondary w-full mt-4" onclick="openWalletForm()">${icon("plus", "w-4 h-4")}<span>Add a wallet</span></button>`}`;

  // Pace, for phones (the laptop has it in the dark panel)
  document.getElementById("home-pace").innerHTML = `
    <div class="card-head"><h3 class="card-title">${paceTitle}</h3></div>
    <div id="chart-pace" class="chart is-short" role="img" aria-label="${paceTitle}"></div>${legend}`;

  // Daily spending: the last 14 days up to today, or to the month's end
  const lastDay = isCurrent ? getTodayString() : `${ym}-${String(daysInMonth).padStart(2, "0")}`;
  const end = parseLocalDate(lastDay);
  const days = Array.from({ length: 14 }, (_, k) => {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 13 + k);
    const ds = formatLocalDate(d);
    return { ds, day: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }), spent: 0 };
  });
  const dayMap = Object.fromEntries(days.map((d) => [d.ds, d]));
  getUnifiedExpensesList().forEach((e) => {
    const d = !e.isInflow && dayMap[(e.date || "").slice(0, 10)];
    if (d) d.spent = round2(d.spent + e.amount);
  });
  const top = days.reduce((a, b) => (b.spent > a.spent ? b : a), days[0]);
  document.getElementById("home-week").innerHTML = `
    <div class="card-head"><h3 class="card-title">Daily spending</h3>${top.spent ? `<span class="card-note">Highest: ${roundMoney(top.spent)} on ${top.day}</span>` : ""}</div>
    ${top.spent ? `<div id="chart-daily" class="chart" role="img" aria-label="Spending per day for 14 days. Highest ${roundMoney(top.spent)} on ${top.day}"></div>` : calm("activity", "No spending in these two weeks", "Each day's total shows here as you add records.")}`;

  // Where it went
  const byCat = {};
  spendRows.forEach((e) => (byCat[e.category || "Other"] = (byCat[e.category || "Other"] || 0) + e.amount));
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const share = (v) => {
    const p = (v / spent) * 100;
    return p < 1 ? "<1%" : `${Math.round(p)}%`;
  };
  document.getElementById("home-cats").innerHTML = `
    <div class="card-head"><h3 class="card-title">Where it went</h3><button type="button" class="link" onclick="switchTab('expenses')">Open ledger</button></div>
    ${
      cats.length
        ? `<div class="share"><div class="share-ring"><div id="chart-share" class="chart" aria-hidden="true"></div><div class="share-mid"><span>Spent</span><b>${roundMoney(spent)}</b></div></div>
           <div class="share-list">${cats.map(([c, v]) => `<button type="button" class="share-row" onclick="openCategory('${jsArg(c)}')"><i style="background:var(--${catStyle(c).color})"></i><span>${esc(catStyle(c).label)}</span><b>${roundMoney(v)}</b><em>${share(v)}</em></button>`).join("")}</div></div>`
        : calm("receipt-text", `Nothing spent ${isCurrent ? "yet" : `in ${monthName}`}`, "Your categories show here with their share of the month.")
    }`;

  // Recent records
  const recent = getUnifiedExpensesList()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || Number(b.id || 0) - Number(a.id || 0))
    .slice(0, 6);
  document.getElementById("home-recent").innerHTML = `
    <div class="card-head"><h3 class="card-title">Latest records</h3><button type="button" class="link" onclick="switchTab('expenses')">See all</button></div>
    ${recent.length ? `<div class="rows is-split">${recent.map((e, i) => ledgerRow(e, i, { withDay: true })).join("")}</div>` : calm("receipt-text", "No records yet", "Tap Add record to log your first one.")}`;

  renderPeriod("dashboard");
  paceChart("chart-pace-hero", pace, { dark: true, hasPace: budget > 0, animate });
  paceChart("chart-pace", pace, { hasPace: budget > 0, animate });
  if (top.spent) dailyChart("chart-daily", days.map(({ day, spent: s }) => ({ day, spent: s })), animate);
  if (cats.length) shareChart("chart-share", cats.map(([c, v], i) => ({ id: `c${i}`, label: catStyle(c).label, color: catStyle(c).color, value: round2(v) })), animate);
}

// From the ring on Home: the ledger, narrowed to one category and the same month
function openCategory(cat) {
  Object.assign(VIEW.expenses, { month: VIEW.dashboard.month, today: false, limit: 30 });
  VIEW.expenses.filters.category = cat;
  switchTab("expenses");
}

// Stored wallet types are kept as-is; this is how they read on screen
const WALLET_TYPE_LABELS = { "e-wallet": "E-wallet", "physical wallet": "Cash", "bank account": "Bank", "emergency stash": "Savings jar", wise: "Wise" };
function walletTypeLabel(type) {
  return WALLET_TYPE_LABELS[String(type || "").trim().toLowerCase()] || type || "Wallet";
}
function walletIcon(a) {
  const t = (a.type || "").toLowerCase();
  if (t === "wise") return currencyOf(a) === "USD" ? "dollar" : "peso";
  if (t.includes("e-wallet")) return "smartphone";
  if (t.includes("bank")) return "landmark";
  if (t.includes("stash")) return "jar";
  if (t.includes("cash") || t.includes("physical")) return "banknote";
  return "wallet";
}

/** Wallets as rows, with each Wise account's currencies gathered into one. */
function walletEntries({ groups = true } = {}) {
  const out = [];
  const seen = new Set();
  (appState.accounts || []).forEach((a) => {
    if (a.group) {
      if (seen.has(a.group) || !groups) return;
      seen.add(a.group);
      const rows = walletGroup(a.group);
      out.push({ icon: "globe", tone: "tone-bill", title: a.group, sub: rows.map((r) => formatMoney(r.balance, currencyOf(r))).join(" + "), amount: bigMoney(sumBy(rows, walletInPHP)), onclick: `openWiseSheet('${jsArg(a.group)}')` });
    } else out.push({ icon: walletIcon(a), tone: "tone-pri", title: a.name, sub: walletTypeLabel(a.type), amount: bigMoney(walletInPHP(a)), onclick: `openWalletSheet('${jsArg(a.id)}')` });
  });
  return out;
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
      sub: `${e.fxAmount ? `${formatMoney(e.fxAmount, e.fxCurrency)} · ` : ""}${walletLabel(e.method || e.payment_method)}`,
      cols: [esc(cs.label), esc(walletLabel(e.method || e.payment_method))],
      amount: `${e.isInflow ? "+" : "−"}${formatPHP(e.amount)}`,
      amountClass: e.isInflow ? "is-good" : "",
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
    statHTML(`Spent ${scopeText("expenses")}`, bigMoney(out), `${scoped.filter((e) => !e.isInflow).length} records`, true, 0) +
    statHTML("Money in", formatPHP(inn), "Deposits and income", false, 1) +
    statHTML("Net", `${inn - out >= 0 ? "+" : "−"}${formatPHP(Math.abs(inn - out))}`, inn - out >= 0 ? "You're ahead" : "More out than in", false, 2);

  document.getElementById("expenses-view").innerHTML = list.length
    ? groupedListHTML("expenses", list, { date: (e) => e.date, amount: (e) => (e.isInflow ? 0 : e.amount), row: ledgerRow, head: ["Description", "Category", "Wallet", "Amount"] })
    : emptyHTML({ iconName: "receipt-text", title: "Nothing here yet", text: st.search || activeFilterCount("expenses") ? "No records match your search or filters." : `No records ${scopeText("expenses")}. Tap + to log one.`, action: "openAddSheet()", actionLabel: "Add record", prev: "expenses" });
}

// =====================================================
// WALLETS
// =====================================================
function wiseCardHTML(group) {
  const rows = walletGroup(group);
  return `<div class="wise on-hero">
    <button type="button" class="wise-head" onclick="openWiseSheet('${jsArg(group)}')">
      <span class="wise-icon">${icon("globe", "w-5 h-5")}</span><span class="wise-name">${esc(group)}</span><span class="wise-total">${bigMoney(sumBy(rows, walletInPHP))}</span>
    </button>
    ${rows
      .map((r) => {
        const cur = currencyOf(r);
        return `<button type="button" class="wise-row" onclick="openWalletSheet('${jsArg(r.id)}')"><span class="wise-cur">${icon(CURRENCIES[cur].icon, "w-5 h-5")}</span><span class="wise-text"><b>${CURRENCIES[cur].name}</b>${cur !== "PHP" ? `<span>about ${roundMoney(walletInPHP(r))}</span>` : ""}</span><span class="wise-bal">${formatMoney(r.balance, cur)}</span></button>`;
      })
      .join("")}
    <div class="wise-actions">
      <button type="button" class="btn-hero" onclick="openMoneyInForm({ wallet: '${jsArg((rows.find((r) => currencyOf(r) === "USD") || rows[0]).name)}' })">${icon("arrow-down-left", "w-4 h-4")}<span>Add</span></button>
      <button type="button" class="btn-hero" onclick="openConvertForm()">${icon("repeat", "w-4 h-4")}<span>Convert</span></button>
      <button type="button" class="btn-hero" onclick="openTransferForm({ fromName: '${jsArg((rows.find((r) => currencyOf(r) === "PHP") || rows[0]).name)}' })">${icon("arrow-left-right", "w-4 h-4")}<span>Move</span></button>
    </div>
  </div>`;
}

/** A wallet called Wise that was saved as a plain peso wallet, before Wise wallets could hold dollars. */
function plainWise() {
  return (appState.accounts || []).find((a) => !a.group && currencyOf(a) === "PHP" && /\bwise\b/i.test(a.name)) || null;
}
function plainWiseHTML(a) {
  return `<div class="wise on-hero">
    <button type="button" class="wise-head" onclick="openWalletSheet('${jsArg(a.id)}')">
      <span class="wise-icon">${icon("globe", "w-5 h-5")}</span><span class="wise-name">${esc(a.name)}</span><span class="wise-total">${bigMoney(a.balance)}</span>
    </button>
    <button type="button" class="wise-row" onclick="openWalletForm('${jsArg(a.id)}', { wise: true })"><span class="wise-cur">${icon("dollar", "w-5 h-5")}</span><span class="wise-text"><b>US dollar</b><span>Not set up yet</span></span></button>
    <button type="button" class="btn-primary w-full mt-3" onclick="openWalletForm('${jsArg(a.id)}', { wise: true })">${icon("plus", "w-5 h-5")}<span>Add dollars and today's rate</span></button>
  </div>`;
}

function renderWalletsView() {
  const st = VIEW.cashflow;
  const accounts = appState.accounts || [];
  const total = sumBy(accounts, walletInPHP);
  const groups = [...new Set(accounts.filter((a) => a.group).map((a) => a.group))];
  const plain = plainWise();
  const others = walletEntries({ groups: false }).filter((w) => !plain || w.title !== plain.name);
  const hasUSD = accounts.some((a) => currencyOf(a) === "USD");
  const host = document.getElementById("cashflow-wallets");
  host.innerHTML = accounts.length
    ? `<div class="wtotal">
         <div><p class="wtotal-label">Everything, in pesos</p><p class="wtotal-value">${bigMoney(total)}</p></div>
         ${hasUSD ? `<button type="button" class="rate-chip" onclick="openRateForm()"><span>$1 = <b>${rateText(rateFor("USD"))}</b></span><span class="rate-day">${esc(dayLabel((appState.fxRates.USD || {}).date).toLowerCase())}</span>${icon("pencil", "w-4 h-4")}</button>` : ""}
       </div>
       <div class="wgrid ${(groups.length || plain) && others.length ? "is-two" : ""}">
         ${groups.map(wiseCardHTML).join("")}${plain ? plainWiseHTML(plain) : ""}
         ${others.length ? `<div class="list">${others.map((w, i) => rowHTML(w, i)).join("")}</div>` : ""}
       </div>`
    : emptyHTML({ iconName: "wallet", title: "No wallets yet", text: "Records work without one. Add a wallet and linked records keep its balance right, and you get a warning before you overspend it.", action: "openAccountModal()", actionLabel: "Add a wallet" });

  let list = getUnifiedCashTransactionsList().filter((t) => inScope("cashflow", t.date));
  const scoped = list;
  if (st.filters.type !== "all") list = list.filter((t) => t.type === st.filters.type);
  if (st.filters.wallet !== "all") list = list.filter((t) => (t.accountName || "").toLowerCase() === st.filters.wallet.toLowerCase() || (t.type === "Transfer" && walletNameById(t.refId) === st.filters.wallet));
  if (st.search) list = list.filter((t) => `${t.category} ${t.notes} ${t.accountName} ${t.person}`.toLowerCase().includes(st.search));
  list = sortList(list, st.sort, { date: (t) => `${t.date || ""} ${String(t.id).padStart(8, "0")}`, amount: (t) => t.php, name: (t) => t.category });

  const inn = sumBy(scoped.filter((t) => t.type === "Inflow"), (t) => t.php);
  const out = sumBy(scoped.filter((t) => t.type === "Outflow"), (t) => t.php);
  document.getElementById("cashflow-stats").innerHTML =
    statHTML(`Received ${scopeText("cashflow")}`, bigMoney(inn), `${scoped.filter((t) => t.type === "Inflow").length} deposits`, false, 0) +
    statHTML("Paid from wallets", bigMoney(out), "Linked records", false, 1) +
    statHTML("Transfers", String(scoped.filter((t) => t.type === "Transfer").length), "Between wallets", false, 2);

  document.getElementById("cashflow-view").innerHTML = list.length
    ? groupedListHTML("cashflow", list, { date: (t) => t.date, amount: (t) => (t.type === "Outflow" ? t.php : 0), row: cashRow, head: ["Activity", "Wallet", "Type", "Amount"] })
    : emptyHTML({ iconName: "arrow-left-right", title: "No wallet activity", text: `Nothing moved in or out of a wallet ${scopeText("cashflow")}.`, prev: "cashflow" });
}

function walletNameById(id) {
  const a = (appState.accounts || []).find((x) => String(x.id) === String(id));
  return a ? a.name : "";
}

function cashRow(t, i) {
  const isIn = t.type === "Inflow";
  const isTr = t.type === "Transfer";
  const title = isTr ? `${t.accountName || "Wallet"} to ${walletNameById(t.refId) || "wallet"}` : t.category || (isIn ? "Money in" : "Payment");
  const bits = [];
  if (isTr && t.receivedCurrency !== t.currency) bits.push(`${formatMoney(t.received, t.receivedCurrency)} arrived`);
  if (isTr && t.fee > 0) bits.push(`${formatMoney(t.fee, t.currency)} fee`);
  if (isTr && t.notes) bits.push(t.notes);
  const sub = isTr ? bits.join(" · ") || "Moved between wallets" : `${t.accountName || "No wallet"}${t.notes ? " · " + t.notes : ""}`;
  return rowHTML(
    {
      icon: isTr ? (t.receivedCurrency !== t.currency ? "repeat" : "arrow-left-right") : isIn ? "arrow-down-left" : "arrow-up-right",
      tone: isIn ? "tone-pri" : isTr ? "tone-bill" : "tone-pers",
      title,
      sub,
      cols: [esc(t.accountName || "—"), esc(isTr ? "Transfer" : isIn ? "Money in" : "Spending")],
      amount: `${isTr ? "" : isIn ? "+" : "−"}${formatMoney(t.amount, t.currency)}`,
      amountClass: isIn ? "is-good" : "",
      meta: t.currency !== "PHP" && t.php ? roundMoney(t.php) : "",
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
  const cross = isTr && t.receivedCurrency !== t.currency;
  const moved = round2(t.amount - t.fee);
  const rate = cross ? (t.currency === "PHP" ? moved / t.received : t.received / moved) : 0;
  openRecordSheet({
    iconName: isTr ? (cross ? "repeat" : "arrow-left-right") : t.type === "Inflow" ? "arrow-down-left" : "arrow-up-right",
    tone: isTr ? "tone-pri" : t.type === "Inflow" ? "tone-pri" : "tone-bad",
    title: isTr ? (cross ? "Conversion" : "Transfer") : t.category || t.type,
    amount: formatMoney(t.amount, t.currency),
    fields: [
      ["Date", dayLabel(t.date)],
      ...(isTr
        ? [["From", t.accountName], ["To", walletNameById(t.refId) || "A removed wallet"], ...(t.fee > 0 ? [["Fee", formatMoney(t.fee, t.currency)]] : []), ...(cross ? [["Rate", `${rateText(rate)} a dollar`]] : []), ...(t.fee > 0 || cross ? [["Arrived", formatMoney(t.received, t.receivedCurrency)]] : [])]
        : [["Wallet", t.accountName || "No wallet"], ["Type", t.type === "Inflow" ? "Money in" : "Spending"]]),
      ...(t.notes ? [["Note", t.notes]] : []),
    ],
    actions: isTr ? [{ label: cross ? "Undo conversion" : "Undo transfer", iconName: "undo-2", style: "btn-danger-soft", onclick: `confirmDelete('transfer', '${jsArg(t.id)}')` }] : [],
  });
}

// The latest movements of some wallets, inside their sheet
function walletMovesHTML(accounts) {
  const ids = accounts.map((a) => String(a.id));
  const rows = getUnifiedCashTransactionsList()
    .filter((t) => ids.includes(String(t.accountId)) || (t.type === "Transfer" && ids.includes(String(t.refId))))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || Number(b.id) - Number(a.id))
    .slice(0, 6);
  if (!rows.length) return "";
  return `<p class="sheet-sub">Latest</p><div class="rows">${rows
    .map((t) => {
      const into = t.type === "Inflow" || (t.type === "Transfer" && ids.includes(String(t.refId)) && !ids.includes(String(t.accountId)));
      const inside = t.type === "Transfer" && ids.includes(String(t.refId)) && ids.includes(String(t.accountId));
      const amount = into && t.type === "Transfer" ? formatMoney(t.received, t.receivedCurrency) : formatMoney(t.amount, t.currency);
      return rowHTML({
        icon: t.type === "Transfer" ? (t.receivedCurrency !== t.currency ? "repeat" : "arrow-left-right") : into ? "arrow-down-left" : "arrow-up-right",
        tone: into ? "tone-pri" : "tone-pers",
        title: t.type === "Transfer" ? `${t.accountName} to ${walletNameById(t.refId) || "wallet"}` : t.notes || t.category,
        sub: dayLabel(t.date),
        amount: `${inside ? "" : into ? "+" : "−"}${amount}`,
        amountClass: into ? "is-good" : "",
        onclick: `openCashRecord('${jsArg(t.id)}')`,
      });
    })
    .join("")}</div>`;
}

function openWiseSheet(group) {
  const rows = walletGroup(group);
  if (!rows.length) return;
  const usd = rows.find((r) => currencyOf(r) === "USD") || rows[0];
  const php = rows.find((r) => currencyOf(r) === "PHP") || rows[0];
  openRecordSheet({
    iconName: "globe",
    tone: "tone-pri",
    title: group,
    subtitle: "Everything in it, in pesos",
    amount: formatPHP(sumBy(rows, walletInPHP)),
    extraHTML: `
      <div class="cur-cards">${rows
        .map((r) => `<button type="button" class="cur-card" onclick="openWalletSheet('${jsArg(r.id)}')"><span>${icon(CURRENCIES[currencyOf(r)].icon, "w-5 h-5")}${CURRENCIES[currencyOf(r)].name}</span><b>${formatMoney(r.balance, currencyOf(r))}</b><em>${currencyOf(r) === "PHP" ? "Ready to spend" : `about ${roundMoney(walletInPHP(r))}`}</em></button>`)
        .join("")}</div>
      <button type="button" class="rate-line" onclick="closeSheets(); openRateForm()"><span>One dollar is <b>${rateText(rateFor("USD"))}</b></span><span class="link">Change rate</span></button>
      <div class="act-row">
        <button type="button" class="btn-primary" onclick="closeSheets(); openMoneyInForm({ wallet: '${jsArg(usd.name)}' })">${icon("arrow-down-left", "w-4 h-4")}<span>Add</span></button>
        <button type="button" class="btn-secondary" onclick="closeSheets(); openConvertForm()">${icon("repeat", "w-4 h-4")}<span>Convert</span></button>
        <button type="button" class="btn-secondary" onclick="closeSheets(); openTransferForm({ fromName: '${jsArg(php.name)}' })">${icon("arrow-left-right", "w-4 h-4")}<span>Move</span></button>
      </div>
      ${walletMovesHTML(rows)}`,
    actions: [
      { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openWiseForm('${jsArg(group)}')` },
      { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('wallet-group', '${jsArg(group)}')` },
    ],
  });
}

function openWalletSheet(id) {
  const a = (appState.accounts || []).find((x) => String(x.id) === String(id));
  if (!a) return;
  const cur = currencyOf(a);
  const tx = (appState.cashTransactions || []).filter((t) => String(t.accountId) === String(a.id) || (t.accountName || "").toLowerCase() === a.name.toLowerCase());
  const inMonth = (type) => sumBy(tx.filter((t) => t.type === type && (t.date || "").startsWith(getCurrentMonthString())), (t) => t.amount);
  const activity = { label: "All activity", iconName: "list", style: "btn-secondary", onclick: `closeSheets(); VIEW.cashflow.filters.wallet='${jsArg(a.name)}'; switchTab('cashflow')` };
  openRecordSheet({
    iconName: walletIcon(a),
    tone: "tone-pri",
    title: a.name,
    subtitle: cur === "PHP" ? walletTypeLabel(a.type) : `About ${formatPHP(walletInPHP(a))} at today's rate`,
    amount: formatMoney(a.balance, cur),
    fields: [
      ["In this month", formatMoney(inMonth("Inflow"), cur)],
      ["Out this month", formatMoney(inMonth("Outflow"), cur)],
    ],
    extraHTML: walletMovesHTML([a]),
    actions: a.group
      ? [{ label: `Open ${a.group}`, iconName: "globe", style: "btn-secondary", onclick: `openWiseSheet('${jsArg(a.group)}')` }, activity]
      : [...(a === plainWise() ? [{ label: "Add US dollars", iconName: "dollar", style: "btn-primary", onclick: `closeSheets(); openWalletForm('${jsArg(a.id)}', { wise: true })` }] : []), activity, { label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openWalletForm('${jsArg(a.id)}')` }, { label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('wallet', '${jsArg(a.id)}')` }],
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
    statHTML("To buy soon", ((n) => `${n} thing${n === 1 ? "" : "s"}`)(all.filter((g) => groceryStock(g) !== "ok").length), `${all.length} item${all.length === 1 ? "" : "s"} tracked`, true, 0) +
    statHTML("Spent this month", bigMoney(monthSpend), "On groceries", false, 1) +
    statHTML("Run out", String(all.filter((g) => groceryStock(g) === "out").length), "Time to restock", false, 2);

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

// How much of the item is probably left, from when it was bought to when it runs out
function stockMini(g) {
  const a = parseLocalDate(g.lastBought);
  const b = parseLocalDate(g.estDepletion);
  if (!a || !b || b <= a) return "";
  const left = Math.max(0, Math.min(1, daysBetweenToday(g.estDepletion) / Math.round((b - a) / 86400000)));
  return `<span class="stock-mini is-${groceryStock(g)}" aria-hidden="true"><i style="width:${Math.max(4, left * 100)}%"></i></span>`;
}

function groceryRow(g, i) {
  const [txt] = STOCK_TEXT[groceryStock(g)];
  const n0 = (x) => {
    const r = groceryRunout(x);
    return r === "Today" ? "runs out today" : r.startsWith("in ") ? `${r.slice(3, -1)} days left` : r;
  };
  return rowHTML(
    {
      icon: "shopping-basket",
      tone: "tone-groc",
      title: g.name,
      subHTML: `${stockMini(g)}<span>${esc(g.estDepletion ? n0(g) : txt)}</span>`,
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
    <div class="kcard-top"><span class="kcard-title">${esc(creditName(c))}</span><span class="tag tag-credit">${icon("credit", "w-3 h-3")}Credit</span></div>
    <div class="kcard-amount">${formatPHP(s.nextAmount)}</div>
    <div class="kcard-foot">
      <span class="text-[12px] font-semibold ${lane === "overdue" ? "is-bad" : "text-slate-500"}">${dueText(s.nextDue)}${s.inst ? ` · ${s.paidUnits + 1}/${c.count}` : ""}</span>
      <button type="button" class="btn-mini" onclick="event.stopPropagation(); openCreditPayForm('${jsArg(c.id)}')">Pay</button>
    </div>
  </div>`;
}

function creditDueRow({ c, s }, i) {
  const lane = creditDueLane(s);
  return rowHTML(
    {
      icon: "credit",
      tone: lane === "overdue" ? "tone-bad" : "tone-cred",
      title: creditName(c),
      sub: `Credit · ${s.inst ? `payment ${s.paidUnits + 1} of ${c.count} · ` : ""}${dueText(s.nextDue)}`,
      cols: [esc(c.party || "—"), esc(shortDate(s.nextDue))],
      amount: formatPHP(s.nextAmount),
      action: { label: "Pay", onclick: `openCreditPayForm('${jsArg(c.id)}')` },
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
      <span class="text-[12px] font-semibold ${lane === "overdue" ? "is-bad" : "text-slate-500"}">${paid ? `Next due ${shortDate(b.dueDate)}` : dueText(b.dueDate)}</span>
      ${paid ? `<span class="tag tag-ok">${icon("check", "w-3 h-3")}Paid</span>` : `<button type="button" class="btn-mini" onclick="event.stopPropagation(); promptPayBill('${jsArg(b.id)}')">Pay</button>`}
    </div>
  </div>`;
}

function billRow(b, i) {
  const lane = billLane(b);
  return rowHTML(
    {
      icon: billIcon(b.name),
      tone: lane === "overdue" ? "tone-bad" : "tone-bill",
      action: lane === "paid" ? null : { label: "Pay", onclick: `openPayBillForm('${jsArg(b.id)}')` },
      title: b.name,
      sub: `${lane === "paid" ? "Next due " + shortDate(b.dueDate) : dueText(b.dueDate)} · ${b.frequency}`,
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
        tone: "tone-tran",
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
    : emptyHTML({ iconName: "bus", title: "No trips", text: st.search || activeFilterCount("transport") ? "No trips match your search or filters." : `No trips logged ${scopeText("transport")}.`, action: "openTransportModal()", actionLabel: "Add a trip", prev: "transport" });
}

function openTransportRecord(id) {
  const t = (appState.transportExpenses || []).find((x) => String(x.id) === String(id));
  if (!t) return;
  openRecordSheet({
    iconName: modeIcon(t.mode),
    tone: "tone-tran",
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
        tone: "tone-pers",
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
    : emptyHTML({ iconName: "user-round", title: "No personal spending", text: st.search || activeFilterCount("personal") ? "Nothing matches your search or filters." : `Nothing logged ${scopeText("personal")}.`, action: "openPersonalModal()", actionLabel: "Add spending", prev: "personal" });
}

function openPersonalRecord(id) {
  const p = (appState.personalExpenses || []).find((x) => String(x.id) === String(id));
  if (!p) return;
  openRecordSheet({
    iconName: "user-round",
    tone: "tone-pers",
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
         <span class="block text-[14px] font-bold text-ink tabular truncate">${formatPHP(s.nextAmount)} <span class="font-semibold ${late ? "is-bad" : "text-slate-500"} text-[12px]">· ${esc(dueText(s.nextDue))}</span></span>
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
      iconName: "credit",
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
    return { e: p, title: label, sign: s.owe ? "−" : "+", cls: s.owe ? "" : "is-good" };
  });
  if (s.start) moves.push({ e: s.start, title: c.kind === "borrowed" ? "Money borrowed" : c.kind === "lent" ? "Money lent" : "Down payment", sign: c.kind === "borrowed" ? "+" : "−", cls: c.kind === "borrowed" ? "is-good" : "" });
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
    tone: s.overdue ? "tone-bad" : "tone-cred",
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
        tone: "tone-pig",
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
    : emptyHTML({ iconName: "wheat", title: "No piggery purchases", text: st.search || activeFilterCount("piggery") ? "Nothing matches your search or filters." : `No feeds, meds or supplies logged ${scopeText("piggery")}.`, action: "openPiggeryModal()", actionLabel: "Add a purchase", prev: "piggery" });
}

function openPiggeryRecord(id) {
  const p = (appState.piggeryExpenses || []).find((x) => String(x.id) === String(id));
  if (!p) return;
  openRecordSheet({
    iconName: p.category === "Feeds (Lawog)" ? "wheat" : "package",
    tone: "tone-pig",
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
              ${[["Morning", r.morningKg], ["Afternoon", r.afternoonKg], ["Snack", r.snackKg]].map(([l, v]) => `<div class="rounded-2xl bg-well py-3"><p class="text-[11.5px] text-slate-500">${l}</p><p class="font-display text-[18px] font-bold tabular">${Number(v || 0).toFixed(1)} kg</p></div>`).join("")}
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
                  <div class="stock-bar"><span style="width:${pct}%; background:${low ? "var(--bad)" : "var(--pri)"}"></span></div></div>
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
  const panel = document.querySelector("#record-sheet .sheet-panel");
  panel.className = `sheet-panel rec-panel ${tone}`; // the head takes the category's tint
  document.getElementById("record-sheet-head").innerHTML = `
    <div class="flex items-start gap-3">
      <span class="rec-icon">${icon(iconName, "w-5 h-5")}</span>
      <div class="flex-1 min-w-0">
        <h3 id="record-sheet-title" class="sheet-title leading-tight">${esc(title)}</h3>
        ${subtitle ? `<p class="text-[13px] text-slate-500 mt-0.5">${esc(subtitle)}</p>` : ""}
      </div>
      <button onclick="closeSheets()" class="sheet-close" aria-label="Close">${icon("x", "w-4 h-4")}</button>
    </div>
    ${amount ? `<p class="rec-amount">${amount.replace(/\.00$/, "").replace(/(\.\d\d)$/, '<span class="cents">$1</span>')}</p>` : ""}`;
  const body = document.getElementById("record-sheet-body");
  body.innerHTML = `
    ${bodyHTML !== null ? bodyHTML : `${fields.length ? `<dl class="detail-fields">${fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : ""}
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
    tone: "tone-groc",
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
    iconName: billIcon(b.name),
    tone: lane === "overdue" ? "tone-bad" : paid ? "tone-groc" : "tone-bill",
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
    return `${i % 2 ? "transparent" : "#121a17"} ${from.toFixed(2)}% ${((pos / total) * 100).toFixed(2)}%`;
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
  } else if (ref === "transfer-fee") {
    header = "TRANSFER FEE";
    sub = "Charged for moving money";
    lines = [{ name: cleanRefTag(e.desc).replace(/^(Transfer|Conversion) fee:\s*/i, ""), detail: "", amount: e.amount }];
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
        <div class="rc-row"><span>${esc((r.wallet === "No wallet" ? "NOT LINKED TO A WALLET" : r.wallet).toUpperCase())}</span><span>${r.wallet === "No wallet" ? "" : e.fxAmount ? `${e.fxCurrency} ${money2(e.fxAmount)}` : money2(e.amount)}</span></div>
        ${e.fxAmount ? `<div class="rc-row"><span>RATE</span><span>${rateText(e.fxRate)} = 1 ${e.fxCurrency}</span></div>` : ""}
        <div class="rc-rule"></div>
        <div class="rc-barcode" style="${barcodeStyle(e.id + e.date)}" aria-hidden="true"></div>
        <p class="rc-center rc-dim mt-1">${String(e.id).padStart(12, "0")}</p>
        <p class="rc-center rc-thanks">THANK YOU!</p>
        <p class="rc-center rc-dim">Saved on this device</p>
      </div>
    </div>`;
}

const REF_TAB = { transport: ["transport", "Transport"], personal: ["personal", "Personal"], piggery: ["piggery", "Piggery"], bill: ["bills", "Bills"], "grocery-run": ["grocery", "Groceries"], "money-in": ["cashflow", "Wallets"], credit: ["credit", "Credit"], "credit-start": ["credit", "Credit"], "transfer-fee": ["cashflow", "Wallets"] };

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
    if (exists(appState.credits)) actions.push({ label: "Open credit", iconName: "credit", style: "btn-secondary", onclick: `closeSheets(); inspectCredit('${jsArg(e.refId)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('${ref === "credit" ? "credit-payment" : "ledger"}', '${jsArg(e.id)}')` });
  } else if (ref === "money-in") {
    actions.push({ label: "Edit", iconName: "pencil", style: "btn-secondary", onclick: `closeSheets(); openMoneyInForm('${jsArg(e.id)}')` });
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('money-in', '${jsArg(e.id)}')` });
  } else if (ref === "transfer-fee" && (appState.cashTransactions || []).some((t) => String(t.id) === String(e.refId))) {
    actions.push({ label: "Open transfer", iconName: "arrow-left-right", style: "btn-secondary", onclick: `openCashRecord('${jsArg(e.refId)}')` });
    actions.push({ label: "Undo transfer", iconName: "undo-2", style: "btn-danger-soft", onclick: `confirmDelete('transfer', '${jsArg(e.refId)}')` });
  } else {
    actions.push({ label: "Delete", iconName: "trash-2", style: "btn-danger-soft", onclick: `confirmDelete('ledger', '${jsArg(e.id)}')` });
  }
  const from = REF_TAB[ref];
  openRecordSheet({
    iconName: cs.icon,
    tone: cs.tone,
    title: e.desc || cs.label,
    subtitle: `${dayLabel(e.date)}${from ? ` · from ${from[1]}` : ""}`,
    amount: `${e.isInflow ? "+" : ""}${formatPHP(e.amount)}`,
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
         .map((s, i) => `<div class="rounded-2xl bg-well px-3.5 py-2.5"><p class="text-[11.5px] text-slate-500">Meal ${i + 1} · ${esc(formatTimeAMPM(s.time))}</p><p class="font-display text-[16px] font-bold tabular">${Number(s.kg || 0).toFixed(2)} kg</p></div>`)
         .join("")}</div>`
    : "";
  openRecordSheet({
    iconName: "piggy-bank",
    tone: "tone-pig",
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
