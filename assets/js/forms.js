// ==========================================
// FORMS: one sheet, a different layout per tracker.
// Every form: labels above fields, 16px inputs, one column on phones,
// live totals, and a wallet picker that warns before you overspend.
// ==========================================

let FORM = null; // { kind, onSubmit, onChange }

// ---------- shell ----------
function openForm({ kind, title, subtitle = "", iconName, tone, band = "", body, submitLabel, onSubmit, onChange, onClose, footNote = "" }) {
  if (FORM && FORM.onClose) FORM.onClose(); // the form being replaced
  FORM = { kind, onSubmit, onChange, onClose };
  const panel = document.getElementById("form-panel");
  panel.dataset.kind = kind;
  panel.classList.remove("is-expanded");
  panel.style.transform = "";
  panel.innerHTML = `
    <div class="form-head ${band}" data-drag-handle>
      <div class="sheet-handle md:hidden" aria-hidden="true"><span class="sheet-grip"></span></div>
      <div class="flex items-start gap-3">
        <span class="row-icon ${tone} w-11 h-11">${icon(iconName, "w-5 h-5")}</span>
        <div class="flex-1 min-w-0">
          <h3 id="form-title" class="font-display text-[20px] font-bold text-ink leading-tight">${esc(title)}</h3>
          ${subtitle ? `<p class="text-[13px] text-slate-500 mt-0.5">${esc(subtitle)}</p>` : ""}
        </div>
        <button type="button" onclick="requestCloseForm()" class="sheet-close" aria-label="Close">${icon("x", "w-4 h-4")}</button>
      </div>
    </div>
    <form id="form-el" class="form-body" novalidate onsubmit="submitForm(event)" oninput="formChanged()" onchange="formChanged()">
      ${body}
      <p id="form-error" class="form-error hidden" role="alert"></p>
    </form>
    <div class="form-foot">
      ${footNote ? `<p class="text-[12px] text-slate-500 mb-2 text-center">${footNote}</p>` : ""}
      <button type="button" id="form-wallet-line" class="form-wallet-line hidden" onclick="focusWalletPick()"></button>
      <button type="submit" form="form-el" id="form-submit" class="btn-primary w-full h-12 text-[15px]">${submitLabel}</button>
    </div>`;
  document.getElementById("form-sheet").classList.add("is-open");
  document.body.classList.add("sheet-open");
  if (typeof lucide !== "undefined") lucide.createIcons();
  formChanged();
  // Remember how the form looked once the opener has finished filling it in,
  // so closing can tell whether anything would be lost
  const opened = FORM;
  setTimeout(() => {
    if (FORM === opened) opened.initial = formSnapshot();
  }, 0);
  if (typeof syncOverlayHistory === "function") syncOverlayHistory();
  const first = panel.querySelector("[data-autofocus]");
  if (first && window.matchMedia("(pointer: fine)").matches) setTimeout(() => first.focus(), 60);
}

function closeForm() {
  if (FORM && FORM.onClose) FORM.onClose();
  document.getElementById("form-sheet").classList.remove("is-open");
  if (!document.querySelector(".sheet.is-open")) document.body.classList.remove("sheet-open");
  FORM = null;
  if (typeof syncOverlayHistory === "function") syncOverlayHistory();
}

// Every value in the form, so a later copy can be compared with this one
function formSnapshot() {
  const el = document.getElementById("form-el");
  if (!el) return "";
  const values = [...el.querySelectorAll("input, select, textarea")].map((i) => (i.type === "checkbox" || i.type === "radio" ? i.checked : i.value));
  return JSON.stringify(values);
}

function formIsDirty() {
  if (!FORM) return false;
  if (FORM.alwaysAsk) return true;
  return FORM.initial != null && formSnapshot() !== FORM.initial;
}

// Close the form from the X, backdrop, Esc, Back or a drag, asking first if
// something typed (or a scanned receipt) would be lost. `then` runs after it closes.
function requestCloseForm(then) {
  const done = () => {
    closeForm();
    if (typeof then === "function") then();
  };
  if (!formIsDirty()) return done();
  const scanned = !!FORM.alwaysAsk;
  openConfirmModal({
    title: scanned ? "Discard this scanned receipt?" : "Discard this entry?",
    message: scanned ? "The items read from your photo haven't been saved yet." : "What you've entered hasn't been saved yet.",
    color: "rose",
    iconName: "trash-2",
    confirmText: "Discard",
    cancelText: "Keep editing",
    onConfirm: done,
  });
}

async function submitForm(e) {
  if (e) e.preventDefault();
  if (!FORM || !FORM.onSubmit) return;
  const btn = document.getElementById("form-submit");
  formError("");
  btn.disabled = true;
  try {
    const ok = await FORM.onSubmit();
    if (ok !== false) closeForm();
  } catch (err) {
    console.error(err);
    formError(err.message || "Something went wrong. Nothing was saved.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function formChanged() {
  if (FORM && FORM.onChange) FORM.onChange();
  refreshWalletPick();
}

function formError(msg) {
  const el = document.getElementById("form-error");
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle("hidden", !msg);
  if (msg) {
    el.classList.remove("shake");
    void el.offsetWidth;
    el.classList.add("shake");
  }
}

// read a field
function fv(name) {
  const el = document.querySelector(`#form-el [data-f="${name}"]`);
  if (!el) return "";
  return (el.value || "").trim();
}
function fnum(name) {
  const n = parseFloat(String(fv(name)).replace(/[,₱\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}
function setF(name, value) {
  const el = document.querySelector(`#form-el [data-f="${name}"]`);
  if (el) el.value = value;
}

// ---------- field builders ----------
const F = {
  label(text, extra = "") {
    return `<span class="f-lbl">${text}${extra ? ` <span class="f-lbl-note">${extra}</span>` : ""}</span>`;
  },
  text(name, value = "", { label, placeholder = "", list = "", autofocus = false, note = "" } = {}) {
    return `<label class="f-field">${label ? F.label(label, note) : ""}
      <input class="f-input" type="text" data-f="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${list ? `list="${list}"` : ""} ${autofocus ? "data-autofocus" : ""} autocomplete="off" /></label>`;
  },
  money(name, value = "", { label = "Amount", big = false, autofocus = false, note = "" } = {}) {
    return `<label class="f-field">${label ? F.label(label, note) : ""}
      <span class="f-money ${big ? "is-big" : ""}"><span class="f-peso">₱</span><input type="text" inputmode="decimal" class="${big ? "big-amt" : ""}" data-f="${name}" value="${value === "" || value === null || value === undefined ? "" : esc(value)}" placeholder="0.00" ${autofocus ? "data-autofocus" : ""} autocomplete="off" /></span></label>`;
  },
  number(name, value = "", { label, suffix = "", step = "any", placeholder = "0" } = {}) {
    return `<label class="f-field">${label ? F.label(label) : ""}
      <span class="f-suffixed"><input class="f-input" type="text" inputmode="decimal" data-f="${name}" value="${esc(value)}" placeholder="${placeholder}" autocomplete="off" />${suffix ? `<span class="f-suffix">${suffix}</span>` : ""}</span></label>`;
  },
  date(name, value = getTodayString(), { label = "Date", note = "" } = {}) {
    return `<label class="f-field">${F.label(label, note)}<input class="f-input" type="date" data-f="${name}" value="${esc(value)}" /></label>`;
  },
  time(name, value = "07:00", { label = "" } = {}) {
    return `<label class="f-field">${label ? F.label(label) : ""}<input class="f-input" type="time" data-f="${name}" value="${esc(value)}" /></label>`;
  },
  note(name, value = "", { label = "Note", placeholder = "Optional" } = {}) {
    return `<label class="f-field">${F.label(label, "optional")}<textarea class="f-input f-textarea" data-f="${name}" rows="2" placeholder="${esc(placeholder)}">${esc(value)}</textarea></label>`;
  },
  select(name, value, options, { label } = {}) {
    return `<label class="f-field">${label ? F.label(label) : ""}<select class="f-input" data-f="${name}">${options
      .map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`)
      .join("")}</select></label>`;
  },
  // single-choice chips; options: [value, label, iconName?]
  picks(name, value, options, { label = "", wrap = true, size = "" } = {}) {
    return `<div class="f-field">${label ? F.label(label) : ""}
      <input type="hidden" data-f="${name}" value="${esc(value)}" />
      <div class="f-picks ${wrap ? "" : "is-scroll"} ${size}" role="radiogroup">${options
        .map(
          ([v, l, ic]) =>
            `<button type="button" role="radio" aria-checked="${String(v) === String(value)}" class="f-pick ${String(v) === String(value) ? "is-on" : ""}" data-v="${esc(v)}" onclick="pickChip(this, '${name}')">${ic ? icon(ic, "w-[18px] h-[18px]") : ""}<span>${esc(l)}</span></button>`
        )
        .join("")}</div></div>`;
  },
  wallet(name, value = "", { label = "Paid from", amountField = "amount", inflow = false, required = false, summary = true } = {}) {
    const accounts = appState.accounts || [];
    const opts = [];
    if (!required || !accounts.length) opts.push(["", "No wallet", "Just record it"]);
    accounts.forEach((a) => opts.push([a.name, a.name, formatPHP(a.balance)]));
    if (required && accounts.length && !findWallet(value)) value = accounts[0].name;
    return `<div class="f-field">${F.label(label, accounts.length ? "" : "optional")}
      <input type="hidden" data-f="${name}" value="${esc(value)}" />
      <div class="f-wallets" role="radiogroup" aria-label="${esc(label)}" data-wallet-pick="${name}" data-amount-field="${amountField}" data-inflow="${inflow ? 1 : 0}" data-summary="${summary ? 1 : 0}">${opts
        .map(
          ([v, l, sub]) => `<button type="button" role="radio" aria-checked="${v === value}" class="f-wallet ${v === value ? "is-on" : ""}" data-v="${esc(v)}" onclick="pickChip(this, '${name}')">
            <span class="f-wallet-name">${esc(l)}</span><span class="f-wallet-sub">${esc(sub)}</span></button>`
        )
        .join("")}</div>
      ${accounts.length ? "" : `<button type="button" class="f-link" onclick="requestCloseForm(openWalletForm)">${icon("plus", "w-3.5 h-3.5")}Add a wallet to track balances</button>`}
      <p class="f-wallet-warn hidden" data-wallet-warn="${name}"></p></div>`;
  },
  stepper(name, value = 1, { label = "", min = 1, max = 999, step = 1, suffix = "" } = {}) {
    return `<div class="f-field">${label ? F.label(label) : ""}
      <div class="f-stepper"><button type="button" onclick="stepF('${name}', -${step}, ${min}, ${max})" aria-label="Less">${icon("minus", "w-4 h-4")}</button>
      <input type="text" inputmode="decimal" data-f="${name}" value="${esc(value)}" /><span class="f-step-suffix">${suffix}</span>
      <button type="button" onclick="stepF('${name}', ${step}, ${min}, ${max})" aria-label="More">${icon("plus", "w-4 h-4")}</button></div></div>`;
  },
  row(...cols) {
    return `<div class="f-row">${cols.join("")}</div>`;
  },
};

// The wallet last used for this kind of record, so a new one starts there.
// Records saved without a wallet are skipped: "No wallet" is always picked on purpose.
// Falls back to the wallet last used for any spending.
function lastWalletFor(refType) {
  const latest = (match) => {
    let best = null;
    for (const e of appState.expenses || []) {
      if (!match(e) || !findWallet(e.method)) continue;
      const newer = !best || (e.date || "") > (best.date || "") || ((e.date || "") === (best.date || "") && Number(e.id) > Number(best.id));
      if (newer) best = e;
    }
    return best ? findWallet(best.method).name : "";
  };
  const SPENDING = ["transport", "personal", "grocery-run", "piggery", "bill", "credit"];
  return latest((e) => e.refType === refType) || latest((e) => SPENDING.includes(e.refType));
}

function pickChip(btn, name) {
  const group = btn.parentElement;
  group.querySelectorAll("button").forEach((b) => {
    b.classList.toggle("is-on", b === btn);
    b.setAttribute("aria-checked", b === btn);
  });
  const input = group.parentElement.querySelector(`[data-f="${name}"]`);
  if (input) input.value = btn.dataset.v;
  formChanged();
}

function stepF(name, delta, min, max) {
  const el = document.querySelector(`#form-el [data-f="${name}"]`);
  if (!el) return;
  const cur = parseFloat(el.value) || 0;
  const next = Math.min(max, Math.max(min, Math.round((cur + delta) * 100) / 100));
  el.value = next;
  el.classList.remove("amount-flash");
  void el.offsetWidth;
  el.classList.add("amount-flash");
  formChanged();
}

// Live warning on the wallet picker when the amount is more than the balance
function refreshWalletPick() {
  document.querySelectorAll("#form-el [data-wallet-pick]").forEach((group) => {
    const name = group.dataset.walletPick;
    const amount = FORM && FORM.amountFor ? FORM.amountFor() : fnum(group.dataset.amountField);
    const credit = FORM && FORM.creditFor ? FORM.creditFor() : {};
    const inflow = group.dataset.inflow === "1";
    group.querySelectorAll(".f-wallet").forEach((b) => {
      const acc = findWallet(b.dataset.v);
      const left = acc ? Number(acc.balance) + (credit[acc.name] || 0) + (inflow ? amount : -amount) : 0;
      const short = acc && left < -0.0001;
      b.classList.toggle("is-short", !!short);
    });
    const warn = document.querySelector(`#form-el [data-wallet-warn="${name}"]`);
    const chosen = findWallet(fv(name));
    const have = chosen ? Number(chosen.balance) + (credit[chosen.name] || 0) : 0;
    if (warn) {
      const short = !inflow && chosen && amount > have + 0.0001; // money in can only fall short on an edit; the summary line says so
      // The summary line by the Save button covers the normal case; here only the problem shows
      if (short && amount > 0) {
        warn.textContent = `${chosen.name} only has ${formatPHP(have)}. Short by ${formatPHP(amount - have)}.`;
        warn.classList.remove("hidden");
      } else warn.classList.add("hidden");
    }
    if (group.dataset.summary === "1") walletSummary({ chosen, amount, have, inflow, hasWallets: !!(appState.accounts || []).length });
  });
}

// One line above the Save button saying where the money comes from (or goes),
// so the wallet is visible even when the picker is scrolled out of view.
function walletSummary({ chosen, amount, have, inflow, hasWallets }) {
  const line = document.getElementById("form-wallet-line");
  if (!line) return;
  if (!hasWallets) {
    line.classList.add("hidden");
    return;
  }
  // have = balance with an edited record's old money already undone
  const after = inflow ? have + amount : have - amount;
  const short = chosen && after < -0.0001;
  let text;
  if (!chosen) text = `${icon("wallet-minimal", "w-4 h-4 shrink-0 text-sun-600")}<span class="fwl-text">No wallet · balances won't change</span>`;
  else if (short) text = `${icon("triangle-alert", "w-4 h-4 shrink-0")}<span class="fwl-text"><b>${esc(chosen.name)}</b> is short by ${formatPHP(-after)}</span>`;
  else if (inflow) text = `${icon("wallet", "w-4 h-4 shrink-0 text-forest-700")}<span class="fwl-text">Into <b>${esc(chosen.name)}</b>${amount > 0 ? ` · will have ${formatPHP(after)}` : ""}</span>`;
  else text = `${icon("wallet", "w-4 h-4 shrink-0 text-forest-700")}<span class="fwl-text">From <b>${esc(chosen.name)}</b> · ${amount > 0 ? `${formatPHP(have - amount)} left after` : `${formatPHP(have)} available`}</span>`;
  line.innerHTML = `${text}<span class="fwl-change">Change</span>`;
  line.className = `form-wallet-line${short ? " is-short" : !chosen ? " is-none" : ""}`;
  line.setAttribute("aria-label", `${line.textContent.replace(/Change$/, "").trim()}. Change wallet`);
  if (typeof lucide !== "undefined") lucide.createIcons();
}

function focusWalletPick() {
  const group = document.querySelector("#form-el [data-wallet-pick]");
  if (!group) return;
  const box = document.getElementById("form-el");
  const top = group.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - box.clientHeight / 3;
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches && document.visibilityState === "visible";
  box.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  const on = group.querySelector(".f-wallet.is-on") || group.querySelector(".f-wallet");
  if (on) on.focus({ preventScroll: true });
}

function need(cond, msg) {
  if (!cond) {
    formError(msg);
    return false;
  }
  return true;
}

// Money that will return to each wallet when an existing record is replaced
async function creditsForRecord(refType, refId) {
  const plan = emptyPlan();
  for (const line of await ledgerLinesFor(refType, refId)) await planLedgerLine(plan, line);
  return { plan, credit: walletCredits(plan) };
}

// Same, for records that are a ledger line themselves (grocery runs, money in)
async function creditsForLine(lineId) {
  const line = (await localDb.from("expense_ledger").select("*").eq("id", lineId)).data?.[0];
  if (!line) return null;
  const plan = emptyPlan();
  await planLedgerLine(plan, line);
  return { line, plan, credit: walletCredits(plan) };
}

// While editing, the wallet preview counts the old record's money as already
// undone (a ₱1,000 run being edited doesn't also take ₱1,000 from the balance)
async function primeEditCredit(pending) {
  const opened = FORM;
  const old = await pending;
  if (!old || FORM !== opened) return;
  opened.creditFor = () => old.credit;
  refreshWalletPick();
}

// A plan's wallet changes by wallet name: + money going back in, - money coming out
function walletCredits(plan) {
  const credit = {};
  Object.entries(plan.wallets).forEach(([id, d]) => {
    const acc = (appState.accounts || []).find((a) => String(a.id) === String(id));
    if (acc) credit[acc.name] = (credit[acc.name] || 0) + d;
  });
  return credit;
}

// Saves a tracker record and its ledger line; on edit, swaps the old money out first
async function saveTracked({ refType, table, editId, row, category, description, amount, method, date, notes, what }) {
  let old = null;
  if (editId) old = await creditsForRecord(refType, editId);
  if (!ensureWalletFunds(method, amount, what, old ? old.credit[findWallet(method)?.name] || 0 : 0)) return false;
  let id = editId;
  if (editId) {
    await applyPlan(old.plan);
    await localDb.from(table).update(row).eq("id", editId);
  } else {
    const { data } = await localDb.from(table).insert([{ user_id: currentUser.id, ...row }]).select();
    id = data[0].id;
  }
  await writeMoney({ refType, refId: id, date, category, description, amount, method, notes });
  await reloadState();
  return true;
}

function recentValues(list, fn, limit = 6) {
  const seen = [];
  [...list].reverse().forEach((x) => {
    const v = (fn(x) || "").trim();
    if (v && !seen.some((s) => s.toLowerCase() === v.toLowerCase())) seen.push(v);
  });
  return seen.slice(0, limit);
}

// =====================================================
// TRANSPORT — a ticket: mode, from → to, fare
// =====================================================
const TRANSPORT_MODES = [
  ["Jeepney", "bus"],
  ["Tricycle", "bike"],
  ["Bus", "bus-front"],
  ["Grab / Taxi", "car-taxi-front"],
  ["Motorcycle fuel", "fuel"],
  ["Car fuel", "fuel"],
  ["Parking / Toll", "square-parking"],
  ["Repairs", "wrench"],
];

function openTransportForm(id) {
  const t = id ? (appState.transportExpenses || []).find((x) => String(x.id) === String(id)) : null;
  const known = TRANSPORT_MODES.map((m) => m[0].toLowerCase());
  const extra = recentValues(appState.transportExpenses || [], (x) => x.mode).filter((m) => !known.includes(m.toLowerCase()));
  const modes = [...TRANSPORT_MODES.map(([m, ic]) => [m, m, ic]), ...extra.map((m) => [m, m, modeIcon(m)])];
  let from = "", to = "";
  if (t && t.route) {
    const parts = t.route.split(/\s*(?:→|⇄|->)\s*/);
    from = parts[0] || "";
    to = parts[1] || "";
  }
  const places = recentValues(appState.transportExpenses || [], (x) => (x.route || "").split(/\s*(?:→|⇄|->)\s*/)[0]).concat(recentValues(appState.transportExpenses || [], (x) => (x.route || "").split(/\s*(?:→|⇄|->)\s*/)[1]));
  openForm({
    kind: "transport",
    title: t ? "Edit trip" : "Log a trip",
    subtitle: "Fares, fuel, parking and repairs",
    iconName: "bus",
    tone: "bg-orange-100 text-orange-700",
    band: "band-orange",
    body: `
      ${F.picks("mode", t ? t.mode : "Jeepney", modes, { label: "How did you travel?", wrap: false })}
      <div class="ticket">
        <div class="ticket-route">
          ${F.text("from", from, { label: "From", placeholder: "e.g. Home", list: "dl-places" })}
          <span class="ticket-arrow" id="ticket-arrow" aria-hidden="true">${icon("arrow-right", "w-4 h-4")}</span>
          ${F.text("to", to, { label: "To", placeholder: "e.g. Town market", list: "dl-places" })}
        </div>
        <div class="ticket-cut"></div>
        <div class="ticket-fare">
          ${F.money("amount", t ? t.amount : "", { label: "Fare", big: true, autofocus: !t })}
          <label class="f-check"><input type="checkbox" data-f-check="round" ${t && /⇄/.test(t.route || "") ? "checked" : ""} onchange="formChanged()" /><span>Round trip <span class="text-slate-500 font-medium">(×2)</span></span></label>
        </div>
      </div>
      <datalist id="dl-places">${places.map((p) => `<option value="${esc(p)}">`).join("")}</datalist>
      ${F.wallet("method", t ? t.method || "" : lastWalletFor("transport"))}
      ${F.row(F.date("date", t ? t.date : getTodayString()), "")}
      ${F.note("notes", t ? t.notes : "", { placeholder: "e.g. with groceries" })}`,
    submitLabel: t ? "Save trip" : "Log trip",
    onChange() {
      const round = document.querySelector('[data-f-check="round"]')?.checked;
      const arrow = document.getElementById("ticket-arrow");
      if (arrow) arrow.innerHTML = icon(round ? "arrow-left-right" : "arrow-right", "w-4 h-4");
      if (typeof lucide !== "undefined") lucide.createIcons();
      FORM.amountFor = () => fnum("amount") * (round && !(t && /⇄/.test(t.route || "")) ? 2 : 1);
      const btn = document.getElementById("form-submit");
      const total = FORM.amountFor();
      if (btn) btn.textContent = total > 0 ? `${t ? "Save" : "Log"} trip · ${formatPHP(total)}` : t ? "Save trip" : "Log trip";
    },
    async onSubmit() {
      const round = document.querySelector('[data-f-check="round"]')?.checked;
      const wasRound = t && /⇄/.test(t.route || "");
      const amount = fnum("amount") * (round && !wasRound ? 2 : 1);
      const mode = fv("mode");
      if (!need(mode, "Pick how you travelled.") || !need(amount > 0, "Enter the fare.")) return false;
      const a = fv("from"), b = fv("to");
      const route = a && b ? `${a} ${round ? "⇄" : "→"} ${b}` : a || b || mode;
      const date = fv("date") || getTodayString();
      const method = fv("method");
      const ok = await saveTracked({
        refType: "transport", table: "transport_expenses", editId: t?.id,
        row: { mode, route, amount, payment_method: method, notes: fv("notes"), date },
        category: "Transportation", description: `${mode} - ${route}`, amount, method, date, notes: fv("notes"), what: "this trip",
      });
      if (ok) showToast(`${t ? "Saved" : "Logged"} ${formatPHP(amount)} trip.`, "success");
      return ok;
    },
  });
  if (t) primeEditCredit(creditsForRecord("transport", t.id));
}

// =====================================================
// PERSONAL — who it's for, then price × quantity
// =====================================================
const PERSONAL_KINDS = [["Needs", "Needs", "heart-pulse"], ["Wants", "Wants", "sparkles"], ["Allowance", "Allowance", "hand-coins"], ["School", "School", "graduation-cap"], ["Health", "Health", "pill"], ["Other", "Other", "circle-dot"]];

function openPersonalForm(id) {
  const p = id ? (appState.personalExpenses || []).find((x) => String(x.id) === String(id)) : null;
  const people = ["Household", ...recentValues(appState.personalExpenses || [], (x) => x.person, 8).filter((x) => x !== "Household")];
  if (p && p.person && !people.includes(p.person)) people.push(p.person);
  openForm({
    kind: "personal",
    title: p ? "Edit spending" : "Personal spending",
    subtitle: "For one person in the family",
    iconName: "user-round",
    tone: "bg-pink-100 text-pink-700",
    band: "band-pink",
    body: `
      <div class="f-field">${F.label("Who is it for?")}
        <input type="hidden" data-f="person" value="${esc(p ? p.person : "Household")}" />
        <div class="f-people" role="radiogroup">${people
          .map((n) => `<button type="button" class="f-person ${(p ? p.person : "Household") === n ? "is-on" : ""}" data-v="${esc(n)}" onclick="pickChip(this,'person')"><span class="f-avatar">${esc(n === "Household" ? "🏠" : n.slice(0, 1).toUpperCase())}</span><span class="f-person-name">${esc(n)}</span></button>`)
          .join("")}
          <button type="button" class="f-person" onclick="addPersonChip(this)"><span class="f-avatar is-add">${icon("plus", "w-4 h-4")}</span><span class="f-person-name">Add</span></button>
        </div>
      </div>
      ${F.text("item", p ? p.item : "", { label: "What did you buy?", placeholder: "e.g. Haircut, school shoes", autofocus: !p })}
      <div class="equation">
        ${F.money("price", p ? p.price : "", { label: "Price each" })}
        <span class="eq-sign">×</span>
        ${F.stepper("qty", p ? p.quantity : 1, { label: "Qty" })}
        <span class="eq-sign">=</span>
        <div class="eq-total"><span class="f-lbl">Total</span><span id="pe-total" class="font-display text-[22px] font-bold tabular">₱0.00</span></div>
      </div>
      ${F.picks("category", p ? p.category || "Wants" : "Wants", PERSONAL_KINDS, { label: "Kind of spending" })}
      ${F.wallet("method", p ? p.method || "" : lastWalletFor("personal"))}
      ${F.row(F.date("date", p ? p.date : getTodayString()), "")}
      ${F.note("notes", p ? p.notes : "")}`,
    submitLabel: p ? "Save" : "Log spending",
    onChange() {
      const total = fnum("price") * (fnum("qty") || 1);
      const el = document.getElementById("pe-total");
      if (el) el.textContent = formatPHP(total);
      FORM.amountFor = () => total;
    },
    async onSubmit() {
      const item = fv("item");
      const price = fnum("price");
      const quantity = Math.max(1, Math.round(fnum("qty") || 1));
      const total = price * quantity;
      if (!need(item, "Say what you bought.") || !need(price > 0, "Enter the price.")) return false;
      const date = fv("date") || getTodayString();
      const method = fv("method");
      const person = fv("person") || "Household";
      const ok = await saveTracked({
        refType: "personal", table: "personal_expenses", editId: p?.id,
        row: { person, item, category: fv("category"), price, quantity, total_amount: total, payment_method: method, notes: fv("notes"), date },
        category: "Personal Use", description: `${item}${quantity > 1 ? ` (${quantity}x)` : ""} · ${person}`, amount: total, method, date, notes: fv("notes"), what: item,
      });
      if (ok) showToast(`${p ? "Saved" : "Logged"} ${item} (${formatPHP(total)}).`, "success");
      return ok;
    },
  });
  if (p) primeEditCredit(creditsForRecord("personal", p.id));
}

function addPersonChip(btn) {
  const name = (prompt("Name") || "").trim();
  if (!name) return;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "f-person";
  b.dataset.v = name;
  b.setAttribute("onclick", "pickChip(this,'person')");
  b.innerHTML = `<span class="f-avatar">${esc(name.slice(0, 1).toUpperCase())}</span><span class="f-person-name">${esc(name)}</span>`;
  btn.before(b);
  pickChip(b, "person");
}

// =====================================================
// GROCERY RUN — a receipt you fill line by line
// =====================================================
let receiptSeq = 0;
const LASTS = [["3", "3 days"], ["7", "1 week"], ["14", "2 weeks"], ["30", "1 month"], ["60", "2 months"]];

// The standard list, plus an older category a saved item already uses so editing doesn't lose it
function receiptCategories(current) {
  return current && !standardCategories.includes(current) ? [...standardCategories, current] : standardCategories;
}

function receiptLineHTML(prefill = {}) {
  const n = ++receiptSeq;
  const unsure = prefill.unsure ? ` is-unsure" oninput="this.classList.remove('is-unsure')` : "";
  return `<div class="rline anim-in${unsure}" data-line="${n}">
    ${prefill.unsure ? `<p class="rline-flag">${icon("eye", "w-3.5 h-3.5")}Hard to read. Check this line against the photo</p>` : ""}
    <div class="rline-top">
      <input class="f-input rline-name" type="text" placeholder="Item, e.g. Rice 5kg" list="dl-groceries" value="${esc(prefill.name || "")}" oninput="receiptAutofill(this)" autocomplete="off" />
      <span class="f-money rline-amt"><span class="f-peso">₱</span><input type="text" inputmode="decimal" placeholder="0.00" value="${esc(prefill.amount || "")}" class="rline-price" autocomplete="off" /></span>
    </div>
    <div class="rline-bottom">
      <select class="f-input rline-cat" aria-label="Category">${receiptCategories(prefill.category).map((c) => `<option ${c === (prefill.category || "Pantry Staples") ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <label class="rline-mini"><span>Qty</span><input type="text" inputmode="numeric" class="rline-qty" value="${esc(prefill.qty || 1)}" /></label>
      <select class="f-input rline-lasts" aria-label="Lasts about">${LASTS.map(([v, l]) => `<option value="${v}" ${v === String(prefill.lasts || 14) ? "selected" : ""}>Lasts ${l}</option>`).join("")}</select>
      <button type="button" class="rline-del" onclick="removeReceiptLine(this)" aria-label="Remove item">${icon("trash-2", "w-4 h-4")}</button>
    </div>
  </div>`;
}

function addReceiptLine(prefill) {
  const box = document.getElementById("receipt-lines");
  box.insertAdjacentHTML("beforeend", receiptLineHTML(prefill));
  if (typeof lucide !== "undefined") lucide.createIcons();
  const last = box.lastElementChild.querySelector(".rline-name");
  if (last && !prefill) last.focus();
  formChanged();
}

function removeReceiptLine(btn) {
  const box = document.getElementById("receipt-lines");
  if (box.children.length <= 1) {
    box.querySelectorAll("input").forEach((i) => (i.value = i.classList.contains("rline-qty") ? 1 : ""));
  } else btn.closest(".rline").remove();
  formChanged();
}

// Picking a known item fills in its category, last price and how long it lasts
function receiptAutofill(input, { keepCategory = false } = {}) {
  const g = (appState.groceries || []).find((x) => (x.name || "").toLowerCase() === input.value.trim().toLowerCase());
  if (!g) return;
  const line = input.closest(".rline");
  const price = line.querySelector(".rline-price");
  if (!price.value) price.value = g.estPrice || g.initialPrice || "";
  if (!keepCategory) line.querySelector(".rline-cat").value = g.category || "Pantry Staples";
  if (g.lastBought && g.estDepletion) {
    const days = Math.round((parseLocalDate(g.estDepletion) - parseLocalDate(g.lastBought)) / 86400000);
    const best = LASTS.map((l) => l[0]).reduce((a, b) => (Math.abs(b - days) < Math.abs(a - days) ? b : a));
    line.querySelector(".rline-lasts").value = best;
  }
  formChanged();
}

function readReceiptLines() {
  return [...document.querySelectorAll("#receipt-lines .rline")]
    .map((l) => ({
      name: l.querySelector(".rline-name").value.trim(),
      amount: parseFloat((l.querySelector(".rline-price").value || "").replace(/[,₱\s]/g, "")) || 0,
      category: l.querySelector(".rline-cat").value,
      qty: Math.max(1, parseInt(l.querySelector(".rline-qty").value) || 1),
      lasts: parseInt(l.querySelector(".rline-lasts").value) || 14,
    }))
    .filter((x) => x.name || x.amount);
}

// draft (optional) comes from a receipt scan: { title, date, items, receiptTotal, warnings, photoUrl, scanned }
// or from a saved run being edited: { editId, title, date, items, method, time }
function openGroceryRunForm(draft = null) {
  if (draft && !draft.title && draft.items === undefined && !draft.photoUrl) draft = null; // called from a tile click
  receiptSeq = 0;
  const items = draft && draft.items && draft.items.length ? draft.items : null;
  const scanned = !!(draft && draft.scanned);
  const editId = draft && draft.editId;
  const stores = recentValues((appState.expenses || []).filter((e) => e.category === "Groceries"), (e) => cleanRefTag(e.desc).replace(/\s*\(\d+ items?\)$/, ""), 5);
  openForm({
    kind: "grocery",
    title: editId ? "Edit grocery run" : "Grocery run",
    subtitle: editId ? "Changes update the ledger and the wallet" : scanned ? "Drafted from your photo. Check it, pick the wallet, then save" : "Add each item as it appears on your receipt",
    iconName: "shopping-basket",
    tone: "bg-mint-100 text-mint-700",
    band: "band-mint",
    body: `
      ${scanned ? scanDraftNoteHTML(draft) : (draft && draft.photoUrl) || editId ? "" : `<button type="button" class="scan-inline" onclick="startReceiptScan()">${icon("scan-line", "w-[18px] h-[18px]")}<span>Fill this in from a receipt photo</span></button>`}
      ${draft && draft.photoUrl ? `<details class="scan-photo" ${scanned ? "" : "open"}><summary>${icon("image", "w-4 h-4")}<span>Your receipt photo</span>${icon("chevron-down", "w-4 h-4 ml-auto scan-photo-chev")}</summary><img src="${draft.photoUrl}" alt="Your receipt photo" /></details>` : ""}
      ${F.text("title", (draft && draft.title) || "", { label: "Where did you shop?", placeholder: "e.g. Public market", list: "dl-stores" })}
      <datalist id="dl-stores">${stores.map((s) => `<option value="${esc(s)}">`).join("")}</datalist>
      <datalist id="dl-groceries">${(appState.groceries || []).map((g) => `<option value="${esc(g.name)}">`).join("")}</datalist>
      <div class="receipt">
        <div class="receipt-head"><span>Items</span><span>Amount</span></div>
        <div id="receipt-lines">${items ? items.map((it) => receiptLineHTML(it)).join("") : receiptLineHTML()}</div>
        <button type="button" class="receipt-add" onclick="addReceiptLine()">${icon("plus", "w-4 h-4")}Add another item</button>
        <div class="receipt-total"><span>Total <span id="receipt-count" class="text-slate-500 font-medium"></span></span><span id="receipt-sum" class="tabular">₱0.00</span></div>
        ${draft && draft.receiptTotal ? `<p id="scan-check" class="scan-check" role="status"></p>` : ""}
      </div>
      ${F.wallet("method", editId ? draft.method || "" : lastWalletFor("grocery-run"))}
      ${F.row(F.date("date", (draft && draft.date) || getTodayString()), "")}`,
    submitLabel: editId ? "Save changes" : "Save grocery run",
    onChange() {
      const lines = readReceiptLines();
      const total = sumBy(lines, (l) => l.amount);
      document.getElementById("receipt-sum").textContent = formatPHP(total);
      document.getElementById("receipt-count").textContent = lines.length ? `· ${lines.length} item${lines.length === 1 ? "" : "s"}` : "";
      FORM.amountFor = () => total;
      const btn = document.getElementById("form-submit");
      const verb = editId ? "Save changes" : "Save grocery run";
      if (btn) btn.textContent = total > 0 ? `${verb} · ${formatPHP(total)}` : verb;
      if (draft && draft.receiptTotal) scanTotalCheck(total, draft.receiptTotal);
    },
    async onSubmit() {
      const lines = readReceiptLines();
      const bad = lines.find((l) => !l.name || !(l.amount > 0));
      if (!need(lines.length, "Add at least one item with its amount.")) return false;
      if (!need(!bad, bad && !bad.name ? "One item is missing its name." : `Enter the amount for ${bad?.name}.`)) return false;
      const total = sumBy(lines, (l) => l.amount);
      const method = fv("method");
      // Editing: the run's old wallet movement is undone first, so its money counts as available
      const old = editId ? await creditsForLine(editId) : null;
      if (!need(!editId || old, "This grocery run was deleted. Close this and log it again.")) return false;
      if (!ensureWalletFunds(method, total, "this grocery run", old ? old.credit[findWallet(method)?.name] || 0 : 0)) return false;
      const date = fv("date") || getTodayString();
      const title = fv("title") || "Grocery run";
      for (const it of lines) {
        const existing = (appState.groceries || []).find((g) => (g.name || "").toLowerCase() === it.name.toLowerCase());
        // An edited older run shouldn't overwrite what a newer run says about the item
        if (editId && existing && existing.lastBought && existing.lastBought > date) continue;
        const runsOut = formatLocalDate(new Date(parseLocalDate(date).getTime() + it.lasts * 86400000));
        const fields = { est_price: it.amount, last_bought: date, last_quantity: it.qty, category: it.category, est_depletion: runsOut, payment_method: method };
        if (existing) await localDb.from("groceries").update(fields).eq("id", existing.id);
        else await localDb.from("groceries").insert([{ user_id: currentUser.id, name: it.name, initial_price: it.amount, description: "", ...fields }]);
      }
      if (old) await applyPlan(old.plan); // removes the old line, its items and wallet movement
      const keepTime = old && old.line.date === date ? old.line.time : undefined;
      const line = await writeMoney({ refType: "grocery-run", date, category: "Groceries", description: `${title} (${lines.length} item${lines.length === 1 ? "" : "s"})`, amount: total, method, notes: title, time: keepTime });
      await localDb.from("expense_items").insert(lines.map((it) => ({ user_id: currentUser.id, expense_id: line.id, name: it.name, category: it.category, price: it.amount, quantity: it.qty, description: "" })));
      await reloadState();
      showToast(editId ? `Saved changes to ${title} (${formatPHP(total)}).` : `Saved ${lines.length} item${lines.length === 1 ? "" : "s"} (${formatPHP(total)}).`, "success");
      return true;
    },
  });
  // A scanned draft is work that would be lost, so closing it always asks
  if (scanned) FORM.alwaysAsk = true;
  // Scanned lines that match a known item pick up its category and how long it lasts
  if (items) document.querySelectorAll("#receipt-lines .rline-name").forEach((input) => input.value && receiptAutofill(input, { keepCategory: !!editId }));
  if (editId) primeEditCredit(creditsForLine(editId));
}

// Opens a saved grocery run in the grocery form, items and all
async function editGroceryRun(lineId) {
  const e = getUnifiedExpensesList().find((x) => String(x.id) === String(lineId));
  if (!e) return showToast("Couldn't find that grocery run.", "danger");
  const raw = (await localDb.from("expense_ledger").select("*").eq("id", lineId)).data?.[0] || {};
  const title = (raw.notes || cleanRefTag(e.desc).replace(/\s*\(\d+ items?\)$/, "")).trim();
  openGroceryRunForm({
    editId: e.id,
    title: title === "Grocery run" ? "" : title,
    date: e.date,
    method: findWallet(e.method) ? findWallet(e.method).name : "",
    items: (e.items || []).map((it) => ({
      name: it.name || "",
      amount: Number(it.price || 0) > 0 ? Number(it.price).toFixed(2) : "",
      qty: it.quantity || 1,
      category: it.category || "Others",
    })),
  });
}

function scanDraftNoteHTML(draft) {
  const warn = draft.warnings && draft.warnings.length;
  const text = warn
    ? draft.warnings.map((w) => `<li>${esc(w)}</li>`).join("")
    : `<li>Filled in from your photo. Give each line a quick check before saving.</li>`;
  return `<div class="scan-note ${warn ? "is-warn" : "is-ok"}">${icon(warn ? "triangle-alert" : "scan-line", `w-4 h-4 shrink-0 mt-0.5 ${warn ? "text-sun-600" : "text-forest-700"}`)}<ul>${text}</ul></div>`;
}

function openGroceryItemForm(id) {
  const g = (appState.groceries || []).find((x) => String(x.id) === String(id));
  if (!g) return;
  openForm({
    kind: "grocery-item",
    title: `Edit ${g.name}`,
    subtitle: g.lastBought ? `Last bought ${formatRelativeDate(g.lastBought).toLowerCase()}` : "",
    iconName: "shopping-basket",
    tone: "bg-mint-100 text-mint-700",
    band: "band-mint",
    body: `
      ${F.text("name", g.name, { label: "Name" })}
      ${F.row(F.money("price", g.estPrice || g.initialPrice || "", { label: "Last price" }), F.date("runout", g.estDepletion || "", { label: "Runs out around" }))}
      ${F.select("category", g.category, standardCategories.map((c) => [c, c]), { label: "Category" })}
      ${F.note("notes", g.description || "", { label: "Note", placeholder: "Brand, size, where to buy" })}
      <p class="text-[12.5px] text-slate-500">Changing this item doesn't change past grocery runs.</p>`,
    submitLabel: "Save item",
    async onSubmit() {
      const name = fv("name");
      if (!need(name, "The item needs a name.")) return false;
      await localDb.from("groceries").update({ name, est_price: fnum("price"), est_depletion: fv("runout") || g.estDepletion, category: fv("category"), description: fv("notes") }).eq("id", g.id);
      await reloadState();
      showToast(`Saved ${name}.`, "success");
      return true;
    },
  });
}

// =====================================================
// BILLS — a statement with a calendar tile; paying is its own sheet
// =====================================================
function calTile(dateStr) {
  const d = parseLocalDate(dateStr) || new Date();
  return `<span class="cal-tile"><span class="cal-month">${d.toLocaleDateString("en-US", { month: "short" })}</span><span class="cal-day">${d.getDate()}</span></span>`;
}

function openBillForm(id) {
  const b = id ? (appState.bills || []).find((x) => String(x.id) === String(id)) : null;
  openForm({
    kind: "bill",
    title: b ? `Edit ${b.name}` : "New bill",
    subtitle: "Set it once; it comes back every cycle",
    iconName: "calendar-clock",
    tone: "bg-sky-100 text-sky-700",
    band: "band-sky",
    body: `
      ${F.text("name", b ? b.name : "", { label: "Bill name", placeholder: "e.g. Meralco, PLDT Fiber, Water", autofocus: !b })}
      <div class="statement">
        <span id="bill-cal">${calTile(b ? b.dueDate : getFutureDate(7))}</span>
        <div class="flex-1 min-w-0">${F.money("amount", b ? b.budgeted : "", { label: "Usual amount", big: true })}</div>
      </div>
      ${F.date("due", b ? b.dueDate : getFutureDate(7), { label: "Next due date" })}
      ${F.picks("frequency", b ? b.frequency : "Monthly", [["Monthly", "Monthly"], ["Weekly", "Weekly"], ["Yearly", "Yearly"], ["Daily", "Daily"], ["One-Time", "Just once"]], { label: "Repeats" })}
      ${F.wallet("method", b ? b.paymentMethod || "" : "", { label: "Usually paid from", summary: false })}`,
    submitLabel: b ? "Save bill" : "Add bill",
    footNote: "Nothing is paid yet. Tap Pay on the bill when you pay it.",
    onChange() {
      const cal = document.getElementById("bill-cal");
      if (cal && fv("due")) cal.innerHTML = calTile(fv("due"));
      FORM.amountFor = () => 0; // adding a bill doesn't spend anything
    },
    async onSubmit() {
      const name = fv("name");
      const amount = fnum("amount");
      if (!need(name, "Give the bill a name.") || !need(amount > 0, "Enter the usual amount.") || !need(fv("due"), "Pick the next due date.")) return false;
      const row = { name, budgeted: amount, frequency: fv("frequency"), due_date: fv("due"), payment_method: fv("method") };
      if (b) await localDb.from("recurring_bills").update(row).eq("id", b.id);
      else await localDb.from("recurring_bills").insert([{ user_id: currentUser.id, status: "Pending", start_date: getTodayString(), actual: null, ...row }]);
      await reloadState();
      showToast(b ? `Saved ${name}.` : `Added ${name}.`, "success");
      return true;
    },
  });
}

function openPayBillForm(id) {
  const b = (appState.bills || []).find((x) => String(x.id) === String(id));
  if (!b) return;
  openForm({
    kind: "pay",
    title: `Pay ${b.name}`,
    subtitle: `${b.frequency} · ${dueText(b.dueDate)}`,
    iconName: "check-circle",
    tone: "bg-sky-100 text-sky-700",
    band: "band-sky",
    body: `
      <div class="statement">
        ${calTile(b.dueDate)}
        <div class="flex-1 min-w-0">${F.money("amount", b.actual || b.budgeted, { label: "Amount on the bill", big: true, autofocus: true, note: `usually ${formatPHP(b.budgeted)}` })}</div>
      </div>
      ${F.row(F.date("date", getTodayString(), { label: "Paid on" }), "")}
      ${F.wallet("method", findWallet(b.paymentMethod) ? findWallet(b.paymentMethod).name : "", { label: "Pay from" })}`,
    submitLabel: "Mark as paid",
    footNote: "It moves to the next due date a day after you pay.",
    onChange() {
      const btn = document.getElementById("form-submit");
      if (btn) btn.textContent = fnum("amount") > 0 ? `Pay ${formatPHP(fnum("amount"))}` : "Mark as paid";
    },
    async onSubmit() {
      const amount = fnum("amount");
      const method = fv("method");
      if (!need(amount > 0, "Enter the amount you paid.")) return false;
      if (!ensureWalletFunds(method, amount, b.name)) return false;
      const date = fv("date") || getTodayString();
      await writeMoney({ refType: "bill", refId: b.id, date, category: "Utilities & Bills", description: `${b.name} (${b.frequency})`, amount, method, notes: `Paid ${b.name}` });
      await localDb.from("recurring_bills").update({ status: "Paid", paid_at: new Date().toISOString(), actual: amount }).eq("id", b.id);
      await reloadState();
      showToast(`Paid ${b.name} (${formatPHP(amount)}).`, "success");
      return true;
    },
  });
}

function openBillDeleteChoice(id) {
  const b = (appState.bills || []).find((x) => String(x.id) === String(id));
  if (!b) return;
  const pays = getUnifiedExpensesList().filter((e) => e.refType === "bill" && String(e.refId) === String(b.id));
  if (!pays.length) return confirmDelete("bill", b.id);
  openRecordSheet({
    iconName: "trash-2",
    tone: "bg-rose-100 text-rose-700",
    title: `Delete ${b.name}?`,
    subtitle: `It has ${pays.length} payment${pays.length === 1 ? "" : "s"} (${formatPHP(sumBy(pays, (p) => p.amount))}) in your ledger.`,
    fields: [],
    extraHTML: `<div class="grid gap-2.5 mt-1">
      <button type="button" class="choice" onclick="closeSheets(); confirmDelete('bill', '${jsArg(b.id)}')"><span class="choice-title">Delete the bill, keep its payments</span><span class="choice-sub">You stop tracking it. Past payments stay in your ledger and totals.</span></button>
      <button type="button" class="choice is-danger" onclick="closeSheets(); confirmDelete('bill', '${jsArg(b.id)}', { withPayments: true })"><span class="choice-title">Delete the bill and its payments</span><span class="choice-sub">Removes the ${pays.length} ledger line${pays.length === 1 ? "" : "s"} and puts linked money back in its wallet.</span></button>
    </div>`,
  });
}

// =====================================================
// CREDIT — borrowed, lent, or bought on installment
// =====================================================
const CREDIT_PLANS = [["installments", "Installments", "repeat"], ["once", "One due date", "calendar-check"], ["flexible", "Any amount", "coins"]];
const CREDIT_KINDS = [["borrowed", "I borrowed", "hand-coins"], ["lent", "I lent", "handshake"], ["financed", "Installment buy", "car"]];
const CREDIT_FORM_TEXT = {
  borrowed: { who: "Who lent it?", whoHint: "e.g. Tita Lorna, BDO, Home Credit", principal: "How much did you get?", start: "Borrowed on", log: "Add the money you got to your ledger?", wallet: "Money went into", plan: "How do you pay it back?" },
  lent: { who: "Who borrowed it?", whoHint: "e.g. Mark, Ate Joy", principal: "How much did you lend?", start: "Lent on", log: "Add the money you gave to your ledger?", wallet: "Money came from", plan: "How do they pay you back?" },
  financed: { who: "Who do you pay?", whoHint: "e.g. Toyota Financial, Pag-IBIG, Abenson", principal: "Price of the item", start: "Bought on", log: "Add the down payment to your ledger?", wallet: "Down payment from", plan: "How is it paid?" },
};

// Changes a field's label text (keeps any "optional" note beside it)
function setFieldLabel(name, text) {
  const el = document.querySelector(`#form-el [data-f="${name}"]`);
  const lbl = el && el.closest(".f-field") && el.closest(".f-field").querySelector(".f-lbl");
  if (lbl && lbl.firstChild) lbl.firstChild.nodeValue = text;
}

// Stops a save that would leave any wallet below zero. `after` = { walletName: change }
function walletsStayCovered(after, what) {
  for (const [name, delta] of Object.entries(after)) {
    const acc = findWallet(name);
    if (!acc) continue;
    const left = Number(acc.balance) + delta;
    if (left < -0.0001) {
      showErrorPrompt(`Not enough in ${acc.name}`, `${acc.name} has ${formatPHP(Number(acc.balance))}. ${what} would leave it ${formatPHP(-left)} short.\n\nPick another wallet, choose "No wallet", or add money to ${acc.name} first.`);
      return false;
    }
  }
  return true;
}

function openCreditForm(id) {
  const c = id ? (appState.credits || []).find((x) => String(x.id) === String(id)) : null;
  const s = c ? creditState(c) : null;
  const start = s && s.start;
  const kind = c ? c.kind : "borrowed";
  const T = CREDIT_FORM_TEXT[kind];
  const parties = recentValues(appState.credits || [], (x) => x.party, 8);
  openForm({
    kind: "credit",
    title: c ? `Edit ${creditName(c)}` : "New credit",
    subtitle: c ? "Payments already made stay as they are" : "A loan, money you lent, or an installment",
    iconName: "landmark",
    tone: "bg-indigo-100 text-indigo-700",
    band: "band-indigo",
    body: `
      ${F.picks("kind", kind, CREDIT_KINDS, { label: "What kind?" })}
      ${F.text("party", c ? c.party : "", { label: T.who, placeholder: T.whoHint, list: "credit-parties", autofocus: !c })}
      <datalist id="credit-parties">${parties.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>
      ${F.text("title", c ? c.title : "", { label: "What is it for?", placeholder: "e.g. Tuition, Car (Vios), Phone", note: "optional" })}
      ${F.money("principal", c && c.principal ? c.principal : "", { label: T.principal, big: true, note: kind === "financed" ? "optional" : "" })}
      ${F.picks("plan", c ? c.plan : "installments", CREDIT_PLANS, { label: T.plan })}
      <div data-cr-block="installments" class="space-y-4">
        ${F.row(F.money("each", c && c.each ? c.each : "", { label: "Each payment" }), F.stepper("count", c && c.count ? c.count : 12, { label: "Number of payments", min: 1, max: 600 }))}
        ${F.picks("frequency", c ? c.frequency : "Monthly", CREDIT_FREQUENCIES, { label: "How often" })}
        ${F.row(F.date("first", c && c.firstDue ? c.firstDue : getFutureDate(30), { label: "First payment due" }), F.stepper("prior", c ? c.priorPaid : 0, { label: "Paid before today", min: 0, max: 600 }))}
      </div>
      <div data-cr-block="lump" class="space-y-4">
        ${F.row(F.money("total", c && c.total ? c.total : "", { label: "Amount to pay back", note: "with interest" }),
          `<div data-cr-block="once">${F.date("due", c && c.plan === "once" && c.dueDate ? c.dueDate : getFutureDate(30), { label: "Due date" })}</div>
           <div data-cr-block="flexible">${F.date("target", c && c.plan === "flexible" && c.dueDate ? c.dueDate : "", { label: "Finish by", note: "optional" })}</div>`)}
        ${F.row(F.money("priorAmt", c ? (c.plan === "installments" ? c.priorPaid * c.each || "" : c.priorAmount || "") : "", { label: "Paid before today", note: "optional" }), "")}
      </div>
      <p id="cr-summary" class="f-readout is-multi"></p>
      ${F.row(F.date("start", c && c.startDate ? c.startDate : getTodayString(), { label: T.start }), `<div data-cr-block="financed">${F.money("down", c && c.downPayment ? c.downPayment : "", { label: "Down payment", note: "optional" })}</div>`)}
      ${F.picks("log", c ? (start ? "yes" : "no") : "yes", [["yes", "Yes, record it", "check"], ["no", "No, it was before", "history"]], { label: T.log })}
      <div data-cr-block="log">${F.wallet("method", start ? (findWallet(start.method) ? findWallet(start.method).name : "") : c ? "" : lastWalletFor("credit"), { label: T.wallet, inflow: kind === "borrowed" })}</div>
      ${F.note("notes", c ? c.notes : "")}`,
    submitLabel: c ? "Save changes" : "Add credit",
    footNote: c ? "" : "Pick “No, it was before” for a loan you started before using HomeOps.",
    onChange() {
      const k = fv("kind") || "borrowed";
      const t = CREDIT_FORM_TEXT[k];
      const plan = fv("plan") || "installments";
      const inst = plan === "installments";
      setFieldLabel("party", t.who);
      setFieldLabel("principal", t.principal);
      setFieldLabel("plan", t.plan);
      setFieldLabel("start", t.start);
      setFieldLabel("log", t.log);
      setFieldLabel("method", t.wallet);
      const party = document.querySelector('#form-el [data-f="party"]');
      if (party) party.placeholder = t.whoHint;
      const pnote = document.querySelector('#form-el [data-f="principal"]')?.closest(".f-field")?.querySelector(".f-lbl-note");
      if (pnote) pnote.textContent = k === "financed" ? "optional" : "";
      document.querySelectorAll("#form-el [data-cr-block]").forEach((b) => {
        const which = b.dataset.crBlock;
        const show = which === "installments" ? inst : which === "lump" ? !inst : which === "once" || which === "flexible" ? plan === which : which === "financed" ? k === "financed" : which === "log" ? fv("log") === "yes" : true;
        b.classList.toggle("hidden", !show);
      });
      const group = document.querySelector('#form-el [data-wallet-pick="method"]');
      if (group) group.dataset.inflow = k === "borrowed" ? "1" : "0";
      FORM.amountFor = () => (fv("log") !== "yes" ? 0 : k === "financed" ? fnum("down") : fnum("principal"));

      // Plain-language summary of the plan
      const principal = fnum("principal");
      const down = k === "financed" ? fnum("down") : 0;
      let text = "";
      if (inst) {
        const each = fnum("each");
        const count = Math.max(0, Math.round(fnum("count")));
        const prior = Math.max(0, Math.round(fnum("prior")));
        const freq = fv("frequency") || "Monthly";
        if (each > 0 && count > 0) {
          const total = each * count;
          const last = addCreditPeriod(fv("first"), freq, count - 1);
          text = `${count} payment${count === 1 ? "" : "s"} of ${formatPHP(each)} ${CREDIT_EVERY[freq] || ""} = <b>${formatPHP(total)}</b>`;
          if (principal > 0) {
            const extra = total + down - principal;
            text += extra > 0.005 ? ` · ${formatPHP(extra)} ${k === "lent" ? "interest you earn" : "interest & fees"}` : extra < -0.005 ? ` · ${formatPHP(-extra)} less than the amount` : " · no interest";
          }
          if (last) text += `<br>Last payment ${longDate(last)}`;
          if (prior > 0) text += prior >= count ? " · already paid off" : ` · ${prior} already paid, ${count - prior} to go`;
        } else text = "Enter each payment and how many there are.";
      } else {
        const total = fnum("total") || principal;
        const before = fnum("priorAmt");
        if (total > 0) {
          if (plan === "flexible") {
            text = `${k === "lent" ? "They pay you back" : "Pay back"} <b>${formatPHP(total)}</b> in any amounts, on any day, until it's done`;
            if (fv("target")) text += `<br>Aiming to finish by ${longDate(fv("target"))}`;
          } else text = `Pay back <b>${formatPHP(total)}</b>${fv("due") ? ` by ${longDate(fv("due"))}` : ""}`;
          if (principal > 0 && total - principal > 0.005) text += ` · ${formatPHP(total - principal)} interest`;
          if (before > 0) text += before >= total - 0.005 ? " · already paid off" : ` · ${formatPHP(before)} already paid, ${formatPHP(total - before)} to go`;
        } else text = "Enter how much is paid back.";
      }
      const sum = document.getElementById("cr-summary");
      if (sum) sum.innerHTML = text;
    },
    async onSubmit() {
      const k = fv("kind") || "borrowed";
      const plan = fv("plan") || "installments";
      const inst = plan === "installments";
      const party = fv("party");
      const title = fv("title");
      const principal = fnum("principal");
      const down = k === "financed" ? fnum("down") : 0;
      const each = fnum("each");
      const count = Math.round(fnum("count"));
      const prior = Math.round(fnum("prior"));
      const total = inst ? each * count : fnum("total") || principal;
      const priorAmt = inst ? 0 : fnum("priorAmt");
      const start = fv("start") || getTodayString();
      if (!need(party, { borrowed: "Enter who lent it.", lent: "Enter who borrowed it.", financed: "Enter who you pay." }[k])) return false;
      if (k !== "financed" && !need(principal > 0, "Enter the amount.")) return false;
      if (inst) {
        if (!need(each > 0, "Enter how much each payment is.") || !need(count >= 1, "Enter how many payments there are.") || !need(fv("first"), "Pick when the first payment is due.")) return false;
        if (!need(prior <= count, `Only ${count} payments in total, so no more than ${count} can be paid already.`)) return false;
      } else {
        if (!need(total > 0, "Enter how much is paid back.")) return false;
        if (plan === "once" && !need(fv("due"), "Pick the due date.")) return false;
        if (!need(priorAmt <= total + 0.005, `Paid before today can't be more than the ${formatPHP(total)} to pay back.`)) return false;
      }

      const moving = fv("log") === "yes" ? (k === "financed" ? down : principal) : 0;
      const method = moving > 0 ? fv("method") : "";
      const inflow = k === "borrowed";
      const old = c ? await creditsForRecord("credit-start", c.id) : null;
      const after = { ...(old ? old.credit : {}) };
      if (moving > 0 && findWallet(method)) {
        const name = findWallet(method).name;
        after[name] = (after[name] || 0) + (inflow ? moving : -moving);
      }
      if (!walletsStayCovered(after, c ? "This change" : k === "lent" ? "Lending this" : "This down payment")) return false;

      const row = {
        kind: k, party, title, principal, plan,
        installment_amount: inst ? each : 0, installment_count: inst ? count : 0,
        frequency: inst ? fv("frequency") || "Monthly" : null, first_due: inst ? fv("first") : null,
        due_date: inst ? null : plan === "once" ? fv("due") : fv("target") || null, total, prior_paid: inst ? prior : 0, prior_amount: priorAmt,
        start_date: start, down_payment: down, notes: fv("notes"),
      };
      let creditId = c ? c.id : null;
      const oldLine = old && (old.plan.deletes.expense_ledger || [])[0];
      if (c) {
        await applyPlan(old.plan);
        await localDb.from("credits").update(row).eq("id", c.id);
      } else {
        const { data } = await localDb.from("credits").insert([{ user_id: currentUser.id, created_at: new Date().toISOString(), ...row }]).select();
        creditId = data[0].id;
      }
      if (moving > 0) {
        const name = title ? `: ${title}` : "";
        const description = k === "borrowed" ? `Borrowed from ${party}${name}` : k === "lent" ? `Lent to ${party}${name}` : `Down payment: ${title || "Installment"} (${party})`;
        await writeMoney({ refType: "credit-start", refId: creditId, date: start, category: inflow ? "Cash Inflow" : CREDIT_CATEGORY, description, amount: moving, method, notes: description, inflow, time: oldLine && oldLine.date === start ? oldLine.time : undefined });
      }
      await reloadState();
      showToast(c ? `Saved ${title || party}.` : `Added ${title || party}.`, "success");
      return true;
    },
  });
  if (c) primeEditCredit(creditsForRecord("credit-start", c.id));
}

function openCreditPayForm(id) {
  const c = (appState.credits || []).find((x) => String(x.id) === String(id));
  if (!c) return;
  const s = creditState(c);
  if (s.done) return showToast(`${creditName(c)} is already paid off.`, "success");
  const owe = s.owe;
  const lastLine = s.payments.length ? s.payments[s.payments.length - 1] : s.start;
  const wallet = lastLine && findWallet(lastLine.method) ? findWallet(lastLine.method).name : lastWalletFor("credit");
  const left = c.count - s.paidUnits;
  let lastUnits = 1;
  openForm({
    kind: "credit-pay",
    title: owe ? `Pay ${creditName(c)}` : `Collect from ${c.party}`,
    subtitle: s.flex ? `Any amount · ${formatPHP(s.remaining)} left` : `${s.inst ? `${owe ? "Payment" : "Repayment"} ${s.paidUnits + 1} of ${c.count} · ` : ""}${dueText(s.nextDue)}`,
    iconName: owe ? "check-circle" : "hand-coins",
    tone: "bg-indigo-100 text-indigo-700",
    band: "band-indigo",
    body: `
      <div class="statement">
        ${calTile(s.nextDue)}
        <div class="flex-1 min-w-0">${F.money("amount", !s.flex && s.nextAmount ? Math.round(s.nextAmount * 100) / 100 : "", { label: owe ? "Amount paid" : "Amount received", big: true, autofocus: true, note: s.inst ? `usually ${formatPHP(c.each)}` : `${formatPHP(s.remaining)} left` })}</div>
      </div>
      ${s.inst ? F.stepper("units", 1, { label: "Counts as how many payments?", min: 0, max: Math.max(1, left), suffix: "" }) : ""}
      ${s.inst ? `<p class="text-[12px] text-slate-500 -mt-2">Paying a different amount? Type it above. Set 0 if it's extra and shouldn't count as a scheduled payment.</p>` : ""}
      ${s.flex ? `<button type="button" class="pressable cr-all" onclick="setF('amount', ${Math.round(s.remaining * 100) / 100}); formChanged()">${icon("check-check", "w-3.5 h-3.5")}${owe ? "Pay" : "Collect"} all ${formatPHP(s.remaining)} left</button>` : ""}
      ${F.row(F.date("date", getTodayString(), { label: owe ? "Paid on" : "Received on" }), "")}
      ${F.wallet("method", wallet, { label: owe ? "Pay from" : "Goes into", inflow: !owe })}
      <p id="cr-pay-preview" class="f-readout is-multi"></p>
      ${F.note("notes", "")}`,
    submitLabel: owe ? "Mark as paid" : "Mark as collected",
    onChange() {
      const units = s.inst ? Math.max(0, Math.round(fnum("units"))) : 0;
      // Changing the count fills in the matching amount
      if (s.inst && units !== lastUnits) {
        lastUnits = units;
        if (units > 0) setF("amount", Math.round(Math.min(c.each * units, s.remaining) * 100) / 100);
      }
      const amt = fnum("amount");
      const btn = document.getElementById("form-submit");
      if (btn) btn.textContent = amt > 0 ? `${owe ? "Pay" : "Collect"} ${formatPHP(amt)}` : owe ? "Mark as paid" : "Mark as collected";
      const prev = document.getElementById("cr-pay-preview");
      if (prev) {
        const paid = s.paidUnits + units;
        const rem = Math.max(0, s.remaining - amt);
        const finished = s.inst ? paid >= c.count || rem < 0.005 : rem < 0.005;
        prev.innerHTML = finished ? `${icon("party-popper", "w-4 h-4 inline -mt-0.5 text-mint-600")} This ${owe ? "pays it off" : "settles it"}.` : `After this: ${s.inst ? `<b>${paid} of ${c.count}</b> ${owe ? "paid" : "collected"} · ` : ""}<b>${formatPHP(rem)}</b> left`;
        if (typeof lucide !== "undefined") lucide.createIcons();
      }
    },
    async onSubmit() {
      const amount = fnum("amount");
      const units = s.inst ? Math.max(0, Math.round(fnum("units"))) : 1;
      const method = fv("method");
      const date = fv("date") || getTodayString();
      if (!need(amount > 0, owe ? "Enter the amount you paid." : "Enter the amount you received.")) return false;
      if (!need(amount <= s.remaining + 0.005, `That's more than the ${formatPHP(s.remaining)} left. Lower it, or edit the credit if the total changed.`)) return false;
      if (owe && !ensureWalletFunds(method, amount, creditName(c))) return false;
      const n = s.paidUnits + units;
      const which = s.inst ? (units === 1 ? ` ${n} of ${c.count}` : units > 1 ? ` ${n - units + 1}–${n} of ${c.count}` : " (partial)") : "";
      const description = owe ? `${creditName(c)} payment${which} (${c.party})` : `${c.party} paid back${c.title ? ` (${c.title})` : ""}${which ? ` ·${which}` : ""}`;
      const line = await writeMoney({ refType: "credit", refId: c.id, date, category: owe ? CREDIT_CATEGORY : "Cash Inflow", description, amount, method, notes: fv("notes") || description, inflow: !owe });
      if (units !== 1) await localDb.from("expense_ledger").update({ units }).eq("id", line.id);
      await reloadState();
      const fresh = (appState.credits || []).find((x) => String(x.id) === String(c.id));
      const after = fresh ? creditState(fresh) : null;
      if (after && after.done) showToast(owe ? `${creditName(c)} is paid off!` : `${c.party} has paid you back in full.`, "success");
      else showToast(`${owe ? "Paid" : "Collected"} ${formatPHP(amount)}${after && after.inst ? ` · ${after.paidUnits} of ${c.count}` : ""}.`, "success");
      return true;
    },
  });
}

function openCreditDeleteChoice(id) {
  const c = (appState.credits || []).find((x) => String(x.id) === String(id));
  if (!c) return;
  const lines = creditLines(c.id);
  if (!lines.length) return confirmDelete("credit", c.id);
  openRecordSheet({
    iconName: "trash-2",
    tone: "bg-rose-100 text-rose-700",
    title: `Delete ${creditName(c)}?`,
    subtitle: `It has ${lines.length} money record${lines.length === 1 ? "" : "s"} in your ledger.`,
    fields: [],
    extraHTML: `<div class="grid gap-2.5 mt-1">
      <button type="button" class="choice" onclick="closeSheets(); confirmDelete('credit', '${jsArg(c.id)}')"><span class="choice-title">Delete the credit, keep its money records</span><span class="choice-sub">You stop tracking it. What was paid, borrowed or lent stays in your ledger and wallets.</span></button>
      <button type="button" class="choice is-danger" onclick="closeSheets(); confirmDelete('credit', '${jsArg(c.id)}', { withPayments: true })"><span class="choice-title">Delete the credit and its money records</span><span class="choice-sub">Removes the ${lines.length} ledger line${lines.length === 1 ? "" : "s"} and undoes their wallet changes.</span></button>
    </div>`,
  });
}

// =====================================================
// TRACKERS — switch optional trackers on or off
// =====================================================
function openTrackersForm() {
  openForm({
    kind: "trackers",
    title: "Trackers",
    subtitle: "Show only what your household uses",
    iconName: "layout-grid",
    tone: "bg-forest-100 text-forest-700",
    band: "band-forest",
    body: `
      ${F.picks("piggery", trackerOn("piggery") ? "on" : "off", [["on", "Show", "eye"], ["off", "Hide", "eye-off"]], { label: "Piggery" })}
      <p class="text-[12.5px] text-slate-500 -mt-1">Hiding it removes the Piggery tab, buttons and feed reminders. Your piggery records stay saved, their past spending still shows in the ledger, and you can show it again anytime. Daily feed deduction pauses while it's hidden.</p>`,
    submitLabel: "Save",
    async onSubmit() {
      const piggery = fv("piggery") !== "off";
      await localDb.from("system_settings").upsert({ user_id: currentUser.id, key: "trackers", value: { ...(appState.trackers || {}), piggery } }, { onConflict: "user_id,key" });
      await reloadState();
      showToast(piggery ? "Piggery is shown." : "Piggery is hidden. Its records are kept.", "success");
      return true;
    },
  });
}

// =====================================================
// MONEY IN — a green deposit slip
// =====================================================
const MONEY_SOURCES = [["Salary", "Salary", "briefcase"], ["Pig sale", "Pig sale", "piggy-bank"], ["Sales", "Sales", "store"], ["Remittance", "Remittance", "send"], ["Allowance", "Allowance", "hand-coins"], ["Other", "Other", "circle-dot"]];

// lineId (optional) edits a saved money-in record
async function openMoneyInForm(lineId) {
  const hasWallets = (appState.accounts || []).length > 0;
  let rec = null;
  if (lineId !== undefined && lineId !== null && typeof lineId !== "object") {
    const raw = (await localDb.from("expense_ledger").select("*").eq("id", lineId)).data?.[0];
    if (!raw) return showToast("Couldn't find that record.", "danger");
    const m = String(raw.description || "").match(/^Money in:\s*(.+?)(?:\s*\((.*?)\))?(?:\s+-\s+(.*))?$/);
    const source = m ? m[1].trim() : "Other";
    rec = {
      id: raw.id, amount: Number(raw.amount || 0), date: raw.date, time: raw.time,
      method: findWallet(raw.payment_method) ? findWallet(raw.payment_method).name : "",
      source: MONEY_SOURCES.some(([v]) => v === source) ? source : "Other",
      notes: m && m[3] ? m[3].trim() : "", // the note only lives in the description
    };
  }
  openForm({
    kind: "money-in",
    title: rec ? "Edit money in" : "Money in",
    subtitle: rec ? "Changes update the ledger and the wallet" : "Salary, sales, remittances",
    iconName: "arrow-down-left",
    tone: "bg-forest-100 text-forest-700",
    band: "band-forest",
    body: `
      <div class="deposit">${F.money("amount", rec ? rec.amount : "", { label: "How much came in?", big: true, autofocus: !rec })}</div>
      ${F.picks("source", rec ? rec.source : "Salary", MONEY_SOURCES.filter(([v]) => v !== "Pig sale" || trackerOn("piggery") || (rec && rec.source === v)), { label: "From" })}
      ${F.wallet("method", rec ? rec.method : "", { label: "Goes into", inflow: true, required: hasWallets && !(rec && !rec.method) })}
      ${F.row(F.date("date", rec ? rec.date : getTodayString()), "")}
      ${F.note("notes", rec ? rec.notes : "")}`,
    submitLabel: rec ? "Save changes" : "Add money in",
    onChange() {
      const btn = document.getElementById("form-submit");
      const amt = fnum("amount");
      if (btn) btn.textContent = rec ? (amt > 0 ? `Save changes · ${formatPHP(amt)}` : "Save changes") : amt > 0 ? `Add ${formatPHP(amt)}` : "Add money in";
    },
    async onSubmit() {
      const amount = fnum("amount");
      if (!need(amount > 0, "Enter how much came in.")) return false;
      const source = fv("source") || "Other";
      const method = fv("method");
      const date = fv("date") || getTodayString();
      const old = rec ? await creditsForLine(rec.id) : null;
      if (!need(!rec || old, "This record was deleted. Close this and add it again.")) return false;
      if (old) {
        // Taking the old deposit back out mustn't leave a wallet below zero
        const after = { ...old.credit };
        if (findWallet(method)) after[findWallet(method).name] = (after[findWallet(method).name] || 0) + amount;
        for (const [name, delta] of Object.entries(after)) {
          const acc = findWallet(name);
          if (!acc) continue;
          const left = Number(acc.balance) + delta;
          if (left < -0.0001) {
            showErrorPrompt(`Not enough left in ${acc.name}`, `${acc.name} has ${formatPHP(Number(acc.balance))}. This change takes out ${formatPHP(-delta)}, which would leave it ${formatPHP(-left)} short.\n\nSome of that money has already been spent. Lower the change, or add money to ${acc.name} first.`);
            return false;
          }
        }
        await applyPlan(old.plan);
      }
      await writeMoney({ refType: "money-in", date, category: "Cash Inflow", description: `Money in: ${source}${method ? ` (${method})` : ""}${fv("notes") ? ` - ${fv("notes")}` : ""}`, amount, method, notes: fv("notes") || source, inflow: true, time: old && old.line.date === date ? old.line.time : undefined });
      await reloadState();
      showToast(rec ? `Saved changes (${formatPHP(amount)}${method ? ` into ${method}` : ""}).` : `Added ${formatPHP(amount)}${method ? ` to ${method}` : ""}.`, "success");
      return true;
    },
  });
  if (rec) primeEditCredit(creditsForLine(rec.id));
}

// =====================================================
// PIGGERY PURCHASE — category, formula, kilos and price per kilo
// =====================================================
const PIGGERY_CATS = [
  ["Feeds (Lawog)", "Feeds", "wheat"],
  ["Medicines & Vaccines", "Medicine", "syringe"],
  ["Piglet Purchase", "Piglets", "piggy-bank"],
  ["Housing & Pen (Tangkal/Alad)", "Pen & housing", "fence"],
  ["Labor & Caretaker", "Labor", "hand-helping"],
  ["Miscellaneous", "Other", "package"],
];

function feedFormulas() {
  return distinct((appState.piggeryExpenses || []).filter((p) => p.category === "Feeds (Lawog)"), (p) => (p.item || "").trim());
}

function openPiggeryForm(id) {
  const p = id ? (appState.piggeryExpenses || []).find((x) => String(x.id) === String(id)) : null;
  const formulas = feedFormulas();
  const cat = p ? p.category : "Feeds (Lawog)";
  openForm({
    kind: "piggery",
    title: p ? "Edit purchase" : "Piggery purchase",
    subtitle: "Feeds, medicine, piglets, supplies",
    iconName: "wheat",
    tone: "bg-sun-100 text-sun-700",
    band: "band-sun",
    body: `
      ${F.picks("category", cat, PIGGERY_CATS.map(([v, l, ic]) => [v, l, ic]), { label: "What did you buy?", size: "is-grid" })}
      <div id="pg-feed-box">
        ${formulas.length ? F.picks("formula", p && p.category === "Feeds (Lawog)" ? p.item : formulas[0], formulas.map((f) => [f, f]), { label: "Feed", wrap: false }) : ""}
        ${F.text("newFormula", "", { label: formulas.length ? "Or a new feed" : "Feed name", placeholder: "e.g. Grower Pellets" })}
      </div>
      <div id="pg-item-box">${F.text("item", p && p.category !== "Feeds (Lawog)" ? p.item : "", { label: "Item", placeholder: "e.g. Iron injection" })}</div>
      <div class="sack">
        ${F.row(F.number("kg", p ? p.weightKg || "" : "", { label: "Weight", suffix: "kg" }), F.money("amount", p ? p.amount : "", { label: "Price paid" }))}
        <p id="pg-perkg" class="sack-rate"></p>
      </div>
      ${F.wallet("method", p ? p.method || "" : lastWalletFor("piggery"))}
      ${F.row(F.date("date", p ? p.date : getTodayString()), "")}
      ${F.note("notes", p ? p.notes : "")}`,
    submitLabel: p ? "Save purchase" : "Log purchase",
    onChange() {
      const isFeed = fv("category") === "Feeds (Lawog)";
      document.getElementById("pg-feed-box").classList.toggle("hidden", !isFeed);
      document.getElementById("pg-item-box").classList.toggle("hidden", isFeed);
      const kg = fnum("kg"), amt = fnum("amount");
      const rate = document.getElementById("pg-perkg");
      if (rate) rate.textContent = kg > 0 && amt > 0 ? `${formatPHP(amt / kg)} per kg${kg >= 50 ? ` · ${formatPHP((amt / kg) * 50)} per 50 kg sack` : ""}` : "";
      const btn = document.getElementById("form-submit");
      if (btn) btn.textContent = amt > 0 ? `${p ? "Save" : "Log"} · ${formatPHP(amt)}` : p ? "Save purchase" : "Log purchase";
    },
    async onSubmit() {
      const category = fv("category");
      const isFeed = category === "Feeds (Lawog)";
      const item = isFeed ? fv("newFormula") || fv("formula") : fv("item");
      const amount = fnum("amount");
      const kg = fnum("kg");
      if (!need(item, isFeed ? "Pick a feed or type a new one." : "Say what you bought.") || !need(amount > 0, "Enter the price paid.")) return false;
      if (isFeed && !need(kg > 0, "Enter the weight so feed stock can be tracked.")) return false;
      const date = fv("date") || getTodayString();
      const method = fv("method");
      const ok = await saveTracked({
        refType: "piggery", table: "piggery_expenses", editId: p?.id,
        row: { category, item, amount, weight_kg: kg, payment_method: method, notes: fv("notes"), date },
        category: "Piggery & Feeds", description: `${category}: ${item}${kg ? ` (${kg} kg)` : ""}`, amount, method, date, notes: fv("notes"), what: "this purchase",
      });
      if (ok) showToast(`${p ? "Saved" : "Logged"} ${item} (${formatPHP(amount)}).`, "success");
      return ok;
    },
  });
  if (p) primeEditCredit(creditsForRecord("piggery", p.id));
}

// =====================================================
// PIG PROFILE — name, birthday, feed and a meal plan
// =====================================================
function mealRowHTML(m = { time: "07:00", kg: 1 }) {
  return `<div class="meal anim-in">
    <input class="f-input meal-time" type="time" value="${esc(m.time)}" aria-label="Meal time" />
    <div class="f-stepper meal-kg"><button type="button" onclick="mealStep(this,-0.1)" aria-label="Less">${icon("minus", "w-4 h-4")}</button><input type="text" inputmode="decimal" value="${esc(m.kg)}" aria-label="Kilos" /><span class="f-step-suffix">kg</span><button type="button" onclick="mealStep(this,0.1)" aria-label="More">${icon("plus", "w-4 h-4")}</button></div>
    <button type="button" class="rline-del" onclick="this.closest('.meal').remove(); formChanged()" aria-label="Remove meal">${icon("x", "w-4 h-4")}</button>
  </div>`;
}
function mealStep(btn, d) {
  const inp = btn.parentElement.querySelector("input");
  inp.value = Math.max(0.1, Math.round(((parseFloat(inp.value) || 0) + d) * 10) / 10);
  formChanged();
}
function addMealRow() {
  const box = document.getElementById("meal-rows");
  const n = box.children.length;
  box.insertAdjacentHTML("beforeend", mealRowHTML({ time: ["07:00", "16:00", "12:00", "19:00"][n] || "12:00", kg: 1 }));
  if (typeof lucide !== "undefined") lucide.createIcons();
  formChanged();
}
function readMeals() {
  return [...document.querySelectorAll("#meal-rows .meal")].map((m, i) => ({ meal: i + 1, time: m.querySelector(".meal-time").value || "07:00", kg: parseFloat(m.querySelector(".meal-kg input").value) || 0 })).filter((m) => m.kg > 0);
}

function openPigForm(id) {
  const pig = id ? (appState.pigs || []).find((x) => String(x.id) === String(id)) : null;
  const formulas = feedFormulas();
  const meals = pig ? pig.scheduleRows || pig.schedules || [] : [{ time: "07:00", kg: 1.1 }, { time: "16:00", kg: 1.1 }];
  openForm({
    kind: "pig",
    title: pig ? `Edit ${pig.name}` : "New pig",
    subtitle: "Its meals are taken from your lawog stock each day",
    iconName: "piggy-bank",
    tone: "bg-sun-100 text-sun-700",
    band: "band-sun",
    body: `
      ${F.text("name", pig ? pig.name : "", { label: "Name or tag", placeholder: "e.g. Batik, Pen 1", autofocus: !pig })}
      ${F.row(F.date("dob", pig ? pig.dob : getPastDate(60), { label: "Born on" }), `<div class="f-field">${F.label("Age")}<span id="pig-age" class="f-readout">—</span></div>`)}
      ${formulas.length ? F.picks("feed", pig ? pig.feedType || formulas[0] : formulas[0], formulas.map((f) => [f, f]), { label: "Eats", wrap: false }) : F.text("feed", pig ? pig.feedType : "", { label: "Eats", placeholder: "e.g. Grower Pellets" })}
      <div class="f-field">${F.label("Meals each day")}
        <div id="meal-rows" class="space-y-2">${meals.map((m) => mealRowHTML(m)).join("")}</div>
        <button type="button" class="receipt-add mt-2" onclick="addMealRow()">${icon("plus", "w-4 h-4")}Add a meal</button>
        <p class="sack-rate" id="pig-daily"></p>
      </div>
      ${F.note("notes", pig ? pig.notes : "", { placeholder: "Pen, markings, vitamins" })}`,
    submitLabel: pig ? "Save pig" : "Add pig",
    onChange() {
      const age = document.getElementById("pig-age");
      if (age) age.textContent = fv("dob") ? pigAge(fv("dob")) : "—";
      const daily = sumBy(readMeals(), (m) => m.kg);
      const out = document.getElementById("pig-daily");
      if (out) out.textContent = `${daily.toFixed(1)} kg a day · about ${(daily * 30).toFixed(0)} kg a month`;
    },
    async onSubmit() {
      const name = fv("name");
      const meals = readMeals();
      if (!need(name, "Give the pig a name or tag.") || !need(fv("dob"), "Pick its birth date.") || !need(fv("feed"), "Say what it eats.") || !need(meals.length, "Add at least one meal.")) return false;
      const row = { name, dob: fv("dob"), feed_type: fv("feed"), schedules: meals, notes: fv("notes") };
      if (pig) await localDb.from("pigs").update(row).eq("id", pig.id);
      else await localDb.from("pigs").insert([{ user_id: currentUser.id, ...row }]);
      await reloadState();
      showToast(pig ? `Saved ${name}.` : `Added ${name}.`, "success");
      return true;
    },
  });
}

function openRationForm() {
  const r = appState.piggeryRation || {};
  openForm({
    kind: "ration",
    title: "Daily ration guide",
    subtitle: "A reference for each pig's meals",
    iconName: "clipboard-list",
    tone: "bg-sun-100 text-sun-700",
    band: "band-sun",
    body: `
      ${F.stepper("morningKg", r.morningKg ?? 1.2, { label: "Morning", min: 0, step: 0.1, suffix: "kg" })}
      ${F.stepper("afternoonKg", r.afternoonKg ?? 1.2, { label: "Afternoon", min: 0, step: 0.1, suffix: "kg" })}
      ${F.stepper("snackKg", r.snackKg ?? 0.5, { label: "Snack", min: 0, step: 0.1, suffix: "kg" })}
      ${F.text("snackDesc", r.snackDesc || "", { label: "Snack is", placeholder: "e.g. Rice bran (tahop) with greens" })}
      <p id="ration-total" class="sack-rate"></p>`,
    submitLabel: "Save guide",
    onChange() {
      const t = fnum("morningKg") + fnum("afternoonKg") + fnum("snackKg");
      const pigs = (appState.pigs || []).length;
      document.getElementById("ration-total").textContent = `${t.toFixed(1)} kg per pig a day${pigs ? ` · ${(t * pigs).toFixed(1)} kg for your ${pigs} pigs` : ""}`;
    },
    async onSubmit() {
      const value = { numPigs: (appState.pigs || []).length, morningKg: fnum("morningKg"), afternoonKg: fnum("afternoonKg"), snackKg: fnum("snackKg"), snackDesc: fv("snackDesc") };
      await localDb.from("system_settings").upsert({ user_id: currentUser.id, key: "piggery_ration", value }, { onConflict: "user_id,key" });
      await reloadState();
      showToast("Saved the ration guide.", "success");
      return true;
    },
  });
}

function openFeedForm(name) {
  const buys = (appState.piggeryExpenses || []).filter((p) => p.category === "Feeds (Lawog)" && (p.item || "").trim().toLowerCase() === name.toLowerCase());
  const bought = sumBy(buys, (b) => b.weightKg);
  const spend = sumBy(buys, (b) => b.amount);
  const eaten = sumBy((appState.feedConsumptionLogs || []).filter((l) => (l.feedType || "").toLowerCase() === name.toLowerCase()), (l) => l.kg);
  openForm({
    kind: "feed",
    title: name,
    subtitle: `${buys.length} purchase${buys.length === 1 ? "" : "s"} · ${formatPHP(spend)}`,
    iconName: "wheat",
    tone: "bg-sun-100 text-sun-700",
    band: "band-sun",
    body: `
      <div class="grid grid-cols-3 gap-2">
        ${[["Bought", `${bought.toFixed(1)} kg`], ["Eaten", `${eaten.toFixed(1)} kg`], ["Left", `${Math.max(0, bought - eaten).toFixed(1)} kg`]].map(([l, v]) => `<div class="rounded-2xl bg-canvas px-3 py-3"><p class="text-[12px] text-slate-500">${l}</p><p class="font-display text-[17px] font-bold tabular">${v}</p></div>`).join("")}
      </div>
      ${bought ? `<p class="sack-rate">Average ${formatPHP(spend / bought)} per kg</p>` : ""}
      ${F.text("name", name, { label: "Feed name", note: "renaming updates pigs and past purchases" })}
      <button type="button" class="btn-danger-soft w-full" onclick="closeForm(); confirmDelete('feed', '${jsArg(name)}')">${icon("trash-2", "w-4 h-4")}Delete this feed and its purchases</button>`,
    submitLabel: "Save name",
    async onSubmit() {
      const newName = fv("name");
      if (!need(newName, "The feed needs a name.")) return false;
      if (newName !== name) {
        for (const b of buys) await localDb.from("piggery_expenses").update({ item: newName }).eq("id", b.id);
        for (const pg of (appState.pigs || []).filter((x) => (x.feedType || "").toLowerCase() === name.toLowerCase())) await localDb.from("pigs").update({ feed_type: newName }).eq("id", pg.id);
        for (const l of (appState.feedConsumptionLogs || []).filter((x) => (x.feedType || "").toLowerCase() === name.toLowerCase())) await localDb.from("feed_consumption_logs").update({ feed_type: newName }).eq("id", l.id);
        await reloadState();
        showToast(`Renamed to ${newName}.`, "success");
      }
      return true;
    },
  });
}

// =====================================================
// WALLETS — a live card preview, transfers, budget
// =====================================================
const WALLET_TYPES = [["E-Wallet", "E-wallet", "smartphone"], ["Physical Wallet", "Cash", "banknote"], ["Bank Account", "Bank", "landmark"], ["Emergency Stash", "Savings jar", "piggy-bank"]];

function openWalletForm(id) {
  const a = id ? (appState.accounts || []).find((x) => String(x.id) === String(id)) : null;
  openForm({
    kind: "wallet",
    title: a ? `Edit ${a.name}` : "New wallet",
    subtitle: "Cash, an e-wallet or a bank account",
    iconName: "wallet",
    tone: "bg-forest-100 text-forest-700",
    band: "band-forest",
    body: `
      <div id="wallet-preview"></div>
      ${F.text("name", a ? a.name : "", { label: "Name", placeholder: "e.g. Cash on hand, BPI Savings, Maya", autofocus: !a })}
      ${F.picks("type", a ? a.type : "E-Wallet", WALLET_TYPES, { label: "Type", size: "is-grid" })}
      ${F.money("balance", a ? a.balance : "", { label: a ? "Balance right now" : "Starting balance", note: a ? "change only to correct it" : "" })}`,
    submitLabel: a ? "Save wallet" : "Add wallet",
    onChange() {
      const prev = document.getElementById("wallet-preview");
      if (prev) prev.innerHTML = walletCardHTML({ id: "", name: fv("name") || "Wallet name", type: fv("type"), balance: fnum("balance") }, 0).replace("anim-in", "").replace(/onclick="[^"]*"/, 'tabindex="-1" aria-hidden="true"');
      FORM.amountFor = () => 0;
    },
    async onSubmit() {
      const name = fv("name");
      if (!need(name, "Give the wallet a name.")) return false;
      const clash = (appState.accounts || []).find((x) => x.name.trim().toLowerCase() === name.toLowerCase() && (!a || String(x.id) !== String(a.id)));
      if (!need(!clash, `You already have a wallet called ${clash?.name}.`)) return false;
      const row = { name, type: fv("type"), balance: fnum("balance") };
      if (a) {
        await localDb.from("accounts").update(row).eq("id", a.id);
        if (a.name !== name) {
          for (const t of ["expense_ledger", "groceries", "recurring_bills", "transport_expenses", "personal_expenses", "piggery_expenses"]) await localDb.from(t).update({ payment_method: name }).eq("payment_method", a.name);
          await localDb.from("cash_transactions").update({ account_name: name }).eq("account_name", a.name);
        }
      } else await localDb.from("accounts").insert([{ user_id: currentUser.id, ...row }]);
      await reloadState();
      showToast(a ? `Saved ${name}.` : `Added ${name}.`, "success");
      return true;
    },
  });
}

function openTransferForm() {
  const accounts = appState.accounts || [];
  if (accounts.length < 2) {
    showErrorPrompt("Add another wallet first", "Transfers move money between two wallets. Add a second wallet, then try again.");
    return;
  }
  openForm({
    kind: "transfer",
    title: "Move money",
    subtitle: "Between two of your wallets",
    iconName: "arrow-left-right",
    tone: "bg-sky-100 text-sky-700",
    band: "band-forest",
    body: `
      ${F.wallet("from", accounts[0].name, { label: "From", amountField: "amount", required: true })}
      <div class="flex justify-center -my-1"><span class="w-9 h-9 rounded-full bg-canvas flex items-center justify-center text-forest-700">${icon("arrow-down", "w-4 h-4")}</span></div>
      ${F.picks("to", accounts[1].name, accounts.map((x) => [x.name, x.name]), { label: "To" })}
      ${F.money("amount", "", { label: "Amount", big: true, autofocus: true })}
      ${F.text("notes", "", { label: "Note", note: "optional", placeholder: "e.g. Cash-out for market day" })}`,
    submitLabel: "Move money",
    async onSubmit() {
      const from = findWallet(fv("from"));
      const to = findWallet(fv("to"));
      const amount = fnum("amount");
      if (!need(from && to && from.id !== to.id, "Pick two different wallets.") || !need(amount > 0, "Enter an amount.")) return false;
      if (!ensureWalletFunds(from.name, amount, "this transfer")) return false;
      await localDb.from("accounts").update({ balance: from.balance - amount }).eq("id", from.id);
      await localDb.from("accounts").update({ balance: to.balance + amount }).eq("id", to.id);
      await localDb.from("cash_transactions").insert([{ user_id: currentUser.id, type: "Transfer", account_id: from.id, account_name: from.name, amount, category: "Transfer", person: "Household", date: getTodayString(), notes: fv("notes"), ref_type: "transfer", ref_id: to.id }]);
      await reloadState();
      showToast(`Moved ${formatPHP(amount)} to ${to.name}.`, "success");
      return true;
    },
  });
}

function openBudgetForm() {
  const ym = getCurrentMonthString();
  const spent = sumBy(monthSpending(ym), (e) => e.amount);
  openForm({
    kind: "budget",
    title: "Monthly budget",
    subtitle: "How much the household plans to spend a month",
    iconName: "gauge",
    tone: "bg-forest-100 text-forest-700",
    band: "band-forest",
    body: `
      <div class="deposit">${F.money("amount", appState.monthlyPool || "", { label: "Budget", big: true, autofocus: true })}</div>
      <div class="f-picks">${[15000, 20000, 25000, 30000, 40000, 50000].map((v) => `<button type="button" class="f-pick" onclick="setF('amount','${v}'); formChanged()">${formatPHP(v).replace(".00", "")}</button>`).join("")}</div>
      <div class="rounded-2xl bg-canvas p-4"><p class="text-[13px] text-slate-500">Spent so far this month</p><p class="font-display text-[20px] font-bold tabular">${formatPHP(spent)}</p><div class="stock-bar mt-2"><span id="budget-bar" style="width:0%; background:#1DBF72"></span></div><p id="budget-note" class="text-[12.5px] text-slate-500 mt-2"></p></div>`,
    submitLabel: "Save budget",
    onChange() {
      const b = fnum("amount");
      const pct = b > 0 ? Math.min(100, (spent / b) * 100) : 0;
      const bar = document.getElementById("budget-bar");
      if (bar) {
        bar.style.width = `${pct}%`;
        bar.style.background = spent > b && b > 0 ? "#F43F5E" : "#1DBF72";
      }
      const note = document.getElementById("budget-note");
      if (note) note.textContent = b > 0 ? (spent > b ? `${formatPHP(spent - b)} over this budget` : `${Math.round(pct)}% used · ${formatPHP(b - spent)} left`) : "";
    },
    async onSubmit() {
      const v = fnum("amount");
      if (!need(v > 0, "Enter a budget amount.")) return false;
      await localDb.from("system_settings").upsert({ user_id: currentUser.id, key: "monthly_expense_pool", value: v }, { onConflict: "user_id,key" });
      await reloadState();
      showToast(`Budget set to ${formatPHP(v)}.`, "success");
      return true;
    },
  });
}

// ---------- names the rest of the app already calls ----------
const openBundleModal = openGroceryRunForm;
const openAddBillModal = () => openBillForm();
const openEditBillModal = openBillForm;
const promptPayBill = openPayBillForm;
const openTransportModal = () => openTransportForm();
const openPersonalModal = () => openPersonalForm();
const openPiggeryModal = () => openPiggeryForm();
const openCashFlowModal = openMoneyInForm;
const openAddPigModal = () => openPigForm();
const openEditPigModal = openPigForm;
const openAccountModal = (id) => openWalletForm(id);
const openTransferSheet = openTransferForm;
const openBudgetCeilingModal = openBudgetForm;
const openCreditModal = () => openCreditForm();
const openRationConfigModal = openRationForm;
const openEditGroceryModal = openGroceryItemForm;
const inspectFeedDetail = openFeedForm;
// Payment pickers are built per form now; older code may still call this.
function populateAllPaymentMethodDropdowns() {}
