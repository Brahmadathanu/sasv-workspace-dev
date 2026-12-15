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
  compactPlan,
  isDecisionNote,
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
} from "./fill-planner-core.js?v=20261215-fp2";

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
const elFoot = $("fp-foot");
const elPrefs = $("fp-prefs");
const elPrefsLine = $("fp-prefs-line");
const elDetailNotes = $("fp-detail-notes");
const elDetailHead = $("fp-detail-head");
const elDetailBody = $("fp-detail-body");
const elDetail = $("fp-detail");
const elBody = $("fp-body");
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
  mrp: {},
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
  elFoot.replaceChildren();
  elDetailHead.replaceChildren();
  elDetailBody.replaceChildren();
  elDetailNotes.replaceChildren();
  elDetail.open = false;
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
  elPrefs.open = false;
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
  state.mrp = {};
  elPrefs.open = false;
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
    .select("id, pack_size, uom, is_active, is_sample")
    .eq("product_id", Number(id))
    .eq("is_active", true)
    .eq("is_sample", false) // same eligibility as the server: active, non-sample commercial SKUs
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
  state.mrp = {};
  const ids = state.skus.map((s) => s.id);
  if (ids.length) {
    // reference MRP per pack (read-only, same current-MRP view the previous planner used); failure only hides the MRP column values
    const { data: mrp } = await supabase.from("v_sku_mrp_current").select("sku_id, mrp_ik, mrp_ok").in("sku_id", ids);
    if (mine === state.loadSeq && id === state.productId)
      for (const r of mrp || []) state.mrp[Number(r.sku_id)] = { IK: r.mrp_ik, OK: r.mrp_ok };
  }
}

/* ───────────── preferences summary (always visible) ───────────── */

function updatePrefsLine() {
  const parts = [];
  const ex = state.skus.filter((k) => state.excluded.has(k.id)).map((k) => k.label);
  if (ex.length) parts.push(`Excluded: ${ex.join(", ")}`);
  const merged = new Map();
  for (const u of state.urgent) {
    const k = state.skus.find((x) => String(x.id) === String(u.skuId));
    const n = Number(u.units);
    if (!k || !u.region || !Number.isInteger(n) || n < 1) continue;
    const key = `${k.label} → ${u.region}`;
    merged.set(key, (merged.get(key) || 0) + n);
  }
  if (merged.size) parts.push(`Urgent: ${[...merged].map(([k, n]) => `${k} × ${n}`).join(", ")}`);
  elPrefsLine.hidden = parts.length === 0;
  elPrefsLine.textContent = parts.join("  ·  ");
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
  updatePrefsLine();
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
  updatePrefsLine();
}

function onUrgentChanged() {
  updatePrefsLine();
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
  elPrefs.open = true;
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
  if (errors.some((e) => e.field === "urgent")) elPrefs.open = true;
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
  const c = compactPlan(plan);

  elStatus.textContent = label(STATUS_LABEL, plan.status);
  elStatus.dataset.status = plan.status;
  elStale.hidden = true;
  elResult.classList.remove("is-stale");
  elPlanHeading.textContent = `Fill plan — ${plan.item}`;

  /* bulk: available / utilised / remaining (urgent + automatic split only when relevant) */
  const hasResidual = compareDecimal(t.residual_bulk, "0") > 0;
  const rec = (k, v, cls, sub) =>
    h("div", { class: "fp-recon-item" + (cls ? " " + cls : "") }, h("dt", { text: k }), h("dd", {}, `${v} `, h("span", { class: "fp-unit", text: u })), sub ? h("div", { class: "fp-recon-sub", text: sub }) : null);
  elRecon.replaceChildren(
    rec("Available bulk", t.available_bulk),
    rec("Utilised", t.used_bulk, "is-key", c.hasUrgent ? `Urgent ${t.urgent_bulk} + automatic ${t.auto_bulk}` : ""),
    rec("Residual", t.residual_bulk, hasResidual ? "is-warn" : ""),
  );

  /* notes: decision-affecting notes stay on the page; background notes go to the drawer */
  const groups = classifyWarnings(plan);
  const noteEl = (g) =>
    h("div", { class: `fp-note-group fp-note--${g.severity}` }, h("strong", { text: g.title }), h("ul", {}, g.items.map((i) => h("li", { text: i }))));
  // decision-affecting notes sit with the plan; background notes (server remarks) sit with the detail table
  elNotes.replaceChildren(...groups.filter(isDecisionNote).map(noteEl));
  elDetailNotes.replaceChildren(...groups.filter((g) => !isDecisionNote(g)).map(noteEl));

  /* compact SKU-wise table: IK, OK, total (+ urgent/auto only when urgent orders exist) */
  const num = (txt, cls) => ({ txt, cls: "num " + (cls || "") });
  const heads = [["Pack", ""], ["IK", "num"], ["OK", "num"], ["Total packs", "num"]];
  if (c.hasUrgent) heads.push(["Urgent", "num"], ["automatic", "num fp-col-opt"]);
  heads.push([`Bulk (${u})`, "num fp-col-opt"]);
  elHead.replaceChildren(h("tr", {}, heads.map(([n, k]) => h("th", { scope: "col", class: k, text: n }))));
  const cell = (n) => (n === null ? "—" : String(n));
  const rowsOut = c.lines.map((l) => {
    const cells = [num(cell(l.ik)), num(cell(l.ok)), num(String(l.total), "fp-c-total")];
    if (c.hasUrgent) cells.push(num(String(l.urgent)), num(String(l.auto), "fp-col-opt"));
    cells.push(num(l.base, "fp-col-opt"));
    return h(
      "tr",
      { class: ["fp-r", l.excluded ? "is-excluded" : "", l.total === 0 ? "is-zero" : "", l.review && !l.excluded ? "is-review" : ""].join(" ").trim(), "data-row-sku": l.sku_id },
      h("th", { scope: "row", class: "fp-c-pack" }, l.label, l.excluded ? h("span", { class: "fp-badge fp-badge--excl", text: "Excluded" }) : null, l.review && !l.excluded ? h("span", { class: "fp-review", title: "Projected stock above 12 months — review", text: " ⚠ review" }) : null),
      cells.map((x, i) => h("td", { class: x.cls, "data-label": heads[i + 1][0], text: x.txt })),
    );
  });
  elBody.replaceChildren(...rowsOut);
  const ft = [num(cell(c.totals.ik)), num(cell(c.totals.ok)), num(String(c.totals.total), "fp-c-total")];
  if (c.hasUrgent) ft.push(num(String(c.totals.urgent)), num(String(c.totals.auto), "fp-col-opt"));
  ft.push(num(c.totals.base, "fp-col-opt"));
  elFoot.replaceChildren(h("tr", { class: "fp-sub" }, h("th", { scope: "row", text: "All pack sizes" }), ft.map((x, i) => h("td", { class: x.cls, "data-label": heads[i + 1][0], text: x.txt }))));

  /* detail drawer: stock, demand and cover by region */
  const dcols = ["Pack", "Region", "MRP", "Stock", "Forecast / mo", "12-mo avg", "Demand used", "MOS now", "Urgent", "Auto", "MOS after", "Status"];
  elDetailHead.replaceChildren(h("tr", {}, dcols.map((n, i) => h("th", { scope: "col", class: i >= 2 && i <= 10 ? "num" : "", text: n }))));
  const qty = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toFixed(2)); // display only
  const mrpOf = (r) => {
    const v = state.mrp?.[r.sku_id]?.[r.region_code];
    return v === null || v === undefined || !Number.isFinite(Number(v)) ? "—" : String(Number(v));
  };
  const drows = [];
  for (const s of plan.skus) {
    for (const r of s.rows) {
      const review = r.post_mos !== null && r.post_mos > REVIEW_MOS;
      drows.push(
        h(
          "tr",
          { class: ["fp-r", r.excluded ? "is-excluded" : "", review ? "is-review" : ""].join(" ").trim() },
          h("td", { class: "fp-c-pack", text: r.label }),
          h("td", { text: r.region_code }),
          h("td", { class: "num", text: mrpOf(r) }),
          h("td", { class: "num", text: String(r.stock) }),
          h("td", { class: "num", text: r.forecast_missing ? "—" : qty(r.effective) }),
          h("td", { class: "num", text: qty(r.avg12) }),
          h("td", { class: "num", text: qty(r.demand) }),
          h("td", { class: "num", text: fmtMos(r.pre_mos) }),
          h("td", { class: "num", text: String(r.urgent) }),
          h("td", { class: "num", text: String(r.auto) }),
          h("td", { class: "num" + (review ? " fp-review" : ""), text: fmtMos(r.post_mos) + (review ? " ⚠" : "") }),
          h("td", { text: rowStatus(r) }),
        ),
      );
    }
  }
  elDetailBody.replaceChildren(...drows);
  elDetail.open = true; // stock, forecast, MOS and MRP are decision inputs: shown with the plan, collapsible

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
