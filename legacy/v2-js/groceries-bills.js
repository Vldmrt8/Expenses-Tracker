// --- 9. DASHBOARD ENGINE ---
function calculateBillProximity(dueDateStr) {
  if (!dueDateStr) return 0;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = parseLocalDate(dueDateStr);
  if (!due) return 0;
  due.setHours(0, 0, 0, 0);
  return Math.ceil((due - today) / (1000 * 60 * 60 * 24));
}

// Helper for bills due countdown








function runBillCycleResetChecks() {
  const now = new Date();
  const uid = currentUser?.id;
  (appState.bills || []).forEach(async (bill) => {
    if (bill.frequency === "One-Time") return;
    if (bill.status === "Paid" && bill.paidAt) {
      const hoursSince = (now.getTime() - bill.paidAt) / (1000 * 60 * 60);
      if (hoursSince >= 24) {
        const currentDue = parseLocalDate(bill.dueDate) || new Date();
        if (bill.frequency === "Daily") currentDue.setDate(currentDue.getDate() + 1);
        else if (bill.frequency === "Weekly") currentDue.setDate(currentDue.getDate() + 7);
        else if (bill.frequency === "Monthly") currentDue.setMonth(currentDue.getMonth() + 1);
        else if (bill.frequency === "Yearly") currentDue.setFullYear(currentDue.getFullYear() + 1);
        bill.dueDate = formatLocalDate(currentDue);
        bill.status = "Pending";
        bill.paidAt = null;

        if (localDb && uid) {
          try {
            await localDb.from("recurring_bills").update({
              status: "Pending",
              due_date: bill.dueDate,
              paid_at: null
            }).eq("id", bill.id).eq("user_id", uid);
          } catch(e) {
            console.warn("Bill cycle reset sync error:", e);
          }
        }
      }
    }
  });
}

// --- 10. BUDGET CEILING ENGINE ---
function openBudgetCeilingModal() {
  const inputEl = document.getElementById("ceiling-input-val");
  if (inputEl) inputEl.value = appState.monthlyPool || 40000;
  updateCeilingModalPreview();
  openModal("budget-ceiling-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function setCeilingPreset(val) {
  const inputEl = document.getElementById("ceiling-input-val");
  if (inputEl) { inputEl.value = val; updateCeilingModalPreview(); }
}

function updateCeilingModalPreview() {
  const inputVal = parseFloat(document.getElementById("ceiling-input-val")?.value) || 0;
  const curMonth = getCurrentMonthString();
  const monthExpenses = (appState.expenses || []).filter(e => (e.date || "").startsWith(curMonth));
  const totalSpent = monthExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const remaining = inputVal - totalSpent;
  const spentEl = document.getElementById("ceiling-modal-spent");
  if (spentEl) spentEl.innerText = formatPHP(totalSpent);
  const remEl = document.getElementById("ceiling-modal-remaining");
  if (remEl) {
    remEl.innerText = formatPHP(remaining);
    remEl.className = `font-black text-sm ${remaining < 0 ? 'text-rose-600' : 'text-forest-900'}`;
  }
}

async function saveBudgetCeilingFromModal() {
  if (!localDb || !currentUser) {
    const inputVal = parseFloat(document.getElementById("ceiling-input-val")?.value);
    if (!isNaN(inputVal) && inputVal >= 0) {
      appState.monthlyPool = inputVal;
      closeModal("budget-ceiling-modal");
      renderOverview();
      showToast(`Budget ceiling set to ${formatPHP(inputVal)}`, "success");
    }
    return;
  }
  const inputVal = parseFloat(document.getElementById("ceiling-input-val")?.value);
  if (isNaN(inputVal) || inputVal < 0) return;
  try {
    await localDb.from("system_settings").upsert({
      user_id: currentUser.id,
      key: "monthly_expense_pool",
      value: inputVal
    }, { onConflict: "user_id,key" });
    appState.monthlyPool = inputVal;
    closeModal("budget-ceiling-modal");
    await reloadState();
    showToast(`Budget ceiling updated to ${formatPHP(inputVal)}`, "success");
  } catch (err) {
    showToast(err.message || "Failed to save ceiling.", "danger");
  }
}

// --- 11. GROCERIES ENGINE (LIST-ONLY WITH RELATIVE DATES & 6-PER-PAGE) ---












function openEditGroceryModal(id) {
  const item = (appState.groceries || []).find(g => String(g.id) === String(id));
  if (!item) return;

  document.getElementById("eg-id").value = item.id;
  const nameInput = document.getElementById("eg-name");
  if (nameInput) {
    nameInput.value = item.name;
    nameInput.readOnly = false;
  }
  const formerText = document.getElementById("eg-former-name");
  if (formerText) formerText.innerText = `Formerly: ${item.name}`;

  const costInput = document.getElementById("eg-cost");
  if (costInput) costInput.value = item.estPrice || item.initialPrice || "";

  const notesInput = document.getElementById("eg-notes");
  if (notesInput) notesInput.value = item.description || "";

  const lastRestockedEl = document.getElementById("eg-last-restocked");
  if (lastRestockedEl) lastRestockedEl.innerText = formatRelativeDate(item.lastBought);

  openModal("edit-grocery-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

async function handleSaveGroceryEdit(e) {
  if (e) e.preventDefault();
  if (!localDb || !currentUser) return;

  const id = document.getElementById("eg-id")?.value;
  const name = document.getElementById("eg-name")?.value.trim();
  const cost = parseFloat(document.getElementById("eg-cost")?.value) || 0;
  const notes = document.getElementById("eg-notes")?.value.trim() || "";

  if (!id || !name) {
    showToast("Item name is required.", "warning");
    return;
  }

  try {
    await localDb.from("groceries").update({
      name,
      est_price: cost,
      description: notes
    }).eq("id", id).eq("user_id", currentUser.id);

    closeModal("edit-grocery-modal");
    await reloadState();
    showToast("Updated grocery item.", "success");
  } catch (err) {
    console.error("Save grocery edit failed:", err);
    showToast(err.message || "Failed to update item.", "danger");
  }
}

// --- RESTOCK BUNDLE WIZARD ---
let groceryStep = 1;
let bundleCounter = 0;

function setGroceryStep(step) {
  groceryStep = step;
  [1, 2, 3].forEach(s => {
    const badge = document.getElementById(`step-badge-${s}`);
    const content = document.getElementById(`step-content-${s}`);
    if (s === step) {
      if (badge) {
        badge.className = "w-6 h-6 rounded-full bg-forest-900 text-white flex items-center justify-center font-bold text-[11px] shadow-sm";
      }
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

  const backBtn = document.getElementById("bundle-btn-back");
  const nextBtn = document.getElementById("bundle-btn-next");
  if (backBtn) {
    if (step === 1) {
      backBtn.classList.add("opacity-0", "pointer-events-none");
    } else {
      backBtn.classList.remove("opacity-0", "pointer-events-none");
    }
  }

  if (nextBtn) {
    if (step === 3) {
      nextBtn.innerHTML = `<span>Submit Haul</span><i data-lucide="check" class="w-4 h-4"></i>`;
    } else {
      nextBtn.innerHTML = `<span>Next</span><i data-lucide="chevron-right" class="w-4 h-4"></i>`;
    }
  }

  const titleEl = document.getElementById("step-heading-title");
  const descEl = document.getElementById("step-heading-desc");
  if (step === 1) {
    if (titleEl) titleEl.innerText = "Step 1: Haul Information";
    if (descEl) descEl.innerText = "Specify bundle trip title and payment vault.";
  } else if (step === 2) {
    if (titleEl) titleEl.innerText = "Step 2: Items Entry";
    if (descEl) descEl.innerText = "Add products, category, quantity, price, and notes.";
  } else if (step === 3) {
    if (titleEl) titleEl.innerText = "Step 3: Review & Submit";
    if (descEl) descEl.innerText = "Verify total spend and items before saving to ledger.";
    compileBundlePreviewTable();
  }

  if (typeof lucide !== "undefined") lucide.createIcons();
}

function navigateGroceryStep(delta) {
  if (delta === 1 && groceryStep === 2) {
    const valid = compileBundlePreviewTable();
    if (!valid) {
      showToast("Please enter at least one valid item with name and price.", "warning");
      return;
    }
  }
  if (delta === 1 && groceryStep === 3) {
    saveBundleRestock();
    return;
  }
  setGroceryStep(groceryStep + delta);
}

function openBundleModal() {
  populateAllPaymentMethodDropdowns();
  groceryStep = 1;
  const container = document.getElementById("bundle-items-rows-container");
  if (container) container.innerHTML = "";
  bundleCounter = 0;
  addBundleRow();
  setGroceryStep(1);
  openModal("bundle-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function addBundleRow() {
  const container = document.getElementById("bundle-items-rows-container");
  if (!container) return;
  bundleCounter++;
  const rowId = `bundle-card-${bundleCounter}`;
  const card = document.createElement("div");
  card.id = rowId;
  card.className = "bg-slate-50/80 p-4 rounded-2xl border border-slate-200/90 space-y-3 relative";
  card.innerHTML = `
    <div class="flex justify-between items-center pb-2 border-b border-slate-200/60">
      <span class="text-[10px] font-black uppercase text-slate-400">Item #${bundleCounter}</span>
      ${bundleCounter > 1 ? `<button type="button" onclick="document.getElementById('${rowId}').remove(); updateBundleTotal();" class="text-rose-600 text-xs font-bold cursor-pointer">Remove</button>` : ""}
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label class="block text-[10px] font-bold text-slate-700 mb-1">Item Name *</label>
        <input type="text" required class="item-name-input w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-forest-900 focus:outline-none" placeholder="e.g. Eggs, Coffee, Rice" />
      </div>
      <div>
        <label class="block text-[10px] font-bold text-slate-700 mb-1">Category *</label>
        <select class="item-category-input w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-forest-900 focus:outline-none">
          ${standardCategories.map(c => `<option value="${c}">${c}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div>
        <label class="block text-[10px] font-bold text-slate-700 mb-1">Quantity *</label>
        <input type="number" min="1" value="1" class="item-qty-input w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-black focus:ring-2 focus:ring-forest-900 focus:outline-none" />
      </div>
      <div>
        <label class="block text-[10px] font-bold text-slate-700 mb-1">Price (₱) *</label>
        <input type="number" step="0.01" required oninput="updateBundleTotal()" class="item-price-input w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-black focus:ring-2 focus:ring-forest-900 focus:outline-none" placeholder="0.00" />
      </div>
      <div>
        <label class="block text-[10px] font-bold text-slate-700 mb-1">Notes / Specifications</label>
        <input type="text" class="item-notes-input w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-forest-900 focus:outline-none" placeholder="Brand, size..." />
      </div>
    </div>
  `;
  container.appendChild(card);
  updateBundleTotal();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function removeBundleRow(rowId) {
  const el = document.getElementById(rowId);
  if (el) el.remove();
  updateBundleTotal();
}

function updateBundleTotal() {
  let tot = 0;
  let cnt = 0;
  document.querySelectorAll(".item-price-input").forEach(i => {
    const v = parseFloat(i.value);
    if (!isNaN(v)) {
      tot += v;
      cnt++;
    }
  });
  const totalEl = document.getElementById("bundle-total-display");
  if (totalEl) totalEl.innerText = formatPHP(tot);
  const cntEl = document.getElementById("bundle-item-counter");
  if (cntEl) cntEl.innerText = `${cnt} items entered`;
  return tot;
}

function compileBundlePreviewTable() {
  const cards = document.querySelectorAll("#bundle-items-rows-container > div");
  const tbody = document.getElementById("bundle-preview-table-body");
  if (!tbody || cards.length === 0) return false;
  tbody.innerHTML = "";
  let valid = false;

  cards.forEach(card => {
    const name = card.querySelector(".item-name-input")?.value.trim();
    const price = parseFloat(card.querySelector(".item-price-input")?.value);
    const cat = card.querySelector(".item-category-input")?.value.trim();
    const qty = parseInt(card.querySelector(".item-qty-input")?.value) || 1;
    const notes = card.querySelector(".item-notes-input")?.value.trim() || "—";
    if (name && !isNaN(price) && price > 0) {
      valid = true;
      tbody.innerHTML += `
        <tr>
          <td class="py-2.5 px-3 font-bold text-slate-900">${name}</td>
          <td class="py-2.5 px-3 text-slate-500">${cat}</td>
          <td class="py-2.5 px-3 text-center font-bold">${qty}</td>
          <td class="py-2.5 px-3 text-slate-500">${notes}</td>
          <td class="py-2.5 px-3 text-right font-black text-slate-900">${formatPHP(price)}</td>
        </tr>
      `;
    }
  });
  return valid;
}

async function saveBundleRestock() {
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const cards = document.querySelectorAll("#bundle-items-rows-container > div");
  const title = document.getElementById("bundle-trip-title")?.value.trim() || "Grocery Haul";
  const method = document.getElementById("bundle-payment-method")?.value || "";
  const todayStr = getTodayString();
  const timeStr = getCleanTimeString();

  const itemsToSave = [];
  let totalBundleCost = 0;

  cards.forEach(card => {
    const name = card.querySelector(".item-name-input")?.value.trim();
    const price = parseFloat(card.querySelector(".item-price-input")?.value);
    const cat = card.querySelector(".item-category-input")?.value.trim() || "Pantry Staples";
    const qty = parseInt(card.querySelector(".item-qty-input")?.value) || 1;
    const notes = card.querySelector(".item-notes-input")?.value.trim() || "";

    if (name && !isNaN(price) && price > 0) {
      totalBundleCost += price;
      itemsToSave.push({ name, cat, qty, price, notes });
    }
  });

  if (itemsToSave.length === 0) {
    showToast("No valid items to save.", "warning");
    return;
  }
  if (!ensureWalletFunds(method, totalBundleCost, "this grocery run")) return;

  try {
    // 1. Upsert or insert into groceries table
    for (const it of itemsToSave) {
      const existing = (appState.groceries || []).find(g => (g.name || "").toLowerCase() === it.name.toLowerCase());
      if (existing) {
        await localDb.from("groceries").update({
          est_price: it.price,
          last_bought: todayStr,
          last_quantity: it.qty,
          category: it.cat,
          description: it.notes || existing.description,
          payment_method: method
        }).eq("id", existing.id).eq("user_id", uid);
      } else {
        await localDb.from("groceries").insert([{
          user_id: uid,
          name: it.name,
          category: it.cat,
          initial_price: it.price,
          est_price: it.price,
          last_bought: todayStr,
          est_depletion: getFutureDate(30), // Satisfies NOT NULL constraint on groceries table
          last_quantity: it.qty,
          description: it.notes,
          payment_method: method
        }]);
      }
    }

    // 2. Log receipt to expense_ledger
    const receiptDesc = `${title} (${itemsToSave.length} items)`;
    const { data: elRows, error: elErr } = await localDb.from("expense_ledger").insert([{
      user_id: uid,
      date: todayStr,
      time: timeStr,
      category: "Groceries",
      description: receiptDesc,
      amount: totalBundleCost,
      payment_method: method
    }]).select();

    if (elErr) throw elErr;
    const newExpenseId = elRows && elRows[0] ? elRows[0].id : Date.now();

    // 2b. Insert each item into public.expense_items
    if (newExpenseId && itemsToSave.length > 0) {
      const expenseItemRows = itemsToSave.map(it => ({
        user_id: uid,
        expense_id: newExpenseId,
        name: it.name,
        category: it.cat || it.category || "Pantry Staples",
        price: Number(it.price || 0),
        quantity: Number(it.qty || it.quantity || 1),
        description: it.notes || ""
      }));
      const { error: itemsErr } = await localDb.from("expense_items").insert(expenseItemRows);
      if (itemsErr) console.warn("Failed saving rows to expense_items:", itemsErr);

      // Keep local state in sync
      if (!appState.expenseItems) appState.expenseItems = [];
      expenseItemRows.forEach((row, idx) => {
        appState.expenseItems.push({ ...row, id: Date.now() + idx });
      });
    }

    // 3. Deduct from account vault & log cash outflow (always log outflow in cash_transactions)
    const targetAcc = findWallet(method);
    if (targetAcc) {
      await localDb.from("accounts").update({
        balance: targetAcc.balance - totalBundleCost
      }).eq("id", targetAcc.id).eq("user_id", uid);
    }

    if (targetAcc) {
      await localDb.from("cash_transactions").insert([{
        user_id: uid,
        type: "Outflow",
        account_id: targetAcc ? targetAcc.id : null,
        account_name: targetAcc ? targetAcc.name : method,
        amount: totalBundleCost,
        category: "Groceries",
        person: "Household",
        date: todayStr,
        notes: title,
        ref_type: "grocery",
        ref_id: elRows && elRows[0] ? elRows[0].id : null
      }]);
    }

    const grocMonthFilter = document.getElementById("grocery-month-filter");
    if (grocMonthFilter) grocMonthFilter.value = todayStr.slice(0, 7);

    closeModal("bundle-modal");
    await reloadState();
    showToast(`Logged ${itemsToSave.length} grocery items (${formatPHP(totalBundleCost)}).`, "success");
  } catch (err) {
    console.error("Bundle restock save failed:", err);
    showToast(err.message || "Failed to record bundle.", "danger");
  }
}

// --- 12. RECURRING BILLS ENGINE (LIST-ONLY WITH 6-PER-PAGE & DUE DATE ONLY) ---
let billStep = 1;







function openAddBillModal() {
  populateAllPaymentMethodDropdowns();
  billStep = 1;
  document.getElementById("bf-id").value = "";
  document.getElementById("bf-name").value = "";
  document.getElementById("bf-frequency").value = "Monthly";
  document.getElementById("bf-budgeted").value = "";
  document.getElementById("bf-actual").value = "";
  document.getElementById("bf-duedate").value = getTodayString();
  document.getElementById("bill-modal-title").innerText = "Add Recurring Bill";
  setBillStep(1);
  openModal("bill-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function openEditBillModal(id) {
  populateAllPaymentMethodDropdowns();
  const b = (appState.bills || []).find(x => String(x.id) === String(id));
  if (!b) return;

  billStep = 1;
  document.getElementById("bf-id").value = b.id;
  document.getElementById("bf-name").value = b.name;
  document.getElementById("bf-frequency").value = b.frequency || "Monthly";
  document.getElementById("bf-budgeted").value = b.budgeted || "";
  document.getElementById("bf-actual").value = b.actual || "";
  document.getElementById("bf-duedate").value = b.dueDate || getFutureDate(7);
  if (b.paymentMethod) document.getElementById("bf-method").value = b.paymentMethod;
  document.getElementById("bill-modal-title").innerText = "Edit Recurring Bill";
  setBillStep(1);
  openModal("bill-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function setBillStep(step) {
  billStep = step;
  [1, 2, 3].forEach(s => {
    const badge = document.getElementById(`bill-step-badge-${s}`);
    const content = document.getElementById(`bill-step-content-${s}`);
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

  const backBtn = document.getElementById("bill-btn-back");
  const nextBtn = document.getElementById("bill-btn-next");
  if (backBtn) {
    if (step === 1) backBtn.classList.add("opacity-0", "pointer-events-none");
    else backBtn.classList.remove("opacity-0", "pointer-events-none");
  }

  if (nextBtn) {
    if (step === 3) {
      nextBtn.innerHTML = `<span>Save Bill</span><i data-lucide="check" class="w-4 h-4"></i>`;
    } else {
      nextBtn.innerHTML = `<span>Next</span><i data-lucide="chevron-right" class="w-4 h-4"></i>`;
    }
  }

  const titleEl = document.getElementById("bill-step-heading-title");
  const descEl = document.getElementById("bill-step-heading-desc");
  if (step === 1) {
    if (titleEl) titleEl.innerText = "Step 1: Bill Identity";
    if (descEl) descEl.innerText = "Enter obligation name, recurring cadence, and payment method.";
  } else if (step === 2) {
    if (titleEl) titleEl.innerText = "Step 2: Schedule & Budget";
    if (descEl) descEl.innerText = "Specify budgeted amount, statement (if received), and due date.";
  } else if (step === 3) {
    if (titleEl) titleEl.innerText = "Step 3: Review & Finalize";
    if (descEl) descEl.innerText = "Verify bill parameters before saving to ledger.";
    compileBillPreviewTable();
  }

  updateBillSidebar();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function navigateBillStep(delta) {
  if (delta === 1 && billStep === 1) {
    const name = document.getElementById("bf-name")?.value.trim();
    if (!name) {
      showToast("Please enter a bill name.", "warning");
      return;
    }
  }
  if (delta === 1 && billStep === 2) {
    const bud = parseFloat(document.getElementById("bf-budgeted")?.value);
    const due = document.getElementById("bf-duedate")?.value;
    if (isNaN(bud) || bud <= 0) {
      showToast("Please enter a valid budgeted amount.", "warning");
      return;
    }
    if (!due) {
      showToast("Please choose a calendar due date.", "warning");
      return;
    }
  }
  if (delta === 1 && billStep === 3) {
    handleSaveBill();
    return;
  }
  setBillStep(billStep + delta);
}

function updateBillSidebar() {
  const bud = parseFloat(document.getElementById("bf-budgeted")?.value) || 0;
  const freq = document.getElementById("bf-frequency")?.value || "Monthly";
  const budEl = document.getElementById("bill-sidebar-budget");
  if (budEl) budEl.innerText = formatPHP(bud);
  const freqEl = document.getElementById("bill-sidebar-freq");
  if (freqEl) freqEl.innerText = `${freq} schedule`;
}

function compileBillPreviewTable() {
  const name = document.getElementById("bf-name")?.value.trim();
  const freq = document.getElementById("bf-frequency")?.value;
  const method = document.getElementById("bf-method")?.value;
  const bud = parseFloat(document.getElementById("bf-budgeted")?.value) || 0;
  const act = parseFloat(document.getElementById("bf-actual")?.value) || null;
  const due = document.getElementById("bf-duedate")?.value;
  const tbody = document.getElementById("bill-preview-table-body");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Bill Name:</td><td class="py-2.5 px-3 font-bold text-slate-900">${name}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Frequency:</td><td class="py-2.5 px-3 font-bold text-forest-900">${freq}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Calendar Due Date:</td><td class="py-2.5 px-3 font-bold text-slate-800">${due}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Budgeted Baseline:</td><td class="py-2.5 px-3 font-black text-slate-900">${formatPHP(bud)}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Statement Amount:</td><td class="py-2.5 px-3 font-bold text-slate-700">${act ? formatPHP(act) : "Pending Statement"}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Wallet:</td><td class="py-2.5 px-3 font-bold text-slate-800">${method || "No wallet"}</td></tr>
  `;
}

async function handleSaveBill() {
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const id = document.getElementById("bf-id")?.value;
  const name = document.getElementById("bf-name")?.value.trim();
  const freq = document.getElementById("bf-frequency")?.value;
  const method = document.getElementById("bf-method")?.value;
  const bud = parseFloat(document.getElementById("bf-budgeted")?.value) || 0;
  const act = parseFloat(document.getElementById("bf-actual")?.value) || null;
  const due = document.getElementById("bf-duedate")?.value;

  try {
    if (id) {
      const { data, error } = await localDb.from("recurring_bills").update({
        name,
        frequency: freq,
        budgeted: bud,
        actual: act,
        due_date: due,
        payment_method: method
      }).eq("id", id).select();
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("That recurring bill was not found on this device. It may already be deleted.");
      }
      showToast("Updated bill.", "success");
    } else {
      const { data, error } = await localDb.from("recurring_bills").insert([{
        user_id: uid,
        name,
        frequency: freq,
        status: "Pending", // Strictly defaults to Pending
        budgeted: bud,
        actual: act,
        start_date: getTodayString(),
        due_date: due,
        payment_method: method
      }]).select();
      if (error) throw error;
      showToast("Added new recurring obligation.", "success");
    }

    closeModal("bill-modal");
    await reloadState();
  } catch (err) {
    console.error("Save bill failed:", err);
    showToast(err.message || "Failed to save bill.", "danger");
  }
}

async function promptPayBill(id) {
  const b = (appState.bills || []).find(x => String(x.id) === String(id));
  if (!b) return;
  const amt = b.actual || b.budgeted;
  if (!ensureWalletFunds(b.paymentMethod, amt, `${b.name}`)) return;
  const payFrom = findWallet(b.paymentMethod);

  openConfirmModal({
    title: `Pay ${b.name}?`,
    message: payFrom
      ? `${formatPHP(amt)} will be taken from ${payFrom.name} (balance ${formatPHP(payFrom.balance)}). The bill then moves to its next due date.`
      : `${formatPHP(amt)} will be recorded as paid (not linked to a wallet). The bill then moves to its next due date.`,
    color: "forest",
    confirmText: "Pay bill",
    iconName: "check-circle",
    onConfirm: async () => {
      try {
        const uid = currentUser.id;
        const todayStr = getTodayString();
        const timeStr = getCleanTimeString();

        // 1. Update bill status to Paid
        await localDb.from("recurring_bills").update({
          status: "Paid",
          paid_at: new Date().toISOString()
        }).eq("id", id).eq("user_id", uid);

        // 2. Log to expense_ledger
        await localDb.from("expense_ledger").insert([{
          user_id: uid,
          date: todayStr,
          time: timeStr,
          category: "Utilities & Bills",
          description: `Bill Payment: ${b.name} (${b.frequency}) [ref:bill:${b.id}]`,
          amount: amt,
          payment_method: b.paymentMethod || ""
        }]);

        // 3. Deduct from account vault & log cash outflow
        const acc = findWallet((b.paymentMethod || ""));
        if (acc) {
          await localDb.from("accounts").update({
            balance: acc.balance - amt
          }).eq("id", acc.id).eq("user_id", uid);
        }

        if (acc) {
          await localDb.from("cash_transactions").insert([{
            user_id: uid,
            type: "Outflow",
            account_id: acc ? acc.id : null,
            account_name: acc ? acc.name : (b.paymentMethod || "Online Banking"),
            amount: amt,
            category: "Utilities & Bills",
            person: "Household",
            date: todayStr,
            notes: `Paid ${b.name}`,
            ref_type: "bill",
            ref_id: b.id
          }]);
        }

        await reloadState();
        showToast(`Paid ${b.name} (${formatPHP(amt)})`, "success");
      } catch (err) {
        console.error("Pay bill failed:", err);
        showToast(err.message || "Failed to pay bill.", "danger");
      }
    }
  });
}





// Aliases for inline handlers and window exports
const promptSubmitBundle = saveBundleRestock;
function promptDeleteGrocery(id) {
  executeUniversalCascadeDelete({ domain: 'grocery', id });
}
const submitBillForm = handleSaveBill;
function promptDeleteBill(id) {
  executeUniversalCascadeDelete({ domain: 'bill', id });
}


