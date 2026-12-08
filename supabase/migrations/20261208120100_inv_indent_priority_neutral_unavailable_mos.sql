-- Indent priority: an unavailable MOS contributes a neutral 50 on the existing 0-100 component scale.
-- Before: MOS NULL with zero (or missing) stock scored 70, MOS NULL with stock scored 20, and a missing stock record could
-- reach MOS 0 (score 100). Unverified or missing stock is never treated as verified zero stock.
-- All other priority factors are untouched. The view gains a trailing mos_status column (AVAILABLE, UNAVAILABLE_DEMAND,
-- UNAVAILABLE_STOCK); the persisted generation keeps its columns and derives the same state from mos_months and
-- missing_stock_record. Both definitions are rewritten from their live text with exact-match assertions.
do $$
declare v text; f text; v2 text; f2 text;
begin
  v := pg_get_viewdef('public.v_proc_indent_priority_system'::regclass);
  v2 := replace(v,
    'WHEN ((mos.mos_months IS NULL) AND (COALESCE(mos.stock_qty, (0)::numeric) = (0)::numeric)) THEN 70',
    'WHEN ((mos.mos_months IS NULL) OR COALESCE(mos.missing_stock_record, true)) THEN 50');
  if v2 = v then raise exception 'priority view anchor A not found'; end if;
  v := v2;
  v2 := replace(v, 'WHEN (mos.mos_months IS NULL) THEN 20', 'WHEN (mos.mos_months IS NULL) THEN 50');
  if v2 = v then raise exception 'priority view anchor B not found'; end if;
  v := v2;
  v2 := replace(v, E'END AS penalty_oversupply\n   FROM',
    E'END AS penalty_oversupply,\n        CASE\n            WHEN ((mos.mos_months IS NOT NULL) AND NOT COALESCE(mos.missing_stock_record, true)) THEN ''AVAILABLE''::text\n            WHEN COALESCE(mos.missing_stock_record, true) THEN ''UNAVAILABLE_STOCK''::text\n            ELSE ''UNAVAILABLE_DEMAND''::text\n        END AS mos_status\n   FROM');
  if v2 = v then raise exception 'priority view anchor C not found'; end if;
  execute 'create or replace view public.v_proc_indent_priority_system as ' || rtrim(v2, E'; \n');

  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='proc_build_indent_priority_generation_internal';
  f2 := replace(f,
    E'case when x.mos_months is null and coalesce(x.stock_qty,0)=0 then 70\n           when x.mos_months is null then 20 when x.mos_months<=0.5 then 100',
    E'case when x.mos_months is null or coalesce(x.missing_stock_record,true) then 50\n           when x.mos_months<=0.5 then 100');
  if f2 = f then raise exception 'priority generation anchor not found'; end if;
  execute f2;
end $$;
