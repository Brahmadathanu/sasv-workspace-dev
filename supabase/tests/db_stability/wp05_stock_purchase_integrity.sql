-- WP-05 / WP-07 verification for the stock & purchase serving MV. Run AFTER applying 20261219092854 and 20261219092911.
-- Section A is read-only. Section B performs the production refresh that job 48 performs (idempotent, ~2 s).
-- Every check returns one row: (check, ok, detail). Any ok=false is a failure.

-- A1 grain: one row per (section_key, inv_stock_item_id)
select 'A1 unique grain' chk, count(*)=count(distinct (section_key,inv_stock_item_id)) ok, count(*)||' rows' detail
from app_private.mv_stock_purchase_value_base
union all
-- A2 rm_receiving reconciles to authoritative source (v_rm_rms_stock_current, mapped lines), total and per item
select 'A2 rm_receiving total = source', (select round(sum(stock_value),2) from app_private.mv_stock_purchase_value_base where section_key='rm_receiving')
     = (select round(sum(coalesce(stock_value,0)),2) from public.v_rm_rms_stock_current where mapping_status='mapped'), ''
union all
select 'A3 rm_receiving per-item = source', count(*)=0, count(*)||' differing items'
from (select coalesce(m.inv_stock_item_id,s.inv_stock_item_id) id
      from (select inv_stock_item_id, stock_value from app_private.mv_stock_purchase_value_base where section_key='rm_receiving') m
      full join (select inv_stock_item_id, round(sum(coalesce(stock_value,0)),2) stock_value from public.v_rm_rms_stock_current where mapping_status='mapped' group by 1) s using (inv_stock_item_id)
      where m.stock_value is distinct from s.stock_value) x
union all
-- A4 the formerly failing key is now a single row carrying both alias lines' value
select 'A4 item 1122 single row', count(*)=1 and max(stock_value)=(select round(sum(coalesce(stock_value,0)),2) from public.v_rm_rms_stock_current where inv_stock_item_id=1122 and mapping_status='mapped'), max(stock_value)::text
from app_private.mv_stock_purchase_value_base where section_key='rm_receiving' and inv_stock_item_id=1122
union all
-- A5 non-receiving sections reconcile to v_stock_current_by_item
select 'A5 current-stock sections = source', (select round(sum(stock_value),2) from app_private.mv_stock_purchase_value_base where section_key<>'rm_receiving')
     = (select round(sum(round(coalesce(qty_value,0)*coalesce(avg_rate_value,0),2)),2) from public.v_stock_current_by_item), ''
union all
-- A6 security: no write/maintain for client roles; SELECT kept for authenticated and service_role; anon has nothing
select 'A6 ACL', not has_table_privilege('authenticated','app_private.mv_stock_purchase_value_base','MAINTAIN')
   and not has_table_privilege('authenticated','app_private.mv_stock_purchase_value_base','INSERT')
   and has_table_privilege('authenticated','public.mv_stock_purchase_value_base','SELECT')
   and has_table_privilege('service_role','public.mv_stock_purchase_value_base','SELECT')
   and not has_table_privilege('anon','public.mv_stock_purchase_value_base','SELECT')
   and not has_table_privilege('authenticated','app_private.mv_tally_fg_transfer_snapshot_latest','MAINTAIN'), ''
union all
-- A7 public view is security_invoker and exposes the same 12 columns
select 'A7 public view shape', coalesce((select reloptions::text like '%security_invoker=true%' from pg_class where oid='public.mv_stock_purchase_value_base'::regclass),false)
   and (select count(*) from information_schema.columns where table_schema='public' and table_name='mv_stock_purchase_value_base')=12, ''
union all
-- A8 job 48 definition unchanged and still active (no job was disabled to make this pass)
select 'A8 job 48 active', exists(select 1 from cron.job where jobid=48 and active and command='refresh materialized view concurrently app_private.mv_stock_purchase_value_base;'), ''
union all
-- A9 the consumers still run
select 'A9 consumer fn_stock_purchase_value_summary present', to_regprocedure('public.fn_stock_purchase_value_summary(text,text,text,text,text,text)') is not null, ''
union all
-- A10 indexes: unique + 3 supporting
select 'A10 index set', count(*)=4 and bool_or(indexname='uq_mv_stock_purchase_value_base_section_item'), count(*)||' indexes'
from pg_indexes where schemaname='app_private' and tablename='mv_stock_purchase_value_base';

-- Section B (run once, after A passes): the exact statement job 48 runs. Must succeed; then re-run section A.
-- refresh materialized view concurrently app_private.mv_stock_purchase_value_base;
-- Then confirm the next scheduled run: select status, return_message from cron.job_run_details where jobid=48 order by start_time desc limit 1;
