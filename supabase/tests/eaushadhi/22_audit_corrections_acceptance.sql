-- 22 — independent-audit corrections (EA-NATIVE-PREP): A1 licensed eligibility, A2 legacy mutation paths, A4 revision-cancel content equality and explicit
-- re-verification, A5 responsibility separation, A6 legitimate repeated ingredients. (A3, the genuine two-session backfill races, is in suite 09.)
-- Nothing here assigns a production role: every grant is test data inside a rolled-back transaction.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
select test.seed_ready_product(2201, 'Revision Product');

-- build a real approved version 1 for 2201: two lines evidenced by the two working source lines
create temp table _sl as select s.id, s.source_row_no from regulatory.source_composition_line s where s.matched_product_id = 2201 order by s.source_row_no;
update regulatory.source_composition_line set raw_quantity_value = 5 + source_row_no, raw_quantity_text = (5 + source_row_no)::text, raw_unit_text = 'g', raw_part_used = 'Root',
       raw_ingredient_name = 'Ingredient ' || source_row_no, raw_scientific_name = 'Species ' || source_row_no where matched_product_id = 2201;
insert into regulatory.ingredient_identity(canonical_name, scientific_name, ingredient_kind) select 'Ingredient ' || source_row_no, 'Species ' || source_row_no, 'PLANT' from _sl;
insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, resolution_status, match_method, resolved_by)
  select s.id, 2201, i.id, 'VERIFIED', 'TEST', test.u('approver') from _sl s join regulatory.ingredient_identity i on i.canonical_name = 'Ingredient ' || s.source_row_no;
set session_replication_role = replica;
delete from regulatory.formulation_version where product_id = 2201;
set session_replication_role = origin;
with i as (insert into regulatory.formulation_version(product_id, version_no, composition_title, authority_type, status, effective_from)
  values (2201, 1, 'T', 'CLASSICAL_ACCEPTED_REFERENCE', 'DRAFT', current_date - 10) returning id) select id as fv from i \gset
insert into regulatory.formulation_line(formulation_version_id, line_no, ingredient_id, ingredient_type_term_id, ingredient_form_term_id, part_used_term_id, quantity_mode, quantity_value, measurement_term_id, declared_quantity_text)
  select :fv, s.source_row_no, i.id, test.dom_term('INGREDIENT_ROLE'), test.dom_term('INGREDIENT_FORM'), test.dom_term('PART_USED'), 'EXACT', 5 + s.source_row_no, test.dom_term('MEASUREMENT_UNIT'), (5 + s.source_row_no)::text
  from _sl s join regulatory.ingredient_identity i on i.canonical_name = 'Ingredient ' || s.source_row_no;
insert into regulatory.formulation_line_evidence(formulation_line_id, source_line_id, evidence_role, comparison_result, is_authoritative)
  select fl.id, s.id, 'STRUCTURED_SOURCE', 'NORMALIZED_MATCH', true from _sl s join regulatory.formulation_line fl on fl.formulation_version_id = :fv and fl.line_no = s.source_row_no;
-- write the lines exactly as promotion would (from the canonical projection), so the cancel comparison is meaningful
update regulatory.formulation_line l set ingredient_id = w.ingredient_identity_id, ingredient_type_term_id = w.ingredient_type_term_id, ingredient_form_term_id = w.ingredient_form_term_id,
       part_used_term_id = w.part_used_term_id, measurement_term_id = w.measurement_term_id, reference_publication_id = w.reference_publication_id, reference_text = w.reference_text,
       quantity_mode = w.quantity_mode, quantity_value = w.quantity_value, declared_quantity_text = w.declared_quantity_text
  from regulatory.formulation_line_evidence e join regulatory.eaushadhi_working_composition_lines_v1(2201) w on w.source_line_id = e.source_line_id
 where e.formulation_line_id = l.id and l.formulation_version_id = :fv;
update regulatory.formulation_version set status = 'APPROVED', approved_by = test.u('approver'), approved_at = now() where id = :fv;
select test.eq('V0 setup: product 2201 has one approved version with two evidenced lines', (select count(*) from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = :fv), 2::bigint);
create function test.fhash(p_product integer, p_version bigint) returns text language sql stable as $f$
  select md5(coalesce((select string_agg(to_jsonb(v)::text, '|' order by v.id) from regulatory.formulation_version v where v.id = p_version), '')
   || coalesce((select string_agg(to_jsonb(l)::text, '|' order by l.id) from regulatory.formulation_line l where l.formulation_version_id = p_version), '')
   || coalesce((select string_agg(to_jsonb(e)::text, '|' order by e.formulation_line_id, e.source_line_id) from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = p_version), '')
   || coalesce((select string_agg(to_jsonb(s)::text, '|' order by s.id) from regulatory.source_composition_line s where s.id in (select e.source_line_id from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = p_version)), ''))
$f$;
create temp table _fp as select test.fhash(2201, :fv) h;
create temp table _wf0 as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2201;
grant select on _wf0, _fp to authenticated;
create temp table _rd0 as select (test.row(2201)->>'cp_prep') cp, coalesce((test.row(2201)->>'portal_ready')::boolean, false) pr, (test.row(2201)->>'cp_required')::int lines;
grant select on _rd0 to authenticated;

-- ====================================================================================================================================================
-- A4 revision cancellation: content equality (not just membership) and an explicitly established re-verification state
-- ====================================================================================================================================================
select test.login(test.u('approver'));
create temp table _o as select public.rpc_eaushadhi_formulation_revision_open_v1(2201, (select rv from _wf0), 'audit A4: opened to test cancellation safety') r;
select test.logout();
select test.eq('A4 setup: the draft revision exists', (select count(*) from regulatory.formulation_version where product_id = 2201 and status = 'DRAFT'), 1::bigint);
create temp table _wfn as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2201;
grant select on _wfn to authenticated;
create temp table _l as select id, row_number() over (order by source_row_no) n from regulatory.source_composition_line where matched_product_id = 2201;
grant select on _l to authenticated;

-- (1) a terminology selection changed on a line that keeps the same identifier
create temp table _optb as select selected_part_used_option_id o from regulatory.eaushadhi_line_review where source_composition_line_id = (select id from _l where n = 1);
grant select on _optb to authenticated;
update regulatory.eaushadhi_line_review set selected_part_used_option_id = test.opt('PART_USED', 'T2') where source_composition_line_id = (select id from _l where n = 1);
select test.login(test.u('approver'));
select test.raises('A4 a changed terminology selection (same line identifier) blocks cancellation', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2201, (select rv from _wfn), 'cancel attempt after terminology change')$q$, '55000', 'REVISION_HAS_WORKING_CHANGES%');
select test.logout();
update regulatory.eaushadhi_line_review set selected_part_used_option_id = (select o from _optb) where source_composition_line_id = (select id from _l where n = 1);

-- (2) a changed identity resolution
insert into regulatory.ingredient_identity(canonical_name, scientific_name, ingredient_kind) values ('Replacement Identity', 'Species other', 'PLANT');
create temp table _res0 as select ingredient_identity_id i, reference_publication_id rp from regulatory.latest_source_line_resolution where source_composition_line_id = (select id from _l where n = 2);
grant select on _res0 to authenticated;
insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, reference_publication_id, resolution_status, match_method, resolved_by)
  select (select id from _l where n = 2), 2201, (select id from regulatory.ingredient_identity where canonical_name = 'Replacement Identity'), (select rp from _res0), 'VERIFIED', 'TEST', test.u('approver');
select test.login(test.u('approver'));
select test.raises('A4 a changed identity resolution (same line identifier) blocks cancellation', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2201, (select rv from _wfn), 'cancel attempt after identity change')$q$, '55000', 'REVISION_HAS_WORKING_CHANGES%');
select test.logout();
insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, reference_publication_id, resolution_status, match_method, resolved_by)
  select (select id from _l where n = 2), 2201, (select i from _res0), (select rp from _res0), 'VERIFIED', 'TEST', test.u('approver');

-- (3) a changed composition title
update regulatory.product_dossier set composition_title = coalesce(composition_title, '') || ' (edited)' where product_id = 2201;
select test.login(test.u('approver'));
select test.raises('A4 a changed composition title blocks cancellation', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2201, (select rv from _wfn), 'cancel attempt after title change')$q$, '55000', 'REVISION_HAS_WORKING_CHANGES%');
select test.logout();
update regulatory.product_dossier set composition_title = regexp_replace(composition_title, ' \(edited\)$', '') where product_id = 2201;

-- (4) a line added or replaced
select test.login(test.u('approver'));
create temp table _add as select public.rpc_eaushadhi_composition_line_save_v1(2201, null, (select rv from _wfn), 'Revision Added', null, null, '1', 1, 'g', null, null) r;
grant select on _add to authenticated;
select test.raises('A4 an added line blocks cancellation', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2201, (select (r->>'workflow_row_version')::bigint from _add), 'cancel attempt after an added line')$q$, '55000', 'REVISION_HAS_WORKING_CHANGES%');
select test.logout();
-- undo the addition (remove -> the line is rejected history, no longer a working member)
select test.login(test.u('approver'));
create temp table _rm as select public.rpc_eaushadhi_composition_line_remove_v1(2201, (select (r->>'line_id')::bigint from _add), (select (r->>'row_version')::bigint from _add), 'undo the addition after the test') r;
grant select on _rm to authenticated;
select test.logout();

-- (5) everything is back to the approved content, but the workflow state moved on: another verifier re-verified it and portal entry was switched back on
update regulatory.eaushadhi_product_workflow set review_status = 'VERIFIED', verified_by = test.u('approver'), verified_at = now() where product_id = 2201;
insert into regulatory.eaushadhi_portal_entry_gate(product_id, enabled, enabled_by, enabled_at, notes) values (2201, true, test.u('approver'), now(), 'enabled again after the revision was opened')
  on conflict (product_id) do update set enabled = true;
create temp table _wfv as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2201;
grant select on _wfv to authenticated;
grant select on _wfv to authenticated;
select test.login(test.u('approver'));
create temp table _cx as select public.rpc_eaushadhi_formulation_revision_cancel_v1(2201, (select rv from _wfv), 'cancel after content was verified unchanged') r;
grant select on _cx to authenticated;
select test.logout();
select test.ok('A4 with identical content the cancellation succeeds and reports the explicit re-verification state', (select (r->>'requires_reverification')::boolean and r->>'review_status' = 'IN_REVIEW' and (r->>'portal_entry_disabled')::boolean from _cx));
select test.ok('A4 the re-verification state is ESTABLISHED, not assumed: the product is IN_REVIEW, the verifier cleared, portal entry off, even though it had been VERIFIED',
  (select review_status = 'IN_REVIEW' and verified_by is null and verified_at is null from regulatory.eaushadhi_product_workflow where product_id = 2201)
  and not (select enabled from regulatory.eaushadhi_portal_entry_gate where product_id = 2201));
select test.ok('A4 execution stays blocked after cancellation', not coalesce((test.row(2201)->>'portal_ready')::boolean, false));
select test.ok('A4 the approved version and its evidence are byte-identical to before the revision', test.fhash(2201, (select id from regulatory.formulation_version where product_id = 2201 and status = 'APPROVED')) = (select h from _fp));
select test.ok('A4 the audit event records the previous and the new review status', exists (select 1 from regulatory.audit_event where entity_table = 'eaushadhi_formulation_revision' and new_data->>'event' = 'REVISION_CANCELLED'
  and new_data->>'previous_review_status' = 'VERIFIED' and new_data->>'review_status_now' = 'IN_REVIEW'));

create temp table _opt as select test.opt('INGREDIENT_TYPE') t, test.opt('INGREDIENT_FORM') f, test.opt('PART_USED') p, test.opt('MEASUREMENT_UNIT') m;
grant select on _opt to authenticated;
-- ====================================================================================================================================================
-- A1 licensed eligibility: an IN_SCOPE dossier cannot authorise preparation of a product that left the licensed universe
-- ====================================================================================================================================================
select test.seed_product(2203, 'Delicensed Product');
select test.login(test.u('editor'));
create temp table _d1 as select public.rpc_eaushadhi_composition_line_save_v1(2203, null, 0, 'Before Delicensing', null, 'Root', '2', 2, 'g', null, null) r;
grant select on _d1 to authenticated;
select test.logout();
select test.eq('A1 setup: the licensed product was prepared while licensed', (select count(*) from regulatory.eaushadhi_line_review where product_id = 2203), 1::bigint);
create temp table _l3 as select (r->>'line_id')::bigint id, (r->>'row_version')::bigint rv, (r->>'workflow_row_version')::bigint wrv from _d1;
grant select on _l3 to authenticated;
-- the licence record disappears from the licensed-product universe while the IN_SCOPE dossier remains (historical record)
delete from public.v_product_details where product_id = 2203;
select test.eq('A1 the dossier still says IN_SCOPE (historical record preserved)', (select scope_decision from regulatory.product_dossier where product_id = 2203), 'IN_SCOPE');
select test.login(test.u('editor'));
select test.raises('A1 manual composition save is refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(2203, null, (select wrv from _l3), 'After Delicensing', null, null, '1', 1, 'g', null, null)$q$, 'P0002', 'NOT_FOUND:%licensed%');
select test.raises('A1 editing an existing line is refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(2203, (select id from _l3), (select rv from _l3), 'Before Delicensing', null, 'Root', '3', 3, 'g', null, 'change after delicensing')$q$, 'P0002', 'NOT_FOUND:%licensed%');
select test.raises('A1 removing a line is refused', $q$select public.rpc_eaushadhi_composition_line_remove_v1(2203, (select id from _l3), (select rv from _l3), 'removing after delicensing')$q$, 'P0002', 'NOT_FOUND:%licensed%');
select test.raises('A1 the legacy line-review save is refused', $q$select public.rpc_eaushadhi_save_line_review((select id from _l3), (select rv from _l3), (select t from _opt), (select f from _opt), (select p from _opt), (select m from _opt), false, null)$q$, 'P0002', 'NOT_FOUND:%licensed%');
select test.raises('A1 the legacy correction is refused', $q$select public.rpc_eaushadhi_correct_working_source_line((select id from _l3), 'Before Delicensing', null, 'Root', '3', 3, 'g', 'correction after delicensing')$q$, 'P0002', 'NOT_FOUND:%licensed%');
select test.logout();
select test.raises('A1 first-write ensure (details, documents) is refused for an unlicensed product with an IN_SCOPE dossier', $q$select regulatory.eaushadhi_ensure_working_rows_v1(2203, test.u('editor'))$q$, 'P0002', 'NOT_FOUND:%licensed%');
select test.raises('A1 the backfill is refused too', $q$select regulatory.eaushadhi_backfill_product_details_v1(2203, '{"remarks":"x"}'::jsonb, '{"source_system":"S"}'::jsonb, 'delicensed product backfill attempt', false, test.u('approver'))$q$, 'P0002', 'NOT_FOUND:%licensed%');
select test.login(test.u('editor'));
select test.ok('A1 reads keep working: the preparation state of the delicensed product is readable and says it cannot be edited', (select (s->>'licensed')::boolean = false and (s->'revision'->>'edit_allowed')::boolean = false and s->'revision'->>'edit_blocked_reason' = 'NOT_LICENSED'
   from (select public.rpc_eaushadhi_preparation_state_v1(2203) s) q));
select test.logout();
select test.ok('A1 historical evidence is untouched (line, review row, dossier and audit rows all remain)', (select count(*) from regulatory.eaushadhi_line_review where product_id = 2203) = 1
   and exists (select 1 from regulatory.product_dossier where product_id = 2203) and exists (select 1 from regulatory.audit_event where entity_table = 'eaushadhi_product_workflow' and entity_key = '2203'));
select test.ok('A1 canonical readiness agrees: the delicensed product is reported with the identity blocker NOT_LICENSED_CLASSIFICATION and is never execution-ready (an IN_SCOPE dossier does not make it eligible)', test.has_blocker(2203, 'IDENTITY:NOT_LICENSED_CLASSIFICATION')
   and not coalesce((test.row(2203)->>'portal_ready')::boolean, false) and not coalesce((test.row(2203)->>'in_licensed_scope')::boolean, true));

-- ====================================================================================================================================================
-- A2 legacy composition mutation paths cannot bypass the canonical safeguards
-- ====================================================================================================================================================
select test.seed_product(2204, 'Legacy Paths Product');
select test.login(test.u('editor'));
create temp table _a1 as select public.rpc_eaushadhi_composition_line_save_v1(2204, null, 0, 'Alpha', 'Alpha sp', 'Root', '5', 5, 'g', null, null) r;
grant select on _a1 to authenticated;
create temp table _a2 as select public.rpc_eaushadhi_composition_line_save_v1(2204, null, (select (r->>'workflow_row_version')::bigint from _a1), 'Beta', 'Beta sp', 'Leaf', '6', 6, 'g', null, null) r;
grant select on _a2 to authenticated;
select test.logout();
create temp table _p4 as select (select (r->>'line_id')::bigint from _a1) a, (select (r->>'row_version')::bigint from _a1) arv, (select (r->>'line_id')::bigint from _a2) b, (select (r->>'row_version')::bigint from _a2) brv;
grant select on _p4 to authenticated;
select test.login(test.u('editor'));
-- concurrency: the correction now takes the same optimistic version as the canonical save; clients that do not send it keep working
select test.raises('A2 a stale line version is refused on the legacy correction (optional argument)', $q$select public.rpc_eaushadhi_correct_working_source_line((select a from _p4), 'Alpha', 'Alpha sp', 'Root', '7', 7, 'g', 'stale correction attempt', 999)$q$, '40001', 'STALE_ROW_VERSION%');
select test.ok('A2 the legacy correction without a version still works (supported-client compatibility)', (select count(*) from public.rpc_eaushadhi_correct_working_source_line((select a from _p4), 'Alpha', 'Alpha sp', 'Root', '5.5', 5.5, 'g', 'compatible correction without a version')) = 1);
-- duplicate detection
select test.raises('A2 a legacy correction cannot create an exact duplicate', $q$select public.rpc_eaushadhi_correct_working_source_line((select b from _p4), 'Alpha', 'Alpha sp', 'Root', '5.5', 5.5, 'g', 'duplicate by correction')$q$, '23505', 'DUPLICATE_LINE%');
select test.raises('A2 a legacy correction cannot silently create a second line with the same ingredient and part', $q$select public.rpc_eaushadhi_correct_working_source_line((select b from _p4), 'Alpha', 'Alpha sp', 'Root', '9', 9, 'g', 'same ingredient by correction')$q$, '23505', 'SAME_INGREDIENT_NEEDS_CONFIRMATION%');
-- membership
select test.logout();
insert into regulatory.source_import(source_type, source_system, file_name, import_status) values ('OTHER', 'TEST', 'legacy-paths', 'VALIDATED');
insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, raw_ingredient_name, raw_quantity_value, raw_quantity_text, raw_unit_text, raw_part_used)
  select (select max(id) from regulatory.source_import), 1, 'P', 2204, 'AUTO_MATCHED', 'Imported Not A Member', 1, '1', 'g', 'Root';
create temp table _nm as select id from regulatory.source_composition_line where raw_ingredient_name = 'Imported Not A Member';
grant select on _nm to authenticated;
select test.login(test.u('editor'));
select test.raises('A2 the legacy correction refuses a line that is not a working member', $q$select public.rpc_eaushadhi_correct_working_source_line((select id from _nm), 'Imported Not A Member', null, 'Root', '2', 2, 'g', 'not a member of the composition')$q$, 'P0002', 'NOT_FOUND%working composition%');
select test.raises('A2 the legacy resolution refuses a line that is not a working member', $q$select * from public.rpc_eaushadhi_resolve_source_issue((select id from _nm), 1, true, null, 'not a member')$q$, 'P0002', 'NOT_FOUND%working composition%');
select test.logout();
-- identity creation: no legacy composition path creates a shared ingredient identity
create temp table _idn0 as select count(*) c from regulatory.ingredient_identity;
grant select on _idn0 to authenticated;
select test.login(test.u('editor'));
select count(*) from public.rpc_eaushadhi_correct_working_source_line((select b from _p4), 'Beta', 'Beta sp', 'Leaf', '6.5', 6.5, 'g', 'quantity correction only');
select test.logout();
select test.eq('A2 no legacy composition correction created or changed a shared ingredient identity', (select count(*) from regulatory.ingredient_identity), (select c from _idn0));
-- portal entry
update regulatory.eaushadhi_product_workflow set entry_status = 'IN_PROGRESS', entry_started_at = now() where product_id = 2204;
select test.login(test.u('editor'));
select test.raises('A2 after portal entry started the legacy correction is refused', $q$select public.rpc_eaushadhi_correct_working_source_line((select b from _p4), 'Beta', 'Beta sp', 'Leaf', '7', 7, 'g', 'after portal entry has started')$q$, '55000', 'PORTAL_ENTRY_STARTED%');
select test.raises('A2 after portal entry started the legacy line-review save is refused', $q$select public.rpc_eaushadhi_save_line_review((select b from _p4), (select brv + 1 from _p4), (select t from _opt), (select f from _opt), (select p from _opt), (select m from _opt), false, null)$q$, '55000', 'PORTAL_ENTRY_STARTED%');
select test.raises('A2 after portal entry started the legacy reopen is refused', $q$select * from public.rpc_eaushadhi_reopen_line_review((select b from _p4), (select brv + 1 from _p4), 'reopen after entry has started')$q$, '55000', 'PORTAL_ENTRY_STARTED%');
select test.raises('A2 after portal entry started the bulk reference path is refused', $q$select public.rpc_eaushadhi_set_source_reference_bulk_v1(2204, gen_random_uuid(), 'Some Reference', false, 'reference change after entry started', '[{"source_composition_line_id":1,"expected_row_version":1,"expected_raw_reference_text":null}]'::jsonb)$q$, '55000', 'PORTAL_ENTRY_STARTED%');
select test.logout();
update regulatory.eaushadhi_product_workflow set entry_status = 'NOT_STARTED', entry_started_at = null where product_id = 2204;
-- evidence lines inside an open revision (product 2201 had its revision cancelled above; reopen one)
update regulatory.eaushadhi_product_workflow set review_status = 'VERIFIED', verified_by = test.u('approver'), verified_at = now() where product_id = 2201;
create temp table _wf3 as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2201;
grant select on _wf3 to authenticated;
select test.login(test.u('approver'));
create temp table _o2 as select public.rpc_eaushadhi_formulation_revision_open_v1(2201, (select rv from _wf3), 'audit A2: second revision for evidence tests') r;
grant select on _o2 to authenticated;
select test.raises('A2 inside an open revision the legacy resolution still cannot change an evidence line', format($q$select * from public.rpc_eaushadhi_resolve_source_issue(%s, 1, true, null, 'evidence line')$q$, (select id from _l where n = 1)), '55000', 'EVIDENCE_IMMUTABLE%');
select test.raises('A2 inside an open revision the legacy correction cannot change an evidence line', format($q$select public.rpc_eaushadhi_correct_working_source_line(%s, 'Ingredient 1', 'Species 1', 'Root', '99', 99, 'g', 'evidence line change')$q$, (select id from _l where n = 1)), '55000', 'EVIDENCE_IMMUTABLE%');
select test.logout();

-- ====================================================================================================================================================
-- A6 legitimate repeated ingredients: accidental duplicates are refused, genuine second forms are possible with confirmation, nothing is merged
-- ====================================================================================================================================================
select test.seed_product(2205, 'Repeated Ingredient Product');
select test.login(test.u('editor'));
create temp table _r1 as select public.rpc_eaushadhi_composition_line_save_v1(2205, null, 0, 'Ghrita', 'Ghee', 'Whole', '10', 10, 'ml', 'Sahasrayogam', null) r;
grant select on _r1 to authenticated;
select test.raises('A6 an exact duplicate (same details) is refused, even with confirmation', format($q$select public.rpc_eaushadhi_composition_line_save_v1(2205, null, %s, 'ghrita', 'ghee', 'whole', '10', 10, 'ML', 'sahasrayogam', null, true)$q$, (select (r->>'workflow_row_version') from _r1)), '23505', 'DUPLICATE_LINE%');
select test.raises('A6 the same ingredient and part with different details needs an explicit confirmation', format($q$select public.rpc_eaushadhi_composition_line_save_v1(2205, null, %s, 'Ghrita', 'Ghee', 'Whole', '20', 20, 'ml', 'Sahasrayogam', null)$q$, (select (r->>'workflow_row_version') from _r1)), '23505', 'SAME_INGREDIENT_NEEDS_CONFIRMATION%');
create temp table _r2 as select public.rpc_eaushadhi_composition_line_save_v1(2205, null, (select (r->>'workflow_row_version')::bigint from _r1), 'Ghrita', 'Ghee', 'Whole', '20', 20, 'ml', 'Sahasrayogam (second preparation)', null, true) r;
grant select on _r2 to authenticated;
select test.logout();
select test.eq('A6 the confirmed second line was added as its own working member', (select count(*) from regulatory.eaushadhi_line_review where product_id = 2205), 2::bigint);
select test.ok('A6 the confirmation is recorded on the line (not merged, not hidden)', (select (suggestion_basis->>'confirmed_same_ingredient')::boolean from regulatory.eaushadhi_line_review where source_composition_line_id = (select (r->>'line_id')::bigint from _r2)));
-- backfill applies the same principles: report, never merge or overwrite
create temp table _bf1 as select regulatory.eaushadhi_backfill_composition_v1(2205,
  '[{"ingredient_name":"Ghrita","scientific_name":"Ghee","part_used":"Whole","quantity_text":"10","quantity_value":10,"unit_text":"ml","reference_text":"Sahasrayogam"},
    {"ingredient_name":"Ghrita","scientific_name":"Ghee","part_used":"Whole","quantity_text":"99","quantity_value":99,"unit_text":"ml","reference_text":"Other"},
    {"ingredient_name":"Madhu","scientific_name":"Honey","part_used":"Whole","quantity_text":"5","quantity_value":5,"unit_text":"g"},
    {"ingredient_name":"Madhu","scientific_name":"Honey","part_used":"Whole","quantity_text":"6","quantity_value":6,"unit_text":"g"},
    {"ingredient_name":"Madhu","scientific_name":"Honey","part_used":"Whole","quantity_text":"5","quantity_value":5,"unit_text":"g"}]'::jsonb,
  '{"source_system":"GOOGLE_SHEETS","file_name":"prod_ing","source_type":"OTHER"}'::jsonb, 'A6 backfill applies the same duplicate principles', false, test.u('approver')) r;
select test.eq('A6 backfill: the line identical to an existing one is IDENTICAL (matched by full signature among the two existing same-ingredient lines)', (select r->'lines'->0->>'outcome' from _bf1), 'IDENTICAL');
select test.eq('A6 backfill: a third same-ingredient variant is AMBIGUOUS (multiple existing matches), never merged', (select r->'lines'->1->>'outcome' from _bf1), 'AMBIGUOUS');
select test.eq('A6 backfill: a new ingredient is inserted', (select r->'lines'->2->>'outcome' from _bf1), 'INSERTED');
select test.eq('A6 backfill: the same new ingredient with different details in the same input is AMBIGUOUS, not inserted twice', (select r->'lines'->3->>'why' from _bf1), 'SAME_INGREDIENT_DIFFERENT_DETAILS_IN_INPUT');
select test.eq('A6 backfill: an exact repeat in the input is a duplicate', (select r->'lines'->4->>'why' from _bf1), 'DUPLICATE_IN_INPUT');
select test.eq('A6 backfill changed nothing it should not: three working members (2 manual, 1 backfilled)', (select count(*) from regulatory.eaushadhi_line_review where product_id = 2205), 3::bigint);
select test.ok('A6 the manual lines were not overwritten', (select count(*) from regulatory.source_composition_line s join regulatory.eaushadhi_line_review lr on lr.source_composition_line_id = s.id
   where lr.product_id = 2205 and s.raw_ingredient_name = 'Ghrita' and s.raw_quantity_value in (10, 20) and s.line_origin = 'MANUAL') = 2);

-- ====================================================================================================================================================
-- A5 responsibility separation with enforcement on: preparation, verification, approval and documents are different responsibilities
-- ====================================================================================================================================================
select test.eq('A5 there is exactly one responsibility check and it has no verification shortcut', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'regulatory' and p.proname = 'eaushadhi_require_responsibility_v1' and p.pronargs = 2), 1::bigint);
select test.eq('A5 ... and no three-argument form exists', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'regulatory' and p.proname = 'eaushadhi_require_responsibility_v1' and p.pronargs = 3), 0::bigint);
select test.seed_product(2206, 'Responsibility Matrix');
create temp table _ru as select * from (values ('prep','00000000-0000-4000-8000-000000002201'::uuid), ('verifier','00000000-0000-4000-8000-000000002202'::uuid), ('approver','00000000-0000-4000-8000-000000002203'::uuid),
  ('doc','00000000-0000-4000-8000-000000002204'::uuid), ('viewer','00000000-0000-4000-8000-000000002205'::uuid), ('admin','00000000-0000-4000-8000-000000002206'::uuid), ('term','00000000-0000-4000-8000-000000002207'::uuid)) v(n, id);
grant select on _ru to authenticated;
insert into public.user_permissions_canonical(user_id, target, can_view, can_edit) select id, 'module:e-aushadhi-automation', true, n <> 'viewer' from _ru on conflict do nothing;
insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) select id, r, test.u('approver') from (values
  ((select id from _ru where n = 'prep'), 'COMPOSITION_EDITOR'), ((select id from _ru where n = 'prep'), 'PRODUCT_DETAILS_EDITOR'),
  ((select id from _ru where n = 'verifier'), 'VERIFIER'), ((select id from _ru where n = 'approver'), 'APPROVER'),
  ((select id from _ru where n = 'doc'), 'DOCUMENT_EDITOR'), ((select id from _ru where n = 'admin'), 'ADMINISTRATOR'), ((select id from _ru where n = 'term'), 'TERMINOLOGY_EDITOR'),
  (test.u('editor'), 'QC_EDITOR')) g(id, r);
-- (QC and the remaining responsibilities need a holder before enforcement can be switched on)
insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) select (select id from _ru where n = 'doc'), r, test.u('approver') from (values ('QC_EDITOR')) g(r) on conflict do nothing;
select test.login((select id from _ru where n = 'admin'));
select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'audit A5 matrix with enforcement on');
select test.logout();
select test.ok('A5 enforcement is on for the matrix', regulatory.eaushadhi_responsibility_enforced_v1());
select test.login((select id from _ru where n = 'prep'));
create temp table _m1 as select public.rpc_eaushadhi_composition_line_save_v1(2206, null, 0, 'Matrix Ing', 'Matrix sp', 'Root', '4', 4, 'g', null, null) r;
grant select on _m1 to authenticated;
select test.logout();
select test.ok('A5 the preparation-only editor can prepare', (select (r->>'ok')::boolean from _m1));
create temp table _mx as select (r->>'line_id')::bigint id, (r->>'row_version')::bigint rv, (r->>'workflow_row_version')::bigint wrv from _m1;
grant select on _mx to authenticated;
-- verifier-only, approver-only, document-only and viewer: none can prepare, and a verification flag does not unlock preparation
select test.login((select id from _ru where n = 'verifier'));
select test.raises('A5 verifier-only cannot save composition content', $q$select public.rpc_eaushadhi_composition_line_save_v1(2206, null, (select wrv from _mx), 'Verifier Added', null, null, '1', 1, 'g', null, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('A5 verifier-only cannot use the verify flag on a line save to change content', $q$select public.rpc_eaushadhi_save_line_review((select id from _mx), (select rv from _mx), (select t from _opt), (select f from _opt), (select p from _opt), (select m from _opt), true, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.logout();
select test.login((select id from _ru where n = 'approver'));
select test.raises('A5 approver-only cannot save composition content', $q$select public.rpc_eaushadhi_composition_line_save_v1(2206, null, (select wrv from _mx), 'Approver Added', null, null, '1', 1, 'g', null, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('A5 approver-only cannot use the verify flag on a line save either (no APPROVER bypass)', $q$select public.rpc_eaushadhi_save_line_review((select id from _mx), (select rv from _mx), (select t from _opt), (select f from _opt), (select p from _opt), (select m from _opt), true, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.logout();
select test.login((select id from _ru where n = 'doc'));
select test.raises('A5 document-only cannot save composition content', $q$select public.rpc_eaushadhi_composition_line_save_v1(2206, null, (select wrv from _mx), 'Doc Added', null, null, '1', 1, 'g', null, null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.logout();
select test.login((select id from _ru where n = 'viewer'));
select test.raises('A5 a viewer cannot save at all (module edit access)', $q$select public.rpc_eaushadhi_composition_line_save_v1(2206, null, (select wrv from _mx), 'Viewer Added', null, null, '1', 1, 'g', null, null)$q$, '42501', null);
select test.logout();
-- the preparation-only editor cannot create shared terminology or approve
select test.login((select id from _ru where n = 'prep'));
select test.raises('A5 preparation-only cannot create a shared ingredient identity', $q$select public.rpc_eaushadhi_ingredient_identity_create_v1('Prep Identity', null, 'PLANT', null)$q$, '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.logout();
select test.login((select id from _ru where n = 'term'));
select test.ok('A5 the terminology holder can create a shared identity', (select (r->>'created')::boolean from (select public.rpc_eaushadhi_ingredient_identity_create_v1('Term Identity', null, 'PLANT', null) r) q));
select test.logout();
-- the independent verification step needs no preparation responsibility: verifier-only reaches the verify RPC and is refused by ITS OWN rules (state), not by a responsibility check
select test.login((select id from _ru where n = 'verifier'));
do $$ declare v_msg text; v_state text;
begin
  begin perform public.rpc_eaushadhi_verify_product(2206, 1, 'matrix verification attempt');
  exception when others then get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate;
  end;
  if coalesce(v_msg, '') like 'RESPONSIBILITY_ROLE_REQUIRED%' then raise exception 'ASSERT_FAIL|A5 verifier-only was refused for a missing preparation responsibility when verifying'; end if;
  raise notice 'ASSERT_PASS|A5 verifier-only reaches product verification without any preparation responsibility (outcome: %)', coalesce(v_msg, 'ok');
end $$;
select test.logout();

rollback;
