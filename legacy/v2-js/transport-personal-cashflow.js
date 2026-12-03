// --- 13. TRANSPORTATION ENGINE (3-STEP WIZARD & LIST-ONLY 6-PER-PAGE) ---
let transportStep = 1;

function openTransportModal() {
  populateAllPaymentMethodDropdowns();
  transportStep = 1;
  const form = document.getElementById("transport-expense-form");
  if (form) form.reset();
  const amountEl = document.getElementById("te-amount");
  if (amountEl) amountEl.value = "";
  const routeEl = document.getElementById("te-route");
  if (routeEl) routeEl.value = "";
  const notesEl = document.getElementById("te-notes");
  if (notesEl) notesEl.value = "";

  setTransportStep(1);
  openModal("transport-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function setTransportStep(step) {
  transportStep = step;
  [1, 2, 3].forEach(s => {
    const badge = document.getElementById(`te-step-badge-${s}`);
    const content = document.getElementById(`te-step-content-${s}`);
    if (s === step) {
      if (badge) badge.className = "w-6 h-6 rounded-full bg-forest-900 text-white flex items-center justify-center font-bold text-[11px] shadow-sm";
      if (content) content.classList.remove("hidden");
    } else {
      if (badge) {
        badge.className = s < step
          ? "w-6 h-6 rounded-full bg-mint-500 text-white flex items-center justify-center font-bold text-[11px]"
          : "w-6 h-6 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center font-bold text-[11px]";
      }
      if (content) content.classList.add("hidden");
    }
  });

  const backBtn = document.getElementById("te-btn-back");
  const nextBtn = document.getElementById("te-btn-next");
  if (backBtn) {
    if (step === 1) backBtn.classList.add("opacity-0", "pointer-events-none");
    else backBtn.classList.remove("opacity-0", "pointer-events-none");
  }

  if (nextBtn) {
    if (step === 3) {
      nextBtn.innerHTML = `<span>Save & Log Transit</span><i data-lucide="check" class="w-4 h-4"></i>`;
    } else {
      nextBtn.innerHTML = `<span>Next</span><i data-lucide="chevron-right" class="w-4 h-4"></i>`;
    }
  }

  const titleEl = document.getElementById("te-step-heading-title");
  const descEl = document.getElementById("te-step-heading-desc");
  if (step === 1) {
    if (titleEl) titleEl.innerText = "Step 1: Mode & Route";
    if (descEl) descEl.innerText = "Select commute mode and origin / destination route.";
  } else if (step === 2) {
    if (titleEl) titleEl.innerText = "Step 2: Fare & Payment";
    if (descEl) descEl.innerText = "Enter fare or fuel amount, vault payment method, and notes.";
  } else if (step === 3) {
    if (titleEl) titleEl.innerText = "Step 3: Review & Submit";
    if (descEl) descEl.innerText = "Verify commute details before logging to ledger.";
    compileTransportPreviewTable();
  }

  updateTransportSidebar();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function updateTransportSidebar() {
  const mode = document.getElementById("te-mode")?.value || "Jeepney Fare";
  const amt = parseFloat(document.getElementById("te-amount")?.value) || 0;
  const modeEl = document.getElementById("te-sidebar-mode");
  if (modeEl) modeEl.innerText = mode;
  const amtEl = document.getElementById("te-sidebar-amount");
  if (amtEl) amtEl.innerText = formatPHP(amt);
}

function navigateTransportStep(delta) {
  if (delta === 1 && transportStep === 1) {
    const route = document.getElementById("te-route")?.value.trim();
    if (!route) {
      showToast("Please enter route or location.", "warning");
      return;
    }
  }
  if (delta === 1 && transportStep === 2) {
    const amt = parseFloat(document.getElementById("te-amount")?.value);
    if (isNaN(amt) || amt <= 0) {
      showToast("Please enter a valid fare or fuel amount.", "warning");
      return;
    }
  }
  if (delta === 1 && transportStep === 3) {
    handleSaveTransportExpense();
    return;
  }
  setTransportStep(transportStep + delta);
}

function compileTransportPreviewTable() {
  const mode = document.getElementById("te-mode")?.value;
  const route = document.getElementById("te-route")?.value.trim();
  const amt = parseFloat(document.getElementById("te-amount")?.value) || 0;
  const method = document.getElementById("te-method")?.value;
  const notes = document.getElementById("te-notes")?.value.trim() || "—";
  const tbody = document.getElementById("te-preview-tbody");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Transit Mode:</td><td class="py-2.5 px-3 font-bold text-slate-900">${mode}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Route / Destination:</td><td class="py-2.5 px-3 font-bold text-slate-800">${route}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Fare / Fuel Amount:</td><td class="py-2.5 px-3 font-black text-slate-900">${formatPHP(amt)}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Wallet:</td><td class="py-2.5 px-3 font-bold text-slate-800">${method || "No wallet"}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Notes:</td><td class="py-2.5 px-3 text-slate-600">${notes}</td></tr>
  `;
}

async function handleSaveTransportExpense() {
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const mode = document.getElementById("te-mode")?.value;
  const route = document.getElementById("te-route")?.value.trim();
  const amount = parseFloat(document.getElementById("te-amount")?.value) || 0;
  const method = document.getElementById("te-method")?.value || "";
  const notes = document.getElementById("te-notes")?.value.trim();
  const todayStr = getTodayString();
  const timeStr = getCleanTimeString();

  if (!ensureWalletFunds(method, amount, "this trip")) return;

  try {
    // 1. Insert into transport_expenses
    const { data: tData, error: tErr } = await localDb.from("transport_expenses").insert([{
      user_id: uid,
      mode,
      route,
      amount,
      payment_method: method,
      notes,
      date: todayStr
    }]).select();

    if (tErr) throw tErr;
    const newId = tData && tData[0] ? tData[0].id : Date.now();

    // 2. Log to expense_ledger with ref tag
    await localDb.from("expense_ledger").insert([{
      user_id: uid,
      date: todayStr,
      time: timeStr,
      category: "Transportation",
      description: `${mode} - ${route} [ref:transport:${newId}]`,
      amount,
      payment_method: method
    }]);

    // 3. Deduct from account vault & log cash outflow (always log outflow in cash_transactions)
    const targetAcc = findWallet(method);
    if (targetAcc) {
      await localDb.from("accounts").update({
        balance: targetAcc.balance - amount
      }).eq("id", targetAcc.id).eq("user_id", uid);
    }

    if (targetAcc) {
      await localDb.from("cash_transactions").insert([{
        user_id: uid,
        type: "Outflow",
        account_id: targetAcc ? targetAcc.id : null,
        account_name: targetAcc ? targetAcc.name : method,
        amount,
        category: "Transportation",
        person: "Household",
        date: todayStr,
        notes: `${mode} (${route})`,
        ref_type: "transport",
        ref_id: newId
      }]);
    }

    closeModal("transport-modal");
    await reloadState();
    showToast(`Logged ${mode} (${formatPHP(amount)}).`, "success");
  } catch (err) {
    console.error("Save transport failed:", err);
    showToast(err.message || "Failed to save transit expense.", "danger");
  }
}





// --- 14. PERSONAL USE ENGINE (3-STEP WIZARD & LIST-ONLY 6-PER-PAGE) ---
let personalStep = 1;

function openPersonalModal() {
  populateAllPaymentMethodDropdowns();
  personalStep = 1;
  const itemEl = document.getElementById("pe-item");
  if (itemEl) itemEl.value = "";
  const priceEl = document.getElementById("pe-price");
  if (priceEl) priceEl.value = "";
  const qtyEl = document.getElementById("pe-qty");
  if (qtyEl) qtyEl.value = "1";
  const notesEl = document.getElementById("pe-notes");
  if (notesEl) notesEl.value = "";
  const prevEl = document.getElementById("pe-total-preview");
  if (prevEl) prevEl.innerText = "₱0.00";

  setPersonalStep(1);
  openModal("personal-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function setPersonalStep(step) {
  personalStep = step;
  [1, 2, 3].forEach(s => {
    const badge = document.getElementById(`pe-step-badge-${s}`);
    const content = document.getElementById(`pe-step-content-${s}`);
    if (s === step) {
      if (badge) badge.className = "w-6 h-6 rounded-full bg-forest-900 text-white flex items-center justify-center font-bold text-[11px] shadow-sm";
      if (content) content.classList.remove("hidden");
    } else {
      if (badge) {
        badge.className = s < step
          ? "w-6 h-6 rounded-full bg-mint-500 text-white flex items-center justify-center font-bold text-[11px]"
          : "w-6 h-6 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center font-bold text-[11px]";
      }
      if (content) content.classList.add("hidden");
    }
  });

  const backBtn = document.getElementById("pe-btn-back");
  const nextBtn = document.getElementById("pe-btn-next");
  if (backBtn) {
    if (step === 1) backBtn.classList.add("opacity-0", "pointer-events-none");
    else backBtn.classList.remove("opacity-0", "pointer-events-none");
  }

  if (nextBtn) {
    if (step === 3) {
      nextBtn.innerHTML = `<span>Save & Log Outlay</span><i data-lucide="check" class="w-4 h-4"></i>`;
    } else {
      nextBtn.innerHTML = `<span>Next</span><i data-lucide="chevron-right" class="w-4 h-4"></i>`;
    }
  }

  const titleEl = document.getElementById("pe-step-heading-title");
  const descEl = document.getElementById("pe-step-heading-desc");
  if (step === 1) {
    if (titleEl) titleEl.innerText = "Step 1: Item & Category";
    if (descEl) descEl.innerText = "Enter the personal item or discretionary want.";
  } else if (step === 2) {
    if (titleEl) titleEl.innerText = "Step 2: Cost & Payment";
    if (descEl) descEl.innerText = "Specify quantity, unit price, and payment account.";
  } else if (step === 3) {
    if (titleEl) titleEl.innerText = "Step 3: Review & Submit";
    if (descEl) descEl.innerText = "Verify total spend before saving to personal ledger.";
    compilePersonalPreviewTable();
  }

  updatePersonalSidebar();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function calcPersonalTotal() {
  const pr = parseFloat(document.getElementById("pe-price")?.value) || 0;
  const qt = parseInt(document.getElementById("pe-qty")?.value) || 1;
  const tot = pr * qt;
  const prev = document.getElementById("pe-total-preview");
  if (prev) prev.innerText = formatPHP(tot);
  updatePersonalSidebar();
  return tot;
}

function updatePersonalSidebar() {
  const item = document.getElementById("pe-item")?.value.trim() || "No item entered";
  const pr = parseFloat(document.getElementById("pe-price")?.value) || 0;
  const qt = parseInt(document.getElementById("pe-qty")?.value) || 1;
  const tot = pr * qt;

  const itemEl = document.getElementById("pe-sidebar-item");
  if (itemEl) itemEl.innerText = item;
  const totEl = document.getElementById("pe-sidebar-total");
  if (totEl) totEl.innerText = formatPHP(tot);
}

function navigatePersonalStep(delta) {
  if (delta === 1 && personalStep === 1) {
    const item = document.getElementById("pe-item")?.value.trim();
    if (!item) {
      showToast("Please enter an item name.", "warning");
      return;
    }
  }
  if (delta === 1 && personalStep === 2) {
    const pr = parseFloat(document.getElementById("pe-price")?.value);
    if (isNaN(pr) || pr <= 0) {
      showToast("Please enter a valid unit price.", "warning");
      return;
    }
  }
  if (delta === 1 && personalStep === 3) {
    handleSavePersonalExpense();
    return;
  }
  setPersonalStep(personalStep + delta);
}

function compilePersonalPreviewTable() {
  const item = document.getElementById("pe-item")?.value.trim();
  const cat = document.getElementById("pe-category")?.value.trim();
  const pr = parseFloat(document.getElementById("pe-price")?.value) || 0;
  const qt = parseInt(document.getElementById("pe-qty")?.value) || 1;
  const tot = pr * qt;
  const method = document.getElementById("pe-method")?.value;
  const notes = document.getElementById("pe-notes")?.value.trim() || "—";
  const tbody = document.getElementById("pe-preview-tbody");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Item / Want:</td><td class="py-2.5 px-3 font-bold text-slate-900">${item}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Category:</td><td class="py-2.5 px-3 font-bold text-slate-800">${cat}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Quantity:</td><td class="py-2.5 px-3 font-bold text-slate-900">${qt}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Unit Price:</td><td class="py-2.5 px-3 font-bold text-slate-900">${formatPHP(pr)}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Total Amount:</td><td class="py-2.5 px-3 font-black text-forest-900 text-sm">${formatPHP(tot)}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Wallet:</td><td class="py-2.5 px-3 font-bold text-slate-800">${method || "No wallet"}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Notes:</td><td class="py-2.5 px-3 text-slate-600">${notes}</td></tr>
  `;
}

async function handleSavePersonalExpense() {
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const item = document.getElementById("pe-item")?.value.trim();
  const price = parseFloat(document.getElementById("pe-price")?.value) || 0;
  const quantity = parseInt(document.getElementById("pe-qty")?.value) || 1;
  const totalAmount = price * quantity;
  const method = document.getElementById("pe-method")?.value || "";
  const notes = document.getElementById("pe-notes")?.value.trim();
  const todayStr = getTodayString();
  const timeStr = getCleanTimeString();

  if (!ensureWalletFunds(method, totalAmount, `${item || "this item"}`)) return;

  try {
    // 1. Insert into personal_expenses
    const { data: pData, error: pErr } = await localDb.from("personal_expenses").insert([{
      user_id: uid,
      person: "Household",
      item,
      price,
      quantity,
      total_amount: totalAmount,
      payment_method: method,
      notes,
      date: todayStr
    }]).select();

    if (pErr) throw pErr;
    const newId = pData && pData[0] ? pData[0].id : Date.now();

    // 2. Log to expense_ledger with ref tag
    await localDb.from("expense_ledger").insert([{
      user_id: uid,
      date: todayStr,
      time: timeStr,
      category: "Personal Use",
      description: `${item} (${quantity}x) [ref:personal:${newId}]`,
      amount: totalAmount,
      payment_method: method
    }]);

    // 3. Deduct from account vault & log cash outflow (always log outflow in cash_transactions)
    const targetAcc = findWallet(method);
    if (targetAcc) {
      await localDb.from("accounts").update({
        balance: targetAcc.balance - totalAmount
      }).eq("id", targetAcc.id).eq("user_id", uid);
    }

    if (targetAcc) {
      await localDb.from("cash_transactions").insert([{
        user_id: uid,
        type: "Outflow",
        account_id: targetAcc ? targetAcc.id : null,
        account_name: targetAcc ? targetAcc.name : method,
        amount: totalAmount,
        category: "Personal Use",
        person: "Household",
        date: todayStr,
        notes: item,
        ref_type: "personal",
        ref_id: newId
      }]);
    }

    closeModal("personal-modal");
    await reloadState();
    showToast(`Logged personal outlay (${formatPHP(totalAmount)}).`, "success");
  } catch (err) {
    console.error("Save personal outlay failed:", err);
    showToast(err.message || "Failed to save personal expense.", "danger");
  }
}





// --- 15. CASH FLOW & VAULT ENGINE (3-STEP INFLOW WIZARD & 6-PER-PAGE LEDGER) ---
let cashFlowStep = 1;

// ---------- Wallets: add, edit, delete, transfer ----------
function openAccountModal(id) {
  const form = document.getElementById("account-form");
  if (form) form.reset();
  const acc = id ? (appState.accounts || []).find(a => String(a.id) === String(id)) : null;
  document.getElementById("acc-id").value = acc ? acc.id : "";
  const title = document.getElementById("acc-modal-title");
  if (title) title.textContent = acc ? `Edit ${acc.name}` : "New wallet";
  const balLabel = document.getElementById("acc-balance-label");
  if (balLabel) balLabel.textContent = acc ? "Current balance (₱)" : "Starting balance (₱)";
  if (acc) {
    document.getElementById("acc-name").value = acc.name;
    document.getElementById("acc-type").value = acc.type;
    document.getElementById("acc-balance").value = acc.balance;
  }
  openModal("account-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

async function handleSaveAccount(e) {
  if (e) e.preventDefault();
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const id = document.getElementById("acc-id")?.value;
  const name = document.getElementById("acc-name")?.value.trim();
  const type = document.getElementById("acc-type")?.value;
  const balance = parseFloat(document.getElementById("acc-balance")?.value) || 0;

  if (!name) {
    showToast("Give the wallet a name.", "warning");
    return;
  }
  const clash = (appState.accounts || []).find(a => a.name.trim().toLowerCase() === name.toLowerCase() && String(a.id) !== String(id));
  if (clash) {
    showErrorPrompt("Name already used", `You already have a wallet called ${clash.name}. Use a different name so records link to the right one.`);
    return;
  }

  try {
    if (id) {
      const acc = (appState.accounts || []).find(a => String(a.id) === String(id));
      await localDb.from("accounts").update({ name, type, balance }).eq("id", id);
      // Records point at wallets by name, so carry a rename over to them
      if (acc && acc.name !== name) {
        const old = acc.name;
        for (const t of ["expense_ledger", "groceries", "recurring_bills", "transport_expenses", "personal_expenses", "piggery_expenses"]) {
          await localDb.from(t).update({ payment_method: name }).eq("payment_method", old);
        }
        await localDb.from("cash_transactions").update({ account_name: name }).eq("account_name", old);
      }
      closeModal("account-modal");
      await reloadState();
      showToast(`Saved ${name}.`, "success");
    } else {
      await localDb.from("accounts").insert([{ user_id: uid, name, type, balance }]);
      closeModal("account-modal");
      await reloadState();
      showToast(`Added ${name}.`, "success");
    }
  } catch (err) {
    console.error("Save account failed:", err);
    showToast(err.message || "Couldn't save the wallet.", "danger");
  }
}

function promptDeleteAccount(id) {
  const acc = (appState.accounts || []).find(a => String(a.id) === String(id));
  if (!acc) return;
  openConfirmModal({
    title: `Delete ${acc.name}?`,
    message: "The wallet is removed. Records that were paid from it stay in your ledger.",
    color: "rose",
    confirmText: "Delete wallet",
    onConfirm: async () => {
      try {
        await localDb.from("accounts").delete().eq("id", id).eq("user_id", currentUser.id);
        await reloadState();
        showToast(`Deleted ${acc.name}.`, "warning");
      } catch (err) {
        showToast(err.message || "Couldn't delete the wallet.", "danger");
      }
    }
  });
}

function openTransferSheet() {
  const accounts = appState.accounts || [];
  if (accounts.length < 2) {
    showErrorPrompt("Add another wallet first", "Transfers move money between two wallets. Add a second wallet, then try again.");
    return;
  }
  const opts = accounts.map(a => `<option value="${a.id}">${a.name} · ${formatPHP(a.balance)}</option>`).join("");
  document.getElementById("tr-from").innerHTML = opts;
  document.getElementById("tr-to").innerHTML = opts;
  document.getElementById("tr-to").selectedIndex = 1;
  document.getElementById("tr-amount").value = "";
  document.getElementById("tr-note").value = "";
  updateTransferHint();
  openSheet("transfer-sheet");
}

function updateTransferHint() {
  const from = (appState.accounts || []).find(a => String(a.id) === document.getElementById("tr-from")?.value);
  const amt = parseFloat(document.getElementById("tr-amount")?.value) || 0;
  const hint = document.getElementById("tr-hint");
  if (!hint || !from) return;
  if (amt > from.balance) {
    hint.className = "text-[12.5px] text-rose-600 font-semibold min-h-[18px]";
    hint.textContent = `${from.name} only has ${formatPHP(from.balance)}.`;
  } else {
    hint.className = "text-[12.5px] text-slate-500 min-h-[18px]";
    hint.textContent = amt > 0 ? `${from.name} will have ${formatPHP(from.balance - amt)} left.` : `${from.name} has ${formatPHP(from.balance)}.`;
  }
}

async function handleSaveTransfer(e) {
  if (e) e.preventDefault();
  const from = (appState.accounts || []).find(a => String(a.id) === document.getElementById("tr-from").value);
  const to = (appState.accounts || []).find(a => String(a.id) === document.getElementById("tr-to").value);
  const amount = parseFloat(document.getElementById("tr-amount").value) || 0;
  const note = document.getElementById("tr-note").value.trim();
  if (!from || !to) return;
  if (from.id === to.id) {
    showToast("Pick two different wallets.", "warning");
    return;
  }
  if (amount <= 0) {
    showToast("Enter an amount to move.", "warning");
    return;
  }
  if (!ensureWalletFunds(from.name, amount, "this transfer")) return;
  try {
    await localDb.from("accounts").update({ balance: from.balance - amount }).eq("id", from.id);
    await localDb.from("accounts").update({ balance: to.balance + amount }).eq("id", to.id);
    await localDb.from("cash_transactions").insert([{
      user_id: currentUser.id,
      type: "Transfer",
      account_id: from.id,
      account_name: from.name,
      amount,
      category: "Transfer",
      person: "Household",
      date: getTodayString(),
      notes: note,
      ref_type: "transfer",
      ref_id: to.id
    }]);
    closeSheets();
    await reloadState();
    showToast(`Moved ${formatPHP(amount)} from ${from.name} to ${to.name}.`, "success");
  } catch (err) {
    showToast(err.message || "Couldn't move the money.", "danger");
  }
}

function promptDeleteTransfer(id) {
  const t = (appState.cashTransactions || []).find(x => String(x.id) === String(id));
  if (!t) return;
  const from = (appState.accounts || []).find(a => String(a.id) === String(t.accountId));
  const to = (appState.accounts || []).find(a => String(a.id) === String(t.refId));
  if (to && !ensureWalletFunds(to.name, t.amount, "undoing this transfer")) return;
  openConfirmModal({
    title: "Undo this transfer?",
    message: `${formatPHP(t.amount)} goes back${from ? ` to ${from.name}` : ""}${to ? ` and comes out of ${to.name}` : ""}.`,
    color: "rose",
    confirmText: "Undo transfer",
    onConfirm: async () => {
      if (from) await localDb.from("accounts").update({ balance: from.balance + Number(t.amount) }).eq("id", from.id);
      if (to) await localDb.from("accounts").update({ balance: to.balance - Number(t.amount) }).eq("id", to.id);
      await localDb.from("cash_transactions").delete().eq("id", t.id);
      await reloadState();
      showToast("Transfer undone.", "warning");
    }
  });
}



function openCashFlowModal() {
  populateAllPaymentMethodDropdowns();
  cashFlowStep = 1;
  const form = document.getElementById("cash-flow-form");
  if (form) form.reset();
  const amtEl = document.getElementById("cf-amount");
  if (amtEl) amtEl.value = "";
  const catEl = document.getElementById("cf-category");
  if (catEl) catEl.value = "";
  const notesEl = document.getElementById("cf-notes");
  if (notesEl) notesEl.value = "";

  setCashFlowStep(1);
  openModal("cash-flow-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function setCashFlowStep(step) {
  cashFlowStep = step;
  [1, 2, 3].forEach(s => {
    const badge = document.getElementById(`cf-step-badge-${s}`);
    const content = document.getElementById(`cf-step-content-${s}`);
    if (s === step) {
      if (badge) badge.className = "w-6 h-6 rounded-full bg-forest-900 text-white flex items-center justify-center font-bold text-[11px] shadow-sm";
      if (content) content.classList.remove("hidden");
    } else {
      if (badge) {
        badge.className = s < step
          ? "w-6 h-6 rounded-full bg-mint-500 text-white flex items-center justify-center font-bold text-[11px]"
          : "w-6 h-6 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center font-bold text-[11px]";
      }
      if (content) content.classList.add("hidden");
    }
  });

  const backBtn = document.getElementById("cf-btn-back");
  const nextBtn = document.getElementById("cf-btn-next");
  if (backBtn) {
    if (step === 1) backBtn.classList.add("opacity-0", "pointer-events-none");
    else backBtn.classList.remove("opacity-0", "pointer-events-none");
  }

  if (nextBtn) {
    if (step === 3) {
      nextBtn.innerHTML = `<span>Save Inflow</span><i data-lucide="check" class="w-4 h-4"></i>`;
    } else {
      nextBtn.innerHTML = `<span>Next</span><i data-lucide="chevron-right" class="w-4 h-4"></i>`;
    }
  }

  const titleEl = document.getElementById("cf-step-heading-title");
  const descEl = document.getElementById("cf-step-heading-desc");
  if (step === 1) {
    if (titleEl) titleEl.innerText = "Step 1: Inflow Source";
    if (descEl) descEl.innerText = "Select or enter the origin of this cash inflow.";
  } else if (step === 2) {
    if (titleEl) titleEl.innerText = "Step 2: Account & Amount";
    if (descEl) descEl.innerText = "Choose the receiving vault and deposited cash amount.";
  } else if (step === 3) {
    if (titleEl) titleEl.innerText = "Step 3: Review & Submit";
    if (descEl) descEl.innerText = "Verify deposit details before saving to vault.";
    compileCashFlowPreviewTable();
  }

  updateCashFlowSidebar();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function updateCashFlowSidebar() {
  const src = document.getElementById("cf-category")?.value.trim() || "No source entered";
  const amt = parseFloat(document.getElementById("cf-amount")?.value) || 0;
  const srcEl = document.getElementById("cf-sidebar-source");
  if (srcEl) srcEl.innerText = src;
  const amtEl = document.getElementById("cf-sidebar-amount");
  if (amtEl) amtEl.innerText = formatPHP(amt);
}

function navigateCashFlowStep(delta) {
  if (delta === 1 && cashFlowStep === 1) {
    const cat = document.getElementById("cf-category")?.value.trim();
    if (!cat) {
      showToast("Please enter an inflow source / category.", "warning");
      return;
    }
  }
  if (delta === 1 && cashFlowStep === 2) {
    const amt = parseFloat(document.getElementById("cf-amount")?.value);
    if (isNaN(amt) || amt <= 0) {
      showToast("Please enter a valid inflow amount.", "warning");
      return;
    }
  }
  if (delta === 1 && cashFlowStep === 3) {
    handleSaveCashFlow();
    return;
  }
  setCashFlowStep(cashFlowStep + delta);
}

function compileCashFlowPreviewTable() {
  const cat = document.getElementById("cf-category")?.value.trim();
  const acc = document.getElementById("cf-account")?.value;
  const amt = parseFloat(document.getElementById("cf-amount")?.value) || 0;
  const notes = document.getElementById("cf-notes")?.value.trim() || "—";
  const tbody = document.getElementById("cf-preview-tbody");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Flow Direction:</td><td class="py-2.5 px-3 font-bold text-emerald-600">Inflow (+)</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Source / Category:</td><td class="py-2.5 px-3 font-bold text-slate-900">${cat}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Destination Account:</td><td class="py-2.5 px-3 font-bold text-slate-800">${acc}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Inflow Amount:</td><td class="py-2.5 px-3 font-black text-emerald-600 text-sm">${formatPHP(amt)}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Remarks:</td><td class="py-2.5 px-3 text-slate-600">${notes}</td></tr>
  `;
}

async function handleSaveCashFlow() {
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const accName = document.getElementById("cf-account")?.value;
  const amount = parseFloat(document.getElementById("cf-amount")?.value) || 0;
  const category = document.getElementById("cf-category")?.value.trim();
  const notes = document.getElementById("cf-notes")?.value.trim();
  const todayStr = getTodayString();

  const targetAcc = findWallet(accName);
  const accId = targetAcc ? targetAcc.id : null;
  if (amount <= 0) {
    showToast("Enter how much came in.", "warning");
    return;
  }

  try {
    // 1. Insert Inflow into cash_transactions
    const { data: ctData, error: ctErr } = await localDb.from("cash_transactions").insert([{
      user_id: uid,
      type: "Inflow",
      account_id: accId,
      account_name: accName,
      amount,
      category,
      person: "Household",
      date: todayStr,
      notes,
      ref_type: "cash_inflow"
    }]).select();

    if (ctErr) throw ctErr;
    const newCtId = ctData && ctData[0] ? ctData[0].id : Date.now();

    // 2. Increment Account Balance
    if (targetAcc) {
      await localDb.from("accounts").update({
        balance: targetAcc.balance + amount
      }).eq("id", targetAcc.id).eq("user_id", uid);
    }

    // 3. Log Inflow into expense_ledger so Expense Log records all entries across tabs
    await localDb.from("expense_ledger").insert([{
      user_id: uid,
      date: todayStr,
      time: getCleanTimeString(),
      category: "Cash Inflow",
      description: `Money in: ${category || "Deposit"}${accName ? ` (${accName})` : ""}${notes ? ` - ${notes}` : ""} [ref:cashflow:${newCtId}]`,
      amount,
      payment_method: accName
    }]);

    closeModal("cash-flow-modal");
    await reloadState();
    showToast(`Recorded ${formatPHP(amount)} coming in${accName ? ` to ${accName}` : ""}.`, "success");
  } catch (err) {
    console.error("Save cash flow failed:", err);
    showToast(err.message || "Failed to log inflow.", "danger");
  }
}



// Wallet activity: only money that actually moved in or out of a wallet.
// Records not linked to a wallet stay in the ledger but not here.
function getUnifiedCashTransactionsList() {
  return [...(appState.cashTransactions || [])];
}





function inspectTransportDetail(id) {
  const t = (appState.transportExpenses || []).find(x => String(x.id) === String(id));
  if (!t) return;
  if (typeof openExpenseDetailModalCustom === "function") {
    openExpenseDetailModalCustom({
      id: t.id,
      desc: `${t.route || 'Transit'} (${t.mode || 'Commute'})`,
      date: t.date,
      category: "Transportation",
      method: t.method || "Cash",
      amount: t.amount,
      items: [{
        name: t.route || t.mode || "Transit",
        category: t.mode || "Transportation",
        quantity: 1,
        price: t.amount,
        desc: t.notes || `Transit via ${t.mode}`
      }]
    });
  }
}

function inspectPersonalDetail(id) {
  const p = (appState.personalExpenses || []).find(x => String(x.id) === String(id));
  if (!p) return;
  if (typeof openExpenseDetailModalCustom === "function") {
    openExpenseDetailModalCustom({
      id: p.id,
      desc: `${p.item || 'Personal Outflow'}`,
      date: p.date,
      category: "Personal Use",
      method: p.method || "Cash",
      amount: p.totalAmount,
      items: [{
        name: p.item || "Personal Item",
        category: `Personal: ${p.person || 'Household'}`,
        quantity: p.quantity || 1,
        price: p.totalAmount,
        desc: p.notes || ""
      }]
    });
  }
}

// Aliases for inline handlers and window exports
function promptDeleteTransportExpense(id) {
  executeUniversalCascadeDelete({ domain: 'transport', id });
}
const updatePersonalModalTotal = updatePersonalSidebar;
function promptDeletePersonalExpense(id) {
  executeUniversalCascadeDelete({ domain: 'personal', id });
}
function promptDeleteCashTransaction(id) {
  executeUniversalCascadeDelete({ domain: 'cashflow', id });
}


