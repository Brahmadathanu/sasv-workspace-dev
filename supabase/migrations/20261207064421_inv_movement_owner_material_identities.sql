set local lock_timeout = '2s';

do $masters$
declare
  spec record;
  item_id bigint;
  alias_count integer;
begin
  for spec in
    select * from (values
      ('Uluva: Grade 2', 'Uluva: Grade 2', 'rm', 'Kg', true, 959, 'Separate Grade 2 material'),
      ('20 G HDPE Wad', '20 G HDPE Wad', 'pm', 'Nos', false, 1420, 'Discontinued. Historical FY24–25 identity only'),
      ('Sudhipathram Kashayam Tablet (Semi-finished)', 'RM - Sudhipathram Kashyam Tablet',
        'rm', 'Nos', true, 1188, 'Semi-finished. BOM pending owner creation'),
      ('Pachakarpooram - Katta', 'XXPachakarpooramXX',
        'rm', 'Kg', true, 723, 'Obsolete Tally name. Historical FY24–25 alias')
    ) s(item_name, alias_name, kind, unit, active, class_reference, note)
  loop
    if spec.class_reference = 723 then
      select i.id into strict item_id from public.inv_stock_item i
      join public.inv_uom u on u.id = i.default_uom_id
      where i.id = spec.class_reference and i.name = spec.item_name and i.active and u.code = spec.unit;
    else
      insert into public.inv_stock_item (name, default_uom_id, active, notes)
      select spec.item_name, u.id, spec.active, 'Owner approved 2026-12-07. ' || spec.note
      from public.inv_uom u where u.code = spec.unit
      returning id into strict item_id;

      insert into public.inv_stock_item_class_map
        (stock_item_id, category_id, subcategory_id, group_id, subgroup_id)
      select item_id, c.category_id, c.subcategory_id, c.group_id, c.subgroup_id
      from public.inv_stock_item_class_map c where c.stock_item_id = spec.class_reference;
      if not found then
        raise exception 'Missing reference classification for %', spec.item_name;
      end if;
    end if;

    if exists (
      select 1 from public.inv_stock_item_alias a
      where a.source_system = 'tally' and a.tally_item_name = spec.alias_name
        and a.inv_stock_item_id is not null and a.inv_stock_item_id <> item_id
    ) then
      raise exception 'Conflicting Tally alias for %', spec.alias_name;
    end if;

    insert into public.inv_stock_item_alias
      (tally_item_name, source_kind, source_system, alias_key, inv_stock_item_id, status, note)
    values (spec.alias_name, spec.kind, 'tally', public.normalise_alias_key(spec.alias_name),
            item_id, 'mapped', 'Owner approved 2026-12-07. ' || spec.note)
    on conflict (alias_key, source_system, source_kind) do update
      set inv_stock_item_id = excluded.inv_stock_item_id, status = excluded.status, note = excluded.note
      where inv_stock_item_alias.tally_item_name = excluded.tally_item_name
        and inv_stock_item_alias.status = 'unmapped' and inv_stock_item_alias.inv_stock_item_id is null;
    get diagnostics alias_count = row_count;
    if alias_count <> 1 then
      raise exception 'Could not establish exact Tally alias for %', spec.alias_name;
    end if;
  end loop;
end
$masters$;

-- A two-sided dispatch to external processing has physical location legs
-- and zero operational consumption. Other Material Out contexts require evidence.
insert into public.inv_movement_class_rule
  (rule_priority, voucher_type_like, voucher_shape, narration_regex, cross_godown,
   movement_class, consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, note)
values
  (71, 'Material Out', 'BOTH', '^For spray powdering$', null,
   'transfer_custody', 0, 0, 0, true, 'Owner-approved outsourced spray powdering dispatch. Two-sided custody voucher.');

do $correction$
declare
  affected_day record;
begin
  for affected_day in
    select distinct company, voucher_date
    from public.inv_movement_line
    where (tally_item_name in ('Uluva: Grade 2', '20 G HDPE Wad', 'RM - Sudhipathram Kashyam Tablet', 'XXPachakarpooramXX')
      or (voucher_type = 'Material Out' and voucher_shape = 'BOTH' and narration ~* '^For spray powdering$'))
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
  where (l.tally_item_name in ('Uluva: Grade 2', '20 G HDPE Wad', 'RM - Sudhipathram Kashyam Tablet', 'XXPachakarpooramXX')
      or (voucher_type = 'Material Out' and voucher_shape = 'BOTH' and narration ~* '^For spray powdering$'))
), audit as (
  insert into public.inv_movement_derivation_receipt
    (company, voucher_date, voucher_guid, line_key, line_hash, correction, before_fields, after_fields)
  select company, voucher_date, voucher_guid, line_key, line_hash,
         'owner-confirmed-material-and-custody-v1', before_fields, after_fields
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
