-- 20 — controlled revision of an approved formulation (EA-NATIVE-PREP). The approved version and its evidence stay untouched until a replacement is
-- approved; execution readiness is invalidated the moment a revision is opened; promotion retires the old version and approves the new one atomically.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
-- 2001: a fully ready classical product whose approved version really has lines and evidence (rebuilt below); 2002: entry already started (Product-262-like);
-- 2003: never approved
select test.seed_ready_product(2001, 'Revision Product');
select test.seed_ready_product(2002, 'Entry Started Product');
select test.mark_pd_portal_verified(2002);
select test.seed_product(2003, 'Never Approved');

-- build a real approved version 1 for 2001: two lines evidenced by the two working source lines
create temp table _sl as select s.id, s.source_row_no from regulatory.source_composition_line s where s.matched_product_id = 2001 order by s.source_row_no;
update regulatory.source_composition_line set raw_quantity_value = 5 + source_row_no, raw_quantity_text = (5 + source_row_no)::text, raw_unit_text = 'g', raw_part_used = 'Root',
       raw_ingredient_name = 'Ingredient ' || source_row_no, raw_scientific_name = 'Species ' || source_row_no where matched_product_id = 2001;
insert into regulatory.ingredient_identity(canonical_name, scientific_name, ingredient_kind) select 'Ingredient ' || source_row_no, 'Species ' || source_row_no, 'PLANT' from _sl;
insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, resolution_status, match_method, resolved_by)
  select s.id, 2001, i.id, 'VERIFIED', 'TEST', test.u('approver') from _sl s join regulatory.ingredient_identity i on i.canonical_name = 'Ingredient ' || s.source_row_no;
set session_replication_role = replica;
delete from regulatory.formulation_version where product_id = 2001;
set session_replication_role = origin;
with i as (insert into regulatory.formulation_version(product_id, version_no, composition_title, authority_type, status, effective_from)
  values (2001, 1, 'T', 'CLASSICAL_ACCEPTED_REFERENCE', 'DRAFT', current_date - 10) returning id) select id as fv from i \gset
insert into regulatory.formulation_line(formulation_version_id, line_no, ingredient_id, ingredient_type_term_id, ingredient_form_term_id, part_used_term_id, quantity_mode, quantity_value, measurement_term_id, declared_quantity_text)
  select :fv, s.source_row_no, i.id, test.dom_term('INGREDIENT_ROLE'), test.dom_term('INGREDIENT_FORM'), test.dom_term('PART_USED'), 'EXACT', 5 + s.source_row_no, test.dom_term('MEASUREMENT_UNIT'), (5 + s.source_row_no)::text
  from _sl s join regulatory.ingredient_identity i on i.canonical_name = 'Ingredient ' || s.source_row_no;
insert into regulatory.formulation_line_evidence(formulation_line_id, source_line_id, evidence_role, comparison_result, is_authoritative)
  select fl.id, s.id, 'STRUCTURED_SOURCE', 'NORMALIZED_MATCH', true from _sl s join regulatory.formulation_line fl on fl.formulation_version_id = :fv and fl.line_no = s.source_row_no;
-- write the approved lines exactly as promotion would (from the canonical approval-content projection), so cancel's content comparison is meaningful
update regulatory.formulation_line l set ingredient_id = w.ingredient_identity_id, ingredient_type_term_id = w.ingredient_type_term_id, ingredient_form_term_id = w.ingredient_form_term_id,
       part_used_term_id = w.part_used_term_id, measurement_term_id = w.measurement_term_id, reference_publication_id = w.reference_publication_id, reference_text = w.reference_text,
       quantity_mode = w.quantity_mode, quantity_value = w.quantity_value, declared_quantity_text = w.declared_quantity_text
  from regulatory.formulation_line_evidence e join regulatory.eaushadhi_working_composition_lines_v1(2001) w on w.source_line_id = e.source_line_id
 where e.formulation_line_id = l.id and l.formulation_version_id = :fv;
update regulatory.formulation_version set status = 'APPROVED', approved_by = test.u('approver'), approved_at = now() where id = :fv;
select test.eq('V0 setup: product 2001 has one approved version with two evidenced lines', (select count(*) from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = :fv), 2::bigint);
create function test.fhash(p_product integer, p_version bigint) returns text language sql stable as $f$
  select md5(coalesce((select string_agg(to_jsonb(v)::text, '|' order by v.id) from regulatory.formulation_version v where v.id = p_version), '')
   || coalesce((select string_agg(to_jsonb(l)::text, '|' order by l.id) from regulatory.formulation_line l where l.formulation_version_id = p_version), '')
   || coalesce((select string_agg(to_jsonb(e)::text, '|' order by e.formulation_line_id, e.source_line_id) from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = p_version), '')
   || coalesce((select string_agg(to_jsonb(s)::text, '|' order by s.id) from regulatory.source_composition_line s where s.id in (select e.source_line_id from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = p_version)), ''))
$f$;
create temp table _fp as select test.fhash(2001, :fv) h;
create temp table _wf0 as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2001;
grant select on _wf0, _fp to authenticated;
create temp table _wf2 as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2002;
grant select on _wf2 to authenticated;
create temp table _rd0 as select (test.row(2001)->>'cp_prep') cp, coalesce((test.row(2001)->>'portal_ready')::boolean, false) pr, (test.row(2001)->>'cp_required')::int lines;
grant select on _rd0 to authenticated;

-- V1 authority and preconditions ------------------------------------------------------------------------------------------------------------------
select test.login(test.u('editor'));
select test.raises('V1 an editor (not an approver) cannot open a revision', $q$select public.rpc_eaushadhi_formulation_revision_open_v1(2001, (select rv from _wf0), 'label correction needed for the root part')$q$, '42501', 'APPROVER_ROLE_REQUIRED%');
select test.logout();
select test.login(test.u('approver'));
select test.raises('V1 a reason is mandatory', $q$select public.rpc_eaushadhi_formulation_revision_open_v1(2001, (select rv from _wf0), 'short')$q$, '22023', 'INVALID_INPUT%');
select test.raises('V1 a stale workflow version is refused', $q$select public.rpc_eaushadhi_formulation_revision_open_v1(2001, 999, 'label correction needed for the root part')$q$, '40001', 'STALE_ROW_VERSION%');
select test.raises('V1 a product that is not approved has nothing to revise', $q$select public.rpc_eaushadhi_formulation_revision_open_v1(2003, 1, 'label correction needed for the root part')$q$, 'P0002', 'NOT_FOUND%');
select test.raises('V1 a product whose portal entry has started cannot be revised (Product 262 restriction preserved)', $q$select public.rpc_eaushadhi_formulation_revision_open_v1(2002, (select rv from _wf2), 'label correction needed for the root part')$q$, '55000', 'INVALID_TRANSITION%entry%');
select test.logout();

-- V2 opening the revision --------------------------------------------------------------------------------------------------------------------------
select test.login(test.u('approver'));
create temp table _o1 as select public.rpc_eaushadhi_formulation_revision_open_v1(2001, (select rv from _wf0), 'label correction needed for the root part') r;
select test.raises('V2 a second open revision is refused', $q$select public.rpc_eaushadhi_formulation_revision_open_v1(2001, (select rv + 1 from _wf0), 'second attempt at the same revision')$q$, '55000', 'INVALID_TRANSITION%already open%');
select test.logout();
select test.eq('V2 a working draft version was added beside the approved one', (select count(*) from regulatory.formulation_version where product_id = 2001 and status = 'DRAFT' and authority_type = 'WORKING_DRAFT'), 1::bigint);
select test.eq('V2 exactly one approved version still exists (the old one stays current)', (select count(*) from regulatory.formulation_version where product_id = 2001 and status = 'APPROVED' and effective_to is null), 1::bigint);
select test.ok('V2 the old approved version, its lines, its evidence and the evidencing source lines are byte-identical to before', test.fhash(2001, :fv) = (select h from _fp) and (select count(*) from regulatory.formulation_line where formulation_version_id = :fv) = 2);
select test.ok('V2 execution readiness is invalidated immediately: composition not ready, revision blocker present, workflow no longer verified',
  test.has_blocker(2001, 'PENDING_VERIFICATION:COMPOSITION_REVISION_OPEN') and not coalesce((test.row(2001)->>'cp_prep') = 'VERIFIED', false) and not coalesce((test.row(2001)->>'portal_ready')::boolean, false));
select test.ok('V2 the workflow left VERIFIED and its version moved on', (select review_status <> 'VERIFIED' and verified_by is null and row_version = (select rv + 1 from _wf0) from regulatory.eaushadhi_product_workflow where product_id = 2001));
select test.ok('V2 the audit trail records the opening', exists (select 1 from regulatory.audit_event where entity_table = 'eaushadhi_formulation_revision' and entity_key like '2001:%'));

-- V3 evidence immutability --------------------------------------------------------------------------------------------------------------------------
select test.raises('V3 the evidencing source line of an approved version cannot be edited', $q$update regulatory.source_composition_line set raw_quantity_value = 99 where id = (select id from _sl limit 1)$q$, null, '%');
select test.raises('V3 ... nor deleted', $q$delete from regulatory.source_composition_line where id = (select id from _sl limit 1)$q$, null, '%');

-- V3b cancelling an accidentally opened revision: allowed while nothing has diverged, approver-only, and it leaves the product IN_REVIEW (re-verification needed)
select test.login(test.u('editor'));
select test.raises('V3b a non-approver cannot cancel', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2001, (select rv + 1 from _wf0), 'opened by mistake on this product')$q$, '42501', 'APPROVER_ROLE_REQUIRED%');
select test.logout();
select test.login(test.u('approver'));
select test.raises('V3b a stale version is refused', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2001, 999, 'opened by mistake on this product')$q$, '40001', 'STALE_ROW_VERSION%');
select test.raises('V3b a reason is mandatory', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2001, (select rv + 1 from _wf0), 'x')$q$, '22023', 'INVALID_INPUT%');
create temp table _c as select public.rpc_eaushadhi_formulation_revision_cancel_v1(2001, (select rv + 1 from _wf0), 'opened by mistake on this product') r;
select test.logout();
select test.ok('V3b cancelled: the draft is gone, the approved version is byte-identical, the product needs re-verification', (select (r->>'requires_reverification')::boolean from _c)
  and not exists (select 1 from regulatory.formulation_version where product_id = 2001 and status = 'DRAFT') and test.fhash(2001, :fv) = (select h from _fp)
  and (select review_status from regulatory.eaushadhi_product_workflow where product_id = 2001) <> 'VERIFIED');
select test.eq('V3b the cancellation is audited', (select count(*) from regulatory.audit_event where entity_table = 'eaushadhi_formulation_revision' and new_data->>'event' = 'REVISION_CANCELLED'), 1::bigint);
select test.login(test.u('approver'));
select test.raises('V3b nothing is left to cancel', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2001, (select rv + 2 from _wf0), 'second cancel attempt here')$q$, '55000', 'INVALID_TRANSITION%');
create temp table _o2 as select public.rpc_eaushadhi_formulation_revision_open_v1(2001, (select rv + 2 from _wf0), 'reopened for the real label correction') r;
select test.logout();
select test.eq('V3b a revision can be opened again afterwards', (select count(*) from regulatory.formulation_version where product_id = 2001 and status = 'DRAFT'), 1::bigint);

-- V4 working changes during the revision --------------------------------------------------------------------------------------------------------------
create temp table _g as select lr.source_composition_line_id sid, lr.row_version rv, s.source_row_no rn from regulatory.eaushadhi_line_review lr join regulatory.source_composition_line s on s.id = lr.source_composition_line_id where lr.product_id = 2001;
create temp table _g2 as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2001;
grant select on _g, _g2 to authenticated;
select test.login(test.u('editor'));
select test.raises('V4 a verified line is locked even during a revision until it is reopened', $q$select public.rpc_eaushadhi_composition_line_save_v1(2001, (select sid from _g where rn = 1), (select rv from _g where rn = 1), 'Ingredient 1', 'Species 1', 'Leaf', '9', 9, 'g', null, 'part used corrected from the licensed label')$q$, null, '%locked%');
create temp table _ro as select * from public.rpc_eaushadhi_reopen_line_review((select sid from _g where rn = 1), (select rv from _g where rn = 1), 'reopen to correct the part used');
select test.logout();
create temp table _g1 as select row_version rv from regulatory.eaushadhi_line_review where source_composition_line_id = (select sid from _g where rn = 1);
grant select on _g1 to authenticated;
select test.login(test.u('editor'));
create temp table _e1 as select public.rpc_eaushadhi_composition_line_save_v1(2001, (select sid from _g where rn = 1), (select rv from _g1), 'Ingredient 1', 'Species 1', 'Leaf', '9', 9, 'g', null, 'part used corrected from the licensed label') r;
select test.logout();
select test.ok('V4 correcting an evidenced line replaced it with a new manual copy (the evidencing line is untouched)', (select (r->>'line_id')::bigint <> (select sid from _g where rn = 1) from _e1)
   and (select raw_quantity_value from regulatory.source_composition_line where id = (select sid from _g where rn = 1)) = 6
   and (select match_status from regulatory.source_composition_line where id = (select sid from _g where rn = 1)) in ('REJECTED','AUTO_MATCHED','MANUAL_MATCHED','CONFIRMED','DIRECT_ENTRY') );
select test.eq('V4 membership is the same three-way: line reviews, readiness count, and the replacement', (select count(*) from regulatory.eaushadhi_line_review where product_id = 2001), (select (test.row(2001)->>'cp_required')::bigint));
select test.eq('V4 the working composition still has two members (old line replaced, not added)', (select count(*) from regulatory.eaushadhi_line_review where product_id = 2001), 2::bigint);

create temp table _wfc as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2001;
grant select on _wfc to authenticated;
select test.login(test.u('approver'));
select test.raises('V4 a revision with working changes cannot be cancelled', $q$select public.rpc_eaushadhi_formulation_revision_cancel_v1(2001, (select rv from _wfc), 'cancel after real working changes')$q$, '55000', 'REVISION_HAS_WORKING_CHANGES%');
select test.logout();

-- V5 re-verification (test fixture shortcut for the four-eyes reviews, which are covered by suites 04/07) and promotion -----------------------------------------
update regulatory.eaushadhi_line_review lr set review_status = 'VERIFIED', reviewed_by = test.u('approver'), reviewed_at = now(), saved_for_review_by = test.u('editor'),
       selected_ingredient_type_option_id = test.opt('INGREDIENT_TYPE'), selected_ingredient_form_option_id = test.opt('INGREDIENT_FORM'), selected_part_used_option_id = test.opt('PART_USED'),
       selected_measurement_option_id = test.opt('MEASUREMENT_UNIT'), selected_reference_work_term_id = test.ref_term('VERIFIED') where lr.product_id = 2001;
update regulatory.eaushadhi_product_workflow set review_status = 'VERIFIED', verified_by = test.u('approver'), verified_at = now() where product_id = 2001;
create temp table _g3 as select row_version rv from regulatory.eaushadhi_product_workflow where product_id = 2001;
grant select on _g3 to authenticated;
-- promotion keeps its pre-existing authorisation (module edit access); every input it needs is already four-eyes verified by an APPROVER, and once
-- responsibility enforcement is on it additionally requires the APPROVER role (covered by suite 18's role model).
select test.login(test.u('approver'));
select test.raises('V5 promotion with a stale workflow version fails and changes nothing', $q$select public.rpc_eaushadhi_promote_verified_formulation(2001, 999, null)$q$, null, 'Stale workflow%');
create temp table _pr as select public.rpc_eaushadhi_promote_verified_formulation(2001, (select rv from _g3), 'revision approved after label check') v;
select test.logout();
select test.eq('V5 the revision was promoted into the working draft row', (select v from _pr), (select id from regulatory.formulation_version where product_id = 2001 and status = 'APPROVED' and effective_to is null));
select test.eq('V5 exactly one approved version, and the old one is retired with an end date', (select count(*) from regulatory.formulation_version where product_id = 2001 and status = 'APPROVED') * 10
   + (select count(*) from regulatory.formulation_version where product_id = 2001 and status = 'RETIRED' and effective_to is not null and id = :fv), 11::bigint);
select test.eq('V5 the retired version keeps its lines and evidence untouched', (select count(*) from regulatory.formulation_line l join regulatory.formulation_line_evidence e on e.formulation_line_id = l.id where l.formulation_version_id = :fv), 2::bigint);
select test.eq('V5 the new version has the two working lines', (select count(*) from regulatory.formulation_line where formulation_version_id = (select v from _pr)), 2::bigint);
select test.eq('V5 the replacement line is evidenced as manual entry (not an import)', (select count(*) from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = (select v from _pr) and e.evidence_role = 'MANUAL_ENTRY' and not e.is_authoritative), 1::bigint);
select test.eq('V5 the untouched line keeps its structured-source evidence', (select count(*) from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id where l.formulation_version_id = (select v from _pr) and e.evidence_role = 'STRUCTURED_SOURCE'), 1::bigint);
select test.eq('V5 no open revision remains', (select count(*) from regulatory.formulation_version where product_id = 2001 and status = 'DRAFT'), 0::bigint);
select test.raises('V5 an approved version cannot gain lines directly (guard preserved)', format($q$insert into regulatory.formulation_line(formulation_version_id, line_no, ingredient_id, ingredient_type_term_id, quantity_mode, declared_quantity_text) select %s, 9, id, test.dom_term('INGREDIENT_ROLE'), 'TEXTUAL_OR_SPECIAL', 'x' from regulatory.ingredient_identity limit 1$q$, (select v from _pr)), null, '%');

-- V6 a second promotion without a revision is refused ---------------------------------------------------------------------------------------------------
select test.login(test.u('approver'));
select test.raises('V6 promoting again without an open revision is refused', $q$select public.rpc_eaushadhi_promote_verified_formulation(2001, (select row_version from regulatory.eaushadhi_product_workflow where product_id = 2001), null)$q$, null, '%');
select test.logout();
rollback;
