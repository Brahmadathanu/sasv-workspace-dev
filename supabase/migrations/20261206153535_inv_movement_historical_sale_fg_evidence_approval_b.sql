set local lock_timeout = '2s';

-- Explicit voucher-location or paired movement evidence, or a same-company posted sale.
-- Every disposition requires a unique SKU and excludes material identity conflicts.
-- The result is applied at read time, preserving voucher lines and source receipts.
create or replace view public.v_inv_movement_fg_disposition with (security_invoker=true) as
with pairs as materialized (
  select company,voucher_guid,tally_item_name,uom_orig,qty_orig
  from public.inv_movement_line
  where inv_stock_item_id is null and voucher_type in ('Material In','Material Out')
    and voucher_shape='BOTH' and qty_orig>0
    and godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition|FG Production Return|Santhigiri Fest Stall($| - (Flower Show|Amusement Park)$))'
  group by 1,2,3,4,5
  having count(*)=2 and count(distinct direction)=2 and count(distinct godown)=2
), eligible as materialized (
  select l.*,
    case
      when (l.voucher_type,l.direction) in (('POS','OUT'),('Receipt Note : Kkd','IN'),('Receipt Note : Tvm','IN'))
        then 'SALE_CORROBORATED'
      when l.voucher_type='Receipt Note Production' and l.direction='IN' and l.voucher_shape='IN_ONLY'
         and l.godown ~* '^FG Production Return' then 'FG_RETURN_LOCATION'
      when l.voucher_type='Production Return' and l.direction='OUT' and l.voucher_shape='OUT_ONLY'
         and l.godown ~* '^(Head Office Depot|Kozhikode Depot|FG Production Return)' then 'FG_RETURN_LOCATION'
      when l.voucher_type in ('Stock Journal : Tvm','Stock Journal : Kkd')
         and l.entry_mode='Use for Stock Journal'
         and l.godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition)' then 'DEPOT_JOURNAL'
      when l.voucher_type in ('Material In','Material Out') and l.voucher_shape='BOTH'
         and l.godown ~* '^(Head Office Depot|Kozhikode Depot|Exhibition|FG Production Return|Santhigiri Fest Stall($| - (Flower Show|Amusement Park)$))'
         and p.company is not null then 'PAIRED_DEPOT_MOVEMENT'
      when (l.voucher_type,l.direction) in (('Purchase','IN'),('Purchase Return','OUT'))
         and l.entry_mode='Item Invoice'
         and l.godown ~* '^(Head Office Depot|Kozhikode Depot)'
         and exists(select 1 from public.tally_purchases_vreg_snapshot p where p.voucher_date=l.voucher_date
           and p.tally_item_name=l.tally_item_name and p.godown_label=l.godown) then 'SALE_CORROBORATED'
    end evidence
  from public.inv_movement_line l
  left join pairs p on (p.company,p.voucher_guid,p.tally_item_name,p.uom_orig,p.qty_orig)
                       =(l.company,l.voucher_guid,l.tally_item_name,l.uom_orig,l.qty_orig)
  where l.inv_stock_item_id is null and l.uom_orig is not null
    and l.voucher_type in ('POS','Receipt Note : Kkd','Receipt Note : Tvm','Receipt Note Production','Production Return',
                       'Stock Journal : Tvm','Stock Journal : Kkd','Material In','Material Out','Purchase','Purchase Return')
    and l.movement_class not in ('production_stub','order_no_stock_effect')
), contexts as materialized (
  select company,tally_item_name,voucher_type,direction,uom_orig,evidence,
         min(voucher_date) first_voucher_date,max(voucher_date) last_voucher_date,count(*) lines,
         count(*) filter (where consumption_sign<>0 or replenishment_sign<>0 or classification_status='UNCLASSIFIED') demand_gate_lines,
         date_trunc('month',voucher_date)::date month_start
  from eligible where evidence is not null
  group by 1,2,3,4,5,6,date_trunc('month',voucher_date)::date
), sku as materialized (
  select public.normalise_alias_key(s.alias_text) name_key,(array_agg(distinct s.sku_id))[1] sku_id
  from public.sku_aliases s
  group by 1 having count(distinct s.sku_id)=1
), sku_keys as materialized (
  select distinct public.normalise_alias_key(a.alias_text) name_key from public.sku_aliases a
), material_names as materialized (
  select public.normalise_alias_key(i.name) name_key from public.inv_stock_item i
  union
  select a.alias_key from public.inv_stock_item_alias a where a.source_system='tally'
  union
  select public.normalise_alias_key(l.tally_item_name) from public.inv_movement_line l
  where l.consumption_sign<>0 or l.voucher_type in ('Wastage','Stock Journal : RMS','Receipt Note - WH')
), sales as materialized (
  select e.company,e.tally_item_name,e.uom_orig,min(e.voucher_date) first_posted_sale,max(e.voucher_date) last_posted_sale
  from public.inv_movement_unmapped_evidence e
  where e.movement_class='sales' and e.direction='OUT'
  group by 1,2,3
), historical_names as materialized (
  -- Sales verified independently by the legacy sales projection and exact source vouchers.
  select e.company,e.tally_item_name,e.uom_orig
  from public.inv_movement_unmapped_evidence e
  join public.tally_sales_vreg_snapshot l
    on l.voucher_date=e.voucher_date and l.tally_item_name=e.tally_item_name
  where e.movement_class='sales' and e.direction='OUT' and abs(l.act_qty_value)>0
  group by 1,2,3
  having count(distinct e.voucher_date)>=2
)
select c.company,c.tally_item_name,c.voucher_type,c.direction,c.uom_orig,
       c.first_voucher_date,c.last_voucher_date,c.lines,s.sku_id,x.first_posted_sale,x.last_posted_sale,
       'FINISHED_GOODS_OUT_OF_SCOPE'::text disposition,c.month_start,case when s.sku_id is null then c.evidence||'_HISTORICAL_SALES' else c.evidence end evidence,c.demand_gate_lines
from contexts c
left join sku s on s.name_key=public.normalise_alias_key(c.tally_item_name)
left join sales x on (x.company,x.tally_item_name,x.uom_orig)=(c.company,c.tally_item_name,c.uom_orig)
left join historical_names h on (h.company,h.tally_item_name,h.uom_orig)=(c.company,c.tally_item_name,c.uom_orig)
where not exists (select 1 from material_names m where m.name_key=public.normalise_alias_key(c.tally_item_name))
  and (s.sku_id is not null or (h.company is not null and not exists (
    select 1 from sku_keys k where k.name_key=public.normalise_alias_key(c.tally_item_name)
  )))
  and (c.evidence<>'SALE_CORROBORATED' or x.company is not null);

revoke all on public.v_inv_movement_fg_disposition from public, anon, authenticated;
grant select on public.v_inv_movement_fg_disposition to service_role;


