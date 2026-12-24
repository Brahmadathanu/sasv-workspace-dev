-- EI final closure (#641) server acceptance on the disposable fixture. Fixture-only evidence, not production acceptance.
\set ON_ERROR_STOP on
SET client_min_messages = notice;
CREATE OR REPLACE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT FAILED: %', m; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.denied(sql text, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE sql; EXCEPTION WHEN OTHERS THEN RETURN; END; RAISE EXCEPTION 'ASSERT FAILED (expected refusal): %', m; END $$;
INSERT INTO public.sub_groups(id, product_group_id, sub_group_name) VALUES (1, 1, 'Fixture manufactured'), (2, 1, 'Traded Products');
INSERT INTO public.season_profile DEFAULT VALUES;
INSERT INTO public.fixture_permissions VALUES ('00000000-0000-0000-0000-0000000000e1','module:manage-products',true), ('00000000-0000-0000-0000-0000000000a1','module:manage-products',false);
-- pre-existing manufactured product + active SKU recorded before the flag semantics matter (fixture reproduces "existing rows = false")
INSERT INTO public.products(id,item,sub_group_id,status) VALUES (100,'Existing Manufactured',1,'Active'),(101,'Existing With History',1,'Active');
INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active) VALUES (1000,100,100,'mL',false),(1001,101,100,'mL',false);
INSERT INTO public.bmr_details(product_id) VALUES (101);
SELECT pg_temp.ok((SELECT count(*) FROM public.products WHERE is_traded_product) = 0, 'existing rows default false');
SELECT pg_temp.ok((SELECT is_nullable='NO' AND column_default='false' FROM information_schema.columns WHERE table_schema='public' AND table_name='products' AND column_name='is_traded_product'), 'NOT NULL default false');
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('rpc_create_product','rpc_update_product'))=2, 'no PostgREST overload ambiguity');

SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false);
-- legacy create (13 named arguments, no flag) => false; result carries additive flag
CREATE TEMP TABLE r1 AS SELECT * FROM public.rpc_create_product(p_item=>'Legacy Made',p_sub_group_id=>1,p_malayalam_name=>NULL,p_status=>'Active',p_uom_base=>NULL,p_conversion_to_base=>NULL,p_is_seasonal=>false,p_is_llt=>false,p_manufacture_lead_time_months=>NULL,p_season_profile_id=>NULL,p_is_pto=>false,p_reason=>'legacy client');
SELECT pg_temp.ok((SELECT is_traded_product IS FALSE FROM r1), 'legacy create defaults false');
-- explicit traded create requires approval reference
SELECT pg_temp.denied($q$SELECT * FROM public.rpc_create_product('Trade No Ref',2,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'trade',NULL,true)$q$, 'traded create without approval ref');
CREATE TEMP TABLE r2 AS SELECT * FROM public.rpc_create_product('Fixture Traded A',2,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'owner-approved trade item','OWNER-20261222',true);
CREATE TEMP TABLE r3 AS SELECT * FROM public.rpc_create_product('Fixture Traded B',2,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'owner-approved trade item','OWNER-20261222',true);
SELECT pg_temp.ok((SELECT is_traded_product FROM r2), 'explicit traded create');
RESET ROLE;
SELECT pg_temp.ok((SELECT (new_snapshot->>'is_traded_product')::boolean AND event_type='CREATE' AND approval_reference='OWNER-20261222' AND actor_user_id='00000000-0000-0000-0000-0000000000e1' FROM public.product_master_audit WHERE product_id=(SELECT product_id FROM r2)), 'create audit carries flag, reason, approval, actor');

SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false);
-- legacy update (14 named arguments) preserves true; explicit null preserves too
CREATE TEMP TABLE u1 AS SELECT * FROM public.rpc_update_product(p_product_id=>(SELECT product_id FROM r2),p_item=>'Fixture Traded A',p_sub_group_id=>2,p_malayalam_name=>NULL,p_status=>'Active',p_uom_base=>NULL,p_conversion_to_base=>NULL,p_is_seasonal=>false,p_is_llt=>false,p_manufacture_lead_time_months=>NULL,p_season_profile_id=>NULL,p_is_pto=>false,p_reason=>'legacy edit');
SELECT pg_temp.ok((SELECT is_traded_product AND audit_event_type='UPDATE' FROM u1), 'legacy update preserves true');
CREATE TEMP TABLE u2 AS SELECT * FROM public.rpc_update_product((SELECT product_id FROM r2),'Fixture Traded A',2,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'null flag','',NULL);
SELECT pg_temp.ok((SELECT is_traded_product FROM u2), 'NULL flag preserves true');
-- classification changes: approval required; history and active SKUs fail closed
SELECT pg_temp.denied($q$SELECT * FROM public.rpc_update_product(100,'Existing Manufactured',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'classify',NULL,true)$q$, 'reclassify without approval ref');
SELECT pg_temp.denied($q$SELECT * FROM public.rpc_update_product(101,'Existing With History',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'classify','OWNER-X',true)$q$, 'reclassify product with BMR history');
RESET ROLE;
-- manufactured SKU activation: all five essentials missing, then satisfied; behaviour identical to the pre-image for false flag
SELECT pg_temp.ok((SELECT jsonb_array_length(costing.fn_sku_activation_missing_items(1000)->'missing')=5 AND NOT costing.fn_sku_activation_missing_items(1000) ? 'not_applicable' AND NOT costing.fn_sku_activation_missing_items(1000) ? 'is_traded_product'), 'manufactured: five essentials, output shape unchanged');
SELECT pg_temp.denied($q$UPDATE public.product_skus SET is_active=true WHERE id=1000$q$, 'manufactured activation still guarded');
INSERT INTO public.fixture_activation_ready VALUES (1000,true,true,true,true,true);
INSERT INTO public.production_batch_size_ref(product_id,is_active,effective_from) VALUES (100,true,'2020-01-01');
UPDATE public.product_skus SET is_active=true WHERE id=1000;
SELECT pg_temp.ok((SELECT jsonb_array_length(costing.fn_sku_activation_missing_items(1000)->'missing')=0), 'manufactured activation passes when essentials exist');
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false);
SELECT pg_temp.denied($q$SELECT * FROM public.rpc_update_product(100,'Existing Manufactured',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'classify','OWNER-X',true)$q$, 'reclassify product with active SKU / batch size history');
RESET ROLE;
-- traded SKU activation: NOT_APPLICABLE manufacturing essentials, commercial controls still required
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false);
CREATE TEMP TABLE s1 AS SELECT * FROM public.rpc_create_product_sku((SELECT product_id FROM r2)::bigint, 75, 'g', false, false, 'trade pack', 'OWNER-20261222');
CREATE TEMP TABLE s2 AS SELECT * FROM public.rpc_create_product_sku((SELECT product_id FROM r2)::bigint, 15, 'g', false, true, 'sample', 'OWNER-20261222');
RESET ROLE;
SELECT pg_temp.ok((SELECT (c->'missing') @> '[{"code":"MRP_POLICY"}]'::jsonb AND (c->'missing') @> '[{"code":"SELLING_PRICE_POLICY"}]'::jsonb AND jsonb_array_length(c->'missing')=2 AND jsonb_array_length(c->'not_applicable')=3 AND (c->>'is_traded_product')::boolean
   FROM (SELECT costing.fn_sku_activation_missing_items((SELECT sku_id FROM s1)) c) x), 'traded: only commercial controls missing; three manufacturing essentials not_applicable');
SELECT pg_temp.denied($q$UPDATE public.product_skus SET is_active=true WHERE id=(SELECT sku_id FROM s1)$q$, 'traded activation without commercial approvals still refused');
INSERT INTO public.fixture_activation_ready(sku_id,mrp,selling) SELECT sku_id,true,true FROM s1;
UPDATE public.product_skus SET is_active=true WHERE id=(SELECT sku_id FROM s1);   -- no BOM, batch size or route exists: none fabricated
SELECT pg_temp.ok((SELECT count(*) FROM public.plm_bom_header)=0 AND (SELECT count(*) FROM public.production_batch_size_ref WHERE product_id=(SELECT product_id FROM r2))=0, 'no dummy BOM or batch size created');
-- invalid pack/UOM (forced by owner-level DML, bypassing the writer) is refused by the activation check
INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active) VALUES (2001,(SELECT product_id FROM r3),0,'g',false);
INSERT INTO public.fixture_activation_ready(sku_id,mrp,selling) VALUES (2001,true,true);
SELECT pg_temp.ok(costing.fn_sku_activation_missing_items(2001)->'missing' @> '[{"code":"PACK_UOM_VALID"}]'::jsonb, 'invalid pack reported');
SELECT pg_temp.denied($q$UPDATE public.product_skus SET is_active=true WHERE id=2001$q$, 'invalid pack cannot activate');
-- inactive traded product cannot activate a SKU (existing guard retained)
UPDATE public.products SET status='Inactive' WHERE id=(SELECT product_id FROM r3);
INSERT INTO public.product_skus(id,product_id,pack_size,uom,is_active) VALUES (2002,(SELECT product_id FROM r3),50,'g',false);
INSERT INTO public.fixture_activation_ready(sku_id,mrp,selling) VALUES (2002,true,true);
SELECT pg_temp.denied($q$UPDATE public.product_skus SET is_active=true WHERE id=2002$q$, 'inactive product guard retained');
UPDATE public.products SET status='Active' WHERE id=(SELECT product_id FROM r3);
-- traded -> manufactured while active SKU exists is refused; without approval is refused
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false);
SELECT pg_temp.denied(format($q$SELECT * FROM public.rpc_update_product(%s,'Fixture Traded A',2,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'declassify','OWNER-X',false)$q$,(SELECT product_id FROM r2)), 'true->false with active SKU');
SELECT pg_temp.denied(format($q$SELECT * FROM public.rpc_update_product(%s,'Fixture Traded A',2,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'declassify',NULL,false)$q$,(SELECT product_id FROM r2)), 'true->false without approval');
-- permitted explicit transition: new product with no history, no SKU
CREATE TEMP TABLE r4 AS SELECT * FROM public.rpc_create_product('Fixture Later Traded',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'new','NEW-1');
CREATE TEMP TABLE u3 AS SELECT * FROM public.rpc_update_product((SELECT product_id FROM r4),'Fixture Later Traded',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'classify traded','OWNER-20261222',true);
SELECT pg_temp.ok((SELECT is_traded_product FROM u3), 'authorised classification without history');
CREATE TEMP TABLE u4 AS SELECT * FROM public.rpc_update_product((SELECT product_id FROM r4),'Fixture Later Traded',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'revert','OWNER-20261222',false);
SELECT pg_temp.ok((NOT (SELECT is_traded_product FROM u4)), 'authorised reversal without history');
RESET ROLE;
SELECT pg_temp.ok((SELECT (old_snapshot->>'is_traded_product')::boolean IS FALSE AND (new_snapshot->>'is_traded_product')::boolean IS TRUE FROM public.product_master_audit WHERE product_id=(SELECT product_id FROM r4) AND reason='classify traded'), 'audit old/new flag');
-- permissions: view-only user, anonymous and PUBLIC cannot write the master
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false);
SELECT pg_temp.denied($q$SELECT * FROM public.rpc_create_product('Denied',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'x','y',true)$q$, 'view-only user denied create');
SELECT pg_temp.denied($q$SELECT * FROM public.rpc_update_product(100,'Existing Manufactured',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'x','y',false)$q$, 'view-only user denied update');
SELECT pg_temp.denied($q$UPDATE public.products SET is_traded_product=true WHERE id=100$q$, 'no direct DML on products');
SELECT pg_temp.denied($q$SELECT app_private.fn_traded_reclassification_blockers(100)$q$, 'blocker helper not executable by authenticated');
RESET ROLE;
SET ROLE anon; SELECT pg_temp.denied($q$SELECT * FROM public.rpc_update_product(100,'x',1,NULL,'Active',NULL,NULL,false,false,NULL,NULL,false,'x','y',NULL)$q$, 'anon denied'); RESET ROLE;
SELECT pg_temp.ok(NOT has_function_privilege('anon','public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text,boolean)','execute')
  AND has_function_privilege('authenticated','public.rpc_create_product(text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text,boolean)','execute')
  AND has_function_privilege('service_role','public.rpc_update_product(integer,text,integer,text,text,text,numeric,boolean,boolean,integer,integer,boolean,text,text,boolean)','execute')
  AND NOT has_table_privilege('authenticated','public.products','insert,update,delete'), 'ACL: authenticated+service_role only; no DML privilege added');

-- manufacturing boundaries ------------------------------------------------------------------------------------------------------
SELECT pg_temp.denied(format('INSERT INTO public.%I(%I) VALUES (%s)', t, c, v), 'traded product refused by '||t) FROM (
 SELECT t.t, t.c, (SELECT CASE WHEN t.c='sku_id' THEN (SELECT sku_id FROM s1)::text ELSE (SELECT product_id FROM r2)::text END) v FROM (VALUES
  ('bmr_details','product_id'),('manual_plan_lines','product_id'),('production_qty_overrides','product_id'),('production_batch_size_ref','product_id'),
  ('rm_bom_header','product_id'),('batch_plan_lines','product_id'),('batch_plan_batches','product_id'),('plm_bom_header','sku_id'),('mrp_plm_fill_plan_monthly','sku_id')) t(t,c)) x;
SELECT pg_temp.denied(format('INSERT INTO costing.%I(product_id) VALUES (%s)', t, (SELECT product_id FROM r2)), 'traded refused by costing.'||t) FROM (VALUES ('product_process_route'),('production_route_family_product_map')) t(t);
INSERT INTO public.rm_bom_header(product_id) VALUES (100); INSERT INTO public.manual_plan_lines(product_id) VALUES (100); INSERT INTO public.mrp_plm_fill_plan_monthly(sku_id,product_id) VALUES (1000,100);
INSERT INTO costing.product_process_route(product_id) VALUES (100);
SELECT pg_temp.ok(true, 'manufactured product writes unaffected');
-- planning source excludes traded products although they are active with demand; manufactured products retained
INSERT INTO public.fixture_bulk VALUES (100,'2026-12-01',50,10,5,20,50,50,0,false,'x'),((SELECT product_id FROM r2),'2026-12-01',99,10,5,20,99,99,0,false,'x');
SELECT pg_temp.ok((SELECT count(*) FROM public.v_product_bulk_consolidated_effective WHERE product_id=100)=1 AND (SELECT count(*) FROM public.v_product_bulk_consolidated_effective WHERE product_id=(SELECT product_id FROM r2))=0, 'effective planning view: traded excluded, manufactured retained');

-- alias identity and canonical stock reconciliation ---------------------------------------------------------------------------------
SELECT pg_temp.ok(public.normalize_key(E'AGARBATHI \u2013  JASMIN 27 GM') = 'agarbathi - jasmin 27 gm' AND public.normalize_key('  ') = '' AND public.normalize_key(chr(65279)||'HONEY 250 GM') <> public.normalize_key('HONEY 250 GM'), 'canonical identity = normalize_key: dash/spacing equal; a BOM-prefixed name is a DIFFERENT identity in sales AND stock (consistent, visible exception)');
INSERT INTO public.godowns(id,code) VALUES (1,'HO_IK'),(2,'KKD'),(3,'HO_OK');
INSERT INTO public.godown_aliases(alias_text,godown_id) VALUES ('Head Office Depot - IK',1),('Kozhikode Depot',2),('Head Office Depot - OK',3);
INSERT INTO public.sku_aliases(alias_text,sku_id) SELECT 'CHARMA FIXTURE 75 GM', sku_id FROM s1 UNION ALL SELECT 'CHARMA FIXTURE 75 GM MRP ?68/-', sku_id FROM s1 UNION ALL SELECT 'CHARMA FIXTURE 75 GM - ?35/-', sku_id FROM s1
  UNION ALL SELECT 'CHARMA FIXTURE 15 GM(Sample)', sku_id FROM s2 UNION ALL SELECT 'AGARBATHI - JASMIN 27 GM', 1000;
INSERT INTO public.tally_stock_by_name(as_of_date,godown_label,tally_item_name,qty_units,stock_value) VALUES
 ('2026-12-22','Head Office Depot - IK','CHARMA FIXTURE 75 GM',592,11094.08),('2026-12-22','Kozhikode Depot','CHARMA FIXTURE 75 GM',696,13043.04),
 ('2026-12-22','Head Office Depot - OK','CHARMA FIXTURE 75 GM MRP ?68/-',1388,62920.82),('2026-12-22','Head Office Depot - OK','CHARMA FIXTURE 75 GM - ?35/-',54,1201.5),
 ('2026-12-22','Head Office Depot - IK','CHARMA FIXTURE 15 GM(Sample)',166,493.02),('2026-12-22','Head Office Depot - OK','CHARMA FIXTURE 75 GM',150,0),
 ('2026-12-22','Head Office Depot - IK',E'AGARBATHI \u2013 JASMIN 27 GM',2064,28703.02),('2026-12-22','Kozhikode Depot','AGARBATHI - JASMIN 27 GM',-6,NULL),
 ('2026-12-22','Head Office Depot - IK','GENUINELY UNKNOWN 1 KG',3,300),('2026-12-22','Nowhere Depot','CHARMA FIXTURE 75 GM',7,70);
SELECT pg_temp.ok((SELECT count(*) FROM public.v_unmapped_stock_today)=2 AND (SELECT sum(stock_value) FROM public.v_unmapped_stock_today)=370, 'only genuine exceptions remain: unknown item and unknown godown');
SELECT pg_temp.ok((SELECT bool_and(missing_sku_map) FROM public.v_unmapped_stock_today WHERE tally_item_name='GENUINELY UNKNOWN 1 KG') AND (SELECT bool_and(missing_godown_map) FROM public.v_unmapped_stock_today WHERE godown_label='Nowhere Depot'), 'sku vs godown exceptions kept distinct');
SELECT pg_temp.ok(public.push_stock_snapshot_from_aliases('2026-12-22') = 3, 'publication processes the three mapped godowns');
SELECT pg_temp.ok((SELECT count(*) FROM public.sku_stock_snapshot WHERE as_of_date='2026-12-22')=6 AND (SELECT count(*) FROM (SELECT sku_id,godown_id FROM public.sku_stock_snapshot GROUP BY 1,2 HAVING count(*)>1) d)=0, 'one snapshot row per sku/godown/date');
SELECT pg_temp.ok((SELECT stock_value FROM public.sku_stock_snapshot WHERE sku_id=(SELECT sku_id FROM s1) AND godown_id=3)=64122.32 AND (SELECT qty_units FROM public.sku_stock_snapshot WHERE sku_id=(SELECT sku_id FROM s1) AND godown_id=3)=1592, 'price-variant aliases consolidate to one SKU exactly (value and quantity)');
SELECT pg_temp.ok((SELECT qty_units FROM public.sku_stock_snapshot WHERE sku_id=1000 AND godown_id=2)=-6 AND (SELECT stock_value FROM public.sku_stock_snapshot WHERE sku_id=1000 AND godown_id=2)=0, 'negative quantity and null value preserved as source (null value rolls up as zero in the existing publisher)');
SELECT pg_temp.ok((SELECT sum(qty_units) FROM public.tally_stock_by_name WHERE as_of_date='2026-12-22') = (SELECT sum(qty_units) FROM public.sku_stock_snapshot) + (SELECT sum(qty_units) FROM public.v_unmapped_stock_today)
  AND (SELECT sum(coalesce(stock_value,0)) FROM public.tally_stock_by_name WHERE as_of_date='2026-12-22') = (SELECT sum(stock_value) FROM public.sku_stock_snapshot) + (SELECT sum(stock_value) FROM public.v_unmapped_stock_today), 'raw = mapped + genuine residual (quantity and value)');
CREATE TEMP TABLE snap1 AS SELECT * FROM public.sku_stock_snapshot;
SELECT public.push_stock_snapshot_from_aliases('2026-12-22');
SELECT pg_temp.ok((SELECT count(*) FROM (SELECT * FROM public.sku_stock_snapshot EXCEPT SELECT * FROM snap1) a)=0 AND (SELECT count(*) FROM public.sku_stock_snapshot)=6, 'republication is idempotent');
-- both normalisation paths: sales-style normalize_key and stock identity agree on every alias; no alias collision under the shared identity
SELECT pg_temp.ok((SELECT count(*) FROM public.sku_aliases WHERE public.normalize_key(alias_text) IS NULL OR public.normalize_key(alias_text) = '')=0, 'no empty alias identity');
SELECT pg_temp.ok((SELECT count(*) FROM (SELECT public.normalize_key(alias_text) FROM public.sku_aliases GROUP BY 1 HAVING count(*)>1) c)=0, 'no alias identity collision (production unique index uq_sku_aliases_normalized_alias_text)');

-- Stock Checker contract ----------------------------------------------------------------------------------------------------------
INSERT INTO public.fixture_activation_ready(sku_id,mrp,selling) VALUES (1001,true,true) ON CONFLICT DO NOTHING;
CREATE TEMP TABLE sc AS SELECT public.stock_checker_query('{}'::jsonb) j, public.stock_checker_query('{"traded":"only"}'::jsonb) jt, public.stock_checker_query('{"traded":"exclude"}'::jsonb) jm;
SELECT pg_temp.ok((SELECT j ? 'count' AND j ? 'page' AND j ? 'snapshot_date' AND j->'totals' ? 'value_ik' AND j->'totals' ? 'value_overall' AND j->'rows'->0 ? 'is_traded_product' FROM sc), 'old keys retained; additive row flag');
SELECT pg_temp.ok((SELECT (j->'totals'->>'value_traded')::numeric + (j->'totals'->>'value_manufactured')::numeric = (j->'totals'->>'value_overall')::numeric AND (j->'totals'->>'value_traded')::numeric = 88752.46 AND (j->'totals'->>'value_manufactured')::numeric = 28703.02 FROM sc), 'traded + manufactured = overall, no double count');
SELECT pg_temp.ok((SELECT (jt->>'count')::int=2 AND (jm->>'count')::int=1 AND NOT (jm->'rows'->0->>'is_traded_product')::boolean AND (jt->'rows'->0->>'is_traded_product')::boolean FROM sc), 'traded filter only / exclude');
SELECT pg_temp.ok((SELECT bool_and(is_traded) FROM (SELECT (r->>'is_traded_product')::boolean is_traded FROM sc, jsonb_array_elements(jt->'rows') r) x), 'only-filter returns traded rows only');
-- held traded stock stays visible whatever the SKU activation state: the inactive 15 g sample SKU shows its stock with an explicit lifecycle flag
SELECT pg_temp.ok((SELECT count(*) FROM sc, jsonb_array_elements(jt->'rows') r WHERE (r->>'sku_is_active')::boolean IS FALSE AND (r->>'stock_value_ik')::numeric=493.02 AND (r->>'stock_ik')::numeric=166)=1
   AND (SELECT count(*) FROM sc, jsonb_array_elements(jt->'rows') r WHERE (r->>'sku_is_active')::boolean IS TRUE)=1, 'inactive traded SKU visible with lifecycle flag; active one unchanged');
SELECT pg_temp.ok((SELECT stock_value_overall FROM public.v_stock_checker WHERE sku_id=(SELECT sku_id FROM s2))=493.02, 'v_stock_checker itself exposes the inactive traded SKU (every consumer of the view agrees)');
-- the widening is scoped: an INACTIVE MANUFACTURED SKU with held stock stays hidden exactly as before
INSERT INTO public.product_skus(id,product_id,pack_size,uom) VALUES (1002,100,50,'g');
INSERT INTO public.sku_stock_snapshot(sku_id,godown_id,qty_units,as_of_date,stock_value) VALUES (1002,1,5,'2026-12-22',55);
SELECT pg_temp.ok((SELECT count(*) FROM public.v_stock_checker WHERE sku_id=1002)=0 AND (public.stock_checker_query('{}'::jsonb)->>'count')::int=3, 'inactive manufactured SKU stays hidden');
-- pagination and sorting stay consistent with totals; filters compose
SELECT pg_temp.ok((SELECT (public.stock_checker_query('{}'::jsonb,1,2)->>'count')::int=3 AND jsonb_array_length(public.stock_checker_query('{}'::jsonb,1,2)->'rows')=2 AND jsonb_array_length(public.stock_checker_query('{}'::jsonb,2,2)->'rows')=1
   AND public.stock_checker_query('{}'::jsonb,1,2)->'totals' = public.stock_checker_query('{}'::jsonb,2,2)->'totals'), 'pagination: count/totals independent of page');
SELECT pg_temp.ok((SELECT (public.stock_checker_query('{"quick":{"samples":true}}'::jsonb)->>'count')::int=1 AND (public.stock_checker_query('{"traded":"only","quick":{"samples":true}}'::jsonb)->>'count')::int=1), 'sample filter keeps the sample SKU separate and composes with traded');
-- godown reconciliation of visible stock to the mapped snapshot (traded + manufactured, quantity and value, per godown)
SELECT pg_temp.ok((SELECT bool_and(a.v = b.v) FROM (SELECT g.code, sum(sc.stock_value) v FROM public.sku_stock_snapshot sc JOIN public.godowns g ON g.id=sc.godown_id WHERE sc.sku_id<>1002 GROUP BY 1) a
   JOIN (SELECT 'HO_IK' code, sum(stock_value_ik) v FROM public.v_stock_checker UNION ALL SELECT 'KKD', sum(stock_value_kkd) FROM public.v_stock_checker UNION ALL SELECT 'HO_OK', sum(stock_value_ok) FROM public.v_stock_checker) b USING (code)), 'visible per-godown value = mapped snapshot per godown');
DELETE FROM public.sku_stock_snapshot WHERE sku_id=1002; DELETE FROM public.product_skus WHERE id=1002;
SELECT pg_temp.denied($q$SELECT public.stock_checker_query('{"traded":"bogus"}'::jsonb)$q$, 'invalid traded filter rejected');
SELECT pg_temp.ok((SELECT j = public.stock_checker_query('{"traded":null}'::jsonb) FROM sc), 'null filter equals absent filter');

-- trigger overhead on a production-scale derived rebuild (21,800 rows)
DO $$ DECLARE t0 timestamptz := clock_timestamp(); BEGIN
 INSERT INTO public.mrp_plm_fill_plan_monthly(sku_id,product_id) SELECT 1000, 100 FROM generate_series(1,21800);
 RAISE NOTICE 'EI_FINAL_CLOSURE_641_GUARD_OVERHEAD_MS=%', round(extract(epoch FROM clock_timestamp()-t0)*1000);
 DELETE FROM public.mrp_plm_fill_plan_monthly; END $$;
DO $$ BEGIN RAISE NOTICE 'EI_FINAL_CLOSURE_641_PASS'; END $$;
