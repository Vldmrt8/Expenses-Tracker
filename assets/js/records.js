// ==========================================
// RECORDS: data rules shared by every screen and form
// ==========================================

function calculateBillProximity(dueDateStr) {
  if (!dueDateStr) return 0;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = parseLocalDate(dueDateStr);
  if (!due) return 0;
  due.setHours(0, 0, 0, 0);
  return Math.ceil((due - today) / (1000 * 60 * 60 * 24));
}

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

function computeFeedStockKg() {
  const bought = (appState.piggeryExpenses || [])
    .filter(p => p.category === "Feeds (Lawog)")
    .reduce((sum, p) => sum + Number(p.weightKg || 0), 0);
  const eaten = (appState.feedConsumptionLogs || []).reduce((sum, l) => sum + Number(l.kg || 0), 0);
  return Math.max(0, bought - eaten);
}
// ==========================================
// LINKS BETWEEN RECORDS, THE LEDGER AND WALLETS
//
// Every money record has exactly one ledger line:
//   expense_ledger.ref_type / ref_id  →  the record it belongs to
//     transport | personal | piggery   → that tracker's row id
//     bill                             → the bill's id (one line per payment)
//     grocery-run                      → itself (items live in expense_items)
//     money-in                         → itself
// Every wallet movement points at its ledger line:
//   cash_transactions.ref_type = "ledger", ref_id = ledger line id
// Transfers are the only wallet rows without a ledger line.
// ==========================================

const LEDGER_DOMAIN = { transport: "transport", personal: "personal", piggery: "piggery", bill: "bill", "grocery-run": "grocery", "money-in": "cashflow", credit: "credit", "credit-start": "credit" };

// ==========================================
// CREDIT: loans you took, loans you gave, and things bought on installment.
//   credits row: kind "borrowed" | "lent" | "financed",
//                plan "installments" | "once" (one due date) | "flexible" (any amount, any day;
//                due_date is only an optional "finish by" target, never a reminder)
//   Ledger lines point at it:
//     ref_type "credit-start" → the money borrowed (in), lent (out) or the down payment (out)
//     ref_type "credit"       → each payment you made, or each repayment you collected;
//                               `units` = how many installments it covers (default 1)
//   Payments you make and money you lend count as spending ("Credit & Loans");
//   money you borrow or collect back is money in ("Cash Inflow").
// ==========================================
const CREDIT_CATEGORY = "Credit & Loans";
const CREDIT_FREQUENCIES = [["Weekly", "Weekly"], ["Every 2 weeks", "Every 2 weeks"], ["Monthly", "Monthly"], ["Quarterly", "Every 3 months"], ["Yearly", "Yearly"]];

/** The date `n` periods after `dateStr` (month steps keep the day, clamped to the month's last day). */
function addCreditPeriod(dateStr, frequency, n) {
  const d = parseLocalDate(dateStr);
  if (!d) return null;
  const days = { Weekly: 7, "Every 2 weeks": 14 }[frequency];
  if (days) {
    d.setDate(d.getDate() + days * n);
    return formatLocalDate(d);
  }
  const months = { Monthly: 1, Quarterly: 3, Yearly: 12 }[frequency] || 1;
  const day = d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + months * n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  return formatLocalDate(target);
}

function creditLines(creditId) {
  return getUnifiedExpensesList().filter((e) => (e.refType === "credit" || e.refType === "credit-start") && String(e.refId) === String(creditId));
}

/** Everything the screens need to know about one credit, worked out from its payments. */
function creditState(c) {
  const lines = creditLines(c.id);
  const payments = lines
    .filter((e) => e.refType === "credit")
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || Number(a.id) - Number(b.id));
  const start = lines.find((e) => e.refType === "credit-start") || null;
  const inst = c.plan === "installments";
  const flex = c.plan === "flexible";
  const prior = inst ? Math.max(0, c.priorPaid || 0) : 0;
  const priorAmount = inst ? prior * (c.each || 0) : Math.max(0, c.priorAmount || 0);
  const paidUnits = prior + sumBy(payments, (p) => p.units);
  const paidAmount = priorAmount + sumBy(payments, (p) => p.amount);
  const total = Number(c.total || 0);
  const remaining = Math.max(0, total - paidAmount);
  const done = inst ? (c.count > 0 && paidUnits >= c.count) || (total > 0 && remaining < 0.005) : total > 0 && remaining < 0.005;
  const nextDue = done || flex ? null : inst ? addCreditPeriod(c.firstDue, c.frequency, paidUnits) : c.dueDate;
  const nextAmount = done ? 0 : inst ? Math.min(c.each || remaining, remaining || c.each) : remaining;
  const pct = inst ? (c.count > 0 ? Math.min(1, paidUnits / c.count) : 0) : total > 0 ? Math.min(1, paidAmount / total) : 0;
  const lastDue = inst && c.count > 0 ? addCreditPeriod(c.firstDue, c.frequency, c.count - 1) : c.dueDate;
  const daysToDue = nextDue ? daysBetweenToday(nextDue) : null;
  return {
    owe: c.kind !== "lent",
    inst,
    flex,
    target: flex ? c.dueDate || null : null,
    payments,
    start,
    prior,
    priorAmount,
    paidUnits,
    paidAmount,
    total,
    remaining,
    done,
    nextDue,
    nextAmount,
    pct,
    lastDue,
    daysToDue,
    overdue: daysToDue !== null && daysToDue < 0,
    lastPaid: payments.length ? payments[payments.length - 1].date : null,
  };
}

/** Amount that falls due on or before the end of month `ym` (overdue included). */
function creditDueByMonthEnd(c, s, ym) {
  if (s.done) return 0;
  const [y, m] = ym.split("-").map(Number);
  const end = formatLocalDate(new Date(y, m, 0));
  if (!s.inst) return s.nextDue && s.nextDue <= end ? s.remaining : 0;
  let sum = 0;
  let left = s.remaining;
  for (let k = s.paidUnits; k < c.count && left > 0.005; k++) {
    const d = addCreditPeriod(c.firstDue, c.frequency, k);
    if (!d || d > end) break;
    const amt = Math.min(c.each, left);
    sum += amt;
    left -= amt;
  }
  return sum;
}

/** Which payment (1-based, counting installments) a credit ledger line was. */
function creditPaymentNumber(c, s, lineId) {
  let n = s.prior;
  for (const p of s.payments) {
    n += p.units;
    if (String(p.id) === String(lineId)) return n;
  }
  return null;
}

const CREDIT_KIND_TEXT = {
  borrowed: { label: "I borrowed", short: "Loan", who: "Lender", icon: "hand-coins" },
  lent: { label: "I lent", short: "Lent out", who: "Borrower", icon: "handshake" },
  financed: { label: "Installment", short: "Installment", who: "Pay to", icon: "car" },
};

function ledgerRefOf(row) {
  if (row.ref_type || row.refType) return { type: row.ref_type || row.refType, id: row.ref_id ?? row.refId };
  const m = String(row.description || row.desc || "").match(/\[ref:([a-z0-9_-]+):([^\]]+)\]/i);
  if (m) return { type: m[1] === "cashflow" ? "money-in-legacy" : m[1], id: m[2] };
  return { type: null, id: null };
}

// The Ledger screen and Home read from this
function getUnifiedExpensesList() {
  return (appState.expenses || []).map((e) => {
    const ref = ledgerRefOf(e);
    let items = e.items;
    if (typeof items === "string") {
      try { items = JSON.parse(items); } catch (_) { items = []; }
    }
    if (!Array.isArray(items) || !items.length) {
      items = (appState.expenseItems || []).filter((it) => String(it.expense_id || it.expenseId) === String(e.id));
    }
    const isInflow = e.category === "Cash Inflow";
    return {
      ...e,
      refType: ref.type,
      refId: ref.id,
      domain: LEDGER_DOMAIN[ref.type] || (isInflow ? "cashflow" : e.category === "Groceries" ? "grocery" : "expense"),
      desc: cleanRefTag(e.desc || e.description) || "Expense",
      isInflow,
      amount: Number(e.amount || 0),
      items,
    };
  });
}

// Wallets screen: only money that moved in or out of a wallet
function getUnifiedCashTransactionsList() {
  return [...(appState.cashTransactions || [])];
}

// ---------- writing money ----------
function nowTimeFor(date) {
  return date === getTodayString() ? getCleanTimeString() : "";
}

/** Adds a ledger line and, when a wallet is chosen, moves its balance. */
async function writeMoney({ refType, refId = null, date, category, description, amount, method, notes = "", inflow = false, time }) {
  const { data } = await localDb.from("expense_ledger").insert([{
    user_id: currentUser.id,
    date,
    time: time ?? nowTimeFor(date),
    category,
    description,
    amount,
    payment_method: method || "",
    ref_type: refType,
    ref_id: refId,
  }]).select();
  const line = data[0];
  const acc = findWallet(method);
  if (acc) {
    const fresh = (await localDb.from("accounts").select("*").eq("id", acc.id)).data[0];
    await localDb.from("accounts").update({ balance: Number(fresh.balance) + (inflow ? amount : -amount) }).eq("id", acc.id);
    await localDb.from("cash_transactions").insert([{
      user_id: currentUser.id,
      type: inflow ? "Inflow" : "Outflow",
      account_id: acc.id,
      account_name: acc.name,
      amount,
      category,
      person: "Household",
      date,
      notes: notes || description,
      ref_type: "ledger",
      ref_id: line.id,
    }]);
  }
  return line;
}

// ---------- plans: describe a change so it can be undone ----------
// { deletes: { table: [rows] }, updates: [{ table, id, before, after }], wallets: { accountId: delta } }
function emptyPlan() {
  return { deletes: {}, updates: [], wallets: {} };
}
function planDelete(plan, table, rows) {
  if (!rows || !rows.length) return;
  plan.deletes[table] = (plan.deletes[table] || []).concat(rows);
}
function planWallet(plan, accountId, delta) {
  if (accountId === null || accountId === undefined || !delta) return;
  plan.wallets[accountId] = (plan.wallets[accountId] || 0) + delta;
}

async function rowsWhere(table, filters) {
  let q = localDb.from(table).select("*");
  Object.entries(filters).forEach(([k, v]) => (q = q.eq(k, v)));
  return (await q).data || [];
}

/** Adds a ledger line and its wallet movements to a plan (wallet effects are reversed). */
async function planLedgerLine(plan, line) {
  planDelete(plan, "expense_ledger", [line]);
  if (line.category === "Groceries") planDelete(plan, "expense_items", await rowsWhere("expense_items", { expense_id: line.id }));
  const cash = await rowsWhere("cash_transactions", { ref_type: "ledger", ref_id: line.id });
  planDelete(plan, "cash_transactions", cash);
  cash.forEach((c) => planWallet(plan, c.account_id, c.type === "Inflow" ? -Number(c.amount) : Number(c.amount)));
}

async function ledgerLinesFor(refType, refId) {
  return rowsWhere("expense_ledger", { ref_type: refType, ref_id: refId });
}

/** Wallets that would drop below zero if this plan ran. */
function planShortfalls(plan) {
  const out = [];
  Object.entries(plan.wallets).forEach(([id, delta]) => {
    const acc = (appState.accounts || []).find((a) => String(a.id) === String(id));
    if (acc && delta < 0 && Number(acc.balance) + delta < -0.0001) out.push({ acc, need: -delta });
  });
  return out;
}

async function applyPlan(plan) {
  for (const [table, rows] of Object.entries(plan.deletes)) {
    for (const r of rows) await localDb.from(table).delete().eq("id", r.id);
  }
  for (const u of plan.updates) await localDb.from(u.table).update(u.after).eq("id", u.id);
  for (const [id, delta] of Object.entries(plan.wallets)) {
    const acc = (await localDb.from("accounts").select("*").eq("id", id)).data[0];
    if (acc) await localDb.from("accounts").update({ balance: Number(acc.balance) + delta }).eq("id", id);
  }
}

async function revertPlan(plan) {
  for (const [table, rows] of Object.entries(plan.deletes)) {
    if (rows.length) await localDb.from(table).insert(rows);
  }
  for (const u of plan.updates) await localDb.from(u.table).update(u.before).eq("id", u.id);
  for (const [id, delta] of Object.entries(plan.wallets)) {
    const acc = (await localDb.from("accounts").select("*").eq("id", id)).data[0];
    if (acc) await localDb.from("accounts").update({ balance: Number(acc.balance) - delta }).eq("id", id);
  }
}

// ---------- deleting, with a summary and Undo ----------
const DELETE_WORDS = {
  transport: "trip",
  personal: "item",
  piggery: "purchase",
  "grocery-run": "grocery run",
  bill: "bill",
  "bill-payment": "bill payment",
  "money-in": "money-in record",
  ledger: "ledger line",
  pig: "pig profile",
  feed: "feed formula",
  grocery: "grocery item",
  wallet: "wallet",
  transfer: "transfer",
  credit: "credit",
  "credit-payment": "payment",
};
const RECORD_TABLE = { transport: "transport_expenses", personal: "personal_expenses", piggery: "piggery_expenses" };

async function buildDeletePlan(domain, id, opts = {}) {
  const plan = emptyPlan();
  let title = "";
  if (RECORD_TABLE[domain]) {
    const rec = (await rowsWhere(RECORD_TABLE[domain], { id }))[0];
    if (!rec) return null;
    planDelete(plan, RECORD_TABLE[domain], [rec]);
    for (const line of await ledgerLinesFor(domain, id)) await planLedgerLine(plan, line);
    title = rec.route || rec.item || rec.mode || "record";
  } else if (domain === "credit") {
    const c = (await rowsWhere("credits", { id }))[0];
    if (!c) return null;
    planDelete(plan, "credits", [c]);
    if (opts.withPayments) {
      for (const t of ["credit-start", "credit"]) for (const line of await ledgerLinesFor(t, id)) await planLedgerLine(plan, line);
    }
    title = c.title || c.party;
  } else if (domain === "grocery-run" || domain === "bill-payment" || domain === "money-in" || domain === "ledger" || domain === "credit-payment") {
    const line = (await rowsWhere("expense_ledger", { id }))[0];
    if (!line) return null;
    await planLedgerLine(plan, line);
    title = cleanRefTag(line.description);
    if (domain === "bill-payment") {
      const bill = (appState.bills || []).find((b) => String(b.id) === String(line.ref_id));
      if (bill && bill.status === "Paid") {
        plan.updates.push({ table: "recurring_bills", id: bill.id, before: { status: "Paid", paid_at: bill.paidAt ? new Date(bill.paidAt).toISOString() : null, actual: bill.actual }, after: { status: "Pending", paid_at: null } });
      }
    }
  } else if (domain === "bill") {
    const bill = (await rowsWhere("recurring_bills", { id }))[0];
    if (!bill) return null;
    planDelete(plan, "recurring_bills", [bill]);
    if (opts.withPayments) for (const line of await ledgerLinesFor("bill", id)) await planLedgerLine(plan, line);
    title = bill.name;
  } else if (domain === "pig") {
    const pig = (await rowsWhere("pigs", { id }))[0];
    if (!pig) return null;
    planDelete(plan, "pigs", [pig]);
    planDelete(plan, "feed_consumption_logs", await rowsWhere("feed_consumption_logs", { pig_id: id }));
    title = pig.name;
  } else if (domain === "feed") {
    const name = String(id).toLowerCase();
    const buys = ((await localDb.from("piggery_expenses").select("*")).data || []).filter((p) => p.category === "Feeds (Lawog)" && String(p.item || "").trim().toLowerCase() === name);
    planDelete(plan, "piggery_expenses", buys);
    for (const b of buys) for (const line of await ledgerLinesFor("piggery", b.id)) await planLedgerLine(plan, line);
    planDelete(plan, "feed_consumption_logs", ((await localDb.from("feed_consumption_logs").select("*")).data || []).filter((l) => String(l.feed_type || "").toLowerCase() === name));
    ((await localDb.from("pigs").select("*")).data || [])
      .filter((p) => String(p.feed_type || "").toLowerCase() === name)
      .forEach((p) => plan.updates.push({ table: "pigs", id: p.id, before: { feed_type: p.feed_type }, after: { feed_type: "" } }));
    title = id;
  } else if (domain === "grocery") {
    const g = (await rowsWhere("groceries", { id }))[0];
    if (!g) return null;
    planDelete(plan, "groceries", [g]);
    title = g.name;
  } else if (domain === "wallet") {
    const a = (await rowsWhere("accounts", { id }))[0];
    if (!a) return null;
    planDelete(plan, "accounts", [a]);
    title = a.name;
  } else if (domain === "transfer") {
    const t = (await rowsWhere("cash_transactions", { id }))[0];
    if (!t) return null;
    planDelete(plan, "cash_transactions", [t]);
    planWallet(plan, t.account_id, Number(t.amount));
    planWallet(plan, t.ref_id, -Number(t.amount));
    title = "transfer";
  }
  plan.title = title;
  return plan;
}

function describePlan(domain, plan) {
  const lines = [];
  const n = (t) => (plan.deletes[t] || []).length;
  if (n("expense_ledger")) lines.push(`${n("expense_ledger")} ledger line${n("expense_ledger") === 1 ? "" : "s"} will be removed too.`);
  if (n("feed_consumption_logs")) lines.push(`${n("feed_consumption_logs")} feeding log${n("feed_consumption_logs") === 1 ? "" : "s"} will be removed.`);
  Object.entries(plan.wallets).forEach(([id, delta]) => {
    const acc = (appState.accounts || []).find((a) => String(a.id) === String(id));
    if (!acc || !delta) return;
    lines.push(delta > 0 ? `${formatPHP(delta)} goes back to ${acc.name}.` : `${formatPHP(-delta)} comes out of ${acc.name}.`);
  });
  if (domain === "wallet") lines.push("Records paid from it stay in your ledger.");
  if (domain === "grocery") lines.push("Only the item is removed from your list. Past grocery runs stay in the ledger.");
  if (plan.updates.some((u) => u.table === "recurring_bills")) lines.push("The bill goes back to unpaid.");
  if (domain === "credit" && !n("expense_ledger")) lines.push("Its money in and out stays in your ledger and wallets.");
  if (domain === "credit-payment") lines.push("The credit counts one payment less.");
  return lines.join("\n") || "This can be undone right after.";
}

let lastUndo = null;

/** Asks, deletes, then offers Undo for a few seconds. */
async function confirmDelete(domain, id, opts = {}) {
  const plan = await buildDeletePlan(domain, id, opts);
  if (!plan) {
    showToast("That record is already gone.", "warning");
    await reloadState();
    return;
  }
  const short = planShortfalls(plan);
  if (short.length) {
    const s = short[0];
    showErrorPrompt(`Not enough in ${s.acc.name}`, `Deleting this takes ${formatPHP(s.need)} out of ${s.acc.name}, which only has ${formatPHP(s.acc.balance)}. Move money into ${s.acc.name} first.`);
    return;
  }
  const word = DELETE_WORDS[domain] || "record";
  openConfirmModal({
    title: `Delete ${plan.title ? `“${plan.title}”` : `this ${word}`}?`,
    message: describePlan(domain, plan),
    color: "rose",
    confirmText: "Delete",
    iconName: "trash-2",
    onConfirm: async () => {
      try {
        await applyPlan(plan);
        closeSheets();
        await reloadState();
        lastUndo = plan;
        showToast(`Deleted ${word}.`, "warning", { actionLabel: "Undo", onAction: undoLastDelete });
      } catch (err) {
        console.error(err);
        showToast("Couldn't delete that. Nothing was changed.", "danger");
        await reloadState();
      }
    },
  });
}

async function undoLastDelete() {
  if (!lastUndo) return;
  const plan = lastUndo;
  lastUndo = null;
  try {
    await revertPlan(plan);
    await reloadState();
    showToast("Restored.", "success");
  } catch (err) {
    console.error(err);
    showToast("Couldn't undo that delete.", "danger");
  }
}

// Kept for older callers
function executeUniversalCascadeDelete({ domain, id }) {
  const map = { "piggery-expense": "piggery", cashflow: "money-in" };
  return confirmDelete(map[domain] || domain, id);
}
function promptDeleteAccount(id) {
  return confirmDelete("wallet", id);
}
function promptDeleteTransfer(id) {
  return confirmDelete("transfer", id);
}

// ---------- one-time upgrade of older data ----------
// Turns "[ref:transport:12]" text tags into real links, points wallet rows at
// their ledger line, and gives any record that never got a ledger line one.
async function migrateLedgerLinks() {
  const ledger = (await localDb.from("expense_ledger").select("*")).data || [];
  const cash = (await localDb.from("cash_transactions").select("*")).data || [];
  let changed = 0;

  for (const line of ledger) {
    if (line.ref_type) continue;
    const m = String(line.description || "").match(/\[ref:([a-z0-9_-]+):([^\]]+)\]/i);
    let upd = null;
    if (m) {
      const t = m[1].toLowerCase();
      const desc = cleanRefTag(line.description);
      if (t === "cashflow") {
        upd = { ref_type: "money-in", ref_id: null, description: desc, _ct: m[2] };
      } else {
        upd = { ref_type: t, ref_id: isNaN(Number(m[2])) ? m[2] : Number(m[2]), description: desc };
      }
    } else if (line.category === "Groceries") upd = { ref_type: "grocery-run", ref_id: null };
    else if (line.category === "Cash Inflow") upd = { ref_type: "money-in", ref_id: null };
    else upd = { ref_type: "other", ref_id: null };
    const ctId = upd._ct;
    delete upd._ct;
    await localDb.from("expense_ledger").update(upd).eq("id", line.id);
    Object.assign(line, upd);
    if (ctId) {
      const ct = cash.find((c) => String(c.id) === String(ctId));
      if (ct && ct.ref_type !== "ledger") {
        await localDb.from("cash_transactions").update({ ref_type: "ledger", ref_id: line.id }).eq("id", ct.id);
        ct.ref_type = "ledger";
        ct.ref_id = line.id;
      }
    }
    changed++;
  }

  // Old wallet rows pointed at the record; point them at its ledger line
  for (const c of cash) {
    if (c.ref_type === "ledger" || c.type === "Transfer") continue;
    let line = null;
    if (c.ref_type === "grocery") line = ledger.find((l) => String(l.id) === String(c.ref_id));
    else if (["transport", "personal", "piggery"].includes(c.ref_type)) line = ledger.find((l) => l.ref_type === c.ref_type && String(l.ref_id) === String(c.ref_id));
    else if (c.ref_type === "bill") line = ledger.find((l) => l.ref_type === "bill" && String(l.ref_id) === String(c.ref_id) && l.date === c.date);
    if (line) {
      await localDb.from("cash_transactions").update({ ref_type: "ledger", ref_id: line.id }).eq("id", c.id);
      changed++;
    }
  }

  // Money that came into a wallet but never got a ledger line
  for (const c of (await localDb.from("cash_transactions").select("*")).data || []) {
    if (c.type !== "Inflow" || c.ref_type === "ledger") continue;
    const { data } = await localDb.from("expense_ledger").insert([{ user_id: currentUser.id, date: c.date, time: "", category: "Cash Inflow", description: `Money in: ${c.category || "Deposit"}${c.account_name ? ` (${c.account_name})` : ""}${c.notes ? ` - ${c.notes}` : ""}`, amount: Number(c.amount), payment_method: c.account_name || "", ref_type: "money-in", ref_id: null }]).select();
    await localDb.from("cash_transactions").update({ ref_type: "ledger", ref_id: data[0].id }).eq("id", c.id);
    changed++;
  }

  // Records that never got a ledger line
  const linked = new Set(ledger.filter((l) => l.ref_type).map((l) => `${l.ref_type}:${l.ref_id}`));
  const missing = [
    ["transport", "transport_expenses", (r) => ({ category: "Transportation", description: `${r.mode} - ${r.route}`, amount: Number(r.amount) })],
    ["personal", "personal_expenses", (r) => ({ category: "Personal Use", description: `${r.item}${Number(r.quantity) > 1 ? ` (${r.quantity}x)` : ""}`, amount: Number(r.total_amount) })],
    ["piggery", "piggery_expenses", (r) => ({ category: "Piggery & Feeds", description: `${r.category}: ${r.item}`, amount: Number(r.amount) })],
  ];
  for (const [type, table, shape] of missing) {
    for (const r of (await localDb.from(table).select("*")).data || []) {
      if (linked.has(`${type}:${r.id}`)) continue;
      const s = shape(r);
      await localDb.from("expense_ledger").insert([{ user_id: currentUser.id, date: r.date, time: "", ...s, payment_method: r.payment_method || "", ref_type: type, ref_id: r.id }]);
      changed++;
    }
  }
  if (changed) console.info(`[HomeOps] linked ${changed} older records to the ledger`);
}
