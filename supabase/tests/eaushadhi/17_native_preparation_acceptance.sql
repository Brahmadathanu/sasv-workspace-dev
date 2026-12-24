-- 17 — native manual preparation (EA-NATIVE-PREP). Licensed product identity is the starting point; no import record, no verified source
-- resolution and no placeholder data is needed. Viewing never writes; working rows are created transparently inside the first authorised write.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();

-- scenarios ------------------------------------------------------------------------------------------------------------------------
-- 1701 newly licensed product: no dossier, no working rows, no source of any kind
insert into public.products(id, item) values (1701, 'Newly Licensed Kashayam');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1701, 'Newly Licensed Kashayam', 'ACTIVE', 'Classical', 'Ayurveda');
-- 1702 licensed product with a dossier but no working rows; 1703 explicit HOLD decision; 1704 conflicting licensed classification; 1705 for rollback
select test.seed_product(1702, 'Dossier Only Product');
select test.seed_product(1703, 'Held Product', 'Ayurveda', 'Classical', false);
insert into public.products(id, item) values (1704, 'Conflicting Class Product');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1704, 'Conflicting Class Product', 'ACTIVE', 'Classical', 'Ayurveda'), (1704, 'Conflicting Class Product', 'ACTIVE', 'Proprietary', 'Ayurveda');
insert into public.products(id, item) values (1705, 'Rollback Product');
insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (1705, 'Rollback Product', 'ACTIVE', 'Classical', 'Ayurveda');

create temp table _count_before as select
  (select count(*) from regulatory.product_dossier) dossier, (select count(*) from regulatory.eaushadhi_product_workflow) wf,
  (select count(*) from regulatory.eaushadhi_product_review) pr, (select count(*) from regulatory.eaushadhi_product_classification_review) cr,
  (select count(*) from regulatory.source_import) imp, (select count(*) from regulatory.source_composition_line) scl,
  (select count(*) from regulatory.ingredient_identity) ing, (select count(*) from regulatory.eaushadhi_line_review) lr;

-- N1 viewing never creates a record -----------------------------------------------------------------------------------------------
select test.login(test.u('viewer'));
select test.eq('N1 state read works for a newly licensed product', (public.rpc_eaushadhi_preparation_state_v1(1701)->>'licensed')::boolean, true);
select test.eq('N1 state shows virtual version zero (no rows yet)', (public.rpc_eaushadhi_preparation_state_v1(1701)->'workflow'->>'row_version'), '0');
select test.eq('N1 state reports no working rows', (public.rpc_eaushadhi_preparation_state_v1(1701)->>'working_rows_exist')::boolean, false);
select test.ok('N1 inventory, readiness and summary reads work for the new product', (public.rpc_eaushadhi_product_readiness_v1(1701)) is not null
  and (public.rpc_eaushadhi_product_inventory_v1()->>'total')::int >= 1 and (public.rpc_eaushadhi_programme_summary_v1()->>'total_licensed_products')::int >= 1);
select test.logout();
select test.ok('N1 no record of any kind was created by any read',
  (select (c.dossier, c.wf, c.pr, c.cr, c.imp, c.scl, c.ing, c.lr) = ((select count(*) from regulatory.product_dossier), (select count(*) from regulatory.eaushadhi_product_workflow),
     (select count(*) from regulatory.eaushadhi_product_review), (select count(*) from regulatory.eaushadhi_product_classification_review), (select count(*) from regulatory.source_import),
     (select count(*) from regulatory.source_composition_line), (select count(*) from regulatory.ingredient_identity), (select count(*) from regulatory.eaushadhi_line_review)) from _count_before c));

-- N2 readiness for a never-started licensed product: not an identity conflict, nothing demanded from an import ----------------------
select test.ok('N2 new licensed product is not an identity conflict', (test.row(1701)->>'id_ok')::boolean and test.row(1701)->>'overall_status' <> 'IDENTITY_CONFLICT');
select test.eq('N2 source status is NOT_STARTED', test.row(1701)->>'source_status', 'NOT_STARTED');
select test.eq('N2 next action is to enter product information', (select next_required_action from regulatory.v_eaushadhi_server_readiness_v1 where product_id = 1701), 'ENTER_PRODUCT_INFORMATION');
select test.ok('N2 the missing composition is a plain named blocker, no import or resolution blocker exists',
  test.has_blocker(1701, 'COMPOSITION_NOT_ENTERED') and not test.has_blocker(1701, 'SOURCE_RESOLUTION_MISSING') and not test.has_blocker(1701, 'COMPOSITION_SOURCE_MISSING'));
select test.ok('N2 an explicit HOLD decision is still an identity conflict, never silently overridden', not (test.row(1703)->>'id_ok')::boolean);

-- N3 first authorised write creates the working rows transparently ----------------------------------------------------------------
select test.login(test.u('editor'));
create temp table _l1 as select public.rpc_eaushadhi_composition_line_save_v1(1701, null, 0, 'Ashwagandha', 'Withania somnifera', 'Root', '10', 10, 'g', 'Ayurvedic Formulary', null) r;
select test.logout();
select test.ok('N3 the first save succeeded', (select (r->>'ok')::boolean from _l1));
select test.eq('N3 dossier created IN_SCOPE / DISCOVERED (no hold, no source status invented)', (select scope_decision || '/' || dossier_status from regulatory.product_dossier where product_id = 1701), 'IN_SCOPE/DISCOVERED');
select test.eq('N3 workflow, product review and classification review exist once', (select (select count(*) from regulatory.eaushadhi_product_workflow where product_id = 1701) * 100
  + (select count(*) from regulatory.eaushadhi_product_review where product_id = 1701) * 10 + (select count(*) from regulatory.eaushadhi_product_classification_review where product_id = 1701)), 111::bigint);
select test.eq('N3 the line is MANUAL with no import parent and DIRECT_ENTRY', (select line_origin || '/' || coalesce(source_import_id::text, 'null') || '/' || match_status from regulatory.source_composition_line where id = (select (r->>'line_id')::bigint from _l1)), 'MANUAL/null/DIRECT_ENTRY');
select test.eq('N3 no import record was created for manual entry', (select count(*) from regulatory.source_import), (select imp from _count_before));
select test.eq('N3 no placeholder ingredient identity was created', (select count(*) from regulatory.ingredient_identity), (select ing from _count_before));
select test.eq('N3 the working-composition member is a PENDING line review', (select review_status from regulatory.eaushadhi_line_review where source_composition_line_id = (select (r->>'line_id')::bigint from _l1)), 'PENDING');
select test.eq('N3 workflow version moved on (created=1, membership change=2)', (select row_version from regulatory.eaushadhi_product_workflow where product_id = 1701), 2::bigint);
select test.eq('N3 the created rows are attributed to the actor', (select created_by from regulatory.eaushadhi_product_workflow where product_id = 1701), test.u('editor'));
select test.ok('N3 the audit trail recorded the writes', exists (select 1 from regulatory.audit_event where entity_table = 'eaushadhi_product_workflow' and entity_key = '1701'));
select test.ok('N3 the composition is now in preparation, still blocked from approval', test.row(1701)->>'cp_prep' = 'IN_PREPARATION' and not (test.row(1701)->>'is_complete')::boolean);

-- N4 line rules --------------------------------------------------------------------------------------------------------------------
select test.login(test.u('editor'));
select test.raises('N4 a stale workflow version is refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(1701, null, 0, 'Shatavari', null, 'Root', '5', 5, 'g', null, null)$q$, '40001', 'STALE_ROW_VERSION%');
select test.raises('N4 an accidental duplicate (same ingredient, part, quantity, unit and reference) is refused, case and spacing insensitive', $q$select public.rpc_eaushadhi_composition_line_save_v1(1701, null, 2, '  ASHWAGANDHA ', 'withania  somnifera', 'root', '10', 10, 'G', 'ayurvedic  formulary', null)$q$, '23505', 'DUPLICATE_LINE%');
select test.raises('N4 a blank name is refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(1701, null, 2, '  ', null, null, '1', 1, 'g', null, null)$q$, '22023', 'INVALID_INPUT%');
select test.raises('N4 a negative quantity is refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(1701, null, 2, 'Negative', null, null, '-1', -1, 'g', null, null)$q$, '22023', 'INVALID_INPUT%');
create temp table _l2 as select public.rpc_eaushadhi_composition_line_save_v1(1701, null, 2, 'Shatavari', 'Asparagus racemosus', 'Root', '5', 5, 'g', null, null) r;
select test.logout();
select test.eq('N4 a second distinct line is added with the current version', (select count(*) from regulatory.eaushadhi_line_review where product_id = 1701), 2::bigint);
select test.eq('N4 manual row numbers are sequential per product', (select string_agg(source_row_no::text, ',' order by source_row_no) from regulatory.source_composition_line where matched_product_id = 1701), '1,2');
select test.login(test.u('editor'));
create temp table _l3 as select public.rpc_eaushadhi_composition_line_save_v1(1701, (select (r->>'line_id')::bigint from _l1), (select (r->>'row_version')::bigint from _l1), 'Ashwagandha', 'Withania somnifera', 'Root', '12', 12, 'g', 'Ayurvedic Formulary', 'strength corrected after label check') r;
select test.logout();
select test.eq('N4 editing in place keeps the same line and records the new quantity', (select raw_quantity_value from regulatory.source_composition_line where id = (select (r->>'line_id')::bigint from _l1)), 12::numeric);
select test.login(test.u('editor'));
select test.raises('N4 changing an existing line needs a reason', format($q$select public.rpc_eaushadhi_composition_line_save_v1(1701, %s, %s, 'Ashwagandha', 'Withania somnifera', 'Root', '13', 13, 'g', null, null)$q$,
  (select (r->>'line_id') from _l3), (select (r->>'row_version') from _l3)), '22023', 'INVALID_INPUT%');
select test.raises('N4 a stale line version is refused', format($q$select public.rpc_eaushadhi_composition_line_save_v1(1701, %s, 1, 'Ashwagandha', 'Withania somnifera', 'Root', '13', 13, 'g', null, 'attempt with an old version')$q$, (select (r->>'line_id') from _l3)), '40001', 'STALE_ROW_VERSION%');
-- identity selection and creation
select test.raises('N4 selecting an identity that does not exist is refused', format($q$select public.rpc_eaushadhi_line_identity_set_v1(1701, %s, %s, 999999, 'pick identity')$q$, (select (r->>'line_id') from _l3), (select (r->>'row_version') from _l3)), 'P0002', 'NOT_FOUND%');
create temp table _i1 as select public.rpc_eaushadhi_ingredient_identity_create_v1('Ashwagandha', 'Withania somnifera', 'PLANT', null) r;
select test.logout();
select test.ok('N4 a shared identity is created once and reported as created', (select (r->>'created')::boolean from _i1));
select test.login(test.u('editor'));
create temp table _i2 as select public.rpc_eaushadhi_ingredient_identity_create_v1(' ashwagandha ', 'WITHANIA SOMNIFERA', 'PLANT', null) r;
select test.logout();
select test.ok('N4 creating the same identity again returns the existing one (no duplicate)', not (select (r->>'created')::boolean from _i2) and (select r->>'ingredient_identity_id' from _i2) = (select r->>'ingredient_identity_id' from _i1));
select test.login(test.u('editor'));
select test.raises('N4 the same canonical name without a distinguishing scientific name is not silently merged or duplicated', $q$select public.rpc_eaushadhi_ingredient_identity_create_v1('Ashwagandha', null, 'PLANT', null)$q$, '23505', 'DUPLICATE_NAME_NEEDS_REVIEW%');
create temp table _s1 as select public.rpc_eaushadhi_line_identity_set_v1(1701, (select (r->>'line_id')::bigint from _l1), (select (r->>'row_version')::bigint from _l3), (select (r->>'ingredient_identity_id')::bigint from _i1), 'matches the label') r;
select test.logout();
select test.eq('N4 the selection is a proposal (REVIEW_REQUIRED), never verified automatically', (select resolution_status from regulatory.latest_source_line_resolution where source_composition_line_id = (select (r->>'line_id')::bigint from _l1)), 'REVIEW_REQUIRED');
select test.login(test.u('viewer'));
select test.ok('N4 the identity search is read-only and finds the identity', jsonb_array_length(public.rpc_eaushadhi_ingredient_identity_search_v1('ashwa')) = 1);
select test.logout();
-- removal
select test.login(test.u('editor'));
create temp table _rm as select public.rpc_eaushadhi_composition_line_remove_v1(1701, (select (r->>'line_id')::bigint from _l2), (select (r->>'row_version')::bigint from _l2), 'not part of this licence') r;
select test.logout();
select test.eq('N4 removal drops the line from the working composition', (select count(*) from regulatory.eaushadhi_line_review where product_id = 1701), 1::bigint);
select test.eq('N4 the removed line is kept as rejected history (never silently re-added)', (select match_status from regulatory.source_composition_line where id = (select (r->>'line_id')::bigint from _l2)), 'REJECTED');

-- N5 Product Details first save on a dossier-only product creates its rows (version zero => one) ----------------------------------------
select test.eq('N5 no working rows before the first Product Details save', (select count(*) from regulatory.eaushadhi_product_review where product_id = 1702), 0::bigint);
create temp table _term as select test.dom_term('PERMISSION_PURPOSE') id;
grant select on _term to authenticated;
select test.login(test.u('editor'));
create temp table _pd as select to_jsonb(public.rpc_eaushadhi_product_review_save(1702, 0, (select id from _term), 'Title', 'Diseases', false, false, false, false, false, 'first save', false)) r;
select test.logout();
select test.eq('N5 first Product Details save with virtual version 0 succeeds and moves the row to version 2', (select r->>'row_version' from _pd), '2');
select test.eq('N5 the working rows exist and the dossier was not duplicated', (select count(*) from regulatory.eaushadhi_product_workflow where product_id = 1702) * 10 + (select count(*) from regulatory.product_dossier where product_id = 1702), 11::bigint);

-- N6 scope and identity decisions are never overridden; nothing is created on refusal ---------------------------------------------------
select test.login(test.u('editor'));
select test.raises('N6 an explicit HOLD dossier refuses preparation', $q$select public.rpc_eaushadhi_composition_line_save_v1(1703, null, 0, 'Anything', null, null, '1', 1, 'g', null, null)$q$, '55000', 'PRODUCT_NOT_IN_SCOPE%');
select test.raises('N6 an ambiguous licensed classification refuses preparation', $q$select public.rpc_eaushadhi_composition_line_save_v1(1704, null, 0, 'Anything', null, null, '1', 1, 'g', null, null)$q$, '55000', 'IDENTITY_CONFLICT%');
select test.raises('N6 an unknown product is refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(999001, null, 0, 'Anything', null, null, '1', 1, 'g', null, null)$q$, 'P0002', 'NOT_FOUND%');
select test.logout();
select test.eq('N6 no row of any kind was created for the refused products', (select count(*) from regulatory.eaushadhi_product_workflow where product_id in (1703, 1704, 999001))
  + (select count(*) from regulatory.eaushadhi_product_review where product_id in (1703, 1704, 999001)), 0::bigint);
select test.eq('N6 the HOLD decision is unchanged', (select scope_decision from regulatory.product_dossier where product_id = 1703), 'HOLD');
select test.eq('N6 no dossier was invented for the conflicting product', (select count(*) from regulatory.product_dossier where product_id = 1704), 0::bigint);

-- N7 rollback: a write that fails after the working rows were created leaves nothing behind -----------------------------------------------
select test.login(test.u('editor'));
select test.raises('N7 a verification attempt with missing fields fails after the ensure step', $q$select public.rpc_eaushadhi_product_review_save(1705, 0, null, null, null, null, null, null, null, null, null, true)$q$, null, '%required%');
select test.logout();
select test.eq('N7 the failed write rolled back the dossier and the working rows', (select count(*) from regulatory.product_dossier where product_id = 1705) + (select count(*) from regulatory.eaushadhi_product_workflow where product_id = 1705), 0::bigint);

-- N8 the legacy bulk path is no longer source-gated and creates no composition ---------------------------------------------------------
select test.login(test.u('editor'));
create temp table _b1 as select public.rpc_eaushadhi_prepare_stage_rows_v1(array[1705, 1703, 1704, 999002], 'native bulk compatibility check', '00000000-0000-4000-8000-0000000017a1') r;
select test.logout();
select test.ok('N8 bulk prepared the licensed product without any source and reported explicit reasons for the others',
  (select r->'eligible_product_ids' @> '[1705]'::jsonb and r->'skipped' @> '[{"product_id":1703,"reason":"NOT_IN_SCOPE"},{"product_id":1704,"reason":"IDENTITY_CONFLICT"},{"product_id":999002,"reason":"PRODUCT_NOT_FOUND"}]'::jsonb from _b1));
select test.eq('N8 bulk created no composition line', (select count(*) from regulatory.eaushadhi_line_review where product_id = 1705), 0::bigint);
rollback;
