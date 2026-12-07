set local lock_timeout='2s';

-- Exact item, quantity, warehouse and referenced PM issue on both returns.
do $$
declare changed integer;
begin
  with reviewed(return_hash,issue_hash,evidence) as (values
    ('3b9184c57bec00317c6d30b47948b90fa1dbb27b02905d522e00d17efa2ae454','63f6ce676810e88c780de1230dde74be72ff0649cd5cd3064709dafd841b0da4',
     'PM issue 396 item change explicitly references voucher 350 dated 18 June 2024. Same warehouse and exact 3000 Nos label.'),
    ('0b5bfc5ae680d0035559b9f99ee75e0ffe18c2f668425c8b7a74f5d77f6a0add','21d348437e6ab18a1e44f49c17032a5da8d7abae821150921ac2b60d867264b8',
     'PM issue 494 correction names preceding same-day PM issue 493. Same warehouse and exact 2925 Nos jar cap.')
  )
  insert into public.inv_movement_issue_return_link(
    company,return_guid,return_line_key,return_date,return_hash,
    issue_guid,issue_line_key,issue_date,issue_hash,evidence
  )
  select r.company,r.voucher_guid,r.line_key,r.voucher_date,r.line_hash,
         i.voucher_guid,i.line_key,i.voucher_date,i.line_hash,e.evidence
  from reviewed e
  join public.inv_movement_line r on r.line_hash=e.return_hash
  join public.inv_movement_line i on i.line_hash=e.issue_hash and i.company=r.company
    and i.inv_stock_item_id=r.inv_stock_item_id and i.uom_norm_id=r.uom_norm_id and i.godown=r.godown
    and i.qty_norm_signed=-r.qty_norm_signed
  where r.movement_class='issue_return' and r.direction='IN' and i.direction='OUT'
    and r.norm_status='OK' and i.norm_status='OK' and r.qty_norm_signed>0
    and i.consumption_sign=1 and i.replenishment_sign=1 and i.voucher_date<=r.voucher_date;
  get diagnostics changed = row_count;
  if changed<>2 or (select count(*) from public.v_inv_movement_issue_return_state
     where return_id in (81278,66324) and return_status='VERIFIED_RETURN')<>2 then
    raise exception 'Expected two current, capacity-verified PM returns';
  end if;
end
$$;

-- A standalone inward stock excess is a stock adjustment even when posted as RM Issue.
insert into public.inv_movement_class_rule (
  rule_priority,voucher_type_like,direction,voucher_shape,narration_regex,
  movement_class,consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,note
)
values (9,'RM - Issue','IN','IN_ONLY','^Ex(c)?ess stock$',
 'adjustment_positive',0,0,0,true,'Explicit inward stock excess. No operational or replenishment reversal.');

select pg_advisory_xact_lock(hashtextextended('SASV 2026-2027|2026-10-30',0));

with candidate as materialized (
  select l.id,l.company,l.voucher_date,l.voucher_guid,l.line_key,l.line_hash,
    jsonb_build_object('rule_id',l.rule_id,'movement_class',l.movement_class,
      'consumption_sign',l.consumption_sign,'replenishment_sign',l.replenishment_sign) prior,
    d.rule_id,d.movement_class,d.consumption_sign,d.replenishment_sign
  from public.inv_movement_line l
  cross join lateral public.inv_movement_resolve_line(l.tally_item_name,l.voucher_type,l.entry_mode,
    l.direction,l.voucher_shape,l.narration,l.godown,l.dest_godown,l.qty_orig,l.uom_orig) d
  where l.line_hash='04b8e4ba0d3c41d54b47ae4ddea24fd0a42e1a0c2bb9bfffbb7cc971fd65ccbc'
    and l.company='SASV 2026-2027' and l.voucher_date=date '2026-10-30'
    and l.movement_class='issue_return' and d.movement_class='adjustment_positive'
), audit as (
  insert into public.inv_movement_derivation_receipt(
    company,voucher_date,voucher_guid,line_key,line_hash,correction,before_fields,after_fields
  )
  select company,voucher_date,voucher_guid,line_key,line_hash,'explicit-inward-stock-excess-v1',prior,
    jsonb_build_object('rule_id',rule_id,'movement_class',movement_class,
      'consumption_sign',consumption_sign,'replenishment_sign',replenishment_sign)
  from candidate
  returning company,voucher_date,voucher_guid,line_key
)
update public.inv_movement_line l set
  rule_id=c.rule_id,movement_class=c.movement_class,
  consumption_sign=c.consumption_sign,replenishment_sign=c.replenishment_sign
from candidate c join audit a using(company,voucher_date,voucher_guid,line_key)
where l.id=c.id;

do $$
begin
  if not exists (select 1 from public.inv_movement_line where
     line_hash='04b8e4ba0d3c41d54b47ae4ddea24fd0a42e1a0c2bb9bfffbb7cc971fd65ccbc'
     and movement_class='adjustment_positive' and consumption_sign=0 and replenishment_sign=0) then
    raise exception 'Expected the explicit stock excess shadow correction';
  end if;
end
$$;
