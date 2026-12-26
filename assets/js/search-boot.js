// ==========================================
// PART 5: GLOBAL SEARCH, MASTER RENDER, WINDOW EXPORTS & BOOT SEQUENCE
// ==========================================



// --- GLOBAL SEARCH ENGINE ---
// Each group: its heading, look, records, the text it's searched by, and how a hit reads
function searchGroups() {
  const wallets = walletEntries({ groups: false }).concat(walletEntries().filter((w) => w.icon === "globe"));
  return [
    { label: "Wallets", list: wallets, text: (w) => w.title, hit: (w) => ({ ...w }) },
    { label: "Groceries", icon: "shopping-basket", tone: "tone-groc", list: appState.groceries, text: (g) => [g.name, g.category, g.description], hit: (g) => ({ title: g.name, sub: g.category, amount: formatPHP(g.estPrice || g.initialPrice || 0), onclick: `inspectGrocery('${jsArg(g.id)}')` }) },
    { label: "Bills", icon: "calendar-clock", tone: "tone-bill", list: appState.bills, text: (b) => [b.name, b.frequency], hit: (b) => ({ title: b.name, sub: `${b.status === "Paid" ? "Paid" : "Due"} ${dayLabel(b.dueDate)}`, amount: formatPHP(b.budgeted), onclick: `inspectBill('${jsArg(b.id)}')` }) },
    { label: "Credit", icon: "credit", tone: "tone-cred", list: appState.credits, text: (c) => [c.title, c.party, c.notes], hit: (c) => ({ title: creditName(c), sub: c.party, amount: creditState(c).done ? "Paid off" : `${formatPHP(creditState(c).remaining)} left`, onclick: `inspectCredit('${jsArg(c.id)}')` }) },
    { label: "Transport", icon: "bus", tone: "tone-tran", list: appState.transportExpenses, text: (t) => [t.route, t.mode], hit: (t) => ({ title: t.route || t.mode, sub: `${t.mode}, ${dayLabel(t.date)}`, amount: formatPHP(t.amount), onclick: `openTransportRecord('${jsArg(t.id)}')` }) },
    { label: "Personal", icon: "user-round", tone: "tone-pers", list: appState.personalExpenses, text: (p) => [p.item, p.notes, p.person], hit: (p) => ({ title: p.item, sub: `${p.person || "Household"}, ${dayLabel(p.date)}`, amount: formatPHP(p.totalAmount), onclick: `openPersonalRecord('${jsArg(p.id)}')` }) },
    { label: "Pigs", icon: "piggy-bank", tone: "tone-pig", list: trackerOn("piggery") ? appState.pigs : [], text: (p) => [p.name, p.feedType], hit: (p) => ({ title: p.name, sub: p.feedType || "Pig profile", onclick: `inspectPigDetail('${jsArg(p.id)}')` }) },
    { label: "Ledger", icon: "receipt-text", tone: "tone-fee", list: appState.expenses, text: (e) => [e.desc, e.category], hit: (e) => ({ title: cleanRefTag(e.desc) || "Record", sub: `${e.category}, ${dayLabel(e.date)}`, amount: formatPHP(e.amount), onclick: `inspectExpense('${jsArg(e.id)}')` }) },
  ];
}

function handleGlobalSearch(q) {
  const query = (q || "").toLowerCase().trim();
  const box = document.getElementById("global-search-results");
  if (!box) return;
  if (!query) return closeGlobalSearch();

  const html = searchGroups()
    .map((g) => {
      const hits = (g.list || []).filter((r) => [g.text(r)].flat().join(" ").toLowerCase().includes(query)).slice(0, 3);
      if (!hits.length) return "";
      return `<p class="search-group">${g.label}</p>${hits
        .map((r) => {
          const h = { icon: g.icon, tone: g.tone, ...g.hit(r) };
          return `<button type="button" class="search-hit" onclick="${h.onclick}; closeGlobalSearch()"><span class="row-icon ${h.tone}">${icon(h.icon)}</span><span class="row-main"><span class="row-title block">${esc(h.title)}</span><span class="row-sub block">${esc(h.sub || "")}</span></span><span class="row-amount">${h.amount || ""}</span></button>`;
        })
        .join("")}`;
    })
    .join("");
  box.innerHTML = html || `<div class="search-none">${icon("search-x", "w-6 h-6")}<span>Nothing matches “${esc(q.trim())}”.</span></div>`;
  box.classList.remove("hidden");
  lucide.createIcons();
}

function closeGlobalSearch() {
  const box = document.getElementById("global-search-results");
  if (box) {
    box.innerHTML = "";
    box.classList.add("hidden");
  }
}

// Click outside to dismiss search results
document.addEventListener("click", (e) => {
  const box = document.getElementById("global-search-results");
  const input = document.getElementById("global-search-input");
  if (box && input && !box.contains(e.target) && !input.contains(e.target)) {
    box.classList.add("hidden");
  }
});

// Keyboard shortcuts for search
window.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && (e.key === "f" || e.key === "k")) {
    e.preventDefault();
    const searchInput = document.getElementById("global-search-input");
    if (searchInput) {
      if (window.matchMedia("(max-width: 767px)").matches) openMobileSearch();
      searchInput.focus();
      searchInput.select();
    }
  } else if (e.key === "Escape") {
    closeGlobalSearch();
  }
});

// --- BOOT SEQUENCE ---
window.addEventListener("DOMContentLoaded", async () => {
  // Step 1: Render static lucide icons immediately
  if (typeof lucide !== "undefined") lucide.createIcons();

  // Step 3: Open on-device storage
  const isAuth = await enforceAuthGuard();
  if (!isAuth) return;

  // Step 4: Upgrade older records to exact ledger links, then load everything
  try { await migrateLedgerLinks(); } catch (e) { console.warn("Ledger link upgrade skipped", e); }
  await reloadState();
  if (typeof restoreGeminiKey === "function") restoreGeminiKey().catch(() => {});

  // Step 5: Final icon pass on dynamically rendered elements
  if (typeof lucide !== "undefined") lucide.createIcons();
});

// Pre-boot fallback icon pass
if (typeof lucide !== "undefined") lucide.createIcons();


