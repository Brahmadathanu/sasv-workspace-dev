\set ON_ERROR_STOP on
-- Records the pre-cutover facts the acceptance compares against (disposable fixture only).
CREATE TABLE public.fx_pre AS SELECT
 (SELECT count(*) FROM public.tally_consumables_stock_snapshot) cons_rows,
 (SELECT count(*) FROM public.tally_fuel_stock_snapshot) fuel_rows,
 (SELECT count(*) FROM public.tally_consumables_monthly_snapshot) monthly_rows,
 (SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY id)) FROM public.tally_consumables_stock_snapshot) cons_md5,
 (SELECT md5(string_agg(as_of_date||'|'||tally_item_name||'|'||qty_value||'|'||coalesce(rate_value::text,'')||'|'||inserted_at::text||'|'||coalesce(source_key,''),';' ORDER BY id)) FROM public.tally_fuel_stock_snapshot) fuel_md5,
 (SELECT md5(string_agg(fy_start_date||'|'||month_start_date||'|'||tally_item_name||'|'||coalesce(out_qty_value::text,'')||'|'||inserted_at::text||'|'||coalesce(group_name,''),';' ORDER BY id)) FROM public.tally_consumables_monthly_snapshot) monthly_md5,
 (SELECT md5(string_agg(source_kind||'|'||inv_stock_item_id||'|'||qty_value,';' ORDER BY source_kind,inv_stock_item_id)) FROM public.v_stock_current_by_item) current_md5,
 (SELECT md5(string_agg(source||'|'||as_of_date||'|'||tally_item_name||'|'||qty_value,';' ORDER BY source,as_of_date,tally_item_name)) FROM public.v_inv_snapshot_union) union_md5,
 (SELECT md5(string_agg(source_kind||'|'||tally_item_name||'|'||first_seen||'|'||last_seen,';' ORDER BY source_kind,tally_item_name)) FROM public.v_tally_stock_items_distinct) distinct_md5,
 (SELECT md5(string_agg(inv_stock_item_id||'|'||month_start_date||'|'||consumable_out_qty,';' ORDER BY inv_stock_item_id,month_start_date)) FROM public.v_item_consumption_consumables_monthly
   WHERE month_start_date<'2026-03-01') consumption_md5,
 (SELECT array_agg(c.relname||'='||coalesce(c.reloptions::text,'') ORDER BY c.relname) FROM pg_class c WHERE c.relname IN ('v_stock_current_by_item','v_item_consumption_consumables_monthly')) reloptions,
 (SELECT array_agg(p.oid::regprocedure::text||'='||coalesce(p.proacl::text,'') ORDER BY 1) FROM pg_proc p WHERE p.proname IN ('enqueue_all_daily_heavy','enqueue_all_daily_light','rpc_run_master_aggregator','build_preset_jobs','rpc_enqueue_job')) caller_acls;
-- structure, definitions and ACLs the rollback must restore exactly
CREATE TABLE public.fx_defs AS
 SELECT 'fn' k, p.oid::regprocedure::text n, md5(pg_get_functiondef(p.oid)) h, coalesce(p.proacl::text,'') acl
 FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace,'app_private'::regnamespace) AND p.prokind='f'
UNION ALL SELECT 'view', c.oid::regclass::text, md5(pg_get_viewdef(c.oid)), coalesce(c.reloptions::text,'')||'|'||coalesce(c.relacl::text,'')
 FROM pg_class c WHERE c.relkind='v' AND c.relnamespace='public'::regnamespace
UNION ALL SELECT 'tableacl', c.oid::regclass::text, '', coalesce(c.relacl::text,'')
 FROM pg_class c WHERE c.oid IN ('public.tally_consumables_stock_snapshot'::regclass,'public.tally_fuel_stock_snapshot'::regclass,'public.tally_consumables_monthly_snapshot'::regclass)
UNION ALL SELECT 'seqacl', c.oid::regclass::text, '', coalesce(c.relacl::text,'')
 FROM pg_class c WHERE c.oid IN ('public.tally_consumables_stock_snapshot_id_seq'::regclass,'public.tally_fuel_stock_snapshot_id_seq'::regclass,'public.tally_consumables_monthly_snapshot_id_seq'::regclass);
CREATE TABLE public.fx_struct AS
 SELECT c.relname t,'col' k,a.attname n,format_type(a.atttypid,a.atttypmod)||' nn='||a.attnotnull||' def='||coalesce(pg_get_expr(d.adbin,d.adrelid),'') d
 FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')
UNION ALL SELECT conrelid::regclass::text,'con',conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid IN ('public.tally_consumables_stock_snapshot'::regclass,'public.tally_fuel_stock_snapshot'::regclass,'public.tally_consumables_monthly_snapshot'::regclass)
UNION ALL SELECT tablename,'idx',indexname,indexdef FROM pg_indexes WHERE tablename IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')
UNION ALL SELECT tablename,'pol',policyname,cmd||coalesce(qual,'')||coalesce(with_check,'') FROM pg_policies WHERE tablename IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot')
UNION ALL SELECT c.relname,'trg',t.tgname,'' FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal AND c.relname IN ('tally_consumables_stock_snapshot','tally_fuel_stock_snapshot','tally_consumables_monthly_snapshot');
