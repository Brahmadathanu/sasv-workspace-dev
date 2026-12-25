/**
 * A small MOCK of the Stage 1 server's documented QC rules (suites 24 and 25), shared by the node contract tests and the browser test.
 * It proves client behaviour only; the database rules are proven by the server branch's PG16/PG17 suites.
 */
export const NA_CODE = "NOT_APPLICABLE";
export const OPTIONS = [
  { term_id: 1, code: "ACCELERATED_3_MONTH", label: "(3) Month Accelerated Stability" },
  { term_id: 4, code: "OTHER", label: "Others" },
  { term_id: 9, code: NA_CODE, label: "N/A" },
];
/**
 * `cfg` may be shared between several servers (the fixture preview runs one per fixture product); `idPrefix` keeps study ids unique across them.
 * `seed` pre-loads studies: [{ payload, status, report: 'VERIFIED_BYTES'|'REGISTERED_UNVERIFIED'|'BYTES_MISMATCH'|'RESERVED'|null, designated }].
 */
export function fakeServer({ klass, cfg: sharedCfg, idPrefix = "p", seed = [] }) {
  const cfg = sharedCfg || { labsFail: false, labsEmpty: false, frozen: false, reportState: null, canCheck: null };
  const preps = []; const log = []; let head = null; let seq = 0; let rv = 0;
  for (const s of seed) {
    const p = { preparation_id: `${idPrefix}${preps.length + 1}`, source_key: `fixture:${idPrefix}${preps.length + 1}`, row_version: 1, preparation_status: s.status || "REVIEW_REQUIRED", draft_payload: s.payload, report: s.report ? { state: s.report } : null };
    preps.push(p); if (s.designated || (!head && s.designated !== false)) { head = p.preparation_id; seq = 1; }
  }
  const reportOf = (p) => {
    const rs = cfg.reportState || p.report?.state;
    return { reservation_id: `r-${p.preparation_id}`, status: rs === "RESERVED" ? "RESERVED" : "REGISTERED", integrity_status: rs === "VERIFIED_BYTES" ? "VERIFIED_BYTES" : rs === "BYTES_MISMATCH" ? "BYTES_MISMATCH" : "UNVERIFIED_BYTES",
      expected_file_name: "FIXTURE_REPORT_V01.pdf", verified_sha256: rs === "VERIFIED_BYTES" ? "f".repeat(64) : null,
      can_check: rs === "REGISTERED_UNVERIFIED" && (cfg.canCheck !== null && cfg.canCheck !== undefined ? cfg.canCheck : !cfg.frozen) };
  };
  const err = (code, message) => ({ data: null, error: { code, message } });
  const rpc = async (name, a) => {
    log.push([name, a]);
    const isNa = (p) => String(p?.testing_protocol_term_id) === "9";
    switch (name) {
      case "rpc_eaushadhi_qc_protocol_options_v1": return { data: OPTIONS, error: null };
      case "rpc_eaushadhi_qc_portal_laboratory_options_v1": return cfg.labsFail ? err("57014", "statement timeout") : { data: cfg.labsEmpty ? [] : [{ label: "Test Laboratory" }], error: null };
      case "rpc_eaushadhi_qc_preparation_read_v1": return { data: preps.map((p) => ({ ...p })), error: null };
      case "rpc_eaushadhi_document_state_v1": return { data: {
        product_class: klass, limits: { max_bytes: 2097152 }, canonical_freeze: { frozen: cfg.frozen },
        designation: head ? { preparation_id: head, designation_seq: seq, locked_by_portal_entry: false } : null,
        approved_copy: { state: "MISSING", latest_registered_version: 0 },
        studies: preps.map((p, i) => ({ preparation_id: p.preparation_id, study_no: i + 1, designated: p.preparation_id === head, preparation_status: p.preparation_status,
          row_version: p.row_version, protocol: isNa(p.draft_payload) ? NA_CODE : "ACCELERATED_3_MONTH", report_state: isNa(p.draft_payload) ? "NOT_REQUIRED" : (cfg.reportState || p.report?.state || "MISSING"), latest_report: !isNa(p.draft_payload) && (cfg.reportState || p.report) ? reportOf(p) : null })) }, error: null };
      case "rpc_eaushadhi_qc_preparation_save_v1": {
        if (isNa(a.p_payload) && klass !== "CLASSICAL") return err("23514", "QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY: the portal N/A protocol is allowed for Classical products only");
        if (isNa(a.p_payload) && Object.keys(a.p_payload).length > 1) return err("22023", "Unsupported QC draft field");
        if (!a.p_preparation_id) {
          if (a.p_expected_row_version !== 0) return err("40001", "Draft create requires expected version zero");
          const p = { preparation_id: `p${preps.length + 1}`, source_key: a.p_source_key, row_version: 1, preparation_status: "REVIEW_REQUIRED", draft_payload: a.p_payload };
          preps.push(p); if (!head) { head = p.preparation_id; seq = 1; }
          return { data: { preparation_id: p.preparation_id, row_version: 1 }, error: null };
        }
        const p = preps.find((x) => x.preparation_id === a.p_preparation_id);
        if (p.row_version !== a.p_expected_row_version) return err("40001", "Stale QC draft version");
        p.draft_payload = a.p_payload; p.row_version += 1; p.preparation_status = "REVIEW_REQUIRED";
        return { data: { preparation_id: p.preparation_id, row_version: p.row_version }, error: null };
      }
      case "rpc_eaushadhi_qc_preparation_verify_v2": {
        const p = preps.find((x) => x.preparation_id === a.p_preparation_id);
        if (p.row_version !== a.p_expected_row_version) return err("40001", "Stale QC draft version");
        if (!isNa(p.draft_payload) && p.report?.state !== "VERIFIED_BYTES") return err("23514", p.report ? "REPORT_BYTES_NOT_VERIFIED" : "REPORT_NOT_REGISTERED");
        p.preparation_status = "VERIFIED"; p.row_version += 1; return { data: { preparation_id: p.preparation_id, row_version: p.row_version }, error: null };
      }
      case "rpc_eaushadhi_qc_preparation_reopen_v1": {
        const p = preps.find((x) => x.preparation_id === a.p_preparation_id);
        p.preparation_status = "REVIEW_REQUIRED"; p.row_version += 1; return { data: { preparation_id: p.preparation_id, row_version: p.row_version }, error: null };
      }
      case "rpc_eaushadhi_qc_report_reserve_v1": {
        if (cfg.frozen) return err("55000", "CANONICAL_FREEZE_ACTIVE: reserving a report is paused");
        const p = preps.find((x) => x.preparation_id === a.p_preparation_id); p.report = { state: "RESERVED" };
        return { data: { reservation_id: `r-${p.preparation_id}`, expected_storage_path: `fixture/${p.preparation_id}.pdf` }, error: null };
      }
      case "rpc_eaushadhi_qc_report_register_v1": {
        const p = preps.find((x) => `r-${x.preparation_id}` === a.p_reservation_id); p.report = { state: "REGISTERED_UNVERIFIED" };
        return { data: null, error: null };
      }
      case "rpc_eaushadhi_qc_designate_entry_preparation_v1":
        if (a.p_expected_designation_seq !== seq) return err("40001", "DESIGNATION_SEQ_CONFLICT: designation is at " + seq);
        head = a.p_preparation_id; seq += 1; return { data: null, error: null };
      default: throw new Error("unexpected rpc " + name);
    }
  };
  /** What the (mock) byte verifier would conclude for a report; used by the invokeFunction stand-in. */
  const checkReport = (reservationId, passes) => { const p = preps.find((x) => `r-${x.preparation_id}` === reservationId); if (!p?.report) return false; p.report.state = passes ? "VERIFIED_BYTES" : "BYTES_MISMATCH"; return true; };
  return { rpc, log, preps, cfg, checkReport, state: () => ({ head, seq }) };
}
