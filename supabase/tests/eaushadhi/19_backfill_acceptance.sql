-- 19 — controlled backend backfill (EA-NATIVE-PREP). Service role only; partial population; never overwrites manual, verified or approved data;
-- identical replay is a no-op; conflicts and ambiguity are reported, never guessed. No employee-facing import, scheduler or Sheets sync exists.
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();
select test.seed_product(1901, 'Backfill Empty');
select test.seed_product(1902, 'Backfill Manual First');
select test.seed_ready_product(1903, 'Backfill Verified');
select test.seed_product(1904, 'Backfill Details');
create temp table _prov as select jsonb_build_object('source_system','GOOGLE_SHEETS','file_name','prod_ing_individual','sheet_name','Sheet1','external_file_id','sheet-xyz','content_sha256',repeat('a',64),'source_type','PROD_ING_INDIVIDUAL') p;
create temp table _in as select jsonb_build_array(
  jsonb_build_object('ingredient_name','Ashwagandha','scientific_name','Withania somnifera','part_used','Root','quantity_text','10','quantity_value',10,'unit_text','g','reference_text','Formulary'),
  jsonb_build_object('ingredient_name','Shatavari','scientific_name','Asparagus racemosus','part_used','Root','quantity_text','5','quantity_value',5,'unit_text','g')) l;

grant select on _prov, _in to public;

-- B1 access: only the service role may call it ---------------------------------------------------------------------------------------------
select test.login(test.u('approver'));
select test.raises('B1 an authenticated employee cannot call composition backfill', $q$select regulatory.eaushadhi_backfill_composition_v1(1901, '[]'::jsonb, '{}'::jsonb, 'a long enough reason', true, gen_random_uuid())$q$, '42501', '%permission denied%');
select test.raises('B1 an authenticated employee cannot call details backfill', $q$select regulatory.eaushadhi_backfill_product_details_v1(1901, '{}'::jsonb, '{}'::jsonb, 'a long enough reason', true, gen_random_uuid())$q$, '42501', '%permission denied%');
select test.logout();
select test.login_anon();
select test.raises('B1 anonymous cannot call backfill either', $q$select regulatory.eaushadhi_backfill_composition_v1(1901, '[]'::jsonb, '{}'::jsonb, 'a long enough reason', true, gen_random_uuid())$q$, '42501', '%permission denied%');
select test.logout();
set role service_role;
select test.raises('B1 input is validated (no lines)', format($q$select regulatory.eaushadhi_backfill_composition_v1(1901, '[]'::jsonb, %L::jsonb, 'a long enough reason', true, %L)$q$, (select p from _prov), test.u('approver')), '22023', 'INVALID_INPUT%');
select test.raises('B1 provenance is mandatory', format($q$select regulatory.eaushadhi_backfill_composition_v1(1901, %L::jsonb, '{}'::jsonb, 'a long enough reason', true, %L)$q$, (select l from _in), test.u('approver')), '22023', 'INVALID_INPUT%');
reset role;

-- B2 dry run writes nothing -------------------------------------------------------------------------------------------------------------------
create temp table _cnt as select (select count(*) from regulatory.source_import) imp, (select count(*) from regulatory.source_composition_line) scl, (select count(*) from regulatory.eaushadhi_line_review) lr, (select count(*) from regulatory.audit_event where entity_table like 'eaushadhi_backfill%') au;
create temp table _d1 as select regulatory.eaushadhi_backfill_composition_v1(1901, (select l from _in), (select p from _prov), 'dry run before the real backfill', true, test.u('approver')) r;
select test.eq('B2 dry run reports the two insertions', (select r->'counts'->>'inserted' from _d1), '2');
select test.ok('B2 dry run changed nothing at all', (select (c.imp, c.scl, c.lr, c.au) = ((select count(*) from regulatory.source_import), (select count(*) from regulatory.source_composition_line), (select count(*) from regulatory.eaushadhi_line_review), (select count(*) from regulatory.audit_event where entity_table like 'eaushadhi_backfill%')) from _cnt c));

-- B3 real backfill: canonical structures, provenance, pending verification -------------------------------------------------------------------
create temp table _b1 as select regulatory.eaushadhi_backfill_composition_v1(1901, (select l from _in), (select p from _prov), 'initial partial backfill of the composition', false, test.u('approver')) r;
select test.eq('B3 two lines inserted', (select r->'counts'->>'inserted' from _b1), '2');
select test.eq('B3 the lines are BACKFILL origin in the same canonical tables as manual entry', (select count(*) from regulatory.source_composition_line where matched_product_id = 1901 and line_origin = 'BACKFILL' and match_status = 'AUTO_MATCHED'), 2::bigint);
select test.eq('B3 each line is a working-composition member left PENDING verification', (select count(*) from regulatory.eaushadhi_line_review where product_id = 1901 and review_status = 'PENDING'), 2::bigint);
select test.eq('B3 provenance is kept on exactly one source_import record', (select count(*) from regulatory.source_import where source_system = 'GOOGLE_SHEETS' and external_file_id = 'sheet-xyz'), 1::bigint);
select test.ok('B3 the workflow is not verified and carries the backfill note', (select review_status <> 'VERIFIED' and workflow_notes like '%BACKFILL%' from regulatory.eaushadhi_product_workflow where product_id = 1901));
select test.eq('B3 one audit event describes the backfill', (select count(*) from regulatory.audit_event where entity_table = 'eaushadhi_backfill_composition' and entity_key like '1901:%'), 1::bigint);
select test.ok('B3 no ambiguous line was written (no placeholder identity)', not exists (select 1 from regulatory.source_composition_line where matched_product_id = 1901 and (btrim(raw_ingredient_name) = '' or raw_ingredient_name is null)) and (select count(*) from regulatory.ingredient_identity) = 0);

-- B4 identical replay is idempotent -------------------------------------------------------------------------------------------------------------
create temp table _b2 as select regulatory.eaushadhi_backfill_composition_v1(1901, (select l from _in), (select p from _prov), 'identical replay of the same backfill', false, test.u('approver')) r;
select test.ok('B4 replay: everything identical, nothing inserted', (select r->'counts'->>'inserted' = '0' and r->'counts'->>'identical' = '2' from _b2));
select test.eq('B4 replay created no duplicate lines or imports', (select count(*) from regulatory.source_composition_line where matched_product_id = 1901) + (select count(*) from regulatory.source_import where external_file_id = 'sheet-xyz'), 3::bigint);

-- B5 conflicts are reported and never overwrite; partial population fills the gaps -------------------------------------------------------------
create temp table _in2 as select jsonb_build_array(
  jsonb_build_object('ingredient_name','Ashwagandha','scientific_name','Withania somnifera','part_used','Root','quantity_text','99','quantity_value',99,'unit_text','g','reference_text','Formulary'),
  jsonb_build_object('ingredient_name','Guduchi','scientific_name','Tinospora cordifolia','part_used','Stem','quantity_text','3','quantity_value',3,'unit_text','g'),
  jsonb_build_object('ingredient_name','Guduchi','scientific_name','Tinospora cordifolia','part_used','Stem','quantity_text','4','quantity_value',4,'unit_text','g'),
  jsonb_build_object('ingredient_name','','quantity_text','1'),
  jsonb_build_object('ingredient_name','Shatavari','scientific_name','Different species','part_used','Root','quantity_text','5','quantity_value',5,'unit_text','g')) l;
create temp table _b3 as select regulatory.eaushadhi_backfill_composition_v1(1901, (select l from _in2), (select p from _prov), 'second partial backfill with a conflict', false, test.u('approver')) r;
select test.ok('B5 conflict reported for the changed quantity', (select exists (select 1 from jsonb_array_elements(r->'lines') x where x->>'ingredient_name' = 'Ashwagandha' and x->>'outcome' = 'CONFLICT') from _b3));
select test.eq('B5 the existing value was not overwritten', (select raw_quantity_value from regulatory.source_composition_line where matched_product_id = 1901 and raw_ingredient_name = 'Ashwagandha'), 10::numeric);
select test.ok('B5 a duplicate within the input, a nameless line and a same-name/different-species line are ambiguous, not written', (select r->'counts'->>'ambiguous' = '3' from _b3)) /*dbg*/;
select test.ok('B5 the one clean new line (Guduchi) was added', (select r->'counts'->>'inserted' = '1' and exists (select 1 from regulatory.source_composition_line where matched_product_id = 1901 and raw_ingredient_name = 'Guduchi' and raw_quantity_value = 3) from _b3));
select test.eq('B5 the working composition now has exactly three members', (select count(*) from regulatory.eaushadhi_line_review where product_id = 1901), 3::bigint);

-- B6 manual data is never overwritten ---------------------------------------------------------------
select test.login(test.u('editor'));
create temp table _m1 as select public.rpc_eaushadhi_composition_line_save_v1(1902, null, 0, 'Ashwagandha', 'Withania somnifera', 'Root', '7', 7, 'g', null, null) r;
select test.logout();
create temp table _b4 as select regulatory.eaushadhi_backfill_composition_v1(1902, (select l from _in), (select p from _prov), 'backfill over manually entered data', false, test.u('approver')) r;
select test.ok('B6 manual line conflicts with the sheet value and is kept as typed', (select exists (select 1 from jsonb_array_elements(r->'lines') x where x->>'ingredient_name' = 'Ashwagandha' and x->>'outcome' = 'CONFLICT' and x->>'origin' = 'MANUAL') from _b4)
   and (select raw_quantity_value from regulatory.source_composition_line where matched_product_id = 1902 and raw_ingredient_name = 'Ashwagandha') = 7);
select test.ok('B6 the added Shatavari line exists beside the manual one', exists (select 1 from regulatory.source_composition_line where matched_product_id = 1902 and raw_ingredient_name = 'Shatavari' and line_origin = 'BACKFILL'));

-- B7 verified / approved products are protected ------------------------------------------------------------------------------------------------
create temp table _b5 as select regulatory.eaushadhi_backfill_composition_v1(1903, (select l from _in), (select p from _prov), 'backfill onto a verified product', false, test.u('approver')) r;
select test.ok('B7 verified and approved product: every line PROTECTED, nothing written', (select r->'counts'->>'protected' = '2' and r->'counts'->>'inserted' = '0' and r->>'protected_reason' is not null from _b5)
   and (select count(*) from regulatory.source_composition_line where matched_product_id = 1903 and line_origin = 'BACKFILL') = 0);

-- B8 scope and identity are never overridden ------------------------------------------------------------------------------------------------------
select test.seed_product(1905, 'Backfill Held', 'Ayurveda', 'Classical', false);
select test.raises('B8 a HOLD product is refused', format($q$select regulatory.eaushadhi_backfill_composition_v1(1905, %L::jsonb, %L::jsonb, 'backfill onto a held product', false, %L)$q$, (select l from _in), (select p from _prov), test.u('approver')), '55000', 'PRODUCT_NOT_IN_SCOPE%');
select test.raises('B8 an unknown product is refused', format($q$select regulatory.eaushadhi_backfill_composition_v1(999003, %L::jsonb, %L::jsonb, 'backfill onto an unknown product', false, %L)$q$, (select l from _in), (select p from _prov), test.u('approver')), 'P0002', 'NOT_FOUND%');

-- B9 Product Details backfill: fills only gaps, never overwrites -------------------------------------------------------------------------------------
create temp table _p1 as select regulatory.eaushadhi_backfill_product_details_v1(1904, '{"composition_title":"Backfilled title","diseases_conditions_text":"Backfilled conditions"}'::jsonb, (select p from _prov), 'backfill of product details gaps', false, test.u('approver')) r;
select test.eq('B9 both gaps were filled', (select r->'counts'->>'filled' from _p1), '2');
create temp table _p2 as select regulatory.eaushadhi_backfill_product_details_v1(1904, '{"composition_title":"Another title","diseases_conditions_text":"backfilled conditions","remarks":"New remark"}'::jsonb, (select p from _prov), 'second details backfill with differences', false, test.u('approver')) r;
select test.ok('B9 a different title is a conflict, equal text is identical, the empty field is filled', (select r->'counts' = '{"filled":1,"identical":1,"conflicts":1,"protected":0}'::jsonb from _p2));
select test.eq('B9 the existing working title (the draft the employee sees) was not overwritten', (select selected_composition_title from regulatory.eaushadhi_product_review where product_id = 1904), 'Backfilled title');
select test.ok('B9 the backfill wrote the draft, not the dossier (verification commits it)', (select composition_title is null from regulatory.product_dossier where product_id = 1904));
rollback;
