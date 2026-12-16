\set ON_ERROR_STOP on
-- Only in the disposable fixture after context_acceptance.sql. Never deploy these replacements.
-- Reproduce observed cardinalities and approximate JSON widths, without copying business data.
BEGIN;
SET timezone='Asia/Kolkata';
CREATE OR REPLACE FUNCTION public.ei_production_performance(p_mode text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_product_id bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_export boolean DEFAULT false, p_search text DEFAULT NULL::text, p_filters jsonb DEFAULT '{}'::jsonb) RETURNS jsonb

LANGUAGE sql STABLE AS $$
 WITH params AS (SELECT CASE p_mode WHEN 'pipeline' THEN 2683 WHEN 'manufacturing' THEN 104
   WHEN 'filling-packing' THEN 376 WHEN 'exceptions' THEN 70 ELSE 0 END n)
 SELECT jsonb_build_object('mode',p_mode,'export_scope','ALL_FILTERED','total_rows',n,'has_more',false,
 'rows',coalesce((SELECT jsonb_agg(jsonb_build_object('product_id',i,'batch_number',i::text,
 'sku_id',i,'primary_state','WIP','wip_due_date',current_date-1,
 'fixture_payload',repeat(md5(i::text),CASE p_mode WHEN 'pipeline' THEN 55 WHEN 'manufacturing' THEN 43 ELSE 20 END))
 ORDER BY i) FROM generate_series(1,n) i),'[]')) FROM params
$$;
CREATE OR REPLACE FUNCTION public.ei_sales_territory(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_group text DEFAULT 'region'::text, p_period text DEFAULT 'mtd'::text, p_filters jsonb DEFAULT '{}'::jsonb, p_sort text DEFAULT 'value_desc'::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_export boolean DEFAULT false, p_include_dimensions boolean DEFAULT false, p_search text DEFAULT NULL::text) RETURNS jsonb

LANGUAGE sql STABLE AS $$
 WITH params AS (SELECT CASE p_group WHEN 'sku' THEN 584 WHEN 'product' THEN 461 ELSE 2 END n)
 SELECT jsonb_build_object('export_scope','ALL_FILTERED','total',n,'has_more',false,
 'rows',(SELECT jsonb_agg(jsonb_build_object('key',i,'fixture_payload',repeat(md5(i::text),40)) ORDER BY i)
 FROM generate_series(1,n) i)) FROM params
$$;
INSERT INTO priority_queue_snapshot_current_month
 SELECT date_trunc('month',now()),i,'A','Example',i,'WIP',now() FROM generate_series(1000,7581) i;
INSERT INTO rm_status_snapshot_current_month
 SELECT date_trunc('month',now()),i,'A',i,'Seed','Kg',12,4,4,1,4,7,'BLOCKING_SHORTAGE',now(),false,true
 FROM generate_series(1000,6120) i;
INSERT INTO pm_status_snapshot_current_month
 SELECT date_trunc('month',now()),i,'A',i,'Cap','Nos',12,14,2,'BLOCKING_SHORTAGE',now(),false,true
 FROM generate_series(6121,7578) i;
INSERT INTO v_purchases_by_item SELECT 'RM',i,'Input','2026-11-01',1,i FROM generate_series(10,353) i;
ANALYZE priority_queue_snapshot_current_month;
ANALYZE rm_status_snapshot_current_month;
ANALYZE pm_status_snapshot_current_month;
SET LOCAL ROLE authenticated;
SET test.actor='00000000-0000-0000-0000-000000000001';
SET test.entry='yes';
SET "test.full"='yes';
SET test.ops='yes';
SET test.export='yes';
SET test.finance_export='yes';
SET LOCAL statement_timeout='8s';
\timing on
SELECT public.ei_periodic_generate_v1('daily','2026-12-14') AS daily \gset
SELECT public.ei_periodic_generate_v1('weekly','2026-12-13') AS weekly \gset
SELECT public.ei_periodic_generate_v1('monthly','2026-11-30') AS monthly \gset
SELECT pg_column_size(public.ei_periodic_retrieve_v1(:'monthly')) AS bytes;
SELECT public.ei_periodic_page_v1(:'monthly','material_shortages',200,6400)->>'page_total' AS material_rows;
SELECT public.ei_periodic_publish_v1(:'monthly');
\timing off
SELECT set_config('test.snapshot',:'monthly',true);
DO $$
DECLARE id uuid:=current_setting('test.snapshot'); doc jsonb; page jsonb; k text; start_at int; t int;
BEGIN
 doc:=public.ei_periodic_retrieve_v1(id);
 ASSERT doc->>'publication_state'='PUBLISHED' AND doc#>>'{sections,profitability,status}'='COMING_SOON';
 ASSERT jsonb_array_length(doc#>'{sections,material_shortages,data,rows}')=6582;
 ASSERT jsonb_array_length(doc#>'{sections,pipeline,data,rows}')=2683;
 FOREACH k IN ARRAY ARRAY['pipeline','material_shortages','sales_skus'] LOOP
   t:=jsonb_array_length(doc->'sections'->k->'data'->'rows');
   start_at:=0;
   WHILE start_at<t LOOP
     page:=public.ei_periodic_page_v1(id,k,200,start_at);
     ASSERT (page->>'page_total')::int=t AND (page->>'page_more')::boolean=(start_at+200<t);
     ASSERT page#>'{data,rows}'=(SELECT jsonb_agg(r ORDER BY ord)
       FROM jsonb_array_elements(doc->'sections'->k->'data'->'rows') WITH ORDINALITY a(r,ord)
       WHERE ord>start_at AND ord<=start_at+200);
     start_at:=start_at+200;
   END LOOP;
 END LOOP;
END $$;
ROLLBACK;
