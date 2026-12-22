-- Seed acceptance on a disposable fixture holding the 22 Dec production stock rows. Fixture evidence only.
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT FAILED: %', m; END IF; END $$;
-- stock rows (other date) carrying the same name variants as the sales fixture: parity of the two resolvers
INSERT INTO public.tally_stock_by_name(as_of_date,godown_label,tally_item_name,qty_units,stock_value) VALUES
 ('2026-12-20','Head Office Depot - IK',E'AGARBATHI \u2013 JASMIN  27 GM',1,1),('2026-12-20','Head Office Depot - IK',E'agarbathi\u00a0- jasmin 27 gm',1,1),
 ('2026-12-20','Head Office Depot - IK',E'\ufeffHONEY 250 GM',1,1),('2026-12-20','Head Office Depot - IK','HONEY 100 GM',1,1),('2026-12-20','Head Office Depot - IK','AGARBATHI - JASMIN 27 GM',1,1);
-- BEFORE the seed: real resolver views over the December benchmark
CREATE TEMP TABLE sales_before AS SELECT
 (SELECT round(sum(billed_amount),2) FROM public.v_sales_daily_normalized WHERE sales_date BETWEEN '2026-12-01' AND '2026-12-21') mapped_mtd,
 (SELECT count(*) FROM public.v_sales_unmapped_skus WHERE sales_date BETWEEN '2026-12-01' AND '2026-12-21') unresolved_rows_mtd,
 (SELECT round(sum(billed_amount_value),2) FROM public.tally_sales_vreg_snapshot WHERE voucher_date BETWEEN '2026-12-01' AND '2026-12-21') raw_mtd;
SELECT pg_temp.ok((SELECT mapped_mtd = 700.00 AND unresolved_rows_mtd >= 129 FROM sales_before), 'before seed: only the existing mapped product is attributed; all benchmark lines unresolved');
-- dry run changes nothing
\set actor '00000000-0000-0000-0000-0000000000f1'
\set sg_map '{"Charma Mahima":65,"Charma Sudhi":65,"Kripa Virgin Coconut Oil":65,"Nallamangalam Blue":65,"Agarbathi – Jasmin":65,"Agarbathi – Raat Rani":65,"Agarbathi – Sandal":65,"Honey":65}'
\set stock_date 2026-12-22
\set approval_ref 'OWNER-APPROVAL-FIXTURE'
\set commit 0
\i ei-final-closure-641-seed.sql
SELECT pg_temp.ok((SELECT count(*) FROM public.products WHERE is_traded_product)=0 AND (SELECT count(*) FROM public.sku_aliases)=1, 'dry run rolled back everything');
-- commit run
\set commit 1
\i ei-final-closure-641-seed.sql
CREATE FUNCTION pg_temp.ok2(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT FAILED: %', m; END IF; END $$;
SELECT pg_temp.ok2((SELECT count(*) FROM public.products WHERE is_traded_product)=8 AND (SELECT count(*) FROM public.product_skus s JOIN public.products p ON p.id=s.product_id WHERE p.is_traded_product)=10
  AND (SELECT count(*) FROM public.product_skus s JOIN public.products p ON p.id=s.product_id WHERE p.is_traded_product AND s.is_active)=0
  AND (SELECT count(*) FROM public.product_skus s JOIN public.products p ON p.id=s.product_id WHERE p.is_traded_product AND s.is_sample)=2
  AND (SELECT count(*) FROM public.sku_aliases)=15, '8 products / 10 inactive SKUs (2 samples) / 14 new aliases');
SELECT pg_temp.ok2((SELECT count(*) FROM public.product_master_audit WHERE event_type='CREATE' AND reason LIKE 'EI final closure #641%' AND approval_reference='OWNER-APPROVAL-FIXTURE' AND actor_user_id='00000000-0000-0000-0000-0000000000f1')=8, 'audited governed creation');
SELECT pg_temp.ok2((SELECT count(*) FROM public.v_unmapped_stock_today)=1 AND (SELECT tally_item_name FROM public.v_unmapped_stock_today)='GENUINELY UNKNOWN 1 KG', 'only the genuine exception remains');
SELECT pg_temp.ok2((SELECT round(sum(stock_value),2) FROM public.sku_stock_snapshot WHERE as_of_date='2026-12-22')=round(258158.80+1000,2), 'mapped snapshot = 258,158.80 traded + 1,000 existing');
SELECT pg_temp.ok2((SELECT count(*) FROM public.sku_stock_snapshot s JOIN public.product_skus k ON k.id=s.sku_id JOIN public.products p ON p.id=k.product_id WHERE p.is_traded_product AND s.as_of_date='2026-12-22')=19, 'snapshot grain: 19 traded sku/godown rows from 21 raw rows (price variants consolidated)');
-- bounded publication: ONE full sales-state refresh for the whole seed (not one per trigger), state restored, nothing left behind
SELECT pg_temp.ok2((SELECT count(*) FROM app_private.ei_sales_refresh_log)=1 AND (SELECT months FROM app_private.ei_sales_refresh_log)>=40 AND (SELECT ready FROM app_private.ei_sales_month_state), 'exactly one full sales-state refresh, state ready again');
-- REAL read path after the seed: Stock Checker (inactive traded SKUs, no activation, no approvals invented)
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1',false);
CREATE TEMP TABLE sc_after AS SELECT public.stock_checker_query('{}'::jsonb,1,500) j, public.stock_checker_query('{"traded":"only"}'::jsonb,1,500) jt, public.stock_checker_query('{"traded":"exclude"}'::jsonb,1,500) jm;
SELECT pg_temp.ok2((SELECT (jt->>'count')::int=10 AND (jt->'totals'->>'value_overall')::numeric=258158.80 AND (jt->'totals'->>'value_traded')::numeric=258158.80 FROM sc_after), 'Stock Checker shows all 10 inactive traded SKUs with the full 258,158.80 (was unmapped, not lost)');
SELECT pg_temp.ok2((SELECT (j->>'count')::int=11 AND (j->'totals'->>'value_overall')::numeric=259158.80 AND (jm->>'count')::int=1 AND (jm->'totals'->>'value_overall')::numeric=1000 FROM sc_after), 'manufactured behaviour unchanged (1 active SKU, 1,000); overall = traded + manufactured');
SELECT pg_temp.ok2((SELECT count(*) FROM sc_after, jsonb_array_elements(jt->'rows') r WHERE (r->>'sku_is_active')::boolean IS FALSE)=10, 'every traded row carries sku_is_active=false (no implied permission to sell)');
SELECT pg_temp.ok2((SELECT count(*) FROM sc_after, jsonb_array_elements(jt->'rows') r WHERE (r->>'stock_value_ik')::numeric + (r->>'stock_value_kkd')::numeric + (r->>'stock_value_ok')::numeric <> (r->>'stock_value_overall')::numeric)=0, 'row godown values add up to overall');
-- godown reconciliation, value and quantity: raw Tally = visible Stock Checker + genuine unresolved
SELECT pg_temp.ok2((SELECT (a.ik, a.kkd, a.ok) IS NOT DISTINCT FROM (b.ik, b.kkd, b.ok) FROM
  (SELECT sum(stock_value_ik) ik, sum(stock_value_kkd) kkd, sum(stock_value_ok) ok FROM public.v_stock_checker) a,
  (SELECT sum(t.stock_value) FILTER (WHERE t.godown_label='Head Office Depot - IK' AND t.tally_item_name<>'GENUINELY UNKNOWN 1 KG') ik,
          sum(t.stock_value) FILTER (WHERE t.godown_label='Kozhikode Depot') kkd, sum(t.stock_value) FILTER (WHERE t.godown_label='Head Office Depot - OK') ok
   FROM public.tally_stock_by_name t WHERE as_of_date='2026-12-22') b), 'visible per-godown value = raw Tally minus genuine unresolved');
SELECT pg_temp.ok2((SELECT sum(t.qty_units) FROM public.tally_stock_by_name t WHERE as_of_date='2026-12-22') =
   (SELECT sum(stock_ik+stock_kkd+stock_ok) FROM public.v_stock_checker) + (SELECT sum(qty_units) FROM public.v_unmapped_stock_today), 'raw quantity = visible + unresolved');
-- unmapped diagnostics: only the genuine exception remains
SELECT pg_temp.ok2((SELECT count(*) FROM public.v_unmapped_stock_today)=1, 'unmapped diagnostics = the genuine exception only');
-- pagination over the real post-seed rows
SELECT pg_temp.ok2((SELECT jsonb_array_length(public.stock_checker_query('{"traded":"only"}'::jsonb,1,4)->'rows')=4 AND jsonb_array_length(public.stock_checker_query('{"traded":"only"}'::jsonb,3,4)->'rows')=2 AND (public.stock_checker_query('{"traded":"only"}'::jsonb,3,4)->>'count')::int=10), 'pagination 4/4/2 over 10 traded rows');
SELECT pg_temp.ok2((SELECT (public.stock_checker_query('{"quick":{"samples":true}}'::jsonb,1,50)->>'count')::int=2), 'samples filter returns the two 15 g sample SKUs separately');
-- the canonical identity is enforced for every writer (direct DML, Unicode variants), not only by the governed RPC
DO $$ BEGIN BEGIN INSERT INTO public.sku_aliases(alias_text,sku_id) VALUES (E'honey   250  gm', 9000); RAISE EXCEPTION 'duplicate identity accepted'; EXCEPTION WHEN unique_violation THEN NULL; END; END $$;
-- ============ ACTUAL SALES ATTRIBUTION after the seed (real v_sales_daily_normalized / v_sales_unmapped_skus) ============
CREATE TEMP TABLE sales_after AS SELECT
 (SELECT round(sum(billed_amount),2) FROM public.v_sales_daily_normalized WHERE sales_date BETWEEN '2026-12-01' AND '2026-12-21') mapped_mtd,
 (SELECT round(sum(billed_amount),2) FROM public.v_sales_daily_normalized WHERE sales_date = '2026-12-21') mapped_21,
 (SELECT round(sum(billed_amount_value),2) FROM public.tally_sales_vreg_snapshot WHERE voucher_date BETWEEN '2026-12-01' AND '2026-12-21') raw_mtd,
 (SELECT round(sum(billed_amount_value),2) FROM public.tally_sales_vreg_snapshot WHERE voucher_date = '2026-12-21') raw_21,
 (SELECT coalesce(round(sum(billed_amount_value),2),0) FROM public.tally_sales_vreg_snapshot r WHERE voucher_date BETWEEN '2026-12-01' AND '2026-12-21' AND NOT EXISTS (SELECT 1 FROM public.sku_aliases a WHERE public.normalize_key(a.alias_text)=public.normalize_key(r.tally_item_name))) unresolved_mtd,
 (SELECT coalesce(round(sum(billed_amount_value),2),0) FROM public.tally_sales_vreg_snapshot r WHERE voucher_date BETWEEN '2026-12-01' AND '2026-12-21' AND r.godown_label='Nowhere Depot') godown_residual_mtd;
-- 21 Dec benchmark: all 16,118.88 attributed, nothing unresolved that day
SELECT pg_temp.ok2((SELECT mapped_21 = 16118.88 AND raw_21 = 16118.88 FROM sales_after) AND (SELECT count(*) FROM public.v_sales_unmapped_skus WHERE sales_date='2026-12-21')=0, '21 Dec: 16,118.88 raw = 16,118.88 attributed, 0 unresolved');
-- 1-21 Dec benchmark: 185,541.54 for the ten approved names + variant (100) + existing product (700) [+ NBSP variant 200 iff the locale folds NBSP]
SELECT pg_temp.ok2((SELECT mapped_mtd = 185541.54 + 100 + 700 + CASE WHEN public.normalize_key(E'agarbathi\u00a0- jasmin 27 gm') = public.normalize_key('AGARBATHI - JASMIN 27 GM') THEN 200 ELSE 0 END FROM sales_after), '1-21 Dec: benchmark 185,541.54 attributed (+ equivalent Unicode identities)');
-- reconciliation: raw = attributed + genuinely unresolved + sku-mapped-but-godown-unmapped (explicit residuals, nothing lost)
SELECT pg_temp.ok2((SELECT raw_mtd = mapped_mtd + unresolved_mtd + godown_residual_mtd FROM sales_after), 'sales: raw = mapped + genuine unresolved + godown residual');
-- genuine unresolved names stay unresolved and visible: BOM-prefixed spelling (a different identity, in sales AND stock), HONEY 100 GM, and the historic ?33/- variant
SELECT pg_temp.ok2((SELECT array_agg(DISTINCT tally_item_name ORDER BY tally_item_name) <@ ARRAY[E'\ufeffHONEY 250 GM','HONEY 100 GM',E'agarbathi\u00a0- jasmin 27 gm'] FROM public.v_sales_unmapped_skus WHERE sales_date BETWEEN '2026-12-01' AND '2026-12-21')
  AND EXISTS (SELECT 1 FROM public.v_sales_unmapped_skus WHERE tally_item_name='CHARMA MAHIMA 75 GM - ?33/-' AND sales_date='2025-06-10'), 'genuine/historic names remain visible exceptions, never auto-classified');
-- ONE identity: every variant resolves to the same SKU (or the same absence) in sales and in stock; the governed alias keys agree with both
SELECT pg_temp.ok2((SELECT bool_and((SELECT k.sku_id FROM app_private.ei_sales_sku_keys k WHERE k.key = public.normalize_key(n)) IS NOT DISTINCT FROM (SELECT t.sku_id FROM public.v_stock_to_ids t WHERE t.tally_item_name = n AND t.as_of_date='2026-12-20' LIMIT 1))
   FROM unnest(ARRAY[E'AGARBATHI \u2013 JASMIN  27 GM', E'agarbathi\u00a0- jasmin 27 gm', E'\ufeffHONEY 250 GM','HONEY 100 GM','AGARBATHI - JASMIN 27 GM']) n), 'sales and stock resolve every name variant identically (incl. BOM-prefixed and NBSP)');
SELECT pg_temp.ok2((SELECT count(*) FROM public.v_stock_to_ids WHERE as_of_date='2026-12-20' AND sku_id IS NOT NULL AND tally_item_name IN (E'AGARBATHI \u2013 JASMIN  27 GM','AGARBATHI - JASMIN 27 GM'))=2, 'equivalent dash/space identity resolves in stock as in sales');
-- governed writer + unique index: an equivalent spelling for a DIFFERENT sku is refused; the same sku is an idempotent update; direct duplicate refused
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1',false);
DO $$ BEGIN BEGIN PERFORM public.upsert_sku_alias(E'honey  250   gm', 9000, 'conflict'); RAISE EXCEPTION 'writer accepted a conflicting equivalent alias'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'writer accepted%' THEN RAISE; END IF; WHEN unique_violation THEN NULL; END; END $$;
-- idempotent re-run: reuses proven identities, creates nothing, snapshot identical
CREATE TEMP TABLE before_rerun AS SELECT (SELECT count(*) FROM public.products)::text || '/' || (SELECT count(*) FROM public.product_skus) || '/' || (SELECT count(*) FROM public.sku_aliases) || '/' || (SELECT sum(stock_value) FROM public.sku_stock_snapshot) AS sig;
\i ei-final-closure-641-seed.sql
SELECT pg_temp.ok2((SELECT sig FROM before_rerun) = (SELECT count(*)::text || '/' || (SELECT count(*) FROM public.product_skus) || '/' || (SELECT count(*) FROM public.sku_aliases) || '/' || (SELECT sum(stock_value) FROM public.sku_stock_snapshot) FROM public.products), 'seed is idempotent');
DO $$ BEGIN RAISE NOTICE 'EI_FINAL_CLOSURE_641_SEED_PASS'; END $$;
