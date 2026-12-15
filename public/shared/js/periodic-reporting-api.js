// Periodic Management Reporting — authenticated RPC layer.
// Only the six deployed ei_periodic_*_v1 RPCs (and ei_capabilities for access) are called, always with the signed-in user's session.
// No service credential exists here. Reads may be retried by the person; the version-creating generation call is NEVER retried.
import { GENERATION_CLIENT_TIMEOUT_MS, READ_TIMEOUT_MS, classifyError, parseLossless, validatePagedRows, canonical, fingerprint, DecimalToken } from "./periodic-reporting-contract.js?v=20261217-pr3";

export class ReportError extends Error {
  constructor(info, cause) { super(info.message); this.name = "ReportError"; Object.assign(this, info); this.cause = cause; }
}

// transport({ name, args, token, signal, lossless }) -> { status, text }  (injectable for tests)
export function browserTransport({ url, key }) {
  return async ({ name, args, token, signal }) => {
    const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: "POST", signal,
      headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", "Content-Profile": "public", "Accept-Profile": "public" },
      body: JSON.stringify(args || {}),
    });
    return { status: res.status, text: await res.text() };
  };
}

export function createReportApi({ getToken, transport, now = () => Date.now() }) {
  let generating = null; // single-flight guard for the version-creating call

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
  const section = (kind, end, key, limit = 50, offset = 0, o = {}) => call("ei_periodic_report_section_v1", { p_kind: kind, p_end: end, p_section: key, p_limit: limit, p_offset: offset }, { ...o, lossless: kind === "wip" });
  const retrieveManifest = (snapshot, o) => call("ei_periodic_page_v1", { p_snapshot: snapshot, p_section: null, p_limit: 100, p_offset: 0 }, { ...o, lossless: o?.lossless });
  const publish = (snapshot, o) => call("ei_periodic_publish_v1", { p_snapshot: snapshot }, { ...o, timeoutMs: 20000 });

  // Explicit generation. One request at a time, never retried. Returns { snapshot, ms }.
  async function generate(kind, end) {
    if (generating) throw new ReportError({ kind: "busy", title: "Generation already running", message: "A report is already being generated. Wait for it to finish.", retryRead: false });
    generating = { kind, end, startedAt: now() };
    try {
      const { data, ms } = await call("ei_periodic_generate_v1", { p_kind: kind, p_end: end }, { timeoutMs: GENERATION_CLIENT_TIMEOUT_MS });
      const id = typeof data === "string" ? data : null;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || "")) throw new ReportError({ kind: "unknown", title: "Unexpected response", message: "Generation returned something other than a snapshot identifier.", retryRead: false, unknownOutcome: true });
      return { snapshot: id, ms };
    } finally { generating = null; }
  }
  const isGenerating = () => !!generating;

  // Frozen retrieval: manifest, then every section in page order until page_more is false. Returns the assembled document.
  // onProgress({ done, total, section }) reports real counts of sections finished (not a percentage of time).
  async function retrieveFrozen(snapshot, { onProgress, signal, concurrency = 3, pageSize = 200 } = {}) {
    const lossless = null;
    const first = await retrieveManifest(snapshot, { signal });
    const manifest = first.data;
    if (!manifest || manifest.generation_state !== "FROZEN" || !manifest.sections || typeof manifest.sections !== "object") throw new ReportError({ kind: "unknown", title: "Not a frozen document", message: "The snapshot did not return a frozen manifest.", retryRead: true });
    const kind = manifest.kind;
    const keys = Object.keys(manifest.sections);
    const wip = kind === "wip";
    const sections = {};
    const pagesLog = {};
    let done = 0, bytes = first.bytes, calls = 1, serverMs = first.ms;
    const readSection = async (key) => {
      const pages = [];
      let offset = 0;
      for (;;) {
        const r = await call("ei_periodic_page_v1", { p_snapshot: snapshot, p_section: key, p_limit: pageSize, p_offset: offset }, { signal, lossless: wip });
        bytes += r.bytes; calls++; serverMs += r.ms;
        const p = r.data;
        if (!p || p.snapshot_id !== snapshot) throw new ReportError({ kind: "unknown", title: "Mismatched page", message: `A page for ${key} did not belong to this snapshot, so the document was discarded.`, retryRead: true });
        pages.push(p);
        const rows = p?.data?.rows;
        if (!Array.isArray(rows) || p.page_more !== true) break;
        if (rows.length === 0) throw new ReportError({ kind: "incomplete", title: "Incomplete document", message: `Section ${key} returned an empty page while more rows were announced.`, retryRead: true });
        offset += rows.length;
      }
      const hasRows = Array.isArray(pages[0]?.data?.rows);
      if (hasRows) {
        const v = validatePagedRows(pages);
        if (!v.ok) throw new ReportError({ kind: "incomplete", title: "Incomplete document", message: `Section ${key}: ${v.reason}. The export was rejected.`, retryRead: true });
      }
      const head = pages[0];
      const merged = { ...head };
      delete merged.page_more; delete merged.page_total; delete merged.limit; delete merged.offset;
      if (hasRows) merged.data = { ...head.data, rows: pages.flatMap((p) => p.data.rows) };
      pagesLog[key] = { pages: pages.length, rows: hasRows ? merged.data.rows.length : null, total: hasRows ? head.page_total ?? null : null };
      sections[key] = merged;
      onProgress?.({ done: ++done, total: keys.length, section: key });
    };
    // sections load in parallel up to `concurrency`; pages within a section are strictly sequential.
    const queue = [...keys];
    const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => { while (queue.length) await readSection(queue.shift()); });
    await Promise.all(workers);
    // manifest order is the server's; rebuild in that order
    const ordered = {};
    for (const k of keys) ordered[k] = sections[k];
    const doc = { ...manifest, sections: ordered };
    const fp = fingerprint(canonical(doc));
    return { doc, meta: { pages: pagesLog, calls, bytes, serverMs, fingerprint: fp } };
  }

  return { call, context, section, publish, generate, isGenerating, retrieveManifest, retrieveFrozen };
}

// Build the live transport/token pair from the shared Supabase client.
export function liveApi(supabase) {
  const url = supabase.supabaseUrl, key = supabase.supabaseKey;
  const getToken = async () => { const { data } = await supabase.auth.getSession(); return data?.session?.access_token || null; };
  return createReportApi({ getToken, transport: browserTransport({ url, key }) });
}
export { DecimalToken };
