-- C1 prerequisite (NOT applied). Re-stamp the 26 RM category-scoped demand dispositions whose master_hash went stale
-- solely because inv_stock_item 2850 'Maltodextrin - IP/USP (DE 10-15)' (RM, active) was created 2026-12-08 13:05 IST.
-- Evidence/line/scope fields are untouched; only master_hash is recomputed. Each row is first proven to equal the hash
-- computed with item 2850 excluded (i.e. the new item is the only difference); any unexplained row aborts the whole run.
-- Live read before this script: 49 dispositions, 26 stale (all CATEGORY, all RM); 15 GLOBAL demand lines since June, 13 of
-- them stale-disposition lines, 2 with no disposition (RM - Chandraprabha Gulika, 2 lines in June) which this script does NOT touch.
-- Needs owner approval because it writes governed disposition rows; reversible by restoring the 'stored' hashes recorded below.
do $$
declare r record; h text; n int := 0; backup jsonb := '[]'::jsonb;
begin
  create temp table _allitems on commit drop as
    select i.stock_item_id,i.name,i.active,i.default_uom_id,i.category_code,i.group_code,public.normalise_alias_key(i.name) nk
    from public.v_inv_stock_item_with_class i;
  for r in
    select s.company,s.voucher_guid,s.line_key,s.category_code,s.group_code,s.master_hash stored,l.tally_item_name,
           (s.affected_items||s.evidence_item_ids) p_items, public.normalise_alias_key(l.tally_item_name) nk
    from public.inv_movement_demand_scope s
    join public.inv_movement_line l on l.company=s.company and l.voucher_guid=s.voucher_guid and l.line_key=s.line_key
  loop
    continue when r.stored = public.inv_movement_scope_master_hash(r.tally_item_name,r.p_items,r.category_code,r.group_code);
    select encode(sha256(convert_to(jsonb_build_array(
      coalesce((select jsonb_agg(jsonb_build_array(i.stock_item_id,i.name,i.active,i.default_uom_id,i.category_code,i.group_code) order by i.stock_item_id)
                from _allitems i where i.stock_item_id<>2850 and (i.stock_item_id=any(r.p_items) or i.nk=r.nk
                  or (i.category_code=r.category_code and (r.group_code is null or i.group_code=r.group_code))
                  or i.stock_item_id in (select a.inv_stock_item_id from public.inv_stock_item_alias a where a.alias_key=r.nk and a.source_system='tally'))),'[]'::jsonb),
      coalesce((select jsonb_agg(distinct jsonb_build_array(a.inv_stock_item_id,a.status) order by jsonb_build_array(a.inv_stock_item_id,a.status))
                from public.inv_stock_item_alias a where a.alias_key=r.nk and a.source_system='tally'),'[]'::jsonb),
      coalesce((select jsonb_agg(distinct x.sku_id order by x.sku_id) from public.sku_aliases x where public.normalise_alias_key(x.alias_text)=r.nk),'[]'::jsonb)
    )::text,'UTF8')),'hex') into h;
    if h is distinct from r.stored then raise exception 'unexplained stale disposition %/%', r.voucher_guid, r.line_key; end if;
    backup := backup || jsonb_build_object('voucher_guid',r.voucher_guid,'line_key',r.line_key,'stored',r.stored);
    update public.inv_movement_demand_scope
       set master_hash = public.inv_movement_scope_master_hash(r.tally_item_name,r.p_items,r.category_code,r.group_code)
     where company=r.company and voucher_guid=r.voucher_guid and line_key=r.line_key;
    n := n+1;
  end loop;
  if n <> 26 then raise exception 'expected 26 re-stamps, got %', n; end if;
  raise notice 'restamped %; backup=%', n, backup;
end $$;
-- Verify afterwards: no stale rows; projection control revision advanced; cron 76 republishes within 5 minutes;
-- Fire Wood 3/6/12m statuses should return to VALID (previous qualified values 38,483.333 Kg/month for Sep-Nov).
