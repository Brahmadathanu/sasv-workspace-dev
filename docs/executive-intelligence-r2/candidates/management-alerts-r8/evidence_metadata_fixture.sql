ALTER TABLE public.godowns ADD COLUMN name text;
UPDATE public.godowns SET name = CASE id WHEN 1 THEN 'Inside Kerala' WHEN 2 THEN 'Outside Kerala' ELSE 'Kozhikode' END;
CREATE TABLE public.regions(id integer PRIMARY KEY,name text);
INSERT INTO public.regions VALUES (1,'Central'),(2,'North');
UPDATE public.categories SET category_name=CASE id WHEN 1 THEN 'Food' ELSE 'Beverages' END;
UPDATE public.sub_categories SET subcategory_name=CASE id WHEN 1 THEN 'Pantry' ELSE 'Drinks' END;
INSERT INTO public.product_groups (id,group_name,sub_category_id) VALUES (110,'Classic',1),(120,'Classic',2);
INSERT INTO public.products (id,item,uom_base) VALUES (901,'Product A','Kg'),(902,'Product B','Kg'),(903,'Product C','Kg');
GRANT SELECT ON public.regions,public.categories,public.sub_categories,public.product_groups,public.products TO authenticated;

INSERT INTO public.tally_sales_vreg_snapshot
SELECT (CASE WHEN year=2026 THEN 1000 ELSE 2000 END)+row_number() OVER(PARTITION BY year ORDER BY d),
  d::date,'A'
FROM (VALUES (2025),(2026)) y(year)
CROSS JOIN LATERAL generate_series(make_date(year,4,1),make_date(year,9,30),interval '1 day') d;

CREATE OR REPLACE FUNCTION public.ei_sales_coverage(p_anchor date) RETURNS jsonb
LANGUAGE sql STABLE AS $fixture$
 SELECT jsonb_build_object('days',jsonb_agg(jsonb_build_object('transaction_date',d::date,
   'raw_rows',(SELECT nullif(count(*),0) FROM public.tally_sales_vreg_snapshot WHERE voucher_date=d::date),
   'latest_job_status',CASE WHEN current_setting('test.sales_load_pending',true)='yes'
     AND d::date=p_anchor THEN 'queued' ELSE 'done' END)))
 FROM generate_series(date_trunc('month',p_anchor),p_anchor,interval '1 day') d
 WHERE NOT (current_setting('test.omit_health_date',true) IS NOT DISTINCT FROM 'yes' AND d::date=p_anchor)
$fixture$;

CREATE OR REPLACE FUNCTION public.ei_sales_product_rows(p_from date,p_to date)
RETURNS TABLE(region_id integer,godown_id integer,product_id bigint,billed_amount numeric,sales_date date,raw_row_id bigint)
LANGUAGE sql STABLE AS $fixture$
 SELECT CASE tally_item_name WHEN 'A' THEN 1 ELSE 2 END,
   CASE tally_item_name WHEN 'A' THEN 1 ELSE 2 END,
   CASE tally_item_name WHEN 'A' THEN 901 WHEN 'B' THEN 902 ELSE 903 END::bigint,
   CASE WHEN tally_item_name='B' AND current_setting('test.no_amount',true)='yes' THEN NULL
     WHEN id>1000 THEN CASE WHEN id<2000 THEN 100 ELSE 200 END
     WHEN id=11 THEN 50000 WHEN id=21 THEN 250000
     WHEN id=12 THEN 60000 WHEN id=22 THEN 90000
     WHEN id=13 THEN 100000 ELSE 0 END::numeric,
   voucher_date,id
 FROM public.tally_sales_vreg_snapshot
 CROSS JOIN LATERAL generate_series(1,CASE WHEN id=11 AND current_setting('test.duplicate_projection',true)='yes' THEN 2 ELSE 1 END)
 WHERE voucher_date BETWEEN p_from AND p_to AND tally_item_name IN ('A','B','C')
   AND NOT (tally_item_name='B' AND current_setting('test.unresolved_identity',true) IS NOT DISTINCT FROM 'yes')
$fixture$;

CREATE OR REPLACE FUNCTION public.ei_sales_refresh_status() RETURNS jsonb LANGUAGE sql STABLE AS $fixture$
 SELECT jsonb_build_object('amount_difference',CASE WHEN refreshed THEN 0 ELSE 123.45 END,
   'daily_last_date_in_month','2026-10-01','monthly_latest_month','2026-10-01',
   'daily_source_max_inserted_at',statement_timestamp()-interval '1 minute',
   'refresh_job_status','succeeded','refresh_job',jsonb_build_object('last_started_at',
     statement_timestamp()-CASE WHEN refreshed THEN interval '10 seconds' ELSE interval '1 day' END))
 FROM (SELECT current_setting('test.projection_refreshed',true) IS NOT DISTINCT FROM 'yes' AS refreshed) s
$fixture$;
