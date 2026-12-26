// ==========================================
// FORMS: one sheet, a different layout per tracker.
// Every form: labels above fields, 16px inputs, one column on phones,
// live totals, and a wallet picker that warns before you overspend.
// ==========================================

let FORM = null; // { kind, onSubmit, onChange }

// ---------- shell ----------
function openForm({ kind, title, subtitle = "", iconName, tone, band = "", body, submitLabel, onSubmit, onChange, onClose, footNote = "", hero = "" }) {
  if (FORM && FORM.onClose) FORM.onClose(); // the form being replaced
  FORM = { kind, onSubmit, onChange, onClose };
  const panel = document.getElementById("form-panel");
  panel.dataset.kind = kind;
  panel.classList.remove("is-expanded");
  panel.style.transform = "";
  // hero: the form's one big number, shown in the tinted head
  panel.innerHTML = `
    <form id="form-el" class="form-wrap ${band}" novalidate onsubmit="submitForm(event)" oninput="formChanged()" onchange="formChanged()">
    <div class="form-head ${hero ? "has-hero" : ""}" data-drag-handle>
      <div class="sheet-handle md:hidden" aria-hidden="true"><span class="sheet-grip"></span></div>
      <div class="flex items-start gap-3">
        <span class="row-icon ${tone}">${icon(iconName, "w-5 h-5")}</span>
        <div class="flex-1 min-w-0">
          <h3 id="form-title" class="form-title">${esc(title)}</h3>
          ${subtitle ? `<p class="form-sub">${esc(subtitle)}</p>` : ""}
        </div>
        <button type="button" onclick="requestCloseForm()" class="sheet-close" aria-label="Close">${icon("x", "w-4 h-4")}</button>
      </div>
      ${hero}
    </div>
    <div class="form-body" id="form-body">
      ${body}
      <p id="form-error" class="form-error hidden" role="alert"></p>
    </div>
    <div class="form-foot">
      ${footNote ? `<p class="form-note">${footNote}</p>` : ""}
      <button type="button" id="form-wallet-line" class="form-wallet-line hidden" onclick="focusWalletPick()"></button>
      <button type="submit" id="form-submit" class="btn-primary w-full">${submitLabel}</button>
    </div>
    </form>`;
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
  const n = parseFloat(String(fv(name)).replace(/[,₱$\s]/g, ""));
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
  // The big amount in a form's head
  hero(name, value = "", { label = "Amount", currency = "PHP", autofocus = false, note = "", after = "" } = {}) {
    return `<div class="form-hero"><label class="hero-field"><span class="hero-label">${label}${note ? ` <span class="f-lbl-note">${note}</span>` : ""}</span>
      <span class="hero-amt"><span class="hero-cur" data-cur-for="${name}">${CURRENCIES[currency].sign}</span><input type="text" inputmode="decimal" class="big-amt" data-f="${name}" value="${value === "" || value === null || value === undefined ? "" : esc(value)}" placeholder="0" ${autofocus ? "data-autofocus" : ""} autocomplete="off" /></span></label>${after}</div>`;
  },
  // Fields most records don't need, folded away
  more(html, { open = false, hint = "Date, note" } = {}) {
    return `<details class="f-more" ${open ? "open" : ""}><summary>${icon("sliders-horizontal", "w-4 h-4")}<span>More details</span><span class="f-more-hint">${hint}</span>${icon("chevron-down", "w-4 h-4 f-more-chev")}</summary><div class="f-more-body">${html}</div></details>`;
  },
  money(name, value = "", { label = "Amount", big = false, autofocus = false, note = "", currency = "PHP" } = {}) {
    return `<label class="f-field">${label ? F.label(label, note) : ""}
      <span class="f-money ${big ? "is-big" : ""}"><span class="f-peso" data-cur-for="${name}">${CURRENCIES[currency].sign}</span><input type="text" inputmode="decimal" class="${big ? "big-amt" : ""}" data-f="${name}" value="${value === "" || value === null || value === undefined ? "" : esc(value)}" placeholder="0.00" ${autofocus ? "data-autofocus" : ""} autocomplete="off" /></span></label>`;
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
      <div class="f-picks ${options.every((o) => o[2]) ? `is-tiles${options.length % 4 && options.length % 3 === 0 ? " is-3" : options.length === 2 ? " is-2" : ""}` : wrap ? "" : "is-scroll"} ${size}" role="radiogroup" ${label ? `aria-label="${esc(label)}"` : ""}>${options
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
    accounts.forEach((a) => opts.push([a.name, a.name, `${formatMoney(a.balance, currencyOf(a))} available`, a]));
    if (required && accounts.length && !findWallet(value)) value = accounts[0].name;
    if (value && !findWallet(value)) opts.push([value, value, "This wallet was removed"]); // an old record keeps its wallet's name
    const on = opts.find((o) => o[0].toLowerCase() === String(value).toLowerCase()) || opts[0];
    value = on[0];
    return `<div class="f-field">${F.label(label, accounts.length ? "" : "optional")}
      <input type="hidden" data-f="${name}" value="${esc(value)}" />
      <button type="button" class="f-wsel" data-wsel="${name}" aria-expanded="false" onclick="toggleWalletPick('${name}')">${walletPickFace(on)}</button>
      <div class="f-wallets is-closed" role="radiogroup" aria-label="${esc(label)}" data-wallet-pick="${name}" data-amount-field="${amountField}" data-inflow="${inflow ? 1 : 0}" data-summary="${summary ? 1 : 0}">${opts
        .map(
          (o) => `<button type="button" role="radio" aria-checked="${o[0] === value}" class="f-wallet ${o[0] === value ? "is-on" : ""}" data-v="${esc(o[0])}" onclick="pickWallet(this, '${name}')">${walletPickFace(o)}${icon("check", "w-4 h-4 f-wallet-tick")}</button>`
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

function walletPickFace([, name, sub, acc]) {
  return `<span class="f-wallet-icon">${icon(acc ? walletIcon(acc) : "wallet-minimal", "w-5 h-5")}</span><span class="f-wallet-text"><span class="f-wallet-name">${esc(name)}</span><span class="f-wallet-sub">${esc(sub)}</span></span>`;
}

function toggleWalletPick(name, open) {
  const face = document.querySelector(`#form-el [data-wsel="${name}"]`);
  const list = document.querySelector(`#form-el [data-wallet-pick="${name}"]`);
  if (!face || !list) return;
  const show = open === undefined ? list.classList.contains("is-closed") : open;
  list.classList.toggle("is-closed", !show);
  face.setAttribute("aria-expanded", show);
}

function pickWallet(btn, name) {
  pickChip(btn, name);
  syncWalletFace(name);
  toggleWalletPick(name, false);
  document.querySelector(`#form-el [data-wsel="${name}"]`)?.focus({ preventScroll: true });
}

// Shows the chosen wallet on the closed picker
function syncWalletFace(name) {
  const on = document.querySelector(`#form-el [data-wallet-pick="${name}"] .f-wallet.is-on`);
  const face = document.querySelector(`#form-el [data-wsel="${name}"]`);
  if (!on || !face) return;
  face.innerHTML = "";
  on.querySelectorAll(".f-wallet-icon, .f-wallet-text").forEach((el) => face.append(el.cloneNode(true)));
}

// Chooses a wallet from code (swapping a transfer around, changing currency)
function setWalletPick(name, wallet) {
  setF(name, wallet);
  document.querySelectorAll(`#form-el [data-wallet-pick="${name}"] .f-wallet`).forEach((b) => {
    b.classList.toggle("is-on", b.dataset.v === wallet);
    b.setAttribute("aria-checked", b.dataset.v === wallet);
  });
  syncWalletFace(name);
}

// The currency sign in front of an amount field
function setCurrencySign(name, currency) {
  document.querySelectorAll(`#form-el [data-cur-for="${name}"]`).forEach((el) => (el.textContent = CURRENCIES[currency].sign));
}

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
    // What moves in the wallet's own currency. A form can say it exactly (dollar deposits, transfers)
    const moves = (acc) => (FORM && FORM.walletAmount ? FORM.walletAmount(acc, name) : inWalletCurrency(acc, amount, FORM && FORM.fxFor ? FORM.fxFor(acc) : 0));
    group.querySelectorAll(".f-wallet").forEach((b) => {
      const acc = findWallet(b.dataset.v);
      const left = acc ? Number(acc.balance) + (credit[acc.name] || 0) + (inflow ? moves(acc) : -moves(acc)) : 0;
      const short = acc && left < -0.0001;
      b.classList.toggle("is-short", !!short);
    });
    const warn = document.querySelector(`#form-el [data-wallet-warn="${name}"]`);
    const chosen = findWallet(fv(name));
    const have = chosen ? Number(chosen.balance) + (credit[chosen.name] || 0) : 0;
    if (warn) {
      const short = !inflow && chosen && moves(chosen) > have + 0.0001; // money in can only fall short on an edit; the summary line says so
      // The summary line by the Save button covers the normal case; here only the problem shows
      if (short && amount > 0) {
        warn.textContent = `${chosen.name} only has ${formatMoney(have, currencyOf(chosen))}. Short by ${formatMoney(moves(chosen) - have, currencyOf(chosen))}.`;
        warn.classList.remove("hidden");
      } else warn.classList.add("hidden");
    }
    if (group.dataset.summary === "1") walletSummary({ chosen, amount: chosen ? moves(chosen) : amount, have, inflow, hasWallets: !!(appState.accounts || []).length });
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
  const cash = (v) => formatMoney(v, currencyOf(chosen));
  // have = balance with an edited record's old money already undone
  const after = inflow ? have + amount : have - amount;
  const short = chosen && after < -0.0001;
  let label, value;
  if (!chosen) [label, value] = ["No wallet picked", "Balances won't change"];
  else if (short) [label, value] = [`${chosen.name} is short by`, cash(-after)];
  else if (inflow) [label, value] = [`${chosen.name} after this`, cash(after)];
  else [label, value] = amount > 0 ? [`${chosen.name} after this`, cash(after)] : [`${chosen.name} has`, cash(have)];
  line.innerHTML = `<span class="fwl-text">${esc(label)}</span><span class="fwl-value">${esc(value)}</span>`;
  line.className = `form-wallet-line${short ? " is-short" : !chosen ? " is-none" : ""}`;
  line.setAttribute("aria-label", `${label}: ${value}. Change wallet`);
}

function focusWalletPick() {
  const pick = document.querySelector("#form-el [data-wallet-pick]");
  if (pick) toggleWalletPick(pick.dataset.walletPick, true);
  const group = document.querySelector("#form-el [data-wallet-pick]");
  if (!group) return;
  const box = document.getElementById("form-body");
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
  opened.fxFor = (acc) => keptFx(old, acc).rate;
  refreshWalletPick();
}

// An edited record keeps the rate it was saved with (and, if its amount didn't
// change, the exact dollars), so editing a note never shifts a wallet by cents
function keptFx(old, acc, amount) {
  const line = old && (old.plan.deletes.expense_ledger || [])[0];
  if (!line || !acc || !line.fx_rate || line.fx_currency !== currencyOf(acc)) return {};
  return { rate: Number(line.fx_rate), fxAmount: amount !== undefined && Math.abs(Number(line.amount) - amount) < 0.005 ? Number(line.fx_amount) : undefined };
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
  const fx = keptFx(old, findWallet(method), amount);
  if (!ensureWalletFunds(method, amount, what, old ? old.credit[findWallet(method)?.name] || 0 : 0, fx)) return false;
  let id = editId;
  if (editId) {
    await applyPlan(old.plan);
    await localDb.from(table).update(row).eq("id", editId);
  } else {
    const { data } = await localDb.from(table).insert([{ user_id: currentUser.id, ...row }]).select();
    id = data[0].id;
  }
  await writeMoney({ refType, refId: id, date, category, description, amount, method, notes, ...fx });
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
    tone: "tone-tran",
    band: "band-orange",
    hero: F.hero("amount", t ? t.amount : "", { label: "Fare", autofocus: !t }),
    body: `
      ${F.picks("mode", t ? t.mode : "Jeepney", modes, { label: "How did you travel?" })}
      <div class="ticket">
        <div class="ticket-route">
          ${F.text("from", from, { label: "From", placeholder: "e.g. Home", list: "dl-places" })}
          <span class="ticket-arrow" id="ticket-arrow" aria-hidden="true">${icon("arrow-right", "w-4 h-4")}</span>
          ${F.text("to", to, { label: "To", placeholder: "e.g. Town market", list: "dl-places" })}
        </div>
        <div class="ticket-cut"></div>
        <div class="ticket-fare">
          <label class="f-check"><input type="checkbox" data-f-check="round" ${t && /⇄/.test(t.route || "") ? "checked" : ""} onchange="formChanged()" /><span>Round trip <span class="text-slate-500 font-medium">(×2)</span></span></label>
        </div>
      </div>
      <datalist id="dl-places">${places.map((p) => `<option value="${esc(p)}">`).join("")}</datalist>
      ${F.wallet("method", t ? t.method || "" : lastWalletFor("transport"))}
      ${F.more(F.date("date", t ? t.date : getTodayString()) + F.note("notes", t ? t.notes : "", { placeholder: "e.g. with groceries" }), { open: !!t })}`,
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
    tone: "tone-pers",
    band: "band-pink",
    hero: F.hero("price", p ? p.price : "", { label: "Price each", autofocus: !p, after: `<div class="hero-side"><span class="hero-label">Total</span><span id="pe-total" class="hero-side-value">₱0.00</span></div>` }),
    body: `
      <div class="f-field">${F.label("Who is it for?")}
        <input type="hidden" data-f="person" value="${esc(p ? p.person : "Household")}" />
        <div class="f-people" role="radiogroup">${people
          .map((n) => `<button type="button" class="f-person ${(p ? p.person : "Household") === n ? "is-on" : ""}" data-v="${esc(n)}" onclick="pickChip(this,'person')"><span class="f-avatar">${n === "Household" ? icon("house", "w-5 h-5") : esc(n.slice(0, 1).toUpperCase())}</span><span class="f-person-name">${esc(n)}</span></button>`)
          .join("")}
          <button type="button" class="f-person" id="person-add-btn" onclick="showPersonAdd()"><span class="f-avatar is-add">${icon("plus", "w-4 h-4")}</span><span class="f-person-name">Add</span></button>
        </div>
        <div id="person-add" class="hidden"><input id="person-new" class="f-input" type="text" placeholder="Name" aria-label="Name of the person" autocomplete="off" onkeydown="if(event.key==='Enter'){event.preventDefault();addPersonChip()}" onblur="addPersonChip()" /></div>
      </div>
      ${F.text("item", p ? p.item : "", { label: "What did you buy?", placeholder: "e.g. Haircut, school shoes" })}
      ${F.picks("category", p ? p.category || "Wants" : "Wants", PERSONAL_KINDS, { label: "Kind of spending" })}
      ${F.wallet("method", p ? p.method || "" : lastWalletFor("personal"))}
      ${F.more(F.row(F.stepper("qty", p ? p.quantity : 1, { label: "How many", min: 1 }), F.date("date", p ? p.date : getTodayString())) + F.note("notes", p ? p.notes : ""), { open: !!p, hint: "Quantity, date, note" })}`,
    submitLabel: p ? "Save" : "Log spending",
    onChange() {
      const total = fnum("price") * (fnum("qty") || 1);
      const side = document.querySelector("#form-el .hero-side");
      if (side) side.classList.toggle("hidden", !(fnum("qty") > 1));
      const btn = document.getElementById("form-submit");
      if (btn) btn.textContent = total > 0 ? `Save ${formatPHP(total)}` : p ? "Save" : "Log spending";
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

function showPersonAdd() {
  document.getElementById("person-add").classList.remove("hidden");
  document.getElementById("person-new").focus();
}

function addPersonChip() {
  const btn = document.getElementById("person-add-btn");
  const input = document.getElementById("person-new");
  const name = (input ? input.value : "").trim();
  document.getElementById("person-add")?.classList.add("hidden");
  if (!name) return;
  input.value = "";
  const same = [...btn.parentElement.querySelectorAll("[data-v]")].find((x) => x.dataset.v.toLowerCase() === name.toLowerCase());
  if (same) return pickChip(same, "person");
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
    tone: "tone-groc",
    band: "band-mint",
    hero: `<div class="form-hero"><div class="hero-field"><span class="hero-label">Total <span id="receipt-count" class="f-lbl-note"></span></span><span id="receipt-sum" class="hero-amt hero-total">₱0.00</span></div></div>`,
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
        ${draft && draft.receiptTotal ? `<p id="scan-check" class="scan-check" role="status"></p>` : ""}
      </div>
      ${F.wallet("method", editId ? draft.method || "" : lastWalletFor("grocery-run"))}
      ${F.more(F.date("date", (draft && draft.date) || getTodayString()), { open: !!draft, hint: "Date" })}`,
    submitLabel: editId ? "Save changes" : "Save grocery run",
    onChange() {
      const lines = readReceiptLines();
      const total = sumBy(lines, (l) => l.amount);
      document.getElementById("receipt-sum").textContent = formatPHP(total);
      document.getElementById("receipt-count").textContent = lines.length ? `${lines.length} item${lines.length === 1 ? "" : "s"}` : "";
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
      const fx = keptFx(old, findWallet(method), total);
      if (!ensureWalletFunds(method, total, "this grocery run", old ? old.credit[findWallet(method)?.name] || 0 : 0, fx)) return false;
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
      const line = await writeMoney({ refType: "grocery-run", date, category: "Groceries", description: `${title} (${lines.length} item${lines.length === 1 ? "" : "s"})`, amount: total, method, notes: title, time: keepTime, ...fx });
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
    tone: "tone-groc",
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
    tone: "tone-bill",
    band: "band-sky",
    hero: F.hero("amount", b ? b.budgeted : "", { label: "Usual amount", autofocus: !b, after: `<span id="bill-cal">${calTile(b ? b.dueDate : getFutureDate(7))}</span>` }),
    body: `
      ${F.text("name", b ? b.name : "", { label: "Bill name", placeholder: "e.g. Meralco, PLDT Fiber, Water" })}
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
    tone: "tone-bill",
    band: "band-sky",
    hero: F.hero("amount", b.actual || b.budgeted, { label: "Amount on the bill", autofocus: true, note: `usually ${formatPHP(b.budgeted)}`, after: calTile(b.dueDate) }),
    body: `
      ${F.wallet("method", findWallet(b.paymentMethod) ? findWallet(b.paymentMethod).name : "", { label: "Pay from" })}
      ${F.date("date", getTodayString(), { label: "Paid on" })}`,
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
    tone: "tone-bad",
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
  const lbl = el && el.closest(".f-field, .hero-field")?.querySelector(".f-lbl, .hero-label");
  if (lbl && lbl.firstChild) lbl.firstChild.nodeValue = text;
}

// Stops a save that would leave any wallet below zero. `after` = { walletName: change }
function walletsStayCovered(after, what) {
  for (const [name, delta] of Object.entries(after)) {
    const acc = findWallet(name);
    if (!acc) continue;
    const left = Number(acc.balance) + delta;
    if (left < -0.0001) {
      showErrorPrompt(`Not enough in ${acc.name}`, `${acc.name} has ${formatMoney(acc.balance, currencyOf(acc))}. ${what} would leave it ${formatMoney(-left, currencyOf(acc))} short.\n\nPick another wallet, choose "No wallet", or add money to ${acc.name} first.`);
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
    iconName: "credit",
    tone: "tone-cred",
    band: "band-indigo",
    hero: F.hero("principal", c && c.principal ? c.principal : "", { label: T.principal, note: kind === "financed" ? "optional" : " " }),
    body: `
      ${F.picks("kind", kind, CREDIT_KINDS, { label: "What kind?" })}
      ${F.text("party", c ? c.party : "", { label: T.who, placeholder: T.whoHint, list: "credit-parties", autofocus: !c })}
      <datalist id="credit-parties">${parties.map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>
      ${F.text("title", c ? c.title : "", { label: "What is it for?", placeholder: "e.g. Tuition, Car (Vios), Phone", note: "optional" })}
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
      const pnote = document.querySelector('#form-el [data-f="principal"]')?.closest(".hero-field")?.querySelector(".f-lbl-note");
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
      const fx = keptFx(old, findWallet(method), moving);
      if (moving > 0 && findWallet(method)) {
        const acc = findWallet(method);
        if (currencyOf(acc) !== "PHP" && !need(fx.rate || rateFor(currencyOf(acc)), "Set the dollar rate in Wallets first.")) return false;
        const moved = fx.fxAmount || inWalletCurrency(acc, moving, fx.rate);
        after[acc.name] = (after[acc.name] || 0) + (inflow ? moved : -moved);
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
        await writeMoney({ refType: "credit-start", refId: creditId, date: start, category: inflow ? "Cash Inflow" : CREDIT_CATEGORY, description, amount: moving, method, notes: description, inflow, time: oldLine && oldLine.date === start ? oldLine.time : undefined, ...fx });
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
    tone: "tone-cred",
    band: "band-indigo",
    hero: F.hero("amount", !s.flex && s.nextAmount ? Math.round(s.nextAmount * 100) / 100 : "", { label: owe ? "Amount paid" : "Amount received", autofocus: true, note: s.inst ? `usually ${formatPHP(c.each)}` : `${formatPHP(s.remaining)} left`, after: s.flex && !s.nextDue ? "" : calTile(s.nextDue) }),
    body: `
      ${s.inst ? F.stepper("units", 1, { label: "Counts as how many payments?", min: 0, max: Math.max(1, left), suffix: "" }) : ""}
      ${s.inst ? `<p class="text-[12px] text-slate-500 -mt-2">Paying a different amount? Type it above. Set 0 if it's extra and shouldn't count as a scheduled payment.</p>` : ""}
      ${s.flex ? `<button type="button" class="pressable cr-all" onclick="setF('amount', ${Math.round(s.remaining * 100) / 100}); formChanged()">${icon("check-check", "w-3.5 h-3.5")}${owe ? "Pay" : "Collect"} all ${formatPHP(s.remaining)} left</button>` : ""}
      ${F.wallet("method", wallet, { label: owe ? "Pay from" : "Goes into", inflow: !owe })}
      <p id="cr-pay-preview" class="f-readout is-multi"></p>
      ${F.more(F.date("date", getTodayString(), { label: owe ? "Paid on" : "Received on" }) + F.note("notes", ""))}`,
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
        prev.innerHTML = finished ? `${icon("party-popper", "w-4 h-4 inline -mt-0.5 is-good")} This ${owe ? "pays it off" : "settles it"}.` : `After this: ${s.inst ? `<b>${paid} of ${c.count}</b> ${owe ? "paid" : "collected"} · ` : ""}<b>${formatPHP(rem)}</b> left`;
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
    tone: "tone-bad",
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
    tone: "tone-pri",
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
  const accounts = appState.accounts || [];
  const hasWallets = accounts.length > 0;
  const dollarWallet = accounts.find((a) => currencyOf(a) === "USD");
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
      fxAmount: Number(raw.fx_amount || 0), fxCurrency: raw.fx_currency || "", fxRate: Number(raw.fx_rate || 0),
    };
  }
  const recUSD = !!(rec && rec.fxCurrency === "USD" && currencyOf(findWallet(rec.method)) === "USD");
  const start = rec ? rec.method : (lineId && lineId.wallet) || "";
  const isUSD = () => currencyOf(findWallet(fv("method"))) === "USD";
  // Pesos for the typed amount, at the rate in the form
  const pesos = () => (isUSD() ? round2(fnum("amount") * fnum("rate")) : fnum("amount"));
  const canSwitch = dollarWallet && accounts.some((a) => currencyOf(a) === "PHP");
  openForm({
    kind: "money-in",
    title: rec ? "Edit money in" : "Money in",
    subtitle: rec ? "Changes update the ledger and the wallet" : "Salary, sales, remittances",
    iconName: "arrow-down-left",
    tone: "tone-pri",
    band: "band-forest",
    hero: F.hero("amount", rec ? (recUSD ? rec.fxAmount : rec.amount) : "", {
      label: "How much came in?", autofocus: !rec,
      after: canSwitch ? `<div class="seg cur-seg" role="group" aria-label="Currency"><button type="button" data-cur="USD" onclick="switchMoneyInCurrency('USD')">USD</button><button type="button" data-cur="PHP" onclick="switchMoneyInCurrency('PHP')">PHP</button></div>` : "",
    }),
    body: `
      <div id="mi-rate" class="sumbox hidden">
        <label class="sum-row"><span>Rate today, ₱ for $1</span><input class="sum-input" type="text" inputmode="decimal" data-f="rate" value="${(recUSD && rec.fxRate) || rateFor("USD") || ""}" placeholder="0.00" autocomplete="off" /></label>
        <div class="sum-row is-total"><span>Worth in pesos</span><b id="mi-php">₱0.00</b></div>
      </div>
      ${F.picks("source", rec ? rec.source : "Salary", MONEY_SOURCES.filter(([v]) => v !== "Pig sale" || trackerOn("piggery") || (rec && rec.source === v)), { label: "From" })}
      ${F.wallet("method", start, { label: "Goes into", inflow: true, required: hasWallets && !(rec && !rec.method) })}
      ${F.more(F.date("date", rec ? rec.date : getTodayString()) + F.note("notes", rec ? rec.notes : ""), { open: !!rec })}`,
    submitLabel: rec ? "Save changes" : "Add money in",
    onChange() {
      const usd = isUSD();
      setCurrencySign("amount", usd ? "USD" : "PHP");
      document.getElementById("mi-rate").classList.toggle("hidden", !usd);
      document.getElementById("mi-php").textContent = formatPHP(pesos());
      document.querySelectorAll("#form-el .cur-seg [data-cur]").forEach((b) => {
        b.classList.toggle("is-on", (b.dataset.cur === "USD") === usd);
        b.setAttribute("aria-pressed", (b.dataset.cur === "USD") === usd);
      });
      // The typed number is already in the chosen wallet's currency
      FORM.walletAmount = () => fnum("amount");
      const btn = document.getElementById("form-submit");
      const amt = fnum("amount");
      const shown = formatMoney(amt, usd ? "USD" : "PHP");
      if (btn) btn.textContent = rec ? (amt > 0 ? `Save changes · ${shown}` : "Save changes") : amt > 0 ? `Add ${shown}` : "Add money in";
    },
    async onSubmit() {
      const typed = fnum("amount");
      const usd = isUSD();
      const rate = usd ? fnum("rate") : 0;
      if (!need(typed > 0, "Enter how much came in.")) return false;
      if (usd && !need(rate > 0, "Type today's rate: how many pesos one dollar is.")) return false;
      const amount = pesos();
      const source = fv("source") || "Other";
      const method = fv("method");
      const date = fv("date") || getTodayString();
      const old = rec ? await creditsForLine(rec.id) : null;
      if (!need(!rec || old, "This record was deleted. Close this and add it again.")) return false;
      if (old) {
        // Taking the old deposit back out mustn't leave a wallet below zero
        const after = { ...old.credit };
        if (findWallet(method)) after[findWallet(method).name] = (after[findWallet(method).name] || 0) + typed;
        for (const [name, delta] of Object.entries(after)) {
          const acc = findWallet(name);
          if (!acc) continue;
          const cash = (v) => formatMoney(v, currencyOf(acc));
          const left = Number(acc.balance) + delta;
          if (left < -0.0001) {
            showErrorPrompt(`Not enough left in ${acc.name}`, `${acc.name} has ${cash(acc.balance)}. This change takes out ${cash(-delta)}, which would leave it ${cash(-left)} short.\n\nSome of that money has already been spent. Lower the change, or add money to ${acc.name} first.`);
            return false;
          }
        }
        await applyPlan(old.plan);
      }
      // A rate typed for today's money is today's rate everywhere else too
      if (usd && date === getTodayString() && !(recUSD && rate === rec.fxRate) && rate !== rateFor("USD")) await saveRate("USD", rate);
      await writeMoney({ refType: "money-in", date, category: "Cash Inflow", description: `Money in: ${source}${method ? ` (${method})` : ""}${fv("notes") ? ` - ${fv("notes")}` : ""}`, amount, method, notes: fv("notes") || source, inflow: true, time: old && old.line.date === date ? old.line.time : undefined, ...(usd ? { rate, fxAmount: typed } : {}) });
      await reloadState();
      const shown = formatMoney(typed, usd ? "USD" : "PHP");
      showToast(rec ? `Saved changes (${shown}${method ? ` into ${method}` : ""}).` : `Added ${shown}${method ? ` to ${method}` : ""}.`, "success");
      return true;
    },
  });
  if (rec) primeEditCredit(creditsForLine(rec.id));
}

// USD / PHP switch: picks a wallet that holds that currency
function switchMoneyInCurrency(cur) {
  if (currencyOf(findWallet(fv("method"))) === cur && fv("method")) return;
  const acc = (appState.accounts || []).find((a) => currencyOf(a) === cur);
  if (!acc) return;
  setWalletPick("method", acc.name);
  formChanged();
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
    tone: "tone-pig",
    band: "band-sun",
    hero: F.hero("amount", p ? p.amount : "", { label: "Price paid", autofocus: !p }),
    body: `
      ${F.picks("category", cat, PIGGERY_CATS, { label: "What did you buy?" })}
      <div id="pg-feed-box">
        ${formulas.length ? F.picks("formula", p && p.category === "Feeds (Lawog)" ? p.item : formulas[0], formulas.map((f) => [f, f]), { label: "Feed", wrap: false }) : ""}
        ${F.text("newFormula", "", { label: formulas.length ? "Or a new feed" : "Feed name", placeholder: "e.g. Grower Pellets" })}
      </div>
      <div id="pg-item-box">${F.text("item", p && p.category !== "Feeds (Lawog)" ? p.item : "", { label: "Item", placeholder: "e.g. Iron injection" })}</div>
      <div class="sack">
        ${F.number("kg", p ? p.weightKg || "" : "", { label: "Weight", suffix: "kg" })}
        <p id="pg-perkg" class="sack-rate"></p>
      </div>
      ${F.wallet("method", p ? p.method || "" : lastWalletFor("piggery"))}
      ${F.more(F.date("date", p ? p.date : getTodayString()) + F.note("notes", p ? p.notes : ""), { open: !!p })}`,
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
    tone: "tone-pig",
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
    tone: "tone-pig",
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
    tone: "tone-pig",
    band: "band-sun",
    body: `
      <div class="grid grid-cols-3 gap-2">
        ${[["Bought", `${bought.toFixed(1)} kg`], ["Eaten", `${eaten.toFixed(1)} kg`], ["Left", `${Math.max(0, bought - eaten).toFixed(1)} kg`]].map(([l, v]) => `<div class="rounded-2xl bg-well px-3 py-3"><p class="text-[12px] text-slate-500">${l}</p><p class="font-display text-[17px] font-bold tabular">${v}</p></div>`).join("")}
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
const WALLET_TYPES = [["Physical Wallet", "Cash", "banknote"], ["E-Wallet", "E-wallet", "smartphone"], ["Bank Account", "Bank", "landmark"], ["Emergency Stash", "Savings jar", "jar"], ["Wise", "Wise", "globe"]];
const WALLET_TABLES = ["expense_ledger", "groceries", "recurring_bills", "transport_expenses", "personal_expenses", "piggery_expenses"];

// A Wise account is one wallet per currency, tied together by its group name
function walletGroup(name) {
  return (appState.accounts || []).filter((a) => a.group && a.group === name);
}

async function renameWallet(acc, name) {
  for (const t of WALLET_TABLES) await localDb.from(t).update({ payment_method: name }).eq("payment_method", acc.name);
  await localDb.from("cash_transactions").update({ account_name: name }).eq("account_name", acc.name);
}

function openWalletForm(id, { wise: toWise = false } = {}) {
  const a = id ? (appState.accounts || []).find((x) => String(x.id) === String(id)) : null;
  if (a && a.group) return openWiseForm(a.group);
  openForm({
    kind: "wallet",
    title: a ? `Edit ${a.name}` : "New wallet",
    subtitle: "Cash, e-wallet, bank, savings or Wise",
    iconName: "wallet",
    tone: "tone-pri",
    band: "band-forest",
    hero: `<div data-w-block="plain">${F.hero("balance", a ? a.balance : "", { label: a ? "Balance right now" : "Starting balance", note: a ? "change only to correct it" : "" })}</div>`,
    body: `
      ${F.picks("type", toWise ? "Wise" : a ? a.type : "Physical Wallet", WALLET_TYPES, { label: "Type" })}
      ${F.text("name", a ? a.name : "", { label: "Name", placeholder: "e.g. Cash on hand, BPI Savings", autofocus: !a })}
      <div data-w-block="wise" class="space-y-4 hidden">${wiseFields(null, a)}${a ? `<p class="f-info">${icon("info", "w-4 h-4 shrink-0")}<span>${esc(a.name)} has ${formatPHP(a.balance)} now. If part of that was dollars, type the dollars and lower the pesos. Past records stay as they are.</span></p>` : ""}</div>`,
    submitLabel: a ? "Save wallet" : "Add wallet",
    onChange() {
      const wise = fv("type") === "Wise";
      document.querySelectorAll("#form-el [data-w-block]").forEach((b) => b.classList.toggle("hidden", (b.dataset.wBlock === "wise") !== wise));
      const name = document.querySelector('#form-el [data-f="name"]');
      if (name) name.placeholder = wise ? "Wise" : "e.g. Cash on hand, BPI Savings";
      FORM.amountFor = () => 0;
      if (wise) wisePreview();
    },
    async onSubmit() {
      if (fv("type") === "Wise") return saveWise(null, a);
      const name = fv("name");
      if (!need(name, "Give the wallet a name.")) return false;
      const clash = (appState.accounts || []).find((x) => x.name.trim().toLowerCase() === name.toLowerCase() && (!a || String(x.id) !== String(a.id)));
      if (!need(!clash, `You already have a wallet called ${clash?.name}.`)) return false;
      const row = { name, type: fv("type"), balance: fnum("balance") };
      if (a) {
        await localDb.from("accounts").update(row).eq("id", a.id);
        if (a.name !== name) await renameWallet(a, name);
      } else await localDb.from("accounts").insert([{ user_id: currentUser.id, ...row }]);
      await reloadState();
      showToast(a ? `Saved ${name}.` : `Added ${name}.`, "success");
      return true;
    },
  });
}

function wiseFields(usd, php) {
  return `
    ${F.row(F.money("usd", usd ? usd.balance : "", { label: "US dollars in it", currency: "USD" }), F.money("php", php ? php.balance : "", { label: "Pesos in it" }))}
    ${F.money("rate", rateFor("USD") || "", { label: "One dollar in pesos today", note: "you can change it anytime" })}
    <div class="sumbox"><div class="sum-row is-total"><span>All together, in pesos</span><b id="wise-total">₱0.00</b></div></div>`;
}
function wisePreview() {
  const el = document.getElementById("wise-total");
  if (el) el.textContent = formatPHP(round2(fnum("usd") * fnum("rate")) + fnum("php"));
}

function openWiseForm(group) {
  const rows = walletGroup(group);
  const usd = rows.find((r) => currencyOf(r) === "USD");
  const php = rows.find((r) => currencyOf(r) === "PHP");
  openForm({
    kind: "wise",
    title: `Edit ${group}`,
    subtitle: "Change a balance only to correct it",
    iconName: "globe",
    tone: "tone-pri",
    band: "band-forest",
    body: `${F.text("name", group, { label: "Name" })}${wiseFields(usd, php)}`,
    submitLabel: "Save wallet",
    onChange: wisePreview,
    onSubmit: () => saveWise(group),
  });
}

/** `from` is a plain peso wallet being turned into a Wise one: it becomes the pesos side. */
async function saveWise(group, from = null) {
  const name = fv("name") || "Wise";
  const rate = fnum("rate");
  const names = { USD: `${name} dollars`, PHP: `${name} pesos` };
  const mine = group ? walletGroup(group) : from ? [from] : [];
  if (!need(rate > 0, "Type today's rate: how many pesos one dollar is.")) return false;
  const clash = (appState.accounts || []).find((x) => !mine.includes(x) && [name, names.USD, names.PHP].some((n) => n.toLowerCase() === x.name.trim().toLowerCase() || n.toLowerCase() === x.group.toLowerCase()));
  if (!need(!clash, `You already have a wallet called ${clash?.group || clash?.name}.`)) return false;
  for (const [cur, field] of [["USD", "usd"], ["PHP", "php"]]) {
    const row = { name: names[cur], type: "Wise", currency: cur, wallet_group: name, balance: fnum(field) };
    const acc = mine.find((x) => currencyOf(x) === cur);
    if (acc) {
      await localDb.from("accounts").update(row).eq("id", acc.id);
      if (acc.name !== row.name) await renameWallet(acc, row.name);
    } else await localDb.from("accounts").insert([{ user_id: currentUser.id, ...row }]);
  }
  if (rate !== rateFor("USD")) await saveRate("USD", rate);
  await reloadState();
  showToast(group ? `Saved ${name}.` : from ? `${name} now holds dollars and pesos.` : `Added ${name}.`, "success");
  return true;
}

// ---------- today's dollar rate ----------
function openRateForm() {
  const last = (appState.fxRates || {}).USD || {};
  const usd = sumBy((appState.accounts || []).filter((a) => currencyOf(a) === "USD"), (a) => a.balance);
  const others = sumBy((appState.accounts || []).filter((a) => currencyOf(a) !== "USD"), (a) => walletInPHP(a));
  openForm({
    kind: "rate",
    title: "Dollar rate",
    subtitle: last.rate ? `Last typed ${dayLabel(last.date).toLowerCase()}: ${rateText(last.rate)}` : "How many pesos one dollar is",
    iconName: "dollar",
    tone: "tone-pri",
    band: "band-forest",
    hero: F.hero("rate", last.rate || "", { label: "1 US dollar is", autofocus: true, after: `<span id="rate-move" class="tag hidden"></span>` }),
    body: `
      <div class="sumbox">
        <div class="sum-row"><span>Your ${formatMoney(usd, "USD")}</span><b id="rate-usd"></b></div>
        <div class="sum-row"><span>Change from before</span><b id="rate-diff"></b></div>
        <div class="sum-row is-total"><span>All wallets</span><b id="rate-all"></b></div>
      </div>
      <p class="f-info">${icon("info", "w-4 h-4 shrink-0")}<span>This changes today's totals only. Past records keep the rate they were saved with.</span></p>`,
    submitLabel: "Use this rate",
    onChange() {
      const r = fnum("rate");
      const now = round2(usd * r);
      const diff = last.rate && r ? now - round2(usd * last.rate) : 0;
      document.getElementById("rate-usd").textContent = formatPHP(now);
      const d = document.getElementById("rate-diff");
      d.textContent = `${diff > 0 ? "+" : ""}${formatMoney(diff)}`;
      d.className = diff > 0.004 ? "is-good" : diff < -0.004 ? "is-bad" : "";
      document.getElementById("rate-all").textContent = formatPHP(now + others);
      const tag = document.getElementById("rate-move");
      const step = last.rate && r ? round2(r - last.rate) : 0;
      tag.className = `tag ${step > 0 ? "tag-ok" : "tag-bad"} ${step ? "" : "hidden"}`;
      tag.textContent = `${step > 0 ? "Up" : "Down"} ₱${Math.abs(step).toFixed(2)}`;
      document.getElementById("form-submit").textContent = r > 0 ? `Use ${rateText(r)}` : "Use this rate";
    },
    async onSubmit() {
      const r = fnum("rate");
      if (!need(r > 0, "Type how many pesos one dollar is.")) return false;
      await saveRate("USD", r);
      await reloadState();
      showToast(`One dollar is now ${rateText(r)}.`, "success");
      return true;
    },
  });
}

// ---------- move money, with a fee and a currency change when needed ----------
function openTransferForm(opts) {
  const { fromName, toName } = opts && typeof opts === "object" ? opts : {};
  const accounts = appState.accounts || [];
  if (accounts.length < 2) {
    showErrorPrompt("Add another wallet first", "Transfers move money between two wallets. Add a second wallet, then try again.");
    return;
  }
  const from0 = findWallet(fromName) || accounts.find((a) => a.name !== toName);
  const to0 = findWallet(toName) || accounts.find((a) => a.id !== from0.id && currencyOf(a) === currencyOf(from0)) || accounts.find((a) => a.id !== from0.id);
  const read = () => {
    const from = findWallet(fv("from"));
    const to = findWallet(fv("to"));
    return { from, to, amount: fnum("amount"), fee: fnum("fee"), onTop: fv("feeMode") === "top", received: FORM && FORM.typedReceived ? fnum("received") : 0 };
  };
  openForm({
    kind: "transfer",
    title: "Move money",
    subtitle: "Between two of your wallets",
    iconName: "arrow-left-right",
    tone: "tone-pri",
    band: "band-forest",
    hero: F.hero("amount", "", { label: "Amount", autofocus: true }),
    body: `
      <div class="move-pair">
        ${F.wallet("from", from0.name, { label: "From", required: true, summary: false })}
        <button type="button" class="move-swap" onclick="swapTransfer()" aria-label="Swap From and To">${icon("arrow-up-down", "w-5 h-5")}</button>
        ${F.wallet("to", to0.name, { label: "To", required: true, inflow: true, summary: false })}
      </div>
      <div class="f-row">
        ${F.money("fee", "", { label: "Transfer fee", note: "if any" })}
        <div id="tr-received-box" class="hidden">${F.money("received", "", { label: "Received", note: "if you know it" })}</div>
      </div>
      <div id="tr-mode-box" class="hidden">${F.picks("feeMode", "inside", [["inside", "Taken from amount"], ["top", "Added on top"]], { label: "How is the fee charged?", size: "is-seg" })}</div>
      <div class="sumbox" id="tr-sum" aria-live="polite"></div>
      ${F.more(F.date("date", getTodayString()) + F.text("notes", "", { label: "Note", note: "optional", placeholder: "e.g. Cash-out for market day" }))}`,
    submitLabel: "Move money",
    onChange() {
      const typing = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.f : "";
      const h = read();
      if (!h.from || !h.to) return;
      const fromCur = currencyOf(h.from);
      const toCur = currencyOf(h.to);
      const cross = fromCur !== toCur;
      const rec = document.querySelector('#form-el [data-f="received"]');
      // Once the received amount is typed it stays; clearing it goes back to today's rate
      if (typing === "received") FORM.typedReceived = !!rec.value.trim();
      if (!cross) FORM.typedReceived = false;
      h.received = FORM.typedReceived ? fnum("received") : 0;
      const t = transferMath(h);
      const same = h.from.id === h.to.id;
      setCurrencySign("amount", fromCur);
      setCurrencySign("fee", fromCur);
      setCurrencySign("received", toCur);
      document.getElementById("tr-received-box").classList.toggle("hidden", !cross);
      document.getElementById("tr-mode-box").classList.toggle("hidden", !(h.fee > 0));
      if (cross && !FORM.typedReceived && typing !== "received") rec.value = t.arrives > 0 ? t.arrives.toFixed(2) : "";
      document.getElementById("form-title").textContent = cross ? (fromCur === "USD" ? "Convert dollars" : "Convert to dollars") : "Move money";
      FORM.walletAmount = (acc, name) => (name === "from" ? t.leaves : t.arrives);
      const row = (l, v, cls = "") => `<div class="sum-row ${cls}"><span>${esc(l)}</span><b>${esc(v)}</b></div>`;
      const m = (v, c) => formatMoney(v, c);
      document.getElementById("tr-sum").innerHTML = same
        ? `<div class="sum-row"><span>Pick two different wallets.</span></div>`
        : row(`Leaves ${h.from.name}`, m(t.leaves, fromCur)) +
          row(!(h.fee > 0) ? "Transfer fee" : `Fee${fromCur !== "PHP" && t.feePHP ? `, counts as ${formatPHP(t.feePHP)} spent` : ", counts as spending"}`, m(t.fee || 0, fromCur)) +
          (cross ? row("Converted", m(t.converted, fromCur)) + row("Rate you get", t.rate ? `${rateText(t.rate)} a dollar` : "—") : "") +
          row(`Arrives in ${h.to.name}`, m(t.arrives, toCur), "is-total") +
          (h.amount > 0 ? row(`${h.to.name} after this`, m(Number(h.to.balance) + t.arrives, toCur)) : "");
      const btn = document.getElementById("form-submit");
      btn.textContent = h.amount > 0 ? `${cross ? "Convert" : "Move"} ${m(t.leaves, fromCur)}` : cross ? "Convert" : "Move money";
    },
    async onSubmit() {
      const h = read();
      if (!need(h.from && h.to && h.from.id !== h.to.id, "Pick two different wallets.") || !need(h.amount > 0, "Enter an amount.")) return false;
      const t = transferMath(h);
      if (!need(h.onTop || h.fee < h.amount, "The fee is as big as the amount, so nothing would arrive.")) return false;
      if (!need(t.arrives > 0, "Type how much was received, or set today's dollar rate in Wallets.")) return false;
      if (!ensureWalletFunds(h.from.name, t.leaves, t.fee > 0 && h.onTop ? "this transfer with its fee" : "this transfer", 0, { native: true, rate: t.rate || 1 })) return false;
      await writeTransfer({ ...h, date: fv("date") || getTodayString(), notes: fv("notes") });
      await reloadState();
      showToast(t.cross ? `Converted ${formatMoney(t.converted, t.fromCur)} to ${formatMoney(t.arrives, t.toCur)}.` : `Moved ${formatMoney(t.arrives, t.toCur)} to ${h.to.name}${t.fee > 0 ? `. Fee ${formatMoney(t.fee, t.fromCur)}` : ""}.`, "success");
      return true;
    },
  });
}

function swapTransfer() {
  const from = fv("from");
  const to = fv("to");
  setWalletPick("from", to);
  setWalletPick("to", from);
  if (FORM) FORM.typedReceived = false;
  formChanged();
}

function openConvertForm() {
  const usd = (appState.accounts || []).find((a) => currencyOf(a) === "USD");
  const php = usd && (walletGroup(usd.group).find((a) => currencyOf(a) === "PHP") || (appState.accounts || []).find((a) => currencyOf(a) === "PHP"));
  openTransferForm(usd && php ? { fromName: usd.name, toName: php.name } : undefined);
}

function openBudgetForm() {
  const ym = getCurrentMonthString();
  const spent = sumBy(monthSpending(ym), (e) => e.amount);
  openForm({
    kind: "budget",
    title: "Monthly budget",
    subtitle: "How much the household plans to spend a month",
    iconName: "gauge",
    tone: "tone-pri",
    band: "band-forest",
    hero: F.hero("amount", appState.monthlyPool || "", { label: "Budget for a month", autofocus: true }),
    body: `
      <div class="f-picks">${[15000, 20000, 25000, 30000, 40000, 50000].map((v) => `<button type="button" class="f-pick" onclick="setF('amount','${v}'); formChanged()">${formatPHP(v).replace(".00", "")}</button>`).join("")}</div>
      <div class="sumbox is-block"><p class="text-[13px] text-slate-500">Spent so far this month</p><p class="font-display text-[20px] font-bold tabular">${formatPHP(spent)}</p><div class="stock-bar mt-2"><span id="budget-bar" style="width:0%"></span></div><p id="budget-note" class="text-[12.5px] text-slate-500 mt-2"></p></div>`,
    submitLabel: "Save budget",
    onChange() {
      const b = fnum("amount");
      const pct = b > 0 ? Math.min(100, (spent / b) * 100) : 0;
      const bar = document.getElementById("budget-bar");
      if (bar) {
        bar.style.width = `${pct}%`;
        bar.style.background = spent > b && b > 0 ? "var(--bad)" : "var(--pri)";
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
