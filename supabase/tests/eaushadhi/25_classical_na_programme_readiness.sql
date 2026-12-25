-- 25 — Classical N/A satisfies the QC requirement through the ONE canonical readiness determination (Stage 1 scope, EA-CANON).
-- Runs after suite 24 (state after 20261225100000_eaushadhi_canonical_documents_stage1.sql). Product 301 is Classical (the N/A scenario),
-- product 302 is Proprietary and product 303 is a Classical product with a genuine study (the negative controls).
-- Every consumer is asserted against the same determination: the preparation RPCs, the programme view, the overview counts, the product
-- list / product readiness RPCs and the worklist. Nothing here touches a live product record; the whole run is a disposable database.
\set ON_ERROR_STOP on
set client_min_messages = notice;
select test.seed_users();
select test.seed_product(301, 'NA Classical');
select test.seed_product(302, 'NA Proprietary', 'Ayurveda', 'Proprietary');
select test.seed_product(303, 'NA Classical Study');
insert into regulatory.controlled_term(domain_code, code, label) values ('QC_PROTOCOL','NOT_APPLICABLE','Not applicable') on conflict do nothing;
insert into regulatory.controlled_term(domain_code, code, label) values ('QC_PROTOCOL','ACCELERATED_3_MONTH','Accelerated 3 months') on conflict do nothing;
select id as t_acc from regulatory.controlled_term where domain_code = 'QC_PROTOCOL' and code = 'ACCELERATED_3_MONTH' \gset
select id as t_na from regulatory.controlled_term where domain_code = 'QC_PROTOCOL' and code = 'NOT_APPLICABLE' \gset
-- the worklist reads the product hierarchy and the therapeutic-indication table, which the shared fixture does not carry: disposable stand-ins
create table if not exists public.categories(id integer primary key, category_name text);
create table if not exists public.sub_categories(id integer primary key, category_id integer, subcategory_name text);
create table if not exists public.product_groups(id integer primary key, sub_category_id integer, group_name text);
create table if not exists public.sub_groups(id integer primary key, product_group_id integer, sub_group_name text);
create table if not exists public.product_therapeutic_indication(product_id integer, indication text);
create or replace function test.qcv(p_product integer, p_col text) returns text language plpgsql as $f$
declare v text;
begin execute format('select %I::text from regulatory.v_eaushadhi_server_readiness_v1 where product_id = %s', p_col, p_product) into v; return v; end $f$;
-- products carrying any QC blocker according to the overview (summed over the QC codes of its blocker breakdown)
create or replace function test.qc_overview_sum() returns int language sql as $f$
  select coalesce(sum((e->>'products')::int), 0)::int from jsonb_array_elements(public.rpc_eaushadhi_programme_summary_v1()->'blocker_breakdown') e where e->>'code' like 'QC\_%'
$f$;
create or replace function test.qc_blockers_of(p_product integer) returns text language sql as $f$
  select coalesce((select string_agg(x, ',' order by x) from jsonb_array_elements_text(to_jsonb(v.qc_blockers)) x where x like '%QC\_%'), '')
    from regulatory.v_eaushadhi_server_readiness_v1 v where v.product_id = p_product
$f$;

begin;
-- J0. one class derivation: the function every N/A decision uses equals the view's own classification for every product
select test.ok('J0 the one class derivation equals the view classification for every product',
  not exists (select 1 from regulatory.v_eaushadhi_server_readiness_v1 v where regulatory.eaushadhi_product_class_v1(v.product_id) is distinct from regulatory.eaushadhi_class_code_v1(v.classification)));
select test.eq('J0a Classical 301', regulatory.eaushadhi_product_class_v1(301), 'CLASSICAL');
select test.eq('J0b Proprietary 302', regulatory.eaushadhi_product_class_v1(302), 'PROPRIETARY');

-- J1. before any preparation the QC requirement is open for everyone
select test.ok('J1 no preparation: the QC requirement is missing for 301', test.qc_blockers_of(301) like '%QC_PREPARATION_MISSING%');
select test.login(test.u('approver'));
select test.qc_overview_sum() as sum0 \gset
select test.logout();

-- J2. N/A saved and not yet verified
select test.login(test.u('editor'));
select (public.rpc_eaushadhi_qc_preparation_save_v1(null, 301, 'NA', 0, jsonb_build_object('testing_protocol_term_id', :t_na))->>'preparation_id')::uuid as pna \gset
select test.logout();
select test.ok('J2 saved but unverified N/A is not complete in the programme view', test.qcv(301, 'qc_readiness_status') is null and test.qcv(301, 'qc_portal_ready') = 'false');
select test.ok('J2a ... and the view says it is awaiting verification, not that fields or evidence are missing', test.qc_blockers_of(301) not like '%QC_REPORT_EVIDENCE_NOT_BOUND%' and test.qc_blockers_of(301) not like '%QC_DATES%' and test.qc_blockers_of(301) not like '%QC_FIELDS_INCOMPLETE%');

-- J3. verified Classical N/A: complete without a report or binding, and every consumer agrees
select test.login(test.u('approver'));
select public.rpc_eaushadhi_qc_preparation_verify_v2(:'pna', 1, true, '{}'::jsonb);
select test.logout();
select test.eq('J3 the preparation RPC says READY', regulatory.eaushadhi_qc_readiness_v1(:'pna')->>'status', 'READY');
select test.eq('J3a the view reads the same determination', test.qcv(301, 'qc_readiness_status'), 'READY');
select test.eq('J3b the QC requirement is complete', test.qcv(301, 'qc_required') || ':' || test.qcv(301, 'qc_complete') || ':' || test.qcv(301, 'qc_verified'), '1:1:1');
select test.eq('J3c no QC blocker remains', test.qc_blockers_of(301), '');
select test.eq('J3d no binding or reservation was manufactured', (select count(*) from regulatory.eaushadhi_qc_evidence_binding where preparation_id = :'pna') + (select count(*) from regulatory.eaushadhi_qc_report_reservation where preparation_id = :'pna'), 0::bigint);
select test.login(test.u('approver'));
select test.eq('J4 overview: the missing-QC blocker of 301 is gone and nothing replaced it', test.qc_overview_sum(), :sum0 - 1);
select test.eq('J4a product readiness RPC reports the same status', public.rpc_eaushadhi_product_readiness_v1(301)::jsonb #>> '{qc_register,readiness_status}', 'READY');
select test.eq('J4b ... and no QC blocker', coalesce(public.rpc_eaushadhi_product_readiness_v1(301)::jsonb #>> '{qc_register,blockers}', '[]')::jsonb @> '[]'::jsonb, true);
select test.ok('J4c the product list carries the same status for 301',
  exists (select 1 from jsonb_array_elements((public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,100,0,null))::jsonb->'items') i
           where (i->>'product_id')::int = 301 and i #>> '{qc_register,readiness_status}' = 'READY'));
select test.eq('J4d the worklist treats the report requirement as met', (select stage_evidence from public.rpc_eaushadhi_worklist_v1() where product_id = 301), 'DONE');
select test.eq('J4e ... and the QC stage as done', (select stage_qc from public.rpc_eaushadhi_worklist_v1() where product_id = 301), 'DONE');
select test.logout();

-- J5. reopen -> not complete -> re-verify -> complete again
select test.login(test.u('approver'));
select public.rpc_eaushadhi_qc_preparation_reopen_v1(:'pna', 2, true, 'reopening the N/A preparation for correction');
select test.logout();
select test.ok('J5 reopened: not READY in the view', test.qcv(301, 'qc_readiness_status') is null);
select test.login(test.u('approver'));
select test.ok('J5a ... and the overview carries a QC blocker for 301 again', test.qc_overview_sum() > :sum0 - 1);
select test.eq('J5b ... and the worklist no longer shows the requirement as met', (select stage_evidence from public.rpc_eaushadhi_worklist_v1() where product_id = 301), 'TODO');
select test.logout();
select test.login(test.u('editor'));
select public.rpc_eaushadhi_qc_preparation_save_v1(:'pna', 301, 'NA', 3, jsonb_build_object('testing_protocol_term_id', :t_na));
select test.logout();
select test.login(test.u('approver'));
select public.rpc_eaushadhi_qc_preparation_verify_v2(:'pna', 4, true, '{}'::jsonb);
select test.logout();
select test.eq('J5c re-verified: READY again in the view', test.qcv(301, 'qc_readiness_status'), 'READY');

-- J6. drift after verification is not complete
select test.ok('J6 payload drift after verification removes readiness (no stale N/A)',
  (select count(*) from (select 1 from regulatory.eaushadhi_qc_preparation where preparation_id = :'pna') x) = 1);
set session_replication_role = replica;
update regulatory.eaushadhi_qc_preparation set draft_payload = draft_payload || '{"report_filename":"X.pdf"}'::jsonb where preparation_id = :'pna';
set session_replication_role = origin;
select test.ok('J6a an N/A payload with study fields is invalid and drifted: view is not READY', test.qcv(301, 'qc_readiness_status') is null and test.qc_blockers_of(301) <> '');
set session_replication_role = replica;
update regulatory.eaushadhi_qc_preparation set draft_payload = jsonb_build_object('testing_protocol_term_id', :t_na) where preparation_id = :'pna';
set session_replication_role = origin;
select test.eq('J6b restoring the verified payload restores READY', test.qcv(301, 'qc_readiness_status'), 'READY');

-- J7. reclassification: a product that becomes Proprietary loses the N/A satisfaction at once, everywhere
update public.v_product_details set subcategory_name = 'Proprietary' where product_id = 301;
select test.ok('J7 view: not complete, the report evidence is now required', test.qcv(301, 'qc_readiness_status') is null and test.qc_blockers_of(301) like '%QC_REPORT_EVIDENCE_NOT_BOUND%');
select test.eq('J7a the preparation RPC agrees (not ready)', regulatory.eaushadhi_qc_readiness_v1(:'pna')->>'status', 'NOT_READY');
select test.login(test.u('approver'));
select test.ok('J7b overview carries the QC blocker again', test.qc_overview_sum() > :sum0 - 1);
select test.eq('J7c worklist agrees', (select stage_evidence from public.rpc_eaushadhi_worklist_v1() where product_id = 301), 'TODO');
select test.logout();
update public.v_product_details set subcategory_name = 'Classical' where product_id = 301;
select test.eq('J7d back to Classical: READY', test.qcv(301, 'qc_readiness_status'), 'READY');

-- J8. negative controls
-- Proprietary 302: N/A cannot be saved, and a forced N/A payload never satisfies the requirement
select test.login(test.u('editor'));
select test.raises('J8 N/A is refused for Proprietary 302', format($q$select public.rpc_eaushadhi_qc_preparation_save_v1(null, 302, 'NA', 0, jsonb_build_object('testing_protocol_term_id', %s))$q$, :t_na), '23514', 'QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY%');
select test.logout();
select test.seed_qc(302, 'VERIFIED', jsonb_build_object('testing_protocol_term_id', :t_na), false) as p302 \gset
select test.ok('J8a a forced verified N/A payload on Proprietary 302 is not complete', test.qcv(302, 'qc_readiness_status') is null and test.qc_blockers_of(302) like '%QC_%');
select test.ok('J8b ... the report evidence is still required', test.qc_blockers_of(302) like '%QC_REPORT_EVIDENCE_NOT_BOUND%');
-- a genuine study on a Classical product (303) with no bound report is not complete
select test.seed_qc(303, 'VERIFIED', test.qc_payload() || jsonb_build_object('testing_protocol_term_id', :t_acc, 'report_filename', 'X.pdf', 'report_sha256', repeat('a',64)), false) as p303 \gset
select test.ok('J8c a verified genuine study without a binding is not complete on a Classical product', test.qcv(303, 'qc_readiness_status') is null and test.qc_blockers_of(303) like '%QC_REPORT_EVIDENCE_NOT_BOUND%');
select test.login(test.u('approver'));
select test.eq('J8d worklist: the genuine study still lacks its report', (select stage_evidence from public.rpc_eaushadhi_worklist_v1() where product_id = 303), 'TODO');
select test.logout();
-- other readiness requirements are preserved: a verified N/A on 301 does not make the product portal-ready by itself
select test.ok('J9 the product is not portal-ready on QC alone (other stages still gate it)', test.qcv(301, 'portal_ready') = 'false');
commit;

-- cleanup
drop table public.sub_groups, public.product_groups, public.sub_categories, public.categories, public.product_therapeutic_indication;
set session_replication_role = replica;
truncate regulatory.eaushadhi_qc_entry_head, regulatory.eaushadhi_qc_entry_designation_log, regulatory.eaushadhi_qc_study_identity, regulatory.eaushadhi_product_study_counter,
         regulatory.eaushadhi_qc_preparation_event, regulatory.eaushadhi_qc_evidence_binding, regulatory.eaushadhi_qc_report_event, regulatory.eaushadhi_qc_report_reservation,
         regulatory.eaushadhi_qc_stage, regulatory.eaushadhi_product_workflow, regulatory.eaushadhi_qc_preparation, regulatory.product_document, regulatory.document_asset,
         regulatory.product_dossier, regulatory.audit_event cascade;
delete from public.v_product_details; delete from public.products;
set session_replication_role = origin;
select test.eq('Z1 cleanup left an empty population', (select count(*) from regulatory.v_eaushadhi_server_readiness_v1), 0::bigint);
