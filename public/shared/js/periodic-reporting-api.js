// Periodic Management Reporting — authenticated RPC layer.
// Only deployed ei_periodic_* read RPCs (context, section, on-demand document), ei_capabilities and the two deployed material-readiness RPCs
// (ei_material_readiness_status_v1: a 2.7 KB read; ei_material_readiness_request_refresh_v1: only when the reader asks for it) are called, always with the signed-in user's session.
// No service credential exists here. Nothing is created, stored or published on the server.
import { GENERATION_CLIENT_TIMEOUT_MS as DOCUMENT_CLIENT_TIMEOUT_MS, READ_TIMEOUT_MS, classifyError, parseLossless, DecimalToken } from "./periodic-reporting-contract.js?v=20261226-pr36";

// R3 payload compaction (DEFAULTS_V1): the server sends each repeated row value once as a default and only the differing values per row. This restores the exact original rows,
// once, where the response is received, so every consumer (screen, detail, briefing, PDF, infographic, exports) reads ordinary rows. Nothing is dropped; a block that is not in the
// documented form is refused whole rather than guessed.
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function restoreRow(row, d) {
  if (!isObj(row) || !isObj(d)) throw new Error("compacted row malformed");
  const out = { ...(isObj(d.p) ? d.p : {}), ...row };
  for (const [k, child] of Object.entries(isObj(d.n) ? d.n : {})) out[k] = restoreRow(isObj(row[k]) ? row[k] : {}, child);
  return out;
}
function restoreRows(holder) {
  if (!isObj(holder) || holder.rows_encoding === undefined) return holder;
  if (holder.rows_encoding !== "DEFAULTS_V1" || !Array.isArray(holder.rows) || !isObj(holder.row_defaults)) throw Object.assign(new Error("The report rows were in an unknown compact form."), { code: "BAD_ENCODING" });
  const { row_defaults: d, rows_encoding: _e, rows, ...rest } = holder;
  return { ...rest, rows: rows.map((r) => restoreRow(r, d)) };
}
export function expandSectionData(data) {
  if (!isObj(data)) return data;
  let out = restoreRows(data);
  for (const k of ["blocker_evidence", "independent_material_evidence"]) if (isObj(out[k]) && out[k].rows_encoding !== undefined) out = { ...out, [k]: restoreRows(out[k]) };
  return out;
}
export function expandSection(sec) { return isObj(sec) && isObj(sec.data) ? { ...sec, data: expandSectionData(sec.data) } : sec; }
export function expandDocument(doc) {
  if (!isObj(doc) || !isObj(doc.sections)) return doc;
  const sections = {};
  for (const [k, v] of Object.entries(doc.sections)) sections[k] = expandSection(v);
  return { ...doc, sections };
}

export class ReportError extends Error {
  constructor(info, cause) { super(info.message); this.name = "ReportError"; Object.assign(this, info); this.cause = cause; }
}

// This client restores DEFAULTS_V1 rows, so it asks for them with X-Report-Encoding. A caller without the header (older cached clients, Electron installations, scripts) is served the original representation.
// transport({ name, args, token, signal, lossless }) -> { status, text }  (injectable for tests)
export function browserTransport({ url, key }) {
  return async ({ name, args, token, signal }) => {
    const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST", signal,
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", "Content-Profile": "public", "Accept-Profile": "public", "X-Report-Encoding": "defaults-v1" },
      body: JSON.stringify(args || {}),
    });
    return { status: res.status, text: await res.text() };
  };
}

// Periodic Management Reporting has no overdue-batch concept: alert rows about past-due or overdue work are not presented (the source system keeps them).
const OVERDUE = /past[\s_.-]?due|overdue|wip[\s_.-]*due/i;
export function withoutOverdueAlerts(doc) {
  const rows = doc?.sections?.alerts?.data?.rows;
  if (!Array.isArray(rows)) return doc;
  const keep = rows.filter((r) => !OVERDUE.test([r?.key, r?.label, r?.title].map((x) => String(x ?? "")).join(" ")));
  if (keep.length === rows.length) return doc;
  doc.sections.alerts.data.rows = keep;
  return doc;
}
export function createReportApi({ getToken, transport, now = () => Date.now() }) {
  async function call(name, args, { timeoutMs = READ_TIMEOUT_MS, lossless = false, signal } = {}) {
    const token = await getToken();
    if (!token) throw new ReportError({ kind: "session", title: "Signed out", message: "Your session has ended. Sign in again.", clearState: true, retryRead: false });
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
    const onAbort = () => ctl.abort();
    signal?.addEventListener?.("abort", onAbort);
    const started = now();
    try {
      const { status, text } = await transport({ name, args, token, signal: ctl.signal, lossless });
      const ms = now() - started;
      let body = null;
      try { body = text ? (lossless && status < 300 ? parseLossless(text) : JSON.parse(text)) : null; } catch { body = null; if (status < 300) throw Object.assign(new Error("The server returned an unreadable response."), { code: "BAD_JSON", status }); }
      if (status >= 300) throw Object.assign(new Error(body?.message || `HTTP ${status}`), { code: body?.code || "", status, details: body?.details, hint: body?.hint });
      return { data: body, ms, bytes: text.length };
    } catch (e) {
      if (e instanceof ReportError) throw e;
      const info = classifyError(timedOut ? Object.assign(e, { timedOut: true }) : e);
      throw new ReportError(info, e);
    } finally { clearTimeout(timer); signal?.removeEventListener?.("abort", onAbort); }
  }

  const context = (kind, end, o) => call("ei_periodic_report_context_v1", { p_kind: kind, p_end: end }, o);
  const section = async (kind, end, key, limit = 50, offset = 0, o = {}) => { const r = await call("ei_periodic_report_section_v1", { p_kind: kind, p_end: end, p_section: key, p_limit: limit, p_offset: offset }, { ...o, lossless: kind === "wip" }); return { ...r, data: expandSection(r.data) }; };
  // The requirement quantities (R3): one on-demand read after the report, from the procurement planner; never part of the document so the document keeps its time budget.
  const materialQuantities = (kind, end, o) => section(kind, end, "material_quantities", 200, 0, o);
  // On-demand complete read of one section: pages of 200 rows until the server says there are no more. Nothing is stored on the server.
  // A section is accepted only when the rows received equal the server's total; otherwise the read is rejected, never silently shortened.
  async function sectionAll(kind, end, key, { signal, pageSize = 200 } = {}) {
    const pages = []; let offset = 0;
    for (;;) {
      const { data } = await section(kind, end, key, pageSize, offset, { signal });
      pages.push(data);
      const rows = data?.data?.rows;
      if (!Array.isArray(rows) || data.data.has_more !== true) break;
      if (rows.length === 0) throw new ReportError({ kind: "incomplete", title: "Incomplete section", message: `Section ${key} returned an empty page while more rows were announced.`, retryRead: true });
      offset += rows.length;
    }
    const head = pages[0];
    if (!Array.isArray(head?.data?.rows)) return head;
    const all = pages.flatMap((p) => p.data.rows), total = head.data.total_rows;
    if (total !== null && total !== undefined && all.length !== Number(total)) throw new ReportError({ kind: "incomplete", title: "Incomplete section", message: `Section ${key}: received ${all.length} rows but the server reported ${total}. The section was rejected.`, retryRead: true });
    return { ...head, offset: 0, data: { ...head.data, rows: all, has_more: false } };
  }
  // The complete on-demand document: one transient read, issuer/export rights enforced by the server, nothing stored. Reused for every format.
  // stages is sent only for the manufacturing statement (kind "wip"), only as a non-empty subset of the three canonical stage tokens; never for daily, weekly or monthly.
  const STAGE_TOKENS = ["WIP", "FG_BULK", "BOTTLED"];
  const cleanStages = (stages) => { if (!Array.isArray(stages) || !stages.length || stages.some((x) => !STAGE_TOKENS.includes(x)) || new Set(stages).size !== stages.length) throw Object.assign(new Error("Choose at least one valid manufacturing stage."), { code: "22023" }); return STAGE_TOKENS.filter((t) => stages.includes(t)); };
  async function document(kind, end, { signal, stages } = {}) {
    const args = { p_kind: kind, p_end: end };
    if (kind === "wip") args.p_stages = cleanStages(stages || STAGE_TOKENS);
    else if (stages !== undefined) throw Object.assign(new Error("Stages apply only to the manufacturing statement."), { code: "22023" });
    const { data, ms, bytes } = await call("ei_periodic_report_document_v1", args, { timeoutMs: DOCUMENT_CLIENT_TIMEOUT_MS, lossless: kind === "wip", signal });
    return { doc: withoutOverdueAlerts(expandDocument(data)), ms, bytes };
  }
  // The material evidence's own status (small, cheap): lets a reader re-check readiness without reading the report again. The request is an explicit user action; the server rate-limits it.
  const readiness = (o) => call("ei_material_readiness_status_v1", {}, o);
  const requestRefresh = (reason = "REPORT_READER_REQUEST", o) => call("ei_material_readiness_request_refresh_v1", { p_reason: reason }, o);
  return { call, context, section, sectionAll, document, readiness, requestRefresh, materialQuantities };
}

// Build the live transport/token pair from the shared Supabase client.
export function liveApi(supabase) {
  const url = supabase.supabaseUrl, key = supabase.supabaseKey;
  const getToken = async () => { const { data } = await supabase.auth.getSession(); return data?.session?.access_token || null; };
  return createReportApi({ getToken, transport: browserTransport({ url, key }) });
}
export { DecimalToken };
