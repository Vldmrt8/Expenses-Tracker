// ==========================================
// RECEIPT SCAN: photo -> Google Gemini -> a draft grocery run.
// Nothing is saved until you check the draft and tap Save.
// The API key is saved once per device: in this browser's localStorage
// (and, in the iPhone app, also in the app's own files, which iOS doesn't
// clear). It never ends up in a backup file. Only the photo is sent to Google.
// ==========================================

const GEMINI_KEY_STORE = "homeops.geminiKey";
const GEMINI_KEY_DEVICE = "device_scan_key"; // iPhone app file name
const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const SCAN_TIMEOUT_MS = 60000;

let SCAN = null; // { id, controller, image }
let LAST_SCAN_IMAGE = null; // kept so "Try again" can resend the same photo

function getGeminiKey() {
  try {
    return localStorage.getItem(GEMINI_KEY_STORE) || "";
  } catch (_) {
    return "";
  }
}

function setGeminiKey(key) {
  try {
    if (key) localStorage.setItem(GEMINI_KEY_STORE, key);
    else localStorage.removeItem(GEMINI_KEY_STORE);
  } catch (_) {}
  if (typeof localDb !== "undefined" && localDb.native) localDb.keepDeviceValue(GEMINI_KEY_DEVICE, key || "").catch(() => {});
}

// iPhone app: if the web view's storage was cleared, bring the key back from the app's files
async function restoreGeminiKey() {
  if (getGeminiKey() || typeof localDb === "undefined" || !localDb.native) return;
  const key = await localDb.readDeviceValue(GEMINI_KEY_DEVICE);
  if (key && typeof key === "string") {
    try {
      localStorage.setItem(GEMINI_KEY_STORE, key);
    } catch (_) {}
  }
}

// ---------- entry points ----------
// Stays synchronous so the photo picker opens straight from the tap (the key
// was already brought back at startup, see restoreGeminiKey).
function startReceiptScan() {
  if (!getGeminiKey()) {
    openScanSettings({ thenScan: true });
    return;
  }
  pickReceiptPhoto();
}

function pickReceiptPhoto() {
  const input = document.getElementById("receipt-photo-input");
  if (!input) return;
  input.value = "";
  input.click();
}

async function handleReceiptPhoto(input) {
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  if (!navigator.onLine) {
    showToast("Scanning needs the internet. You can still type the receipt in.", "danger");
    return;
  }
  let image;
  try {
    image = await shrinkPhoto(file);
  } catch (err) {
    console.error(err);
    showToast("Couldn't open that photo. Try taking it again.", "danger");
    return;
  }
  runReceiptScan(image);
}

// Phones take huge photos. 2000px on the long side keeps small receipt
// print readable while keeping the upload to a few hundred KB.
async function shrinkPhoto(file, maxSide = 2000) {
  const src = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Unreadable image"));
      i.src = src;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const url = canvas.toDataURL("image/jpeg", 0.85);
    return { url, data: url.slice(url.indexOf(",") + 1), mime: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(src);
  }
}

// ---------- the scan ----------
function runReceiptScan(image) {
  const id = Date.now();
  const controller = new AbortController();
  SCAN = { id, controller, image };
  openForm({
    kind: "scan",
    title: "Reading your receipt",
    subtitle: "This usually takes a few seconds",
    iconName: "scan-line",
    tone: "bg-mint-100 text-mint-700",
    band: "band-mint",
    body: `
      <div class="scan-stage is-reading"><img src="${image.url}" alt="Your receipt photo" /><span class="scan-beam" aria-hidden="true"></span></div>
      <p class="scan-status" role="status"><span class="scan-spinner" aria-hidden="true"></span>Reading the items and prices…</p>`,
    submitLabel: "Type it in instead",
    onSubmit() {
      controller.abort();
      SCAN = null;
      setTimeout(() => openGroceryRunForm({ photoUrl: image.url }), 0);
      return true;
    },
    onClose() {
      controller.abort();
      if (SCAN && SCAN.id === id) SCAN = null;
    },
  });

  const timer = setTimeout(() => controller.abort("timeout"), SCAN_TIMEOUT_MS);
  scanReceipt(image, getGeminiKey(), controller.signal)
    .then((result) => {
      if (!SCAN || SCAN.id !== id || controller.signal.aborted) return; // closed or replaced meanwhile
      SCAN = null;
      openGroceryRunForm(draftFromScan(result, image));
    })
    .catch((err) => {
      if (!SCAN || SCAN.id !== id) return;
      if (err && err.name === "AbortError" && controller.signal.reason !== "timeout") return;
      console.error(err);
      showScanError(image, controller.signal.reason === "timeout" ? scanFailure("timeout") : err);
    })
    .finally(() => clearTimeout(timer));
}

function showScanError(image, err) {
  const e = err && err.kind ? err : scanFailure("unknown", err && err.message);
  SCAN = null;
  LAST_SCAN_IMAGE = image;
  openForm({
    kind: "scan",
    title: "Couldn't read the receipt",
    subtitle: "",
    iconName: "scan-line",
    tone: "bg-sun-100 text-sun-700",
    band: "band-mint",
    body: `
      <div class="scan-stage"><img src="${image.url}" alt="Your receipt photo" /></div>
      <div class="scan-note is-warn" role="alert">${icon("triangle-alert", "w-4 h-4 shrink-0 mt-0.5 text-sun-600")}<p>${esc(e.message)}</p></div>
      <div class="grid gap-2.5">
        ${e.kind === "key" || e.kind === "blocked" ? `<button type="button" class="btn-secondary w-full" onclick="openScanSettings({ thenScan: true, retry: true })">${icon("key-round", "w-4 h-4")}<span>Change the API key</span></button>` : ""}
        ${e.retry ? `<button type="button" class="btn-secondary w-full" onclick="retryReceiptScan()">${icon("rotate-ccw", "w-4 h-4")}<span>Try again</span></button>` : ""}
        <button type="button" class="btn-secondary w-full" onclick="pickReceiptPhoto()">${icon("camera", "w-4 h-4")}<span>Use a different photo</span></button>
      </div>`,
    submitLabel: "Type it in instead",
    onSubmit() {
      setTimeout(() => openGroceryRunForm({ photoUrl: image.url }), 0);
      return true;
    },
  });
}

function retryReceiptScan() {
  if (LAST_SCAN_IMAGE) runReceiptScan(LAST_SCAN_IMAGE);
}

function scanFailure(kind, detail = "") {
  const messages = {
    offline: "Couldn't reach Gemini. Check your internet connection and try again.",
    timeout: "Gemini took too long to answer. Try again, or type the receipt in.",
    key: "Gemini didn't accept the API key. Check that you copied all of it, or make a new one in Google AI Studio.",
    blocked: "Google has blocked this API key, usually because it was shared somewhere public. Make a new key in Google AI Studio.",
    limit: "You've reached Gemini's free limit for now. Wait a minute and try again, or type the receipt in.",
    busy: "Gemini is busy right now. Try again in a moment.",
    unknown: `Something went wrong while reading the photo${detail ? ` (${detail})` : ""}.`,
  };
  return { kind, message: messages[kind] || messages.unknown, retry: !["key", "blocked"].includes(kind) };
}

function receiptPrompt() {
  const known = [...new Set((appState.groceries || []).map((g) => (g.name || "").trim()).filter(Boolean))].slice(0, 200);
  return `You read store receipts from the Philippines for a household expense tracker. Read the photo and fill in the JSON.

- is_receipt: false if the photo is not a receipt.
- store: the store or market name as printed, kept short (e.g. "Puregold Jr"), or null.
- date: the purchase date as YYYY-MM-DD, or null if you can't read it. Today is ${getTodayString()}; receipts are usually recent.
- items: one entry per product bought, in the order printed.
  - name: a readable product name. Expand short forms ("BRWN SGR 1KG" becomes "Brown sugar 1kg") and keep the size or weight.${known.length ? " If the product is clearly one of the household's known items listed below, use that exact name." : ""}
  - qty: how many units were bought; 1 if not shown or if sold by weight.
  - amount: the line total in pesos for that product (quantity times unit price, after any discount printed for that line). Not the unit price.
  - category: the closest match from the allowed list.
  - unsure: true if you had to guess any part of the name or the amount.
- Skip lines that are not products: subtotal, VAT, VATable, VAT-exempt, service charge, total, amount due, cash, change, card, points, and discounts that apply to the whole receipt.
- total: the final amount due printed on the receipt, or null.
- readability: how legible the photo was overall.

Never invent products you can't see. If a line is partly unreadable, give your best reading and set unsure to true.${known.length ? `\n\nKnown items: ${known.join("; ")}` : ""}`;
}

function receiptSchema() {
  return {
    type: "object",
    properties: {
      is_receipt: { type: "boolean" },
      store: { type: ["string", "null"] },
      date: { type: ["string", "null"] },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            qty: { type: "integer", minimum: 1 },
            amount: { type: "number", minimum: 0 },
            category: { type: "string", enum: standardCategories },
            unsure: { type: "boolean" },
          },
          required: ["name", "qty", "amount", "category", "unsure"],
          additionalProperties: false,
        },
      },
      total: { type: ["number", "null"] },
      readability: { type: "string", enum: ["clear", "some parts unclear", "hard to read"] },
    },
    required: ["is_receipt", "store", "date", "items", "total", "readability"],
    additionalProperties: false,
  };
}

async function scanReceipt(image, key, signal) {
  const body = JSON.stringify({
    model: GEMINI_MODEL,
    input: [
      { type: "text", text: receiptPrompt() },
      { type: "image", data: image.data, mime_type: image.mime },
    ],
    store: false,
    response_format: { type: "text", mime_type: "application/json", schema: receiptSchema() },
    generation_config: { thinking_level: "minimal" },
  });

  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(GEMINI_URL, {
        method: "POST",
        // No Api-Revision header: browsers can't send it (Google's CORS rules reject it)
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body,
        signal,
      });
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      throw scanFailure("offline");
    }
    const json = await res.json().catch(() => null);
    if (res.ok) return parseScanResponse(json);

    // One quiet retry when Google is briefly overloaded
    if ((res.status === 503 || res.status === 500) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 2000));
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      continue;
    }
    // Errors arrive as {error} or as [{error}]
    const error = (Array.isArray(json) ? json[0] && json[0].error : json && json.error) || {};
    const msg = error.message || "";
    const reason = ((error.details || []).find((d) => d && d.reason) || {}).reason || "";
    if (res.status === 401 || reason === "API_KEY_INVALID" || /api key not valid/i.test(msg)) throw scanFailure("key");
    if (res.status === 403) throw scanFailure("blocked");
    if (res.status === 429) throw scanFailure("limit");
    if (res.status >= 500) throw scanFailure("busy");
    throw scanFailure("unknown", msg || `HTTP ${res.status}`);
  }
}

// The answer text sits in the "model_output" step; "thought" steps are skipped.
// Older API revisions put it in "outputs", so both are read.
function parseScanResponse(json) {
  let text = "";
  for (const step of (json && json.steps) || []) {
    if (step.type !== "model_output") continue;
    for (const part of step.content || []) if (part.type === "text" && part.text) text += part.text;
  }
  if (!text) for (const part of (json && json.outputs) || []) if (part && part.type === "text" && part.text) text += part.text;
  if (!text && json && typeof json.output_text === "string") text = json.output_text;
  const cutOff = json && json.status === "incomplete";
  if (!text) {
    if (json && json.status === "failed") throw scanFailure("unknown", "Gemini couldn't process the photo");
    return { items: [], cutOff, unreadable: true };
  }
  try {
    return { ...JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")), cutOff };
  } catch (_) {
    return { items: [], cutOff: true, unreadable: true };
  }
}

// ---------- turning the answer into a draft ----------
function cleanScanDate(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = parseLocalDate(value);
  if (isNaN(d)) return null;
  const days = Math.round((parseLocalDate(getTodayString()) - d) / 86400000);
  return days >= 0 && days <= 366 ? value : null; // not in the future, not over a year old
}

function draftFromScan(r, image) {
  const items = (Array.isArray(r.items) ? r.items : [])
    .filter((i) => i && (String(i.name || "").trim() || Number(i.amount) > 0))
    .map((i) => {
      const amount = Number(i.amount);
      return {
        name: String(i.name || "").trim().slice(0, 80),
        amount: amount > 0 ? (Math.round(amount * 100) / 100).toFixed(2) : "",
        qty: Math.max(1, Math.round(Number(i.qty)) || 1),
        category: standardCategories.includes(i.category) ? i.category : "Others",
        unsure: !!i.unsure || !(amount > 0) || !String(i.name || "").trim(),
      };
    });
  const date = cleanScanDate(r.date);
  const total = Number(r.total) > 0 ? Math.round(Number(r.total) * 100) / 100 : null;

  const warnings = [];
  if (r.is_receipt === false) warnings.push("This doesn't look like a receipt.");
  if (!items.length) warnings.push(r.unreadable ? "Gemini couldn't make out the items. Type them in using the photo below." : "No items were found. Type them in using the photo below.");
  else if (r.cutOff) warnings.push("The answer was cut short, so some items at the bottom may be missing.");
  if (items.length && r.readability === "hard to read") warnings.push("The photo was hard to read, so double-check every line.");
  const unsure = items.filter((i) => i.unsure).length;
  if (unsure) warnings.push(`${unsure} line${unsure === 1 ? " was" : "s were"} hard to read and ${unsure === 1 ? "is" : "are"} marked below.`);
  if (items.length && !date) warnings.push(r.date ? "The date didn't look right, so today is used." : "No date found, so today is used.");

  return {
    title: String(r.store || "").trim().slice(0, 60),
    date,
    items,
    receiptTotal: total,
    warnings,
    photoUrl: image.url,
    scanned: true,
  };
}

// Live check of the draft against the total printed on the receipt
function scanTotalCheck(currentTotal, receiptTotal) {
  const el = document.getElementById("scan-check");
  if (!el || !receiptTotal) return;
  const diff = Math.round((currentTotal - receiptTotal) * 100) / 100;
  const ok = Math.abs(diff) < 0.01;
  el.className = `scan-check ${ok ? "is-ok" : "is-warn"}`;
  el.innerHTML = ok
    ? `${icon("circle-check", "w-4 h-4 shrink-0")}<span>Matches the receipt total of ${formatPHP(receiptTotal)}</span>`
    : `${icon("triangle-alert", "w-4 h-4 shrink-0")}<span>${formatPHP(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than the receipt total of ${formatPHP(receiptTotal)}</span>`;
  if (typeof lucide !== "undefined") lucide.createIcons();
}

// ---------- settings ----------
function openScanSettings({ thenScan = false, retry = false } = {}) {
  const next = () => {
    if (retry && LAST_SCAN_IMAGE) setTimeout(retryReceiptScan, 0); // after this form closes
    else pickReceiptPhoto(); // still inside the tap, so the camera may open
  };
  const has = !!getGeminiKey();
  openForm({
    kind: "scan-settings",
    title: "Receipt scanning",
    subtitle: "Read receipt photos with Google Gemini",
    iconName: "scan-line",
    tone: "bg-mint-100 text-mint-700",
    band: "band-mint",
    body: `
      <p class="text-[13.5px] text-slate-600 leading-relaxed">Take a photo of a receipt and HomeOps fills in a grocery run for you to check. Only the photo is sent to Google to be read. Your records stay on this device.</p>
      ${has ? "" : `<ol class="scan-steps">
        <li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> and sign in with a Google account.</li>
        <li>Tap <b>Create API key</b>, then copy the key.</li>
        <li>Paste it below. It's free; no card needed.</li>
      </ol>`}
      <label class="f-field">${F.label("Gemini API key", has ? "saved on this device" : "")}<input class="f-input" type="password" data-f="key" placeholder="${has ? "Paste a new key to replace it" : "Paste your key"}" autocomplete="off" autocapitalize="off" spellcheck="false" /></label>
      <p class="scan-fine">On Gemini's free plan, Google may use the photos you send to improve its products, so avoid scanning receipts that show card numbers or other private details. The key is kept in this browser only and is never put in backups. Don't share it with anyone.</p>
      ${has ? `<button type="button" class="btn-danger-soft w-full" onclick="removeGeminiKey()">${icon("trash-2", "w-4 h-4")}<span>Remove the saved key</span></button>` : ""}`,
    submitLabel: thenScan ? "Save and scan a receipt" : "Save key",
    onSubmit() {
      const key = fv("key").replace(/\s+/g, "").replace(/^["'`]+|["'`]+$/g, ""); // drop stray spaces or quotes from copying
      if (!key && has) {
        if (thenScan) next();
        return true;
      }
      if (!need(key, "Paste your Gemini API key first.")) return false;
      // No format check: Google's key formats change. A wrong key gets a clear message on the first scan.
      if (!need(key.length >= 10, "That looks too short to be an API key. Copy it again from Google AI Studio.")) return false;
      setGeminiKey(key);
      showToast("API key saved on this device.", "success");
      if (thenScan) next();
      return true;
    },
  });
}

function removeGeminiKey() {
  setGeminiKey("");
  closeForm();
  showToast("API key removed. Scanning is off until you add one.", "success");
}
