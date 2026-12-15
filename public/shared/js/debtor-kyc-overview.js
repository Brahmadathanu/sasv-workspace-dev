// Debtor KYC Overview section: one isolated, read-only component mounted by the shared workbench (standalone module AND Executive
// Intelligence shortcut). Reads ONE aggregate RPC (ei_debtor_kyc_overview) through the workbench's authenticated read wrapper; never reads
// the debtor register, never touches Finance, sales or stock data, stores nothing permanently. Counts open the Debtors register only through
// the exact mappings in debtor-kyc-overview-model.js; anything the register cannot express exactly stays informational.
// Presentation follows the Executive Intelligence Overview: bordered cards with an inline title + context header, compact indicator strips,
// proportional bars, and explanatory text kept in per-card "About" notes instead of paragraphs.
import { esc, glyph } from "./debtor-kyc-ui.js?v=20261215-kyc11";
import { debtorError } from "./ei-debtor-contract.js?kyc=4";
import { FIELD_LABEL } from "./debtor-kyc-model.js?v=20261215-kyc11";
import {
  OVERVIEW_RPC, TERRITORY_LEVELS, dimension, fmtInt, fmtPct, pctOf, ratio, fmtAsOf, normalizeOverview, isEmpty, agencyTypes, groupRows, reconciliation, lifecycleParts,
  verificationParts, headline, attention, drillState,
} from "./debtor-kyc-overview-model.js?v=20261215-kyc11";

const TERRITORY_ROWS = 8; // rows shown before "Show all"
// A snapshot is reused only briefly when the Overview is re-entered (same 30 s reuse window as the EI live pipeline); an older one is refreshed.
export const SNAPSHOT_REUSE_MS = 30000;
const LABEL = {
  registered: "Registered", active: "Active", active_verified: "Active verified", pending: "Pending", draft: "Draft", inactive: "Inactive", no_profile: "No profile",
  verified: "Verified", unverified: "Unverified", review: "Review", classification_valid: "Valid classification", classification_incomplete: "Incomplete classification",
  invalid_active: "Active with invalid classification", unassigned_type: "Debtor type not assigned", unassigned_geography: "Geography not fully assigned",
  active_agencies: "Active Agency", active_star_agencies: "Active Star Agency", mandatory_missing: "Mandatory field missing",
};
const TONE_VAR = { ok: "var(--kyc-ok)", warn: "var(--kyc-warn)", danger: "var(--kyc-danger)", neutral: "var(--kyc-muted)", info: "var(--kyc-accent)" };
const HELP = {
  summary: "Percentages name their denominator. Active is the KYC status, not commercial activity. Open the exception list for items that need action.",
  types: "Bar length is registered debtors relative to the largest type; the dark part is active verified. Counts open the matching Debtors list.",
  lifecycle: "Lifecycle is the KYC status, not purchasing activity. Review is a verification status; it does not count open amendments.",
  territory: "Each level is an independent partition of all registered debtors. Districts and Areas count distinct assignments and are not additive. Parent names are catalogue labels only.",
  godown: "Pending means KYC pending, not commercial inactivity. Agency network and distinct Districts / Areas are informational (the register cannot filter them as one figure); Agency and Star Agency open exact lists.",
  mandatory: "Valid means the whole classification hierarchy is valid, not only that fields are filled. Missing opens the exact register filter; figures without a link have no exact register filter.",
  optional: "Optional fields never block activation and are not validity checks. Recorded % is of existing profiles. “All identities” also counts debtors without a profile and matches the register filter.",
  attention: "Counts overlap, so they are not added together. Figures without a link have no exact register filter.",
};

export function mountOverview(host, options) {
  const { read, onDrill, onDenied } = options;
  const now = options.now || (() => Date.now());
  let disposed = false, seq = 0;
  // status: idle | loading | ready | error | unavailable. `model` survives a failed refresh so the last good snapshot stays readable.
  let loadedAt = 0, status = "idle", model = null, message = "", refreshing = false, refreshError = "", stale = false, active = false;
  let tab = "status", net = "types", level = "region", territoryAll = false, territoryFilter = "", unusedOpen = {};
  const off = [];
  host.classList.add("kov");
  const on = (target, type, fn) => { target.addEventListener(type, fn); off.push(() => target.removeEventListener(type, fn)); };

  // ---------------------------------------------------------------- data ------------------------------------------------
  async function load({ keep = false } = {}) {
    const mine = ++seq;
    stale = false;
    if (model && keep) { refreshing = true; refreshError = ""; } else { status = "loading"; message = ""; model = null; }
    render();
    try {
      const result = normalizeOverview(await read(OVERVIEW_RPC, {}));
      if (disposed || mine !== seq) return;
      if (!result.ok) throw Object.assign(new Error("The overview response was not in the expected format."), { overview: result.reason, detail: result.detail });
      model = result.model; status = "ready"; refreshError = ""; loadedAt = now();
    } catch (error) {
      if (disposed || mine !== seq) return;
      const code = String(error?.code || error?.status || "");
      const missing = code === "42883" || code === "PGRST202" || code === "404";
      const text = missing ? "The Overview is not available on this server yet. The other Debtor KYC sections are not affected."
        : error?.overview ? error.message : debtorError(error);
      if (model) refreshError = text; else { status = missing ? "unavailable" : "error"; message = text; }
      refreshing = false; render();
      if (String(error?.code) === "42501" || Number(error?.status) === 403) await onDenied?.(error);
      return;
    }
    refreshing = false; render();
  }

  // ---------------------------------------------------------------- pieces ----------------------------------------------
  const drillAttr = (drill) => esc(JSON.stringify(drill));
  // A count. Zero is plain text (nothing to open); a non-exact figure is passed without `drill` and stays informational (plain ink, not a button).
  const count = (value, drill, label) => value > 0 && drill
    ? `<button type="button" class="kov-n kov-link" data-drill="${drillAttr(drill)}" title="Open ${esc(label)} in Debtors" aria-label="${fmtInt(value)} — open ${esc(label)} in Debtors">${fmtInt(value)}</button>`
    : `<span class="kov-n ${value > 0 ? "" : "is-zero"}">${fmtInt(value)}</span>`;
  const bar = (part, whole, label, tone = "ok") => {
    const w = whole > 0 ? Math.min(100, (part / whole) * 100) : 0;
    return `<span class="kov-bar" role="img" aria-label="${esc(label)}"><i style="width:${w.toFixed(1)}%;background:${TONE_VAR[tone]}"></i></span>`;
  };
  // Two-tone meter: the light bar is the share of the busiest row, the dark part inside it is the active-verified portion.
  const nested = (registered, max, verified, label) => `<span class="kov-bar kov-bar2" role="img" aria-label="${esc(label)}"><i style="width:${(max > 0 ? Math.min(100, (registered / max) * 100) : 0).toFixed(1)}%"><b style="width:${(registered > 0 ? Math.min(100, (verified / registered) * 100) : 0).toFixed(1)}%"></b></i></span>`;
  // Per-card "About" note: the explanation lives behind a small control instead of a paragraph under every card.
  const help = (id, title) => `<details class="kov-help"><summary class="kov-info-btn" aria-label="About ${esc(title)}" title="About this card">${glyph("info", 15)}</summary><div class="kov-help-b"><div class="kov-pop-title">${esc(title)}</div>${esc(HELP[id])}</div></details>`;
  const card = (id, title, sub, body, { cls = "", extra = "" } = {}) => `<section class="kov-card ${cls}" aria-labelledby="kov-${id}" data-card="${id}">
    <header class="kov-head"><h2 id="kov-${id}">${esc(title)}</h2>${sub ? `<span class="kov-sub">${sub}</span>` : ""}${extra}${help(id, title)}</header><div class="kov-body">${body}</div></section>`;
  // Visible reconciliation feedback: shown only when the grouped rows do not add up to the summary (the totals shown are always the rows' own sums).
  const reconNote = (key) => {
    const r = reconciliation(model, key);
    return r.ok ? "" : `<p class="kov-note kov-warn" role="alert"><b>Rows do not add up to the summary.</b> ${r.diffs.map((d) => `${esc(d.label)}: rows ${fmtInt(d.rows)}, summary ${fmtInt(d.summary)}`).join(" · ")}. The totals above are the sums of the rows.</p>`;
  };

  // Same pattern as the EI Management alerts rows: a bordered row with a severity edge, label, count and chevron; the whole row is the button. Figures the register cannot filter are the same row without button behaviour or chevron.
  const exRow = (i) => {
    const inner = `<span class="kov-ex-l">${esc(i.label)}<span class="kov-vh">. ${esc(i.hint)}</span></span><b class="kov-n kov-ex-n">${fmtInt(i.count)}</b>`;
    return i.metric
      ? `<li class="kov-ex kov-t-${i.tone}"><button type="button" class="kov-link kov-ex-btn" data-drill="${drillAttr({ metric: i.metric })}" title="${esc(i.hint)}" aria-label="${fmtInt(i.count)} — open ${esc(LABEL[i.metric] || i.label)} in Debtors">${inner}<em class="kov-chev" aria-hidden="true">›</em></button></li>`
      : `<li class="kov-ex is-static kov-t-${i.tone}"><div class="kov-ex-btn" title="Informational: the register has no exact filter for this figure. ${esc(i.hint)}">${inner}<span aria-hidden="true"></span></div></li>`;
  };
  const WORKLIST = 4; // the first screen shows only the most pressing exceptions; the Exceptions tab lists them all
  const TABS = [["status", "Status"], ["network", "Network"], ["classification", "Classification"], ["exceptions", "Exceptions"]];
  const CARD_TAB = { lifecycle: ["status"], types: ["network", "types"], godown: ["network", "godown"], territory: ["network", "territory"], mandatory: ["classification"], optional: ["classification"], attention: ["exceptions"] };
  function summaryCard() {
    const tiles = headline(model).map((t) => {
      const tone = t.pct == null ? "neutral" : t.tone === "ok" ? "ok" : t.tone === "warn" ? "warn" : "info";
      const meter = `<span class="kov-tile-bar" aria-hidden="true"><i style="width:${t.pct == null ? 100 : Math.min(100, t.pct)}%;background:${TONE_VAR[tone]}"></i></span>`;
      return `<li class="kov-tile ${t.tone ? "kov-t-" + t.tone : ""}"><span class="kov-tile-l">${esc(t.label)}</span>
        <span class="kov-tile-v">${count(t.value, { metric: t.id }, LABEL[t.id] || t.label)}</span>
        <span class="kov-tile-s">${t.id === "registered" ? "all lifecycles" : t.pct == null ? esc(t.of) : `<b>${fmtPct(t.pct)}</b> ${esc(t.of)}`}</span>${isEmpty(model) ? "" : meter}</li>`;
    }).join("");
    const body = isEmpty(model) ? `<div class="kov-empty" role="status">No debtors are registered yet. Figures appear here once debtor identities exist.</div><ul class="kov-tiles">${tiles}</ul>`
      : `<ul class="kov-tiles" aria-label="Key indicators">${tiles}</ul>${reconBanner()}${worklist()}`;
    return card("summary", "Executive summary", "", body, { cls: "kov-span-12" });
  }

  // A mismatch must never hide inside an inactive tab: it is raised above the tabs as well as inside the card that holds the rows.
  function reconBanner() {
    const bad = ["debtor_type", "godown", ...TERRITORY_LEVELS].filter((k) => !reconciliation(model, k).ok);
    return bad.length ? `<p class="kov-note kov-warn" role="alert"><b>Some network rows do not add up to the summary.</b> Open the Network tab for the figures; the totals shown there are the sums of the rows.</p>` : "";
  }
  function worklist() {
    const { open } = attention(model);
    if (!open.length) return `<p class="kov-clear"><span>${glyph("check", 13)} No exceptions to act on.</span></p>`;
    const more = open.length > WORKLIST ? `<button type="button" class="kov-jump" data-jump="attention">All ${fmtInt(open.length)} exceptions ${glyph("right", 12)}</button>` : "";
    return `<div class="kov-work"><h3 class="kov-h3">Needs attention</h3><ul class="kov-att kov-worklist" aria-label="Top exceptions">${open.slice(0, WORKLIST).map(exRow).join("")}</ul>${more}</div>`;
  }

  function typeCard() {
    const rows = groupRows(model, "debtor_type");
    const { agency, star } = agencyTypes(model);
    const s = model.summary;
    const chip = (label, value, drill, hint) => `<li class="kov-chip"><span class="kov-chip-l">${esc(label)}</span>${count(value, drill, label)}${hint ? `<small>${esc(hint)}</small>` : ""}</li>`;
    const strip = `<ul class="kov-chips" aria-label="Agency network, active debtors">
      ${chip("Agency", s.active_agencies, agency ? { metric: "active", dimension: "debtor_type", id: agency.id } : null, "active")}
      ${chip("Star Agency", s.active_star_agencies, star ? { metric: "active", dimension: "debtor_type", id: star.id } : null, "active")}
      <li class="kov-chip is-total"><span class="kov-chip-l">Agency network</span><span class="kov-n">${fmtInt(s.active_agency_network)}</span><small>active</small></li></ul>`;
    const line = (g) => `<tr class="${g.unassigned ? "is-unassigned" : ""}"><th scope="row"><span class="kov-name">${esc(g.name)}</span>${tag(g)}</th>
      <td class="kov-w">${nested(g.registered, rows.maxRegistered, g.activeVerified, `${fmtInt(g.activeVerified)} of ${fmtInt(g.registered)} active and verified`)}</td>
      <td data-label="Registered">${count(g.registered, { metric: "registered", dimension: "debtor_type", id: g.id }, `${g.name} (registered)`)}</td>
      <td data-label="Active">${count(g.active, { metric: "active", dimension: "debtor_type", id: g.id }, `${g.name} (active)`)}</td>
      <td data-label="Active verified">${count(g.activeVerified, { metric: "active_verified", dimension: "debtor_type", id: g.id }, `${g.name} (active verified)`)}</td>
      <td data-label="Pending">${count(g.pending, { metric: "pending", dimension: "debtor_type", id: g.id }, `${g.name} (pending)`)}</td></tr>`;
    const table = rows.used.length ? `<div class="kov-tw"><table class="kov-table"><thead><tr><th scope="col">Debtor type</th><th scope="col" class="kov-w"><span class="kov-vh">Share</span></th><th scope="col">Registered</th><th scope="col">Active</th><th scope="col" title="Active, verified and validly classified">Active verified</th><th scope="col">Pending</th></tr></thead>
      <tbody>${rows.used.map(line).join("")}</tbody><tfoot><tr><th scope="row">Total</th><td></td><td>${fmtInt(rows.sums.registered)}</td><td>${fmtInt(rows.sums.active)}</td><td>${fmtInt(rows.sums.activeVerified)}</td><td>${fmtInt(rows.sums.pending)}</td></tr></tfoot></table></div>` : `<div class="kov-empty">No debtor types hold debtors yet.</div>`;
    return card("types", "Customer network by debtor type", `${fmtInt(s.registered)} registered`, strip + table + unusedList("debtor_type", rows) + reconNote("debtor_type"), { cls: "kov-span-6" });
  }
  const tag = (g) => g.unassigned ? "" : g.unresolved ? '<em class="kov-tag is-warn" title="The assigned master could not be resolved">Unresolved master</em>' : g.masterActive === false ? '<em class="kov-tag" title="This master is inactive but still holds debtors">inactive master</em>' : "";
  function unusedList(key, rows) {
    if (!rows.unused.length) return "";
    return `<details class="kov-more" data-unused="${key}" ${unusedOpen[key] ? "open" : ""}><summary>${fmtInt(rows.unused.length)} configured with no debtors</summary>
      <ul class="kov-unused">${rows.unused.map((g) => `<li>${esc(g.name)}${g.masterActive === false ? ' <em class="kov-tag">inactive master</em>' : ""}</li>`).join("")}</ul></details>`;
  }

  function lifecycleCard() {
    const s = model.summary;
    const segs = (title, parts, whole, extra = "") => `<div class="kov-half"><h3 class="kov-h3">${title}</h3><div class="kov-seg" role="img" aria-label="${parts.map(([, l, v]) => `${l} ${fmtInt(v)}`).join(", ")}">${parts.filter(([, , v]) => v > 0).map(([id, l, v, tone]) => `<i style="flex:${v} 1 0;background:${TONE_VAR[tone]}" title="${esc(l)}: ${fmtInt(v)} (${pctOf(v, whole)})"></i>`).join("")}</div>
      <ul class="kov-legend">${parts.map(([id, l, v, tone]) => `<li><i style="background:${TONE_VAR[tone]}" aria-hidden="true"></i><span>${esc(l)}</span>${count(v, { metric: id }, LABEL[id] || l)}<small>${pctOf(v, whole)}</small></li>`).join("")}</ul>${extra}</div>`;
    const verified = `<p class="kov-metric-line"><b>${fmtInt(s.verified)}</b> verified · <b>${pctOf(s.verified, s.profiles)}</b> of ${fmtInt(s.profiles)} profiles · <b>${pctOf(s.verified, s.registered)}</b> of ${fmtInt(s.registered)} registered</p>`;
    return card("lifecycle", "Lifecycle and verification", "KYC status · of registered", `<div class="kov-twin">${segs("Lifecycle", lifecycleParts(model), s.registered)}${segs("Verification", verificationParts(model), s.registered, verified)}</div>`, { cls: "kov-span-12" });
  }

  function territoryCard() {
    const d = dimension(level);
    const rows = groupRows(model, level, { name: territoryFilter });
    const shown = territoryAll ? rows.used : rows.used.slice(0, TERRITORY_ROWS);
    const cols = level === "area" ? [] : level === "district" ? ["areas"] : ["districts", "areas"];
    const line = (g) => `<tr class="${g.unassigned ? "is-unassigned" : ""}"><th scope="row"><span class="kov-name">${esc(g.name)}</span>${tag(g)}${g.parentName ? `<small class="kov-parent">${esc(g.parentName)}</small>` : ""}</th>
      <td class="kov-w">${nested(g.registered, rows.maxRegistered, g.activeVerified, `${fmtInt(g.activeVerified)} of ${fmtInt(g.registered)} active and verified`)}</td>
      <td data-label="Registered">${count(g.registered, { metric: "registered", dimension: level, id: g.id }, `${g.name} (registered)`)}</td>
      <td data-label="Active">${count(g.active, { metric: "active", dimension: level, id: g.id }, `${g.name} (active)`)}</td>
      <td data-label="Active verified">${count(g.activeVerified, { metric: "active_verified", dimension: level, id: g.id }, `${g.name} (active verified)`)}</td>
      <td data-label="Pending">${count(g.pending, { metric: "pending", dimension: level, id: g.id }, `${g.name} (pending)`)}</td>
      ${cols.includes("districts") ? `<td class="kov-info">${fmtInt(g.districts)}</td>` : ""}${cols.includes("areas") ? `<td class="kov-info">${fmtInt(g.areas)}</td>` : ""}</tr>`;
    const tabs = `<div class="kov-seg-tabs" role="radiogroup" aria-label="Territorial level">${TERRITORY_LEVELS.map((l) => `<button type="button" role="radio" aria-checked="${l === level}" class="kov-seg-tab ${l === level ? "is-on" : ""}" data-level="${l}">${esc(dimension(l).label)}</button>`).join("")}</div>`;
    const search = rows.total > TERRITORY_ROWS ? `<label class="kov-find"><span class="kov-vh">Find a ${esc(d.label.toLowerCase())}</span><input type="search" data-find placeholder="Find ${esc(d.label.toLowerCase())}" value="${esc(territoryFilter)}" autocomplete="off"></label>` : "";
    const hidden = rows.used.length - shown.length;
    const table = rows.used.length ? `<div class="kov-tw"><table class="kov-table kov-wide"><thead><tr><th scope="col">${esc(d.label)}</th><th scope="col" class="kov-w"><span class="kov-vh">Share</span></th><th scope="col">Registered</th><th scope="col">Active</th><th scope="col" title="Active, verified and validly classified">Active verified</th><th scope="col">Pending</th>
      ${cols.includes("districts") ? '<th scope="col" class="kov-info" title="Distinct districts assigned to debtors in the row. Not additive.">Districts</th>' : ""}${cols.includes("areas") ? '<th scope="col" class="kov-info" title="Distinct areas assigned to debtors in the row. Not additive.">Areas</th>' : ""}</tr></thead>
      <tbody>${shown.map(line).join("")}</tbody>${territoryFilter ? "" : `<tfoot><tr><th scope="row">Total</th><td></td><td>${fmtInt(rows.sums.registered)}</td><td>${fmtInt(rows.sums.active)}</td><td>${fmtInt(rows.sums.activeVerified)}</td><td>${fmtInt(rows.sums.pending)}</td>${cols.map(() => "<td></td>").join("")}</tr></tfoot>`}</table></div>`
      : `<div class="kov-empty">${territoryFilter ? "Nothing matches your search." : `No ${esc(d.label.toLowerCase())} holds debtors yet.`}</div>`;
    const expand = hidden > 0 || territoryAll && rows.used.length > TERRITORY_ROWS ? `<button type="button" class="kov-btn" data-expand>${territoryAll ? "Show top " + TERRITORY_ROWS : `Show all ${fmtInt(rows.used.length)}`}</button>` : "";
    const check = reconNote(level);
    return card("territory", "Territorial network", `${fmtInt(rows.total)} configured`, `<div class="kov-tools">${tabs}${search}</div>${table}${expand}${unusedList(level, rows)}${check}`, { cls: "kov-span-12" });
  }

  function godownCard() {
    const rows = groupRows(model, "godown");
    const { agency, star } = agencyTypes(model);
    // Compact detail line under the name (instead of extra columns): agency network with its two exact constituents, then the non-additive distinct geography counts.
    const part = (value, type, metric, label, g) => (type && value > 0 ? count(value, { metric, dimension: "godown", id: g.id, typeId: type.id }, `${g.name} (${label}, active)`) : `<span class="kov-n ${value > 0 ? "" : "is-zero"}">${fmtInt(value)}</span>`);
    const detail = (g) => {
      const bits = [];
      if (g.activeAgencyNetwork > 0) bits.push(`<span class="kov-bit">Agency network <b>${fmtInt(g.activeAgencyNetwork)}</b> (Agency ${part(g.activeAgencies, agency, "active_agencies", "Agency", g)} + Star Agency ${part(g.activeStarAgencies, star, "active_star_agencies", "Star Agency", g)})</span>`);
      if (g.districts > 0 || g.areas > 0) bits.push(`<span class="kov-bit" title="Distinct assignments among this godown's debtors. Not additive.">Districts ${fmtInt(g.districts)} · Areas ${fmtInt(g.areas)}</span>`);
      return bits.length ? `<small class="kov-parent kov-detail">${bits.join("")}</small>` : "";
    };
    const line = (g) => `<tr class="${g.unassigned ? "is-unassigned" : ""}"><th scope="row"><span class="kov-name">${esc(g.name)}</span>${tag(g)}${g.parentName ? `<small class="kov-parent">${esc(g.parentName)}</small>` : ""}${nested(g.registered, rows.maxRegistered, g.activeVerified, `${fmtInt(g.activeVerified)} of ${fmtInt(g.registered)} active and verified`)}${detail(g)}</th>
      <td data-label="Registered">${count(g.registered, { metric: "registered", dimension: "godown", id: g.id }, `${g.name} (registered)`)}</td>
      <td data-label="Active">${count(g.active, { metric: "active", dimension: "godown", id: g.id }, `${g.name} (active)`)}</td>
      <td data-label="Active verified">${count(g.activeVerified, { metric: "active_verified", dimension: "godown", id: g.id }, `${g.name} (active verified)`)}</td>
      <td data-label="Pending">${count(g.pending, { metric: "pending", dimension: "godown", id: g.id }, `${g.name} (pending)`)}</td></tr>`;
    const t = rows.sums;
    const table = rows.used.length ? `<div class="kov-tw"><table class="kov-table kov-stack"><thead><tr><th scope="col">Godown</th><th scope="col">Registered</th><th scope="col">Active</th><th scope="col" title="Active, verified and validly classified">Active verified</th><th scope="col">Pending</th></tr></thead>
      <tbody>${rows.used.map(line).join("")}</tbody><tfoot><tr><th scope="row">Total<small class="kov-parent kov-detail"><span class="kov-bit">Agency network <b>${fmtInt(t.activeAgencyNetwork)}</b> (Agency ${fmtInt(t.activeAgencies)} + Star Agency ${fmtInt(t.activeStarAgencies)})</span></small></th><td data-label="Registered">${fmtInt(t.registered)}</td><td data-label="Active">${fmtInt(t.active)}</td><td data-label="Active verified">${fmtInt(t.activeVerified)}</td><td data-label="Pending">${fmtInt(t.pending)}</td></tr></tfoot></table></div>` : `<div class="kov-empty">No godown holds debtors yet.</div>`;
    return card("godown", "Godown-wise customer network", `${fmtInt(rows.total)} configured`, table + unusedList("godown", rows) + reconNote("godown"), { cls: "kov-span-6" });
  }

  const coverRow = (c, label, { drill, optional }) => {
    const p = ratio(c.recorded, c.denominator);
    return `<tr><th scope="row">${esc(label)}</th><td class="kov-w">${bar(c.recorded, c.denominator, `${fmtInt(c.recorded)} of ${fmtInt(c.denominator)} recorded`, p === 100 ? "ok" : "info")}</td>
      <td class="kov-pct">${fmtPct(p)}</td><td>${fmtInt(c.recorded)}</td>${optional ? `<td class="kov-info" title="Missing among existing profiles only">${fmtInt(c.missing)}</td>` : ""}<td>${count(optional ? c.registerMissing : c.missing, drill, `${label} not filled${optional ? " (all identities)" : ""}`)}</td></tr>`;
  };
  function mandatoryCard() {
    const s = model.summary;
    const rows = model.mandatory.map((c) => coverRow(c, FIELD_LABEL[c.field] || c.field, { drill: { field: c.field } })).join("");
    const den = model.mandatory[0]?.denominator ?? s.registered;
    const stat = (label, value, drill, hint) => `<li><span class="kov-stat-l">${esc(label)}</span><span class="kov-stat-v">${count(value, drill, label)}${hint ? `<small>${hint}</small>` : ""}</span></li>`;
    // Completeness bar: valid vs not valid, both of registered (validity of the whole hierarchy, not merely "filled").
    const valid = s.classification_valid, notValid = s.classification_incomplete;
    const completeness = `<div class="kov-seg kov-seg-sm" role="img" aria-label="Valid classification ${fmtInt(valid)}, not valid ${fmtInt(notValid)}, of ${fmtInt(s.registered)} registered">${valid > 0 ? `<i style="flex:${valid} 1 0;background:${TONE_VAR.ok}" title="Valid: ${fmtInt(valid)} (${pctOf(valid, s.registered)})"></i>` : ""}${notValid > 0 ? `<i style="flex:${notValid} 1 0;background:${TONE_VAR.warn}" title="Not valid: ${fmtInt(notValid)} (${pctOf(notValid, s.registered)})"></i>` : ""}</div>`;
    return card("mandatory", "Mandatory classification", `of ${fmtInt(den)} registered`, `${completeness}<ul class="kov-stats" aria-label="Classification validity">
        ${stat("Valid classification", valid, { metric: "classification_valid" }, pctOf(valid, s.registered))}
        ${stat("Not valid", notValid, { metric: "classification_incomplete" }, pctOf(notValid, s.registered))}
        ${stat("All six populated", s.all_fields_populated, null, "")}
        ${stat("Any of six missing", s.mandatory_missing, { metric: "mandatory_missing" }, pctOf(s.mandatory_missing, s.registered))}
        ${stat("Filled but invalid", s.invalid_populated, null, "")}</ul>
      <div class="kov-tw"><table class="kov-table"><thead><tr><th scope="col">Field</th><th scope="col" class="kov-w"><span class="kov-vh">Recorded</span></th><th scope="col">Recorded %</th><th scope="col">Recorded</th><th scope="col">Missing</th></tr></thead><tbody>${rows}</tbody></table></div>`, { cls: "kov-span-6" });
  }
  function optionalCard() {
    const rows = model.optional.map((c) => coverRow(c, FIELD_LABEL[c.field] || c.field, { drill: { field: c.field }, optional: true })).join("");
    const den = model.optional[0]?.denominator ?? model.summary.profiles;
    return card("optional", "Contact and business information", `optional · of ${fmtInt(den)} existing profiles`, `<div class="kov-tw"><table class="kov-table"><thead><tr><th scope="col">Field</th><th scope="col" class="kov-w"><span class="kov-vh">Recorded</span></th><th scope="col">Recorded %</th><th scope="col">Recorded</th>
      <th scope="col" class="kov-info" title="Missing among existing profiles only">In profiles</th><th scope="col" title="Missing across all identities, including those without a profile. Opens the matching register filter.">All identities</th></tr></thead><tbody>${rows}</tbody></table></div>`, { cls: "kov-span-6" });
  }

  function attentionCard() {
    const { open, clear } = attention(model);
    const body = open.length ? `<ul class="kov-att">${open.map(exRow).join("")}</ul>` : `<div class="kov-empty" role="status">${glyph("check", 15)} No exceptions to act on.</div>`;
    const ok = clear.length ? `<p class="kov-clear"><span>${glyph("check", 13)} Clear:</span> ${clear.map((i) => esc(i.label)).join(" · ")}</p>` : "";
    return card("attention", "Management exceptions", `${fmtInt(open.length)} to review`, body + ok, { cls: "kov-span-12" });
  }

  // Detail panels: one at a time, so the first screen stays short. Every card remains in the page (hidden panels are only not displayed).
  function detail() {
    const bar = `<div class="kov-views"><div class="kov-tabs" role="tablist" aria-label="Overview detail">${TABS.map(([id, label]) => `<button type="button" role="tab" class="kov-tab" id="kov-tab-${id}" data-tab="${id}" aria-controls="kov-panel-${id}" aria-selected="${id === tab}" tabindex="${id === tab ? 0 : -1}">${label}</button>`).join("")}</div><label class="kov-view-pick"><span class="kov-vh">Overview view</span><select data-tab-select aria-label="Overview view">${TABS.map(([id, label]) => `<option value="${id}"${id === tab ? " selected" : ""}>${label}</option>`).join("")}</select>${glyph("chevron", 16)}</label></div>`;
    const panel = (id, inner, extra = "") => `<div class="kov-grid kov-panel" role="tabpanel" id="kov-panel-${id}" aria-labelledby="kov-tab-${id}" data-panel="${id}"${tab === id ? "" : " hidden"}>${extra}${inner}</div>`;
    const view = (id, inner) => `<div class="kov-span-12" data-net="${id}"${net === id ? "" : " hidden"}>${inner}</div>`;
    const switcher = `<div class="kov-span-12 kov-netbar"><div class="kov-seg-tabs" role="radiogroup" aria-label="Network view">${[["types", "Debtor type"], ["godown", "Godown"], ["territory", "Territory"]].map(([id, label]) => `<button type="button" role="radio" aria-checked="${id === net}" class="kov-seg-tab ${id === net ? "is-on" : ""}" data-net-view="${id}">${label}</button>`).join("")}</div></div>`;
    return bar
      + panel("status", lifecycleCard())
      + panel("network", view("types", typeCard()) + view("godown", godownCard()) + view("territory", territoryCard()), switcher)
      + panel("classification", mandatoryCard() + optionalCard())
      + panel("exceptions", attentionCard());
  }
  // Show the card's panel (and network view), then optionally focus its heading.
  function reveal(cardId) {
    const [t, n] = CARD_TAB[cardId] || ["status"];
    tab = t; if (n) net = n; render();
    const h = host.querySelector(`[data-card="${cardId}"] h2`);
    if (h) { h.tabIndex = -1; h.scrollIntoView({ block: "nearest" }); h.focus({ preventScroll: true }); }
  }

  // ---------------------------------------------------------------- render ----------------------------------------------
  function render() {
    if (disposed) return;
    // No manual refresh in the ready state: the snapshot refreshes itself (entry, expiry, mutation). A discreet timestamp stays; Retry appears only on failure.
    const stamp = model ? `<span class="kov-stamp">${refreshing ? `<span class="kyc-spin" aria-hidden="true"></span><span class="kov-vh" role="status">Updating</span>` : ""}<span class="kov-asof" title="Retrieved at this time as one consistent snapshot. Not a historical reporting date.">Retrieved ${esc(fmtAsOf(model.asOf))}</span></span>` : "";
    let body;
    if (status === "loading" || status === "idle") body = `<div class="kyc-state" role="status"><span class="kyc-spin"></span> Loading overview…</div>`;
    else if (!model) body = `<div class="kyc-state is-error" role="alert">${esc(message)} <button type="button" class="kyc-btn" data-ov="refresh">Retry</button></div>`;
    else {
      body = `${refreshError ? `<div class="kyc-state is-error kov-banner" role="alert">${esc(refreshError)} Showing the snapshot retrieved ${esc(fmtAsOf(model.asOf))}. <button type="button" class="kyc-btn" data-ov="refresh">Retry</button></div>` : ""}
        <div class="kov-grid" ${refreshing ? 'aria-busy="true"' : ""}>${summaryCard()}</div>${isEmpty(model) ? "" : detail()}`;
    }
    // Keep the typed filter and scroll position across re-renders.
    const focused = host.querySelector("[data-find]") === document.activeElement;
    const top = host.querySelector(".kov-scroll")?.scrollTop || 0;
    host.innerHTML = `<div class="kov-scroll"><h2 class="kov-vh">Overview. Counts only, no financial data.</h2>${stamp ? `<div class="kov-bar-top">${stamp}</div>` : ""}${body}</div>`;
    const scroller = host.querySelector(".kov-scroll"); if (scroller) scroller.scrollTop = top;
    if (focused) { const input = host.querySelector("[data-find]"); input?.focus(); input?.setSelectionRange?.(input.value.length, input.value.length); }
  }

  // ---------------------------------------------------------------- events ----------------------------------------------
  on(host, "click", (event) => {
    const t = event.target;
    host.querySelectorAll("details.kov-help[open]").forEach((d) => { if (!d.contains(t)) d.open = false; });
    const drill = t.closest("[data-drill]");
    if (drill) { try { const state = drillState(JSON.parse(drill.dataset.drill)); if (state) onDrill?.(state, drill.getAttribute("title") || ""); } catch { /* malformed link: ignore */ } return; }
    if (t.closest("[data-ov=refresh]")) { load({ keep: !!model }); return; }
    const jump = t.closest("[data-jump]");
    if (jump) { reveal(jump.dataset.jump); return; }
    const tabBtn = t.closest("[data-tab]");
    if (tabBtn) { tab = tabBtn.dataset.tab; render(); host.querySelector(`[data-tab="${tab}"]`)?.focus(); return; }
    const netBtn = t.closest("[data-net-view]");
    if (netBtn) { net = netBtn.dataset.netView; render(); host.querySelector(`[data-net-view="${net}"]`)?.focus(); return; }
    const lvl = t.closest("[data-level]");
    if (lvl) { level = lvl.dataset.level; territoryAll = false; territoryFilter = ""; render(); host.querySelector(`[data-level="${level}"]`)?.focus(); return; }
    if (t.closest("[data-expand]")) { territoryAll = !territoryAll; render(); return; }
  });
  on(host, "change", (event) => { const sel = event.target.closest?.("[data-tab-select]"); if (sel) { tab = sel.value; render(); host.querySelector("[data-tab-select]")?.focus(); } });
  on(host, "input", (event) => { if (event.target.matches?.("[data-find]")) { territoryFilter = event.target.value; territoryAll = true; render(); } });
  on(host, "toggle", (event) => { const key = event.target?.dataset?.unused; if (key) unusedOpen[key] = event.target.open; }, true);
  on(host, "keydown", (event) => {
    if (event.key === "Escape") { const open = host.querySelector("details.kov-help[open]"); if (open) { open.open = false; open.querySelector("summary")?.focus(); return; } }
    const tabEl = event.target.closest?.("[data-tab]");
    if (tabEl && ["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const ids = TABS.map(([id]) => id), i = ids.indexOf(tab);
      tab = event.key === "Home" ? ids[0] : event.key === "End" ? ids[ids.length - 1] : ids[(i + (event.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length];
      render(); host.querySelector(`[data-tab="${tab}"]`)?.focus(); return;
    }
    const radio = event.target.closest?.("[data-level]");
    if (!radio || !["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const i = TERRITORY_LEVELS.indexOf(level), step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    level = TERRITORY_LEVELS[(i + step + TERRITORY_LEVELS.length) % TERRITORY_LEVELS.length]; territoryAll = false; territoryFilter = ""; render(); host.querySelector(`[data-level="${level}"]`)?.focus();
  });

  render();
  return {
    // Called whenever the section is shown: loads on first entry and again after a mutation made the snapshot stale.
    show() {
      const entering = !active; active = true;
      const expired = !!model && now() - loadedAt > SNAPSHOT_REUSE_MS;
      if (status === "idle" || (entering && (stale || expired || (!model && status !== "loading")))) load({ keep: !!model });
    },
    hide() { active = false; },
    // A successful debtor or master change makes the snapshot stale; it reloads immediately when visible, else on next entry.
    invalidate() { stale = true; if (active && status !== "idle") load({ keep: !!model }); },
    refresh() { return load({ keep: !!model }); },
    getState: () => ({ status, model, tab, net, level, refreshing, stale, loadedAt }),
    dispose() { disposed = true; seq++; off.forEach((fn) => fn()); host.replaceChildren(); host.classList.remove("kov"); },
  };
}
