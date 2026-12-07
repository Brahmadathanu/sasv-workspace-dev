set local lock_timeout='2s';

update public.inv_movement_class_rule
set narration_regex='^For spray (powdering|drying)$',
    note='Owner-approved outsourced spray processing dispatch. Two-sided custody voucher.'
where voucher_type_like='Material Out' and voucher_shape='BOTH'
  and movement_class='transfer_custody' and narration_regex='^For spray powdering$';

insert into public.inv_movement_class_rule
  (rule_priority,voucher_type_like,direction,voucher_shape,narration_regex,
   movement_class,consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,note)
values
  (41,'Stock Journal : RMS','IN','IN_ONLY','^Stock adjust$',
   'adjustment_positive',0,0,0,true,'Explicit inward stock adjustment, standalone RMS stock journal.');

do $correction$
declare
  affected_day record;
begin
  for affected_day in
    select distinct company, voucher_date
    from public.inv_movement_line
    where ((voucher_type = 'Material Out' and voucher_shape = 'BOTH' and narration ~* '^For spray drying$')
      or (voucher_type = 'Stock Journal : RMS' and voucher_shape = 'IN_ONLY'
          and direction = 'IN' and narration ~* '^Stock adjust$'))
    order by company, voucher_date
  loop
    perform pg_advisory_xact_lock(hashtextextended(
      affected_day.company || '|' || affected_day.voucher_date::text, 0));
  end loop;

end
$correction$;

with candidates as materialized (
  select l.id, l.company, l.voucher_date, l.voucher_guid, l.line_key, l.line_hash,
         to_jsonb(derived) after_fields,
         (select jsonb_object_agg(k, to_jsonb(l)->k) from jsonb_object_keys(to_jsonb(derived)) k) before_fields,
         derived.*
  from public.inv_movement_line l
  cross join lateral (
    select r.*
    from public.inv_movement_resolve_line(l.tally_item_name, l.voucher_type,
      l.entry_mode, l.direction, l.voucher_shape, l.narration, l.godown,
      l.dest_godown, l.qty_orig, l.uom_orig) r
  ) derived
  where ((voucher_type = 'Material Out' and voucher_shape = 'BOTH' and narration ~* '^For spray drying$')
      or (voucher_type = 'Stock Journal : RMS' and voucher_shape = 'IN_ONLY'
          and direction = 'IN' and narration ~* '^Stock adjust$'))
), audit as (
  insert into public.inv_movement_derivation_receipt
    (company, voucher_date, voucher_guid, line_key, line_hash, correction, before_fields, after_fields)
  select company, voucher_date, voucher_guid, line_key, line_hash,
         'verified-spray-drying-and-stock-adjustment-v1', before_fields, after_fields
  from candidates
  where before_fields is distinct from after_fields
  on conflict do nothing
  returning company, voucher_date, voucher_guid, line_key
)
update public.inv_movement_line l
set qty_norm_signed = c.qty_norm_signed, uom_norm_id = c.uom_norm_id,
    uom_factor = c.uom_factor, norm_status = c.norm_status,
    inv_stock_item_id = c.inv_stock_item_id, item_category_code = c.item_category_code,
    item_group_code = c.item_group_code, rule_id = c.rule_id, movement_class = c.movement_class,
    consumption_sign = c.consumption_sign, replenishment_sign = c.replenishment_sign,
    wastage_sign = c.wastage_sign, in_stock_equation = c.in_stock_equation,
    classification_status = c.classification_status
from candidates c join audit using (company, voucher_date, voucher_guid, line_key)
where l.id = c.id;
