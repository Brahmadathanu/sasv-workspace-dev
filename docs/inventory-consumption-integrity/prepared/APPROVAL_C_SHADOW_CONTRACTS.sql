-- Candidate contracts for Approval C shadow runs. Existing readers are not reassigned.
create view public.v_inv_consumption_month_shadow with (security_invoker=true) as
select m.inv_stock_item_id,
       case i.category_code when 'RM' then 'rm' when 'PM' then 'plm'
            when 'IND' then case when i.group_code='fuel' then 'fuel' else 'consumable' end end as source_kind,
       m.month_start as month_start_date,to_char(m.month_start,'YYYY-MM') as month_label,
       case when m.month_valid then case when i.category_code in ('RM','PM') then m.consumed_qty else 0 end end as rm_pm_issue_qty,
       case when m.month_valid then case when i.category_code='IND' then m.consumed_qty else 0 end end as consumable_out_qty,
       case when m.month_valid then m.consumed_qty end as total_consumed_qty,
       m.month_status, m.month_valid
from public.v_inv_consumption_month_v2 m
join public.v_inv_stock_item_with_class i on i.stock_item_id=m.inv_stock_item_id
where i.category_code in ('RM','PM','IND');

-- Candidate MOS awaiting independent validation of snapshot units in the consumer's stock scope.
create view public.v_inv_consumption_mos_shadow with (security_invoker=true) as
select r.inv_stock_item_id stock_item_id,s.qty_value stock_qty,
       r.replenishment_avg_3m avg_monthly_3m,r.replenishment_avg_6m avg_monthly_6m,
       r.replenishment_avg_12m avg_monthly_12m,
       case when r.rate_authoritative_6m and r.replenishment_avg_6m>0
            then s.qty_value / r.replenishment_avg_6m end candidate_mos_months,
       s.inv_stock_item_id is null missing_stock_record,r.window_status_6m consumption_status,
       r.rate_authoritative_6m,r.verified_zero_6m,r.data_fresh
from public.v_inv_consumption_rate_v2 r
join public.inv_stock_item i on i.id=r.inv_stock_item_id and i.active
left join public.v_stock_current_by_item s on s.inv_stock_item_id=r.inv_stock_item_id;
revoke all on public.v_inv_consumption_month_shadow,public.v_inv_consumption_mos_shadow from public,anon,authenticated;
grant select on public.v_inv_consumption_month_shadow,public.v_inv_consumption_mos_shadow to service_role;
