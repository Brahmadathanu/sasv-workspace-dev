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
)
select c.company,c.tally_item_name,c.voucher_type,c.direction,c.uom_orig,
       c.first_voucher_date,c.last_voucher_date,c.lines,s.sku_id,x.first_posted_sale,x.last_posted_sale,
       'FINISHED_GOODS_OUT_OF_SCOPE'::text disposition,c.month_start,c.evidence,c.demand_gate_lines
from contexts c
join sku s on s.name_key=public.normalise_alias_key(c.tally_item_name)
left join sales x on (x.company,x.tally_item_name,x.uom_orig)=(c.company,c.tally_item_name,c.uom_orig)
where not exists (select 1 from material_names m where m.name_key=s.name_key)
  and (c.evidence<>'SALE_CORROBORATED' or x.company is not null);

revoke all on public.v_inv_movement_fg_disposition from public, anon, authenticated;
grant select on public.v_inv_movement_fg_disposition to service_role;


-- Keep non-demand identities visible for stock reconciliation and gate uncertain or demand-bearing usage.
create or replace view public.v_inv_consumption_month_v2 with (security_invoker = true) as
with agg as (
  select l.company, l.inv_stock_item_id as item_id, date_trunc('month', l.voucher_date)::date as month_start,
    coalesce(sum(l.consumption_sign   * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as consumed_qty,
    coalesce(sum(l.wastage_sign       * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as wastage_qty,
    coalesce(sum(l.replenishment_sign * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as replenishment_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_positive' and l.norm_status = 'OK'), 0) as adjustment_positive_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_negative' and l.norm_status = 'OK'), 0) as adjustment_negative_qty,
    count(*) filter (where l.classification_status = 'UNCLASSIFIED') as unclassified_lines,
    count(*) filter (where l.norm_status <> 'OK' and l.movement_class not in ('production_stub','order_no_stock_effect')) as unnormalised_lines,
    count(*) filter (where l.norm_status <> 'OK' and (l.consumption_sign <> 0 or l.replenishment_sign <> 0)) as consumption_uom_issues
  from public.inv_movement_line l where l.inv_stock_item_id is not null group by 1,2,3),
-- Net counts at company/month grain to avoid a per-fact join against the register.
gm as (
  select company,month_start,sum(demand)::bigint unmapped_relevant_lines,
         (sum(all_relevant)-sum(demand))::bigint unmapped_non_demand_lines
  from (
    select l.company,date_trunc('month',l.voucher_date)::date month_start,
           count(*) all_relevant,
           count(*) filter(where l.consumption_sign<>0 or l.replenishment_sign<>0
                            or l.classification_status='UNCLASSIFIED') demand
    from public.inv_movement_line l
    where l.inv_stock_item_id is null and l.movement_class not in ('production_stub','order_no_stock_effect')
    group by 1,2
    union all
    select fg.company,fg.month_start,-sum(fg.lines)::bigint,-sum(fg.demand_gate_lines)::bigint
    from public.v_inv_movement_fg_disposition fg
    group by 1,2
  ) counts group by 1,2
)
select i.id as inv_stock_item_id, mc.month_start, mc.expected_company, mc.is_elapsed, mc.extraction_complete,
       coalesce(a.consumed_qty,0) as consumed_qty, coalesce(a.wastage_qty,0) as wastage_qty,
       coalesce(a.replenishment_qty,0) as replenishment_qty,
       coalesce(a.adjustment_positive_qty,0) as adjustment_positive_qty, coalesce(a.adjustment_negative_qty,0) as adjustment_negative_qty,
       coalesce(a.unclassified_lines,0) as unclassified_lines, coalesce(a.unnormalised_lines,0) as unnormalised_lines,
       coalesce(g.unmapped_relevant_lines,0) as month_unmapped_relevant_lines,
       (mc.is_elapsed and mc.extraction_complete and coalesce(g.unmapped_relevant_lines,0) = 0 and coalesce(a.unclassified_lines,0) = 0 and coalesce(a.consumption_uom_issues,0) = 0) as month_valid,
       case
         when not mc.is_elapsed then 'MONTH_IN_PROGRESS'
         when not mc.extraction_complete then 'INCOMPLETE_EXTRACTION'
         when coalesce(g.unmapped_relevant_lines,0) > 0 then 'UNRESOLVED_IDENTITIES'
         when coalesce(a.unclassified_lines,0) > 0 then 'CLASSIFICATION_INCOMPLETE'
         when coalesce(a.consumption_uom_issues,0) > 0 then 'UOM_INCOMPLETE'
         when coalesce(a.consumed_qty,0) = 0 then 'VERIFIED_ZERO'
         else 'VALID'
       end as month_status,
       coalesce(a.consumption_uom_issues,0) as consumption_unnormalised_lines,
       coalesce(g.unmapped_non_demand_lines,0) as month_unmapped_non_demand_lines
from public.inv_stock_item i
cross join public.v_inv_movement_month_coverage mc
left join agg a on a.company = mc.expected_company and a.item_id = i.id and a.month_start = mc.month_start
left join gm g on g.company = mc.expected_company and g.month_start = mc.month_start
where exists (select 1 from public.inv_stock_item_class_map cm join public.inv_class_category c on c.id = cm.category_id
              where cm.stock_item_id = i.id and c.code in ('RM','PM','IND'));


