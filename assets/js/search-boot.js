// ==========================================
// PART 5: GLOBAL SEARCH, MASTER RENDER, WINDOW EXPORTS & BOOT SEQUENCE
// ==========================================



// --- GLOBAL SEARCH ENGINE ---
function handleGlobalSearch(q) {
  const query = (q || "").toLowerCase().trim();
  const box = document.getElementById("global-search-results");
  if (!box) return;

  if (!query) {
    box.innerHTML = "";
    box.classList.add("hidden");
    return;
  }

  const gMatch = (appState.groceries || []).filter(g =>
    (g.name && g.name.toLowerCase().includes(query)) ||
    (g.category && g.category.toLowerCase().includes(query)) ||
    (g.description && g.description.toLowerCase().includes(query))
  ).slice(0, 3);

  const bMatch = (appState.bills || []).filter(b =>
    (b.name && b.name.toLowerCase().includes(query)) ||
    (b.frequency && b.frequency.toLowerCase().includes(query))
  ).slice(0, 3);

  const eMatch = (appState.expenses || []).filter(e =>
    (e.desc && e.desc.toLowerCase().includes(query)) ||
    (e.category && e.category.toLowerCase().includes(query))
  ).slice(0, 3);

  const pMatch = !trackerOn("piggery") ? [] : (appState.pigs || []).filter(p =>
    (p.name && p.name.toLowerCase().includes(query)) ||
    (p.feedType && p.feedType.toLowerCase().includes(query))
  ).slice(0, 3);

  const tMatch = (appState.transportExpenses || []).filter(t =>
    (t.route && t.route.toLowerCase().includes(query)) ||
    (t.mode && t.mode.toLowerCase().includes(query))
  ).slice(0, 3);

  const peMatch = (appState.personalExpenses || []).filter(pe =>
    (pe.item && pe.item.toLowerCase().includes(query)) ||
    (pe.notes && pe.notes.toLowerCase().includes(query))
  ).slice(0, 3);

  const cMatch = (appState.credits || []).filter(c =>
    `${c.title} ${c.party} ${c.notes}`.toLowerCase().includes(query)
  ).slice(0, 3);

  const totalResults = gMatch.length + bMatch.length + cMatch.length + eMatch.length + pMatch.length + tMatch.length + peMatch.length;

  if (totalResults === 0) {
    box.innerHTML = `
      <div class="p-4 text-center text-xs text-slate-500 font-medium">
        <i data-lucide="search-x" class="w-5 h-5 mx-auto mb-1 text-slate-300"></i>
        No matching records found for "<strong class="text-slate-600">${q}</strong>".
      </div>
    `;
    box.classList.remove("hidden");
    if (typeof lucide !== "undefined") lucide.createIcons();
    return;
  }

  let html = `<div class="space-y-1">`;

  if (gMatch.length > 0) {
    html += `
      <div class="px-2.5 py-1 text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
        <i data-lucide="shopping-cart" class="w-3 h-3 text-emerald-600"></i> Groceries
      </div>
    `;
    gMatch.forEach(g => {
      html += `
        <div class="p-2.5 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between transition group"
             onclick="inspectGrocery('${g.id}'); closeGlobalSearch();">
          <div>
            <div class="text-xs font-bold text-slate-900 group-hover:text-forest-900">${g.name}</div>
            <div class="text-[10px] text-slate-500">${g.category} • Last: ${formatPHP(g.initialPrice || g.estPrice || 0)}</div>
          </div>
          <span class="text-[10px] font-bold text-slate-500 group-hover:text-forest-900">Inspect →</span>
        </div>
      `;
    });
  }

  if (bMatch.length > 0) {
    html += `
      <div class="px-2.5 py-1 text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5 mt-1 border-t border-slate-100 pt-1.5">
        <i data-lucide="calendar" class="w-3 h-3 text-amber-600"></i> Recurring Bills
      </div>
    `;
    bMatch.forEach(b => {
      html += `
        <div class="p-2.5 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between transition group"
             onclick="inspectBill('${b.id}'); closeGlobalSearch();">
          <div>
            <div class="text-xs font-bold text-slate-900 group-hover:text-forest-900">${b.name}</div>
            <div class="text-[10px] text-slate-500">${b.frequency} • Due: ${formatLocalDate(b.dueDate)}</div>
          </div>
          <div class="text-right">
            <span class="text-xs font-bold text-slate-900">${formatPHP(b.budgeted)}</span>
            <span class="block text-[9px] font-bold ${b.status === 'Paid' ? 'text-emerald-600' : 'text-amber-600'}">${b.status}</span>
          </div>
        </div>
      `;
    });
  }

  if (cMatch.length > 0) {
    html += `
      <div class="px-2.5 py-1 text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5 mt-1 border-t border-slate-100 pt-1.5">
        <i data-lucide="landmark" class="w-3 h-3 text-indigo-600"></i> Credit
      </div>
    `;
    cMatch.forEach(c => {
      const st = creditState(c);
      html += `
        <div class="p-2.5 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between transition group"
             onclick="inspectCredit('${jsArg(c.id)}'); closeGlobalSearch();">
          <div>
            <div class="text-xs font-bold text-slate-900 group-hover:text-forest-900">${esc(creditName(c))}</div>
            <div class="text-[10px] text-slate-500">${esc(c.party)} • ${st.done ? "Paid off" : `${formatPHP(st.remaining)} left`}</div>
          </div>
          <span class="text-[10px] font-bold text-slate-500 group-hover:text-forest-900">${st.inst ? `${st.paidUnits}/${c.count}` : `${Math.round(st.pct * 100)}%`}</span>
        </div>
      `;
    });
  }

  if (eMatch.length > 0) {
    html += `
      <div class="px-2.5 py-1 text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5 mt-1 border-t border-slate-100 pt-1.5">
        <i data-lucide="receipt" class="w-3 h-3 text-indigo-600"></i> Expense Ledger
      </div>
    `;
    eMatch.forEach(e => {
      html += `
        <div class="p-2.5 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between transition group"
             onclick="inspectExpense('${e.id}'); closeGlobalSearch();">
          <div>
            <div class="text-xs font-bold text-slate-900 group-hover:text-forest-900">${cleanRefTag(e.desc) || 'Expense'}</div>
            <div class="text-[10px] text-slate-500">${e.category} • ${formatLocalDate(e.date)}</div>
          </div>
          <span class="text-xs font-bold text-slate-900">${formatPHP(e.amount)}</span>
        </div>
      `;
    });
  }

  if (pMatch.length > 0) {
    html += `
      <div class="px-2.5 py-1 text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5 mt-1 border-t border-slate-100 pt-1.5">
        <i data-lucide="activity" class="w-3 h-3 text-rose-600"></i> Piggery Profiles
      </div>
    `;
    pMatch.forEach(p => {
      html += `
        <div class="p-2.5 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between transition group"
             onclick="inspectPigDetail('${p.id}'); closeGlobalSearch();">
          <div>
            <div class="text-xs font-bold text-slate-900 group-hover:text-forest-900">${p.name}</div>
            <div class="text-[10px] text-slate-500">Formula: ${p.feedType || 'Standard'}</div>
          </div>
          <span class="text-[10px] font-bold text-slate-500 group-hover:text-forest-900">Inspect →</span>
        </div>
      `;
    });
  }

  if (tMatch.length > 0) {
    html += `
      <div class="px-2.5 py-1 text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5 mt-1 border-t border-slate-100 pt-1.5">
        <i data-lucide="car" class="w-3 h-3 text-sky-600"></i> Transport
      </div>
    `;
    tMatch.forEach(t => {
      html += `
        <div class="p-2.5 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between transition group"
             onclick="openTransportRecord('${t.id}'); closeGlobalSearch();">
          <div>
            <div class="text-xs font-bold text-slate-900 group-hover:text-forest-900">${t.route || t.mode}</div>
            <div class="text-[10px] text-slate-500">${t.mode} • ${formatLocalDate(t.date)}</div>
          </div>
          <span class="text-xs font-bold text-slate-900">${formatPHP(t.amount)}</span>
        </div>
      `;
    });
  }

  if (peMatch.length > 0) {
    html += `
      <div class="px-2.5 py-1 text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5 mt-1 border-t border-slate-100 pt-1.5">
        <i data-lucide="user" class="w-3 h-3 text-violet-600"></i> Personal Outflows
      </div>
    `;
    peMatch.forEach(pe => {
      html += `
        <div class="p-2.5 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between transition group"
             onclick="openPersonalRecord('${pe.id}'); closeGlobalSearch();">
          <div>
            <div class="text-xs font-bold text-slate-900 group-hover:text-forest-900">${pe.item}</div>
            <div class="text-[10px] text-slate-500">${pe.person || 'Household'} • ${formatLocalDate(pe.date)}</div>
          </div>
          <span class="text-xs font-bold text-slate-900">${formatPHP(pe.totalAmount)}</span>
        </div>
      `;
    });
  }

  html += `</div>`;
  box.innerHTML = html;
  box.classList.remove("hidden");
  if (typeof lucide !== "undefined") lucide.createIcons();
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


