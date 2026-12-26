\set ON_ERROR_STOP on
\pset tuples_only on
-- Prepares the rollback drill on the disposable fixture: adds post-cutover publications (including an unknown quantity and a replaced fuel date)
-- and records what the rolled-back tables must contain. Never run elsewhere.
DELETE FROM public.etl_jobs;
CREATE FUNCTION pg_temp.h(t text) RETURNS text LANGUAGE sql AS $$ SELECT md5(t)||md5(t||'x') $$;
DO $$ DECLARE d date:=(now() AT TIME ZONE 'Asia/Kolkata')::date-1; co text:='SASV '||extract(year FROM app_private.ind_fy_start_v1(d))::int||'-'||(extract(year FROM app_private.ind_fy_start_v1(d))::int+1); BEGIN
 PERFORM public.ind_publish_stock_snapshot_v1(jsonb_build_object('run_id',gen_random_uuid(),'source_group','INDIRECT MATERIALS AND UTILITIES','as_of_date',d,'source_hash',pg_temp.h('rb1'),'company',co,'source_key','raw/rb1','row_count',2),
   jsonb_build_array(jsonb_build_object('tally_item_name','Cotton Waste','qty_value',3,'qty_state','REPORTED','uom_text','Kg'),jsonb_build_object('tally_item_name','Rollback Unknown','qty_state','NOT_REPORTED','uom_text','Nos')));
 PERFORM public.ind_publish_stock_snapshot_v1(jsonb_build_object('run_id',gen_random_uuid(),'source_group','FUEL','as_of_date',d,'source_hash',pg_temp.h('rb2'),'company',co,'source_key','raw/rb2','row_count',1),
   jsonb_build_array(jsonb_build_object('tally_item_name','Diesel','qty_value',400,'qty_state','REPORTED','uom_text','Ltr')));
 -- a legacy FUEL date replaced after the cutover: the rolled-back fuel table must carry the new rows for that date
 PERFORM public.ind_publish_stock_snapshot_v1(jsonb_build_object('run_id',gen_random_uuid(),'source_group','FUEL','as_of_date','2026-12-22','source_hash',pg_temp.h('rb3'),'company','SASV 2026-2027','source_key','raw/rb3','row_count',1),
   jsonb_build_array(jsonb_build_object('tally_item_name','Diesel','qty_value',470,'qty_state','REPORTED','uom_text','Ltr')));
END $$;
CREATE TABLE public.rb_expect AS SELECT
 (SELECT count(*) FROM public.tally_ind_stock_snapshot) canon_stock,
 (SELECT count(*) FROM public.tally_ind_monthly_consumption) canon_monthly,
 (SELECT count(*) FROM public.tally_ind_stock_snapshot WHERE qty_state='NOT_REPORTED') unknown_rows,
 (SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY as_of_date,tally_item_name))
    FROM public.tally_ind_stock_snapshot WHERE source_group<>'FUEL' AND qty_value IS NOT NULL) cons_md5,
 (SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY as_of_date,tally_item_name))
    FROM (SELECT as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at FROM public.tally_fuel_stock_snapshot_retired_641 f
          WHERE f.as_of_date NOT IN (SELECT as_of_date FROM public.tally_ind_stock_snapshot WHERE source_group='FUEL' AND legacy_origin IS NULL)
          UNION ALL SELECT as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at FROM public.tally_ind_stock_snapshot WHERE source_group='FUEL' AND legacy_origin IS NULL AND qty_value IS NOT NULL) u) fuel_md5,
 (SELECT md5(string_agg(fy_start_date||'|'||month_start_date||'|'||tally_item_name||'|'||coalesce(out_qty_value::text,'')||'|'||coalesce(in_qty_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY id)) FROM public.tally_ind_monthly_consumption) monthly_md5,
 (SELECT count(*) FROM public.etl_jobs) jobs;
