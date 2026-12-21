-- 06 — QC evidence, dates and laboratory basis (edge cases 6, 16, 17, 18)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
create or replace function test.qcprod(p_id integer, p_payload jsonb, p_status text default 'VERIFIED', p_bind boolean default true, p_lab boolean default true)
 returns void language plpgsql as $f$
begin
  perform test.seed_product(p_id, 'QC '||p_id); perform test.seed_dossier_complete(p_id); perform test.seed_resolution(p_id);
  perform test.seed_pd(p_id, 'VERIFIED'); perform test.seed_composition(p_id, 1, 'VERIFIED');
  perform test.seed_qc(p_id, p_status, p_payload, p_bind, p_lab);
end $f$;
-- control: a clean QC payload
select test.qcprod(601, test.qc_payload());
select test.ok('control: valid QC evidence is portal ready', (test.row(601)->>'portal_ready')::boolean and not test.has_blocker(601, 'QC_DATES_INVALID_OR_MISSING'));
-- E16: missing / impossible dates
select test.qcprod(602, test.qc_payload() - 'study_start_date');
select test.ok('E16 missing study start date is a named blocker', test.has_blocker(602, 'QC_DATES_INVALID_OR_MISSING') and not (test.row(602)->>'portal_ready')::boolean);
select test.qcprod(603, test.qc_payload() - 'study_end_date');
select test.ok('E16 missing study end date is a named blocker', test.has_blocker(603, 'QC_DATES_INVALID_OR_MISSING'));
select test.qcprod(604, test.qc_payload() - 'report_date');
select test.ok('E16 missing report date is a named blocker', test.has_blocker(604, 'QC_DATES_INVALID_OR_MISSING'));
select test.qcprod(605, test.qc_payload() || '{"study_start_date":"2025-06-01","study_end_date":"2025-01-04"}');
select test.ok('E16 study end before study start is impossible', test.has_blocker(605, 'QC_DATES_INVALID_OR_MISSING'));
select test.qcprod(606, test.qc_payload() || '{"report_date":"2024-12-31"}');
select test.ok('E16 report before study end is impossible', test.has_blocker(606, 'QC_DATES_INVALID_OR_MISSING'));
select test.qcprod(607, test.qc_payload() || '{"report_date":"2999-01-01"}');
select test.ok('E16 future report date is impossible', test.has_blocker(607, 'QC_DATES_INVALID_OR_MISSING'));
select test.qcprod(608, test.qc_payload() || '{"study_start_date":"2021-02-31"}');
select test.ok('E16 calendar-impossible date (31 Feb) is rejected, never coerced', test.has_blocker(608, 'QC_DATES_INVALID_OR_MISSING'));
select test.qcprod(609, test.qc_payload() || '{"study_start_date":"not a date"}');
select test.ok('E16 unparseable date text is rejected', test.has_blocker(609, 'QC_DATES_INVALID_OR_MISSING'));
-- dates are never inferred from laboratory analysis dates
select test.qcprod(610, (test.qc_payload() - 'study_start_date' - 'study_end_date' - 'report_date') || '{"analysis_date":"2025-01-03","date_basis":"OPERATOR_REVIEWED_LAB_ANALYSIS_DATES"}');
select test.ok('E16 analysis dates are never used to fill Study Start/End/Report', test.has_blocker(610, 'QC_DATES_INVALID_OR_MISSING') and test.has_blocker(610, 'QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED'));
select test.qcprod(611, test.qc_payload() || '{"date_basis":"LAB_ANALYSIS_DATES_INFERRED"}');
select test.ok('E16 a basis that declares analysis dates is refused even when dates look valid', test.has_blocker(611, 'QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED'));
select test.qcprod(612, test.qc_payload() - 'date_basis');
select test.ok('E16 absent date basis is refused', test.has_blocker(612, 'QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED'));
-- E17: OUT laboratory without evidence
select test.qcprod(620, test.qc_payload('OUT'), 'VERIFIED', true, false);
select test.ok('E17 OUT mode without provisional laboratory basis is blocked', test.has_blocker(620, 'QC_OUT_LAB_EVIDENCE_MISSING') and not (test.row(620)->>'portal_ready')::boolean);
select test.qcprod(621, test.qc_payload('OUT'), 'VERIFIED', true, true);
select test.ok('E17 OUT mode with provisional laboratory basis is allowed', (test.row(621)->>'portal_ready')::boolean);
select test.qcprod(622, test.qc_payload('IN'), 'VERIFIED', true, false);
select test.ok('E17 IN mode does not require laboratory evidence', (test.row(622)->>'portal_ready')::boolean);
-- E6: report bytes (evidence binding) missing => QC not ready
select test.qcprod(630, test.qc_payload(), 'VERIFIED', false, true);
select test.ok('E6 verified QC without a bound report is blocked', test.has_blocker(630, 'QC_REPORT_EVIDENCE_NOT_BOUND') and not (test.row(630)->>'portal_ready')::boolean);
select test.qcprod(631, test.qc_payload(), 'REVIEW_REQUIRED', false, true);
select test.ok('QC awaiting approval is PENDING_APPROVAL/VERIFICATION, not ready', not (test.row(631)->>'portal_ready')::boolean and (test.has_blocker(631,'QC_AWAITING_APPROVER') or test.has_blocker(631,'QC_AWAITING_REVIEW')));
select test.qcprod(632, test.qc_payload(), 'PREPARING', false, true);
select test.ok('QC still being prepared is not ready', not (test.row(632)->>'portal_ready')::boolean);
-- binding recorded against a different payload hash is not evidence for this payload
select test.qcprod(633, test.qc_payload(), 'VERIFIED', false, true);
select test.bind_qc_evidence(preparation_id, repeat('c',64), repeat('0',64)) from regulatory.eaushadhi_qc_preparation where product_id = 633;
select test.ok('E6 a binding for a different hash is not accepted', test.has_blocker(633, 'QC_REPORT_EVIDENCE_NOT_BOUND') and not (test.row(633)->>'portal_ready')::boolean);
-- E18: provisional readiness is never presented as full verification
select test.eq('E18 provisional readiness label is exposed', test.row(621)->>'qc_readiness_status', 'READY_PROVISIONAL');
select test.eq('E18 in-house QC with bound evidence is READY (not provisional)', test.row(601)->>'qc_readiness_status', 'READY');
select test.ok('E18 the QC stage carries provisional_laboratory=true', (select (r->'qc_register'->>'provisional_laboratory')::boolean from (select regulatory.eaushadhi_readiness_json_v1(v) r from regulatory.v_eaushadhi_server_readiness_v1 v where product_id = 621) q));
select test.ok('E18 provisional readiness is not PORTAL_VERIFIED and not complete', test.row(621)->>'qc_portal_status' <> 'PORTAL_VERIFIED' and not (test.row(621)->>'is_complete')::boolean);
select test.ok('E18 provisional readiness does not count as verified in the summary partition', test.row(621)->>'overall_status' = 'PORTAL_ENTRY_PENDING');
rollback;
