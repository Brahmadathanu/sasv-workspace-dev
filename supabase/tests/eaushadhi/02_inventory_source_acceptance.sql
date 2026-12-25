-- 02 — licensed product inventory and source coverage (edge cases 1,2,3,4,26,28)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
-- E1: one licensed product with several SKUs counts once (population = licensed products, never SKUs)
select test.seed_product(201, 'Multi SKU Product');
insert into public.skus(product_id, sku_code) select 201, 'SKU-'||g from generate_series(1,6) g;
select test.eq('E1 licensed product with 6 SKUs is one inventory row', (select count(*) from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 201), 1::bigint);
select test.eq('E1 population does not follow SKU count', (select count(*) from regulatory.v_eaushadhi_server_readiness_v1), 1::bigint);
-- E2: duplicate / ambiguous identity is surfaced, never silently excluded
select test.seed_product(202, 'Dup Name Product');
select test.seed_product(203, 'dup name product ');
select test.ok('E2 duplicate names flagged on both rows', test.has_blocker(202,'AMBIGUOUS_PRODUCT_NAME') and test.has_blocker(203,'AMBIGUOUS_PRODUCT_NAME'));
select test.eq('E2 ambiguous product has overall IDENTITY_CONFLICT', test.row(202)->>'overall_status', 'IDENTITY_CONFLICT');
select test.eq('E2 ambiguous product next action', test.row(202)->>'next_required_action', 'RESOLVE_PRODUCT_IDENTITY');
-- licensed (classification) but no in-scope dossier / dossier in scope but not licensed class / missing product record
select test.seed_product(204, 'Held Product', 'Ayurveda', 'Classical', false);
select test.seed_product(205, 'Wrong Class Product', 'Ayurveda', 'Patent');
-- production has an FK product_dossier.product_id -> products; this defensive row can only exist if the FK were bypassed, so simulate that explicitly
set local session_replication_role = replica;
insert into regulatory.product_dossier(product_id, scope_decision) values (206, 'IN_SCOPE');          -- no products row
set local session_replication_role = origin;
select test.ok('E2 licensed product without in-scope dossier is listed', test.has_blocker(204,'NOT_IN_DOSSIER_SCOPE'));
select test.ok('E2 in-scope dossier with non-licensed classification is listed', test.has_blocker(205,'NOT_LICENSED_CLASSIFICATION'));
select test.ok('E2 in-scope dossier without product record is listed', test.has_blocker(206,'PRODUCT_RECORD_MISSING'));
select test.eq('E2 every identity problem is counted in the population (nothing silently excluded)',
  (select count(*) from regulatory.v_eaushadhi_server_readiness_v1 where product_id between 201 and 206), 6::bigint);
select test.ok('E2 identity conflicts are not complete or portal ready', not exists (
  select 1 from regulatory.v_eaushadhi_server_readiness_v1 where product_id in (202,203,204,205,206) and (is_complete or portal_ready)));
-- E3: product with no source data at all
select test.seed_product(210, 'No Source Product');
-- EA-NATIVE-PREP intentional change: an unprepared licensed product is NOT_STARTED (it was NO_SOURCE while an import or a verified source resolution was a precondition)
select test.eq('E3 source_status NOT_STARTED', test.row(210)->>'source_status', 'NOT_STARTED');
select test.eq('E3 stage preparation NOT_STARTED (pd/cp/qc)', (test.row(210)->>'pd_prep')||(test.row(210)->>'cp_prep')||(test.row(210)->>'qc_prep'), 'NOT_STARTEDNOT_STARTEDNOT_STARTED');
select test.ok('E3 missing information is an explicit blocker, and no import or source resolution is demanded', test.has_blocker(210,'COMPOSITION_NOT_ENTERED') and test.has_blocker(210,'QC_PREPARATION_MISSING')
  and not test.has_blocker(210,'SOURCE_RESOLUTION_MISSING') and not test.has_blocker(210,'COMPOSITION_SOURCE_MISSING'));
-- E4: partially populated source record
select test.seed_product(211, 'Partial Source Product');
select test.seed_resolution(211);
select test.seed_pd(211, 'PENDING', false);
select test.seed_composition(211, 4, 'PENDING', 'VERIFIED', true, false);
select test.eq('E4 partial: source_status PARTIAL', test.row(211)->>'source_status', 'PARTIAL');
select test.eq('E4 partial: composition IN_PREPARATION', test.row(211)->>'cp_prep', 'IN_PREPARATION');
select test.ok('E4 partial: line options incomplete named', test.has_blocker(211,'COMPOSITION_LINE_OPTIONS_INCOMPLETE'));
select test.ok('E4 partial: details/classification/actions gaps named', test.has_blocker(211,'DETAILS_REVIEW_INCOMPLETE') and test.has_blocker(211,'ACTIONS_MISSING'));
select test.eq('E4 composition counts: required 4 complete 0', (test.row(211)->>'cp_required')||'/'||(test.row(211)->>'cp_complete'), '4/0');
-- E28: non-applicable is never inferred from absent evidence: every stage is applicable and reported missing
select test.ok('E28 all three stages are applicable even with no evidence', (select bool_and((public_stage->>'applicable')::boolean) from (
   select jsonb_array_elements(jsonb_build_array(r->'product_details', r->'composition', r->'qc_register')) public_stage
     from (select regulatory.eaushadhi_readiness_json_v1(v) r from regulatory.v_eaushadhi_server_readiness_v1 v where v.product_id = 210) q) s));
select test.ok('E28 missing evidence is not NOT_APPLICABLE anywhere', not exists (
   select 1 from regulatory.v_eaushadhi_server_readiness_v1 where 'NOT_APPLICABLE' in (pd_prep, cp_prep, qc_prep, pd_portal_status, cp_portal_status)));
-- inventory RPC behaviour under a real login
select test.login(test.u('viewer'));
select test.eq('inventory total matches the view', (public.rpc_eaushadhi_product_inventory_v1()->>'total')::int, 8);
select test.eq('filter by licensed product id', jsonb_array_length(public.rpc_eaushadhi_product_inventory_v1(null, 201)->'items'), 1);
select test.eq('search is literal (percent is not a wildcard)', (public.rpc_eaushadhi_product_inventory_v1('%')->>'total')::int, 0);
select test.eq('search by name fragment', (public.rpc_eaushadhi_product_inventory_v1('multi sku')->>'total')::int, 1);
select test.eq('filter by classification (classical, case-insensitive)', (public.rpc_eaushadhi_product_inventory_v1(null, null, null, 'CLASSICAL')->>'total')::int, 6);
select test.eq('filter by readiness', (public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,'IDENTITY_CONFLICT')->>'total')::int, 5);
select test.eq('filter by blocker code', (public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,'AMBIGUOUS_PRODUCT_NAME')->>'total')::int, 2);
select test.eq('page size is honoured and cursor returned', (public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,5)->>'next_cursor')::int, 205);
select test.eq('cursor pagination advances', (public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,5,0,205)->'items'->0->>'product_id')::int, 206);
select test.eq('page size is clamped to 200', (public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,null,null,100000)->>'limit')::int, 200);
select test.raises('invalid readiness filter is rejected', $q$select public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,'BOGUS')$q$, '22023', 'INVALID_INPUT%');
select test.raises('portal stage state without stage is rejected', $q$select public.rpc_eaushadhi_product_inventory_v1(null,null,null,null,null,null,'VERIFIED')$q$, '22023', 'INVALID_INPUT%');
select test.raises('unknown product readiness is NOT_FOUND', $q$select public.rpc_eaushadhi_product_readiness_v1(999999)$q$, 'P0002', 'NOT_FOUND%');
select test.raises('non-positive product id is invalid input', $q$select public.rpc_eaushadhi_product_readiness_v1(0)$q$, '22023', 'INVALID_INPUT%');
select test.ok('readiness response carries every contract key', (select bool_and(public.rpc_eaushadhi_product_readiness_v1(201) ? k) from unnest(array[
 'product_id','canonical_product_name','licence_identity','system_of_medicine','classification','source_status','attachment_status','terminology_status',
 'verification_status','approval_status','product_details','composition','qc_register','overall_status','blockers','next_required_action','row_version',
 'content_hash','evidence_timestamps']) k));
select test.ok('stage object carries every contract key', (select bool_and((public.rpc_eaushadhi_product_readiness_v1(201)->'composition') ? k) from unnest(array[
 'stage','applicable','preparation_status','validation_status','approval_status','portal_ready','portal_status','required_count','complete_count','verified_count',
 'blockers','active_run_id','last_outcome','portal_verified_at','evidence_reference']) k));
select test.logout();
-- E26: empty programme population => summary with unavailable percentages (separate transaction scope below)
rollback;
begin;
select test.seed_users();
select test.login(test.u('viewer'));
select test.eq('E26 empty population total', (public.rpc_eaushadhi_programme_summary_v1()->>'total_licensed_products')::int, 0);
select test.eq('E26 percentage is explicitly UNAVAILABLE not 0 or 100', public.rpc_eaushadhi_programme_summary_v1()->'percentages'->'fully_complete'->>'status', 'UNAVAILABLE');
select test.ok('E26 unavailable percentage has null value', public.rpc_eaushadhi_programme_summary_v1()->'percentages'->'fully_complete'->'value' = 'null'::jsonb);
select test.eq('E26 partition total is zero', (public.rpc_eaushadhi_programme_summary_v1()->>'partition_total')::int, 0);
select test.eq('E26 inventory is an empty page', jsonb_array_length(public.rpc_eaushadhi_product_inventory_v1()->'items'), 0);
select test.logout();
rollback;
