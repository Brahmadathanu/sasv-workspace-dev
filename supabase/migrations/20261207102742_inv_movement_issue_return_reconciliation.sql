set local lock_timeout='2s';

create table public.inv_movement_issue_return_link (
  company text not null references public.inv_movement_company(company),
  return_guid text not null,
  return_line_key text not null,
  return_date date not null,
  return_hash text not null,
  issue_guid text not null,
  issue_line_key text not null,
  issue_date date not null,
  issue_hash text not null,
  evidence text not null check (length(trim(evidence))>0),
  reviewed_at timestamptz not null default now(),
  primary key(company,return_guid,return_line_key),
  check(issue_date<=return_date),
  check((issue_guid,issue_line_key)<>(return_guid,return_line_key))
);

create index inv_movement_issue_return_link_issue_idx
on public.inv_movement_issue_return_link(company,issue_guid,issue_line_key);
alter table public.inv_movement_issue_return_link enable row level security;
revoke all on public.inv_movement_issue_return_link from public,anon,authenticated;
grant select,insert,update,delete on public.inv_movement_issue_return_link to service_role;

create view public.v_inv_movement_issue_return_state with (security_invoker=true) as
with reviewed as (
  select a.company,a.return_guid,a.return_line_key,a.issue_guid,a.issue_line_key,
         r.id return_id,r.inv_stock_item_id,r.uom_norm_id,r.qty_norm_signed return_qty,
         i.qty_norm_signed issue_signed_qty,
         coalesce(r.id is not null and i.id is not null
           and r.inv_stock_item_id=i.inv_stock_item_id and r.uom_norm_id=i.uom_norm_id
           and r.norm_status='OK' and i.norm_status='OK' and r.direction='IN' and i.direction='OUT'
           and r.qty_norm_signed>0 and i.qty_norm_signed<0 and i.consumption_sign=1 and i.replenishment_sign=1
           and (r.movement_class='issue_return' or
                (r.classification_status='UNCLASSIFIED' and r.voucher_shape='IN_ONLY'
                 and r.voucher_type in ('Stock Journal : RMS','Production Return','Material In'))),false) source_valid
  from public.inv_movement_issue_return_link a
  left join public.inv_movement_line r
    on (r.company,r.voucher_guid,r.line_key,r.voucher_date,r.line_hash)
      =(a.company,a.return_guid,a.return_line_key,a.return_date,a.return_hash)
  left join public.inv_movement_line i
    on (i.company,i.voucher_guid,i.line_key,i.voucher_date,i.line_hash)
      =(a.company,a.issue_guid,a.issue_line_key,a.issue_date,a.issue_hash)
), capped as (
  select r.*,sum(return_qty) filter(where source_valid)
    over(partition by company,issue_guid,issue_line_key) total_reviewed
  from reviewed r
)
select company,return_guid,return_line_key,issue_guid,issue_line_key,return_id,
       inv_stock_item_id,uom_norm_id,return_qty,-issue_signed_qty issue_qty,total_reviewed,
       case when not source_valid then 'SOURCE_REVIEW'
            when total_reviewed>-issue_signed_qty then 'OVER_ISSUE_QUANTITY'
            else 'VERIFIED_RETURN' end return_status
from capped;

revoke all on public.v_inv_movement_issue_return_state from public,anon,authenticated;
grant select on public.v_inv_movement_issue_return_state to service_role;

-- Only reviewed, unique, current source lines contribute reversals. All other
-- candidate returns stay visible without silently lowering demand.
create view public.v_inv_movement_return_projection with (security_invoker=true) as
select l.id,l.company,l.voucher_guid,l.line_key,l.voucher_date,
       coalesce(s.return_status,'MISSING_ORIGINAL_ISSUE') return_status,
       case when s.return_status='VERIFIED_RETURN' then -l.qty_norm_signed end consumption_delta,
       case when s.return_status='VERIFIED_RETURN' then l.qty_norm_signed end physical_return_qty
from public.inv_movement_line l
left join public.v_inv_movement_issue_return_state s
  on (s.company,s.return_guid,s.return_line_key)=(l.company,l.voucher_guid,l.line_key)
where l.movement_class='issue_return' or s.return_guid is not null;

revoke all on public.v_inv_movement_return_projection from public,anon,authenticated;
grant select on public.v_inv_movement_return_projection to service_role;

-- Filling cancellation explicitly names PM issue 146 and the original date.
-- Match the three items uniquely and bind the allocation to both source hashes.
with candidates as (
  select r.company,r.voucher_guid return_guid,r.line_key return_line_key,r.voucher_date return_date,
         r.line_hash return_hash,i.voucher_guid issue_guid,i.line_key issue_line_key,
         i.voucher_date issue_date,i.line_hash issue_hash,
         count(*) over(partition by r.company,r.voucher_guid,r.line_key) candidate_count
  from public.inv_movement_line r
  join public.inv_movement_line i on i.company=r.company and i.inv_stock_item_id=r.inv_stock_item_id
    and i.uom_norm_id=r.uom_norm_id and i.godown=r.godown and i.qty_norm_signed=-r.qty_norm_signed
  where r.company='SASV 2026-2027' and r.rule_id=44 and r.voucher_date=date '2026-05-18' and r.voucher_number='25'
    and i.voucher_type='PM - Issue' and i.voucher_date=date '2026-05-11' and i.voucher_number='146'
    and i.consumption_sign=1 and i.replenishment_sign=1
)
insert into public.inv_movement_issue_return_link
  (company,return_guid,return_line_key,return_date,return_hash,issue_guid,issue_line_key,issue_date,issue_hash,evidence)
select company,return_guid,return_line_key,return_date,return_hash,issue_guid,issue_line_key,issue_date,issue_hash,
       'RMS 25 filling cancellation references PM issue 146 on 11 May and reference 8473. Exact item, unit, location and quantity.'
from candidates where candidate_count=1;

-- Apply the governed reversal to the canonical demand shadow only.
create or replace view public.v_inv_consumption_month_v2 with (security_invoker = true) as
with agg as (
  select l.company, l.inv_stock_item_id as item_id, date_trunc('month', l.voucher_date)::date as month_start,
    coalesce(sum(case when r.id is not null then r.consumption_delta else l.consumption_sign * abs(l.qty_norm_signed) end) filter (where l.norm_status = 'OK'), 0) as consumed_qty,
    coalesce(sum(l.wastage_sign       * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as wastage_qty,
    coalesce(sum(case when r.id is not null then r.consumption_delta else l.replenishment_sign * abs(l.qty_norm_signed) end) filter (where l.norm_status = 'OK'), 0) as replenishment_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_positive' and l.norm_status = 'OK'), 0) as adjustment_positive_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_negative' and l.norm_status = 'OK'), 0) as adjustment_negative_qty,
    count(*) filter (where case when r.id is not null then r.return_status <> 'VERIFIED_RETURN' else l.classification_status = 'UNCLASSIFIED' end) as unclassified_lines,
    count(*) filter (where l.norm_status <> 'OK' and l.movement_class not in ('production_stub','order_no_stock_effect')) as unnormalised_lines,
    count(*) filter (where l.norm_status <> 'OK' and (l.consumption_sign <> 0 or l.replenishment_sign <> 0)) as consumption_uom_issues
  from public.inv_movement_line l
  left join public.v_inv_movement_return_projection r on r.id=l.id
  where l.inv_stock_item_id is not null group by 1,2,3),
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
