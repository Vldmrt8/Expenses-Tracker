// --- 16. BABOY & LAWOG ENGINE (3 SUBTABS, INTEGRATED LEDGER, AUTOMATED FEED DEDUCTION) ---
let currentPiggerySubtab = "dashboard";
let pigStep = 1;
let feedRestockStep = 1;





// 1. Integrated Piggery Expense Ledger (Embedded in Dashboard)




// 2. Daily Ration Guide (Ration Config & Pigs List Table)
function openRationConfigModal() {
  const r = appState.piggeryRation || {
    numPigs: 5,
    morningKg: 2.5,
    afternoonKg: 2.5,
    snackKg: 1.0,
    snackDesc: "Rice bran (Tahop) with chopped greens"
  };
  const pigsCountEl = document.getElementById("rc-pigs-count");
  const morningEl = document.getElementById("rc-morning-kg");
  const afternoonEl = document.getElementById("rc-afternoon-kg");
  const snackEl = document.getElementById("rc-snack-kg");
  const snackDescEl = document.getElementById("rc-snack-desc");

  if (pigsCountEl) pigsCountEl.value = r.numPigs || (appState.pigs?.length || 5);
  if (morningEl) morningEl.value = r.morningKg !== undefined ? r.morningKg : 2.5;
  if (afternoonEl) afternoonEl.value = r.afternoonKg !== undefined ? r.afternoonKg : 2.5;
  if (snackEl) snackEl.value = r.snackKg !== undefined ? r.snackKg : 1.0;
  if (snackDescEl) snackDescEl.value = r.snackDesc || "Rice bran (Tahop) with chopped greens";

  updateRationPreview();
  openModal("ration-config-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function updateRationPreview() {
  const numPigs = parseInt(document.getElementById("rc-pigs-count")?.value) || 1;
  const morning = parseFloat(document.getElementById("rc-morning-kg")?.value) || 0;
  const afternoon = parseFloat(document.getElementById("rc-afternoon-kg")?.value) || 0;
  const snack = parseFloat(document.getElementById("rc-snack-kg")?.value) || 0;

  const dailyTotal = morning + afternoon + snack;
  const perHead = numPigs > 0 ? dailyTotal / numPigs : 0;

  const dailyTotalEl = document.getElementById("rc-preview-daily-total");
  const perHeadEl = document.getElementById("rc-preview-per-head");
  if (dailyTotalEl) dailyTotalEl.innerText = `${dailyTotal.toFixed(1)} KG / day`;
  if (perHeadEl) perHeadEl.innerText = `${perHead.toFixed(2)} KG / pig`;
}

async function handleSaveRationConfig(e) {
  if (e && typeof e.preventDefault === "function") e.preventDefault();
  const numPigs = parseInt(document.getElementById("rc-pigs-count")?.value) || 1;
  const morningKg = parseFloat(document.getElementById("rc-morning-kg")?.value) || 0;
  const afternoonKg = parseFloat(document.getElementById("rc-afternoon-kg")?.value) || 0;
  const snackKg = parseFloat(document.getElementById("rc-snack-kg")?.value) || 0;
  const snackDesc = (document.getElementById("rc-snack-desc")?.value || "").trim();

  const rationObj = {
    numPigs,
    morningKg,
    afternoonKg,
    snackKg,
    snackDesc,
  };
  appState.piggeryRation = rationObj;

  if (localDb && currentUser) {
    try {
      await localDb.from("system_settings").upsert({
        user_id: currentUser.id,
        key: "piggery_ration",
        value: rationObj
      }, { onConflict: "user_id,key" });
    } catch (err) {
      console.error("Failed to save piggery_ration:", err);
    }
  }

  closeModal("ration-config-modal");
  renderPiggeryStats();
  showToast("Updated daily lawog feeding schedule!", "success");
}





function openAddPigModal() {
  pigStep = 1;
  document.getElementById("pig-id").value = "";
  document.getElementById("pig-name").value = "";
  document.getElementById("pig-dob").value = getPastDate(60);
  document.getElementById("pig-notes").value = "";
  document.getElementById("pig-feed-times-count").value = "2";
  document.getElementById("pig-modal-title").innerText = "Register Pig Profile";

  populateFeedFormulaDropdown();
  generateFeedingScheduleRows(2);
  updateCalculatedAgePreview();
  setPigStep(1);
  openModal("pig-profile-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function openEditPigModal(id) {
  const pig = (appState.pigs || []).find(p => String(p.id) === String(id));
  if (!pig) return;

  pigStep = 1;
  document.getElementById("pig-id").value = pig.id;
  document.getElementById("pig-name").value = pig.name;
  document.getElementById("pig-dob").value = pig.dob || getPastDate(60);
  document.getElementById("pig-notes").value = pig.notes || "";
  document.getElementById("pig-modal-title").innerText = `Edit ${pig.name}`;

  populateFeedFormulaDropdown();
  if (pig.feedType) {
    const sel = document.getElementById("pig-feed-type");
    if (sel) sel.value = pig.feedType;
  }

  const schedCount = pig.schedules && pig.schedules.length > 0 ? pig.schedules.length : 2;
  document.getElementById("pig-feed-times-count").value = schedCount;
  generateFeedingScheduleRows(schedCount, pig.schedules);

  updateCalculatedAgePreview();
  setPigStep(1);
  openModal("pig-profile-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function populateFeedFormulaDropdown() {
  const sel = document.getElementById("pig-feed-type");
  if (!sel) return;
  sel.innerHTML = "";

  const formulas = new Set(["Pre-Starter", "Starter Pellets", "Grower Pellets", "Finisher Pellets", "Brood Sow"]);
  (appState.piggeryExpenses || []).filter(p => p.category === "Feeds (Lawog)" && p.item).forEach(p => formulas.add(p.item.trim()));

  formulas.forEach(f => {
    const opt = document.createElement("option");
    opt.value = f;
    opt.innerText = f;
    sel.appendChild(opt);
  });
}

function updateCalculatedAgePreview() {
  const dobVal = document.getElementById("pig-dob")?.value;
  const previewEl = document.getElementById("pig-age-live-preview");
  if (!previewEl || !dobVal) return;
  const bDate = new Date(dobVal);
  const diffMs = new Date() - bDate;
  const months = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24 * 30.4375)));
  const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  previewEl.innerText = `Age: ~${months} month(s) (${days} days)`;
}

function generateFeedingScheduleRows(count, existing = null) {
  const container = document.getElementById("pig-schedule-rows-container");
  if (!container) return;
  container.innerHTML = "";
  const n = Math.min(6, Math.max(1, parseInt(count) || 2));

  for (let i = 0; i < n; i++) {
    const defaultTime = i === 0 ? "07:00" : i === 1 ? "17:00" : "12:00";
    const defaultKg = 1.0;
    const timeVal = (existing && existing[i]) ? existing[i].time : defaultTime;
    const kgVal = (existing && existing[i]) ? existing[i].kg : defaultKg;

    const row = document.createElement("div");
    row.className = "flex items-center gap-2 p-3 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs";
    row.innerHTML = `
      <span class="font-bold text-slate-500 w-16">Meal #${i + 1}</span>
      <input type="time" class="schedule-time-input px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-slate-800" value="${timeVal}" />
      <div class="flex items-center gap-1 flex-1 justify-end">
        <input type="number" step="0.1" min="0.1" class="schedule-kg-input w-20 px-3 py-1.5 bg-white border border-slate-200 rounded-xl font-bold text-forest-900 text-right" value="${kgVal}" oninput="updatePigSidebar()" />
        <span class="font-bold text-slate-400">KG</span>
      </div>
    `;
    container.appendChild(row);
  }
  updatePigSidebar();
}

function updatePigSidebar() {
  let totalKg = 0;
  document.querySelectorAll(".schedule-kg-input").forEach(inp => {
    totalKg += parseFloat(inp.value) || 0;
  });
  const dailyEl = document.getElementById("pig-sidebar-daily-feed");
  if (dailyEl) dailyEl.innerText = `${totalKg.toFixed(1)} KG`;
  const fType = document.getElementById("pig-feed-type")?.value || "Grower";
  const fTypeEl = document.getElementById("pig-sidebar-feed-type");
  if (fTypeEl) fTypeEl.innerText = fType;
}

function setPigStep(step) {
  pigStep = step;
  [1, 2, 3].forEach(s => {
    const badge = document.getElementById(`pig-step-badge-${s}`);
    const content = document.getElementById(`pig-step-content-${s}`);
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

  const backBtn = document.getElementById("pig-btn-back");
  const nextBtn = document.getElementById("pig-btn-next");
  if (backBtn) {
    if (step === 1) backBtn.classList.add("opacity-0", "pointer-events-none");
    else backBtn.classList.remove("opacity-0", "pointer-events-none");
  }

  if (nextBtn) {
    if (step === 3) {
      nextBtn.innerHTML = `<span>Save Pig Profile</span><i data-lucide="check" class="w-4 h-4"></i>`;
    } else {
      nextBtn.innerHTML = `<span>Next</span><i data-lucide="chevron-right" class="w-4 h-4"></i>`;
    }
  }

  const titleEl = document.getElementById("pig-step-heading-title");
  const descEl = document.getElementById("pig-step-heading-desc");
  if (step === 1) {
    if (titleEl) titleEl.innerText = "Step 1: Pig Identity";
    if (descEl) descEl.innerText = "Specify unique name or pen alias and birth date.";
  } else if (step === 2) {
    if (titleEl) titleEl.innerText = "Step 2: Feed Selection";
    if (descEl) descEl.innerText = "Select assigned formula and feeding sessions per day.";
  } else if (step === 3) {
    if (titleEl) titleEl.innerText = "Step 3: Ration Quota";
    if (descEl) descEl.innerText = "Allocate feeding times and meal weights.";
  }

  updatePigSidebar();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function navigatePigStep(delta) {
  if (delta === 1 && pigStep === 1) {
    const name = document.getElementById("pig-name")?.value.trim();
    const dob = document.getElementById("pig-dob")?.value;
    if (!name) {
      showToast("Please enter a pig name or alias.", "warning");
      return;
    }
    if (!dob) {
      showToast("Please enter Date of Birth (DOB).", "warning");
      return;
    }
  }
  if (delta === 1 && pigStep === 3) {
    handleSavePigProfile();
    return;
  }
  setPigStep(pigStep + delta);
}

async function handleSavePigProfile() {
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const id = document.getElementById("pig-id")?.value;
  const name = document.getElementById("pig-name")?.value.trim();
  const dob = document.getElementById("pig-dob")?.value;
  const notes = document.getElementById("pig-notes")?.value.trim();
  const feedType = document.getElementById("pig-feed-type")?.value || "Grower Pellets";

  if (!name) {
    showToast("Please enter a pig name or alias.", "warning");
    return;
  }
  if (!dob) {
    showToast("Please select Date of Birth.", "warning");
    return;
  }

  const schedules = [];
  const times = document.querySelectorAll(".schedule-time-input");
  const kgs = document.querySelectorAll(".schedule-kg-input");
  times.forEach((tInp, i) => {
    schedules.push({
      meal: i + 1,
      time: tInp.value || (i === 0 ? "07:00" : "17:00"),
      kg: parseFloat(kgs[i]?.value) || 1.0
    });
  });

  try {
    if (id) {
      // Optimistically update locally
      const existingIdx = (appState.pigs || []).findIndex(p => String(p.id) === String(id));
      if (existingIdx !== -1) {
        appState.pigs[existingIdx] = {
          ...appState.pigs[existingIdx],
          name,
          dob,
          notes,
          feedType,
          schedules
        };
      }
      renderPigsList();
      renderDashboardStats();

      const { data, error } = await localDb.from("pigs").update({
        name,
        dob,
        notes,
        feed_type: feedType,
        schedules
      }).eq("id", id).select();

      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("That pig profile was not found on this device. It may already be deleted.");
      }
      showToast(`Updated profile for ${name}.`, "success");
    } else {
      const { data, error } = await localDb.from("pigs").insert([{
        user_id: uid,
        name,
        dob,
        notes,
        feed_type: feedType,
        schedules
      }]).select();

      if (error) throw error;
      showToast(`Registered pig ${name}.`, "success");
    }

    closeModal("pig-profile-modal");
    await reloadState();
  } catch (err) {
    console.error("Save pig profile failed:", err);
    showToast(err.message || "Failed to save pig.", "danger");
  }
}

// 3. Feeds Subtab (Feeds Inventory Table & 3-Step Restock Wizard)




function promptDeleteFeed(name) {
  executeUniversalCascadeDelete({ domain: 'feed', id: name });
}

function openPiggeryModal() {
  populateAllPaymentMethodDropdowns();
  feedRestockStep = 1;
  const itemEl = document.getElementById("pge-item");
  if (itemEl) itemEl.value = "";
  const kgEl = document.getElementById("pge-kg");
  if (kgEl) kgEl.value = "50";
  const amtEl = document.getElementById("pge-amount");
  if (amtEl) amtEl.value = "";
  const notesEl = document.getElementById("pge-notes");
  if (notesEl) notesEl.value = "";

  setFeedRestockStep(1);
  openModal("piggery-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function setFeedRestockStep(step) {
  feedRestockStep = step;
  [1, 2, 3].forEach(s => {
    const badge = document.getElementById(`fr-step-badge-${s}`);
    const content = document.getElementById(`fr-step-content-${s}`);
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

  const backBtn = document.getElementById("fr-btn-back");
  const nextBtn = document.getElementById("fr-btn-next");
  if (backBtn) {
    if (step === 1) backBtn.classList.add("opacity-0", "pointer-events-none");
    else backBtn.classList.remove("opacity-0", "pointer-events-none");
  }

  if (nextBtn) {
    if (step === 3) {
      nextBtn.innerHTML = `<span>Save Restock</span><i data-lucide="check" class="w-4 h-4"></i>`;
    } else {
      nextBtn.innerHTML = `<span>Next</span><i data-lucide="chevron-right" class="w-4 h-4"></i>`;
    }
  }

  const titleEl = document.getElementById("fr-step-heading-title");
  const descEl = document.getElementById("fr-step-heading-desc");
  if (step === 1) {
    if (titleEl) titleEl.innerText = "Step 1: Formula Particulars";
    if (descEl) descEl.innerText = "Select or enter the feed formula brand name.";
  } else if (step === 2) {
    if (titleEl) titleEl.innerText = "Step 2: Weight & Amount";
    if (descEl) descEl.innerText = "Enter weight in KG, total outflow amount, and payment vault.";
  } else if (step === 3) {
    if (titleEl) titleEl.innerText = "Step 3: Review & Finalize";
    if (descEl) descEl.innerText = "Verify feed restock purchase before updating inventory.";
    compileFeedRestockPreview();
  }

  updateFeedRestockSidebar();
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function handlePiggeryCategoryChange() {
  const cat = document.getElementById("pge-category")?.value;
  const isFeed = cat === "Feeds (Lawog)";
  const weightBox = document.getElementById("pge-feeds-fields-box");
  if (weightBox) weightBox.style.display = isFeed ? "block" : "none";
}

function updateFeedRestockSidebar() {
  const amt = parseFloat(document.getElementById("pge-amount")?.value) || 0;
  const kg = parseFloat(document.getElementById("pge-kg")?.value) || 0;
  const costEl = document.getElementById("fr-sidebar-cost");
  if (costEl) costEl.innerText = formatPHP(amt);
  const wtEl = document.getElementById("fr-sidebar-weight");
  if (wtEl) wtEl.innerText = `${kg.toFixed(1)} KG added`;
}

function navigateFeedRestockStep(delta) {
  if (delta === 1 && feedRestockStep === 1) {
    const item = document.getElementById("pge-item")?.value.trim();
    if (!item) {
      showToast("Please enter feed formula or item name.", "warning");
      return;
    }
  }
  if (delta === 1 && feedRestockStep === 2) {
    const amt = parseFloat(document.getElementById("pge-amount")?.value);
    if (isNaN(amt) || amt <= 0) {
      showToast("Please enter a valid amount.", "warning");
      return;
    }
  }
  if (delta === 1 && feedRestockStep === 3) {
    handleSavePiggeryExpense();
    return;
  }
  setFeedRestockStep(feedRestockStep + delta);
}

function compileFeedRestockPreview() {
  const cat = document.getElementById("pge-category")?.value;
  const item = document.getElementById("pge-item")?.value.trim();
  const kg = parseFloat(document.getElementById("pge-kg")?.value) || 0;
  const amt = parseFloat(document.getElementById("pge-amount")?.value) || 0;
  const method = document.getElementById("pge-method")?.value;
  const notes = document.getElementById("pge-notes")?.value.trim() || "—";
  const tbody = document.getElementById("fr-preview-tbody");
  if (!tbody) return;

  tbody.innerHTML = `
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Category:</td><td class="py-2.5 px-3 font-bold text-slate-900">${cat}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Item / Formula:</td><td class="py-2.5 px-3 font-bold text-slate-900">${item}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Weight Added:</td><td class="py-2.5 px-3 font-bold text-forest-900">${kg.toFixed(1)} KG</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Total Cost:</td><td class="py-2.5 px-3 font-black text-slate-900 text-sm">${formatPHP(amt)}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Wallet:</td><td class="py-2.5 px-3 font-bold text-slate-800">${method || "No wallet"}</td></tr>
    <tr><td class="py-2.5 px-3 text-slate-400 font-semibold">Notes:</td><td class="py-2.5 px-3 text-slate-600">${notes}</td></tr>
  `;
}

async function handleSavePiggeryExpense() {
  if (!localDb || !currentUser) return;
  const uid = currentUser.id;
  const cat = document.getElementById("pge-category")?.value || "Feeds (Lawog)";
  const item = document.getElementById("pge-item")?.value.trim();
  const kg = parseFloat(document.getElementById("pge-kg")?.value) || 0;
  const amount = parseFloat(document.getElementById("pge-amount")?.value) || 0;
  const method = document.getElementById("pge-method")?.value || "";
  const notes = document.getElementById("pge-notes")?.value.trim();
  const todayStr = getTodayString();
  const timeStr = getCleanTimeString();

  if (!ensureWalletFunds(method, amount, "this purchase")) return;

  try {
    // 1. Insert into piggery_expenses
    const { data: peData, error: peErr } = await localDb.from("piggery_expenses").insert([{
      user_id: uid,
      category: cat,
      item,
      amount,
      weight_kg: kg,
      payment_method: method,
      notes,
      date: todayStr
    }]).select();

    if (peErr) throw peErr;
    const newId = peData && peData[0] ? peData[0].id : null;

    // 2. Log to expense_ledger
    await localDb.from("expense_ledger").insert([{
      user_id: uid,
      date: todayStr,
      time: timeStr,
      category: "Piggery & Feeds",
      description: `${cat}: ${item} (${kg} KG) [ref:piggery:${newId}]`,
      amount,
      payment_method: method
    }]);

    // 3. Deduct from account vault and always record Outflow in cash_transactions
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
        category: "Piggery & Feeds",
        person: "Household",
        date: todayStr,
        notes: `${cat}: ${item} [ref:piggery:${newId}]`,
        ref_type: "piggery",
        ref_id: newId
      }]);
    }

    closeModal("piggery-modal");
    await reloadState();
    showToast(`Logged piggery outflow (${formatPHP(amount)}).`, "success");
  } catch (err) {
    console.error("Save piggery expense failed:", err);
    showToast(err.message || "Failed to save piggery expense.", "danger");
  }
}

// 4. Detail Modals for Pigs & Feeds


let inspectingFeedFormulaName = "";

function inspectFeedDetail(name) {
  inspectingFeedFormulaName = name;
  const formulasMap = {};
  (appState.piggeryExpenses || []).filter(p => p.category === "Feeds (Lawog)" && p.item).forEach(p => {
    const fn = p.item.trim();
    if (!formulasMap[fn]) formulasMap[fn] = { name: fn, totalBoughtKg: 0, totalSpend: 0 };
    formulasMap[fn].totalBoughtKg += Number(p.weightKg || 0);
    formulasMap[fn].totalSpend += Number(p.amount || 0);
  });

  const f = formulasMap[name] || { name, totalBoughtKg: 0, totalSpend: 0 };
  const consumedKg = (appState.feedConsumptionLogs || [])
    .filter(l => (l.feedType || "").toLowerCase() === name.toLowerCase())
    .reduce((sum, l) => sum + Number(l.kg || 0), 0);
  const remainingKg = Math.max(0, f.totalBoughtKg - consumedKg);
  const assignedPigs = (appState.pigs || []).filter(pig => (pig.feedType || "").toLowerCase() === name.toLowerCase()).length;

  const nameEl = document.getElementById("fdm-name");
  if (nameEl) nameEl.innerText = name;
  const editInput = document.getElementById("fdm-edit-name");
  if (editInput) editInput.value = name;
  const stockEl = document.getElementById("fdm-stock");
  if (stockEl) stockEl.innerText = `${remainingKg.toFixed(1)} KG`;
  const consEl = document.getElementById("fdm-consumed");
  if (consEl) consEl.innerText = `${consumedKg.toFixed(1)} KG`;
  const pigsEl = document.getElementById("fdm-assigned-pigs");
  if (pigsEl) pigsEl.innerText = `${assignedPigs} Pigs`;
  const updEl = document.getElementById("fdm-last-updated");
  if (updEl) updEl.innerText = `Last Updated: ${formatDateTime(new Date())}`;

  window.inspectingFeedFormulaName = name;
  const delBtn = document.getElementById("fdm-delete-btn");
  if (delBtn) delBtn.setAttribute("onclick", `promptDeleteFeed('${name.replace(/'/g, "\\'")}')`);

  openModal("feed-detail-modal");
  if (typeof lucide !== "undefined") lucide.createIcons();
}

async function saveFeedFormulaRename() {
  if (!localDb || !currentUser) return;
  const newName = document.getElementById("fdm-edit-name")?.value.trim();
  const oldName = inspectingFeedFormulaName;
  if (!newName || newName.toLowerCase() === oldName.toLowerCase()) {
    closeModal("feed-detail-modal");
    return;
  }
  const uid = currentUser.id;

  try {
    await localDb.from("piggery_expenses").update({ item: newName }).eq("category", "Feeds (Lawog)").eq("item", oldName).eq("user_id", uid);
    await localDb.from("pigs").update({ feed_type: newName }).eq("feed_type", oldName).eq("user_id", uid);
    await localDb.from("feed_consumption_logs").update({ feed_type: newName }).eq("feed_type", oldName).eq("user_id", uid);
    closeModal("feed-detail-modal");
    await reloadState();
    showToast(`Renamed formula to "${newName}"!`, "success");
  } catch (err) {
    showToast(err.message || "Failed to rename formula.", "danger");
  }
}

// 5. Automated Idempotent Daily Feed Quota Deduction Engine
async function runAutomatedDailyFeedDeduction() {
  const uid = currentUser?.id || "local";
  const todayStr = getTodayString();
  const pigs = appState.pigs || [];
  if (pigs.length === 0) return;

  if (!appState.feedConsumptionLogs) {
    appState.feedConsumptionLogs = [];
  }

  let hasNewDeductions = false;

  for (const pig of pigs) {
    const alreadyLogged = appState.feedConsumptionLogs.some(
      l => (String(l.pigId) === String(pig.id) || String(l.pig_id) === String(pig.id)) && l.date === todayStr
    );

    if (!alreadyLogged) {
      let dailyKg = 0;
      const sched = pig.scheduleRows || pig.schedules;
      if (sched && Array.isArray(sched) && sched.length > 0) {
        dailyKg = sched.reduce((sum, s) => sum + Number(s.kg || 0), 0);
      }
      if (dailyKg <= 0) dailyKg = 2.0;

      const formulaName = pig.feedType || "Grower Pellets";

      const logEntry = {
        id: "fcl_" + Math.random().toString(36).substring(2, 9),
        user_id: uid,
        pig_id: pig.id,
        pigId: pig.id,
        pig_name: pig.name,
        pigName: pig.name,
        feed_type: formulaName,
        feedType: formulaName,
        kg: dailyKg,
        meal_label: "Daily Quota",
        mealLabel: "Daily Quota",
        date: todayStr
      };

      appState.feedConsumptionLogs.push(logEntry);
      hasNewDeductions = true;

      // Deduct from active feed inventory
      if (appState.feeds && Array.isArray(appState.feeds) && appState.feeds.length > 0) {
        let targetFeed = appState.feeds.find(f => (f.formula || "").toLowerCase() === formulaName.toLowerCase());
        if (!targetFeed) targetFeed = appState.feeds[0];
        if (targetFeed) {
          targetFeed.stockKg = Math.max(0, (targetFeed.stockKg || 0) - dailyKg);
        }
      }

      if (localDb && currentUser) {
        try {
          await localDb.from("feed_consumption_logs").insert([{
            user_id: uid,
            pig_id: pig.id,
            pig_name: pig.name,
            feed_type: formulaName,
            kg: dailyKg,
            meal_label: "Daily Quota",
            date: todayStr
          }]);
        } catch (e) {
          console.warn("Automated feed deduction skipped saving pig:", pig.id, e);
        }
      }
    }
  }

  if (hasNewDeductions) {
    renderFeedsInventory();
    renderPiggeryStats();
    renderDashboardStats();
  }
}

// --- 18. EXPENSE LOG ENGINE (LIST-ONLY WITH 6-PER-PAGE & UNIVERSAL CASCADE DELETE) ---


function getUnifiedExpensesList() {
  const result = [];
  const registeredKeys = new Set();

  // 1. Primary expense ledger entries
  (appState.expenses || []).forEach(e => {
    const rawDesc = e.desc || e.description || "";
    const refMatch = rawDesc.match(/\[ref:([a-z0-9_-]+):([^\]]+)\]/i);
    let domain = e.domain || null;
    let domainId = e.domain_id || null;
    if (refMatch) {
      domain = refMatch[1];
      domainId = refMatch[2];
      registeredKeys.add(`${domain}:${domainId}`);
    }

    const matchKey = `${(e.category || "").toLowerCase()}_${e.date}_${Number(e.amount || 0).toFixed(2)}`;
    registeredKeys.add(matchKey);

    const cleanDesc = rawDesc.replace(/\s*\[ref:[^\]]+\]\s*/g, " ").trim();
    const isInflow = e.category === "Cash Inflow" || e.isInflow || cleanDesc.toLowerCase().startsWith("cash inflow");

    let items = e.items;
    if (typeof items === "string") {
      try { items = JSON.parse(items); } catch (_) { items = []; }
    }
    if (!Array.isArray(items) || items.length === 0) {
      if (Array.isArray(appState.expenseItems)) {
        const matched = appState.expenseItems.filter(it => String(it.expense_id || it.expenseId) === String(e.id));
        if (matched.length > 0) items = matched;
      }
    }
    if (!Array.isArray(items)) items = [];

    result.push({
      ...e,
      id: e.id,
      domain: domain || 'expense',
      domainId: domainId || e.id,
      desc: cleanDesc || "Expense record",
      rawDesc,
      isInflow,
      amount: Number(e.amount || 0),
      items
    });
  });

  // 2. Synthesize unrecorded Transportation expenses
  (appState.transportExpenses || []).forEach(t => {
    const refKey = `transport:${t.id}`;
    const matchKey = `transportation_${t.date}_${Number(t.amount || 0).toFixed(2)}`;
    if (!registeredKeys.has(refKey) && !registeredKeys.has(matchKey)) {
      registeredKeys.add(refKey);
      registeredKeys.add(matchKey);
      result.push({
        id: `synth-t-${t.id}`,
        domain: "transport",
        domainId: t.id,
        date: t.date,
        time: t.time || "12:00 PM",
        category: "Transportation",
        desc: `${t.mode || "Transit"}: ${t.route || "Commute"} ${t.notes ? `(${t.notes})` : ""}`.trim(),
        method: t.method || "Cash",
        amount: Number(t.amount || 0),
        isInflow: false,
        items: []
      });
    }
  });

  // 3. Synthesize unrecorded Personal expenses
  (appState.personalExpenses || []).forEach(p => {
    const refKey = `personal:${p.id}`;
    const pAmt = Number(p.totalAmount || p.price || 0);
    const matchKey = `personal use_${p.date}_${pAmt.toFixed(2)}`;
    if (!registeredKeys.has(refKey) && !registeredKeys.has(matchKey)) {
      registeredKeys.add(refKey);
      registeredKeys.add(matchKey);
      result.push({
        id: `synth-p-${p.id}`,
        domain: "personal",
        domainId: p.id,
        date: p.date,
        time: p.time || "12:00 PM",
        category: "Personal Use",
        desc: `${p.person ? `${p.person}: ` : ""}${p.item || "Personal item"} (${p.quantity || 1}x) ${p.notes ? `(${p.notes})` : ""}`.trim(),
        method: p.method || "Cash",
        amount: pAmt,
        isInflow: false,
        items: []
      });
    }
  });

  // 4. Synthesize unrecorded Piggery expenses
  (appState.piggeryExpenses || []).forEach(pe => {
    const refKey = `piggery:${pe.id}`;
    const peAmt = Number(pe.amount || 0);
    const matchKey = `piggery & feeds_${pe.date}_${peAmt.toFixed(2)}`;
    if (!registeredKeys.has(refKey) && !registeredKeys.has(matchKey)) {
      registeredKeys.add(refKey);
      registeredKeys.add(matchKey);
      result.push({
        id: `synth-pe-${pe.id}`,
        domain: "piggery-expense",
        domainId: pe.id,
        date: pe.date,
        time: pe.time || "12:00 PM",
        category: "Piggery & Feeds",
        desc: `${pe.category || "Piggery"}: ${pe.item || "Feeds/Supplies"} ${pe.weightKg ? `(${pe.weightKg} KG)` : ""} ${pe.notes ? `(${pe.notes})` : ""}`.trim(),
        method: pe.method || "Cash",
        amount: peAmt,
        isInflow: false,
        items: []
      });
    }
  });

  // 5. Synthesize unrecorded Paid Recurring Bills
  (appState.bills || []).filter(b => b.status === "Paid" || b.paidAt).forEach(b => {
    const refKey = `bill:${b.id}`;
    const bAmt = Number(b.actual || b.budgeted || 0);
    const bDate = b.dueDate || getTodayString();
    const matchKey = `utilities & bills_${bDate}_${bAmt.toFixed(2)}`;
    if (!registeredKeys.has(refKey) && !registeredKeys.has(matchKey)) {
      registeredKeys.add(refKey);
      registeredKeys.add(matchKey);
      result.push({
        id: `synth-b-${b.id}`,
        domain: "bill",
        domainId: b.id,
        date: bDate,
        time: "12:00 PM",
        category: "Utilities & Bills",
        desc: `Bill Settlement: ${b.name} (${b.frequency || "Monthly"})`,
        method: b.paymentMethod || "Cash",
        amount: bAmt,
        isInflow: false,
        items: []
      });
    }
  });

  // 6. Record Cash Inflows inside Expense Log
  (appState.cashTransactions || []).filter(ct => ct.type === "Inflow").forEach(ct => {
    const refKey = `cashflow:${ct.id}`;
    const ctAmt = Number(ct.amount || 0);
    const matchKey = `cash inflow_${ct.date}_${ctAmt.toFixed(2)}`;
    if (!registeredKeys.has(refKey) && !registeredKeys.has(matchKey)) {
      registeredKeys.add(refKey);
      registeredKeys.add(matchKey);
      result.push({
        id: `synth-cf-${ct.id}`,
        domain: "cashflow",
        domainId: ct.id,
        date: ct.date,
        time: "12:00 PM",
        category: "Cash Inflow",
        desc: `Cash Inflow: ${ct.category || "Deposit"} • ${ct.notes || ct.person || "Vault Inflow"}`.trim(),
        method: ct.accountName || "Vault",
        amount: ctAmt,
        isInflow: true,
        items: []
      });
    }
  });

  // 7. Synthesize unrecorded Grocery bundles from appState.groceries
  const grocByDate = {};
  (appState.groceries || []).forEach(g => {
    const d = g.lastBought || g.last_bought;
    if (!d) return;
    if (!grocByDate[d]) grocByDate[d] = [];
    grocByDate[d].push(g);
  });

  Object.entries(grocByDate).forEach(([gDate, itemsGroup]) => {
    const totGroc = itemsGroup.reduce((s, it) => s + Number(it.estPrice || it.est_price || it.price || it.initialPrice || 0), 0);
    const refKey = `grocery:${gDate}`;
    const matchKey = `groceries_${gDate}_${totGroc.toFixed(2)}`;
    if (!registeredKeys.has(refKey) && !registeredKeys.has(matchKey)) {
      registeredKeys.add(refKey);
      registeredKeys.add(matchKey);
      const bundledItems = itemsGroup.map(it => ({
        name: it.name,
        cat: it.category || "Pantry Staples",
        qty: Number(it.lastQuantity || it.last_quantity || 1),
        price: Number(it.estPrice || it.est_price || it.price || it.initialPrice || 0),
        notes: it.description || it.notes || ""
      }));
      result.push({
        id: `synth-g-${gDate}`,
        domain: "grocery",
        domainId: gDate,
        date: gDate,
        time: "12:00 PM",
        category: "Groceries",
        desc: `Bundled Grocery Haul (${bundledItems.length} items)`,
        method: itemsGroup[0]?.paymentMethod || itemsGroup[0]?.payment_method || "Cash",
        amount: totGroc,
        isInflow: false,
        items: bundledItems
      });
    }
  });

  return result;
}





// --- UNIVERSAL CASCADING DELETION ENGINE ---
async function executeUniversalCascadeDelete(arg1, arg2) {
  let domain, id;
  if (typeof arg1 === 'object' && arg1 !== null) {
    domain = arg1.domain;
    id = arg1.id;
  } else {
    domain = arg1;
    id = arg2;
  }
  const uid = currentUser?.id || "local";

  // Strict immutability at Expense Log tab
  if (domain === "expense") {
    showToast("Expense Log entries are read-only. Please delete this transaction from its original tab.", "warning");
    openConfirmModal({
      title: "Read-Only Expense Log",
      message: "<p class='text-sm text-slate-600'>Entries in the Expense Log are audited records and cannot be deleted directly here. To maintain complete accounting integrity, please delete or manage this entry from its originated tab (e.g., Transportation, Personal Use, Baboy & Lawog, Groceries, Paid Bills, or Cash Flow).</p>",
      color: "amber",
      confirmText: "Understood",
      cancelText: "",
      onConfirm: () => {}
    });
    return;
  }

  let title = "Confirm Deletion";
  let message = "Are you sure you want to delete this record? This action will cascade across all related ledger entries and accounts.";

  if (domain === "grocery") {
    const g = (appState.groceries || []).find(x => String(x.id) === String(id));
    title = `Delete ${g ? g.name : "Item"}?`;
    message = "Permanently delete this grocery item and its expense records?";
  } else if (domain === "bill") {
    const b = (appState.bills || []).find(x => String(x.id) === String(id));
    title = `Delete ${b ? b.name : "Bill"}?`;
    message = "Permanently remove this recurring obligation from your ledger? Any connected payments and cash outflows will reverse.";
  } else if (domain === "transport") {
    title = "Delete Transit Log?";
    message = "Remove this trip? The child entry in the Expense Log, cash outflow, and vault balance will automatically reverse.";
  } else if (domain === "personal") {
    title = "Delete Personal Entry?";
    message = "Remove this outlay? The child entry in the Expense Log, cash outflow, and vault balance will automatically reverse.";
  } else if (domain === "cashflow") {
    title = "Delete Cash Transaction?";
    message = "Remove this transaction? The corresponding vault balance and expense log entry will automatically reverse.";
  } else if (domain === "piggery-expense") {
    title = "Delete Piggery Record?";
    message = "Remove this operational entry? Feeds stock, expense ledger entry, and cash outflows will automatically reverse.";
  } else if (domain === "feed") {
    title = `Delete Feed Formula "${id}"?`;
    message = `Permanently delete feed formula "${id}", all associated purchase outlays, consumption logs, and reverse vault balances?`;
  } else if (domain === "pig") {
    title = "Delete Pig Profile?";
    message = "Remove this pig profile, schedules, and daily consumption allocations?";
  }

  const performDeletion = async () => {
    try {
      if (domain === "grocery") {
        const g = (appState.groceries || []).find(x => String(x.id) === String(id));
        if (localDb && currentUser) {
          const { data, error } = await localDb.from("groceries").delete().eq("id", id).select();
          if (error) throw error;
          if (!data || data.length === 0) {
            throw new Error("That grocery item was not found on this device. It may already be deleted.");
          }
          if (g) {
            await localDb.from("expense_ledger").delete().eq("user_id", uid).eq("category", "Groceries").ilike("description", `%${g.name}%`);
            await localDb.from("cash_transactions").delete().eq("user_id", uid).eq("ref_type", "grocery").ilike("notes", `%${g.name}%`);
            await localDb.from("expense_items").delete().eq("user_id", uid).ilike("name", `%${g.name}%`);
          }
        }
        appState.groceries = (appState.groceries || []).filter(x => String(x.id) !== String(id));
        if (g) {
          appState.expenses = (appState.expenses || []).filter(e => !(e.category === "Groceries" && (e.description || e.desc || "").toLowerCase().includes(g.name.toLowerCase())));
          if (appState.expenseLedger) {
            appState.expenseLedger = appState.expenseLedger.filter(e => !(e.description || "").toLowerCase().includes(g.name.toLowerCase()));
          }
          appState.expenseItems = (appState.expenseItems || []).filter(it => !(it.name || "").toLowerCase().includes(g.name.toLowerCase()));
          appState.cashTransactions = (appState.cashTransactions || []).filter(tx => !(tx.refType === "grocery" && (tx.notes || "").toLowerCase().includes(g.name.toLowerCase())));
        }
        closeModal("detail-modal");
        showToast("Deleted grocery item.", "warning");
      } else if (domain === "bill") {
        const b = (appState.bills || []).find(x => String(x.id) === String(id));
        if (localDb && currentUser) {
          const { data, error } = await localDb.from("recurring_bills").delete().eq("id", id).select();
          if (error) throw error;
          if (!data || data.length === 0) {
            throw new Error("That recurring bill was not found on this device. It may already be deleted.");
          }
          await localDb.from("cash_transactions").delete().eq("ref_id", id).eq("ref_type", "bill").eq("user_id", uid);
          await localDb.from("expense_ledger").delete().eq("user_id", uid).ilike("description", `%[ref:bill:${id}]%`);
          if (b) {
            await localDb.from("expense_ledger").delete().eq("user_id", uid).eq("category", "Utilities & Bills").ilike("description", `%${b.name}%`);
          }
        }
        // Reverse account vault balance if bill was paid
        if (b && (b.status === "Paid" || b.paidAt)) {
          const bAmt = Number(b.actual || b.budgeted || 0);
          const acc = findWallet((b.paymentMethod || ""));
          if (acc) {
            acc.balance += bAmt;
            if (localDb && currentUser) {
              await localDb.from("accounts").update({ balance: acc.balance }).eq("id", acc.id).eq("user_id", uid);
            }
          }
        }
        appState.bills = (appState.bills || []).filter(x => String(x.id) !== String(id));
        appState.cashTransactions = (appState.cashTransactions || []).filter(tx => !(tx.ref_id === id && tx.ref_type === "bill") && !(tx.refId === id && tx.refType === "bill"));
        if (b) {
          appState.expenses = (appState.expenses || []).filter(e => !(
            (e.desc || "").includes(`[ref:bill:${id}]`) ||
            (e.category === "Utilities & Bills" && (e.description || e.desc || "").toLowerCase().includes(b.name.toLowerCase()))
          ));
          if (appState.expenseLedger) {
            appState.expenseLedger = appState.expenseLedger.filter(e => !(
              (e.description || "").includes(`[ref:bill:${id}]`) ||
              (e.category === "Utilities & Bills" && (e.description || "").toLowerCase().includes(b.name.toLowerCase()))
            ));
          }
        }
        showToast("Deleted bill and cascaded ledger adjustments.", "warning");
      } else if (domain === "transport") {
        const t = (appState.transportExpenses || []).find(x => String(x.id) === String(id)) ||
                  (appState.transport || []).find(x => String(x.id) === String(id));
        if (localDb && currentUser) {
          const { data, error } = await localDb.from("transport_expenses").delete().eq("id", id).select();
          if (error) throw error;
          if (!data || data.length === 0) {
            throw new Error("That transit record was not found on this device. It may already be deleted.");
          }
          // Cascade to child cash transaction
          await localDb.from("cash_transactions").delete().eq("ref_id", id).eq("ref_type", "transport").eq("user_id", uid);
          // Cascade to child expense ledger entry
          await localDb.from("expense_ledger").delete().eq("user_id", uid).ilike("description", `%[ref:transport:${id}]%`);
          if (t) {
            await localDb.from("expense_ledger").delete().eq("user_id", uid).eq("category", "Transportation").eq("date", t.date).eq("amount", t.amount);
          }
        }
        if (t) {
          const acc = findWallet((t.method || t.paymentMethod || ""));
          if (acc) {
            acc.balance += (Number(t.amount) || 0);
            if (localDb && currentUser) {
              await localDb.from("accounts").update({ balance: acc.balance }).eq("id", acc.id).eq("user_id", uid);
            }
          }
          appState.expenses = (appState.expenses || []).filter(e => !(
            e.domain_id === id ||
            (e.desc || "").includes(`[ref:transport:${id}]`) ||
            (e.category === "Transportation" && e.date === t.date && Math.abs(Number(e.amount) - Number(t.amount)) < 0.01)
          ));
          if (appState.expenseLedger) {
            appState.expenseLedger = appState.expenseLedger.filter(e => !(
              e.domain_id === id ||
              (e.description || "").includes(`[ref:transport:${id}]`) ||
              (e.category === "Transportation" && e.date === t.date && Math.abs(Number(e.amount) - Number(t.amount)) < 0.01)
            ));
          }
        }
        appState.transportExpenses = (appState.transportExpenses || []).filter(x => String(x.id) !== String(id));
        appState.transport = (appState.transport || []).filter(x => String(x.id) !== String(id));
        appState.cashTransactions = (appState.cashTransactions || []).filter(tx => !(String(tx.ref_id || tx.refId) === String(id) && (tx.ref_type || tx.refType) === "transport"));
        showToast("Deleted transit record and cascaded to expense log.", "warning");
      } else if (domain === "personal") {
        const p = (appState.personalExpenses || []).find(x => String(x.id) === String(id)) ||
                  (appState.personal || []).find(x => String(x.id) === String(id));
        const pAmount = p ? (Number(p.totalAmount || p.total || p.price) || 0) : 0;
        if (localDb && currentUser) {
          const { data, error } = await localDb.from("personal_expenses").delete().eq("id", id).select();
          if (error) throw error;
          if (!data || data.length === 0) {
            throw new Error("That personal expense was not found on this device. It may already be deleted.");
          }
          // Cascade to child cash transaction
          await localDb.from("cash_transactions").delete().eq("ref_id", id).eq("ref_type", "personal").eq("user_id", uid);
          // Cascade to child expense ledger entry
          await localDb.from("expense_ledger").delete().eq("user_id", uid).ilike("description", `%[ref:personal:${id}]%`);
          if (p) {
            await localDb.from("expense_ledger").delete().eq("user_id", uid).eq("category", "Personal Use").eq("date", p.date).eq("amount", pAmount);
          }
        }
        if (p) {
          const acc = findWallet((p.method || p.paymentMethod || ""));
          if (acc) {
            acc.balance += pAmount;
            if (localDb && currentUser) {
              await localDb.from("accounts").update({ balance: acc.balance }).eq("id", acc.id).eq("user_id", uid);
            }
          }
          appState.expenses = (appState.expenses || []).filter(e => !(
            e.domain_id === id ||
            (e.desc || "").includes(`[ref:personal:${id}]`) ||
            (e.category === "Personal Use" && e.date === p.date && Math.abs(Number(e.amount) - pAmount) < 0.01)
          ));
          if (appState.expenseLedger) {
            appState.expenseLedger = appState.expenseLedger.filter(e => !(
              e.domain_id === id ||
              (e.description || "").includes(`[ref:personal:${id}]`) ||
              (e.category === "Personal Use" && e.date === p.date && Math.abs(Number(e.amount) - pAmount) < 0.01)
            ));
          }
        }
        appState.personalExpenses = (appState.personalExpenses || []).filter(x => String(x.id) !== String(id));
        appState.personal = (appState.personal || []).filter(x => String(x.id) !== String(id));
        appState.cashTransactions = (appState.cashTransactions || []).filter(tx => !(String(tx.ref_id || tx.refId) === String(id) && (tx.ref_type || tx.refType) === "personal"));
        showToast("Deleted personal record and cascaded to expense log.", "warning");
      } else if (domain === "cashflow") {
        const tx = (appState.cashTransactions || []).find(x => String(x.id) === String(id)) ||
                   (appState.cashFlow || []).find(x => String(x.id) === String(id));
        if (localDb && currentUser) {
          const { data, error } = await localDb.from("cash_transactions").delete().eq("id", id).select();
          if (error) throw error;
          if (!data || data.length === 0) {
            throw new Error("That cash transaction was not found on this device. It may already be deleted.");
          }
          // Delete matching expense ledger entry if inflow/tagged
          await localDb.from("expense_ledger").delete().eq("user_id", uid).ilike("description", `%[ref:cashflow:${id}]%`);
        }
        if (tx) {
          const acc = (appState.accounts || []).find(a => String(a.id) === String(tx.accountId || tx.account_id) || (a.name || "").toLowerCase() === (tx.account || tx.accountName || "").toLowerCase());
          if (acc) {
            const txAmt = Number(tx.amount) || 0;
            const isOutflow = tx.type === "Outflow" || tx.isOutflow;
            if (isOutflow) {
              acc.balance += txAmt;
            } else {
              acc.balance -= txAmt;
            }
            if (localDb && currentUser) {
              await localDb.from("accounts").update({ balance: acc.balance }).eq("id", acc.id).eq("user_id", uid);
            }
          }
        }
        appState.cashTransactions = (appState.cashTransactions || []).filter(x => String(x.id) !== String(id));
        appState.cashFlow = (appState.cashFlow || []).filter(x => String(x.id) !== String(id));
        appState.expenses = (appState.expenses || []).filter(e => !(
          (e.desc || "").includes(`[ref:cashflow:${id}]`) ||
          (e.category === "Cash Inflow" && e.date === tx?.date && Math.abs(Number(e.amount) - Number(tx?.amount)) < 0.01)
        ));
        if (appState.expenseLedger) {
          appState.expenseLedger = appState.expenseLedger.filter(e => !(
            (e.description || "").includes(`[ref:cashflow:${id}]`) ||
            (e.category === "Cash Inflow" && e.date === tx?.date && Math.abs(Number(e.amount) - Number(tx?.amount)) < 0.01)
          ));
        }
        showToast("Deleted cash transaction and updated ledger.", "warning");
      } else if (domain === "piggery-expense") {
        const pe = (appState.piggeryExpenses || []).find(x => String(x.id) === String(id));
        if (localDb && currentUser) {
          const { data, error } = await localDb.from("piggery_expenses").delete().eq("id", id).select();
          if (error) throw error;
          if (!data || data.length === 0) {
            throw new Error("That piggery record was not found on this device. It may already be deleted.");
          }
          await localDb.from("cash_transactions").delete().eq("ref_id", id).eq("ref_type", "piggery").eq("user_id", uid);
          await localDb.from("expense_ledger").delete().eq("user_id", uid).ilike("description", `%[ref:piggery:${id}]%`);
          if (pe) {
            await localDb.from("expense_ledger").delete().eq("user_id", uid).eq("category", "Piggery & Feeds").eq("date", pe.date).eq("amount", pe.amount);
          }
        }
        if (pe) {
          const acc = findWallet((pe.method || ""));
          if (acc) {
            acc.balance += Number(pe.amount) || 0;
            if (localDb && currentUser) {
              await localDb.from("accounts").update({ balance: acc.balance }).eq("id", acc.id).eq("user_id", uid);
            }
          }
          appState.expenses = (appState.expenses || []).filter(e => !(
            e.domain_id === id ||
            (e.desc || "").includes(`[ref:piggery:${id}]`) ||
            (e.category === "Piggery & Feeds" && e.date === pe.date && Math.abs(Number(e.amount) - Number(pe.amount)) < 0.01)
          ));
          if (appState.expenseLedger) {
            appState.expenseLedger = appState.expenseLedger.filter(e => !(
              e.domain_id === id ||
              (e.description || "").includes(`[ref:piggery:${id}]`) ||
              (e.category === "Piggery & Feeds" && e.date === pe.date && Math.abs(Number(e.amount) - Number(pe.amount)) < 0.01)
            ));
          }
        }
        appState.piggeryExpenses = (appState.piggeryExpenses || []).filter(x => String(x.id) !== String(id));
        appState.cashTransactions = (appState.cashTransactions || []).filter(tx => !(String(tx.ref_id || tx.refId) === String(id) && (tx.ref_type || tx.refType) === "piggery"));
        showToast("Deleted piggery expense and cascaded to expense log.", "warning");
      } else if (domain === "feed") {
        const feedName = id;
        const matchingPEs = (appState.piggeryExpenses || []).filter(
          pe => (pe.item && pe.item.toLowerCase() === feedName.toLowerCase())
        );

        if (localDb && currentUser) {
          // 1. Delete matching piggery_expenses
          await localDb
            .from("piggery_expenses")
            .delete()
            .eq("user_id", uid)
            .ilike("item", feedName);

          // 2. Delete matching feed_consumption_logs
          await localDb
            .from("feed_consumption_logs")
            .delete()
            .eq("user_id", uid)
            .ilike("feed_type", feedName);

          // 3. For any pigs assigned to this feed formula, reset their feed_type
          await localDb
            .from("pigs")
            .update({ feed_type: "Starter" })
            .eq("user_id", uid)
            .ilike("feed_type", feedName);

          // 4. Cascade delete child records in expense_ledger and cash_transactions
          for (const pe of matchingPEs) {
            await localDb
              .from("cash_transactions")
              .delete()
              .eq("ref_id", pe.id)
              .eq("ref_type", "piggery")
              .eq("user_id", uid);

            await localDb
              .from("expense_ledger")
              .delete()
              .eq("user_id", uid)
              .ilike("description", `%[ref:piggery:${pe.id}]%`);
          }

          // Fallback delete in expense_ledger for feed formula
          await localDb
            .from("expense_ledger")
            .delete()
            .eq("user_id", uid)
            .eq("category", "Piggery & Feeds")
            .ilike("description", `%${feedName}%`);
        }

        // Reverse account balances
        for (const pe of matchingPEs) {
          const acc = findWallet(pe.method);
          if (acc) {
            acc.balance += Number(pe.amount) || 0;
            if (localDb && currentUser) {
              await localDb.from("accounts").update({ balance: acc.balance }).eq("id", acc.id).eq("user_id", uid);
            }
          }
        }

        // Clean local state
        const matchingPeIds = new Set(matchingPEs.map(pe => String(pe.id)));
        appState.piggeryExpenses = (appState.piggeryExpenses || []).filter(
          pe => !matchingPeIds.has(String(pe.id)) && (pe.item || "").toLowerCase() !== feedName.toLowerCase()
        );
        appState.feedConsumptionLogs = (appState.feedConsumptionLogs || []).filter(
          l => (l.feedType || l.feed_type || "").toLowerCase() !== feedName.toLowerCase()
        );
        (appState.pigs || []).forEach(p => {
          if ((p.feedType || "").toLowerCase() === feedName.toLowerCase()) {
            p.feedType = "Starter";
          }
        });
        appState.cashTransactions = (appState.cashTransactions || []).filter(
          tx => !(tx.refType === "piggery" && matchingPeIds.has(String(tx.refId)))
        );
        appState.expenses = (appState.expenses || []).filter(
          e => !(
            (e.category === "Piggery & Feeds" && (e.desc || "").toLowerCase().includes(feedName.toLowerCase())) ||
            Array.from(matchingPeIds).some(pid => (e.desc || "").includes(`[ref:piggery:${pid}]`))
          )
        );
        if (appState.expenseLedger) {
          appState.expenseLedger = appState.expenseLedger.filter(
            e => !(
              (e.category === "Piggery & Feeds" && (e.description || "").toLowerCase().includes(feedName.toLowerCase())) ||
              Array.from(matchingPeIds).some(pid => (e.description || "").includes(`[ref:piggery:${pid}]`))
            )
          );
        }

        closeModal("feed-detail-modal");
        showToast(`Deleted feed formula "${feedName}" and reversed outlays.`, "warning");
      } else if (domain === "pig") {
        if (localDb && currentUser) {
          const { data, error } = await localDb.from("pigs").delete().eq("id", id).select();
          if (error) throw error;
          if (!data || data.length === 0) {
            throw new Error("That pig profile was not found on this device. It may already be deleted.");
          }
          await localDb.from("feed_consumption_logs").delete().eq("pig_id", id).eq("user_id", uid);
        }
        appState.pigs = (appState.pigs || []).filter(x => String(x.id) !== String(id));
        appState.feedConsumptionLogs = (appState.feedConsumptionLogs || []).filter(x => String(x.pigId) !== String(id) && String(x.pig_id) !== String(id));
        closeModal("pig-detail-modal");
        showToast("Removed pig profile.", "warning");
      }

      if (typeof renderAll === "function") renderAll();
      else {
        if (typeof renderDashboardStats === "function") renderDashboardStats();
        if (typeof renderGroceries === "function") renderGroceries();
        if (typeof renderBills === "function") renderBills();
        if (typeof renderTransportExpenses === "function") renderTransportExpenses();
        if (typeof renderPersonalExpenses === "function") renderPersonalExpenses();
        if (typeof renderCashFlow === "function") renderCashFlow();
        if (typeof renderPiggeryExpenses === "function") renderPiggeryExpenses();
        if (typeof renderPigsList === "function") renderPigsList();
        if (typeof renderFeedsInventory === "function") renderFeedsInventory();
        if (typeof renderExpenses === "function") renderExpenses();
      }

      if (localDb && currentUser) {
        await reloadState();
      }
    } catch (err) {
      console.error("Cascade delete failed:", err);
      // Revert local state from database immediately so user sees honest state
      if (localDb && currentUser) {
        await reloadState();
      }
      showToast(err.message || "Couldn't delete that record.", "danger");
    }
  };

  if (typeof window !== "undefined" && window.__AUTO_CONFIRM__) {
    await performDeletion();
    return;
  }

  openConfirmModal({
    title,
    message,
    color: "rose",
    onConfirm: performDeletion
  });
}




// Feed stock = KG bought (Feeds purchases) minus KG eaten (consumption logs)
function computeFeedStockKg() {
  const bought = (appState.piggeryExpenses || [])
    .filter(p => p.category === "Feeds (Lawog)")
    .reduce((sum, p) => sum + Number(p.weightKg || 0), 0);
  const eaten = (appState.feedConsumptionLogs || []).reduce((sum, l) => sum + Number(l.kg || 0), 0);
  return Math.max(0, bought - eaten);
}



async function toggleMealFedStatus(pigId, mealIndex) {
  if (!localDb || !currentUser) return;
  const pig = (appState.pigs || []).find(p => String(p.id) === String(pigId));
  if (!pig?.scheduleRows?.[mealIndex]) return;

  const meal = pig.scheduleRows[mealIndex];
  const willBeFed = !meal.fedToday;
  meal.fedToday = willBeFed;
  const uid = currentUser.id;
  const todayStr = getTodayString();

  try {
    await localDb
      .from("pigs")
      .update({ schedule_rows: pig.scheduleRows, last_fed_date: todayStr })
      .eq("id", pig.id)
      .eq("user_id", uid);

    if (willBeFed) {
      await localDb.from("feed_consumption_logs").insert([{
        user_id: uid,
        pig_id: pig.id,
        pig_name: pig.name,
        feed_type: pig.feedType,
        kg: meal.kg,
        meal_label: meal.time || `Meal #${mealIndex + 1}`,
        date: todayStr
      }]);
      showToast(`Marked meal as fed! Deducted ${meal.kg} KG.`, "success");
    }
    await reloadState();
  } catch (err) {
    showToast(err.message || "Failed to update feeding record.", "danger");
  }
}

async function runPiggeryMidnightFeedingReset() {
  const todayStr = getTodayString();
  let updated = false;
  (appState.pigs || []).forEach(pig => {
    if (pig.lastFedDate && pig.lastFedDate !== todayStr) {
      (pig.scheduleRows || []).forEach(m => { m.fedToday = false; });
      pig.lastFedDate = todayStr;
      updated = true;
    }
  });
  if (updated && localDb && currentUser) {
    for (const pig of appState.pigs) {
      try {
        await localDb.from("pigs").update({
          schedule_rows: pig.scheduleRows,
          last_fed_date: todayStr
        }).eq("id", pig.id).eq("user_id", currentUser.id);
      } catch (err) {
        console.error("Failed to reset midnight feeding schedule for pig:", pig.id, err);
      }
    }
  }
}

// Aliases for inline handlers and window exports
const handleSavePigProfileDirect = handleSavePigProfile;
function promptDeletePig(id) {
  executeUniversalCascadeDelete({ domain: 'pig', id });
}
const handleSavePiggeryExpenseDirect = handleSavePiggeryExpense;
const executeUniversalCascadingDelete = executeUniversalCascadeDelete;


