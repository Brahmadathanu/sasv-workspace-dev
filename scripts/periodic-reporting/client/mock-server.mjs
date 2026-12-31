// In-memory model of the six ei_periodic_*_v1 RPCs (semantics of migration 20261215174138). Used only by client tests and
// the fixture preview. It returns raw HTTP-shaped { status, text } so the client's real transport, error mapping and lossless
// parsing are exercised. It is a SIMULATION: it does not prove production behaviour.
import { buildSections, wipDoc, bankDoc, deptDoc, ctxFor, capsPreset, withSupply, withIndicators } from "./fixtures.mjs";
const STAGE_OK = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => ["WIP", "FG_BULK", "BOTTLED"].includes(x)) && new Set(a).size === a.length;

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
const toText = (v) => JSON.stringify(v).replace(/\{"__t":"([^"]+)"\}/g, "$1"); // bare numeric tokens for WIP
const err = (status, code, message) => ({ status, text: JSON.stringify({ code, message, details: null, hint: null }) });
const ok = (body) => ({ status: 200, text: toText(body) });

export function createMock(opts = {}) {
  const st = { quantities: opts.quantities || null, quantityDelayMs: opts.quantityDelayMs || 0, failQuantities: opts.failQuantities || null, caps: opts.caps || "issuer", generateDelayMs: opts.generateDelayMs ?? 0, calls: [], snapshots: new Map(), seq: 0, wipState: opts.wipState || "none", failGenerate: null, failDocument: null, documentDelayMs: opts.documentDelayMs ?? 0, withheld: opts.withheld || [], withoutCosting: !!opts.withoutCosting, now: opts.now || "2026-12-15T23:13:45+05:30", pageFailAt: null, staleEvidence: opts.staleEvidence || null, readiness: opts.readiness || null, noRequestRight: !!opts.noRequestRight };
  const clock = () => new Date().toISOString();
  const kindOk = (kind, end) => {
    if (!["daily", "weekly", "monthly", "wip"].includes(kind) || !isDate(end)) return false;
    if (end >= new Date(Date.now() + 19800000).toISOString().slice(0, 10)) return false; // open periods (IST today)
    const d = new Date(end + "T00:00:00Z");
    if (kind === "weekly") return d.getUTCDay() === 0;
    if (kind === "monthly" || kind === "wip") return new Date(d.getTime() + 86400000).getUTCDate() === 1;
    return true;
  };
  const sectionsFor = (kind, end, stages) => (kind === "wip" && st.wipState === "bank" ? bankDoc(end, stages || ["WIP", "FG_BULK", "BOTTLED"]) : kind === "wip" && st.wipState.startsWith("dept") ? deptDoc(end, stages || ["WIP", "FG_BULK", "BOTTLED"], st.wipState === "dept" ? "full" : st.wipState.slice(5)) : kind === "wip" ? wipDoc(end, st.wipState === "certified" ? "certified" : st.wipState === "partial" ? "partial" : "none") : buildSections(kind, end, { withheld: st.withheld, withoutCosting: st.withoutCosting, gates: opts.gates || "full", categoryEvidence: !!opts.categoryEvidence, namedSku: opts.namedSku || false, unassigned: !!opts.unassigned, blockers: opts.blockers === undefined ? "full" : opts.blockers, contract: opts.contract || "new", evidence: opts.evidence === undefined ? "full" : opts.evidence, queue: opts.queue !== false, final: !!opts.final, ind: !!opts.ind, activity: opts.activity || null }));
  const slice = (sec, limit, offset) => {
    if (!Array.isArray(sec?.data?.rows)) return { ...sec, limit, offset };
    const rows = sec.data.rows;
    return { ...sec, limit, offset, data: { ...sec.data, rows: rows.slice(offset, offset + limit), total_rows: sec.data.total_rows ?? rows.length, has_more: offset + limit < rows.length } };
  };
  async function handle(name, args = {}) {
    st.calls.push({ name, args, at: Date.now() });
    const caps = capsPreset(st.caps);
    if (name === "ei_capabilities") return ok(st.eiCaps ? capsPreset(st.eiCaps) : caps); // eiCaps: what the lens saw at mount, when it differs from the server context read
    // the two deployed material-readiness RPCs (small status read; explicit refresh request). st.readiness is the status the server would return; absent = not deployed.
    if (name === "ei_material_readiness_status_v1") return st.readiness ? ok(st.readiness) : err(404, "42883", "function does not exist");
    if (name === "ei_material_readiness_request_refresh_v1") return st.readiness && !st.noRequestRight ? ok({ ...st.readiness, refresh_requested_at: clock(), request_state: "QUEUED_FOR_NEXT_MINUTE_TICK" }) : err(403, "42501", "Edit right required");
    if (!name.startsWith("ei_periodic_")) return err(404, "42883", `function ${name} does not exist`);
    if (st.caps === "denied" || (!caps.entry.view)) return err(403, "42501", "Reporting access denied");
    if (name === "ei_periodic_report_context_v1") {
      if (!kindOk(args.p_kind, args.p_end)) return err(400, "22023", "Invalid closed reporting period");
      return ok({ ...ctxFor(args.p_kind, args.p_end), capabilities: caps });
    }
    if (name === "ei_periodic_report_section_v1") {
      if (!kindOk(args.p_kind, args.p_end)) return err(400, "22023", "Invalid closed reporting period");
      if (!(args.p_limit >= 1 && args.p_limit <= 200) || args.p_offset < 0 || args.p_offset > 20000) return err(400, "22023", "Invalid page");
      if (args.p_section === "material_quantities" && st.quantityDelayMs) await new Promise((r) => setTimeout(r, st.quantityDelayMs));
      if (args.p_section === "material_quantities" && st.failQuantities) return st.failQuantities;
      if (args.p_section === "material_quantities" && st.quantities) return ok(st.quantities); // the on-demand requirement quantities (R3); absent = an older server
      const { S } = sectionsFor(args.p_kind, args.p_end);
      if ((args.p_kind === "wip") !== (args.p_section === "wip") || !S[args.p_section]) return err(400, "22023", "Invalid section");
      return ok(slice(S[args.p_section], args.p_limit, args.p_offset));
    }
    if (name === "ei_periodic_generate_v1") {
      if (!kindOk(args.p_kind, args.p_end)) return err(400, "22023", "Invalid closed reporting period");
      if (st.caps === "viewer") return err(403, "42501", "Reporting access denied");
      if (st.failGenerate) { const f = st.failGenerate; if (f.delayMs) await new Promise((r) => setTimeout(r, f.delayMs)); return f.response; }
      if (args.p_kind === "wip" && st.wipState !== "certified") return err(400, "55000", "Approved reconciled close required");
      if (st.generateDelayMs) await new Promise((r) => setTimeout(r, st.generateDelayMs));
      const { c, S } = sectionsFor(args.p_kind, args.p_end);
      const id = uuid(++st.seq);
      st.snapshots.set(id, { ...c, sections: S, snapshot_id: id, generation_state: "FROZEN", audience: "ISSUER_ONLY", published_at: null, publication_state: "DRAFT", generated_at: clock() });
      return ok(id);
    }
    if (name === "ei_periodic_report_document_v1") {
      // One complete, non-persistent document: the generation permissions, no snapshot, no publication, no stored state (migration 20261216105254).
      if (!kindOk(args.p_kind, args.p_end)) return err(400, "22023", "Invalid closed reporting period");
      if (st.caps === "viewer") return err(403, "42501", "Reporting access denied");
      if (st.failDocument) { const f = st.failDocument; if (f.delayMs) await new Promise((r) => setTimeout(r, f.delayMs)); return f.response; }
      if (args.p_kind === "wip" && args.p_stages !== undefined && !STAGE_OK(args.p_stages)) return err(400, "22023", "Invalid manufacturing stage selection");
      if (args.p_kind !== "wip" && args.p_stages !== undefined) return err(400, "22023", "Stages apply only to the manufacturing statement");
      if (args.p_kind === "wip" && !["certified", "bank"].includes(st.wipState) && !st.wipState.startsWith("dept")) return err(400, "55000", "Approved reconciled close required");
      if (st.documentDelayMs) await new Promise((r) => setTimeout(r, st.documentDelayMs));
      const { c, S } = sectionsFor(args.p_kind, args.p_end, args.p_stages);
      const { publication_state: _p, ...cc } = c;
      if (st.staleEvidence) { const ev = S.material_shortages?.data?.independent_material_evidence; if (ev) { ev.state = st.staleEvidence; ev.freshness = { ...(ev.freshness || {}), freshness_state: st.staleEvidence, evidence_current: false, calculated_at: "2026-12-25T02:50:00+00:00", source_changed_at: "2026-12-25T03:10:00+00:00", operational_health: { tick_ok: true, scheduled_refresh_ok: true } }; } }
      return ok({ ...cc, sections: S, generation_state: "ON_DEMAND", audience: "REQUESTER_ONLY", generated_at: clock() });
    }
    const doc = st.snapshots.get(args.p_snapshot);
    if (!doc) return err(403, "42501", "Reporting access denied");
    if (name === "ei_periodic_publish_v1") { if (!doc.published_at) { doc.published_at = new Date().toISOString().replace("Z", "+00:00"); doc.publication_state = "PUBLISHED"; } return ok(doc.published_at); }
    if (name === "ei_periodic_retrieve_v1") return ok(doc);
    if (name === "ei_periodic_page_v1") {
      const { sections, ...head } = doc;
      if (args.p_section === null || args.p_section === undefined) {
        return ok({ ...head, sections: Object.fromEntries(Object.entries(sections).map(([k, v]) => { const { data, ...rest } = v; return [k, rest]; })) });
      }
      if (!(args.p_limit >= 1 && args.p_limit <= 200) || args.p_offset < 0) return err(400, "22023", "Invalid page");
      const part = sections[args.p_section];
      if (!part) return err(400, "22023", "Invalid section");
      if (st.pageFailAt != null && args.p_offset >= st.pageFailAt && Array.isArray(part?.data?.rows)) return err(500, "XX000", "simulated page failure");
      if (Array.isArray(part?.data?.rows)) {
        const rows = part.data.rows, n = rows.length;
        return ok({ ...part, data: { ...part.data, rows: rows.slice(args.p_offset, args.p_offset + args.p_limit) }, snapshot_id: args.p_snapshot, limit: args.p_limit, offset: args.p_offset, page_total: n, page_more: n > args.p_offset + args.p_limit });
      }
      return ok({ ...part, snapshot_id: args.p_snapshot, limit: args.p_limit, offset: args.p_offset, page_total: null, page_more: false });
    }
    return err(404, "42883", "unknown function");
  }
  // opts.supply (issue #641): serve the P4 material contract on the document, and its procurement breakdown on the on-demand quantities section.
  const served = async (name, args = {}) => {
    if (opts.supply && name === "ei_periodic_report_section_v1" && args.p_section === "material_quantities") {
      if (st.failQuantities || st.quantityDelayMs) { if (st.quantityDelayMs) await new Promise((r) => setTimeout(r, st.quantityDelayMs)); if (st.failQuantities) { st.calls.push({ name, args, at: Date.now() }); return st.failQuantities; } }
      st.calls.push({ name, args, at: Date.now() });
      return ok(withSupply({ sections: { material_shortages: { data: {} } } }, opts.supply).sections.material_quantities);
    }
    const r = await handle(name, args);
    if (!opts.supply || r.status !== 200 || name !== "ei_periodic_report_document_v1") return r;
    const d = JSON.parse(r.text);
    return d.sections?.material_shortages?.data ? ok(((x) => (opts.indicators ? withIndicators(x) : x))(withSupply(d, { ...opts.supply, access: "none" }))) : r;
  };
  const transport = async ({ name, args }) => served(name, args);
  return { st, handle: served, transport };
}
