-- Seed acceptance on a disposable fixture holding the 22 Dec production stock rows. Fixture evidence only.
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT FAILED: %', m; END IF; END $$;
-- dry run changes nothing
\set actor '00000000-0000-0000-0000-0000000000f1'
\set sub_group_id 65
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
-- idempotent re-run: reuses proven identities, creates nothing, snapshot identical
CREATE TEMP TABLE before_rerun AS SELECT (SELECT count(*) FROM public.products)::text || '/' || (SELECT count(*) FROM public.product_skus) || '/' || (SELECT count(*) FROM public.sku_aliases) || '/' || (SELECT sum(stock_value) FROM public.sku_stock_snapshot) AS sig;
\i ei-final-closure-641-seed.sql
SELECT pg_temp.ok2((SELECT sig FROM before_rerun) = (SELECT count(*)::text || '/' || (SELECT count(*) FROM public.product_skus) || '/' || (SELECT count(*) FROM public.sku_aliases) || '/' || (SELECT sum(stock_value) FROM public.sku_stock_snapshot) FROM public.products), 'seed is idempotent');
DO $$ BEGIN RAISE NOTICE 'EI_FINAL_CLOSURE_641_SEED_PASS'; END $$;
