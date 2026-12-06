set local lock_timeout = '2s';

-- The exact 114 mL package has 28 corroborating dual-UOM lines with 114 mL per bottle.
-- Nos is a count of this explicitly named package. The override is item-specific.
insert into public.inv_item_tally_uom_map (inv_stock_item_id,tally_uom,inv_uom_id,verified_note)
select i.id,'Btl',u.id,'One bottle is one count of this 114 mL package. All 28 stored dual-UOM lines corroborate 114 mL per bottle.'
from public.inv_stock_item i
join public.inv_uom u on u.id=i.default_uom_id and u.code='Nos'
where i.name='Kasturikalpa Rasayanam 114 ML'
  and exists (select 1 from public.inv_stock_item_alias a where a.source_system='tally' and a.tally_item_name=i.name and a.inv_stock_item_id=i.id and a.status='mapped')
on conflict (inv_stock_item_id,tally_uom) do nothing;

-- Correct the hyphenated spelling of explicitly narrated write-offs.
insert into public.inv_movement_class_rule
  (rule_priority,voucher_type_like,direction,voucher_shape,narration_regex,movement_class,
   consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,note)
values (42,'Stock Journal : RMS','OUT','OUT_ONLY','\mstock write-off\M','adjustment_negative',0,0,0,true,
        'Explicit stock write-off, supported by the voucher narration');

create or replace function public.inv_movement_replay_confirmed_approval_b(p_company text,p_day date)
returns bigint
language plpgsql set search_path = pg_catalog, public as $$
declare v_count bigint;
begin
  if p_company is null or p_day is null or not exists (
    select 1 from public.inv_movement_company c
    where c.company=p_company and c.active and p_day between c.fy_from and c.fy_to
  ) then
    raise exception 'Replay requires a reporting date in its registered company';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company || '|' || p_day::text,0));

  with candidates as materialized (
    select l.id,l.company,l.voucher_date,l.voucher_guid,l.line_key,l.line_hash,
           to_jsonb(x) after_fields,
           (select jsonb_object_agg(k,to_jsonb(l)->k) from jsonb_object_keys(to_jsonb(x)) k) before_fields,
           x.*
    from public.inv_movement_line l
    left join public.inv_stock_item_alias eligible
      on l.inv_stock_item_id is null and eligible.tally_item_name=l.tally_item_name
      and eligible.source_system='tally' and eligible.status='mapped'
      and eligible.note='Approval B: exact active material master and identical governed source unit'
    cross join lateral (
      select r.inv_stock_item_id,r.item_category_code,r.item_group_code,r.qty_norm_signed,r.uom_norm_id,r.uom_factor,r.norm_status,
             r.rule_id,r.movement_class,r.consumption_sign,r.replenishment_sign,
             r.wastage_sign,r.in_stock_equation,r.classification_status
      from public.inv_movement_resolve_line(l.tally_item_name,l.voucher_type,l.entry_mode,l.direction,
           l.voucher_shape,l.narration,l.godown,l.dest_godown,l.qty_orig,l.uom_orig) r
      where r.inv_stock_item_id is not distinct from l.inv_stock_item_id
         or eligible.inv_stock_item_id=r.inv_stock_item_id
    ) x
    where l.company=p_company and l.voucher_date=p_day
      and (eligible.id is not null or (l.voucher_type in ('Stock Journal - Stock Adjustement','Purchase Return')
            and l.classification_status='UNCLASSIFIED')
        or (l.voucher_type='Stock Journal : RMS' and l.direction='OUT' and l.voucher_shape='OUT_ONLY'
            and l.narration ~* '\mstock write-off\M' and l.classification_status='UNCLASSIFIED')
        or ((l.tally_item_name,l.uom_orig) in (('Lokamayahara Kasthuri (Gulika)','Box'),('Kora - Thick','Mtr'),('Kasturikalpa Rasayanam 114 ML','Btl'))
            and l.inv_stock_item_id is not null and l.norm_status<>'OK'
            and l.movement_class not in ('production_stub','order_no_stock_effect')))
  ), audited as (
    insert into public.inv_movement_derivation_receipt
      (company,voucher_date,voucher_guid,line_key,line_hash,correction,before_fields,after_fields)
    select company,voucher_date,voucher_guid,line_key,line_hash,case when before_fields->>'inv_stock_item_id' is null and after_fields->>'inv_stock_item_id' is not null
                then 'exact-material-identity-v1' else 'confirmed-adjustment-return-and-uom-v1' end,before_fields,after_fields
    from candidates where before_fields is distinct from after_fields
    on conflict do nothing
    returning company,voucher_date,voucher_guid,line_key
  ), changed as (
    update public.inv_movement_line l
    set inv_stock_item_id=c.inv_stock_item_id,item_category_code=c.item_category_code,item_group_code=c.item_group_code,
        qty_norm_signed=c.qty_norm_signed,uom_norm_id=c.uom_norm_id,uom_factor=c.uom_factor,norm_status=c.norm_status,
        rule_id=c.rule_id,movement_class=c.movement_class,consumption_sign=c.consumption_sign,
        replenishment_sign=c.replenishment_sign,wastage_sign=c.wastage_sign,
        in_stock_equation=c.in_stock_equation,classification_status=c.classification_status
    from candidates c join audited a using(company,voucher_date,voucher_guid,line_key)
    where l.id=c.id
    returning 1
  )
  select count(*) into v_count from changed;
  return v_count;
end
$$;
