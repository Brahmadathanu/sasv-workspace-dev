-- Seed acceptance on a disposable fixture holding the 22 Dec production stock rows. Fixture evidence only.
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT FAILED: %', m; END IF; END $$;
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
DO $$ BEGIN BEGIN INSERT INTO public.sku_aliases(alias_text,sku_id) VALUES (E'honey\u00a0250  gm', 9000); RAISE EXCEPTION 'duplicate identity accepted'; EXCEPTION WHEN unique_violation THEN NULL; END; END $$;
-- idempotent re-run: reuses proven identities, creates nothing, snapshot identical
CREATE TEMP TABLE before_rerun AS SELECT (SELECT count(*) FROM public.products)::text || '/' || (SELECT count(*) FROM public.product_skus) || '/' || (SELECT count(*) FROM public.sku_aliases) || '/' || (SELECT sum(stock_value) FROM public.sku_stock_snapshot) AS sig;
\i ei-final-closure-641-seed.sql
SELECT pg_temp.ok2((SELECT sig FROM before_rerun) = (SELECT count(*)::text || '/' || (SELECT count(*) FROM public.product_skus) || '/' || (SELECT count(*) FROM public.sku_aliases) || '/' || (SELECT sum(stock_value) FROM public.sku_stock_snapshot) FROM public.products), 'seed is idempotent');
DO $$ BEGIN RAISE NOTICE 'EI_FINAL_CLOSURE_641_SEED_PASS'; END $$;
