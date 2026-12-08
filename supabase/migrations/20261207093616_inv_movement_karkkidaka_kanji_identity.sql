set local lock_timeout='2s';

do $identity$
declare item_id bigint;
begin
  insert into public.inv_stock_item(name,default_uom_id,active,notes)
  select 'Uluva - Karkkidaka Kanji',i.default_uom_id,true,
    'Owner approved 2026-12-07. Purpose-specific dried raw material. Grades 1 and 2 remain distinct.'
  from public.inv_stock_item i join public.inv_uom u on u.id=i.default_uom_id
  where i.id=2721 and i.name='Cherupayar - Karkkidaka Kanji' and u.code='Kg'
  returning id into strict item_id;

  insert into public.inv_stock_item_class_map
    (stock_item_id,category_id,subcategory_id,group_id,subgroup_id)
  select item_id,c.category_id,c.subcategory_id,c.group_id,c.subgroup_id
  from public.inv_stock_item_class_map c join public.v_stock_items_with_semiflag v on v.stock_item_id=c.stock_item_id
  where c.stock_item_id=2721 and v.category_code='RM' and v.subcategory_code='plant_based'
    and v.group_code='dried' and not v.is_semiprocess;
  if not found then raise exception 'Missing dried Karkkidaka Kanji classification'; end if;

  update public.inv_stock_item_alias
  set inv_stock_item_id=item_id,status='mapped',last_updated_at=now(),
      note='Owner-approved purpose-specific material, 2026-12-07. Exact historical name.'
  where source_system='tally' and source_kind='rm' and tally_item_name='Uluva - Karkkidaka Kanji'
    and status='unmapped' and inv_stock_item_id is null;
  if not found then raise exception 'Expected the existing unbound Karkkidaka Kanji alias'; end if;
end
$identity$;

do $correction$
declare
  affected_day record;
begin
  for affected_day in
    select distinct company, voucher_date
    from public.inv_movement_line l
    where l.tally_item_name = 'Uluva - Karkkidaka Kanji'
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
  where l.tally_item_name = 'Uluva - Karkkidaka Kanji'
), audit as (
  insert into public.inv_movement_derivation_receipt
    (company, voucher_date, voucher_guid, line_key, line_hash, correction, before_fields, after_fields)
  select company, voucher_date, voucher_guid, line_key, line_hash,
         'owner-confirmed-karkkidaka-kanji-identity-v1', before_fields, after_fields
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
