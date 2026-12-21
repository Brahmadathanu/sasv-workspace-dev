-- 11 — EA-SERVER-FINAL-CLOSURE readiness semantics: A2 three mandatory stages, independence of stage readiness,
-- data-ready vs execution-authorized, the Product 262 DONE-vs-COMPLETE distinction, approval vs historical portal
-- verification, and a COMPLETE predicate that cannot bypass evidence integrity.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();

-- A2: all three stages are mandatory; one verified + two pending is not COMPLETE
select test.seed_ready_product(1101); select test.mark_pd_portal_verified(1101);
select test.ok('A2 one portal-verified stage plus two pending stages is not COMPLETE', test.row(1101)->>'overall_status' <> 'COMPLETE' and not (test.row(1101)->>'is_complete')::boolean);
select test.ok('A2 the pending stages remain individually ready (independence)', (test.row(1101)->>'cp_portal_ready')::boolean and (test.row(1101)->>'qc_portal_ready')::boolean and not (test.row(1101)->>'pd_portal_ready')::boolean);
select test.mark_cp_portal_verified(1101);
select test.ok('A2 two of three portal-verified is still not COMPLETE', not (test.row(1101)->>'is_complete')::boolean and (test.row(1101)->>'qc_portal_ready')::boolean);
select test.mark_qc_portal_verified(1101, null);
select test.eq('A2 all three portal-verified (with current approval and evidence) is COMPLETE', test.row(1101)->>'overall_status', 'COMPLETE');
select test.ok('A2 no stage is ever reported NOT_APPLICABLE', not exists (select 1 from regulatory.v_eaushadhi_server_readiness_v1 r where 'NOT_APPLICABLE' in (r.pd_portal_status, r.cp_portal_status, r.qc_portal_status, r.pd_prep, r.cp_prep, r.qc_prep)));
-- A2: an absent record or source is a blocker for each mandatory stage, never an exemption
select test.seed_product(1102, 'A2 No QC Record'); select test.seed_dossier_complete(1102); select test.seed_resolution(1102); select test.seed_pd(1102, 'VERIFIED'); select test.seed_composition(1102, 1, 'VERIFIED');
select test.ok('A2 missing QC Register record is a MISSING_DATA blocker and blocks completion', test.has_blocker(1102, 'QC_PREPARATION_MISSING') and not (test.row(1102)->>'is_complete')::boolean);
select test.seed_product(1103, 'A2 No Composition'); select test.seed_dossier_complete(1103); select test.seed_pd(1103, 'VERIFIED');
select test.ok('A2 missing composition source is a blocker, not NOT_APPLICABLE', test.has_blocker(1103, 'COMPOSITION_SOURCE_MISSING'));
select test.seed_product(1104, 'A2 No Product Details');
select test.ok('A2 absent Product Details source is a blocker', test.has_blocker(1104, 'DETAILS_REVIEW_INCOMPLETE') and test.has_blocker(1104, 'CLASSIFICATION_REVIEW_INCOMPLETE'));

-- independent stage readiness: an already verified Product Details stage does not stop Composition / QC from being ready,
-- and completed stages are excluded from execution without affecting the overall computation
select test.seed_ready_product(1110); select test.mark_pd_portal_verified(1110);
select test.ok('independence: verified PD is not offered again, CP and QC are ready', not (test.row(1110)->>'pd_portal_ready')::boolean and (test.row(1110)->>'cp_portal_ready')::boolean and (test.row(1110)->>'qc_portal_ready')::boolean);
select test.eq('independence: next action targets the first unverified mandatory stage', test.row(1110)->>'next_required_action', 'ENTER_PORTAL_COMPOSITION');
select test.mark_cp_portal_verified(1110);
select test.eq('independence: with PD and CP verified the next stage is QC', test.row(1110)->>'next_required_action', 'ENTER_PORTAL_QC_REGISTER');
select test.ok('completed stages are excluded from execution while the product stays computed', not (test.row(1110)->>'pd_portal_ready')::boolean and not (test.row(1110)->>'cp_portal_ready')::boolean and (test.row(1110)->>'qc_portal_ready')::boolean);

-- data-ready is not execution authority; the response never presents it as executable
select test.seed_ready_product(1120);
select test.ok('data-ready without the gate: data_ready true, execution_authorized false, executable false',
  (test.rj(1120)->'product_details'->>'data_ready')::boolean and not (test.rj(1120)->'product_details'->>'execution_authorized')::boolean and not (test.rj(1120)->'product_details'->>'executable')::boolean
  and (test.rj(1120)->'composition'->>'data_ready')::boolean and not (test.rj(1120)->'composition'->>'executable')::boolean
  and (test.rj(1120)->'qc_register'->>'data_ready')::boolean and not (test.rj(1120)->'qc_register'->>'executable')::boolean);
insert into regulatory.eaushadhi_portal_entry_gate(product_id, enabled, notes) values (1120, false, 'gate row present but disabled');
select test.ok('a present-but-disabled gate still carries no execution authority', not (test.rj(1120)->'product_details'->>'executable')::boolean);
update regulatory.eaushadhi_portal_entry_gate set enabled = true where product_id = 1120;
select test.ok('only an enabled gate makes a data-ready stage executable', (test.rj(1120)->'product_details'->>'executable')::boolean and (test.rj(1120)->'composition'->>'executable')::boolean);

-- Product 262 DONE-vs-COMPLETE: legacy "worklist DONE" is not evidence. PD and Composition portal-verified, QC prepared and
-- approved with trusted evidence, a QC Save recorded as confirmed but with an AMBIGUOUS outcome and no portal-verified QC stage
select test.seed_ready_product(1262, '262-shaped', 'Proprietary'); select test.mark_pd_portal_verified(1262); select test.mark_cp_portal_verified(1262);
select test.seed_qc_run(1262, 'SAVE_CONFIRMED', 'AMBIGUOUS');
select test.ok('262-shape: not COMPLETE although two stages are portal-verified and QC is prepared', not (test.row(1262)->>'is_complete')::boolean and test.row(1262)->>'overall_status' = 'EXECUTION_BLOCKED');
select test.ok('262-shape: ambiguous Save is unresolved and surfaced', test.has_blocker(1262, 'AMBIGUOUS_SAVE_UNRECONCILED') and not test.has_blocker(1262, 'QC_PORTAL_VERIFICATION_PENDING') and test.row(1262)->>'next_required_action' = 'RECONCILE_PORTAL_OUTCOME' and not (test.row(1262)->>'qc_portal_ready')::boolean);
select test.ok('262-shape: QC stage is not portal-verified without a verified stage row', test.row(1262)->>'qc_portal_status' <> 'PORTAL_VERIFIED');
select test.ok('262-shape: nothing resolves the ambiguity by itself (no QC stage row appears)', not exists (select 1 from regulatory.eaushadhi_qc_stage where product_id = 1262));

-- approval vs historical portal verification: content changed after a portal verification is surfaced and blocks COMPLETE
select test.seed_ready_product(1130); select test.mark_pd_portal_verified(1130); select test.mark_cp_portal_verified(1130); select test.mark_qc_portal_verified(1130, null);
select test.eq('baseline: fully verified product is COMPLETE', test.row(1130)->>'overall_status', 'COMPLETE');
update regulatory.eaushadhi_line_review set updated_at = now() where product_id = 1130;
select test.ok('source changed after portal verification: not COMPLETE and flagged', not (test.row(1130)->>'is_complete')::boolean and test.has_blocker(1130, 'SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION'));

-- the COMPLETE predicate does not bypass evidence integrity: remove the trusted QC report object after full verification
select test.seed_ready_product(1140); select test.mark_pd_portal_verified(1140); select test.mark_cp_portal_verified(1140); select test.mark_qc_portal_verified(1140, null);
select test.eq('baseline: complete before evidence loss', test.row(1140)->>'overall_status', 'COMPLETE');
delete from storage.objects where name like 'qc-reports/1140/%';
select test.ok('QC report object missing after verification: not COMPLETE, evidence blocker surfaced', not (test.row(1140)->>'is_complete')::boolean and test.row(1140)->>'overall_status' <> 'COMPLETE');
-- and a proprietary product whose supporting document object vanished
select test.seed_ready_product(1150, 'Prop complete', 'Proprietary'); select test.mark_pd_portal_verified(1150); select test.mark_cp_portal_verified(1150); select test.mark_qc_portal_verified(1150, null);
select test.eq('baseline: proprietary with verified support document is COMPLETE', test.row(1150)->>'overall_status', 'COMPLETE');
delete from storage.objects where name like 'supporting-document/1150/%';
select test.ok('support document object missing: not COMPLETE', not (test.row(1150)->>'is_complete')::boolean and test.has_blocker(1150, 'SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED'));
-- A1: proprietary needs the verified support document, classical does not
select test.seed_ready_product(1151, 'Prop unverified support', 'Proprietary');
update regulatory.document_asset set generation_status = 'SOURCE', metadata_json = metadata_json - 'verified_sha256' - 'verified_size_bytes' - 'verified_object_version' - 'verified_object_id'
  where storage_path = 'supporting-document/1151/S_V01.pdf';
select test.mark_pd_portal_verified(1151); select test.mark_cp_portal_verified(1151); select test.mark_qc_portal_verified(1151, null);
select test.ok('A1 proprietary with three verified stages but unverified support document is not COMPLETE', not (test.row(1151)->>'is_complete')::boolean and test.has_blocker(1151, 'SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED'));
select test.eq('A1 next action is to verify the document integrity', test.row(1151)->>'next_required_action', 'VERIFY_DOCUMENT_INTEGRITY');
select test.seed_ready_product(1152, 'Classical complete', 'Classical'); select test.mark_pd_portal_verified(1152); select test.mark_cp_portal_verified(1152); select test.mark_qc_portal_verified(1152, null);
select test.eq('A1 classical product completes without any supporting document', test.row(1152)->>'overall_status', 'COMPLETE');

-- summary and inventory use the same derivation and denominator (suite 08 walks every inventory page; here the totals agree for this population)
select test.login(test.u('viewer'));
create temp table _s11 as select public.rpc_eaushadhi_programme_summary_v1() s;
select test.logout();
select test.ok('summary denominator equals the projection population', (select (s->>'partition_total')::bigint from _s11) = (select count(*) from regulatory.v_eaushadhi_server_readiness_v1));
rollback;
