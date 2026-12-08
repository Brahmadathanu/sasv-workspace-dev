set local lock_timeout = '2s';

-- These source declarations were entered incorrectly. The owner confirmed the
-- quantity is already in the canonical unit, so no physical conversion applies.
do $correction$
declare
  affected_day record;
  mapped_count integer;
begin
  for affected_day in
    select distinct company, voucher_date
    from public.inv_movement_line
    where (inv_stock_item_id, uom_orig) in ((348, 'Ltr'), (91, 'Kg.'))
    order by company, voucher_date
  loop
    perform pg_advisory_xact_lock(hashtextextended(
      affected_day.company || '|' || affected_day.voucher_date::text, 0));
  end loop;

  insert into public.inv_item_tally_uom_map
    (inv_stock_item_id, tally_uom, inv_uom_id, verified_note)
  select i.id, v.source_unit, u.id,
         'Owner confirmed 2026-12-07: incorrect Tally declaration ' || v.source_unit ||
         ' denotes ' || v.actual_unit || '. Original numeric quantity retained.'
  from (values (348, 'Kadukenna', 'Ltr', 'Kg'), (91, 'Attin Moothram', 'Kg.', 'L'))
    v(item_id, item_name, source_unit, actual_unit)
  join public.inv_stock_item i on i.id = v.item_id and i.name = v.item_name
  join public.inv_uom u on u.id = i.default_uom_id and u.code = v.actual_unit
  on conflict (inv_stock_item_id, tally_uom) do update
    set verified_note = excluded.verified_note
    where inv_item_tally_uom_map.inv_uom_id = excluded.inv_uom_id;
  get diagnostics mapped_count = row_count;
  if mapped_count <> 2 then
    raise exception 'Owner source-unit corrections conflict with current master or mapping';
  end if;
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
  where (l.inv_stock_item_id, l.uom_orig) in ((348, 'Ltr'), (91, 'Kg.'))
), audit as (
  insert into public.inv_movement_derivation_receipt
    (company, voucher_date, voucher_guid, line_key, line_hash, correction, before_fields, after_fields)
  select company, voucher_date, voucher_guid, line_key, line_hash,
         'owner-confirmed-source-unit-declaration-v1', before_fields, after_fields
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
