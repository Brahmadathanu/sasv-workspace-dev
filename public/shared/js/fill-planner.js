/***************************************************************************
 * fill-planner.js — Fill Planner client (shared Electron + PWA module)
 *
 * One structured request to public.calc_fill_plan; the server response is
 * the sole source of every quantity shown, copied or explained. This file
 * holds no allocation, scoring, bulk-deduction or fallback logic.
 ***************************************************************************/
import { supabase } from "./supabaseClient.js";
import { Platform } from "./platform.js";
import {
  mountModuleHome,
  enhanceSearchableSelect,
  syncSearchableSelect,
} from "./sasv-module-chrome.js";
import {
  MODULE_TARGET,
  REGIONS,
  LIMITS,
  buildRequest,
  buildPlan,
  classifyRpcError,
  classifyWarnings,
  planText,
  workingsSections,
  workingsText,
  rowStatus,
  fmtMos,
  label,
  STATUS_LABEL,
  REVIEW_MOS,
  PlanShapeError,
  safeText,
  compareDecimal,
} from "./fill-planner-core.js?v=20261215-fp1";

const $ = (id) => document.getElementById(id);
const CALC_TIMEOUT_MS = 60000;
const ACCESS_RECHECK_MS = 30000;

/* ───────────── tiny safe DOM builder (never injects HTML) ───────────── */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/* ───────────── elements ───────────── */
const elProd = $("fp-product");
const elBulk = $("fp-bulk");
const elUom = $("fp-uom");
const elBulkErr = $("fp-bulk-err");
const elRun = $("fp-run");
const elReset = $("fp-reset");
const elMsg = $("msg");
const elMain = $("fp-main");
const elPage = $("fp-page");
const elMask = $("fp-mask");
const elAccess = $("fp-access");
const elAccessText = $("fp-access-text");
const elAccessActions = $("fp-access-actions");
const elAccessRetry = $("fp-access-retry");
const elSetup = $("fp-setup");
const elActions = $("fp-actions");
const elSkuList = $("fp-sku-list");
const elExclCount = $("fp-excl-count");
const elExclClear = $("fp-excl-clear");
const elExclMsg = $("fp-excl-msg");
const elUrgentLines = $("fp-urgent-lines");
const elUrgentMsg = $("fp-urgent-msg");
const elUrgentNote = $("fp-urgent-note");
const elResult = $("fp-result");
const elPlanHeading = $("fp-h-plan");
const elStatus = $("fp-status");
const elStale = $("fp-stale");
const elRecon = $("fp-recon");
const elNotes = $("fp-notes");
const elHead = $("fp-head");
const elBody = $("fp-body");
const elSubtotals = $("fp-subtotals");
const elCopyPlan = $("fp-copy-plan");
const elCopyState = $("fp-copy-state");
const elWorkWrap = $("fp-workings-wrap");
const elWorkings = $("fp-workings");
const elWorkBody = $("fp-workings-body");
const elWorkCopy = $("fp-workings-copy");
const elWorkState = $("fp-workings-state");
const elAsOf = $("fp-asof");

mountModuleHome($("homeBtn"));
$("homeBtn")?.addEventListener("click", () => Platform.goHome());

/* ───────────── state ───────────── */
const state = {
  userId: null,
  access: "checking", // checking | ok | denied | nosession | error | expired
  lastAccessCheck: 0,
  products: new Map(), // id -> { name, uom }
  productId: "",
  skus: [], // [{ id, label }]
  excluded: new Set(),
  urgent: [], // [{ key, skuId, region, units }]
  lineKey: 0,
  epoch: 0, // bumped whenever a result could belong to a different context
  seq: 0,
  active: null, // token of the in-flight calculation
  busy: false,
  loadSeq: 0,
  result: null, // { plan, request, text, workings, workingsText, stale }
};

/* ───────────── access guard (module:fill-planner) ───────────── */

async function readPermission(uid) {
  // Canonical module permission. Strict: only an explicit true grants.
  const r = await supabase.rpc("app_has_permission", {
    p_target: MODULE_TARGET,
    p_mode: "view",
  });
  if (!r.error && typeof r.data === "boolean") return r.data;
  if (!r.error && r.data && typeof r.data === "object" && typeof r.data.allowed === "boolean")
    return r.data.allowed;
  const g = await supabase.rpc("get_user_permissions", { p_user_id: uid });
  if (!g.error && Array.isArray(g.data)) {
    const hit = g.data.find((p) => p?.target === MODULE_TARGET);
    return hit ? hit.can_view === true : false;
  }
  throw new Error("permission check unavailable");
}

function showAccess(kind, text, { retry = false } = {}) {
  state.access = kind;
  elMain.hidden = true;
  elAccess.hidden = false;
  elAccess.dataset.state = kind;
  elAccessText.textContent = text;
  elAccessActions.hidden = kind === "checking";
  elAccessRetry.hidden = !retry;
}

async function checkAccess({ silent = false } = {}) {
  if (!silent) showAccess("checking", "Checking access…");
  let session = null;
  try {
    const { data } = await supabase.auth.getSession();
    session = data?.session ?? null;
  } catch {
    session = null;
  }
  if (!session?.user?.id) {
    clearAll("nosession");
    showAccess("nosession", "You are not signed in. Go back to Home to sign in.");
    return false;
  }
  const changedUser = state.userId && state.userId !== session.user.id;
  if (changedUser) clearAll("user-changed");
  state.userId = session.user.id;
  let allowed;
  try {
    allowed = await readPermission(session.user.id);
  } catch {
    // Fail closed: if the grant cannot be confirmed, nothing is shown.
    clearAll("access-error");
    showAccess("error", "Access could not be confirmed. Nothing is shown until it is.", { retry: true });
    return false;
  }
  state.lastAccessCheck = Date.now();
  if (!allowed) {
    clearAll("denied");
    showAccess("denied", "You do not have access to Fill Planner. Ask an administrator to grant the Fill Planner module, or go back to Home.");
    return false;
  }
  state.access = "ok";
  elAccess.hidden = true;
  elMain.hidden = false;
  return true;
}

/* ───────────── calculation mask + busy handling ───────────── */

function setBusy(on) {
  state.busy = on;
  elMask.hidden = !on;
  elPage.toggleAttribute("inert", on);
  elPage.setAttribute("aria-busy", on ? "true" : "false");
  document.body.classList.toggle("fp-busy", on);
  elRun.disabled = on || !state.productId;
}

function nextPaint() {
  return new Promise((resolve) => {
    let done = false;
    const fin = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(fin));
    setTimeout(fin, 80); // background tabs do not run animation frames
  });
}

/* ───────────── reset / clear ───────────── */

function clearResult() {
  state.result = null;
  elResult.hidden = true;
  elWorkWrap.hidden = true;
  elWorkings.open = false;
  elRecon.replaceChildren();
  elNotes.replaceChildren();
  elHead.replaceChildren();
  elBody.replaceChildren();
  elSubtotals.replaceChildren();
  elWorkBody.replaceChildren();
  elStale.hidden = true;
  elResult.classList.remove("is-stale");
  elCopyPlan.disabled = true;
  elWorkCopy.disabled = true;
  elCopyState.textContent = "";
  elWorkState.textContent = "";
  elAsOf.hidden = true;
  elAsOf.textContent = "";
}

/** Invalidate everything that could belong to a previous product, user or request. */
function clearAll() {
  state.epoch++;
  state.active = null;
  if (state.busy) setBusy(false);
  clearResult();
  elMsg.textContent = "";
}

function resetOptions() {
  state.excluded.clear();
  state.urgent = [];
  renderSkus();
  renderUrgent();
  clearResult();
  elMsg.textContent = "";
  elBulkErr.textContent = "";
}

/* ───────────── products and SKUs ───────────── */

async function loadProducts() {
  elProd.replaceChildren(h("option", { value: "", text: "Loading…" }));
  const { data, error } = await supabase
    .from("products")
    .select("id,item,uom_base,status")
    .eq("status", "Active")
    .order("item");
  if (error) {
    const c = classifyRpcError(error);
    if (c.kind === "denied") {
      clearAll();
      showAccess("denied", c.message);
    } else {
      elMsg.textContent = "Failed to load products. Reload the page to try again.";
    }
    elProd.replaceChildren(h("option", { value: "" }));
    return;
  }
  state.products = new Map();
  const opts = [h("option", { value: "" })];
  for (const p of data || []) {
    const id = String(p.id);
    state.products.set(id, { name: safeText(p.item, 200), uom: safeText(p.uom_base, 20) });
    opts.push(h("option", { value: id, text: safeText(p.item, 200) }));
  }
  elProd.replaceChildren(...opts);
  if (elProd._sasvSearch) syncSearchableSelect(elProd);
  else
    enhanceSearchableSelect(elProd, {
      placeholder: "Select product…",
      allowEmptyOption: true,
      debounceMs: 220,
      clearSelectedOnBackspace: true,
    });
}

async function onProductChange() {
  const id = String(elProd.value || "");
  clearAll();
  state.excluded.clear();
  state.urgent = [];
  state.skus = [];
  state.productId = id;
  const rec = id ? state.products.get(id) : null;
  elUom.textContent = rec?.uom || "";
  elBulkErr.textContent = "";
  renderSkus();
  renderUrgent();
  elSetup.hidden = !rec;
  elActions.hidden = !rec;
  elRun.disabled = !rec;
  if (!rec) {
    state.productId = "";
    return;
  }
  const mine = ++state.loadSeq;
  const { data, error } = await supabase
    .from("product_skus")
    .select("id, pack_size, uom, is_active")
    .eq("product_id", Number(id))
    .eq("is_active", true)
    .order("pack_size");
  if (mine !== state.loadSeq || id !== state.productId) return; // a newer product won
  if (error) {
    elMsg.textContent = "Could not load pack sizes for this product.";
    return;
  }
  state.skus = (data || []).map((s) => ({ id: Number(s.id), label: safeText(`${s.pack_size} ${s.uom}`, 40) }));
  renderSkus();
  renderUrgent();
  elBulk.focus();
}

/* ───────────── exclusions ───────────── */

function renderSkus() {
  const items = state.skus.map((s) => {
    const off = state.excluded.has(s.id);
    return h(
      "li",
      { class: "fp-sku" + (off ? " is-excluded" : "") },
      h("span", { class: "fp-sku-name", text: s.label }),
      off ? h("span", { class: "fp-badge fp-badge--excl", text: "Excluded" }) : null,
      h("button", {
        type: "button",
        class: "btn fp-sku-toggle",
        "aria-pressed": String(off),
        "data-sku": s.id,
        "aria-label": off ? `Include ${s.label} again` : `Exclude ${s.label}`,
        text: off ? "Include" : "Exclude",
        onclick: () => toggleExclusion(s.id),
      }),
    );
  });
  elSkuList.replaceChildren(...items);
  const n = state.excluded.size;
  elExclCount.textContent = n ? `${n} excluded` : "";
  elExclClear.hidden = n === 0;
  if (!state.skus.length && state.productId) {
    elSkuList.replaceChildren(h("li", { class: "fp-sku-empty", text: "No active pack sizes." }));
  }
}

function toggleExclusion(skuId) {
  elExclMsg.textContent = "";
  if (state.busy) return;
  if (state.excluded.has(skuId)) state.excluded.delete(skuId);
  else {
    if (state.urgent.some((u) => Number(u.skuId) === skuId)) {
      const s = state.skus.find((x) => x.id === skuId);
      elExclMsg.textContent = `${s ? s.label : "This pack size"} has an urgent order. Remove or change the urgent order before excluding it.`;
      return;
    }
    if (state.excluded.size >= LIMITS.exclusions) {
      elExclMsg.textContent = `At most ${LIMITS.exclusions} pack sizes can be excluded.`;
      return;
    }
    state.excluded.add(skuId);
  }
  renderSkus();
  renderUrgent();
  markStale();
  const btn = elSkuList.querySelector(`[data-sku="${skuId}"]`);
  btn?.focus();
}

elExclClear.addEventListener("click", () => {
  state.excluded.clear();
  elExclMsg.textContent = "";
  renderSkus();
  renderUrgent();
  markStale();
  elSkuList.querySelector("button")?.focus();
});

/* ───────────── urgent orders ───────────── */

function renderUrgent(focusKey) {
  const rows = state.urgent.map((u, i) => {
    const skuSel = h(
      "select",
      { class: "fp-line-sku", "aria-label": `Urgent order ${i + 1} pack size`, "data-key": u.key },
      h("option", { value: "", text: "Pack size…" }),
      state.skus.map((s) => {
        const off = state.excluded.has(s.id);
        return h("option", {
          value: s.id,
          disabled: off,
          selected: String(s.id) === String(u.skuId),
          text: off ? `${s.label} (excluded)` : s.label,
        });
      }),
    );
    skuSel.value = u.skuId || "";
    const reg = h(
      "select",
      { class: "fp-line-region", "aria-label": `Urgent order ${i + 1} region` },
      h("option", { value: "", text: "Region…" }),
      Object.entries(REGIONS).map(([code, name]) =>
        h("option", { value: code, selected: u.region === code, text: `${code} – ${name}` }),
      ),
    );
    reg.value = u.region || "";
    const qty = h("input", {
      class: "fp-line-units",
      type: "text",
      inputmode: "numeric",
      autocomplete: "off",
      placeholder: "Packs",
      "aria-label": `Urgent order ${i + 1} packs`,
      value: u.units,
    });
    const err = h("div", { class: "fp-field-err fp-line-err", role: "alert" });
    const wire = (el, key, ev) =>
      el.addEventListener(ev, () => {
        u[key] = el.value;
        err.textContent = "";
        el.removeAttribute("aria-invalid");
        onUrgentChanged();
      });
    wire(skuSel, "skuId", "change");
    wire(reg, "region", "change");
    wire(qty, "units", "input");
    qty.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        elRun.click();
      }
    });
    const del = h("button", {
      type: "button",
      class: "btn fp-line-del",
      "aria-label": `Remove urgent order ${i + 1}`,
      text: "✕",
      onclick: () => {
        state.urgent = state.urgent.filter((x) => x.key !== u.key);
        renderUrgent();
        onUrgentChanged();
        (elUrgentLines.querySelector("select") || $("fp-urgent-add")).focus();
      },
    });
    const line = h("div", { class: "fp-line", "data-key": u.key }, skuSel, reg, qty, del, err);
    return line;
  });
  elUrgentLines.replaceChildren(...rows);
  if (focusKey) elUrgentLines.querySelector(`[data-key="${focusKey}"]`)?.focus();
}

function onUrgentChanged() {
  elUrgentMsg.textContent = "";
  const pre = buildRequest({ productId: 1, bulk: "1", urgentLines: urgentLinesIn(), excluded: [...state.excluded] });
  elUrgentNote.textContent = pre.merged.length
    ? `${pre.merged.join(" ")} Combined automatically when you calculate.`
    : "";
  markStale();
}

const urgentLinesIn = () => state.urgent.map((u) => ({ skuId: u.skuId, region: u.region, units: u.units }));

$("fp-urgent-add").addEventListener("click", () => {
  if (state.busy) return;
  if (state.urgent.length >= LIMITS.urgentLines) {
    elUrgentMsg.textContent = `At most ${LIMITS.urgentLines} urgent lines are allowed.`;
    return;
  }
  const key = `u${++state.lineKey}`;
  state.urgent.push({ key, skuId: "", region: "", units: "" });
  renderUrgent(key);
  markStale();
});

/* ───────────── stale handling ───────────── */

function markStale() {
  const r = state.result;
  if (!r || r.stale) return;
  r.stale = true;
  elResult.classList.add("is-stale");
  elStale.hidden = false;
  elCopyPlan.disabled = true;
  elWorkCopy.disabled = true;
}

elBulk.addEventListener("input", () => {
  elBulkErr.textContent = "";
  elBulk.removeAttribute("aria-invalid");
  markStale();
});
elBulk.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (!elRun.disabled) elRun.click();
  }
});
elProd.addEventListener("change", () => {
  onProductChange();
});
elReset.addEventListener("click", () => {
  if (state.busy) return;
  resetOptions();
});

/* ───────────── calculate ───────────── */

function withTimeout(builder, ms) {
  const ctl = new AbortController();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctl.abort();
      const e = new Error("timed out");
      e.fillPlannerTimeout = true;
      reject(e);
    }, ms);
  });
  const call = Promise.resolve(builder.abortSignal ? builder.abortSignal(ctl.signal) : builder);
  return Promise.race([call, timeout]).finally(() => clearTimeout(timer));
}

function focusFirstInvalid(errors) {
  const first = errors[0];
  if (!first) return;
  if (first.field === "bulk") elBulk.focus();
  else if (first.field === "product") elProd._sasvSearch?.input?.focus?.();
  else if (first.field === "urgent" && first.line !== undefined) {
    const u = state.urgent[first.line];
    elUrgentLines.querySelector(`[data-key="${u?.key}"]`)?.focus();
  }
}

function showValidation(errors) {
  elMsg.textContent = "";
  elBulkErr.textContent = "";
  elUrgentMsg.textContent = "";
  elUrgentLines.querySelectorAll(".fp-line-err").forEach((n) => (n.textContent = ""));
  const general = [];
  for (const e of errors) {
    if (e.field === "bulk") {
      elBulkErr.textContent = e.message;
      elBulk.setAttribute("aria-invalid", "true");
    } else if (e.field === "urgent" && e.line !== undefined) {
      const u = state.urgent[e.line];
      const slot = elUrgentLines.querySelector(`.fp-line[data-key="${u?.key}"] .fp-line-err`);
      if (slot) slot.textContent = e.message;
      else general.push(e.message);
    } else if (e.field === "urgent") elUrgentMsg.textContent = e.message;
    else general.push(e.message);
  }
  if (general.length) elMsg.textContent = general.join(" ");
  focusFirstInvalid(errors);
}

elRun.addEventListener("click", calculate);

async function calculate() {
  if (state.busy || state.access !== "ok") return; // duplicate clicks / Enter are ignored
  if (!state.productId) {
    elMsg.textContent = "Choose a product.";
    return;
  }
  const built = buildRequest({
    productId: state.productId,
    bulk: elBulk.value,
    urgentLines: urgentLinesIn(),
    excluded: [...state.excluded],
  });
  if (!built.ok) {
    showValidation(built.errors);
    return;
  }
  showValidation([]);
  elUrgentNote.textContent = built.merged.length ? `${built.merged.join(" ")} Combined for this calculation.` : "";

  // New calculation: the previous plan no longer represents the inputs.
  clearResult();
  const token = { seq: ++state.seq, epoch: state.epoch, productId: state.productId };
  state.active = token;
  setBusy(true); // mask is shown BEFORE any asynchronous work starts
  const request = built.request;
  try {
    await nextPaint();
    const { data, error } = await withTimeout(supabase.rpc("calc_fill_plan", request), CALC_TIMEOUT_MS);
    if (isStale(token)) return; // product/user/inputs changed while waiting; discard silently
    if (error) throw error;
    const plan = buildPlan(data, Number(token.productId));
    renderResult(plan, request);
  } catch (err) {
    if (isStale(token)) return;
    await handleFailure(err);
  } finally {
    if (state.active === token) {
      state.active = null;
      setBusy(false);
      afterCalc();
    }
  }
}

const isStale = (token) =>
  state.active !== token || token.epoch !== state.epoch || token.productId !== state.productId;

function afterCalc() {
  if (state.result) {
    elPlanHeading.focus();
  } else if (state.access === "ok" && elMsg.textContent) {
    elMsg.setAttribute("tabindex", "-1");
    elMsg.focus();
  }
}

async function handleFailure(err) {
  clearResult(); // a failure must never look like an empty or successful plan
  if (err instanceof PlanShapeError) {
    elMsg.textContent = `The planner returned a response that could not be used. ${err.message} Nothing was calculated.`;
    return;
  }
  const c = classifyRpcError(err);
  if (c.kind === "denied") {
    clearAll();
    // Re-verify through the canonical check, then show the normal denied state.
    const ok = await checkAccess({ silent: true });
    if (ok) {
      elMsg.textContent = c.message;
      if (state.access === "ok") elMain.hidden = false;
    }
    return;
  }
  if (c.kind === "session") {
    clearAll();
    showAccess("expired", c.message);
    return;
  }
  elMsg.textContent = c.message; // invalid input is shown safely and the form stays editable
}

/* ───────────── render result ───────────── */

function renderResult(plan, request) {
  const text = planText(plan, request);
  const sections = workingsSections(plan, request);
  state.result = { plan, request, text, workings: sections, workingsText: workingsText(sections, plan), stale: false };
  const u = plan.uomBase;
  const t = plan.totals;

  elStatus.textContent = label(STATUS_LABEL, plan.status);
  elStatus.dataset.status = plan.status;
  elStale.hidden = true;
  elResult.classList.remove("is-stale");
  elPlanHeading.textContent = `Fill plan — ${plan.item}`;

  /* reconciliation */
  const rec = (k, v, cls) =>
    h("div", { class: "fp-recon-item" + (cls ? " " + cls : "") }, h("dt", { text: k }), h("dd", {}, `${v} `, h("span", { class: "fp-unit", text: u })));
  const hasResidual = compareDecimal(t.residual_bulk, "0") > 0;
  elRecon.replaceChildren(
    rec("Available bulk", t.available_bulk),
    rec("Urgent orders", t.urgent_bulk),
    rec("Automatic filling", t.auto_bulk),
    rec("Total utilised", t.used_bulk, "is-key"),
    rec("Remaining", t.residual_bulk, hasResidual ? "is-warn" : ""),
  );

  /* notes */
  const groups = classifyWarnings(plan);
  elNotes.replaceChildren(
    ...groups.map((g) =>
      h(
        "details",
        { class: `fp-note-group fp-note--${g.severity}`, open: g.severity !== "info" || g.items.length <= 3 },
        h("summary", {}, h("strong", { text: g.title }), h("span", { class: "fp-count", text: ` (${g.items.length})` })),
        h("ul", {}, g.items.map((i) => h("li", { text: i }))),
      ),
    ),
  );

  /* plan table (one DOM for desktop table and mobile cards) */
  const cols = [
    ["Pack", "left"], ["Region", "left"], ["Stock", "num"], ["Urgent", "num"], ["Auto", "num"],
    ["Total packs", "num"], [`Bulk (${u})`, "num"], ["MOS now", "num"], ["MOS after", "num"], ["Status", "left"],
  ];
  elHead.replaceChildren(h("tr", {}, cols.map(([c, k]) => h("th", { scope: "col", class: k === "num" ? "num" : "", text: c }))));
  const body = [];
  for (const s of plan.skus) {
    for (const r of s.rows) {
      const review = r.post_mos !== null && r.post_mos > REVIEW_MOS;
      const td = (labelText, text, cls) => h("td", { "data-label": labelText, class: cls || "" }, text);
      body.push(
        h(
          "tr",
          { class: ["fp-r", r.excluded ? "is-excluded" : "", r.total_units === 0 ? "is-zero" : "", review ? "is-review" : ""].join(" ").trim() },
          td("Pack", r.label, "fp-c-pack"),
          td("Region", r.region_code, "fp-c-region"),
          td("Stock", String(r.stock), "num"),
          td("Urgent", String(r.urgent), "num"),
          td("Auto", String(r.auto), "num"),
          td("Total packs", String(r.total_units), "num fp-c-total"),
          td("Bulk", r.used_base_qty, "num"),
          td("MOS now", fmtMos(r.pre_mos), "num"),
          td("MOS after", fmtMos(r.post_mos) + (review ? " ⚠" : ""), "num" + (review ? " fp-review" : "")),
          td("Status", rowStatus(r), "fp-c-status"),
        ),
      );
    }
    if (s.rows.length > 1) {
      const st = s.subtotal;
      body.push(
        h(
          "tr",
          { class: "fp-sub" },
          h("td", { "data-label": "Pack", class: "fp-c-pack", text: `${s.label} total` }),
          h("td", { "data-label": "Region", text: "IK + OK" }),
          h("td", { class: "num fp-empty" }),
          h("td", { "data-label": "Urgent", class: "num", text: String(st.urgent) }),
          h("td", { "data-label": "Auto", class: "num", text: String(st.auto) }),
          h("td", { "data-label": "Total packs", class: "num fp-c-total", text: String(st.total) }),
          h("td", { "data-label": "Bulk", class: "num", text: st.base }),
          h("td", { class: "fp-empty", colspan: 3 }),
        ),
      );
    }
  }
  elBody.replaceChildren(...body);

  /* regional and overall subtotals */
  const line = (name, st) =>
    h("div", { class: "fp-sub-item" }, h("span", { class: "fp-sub-name", text: name }), h("span", { text: `${st.total} packs (urgent ${st.urgent}, auto ${st.auto})` }), h("span", { class: "fp-sub-bulk", text: `${st.base} ${u}` }));
  elSubtotals.replaceChildren(
    ...plan.regions.map((g) => line(`${g.code} · ${g.name}`, g.subtotal)),
    line("Overall", plan.overall),
  );

  /* as-of chip derived from the response only */
  elAsOf.hidden = false;
  elAsOf.textContent = plan.stockDates.length
    ? `Stock as of ${plan.stockDates[0]}${plan.stockDates.length > 1 ? ` – ${plan.stockDates[plan.stockDates.length - 1]}` : ""}`
    : "No stock snapshot";

  /* workings (same sections as the clipboard text) */
  elWorkBody.replaceChildren(
    ...state.result.workings.map((s) =>
      h("section", { class: "fp-work-sec" }, h("h3", { text: s.title }), h("ul", {}, s.lines.map((l) => h("li", { text: l })))),
    ),
  );

  elResult.hidden = false;
  elWorkWrap.hidden = false;
  elCopyPlan.disabled = false;
  elWorkCopy.disabled = false;
  elCopyState.textContent = "";
  elWorkState.textContent = "";
}

/* ───────────── copy ───────────── */

async function copyText(text, stateEl) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const ta = h("textarea", { "aria-hidden": "true", class: "sr-only" });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (!ok) throw new Error("copy blocked");
    }
    stateEl.textContent = "Copied.";
  } catch {
    stateEl.textContent = "Copy failed. Select the text and copy it manually.";
  }
}
elCopyPlan.addEventListener("click", () => {
  if (state.result && !state.result.stale) copyText(state.result.text, elCopyState);
});
elWorkCopy.addEventListener("click", () => {
  if (state.result && !state.result.stale) copyText(state.result.workingsText, elWorkState);
});

/* ───────────── session, access and lifecycle events ───────────── */

elAccessRetry.addEventListener("click", async () => {
  if (await checkAccess()) await loadProducts();
});
$("fp-access-home").addEventListener("click", () => Platform.goHome());

supabase.auth.onAuthStateChange?.((event, session) => {
  if (event === "SIGNED_OUT") {
    clearAll();
    state.userId = null;
    state.productId = "";
    state.products = new Map();
    elProd.replaceChildren(h("option", { value: "" }));
    if (elProd._sasvSearch) syncSearchableSelect(elProd);
    elBulk.value = "";
    showAccess("nosession", "You have signed out.");
    Platform.goHome();
  } else if (event === "SIGNED_IN" && session?.user?.id && state.userId && session.user.id !== state.userId) {
    // A different user must never see the previous user's inputs or plan.
    clearAll();
    elBulk.value = "";
    checkAccess().then((ok) => ok && loadProducts());
  }
});

async function revalidate() {
  if (document.visibilityState !== "visible") return;
  if (state.busy || Date.now() - state.lastAccessCheck < ACCESS_RECHECK_MS) return;
  if (state.access === "checking") return;
  const before = state.access;
  const ok = await checkAccess({ silent: true });
  if (ok && before !== "ok") await loadProducts();
}
document.addEventListener("visibilitychange", revalidate);
window.addEventListener("focus", revalidate);

/* ───────────── boot ───────────── */
(async function init() {
  setBusy(false);
  elRun.disabled = true;
  clearResult();
  if (await checkAccess()) await loadProducts();
})();
