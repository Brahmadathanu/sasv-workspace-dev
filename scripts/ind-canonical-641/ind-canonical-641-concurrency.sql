\set ON_ERROR_STOP on
\pset tuples_only on
-- one transaction publishing one stock snapshot, then holding it open for :sleep seconds (concurrency probe; disposable fixture only)
BEGIN;
SELECT public.ind_publish_stock_snapshot_v1(jsonb_build_object('run_id',:'run','source_group',:'grp','as_of_date',:'d','source_hash',md5(:'run')||md5(:'run'||'x'),'company',:'co',
  'source_key','raw/c/'||:'run','row_count',1), jsonb_build_array(jsonb_build_object('tally_item_name',:'item','qty_value',1,'qty_state','REPORTED','uom_text',:'uom')))->>'status';
SELECT pg_sleep(:sleep);
COMMIT;
