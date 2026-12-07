set local lock_timeout='2s';

do $correction$
declare
  affected_day record;
begin
  for affected_day in
    select distinct company, voucher_date
    from public.inv_movement_line
    where inv_stock_item_id=165
    order by company, voucher_date
  loop
    perform pg_advisory_xact_lock(hashtextextended(
      affected_day.company || '|' || affected_day.voucher_date::text, 0));
  end loop;

  if exists (
    select 1 from public.inv_movement_line
    where inv_stock_item_id=165 and uom_orig is distinct from 'Nos'
  ) then
    raise exception 'Item 165 has canonical source movements outside the reviewed Nos scope';
  end if;

  if (select count(*) from public.tally_rm_pm_issues_snapshot
      where material_item_name='Bulk Stock - Vatharakshasan Gulikai' and material_uom='Nos'
        and (voucher_date,voucher_number::text,material_qty_value) in
          ((date '2026-08-13','1542',15000),(date '2026-08-14','1555',35000)))<>2 then
    raise exception 'Reviewed source Nos evidence for the historical MRP issue rows is missing';
  end if;

  update public.inv_stock_item i
  set default_uom_id=target.id,last_updated_at=now(),
      notes=concat_ws(E'\n',nullif(i.notes,''),'Owner approved 2026-12-07: Nos. Legacy MRP unit labels derived from the former Kg master; frozen records retained.')
  from public.inv_uom old_unit, public.inv_uom target
  where i.id=165 and i.name='Bulk Stock - Vatharakshasan Gulikai'
    and old_unit.id=i.default_uom_id and old_unit.code='Kg' and target.code='Nos';
  if not found then raise exception 'Expected the reviewed Kg master for item 165'; end if;
end
$correction$;

with candidates as materialized (
  select l.id, l.company, l.voucher_date, l.voucher_guid, l.line_key, l.line_hash,
         to_jsonb(derived) after_fields,
         (select jsonb_object_agg(k, to_jsonb(l)->k) from jsonb_object_keys(to_jsonb(derived)) k) before_fields,
         derived.*
  from public.inv_movement_line l
  cross join lateral (
    select r.qty_norm_signed, r.uom_norm_id, r.uom_factor, r.norm_status
    from public.inv_movement_resolve_line(l.tally_item_name, l.voucher_type,
      l.entry_mode, l.direction, l.voucher_shape, l.narration, l.godown,
      l.dest_godown, l.qty_orig, l.uom_orig) r
    where r.inv_stock_item_id = l.inv_stock_item_id and r.norm_status = 'OK'
      and r.uom_factor = 1 and r.qty_norm_signed = l.qty_signed_orig
  ) derived
  where l.inv_stock_item_id=165
), audit as (
  insert into public.inv_movement_derivation_receipt
    (company, voucher_date, voucher_guid, line_key, line_hash, correction, before_fields, after_fields)
  select company, voucher_date, voucher_guid, line_key, line_hash,
         'owner-confirmed-vatharakshasan-canonical-nos-v1', before_fields, after_fields
  from candidates
  where before_fields is distinct from after_fields
  on conflict do nothing
  returning company, voucher_date, voucher_guid, line_key
)
update public.inv_movement_line l
set qty_norm_signed = c.qty_norm_signed, uom_norm_id = c.uom_norm_id,
    uom_factor = c.uom_factor, norm_status = c.norm_status
from candidates c join audit using (company, voucher_date, voucher_guid, line_key)
where l.id = c.id;


do $verify$ begin if not exists (select 1 from public.inv_stock_item i join public.inv_uom u on u.id=i.default_uom_id where i.id=165 and u.code='Nos') or (select count(*) from public.inv_movement_line where inv_stock_item_id=165 and norm_status='OK' and uom_factor=1 and qty_norm_signed=qty_signed_orig)<>17 or (select count(*) from public.inv_movement_derivation_receipt where correction='owner-confirmed-vatharakshasan-canonical-nos-v1')<>17 then raise exception 'Item 165 correction did not normalize and audit all 17 reviewed lines'; end if; end $verify$;
