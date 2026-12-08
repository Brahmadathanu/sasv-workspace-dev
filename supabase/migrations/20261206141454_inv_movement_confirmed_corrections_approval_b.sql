set local lock_timeout = '2s';

insert into public.inv_movement_class_rule
  (rule_priority,voucher_type_like,entry_mode_like,direction,movement_class,
   consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,note)
values
  (43,'Stock Journal - Stock Adjustement','Use for Stock Journal','IN','adjustment_positive',0,0,0,true,'Dedicated stock adjustment voucher, inward'),
  (43,'Stock Journal - Stock Adjustement','Use for Stock Journal','OUT','adjustment_negative',0,0,0,true,'Dedicated stock adjustment voucher, outward'),
  (64,'Purchase Return','Item Invoice','OUT','purchase_return',0,0,0,true,'Explicit purchase return item invoice');

insert into public.inv_item_tally_uom_map (inv_stock_item_id,tally_uom,inv_uom_id,verified_note)
select i.id, v.source_uom, u.id, v.note
from (values
  ('Lokamayahara Kasthuri (Gulika)','Box','Box','Source Box and governed Box are the same unit. No bottle factor inferred.'),
  ('Kora - Thick','Mtr','m','Source Mtr denotes metres, the governed length unit.')
) v(item_name,source_uom,canonical_uom,note)
join public.inv_stock_item i on i.name=v.item_name
join public.inv_uom u on u.id=i.default_uom_id and u.code=v.canonical_uom
where exists (
  select 1 from public.inv_stock_item_alias a
  where a.inv_stock_item_id=i.id and a.tally_item_name=v.item_name and a.source_system='tally' and a.status='mapped'
)
on conflict (inv_stock_item_id,tally_uom) do nothing;

create table public.inv_movement_derivation_receipt (
  company text not null,
  voucher_date date not null,
  voucher_guid text not null,
  line_key text not null,
  line_hash text,
  correction text not null,
  corrected_at timestamptz not null default now(),
  before_fields jsonb not null,
  after_fields jsonb not null,
  primary key (company,voucher_date,voucher_guid,line_key,correction)
);
alter table public.inv_movement_derivation_receipt enable row level security;
revoke all on public.inv_movement_derivation_receipt from public, anon, authenticated;
grant select, insert on public.inv_movement_derivation_receipt to service_role;

-- The day lock is shared with ingestion. Update only the selected derived fields.
-- This preserves original source quantities, keys, hashes and extraction receipts.
create function public.inv_movement_replay_confirmed_approval_b(p_company text,p_day date)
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
    cross join lateral (
      select r.qty_norm_signed,r.uom_norm_id,r.uom_factor,r.norm_status,
             r.rule_id,r.movement_class,r.consumption_sign,r.replenishment_sign,
             r.wastage_sign,r.in_stock_equation,r.classification_status
      from public.inv_movement_resolve_line(l.tally_item_name,l.voucher_type,l.entry_mode,l.direction,
           l.voucher_shape,l.narration,l.godown,l.dest_godown,l.qty_orig,l.uom_orig) r
      where r.inv_stock_item_id is not distinct from l.inv_stock_item_id
    ) x
    where l.company=p_company and l.voucher_date=p_day
      and ((l.voucher_type in ('Stock Journal - Stock Adjustement','Purchase Return')
            and l.classification_status='UNCLASSIFIED')
        or ((l.tally_item_name,l.uom_orig) in (('Lokamayahara Kasthuri (Gulika)','Box'),('Kora - Thick','Mtr'))
            and l.inv_stock_item_id is not null and l.norm_status<>'OK'
            and l.movement_class not in ('production_stub','order_no_stock_effect')))
  ), audited as (
    insert into public.inv_movement_derivation_receipt
      (company,voucher_date,voucher_guid,line_key,line_hash,correction,before_fields,after_fields)
    select company,voucher_date,voucher_guid,line_key,line_hash,'confirmed-adjustment-return-and-uom-v1',before_fields,after_fields
    from candidates where before_fields is distinct from after_fields
    on conflict do nothing
    returning company,voucher_date,voucher_guid,line_key
  ), changed as (
    update public.inv_movement_line l
    set qty_norm_signed=c.qty_norm_signed,uom_norm_id=c.uom_norm_id,uom_factor=c.uom_factor,norm_status=c.norm_status,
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
revoke all on function public.inv_movement_replay_confirmed_approval_b(text,date) from public, anon, authenticated;
grant execute on function public.inv_movement_replay_confirmed_approval_b(text,date) to service_role;
