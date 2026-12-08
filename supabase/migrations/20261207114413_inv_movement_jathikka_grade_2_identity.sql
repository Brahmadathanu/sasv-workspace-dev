set local lock_timeout='2s';

do $identity$
declare item_id bigint;
begin
  insert into public.inv_stock_item(name,default_uom_id,active,notes)
  select 'Jathikka Parippu: Grade 2',i.default_uom_id,true,
    'Owner approved 2026-12-07. Distinct source grade corroborated by separate purchase, receipt and production issues.'
  from public.inv_stock_item i join public.inv_uom u on u.id=i.default_uom_id
  where i.id=331 and i.name='Jathikka Parippu' and u.code='Kg'
  returning id into strict item_id;

  insert into public.inv_stock_item_class_map
    (stock_item_id,category_id,subcategory_id,group_id,subgroup_id)
  select item_id,c.category_id,c.subcategory_id,c.group_id,c.subgroup_id
  from public.inv_stock_item_class_map c join public.v_stock_items_with_semiflag v on v.stock_item_id=c.stock_item_id
  where c.stock_item_id=331 and v.category_code='RM' and v.subcategory_code='plant_based'
    and v.group_code='dried' and not v.is_semiprocess;
  if not found then raise exception 'Missing parent Jathikka Parippu classification'; end if;

  insert into public.inv_stock_item_alias
    (tally_item_name,source_kind,source_system,alias_key,inv_stock_item_id,status,note)
  values ('Jathikka Parippu: Grade 2','rm','tally',public.normalise_alias_key('Jathikka Parippu: Grade 2'),
          item_id,'mapped','Exact source grade. Separate traced purchase, receipt and production issue history.')
  on conflict(alias_key,source_system,source_kind) do update
     set inv_stock_item_id=excluded.inv_stock_item_id,status=excluded.status,note=excluded.note,last_updated_at=now()
     where inv_stock_item_alias.status='unmapped' and inv_stock_item_alias.inv_stock_item_id is null
       and inv_stock_item_alias.tally_item_name=excluded.tally_item_name;
  if not found then raise exception 'Unresolved alias conflict for Jathikka Parippu Grade 2'; end if;
end
$identity$;

do $correction$
declare
  affected_day record;
begin
  for affected_day in
    select distinct company, voucher_date
    from public.inv_movement_line l
    where l.tally_item_name = 'Jathikka Parippu: Grade 2'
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
  where l.tally_item_name = 'Jathikka Parippu: Grade 2'
), audit as (
  insert into public.inv_movement_derivation_receipt
    (company, voucher_date, voucher_guid, line_key, line_hash, correction, before_fields, after_fields)
  select company, voucher_date, voucher_guid, line_key, line_hash,
         'verified-jathikka-parippu-grade-2-identity-v1', before_fields, after_fields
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
