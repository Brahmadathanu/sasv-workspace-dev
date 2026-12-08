set local lock_timeout = '2s';
-- Require an independently recorded successful extraction of the current batch.
-- Reprocessing derived fields cannot advance reporting coverage.
create view public.v_inv_movement_receipted_day with (security_invoker = true) as
select b.company, b.extract_date, b.last_success_at, b.last_attempt_at, b.last_attempt_status
from public.inv_movement_extract_batch b
where b.status = 'COMPLETE' and exists (
  select 1 from public.inv_movement_receipt r
  where r.company = b.company and r.vreg_date = b.extract_date
    and r.run_key = b.run_key and r.source_hash = b.source_hash
    and r.parser_version = b.parser_version and r.action = 'upsert' and r.outcome = 'SUCCESS'
);
revoke all on public.v_inv_movement_receipted_day from public, anon, authenticated;
grant select on public.v_inv_movement_receipted_day to service_role;

create or replace view public.v_inv_movement_month_coverage with (security_invoker = true) as
with months as (
  select g::date as month_start from generate_series((select min(fy_from) from public.inv_movement_company where active),
                                                     date_trunc('month', (now() at time zone 'Asia/Kolkata')::date), interval '1 month') g),
exp as (
  select m.month_start, c.company,
         (least((m.month_start + interval '1 month - 1 day')::date, (now() at time zone 'Asia/Kolkata')::date - 1) - m.month_start + 1) as days_expected,
         (m.month_start + interval '1 month') <= (now() at time zone 'Asia/Kolkata')::date as is_elapsed
  from months m left join public.inv_movement_company c on c.active and m.month_start between c.fy_from and c.fy_to)
select e.month_start, e.company as expected_company, greatest(e.days_expected, 0) as days_expected, e.is_elapsed,
       coalesce(cv.n, 0) as covered_days,
       (e.company is not null and e.days_expected > 0 and coalesce(cv.n, 0) = e.days_expected) as extraction_complete
from exp e
left join lateral (select count(*) n from public.v_inv_movement_receipted_day b
                   where b.company = e.company
                     and b.extract_date >= e.month_start and b.extract_date < e.month_start + e.days_expected) cv on true;

create or replace view public.v_inv_consumption_month_v2 with (security_invoker = true) as
with agg as (
  select l.company, l.inv_stock_item_id as item_id, date_trunc('month', l.voucher_date)::date as month_start,
    coalesce(sum(l.consumption_sign   * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as consumed_qty,
    coalesce(sum(l.wastage_sign       * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as wastage_qty,
    coalesce(sum(l.replenishment_sign * abs(l.qty_norm_signed)) filter (where l.norm_status = 'OK'), 0) as replenishment_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_positive' and l.norm_status = 'OK'), 0) as adjustment_positive_qty,
    coalesce(sum(abs(l.qty_norm_signed)) filter (where l.movement_class = 'adjustment_negative' and l.norm_status = 'OK'), 0) as adjustment_negative_qty,
    count(*) filter (where l.classification_status = 'UNCLASSIFIED') as unclassified_lines,
    count(*) filter (where l.norm_status <> 'OK' and l.movement_class not in ('production_stub','order_no_stock_effect')) as unnormalised_lines
  from public.inv_movement_line l where l.inv_stock_item_id is not null group by 1,2,3),
gm as (select company, date_trunc('month', voucher_date)::date as month_start, count(*) as unmapped_relevant_lines
       from public.inv_movement_line where inv_stock_item_id is null and movement_class not in ('production_stub','order_no_stock_effect') group by 1,2)
select i.id as inv_stock_item_id, mc.month_start, mc.expected_company, mc.is_elapsed, mc.extraction_complete,
       coalesce(a.consumed_qty,0) as consumed_qty, coalesce(a.wastage_qty,0) as wastage_qty,
       coalesce(a.replenishment_qty,0) as replenishment_qty,
       coalesce(a.adjustment_positive_qty,0) as adjustment_positive_qty, coalesce(a.adjustment_negative_qty,0) as adjustment_negative_qty,
       coalesce(a.unclassified_lines,0) as unclassified_lines, coalesce(a.unnormalised_lines,0) as unnormalised_lines,
       coalesce(g.unmapped_relevant_lines,0) as month_unmapped_relevant_lines,
       (mc.is_elapsed and mc.extraction_complete and coalesce(g.unmapped_relevant_lines,0) = 0 and coalesce(a.unclassified_lines,0) = 0 and coalesce(a.unnormalised_lines,0) = 0) as month_valid,
       case
         when not mc.is_elapsed then 'MONTH_IN_PROGRESS'
         when not mc.extraction_complete then 'INCOMPLETE_EXTRACTION'
         when coalesce(g.unmapped_relevant_lines,0) > 0 then 'UNRESOLVED_IDENTITIES'
         when coalesce(a.unclassified_lines,0) > 0 then 'CLASSIFICATION_INCOMPLETE'
         when coalesce(a.unnormalised_lines,0) > 0 then 'UOM_INCOMPLETE'
         when coalesce(a.consumed_qty,0) = 0 then 'VERIFIED_ZERO'
         else 'VALID'
       end as month_status
from public.inv_stock_item i
cross join public.v_inv_movement_month_coverage mc
left join agg a on a.company = mc.expected_company and a.item_id = i.id and a.month_start = mc.month_start
left join gm g on g.company = mc.expected_company and g.month_start = mc.month_start
where exists (select 1 from public.inv_stock_item_class_map cm join public.inv_class_category c on c.id = cm.category_id
              where cm.stock_item_id = i.id and c.code in ('RM','PM','IND'));

create or replace view public.v_inv_consumption_rate_v2 with (security_invoker = true) as
with clock as (
  select (now() at time zone 'Asia/Kolkata')::date as today
), anchor as (
  select (date_trunc('month', today) - interval '1 month')::date as m from clock
), expected as (
  select today - offset_days as reporting_date
  from clock cross join generate_series(1, 8) offset_days
), fresh as (
  select count(*) = 8 and count(b.extract_date) = 8
         and coalesce(bool_and(b.last_attempt_status = 'SUCCESS'),false) as data_fresh,
         max(b.last_success_at) as last_success_at,
         max(b.last_attempt_at) as last_attempt_at
  from expected e
  left join public.inv_movement_company c
    on c.active and e.reporting_date between c.fy_from and c.fy_to
  left join public.v_inv_movement_receipted_day b
    on b.company = c.company and b.extract_date = e.reporting_date
),
w as (
  select v.inv_stock_item_id,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months')  as n3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and v.month_valid) as v3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and not v.extraction_complete) as x3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and v.unclassified_lines > 0) as c3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months' and v.month_unmapped_relevant_lines > 0) as i3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '3 months'  and v.unnormalised_lines > 0) as u3,
    avg(v.replenishment_qty) filter (where v.month_start > (select m from anchor) - interval '3 months')  as a3,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months')  as n6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and v.month_valid) as v6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and not v.extraction_complete) as x6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and v.unclassified_lines > 0) as c6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months' and v.month_unmapped_relevant_lines > 0) as i6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '6 months'  and v.unnormalised_lines > 0) as u6,
    avg(v.replenishment_qty) filter (where v.month_start > (select m from anchor) - interval '6 months')  as a6,
    avg(v.consumed_qty)      filter (where v.month_start > (select m from anchor) - interval '6 months')  as o6,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months') as n12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and v.month_valid) as v12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and not v.extraction_complete) as x12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and v.unclassified_lines > 0) as c12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and v.month_unmapped_relevant_lines > 0) as i12,
    count(*) filter (where v.month_start > (select m from anchor) - interval '12 months' and v.unnormalised_lines > 0) as u12,
    avg(v.replenishment_qty) filter (where v.month_start > (select m from anchor) - interval '12 months') as a12
  from public.v_inv_consumption_month_v2 v where v.month_start <= (select m from anchor) group by 1)
select w.inv_stock_item_id, (select m from anchor) as anchor_month,
  case
    when w.n3 < 3 then 'INCOMPLETE_HISTORICAL_WINDOW'
    when w.x3 > 0 then 'INCOMPLETE_EXTRACTION'
    when w.i3 > 0 then 'UNRESOLVED_IDENTITIES'
    when w.c3 > 0 then 'CLASSIFICATION_INCOMPLETE'
    when w.u3 > 0 then 'UOM_INCOMPLETE'
    when not f.data_fresh then 'STALE_REPORTING_COVERAGE'
    when w.a3 = 0 then 'VERIFIED_ZERO'
    when w.v3 = 3 then 'VALID'
    else 'NO_DATA'
  end as window_status_3m,
  case
    when w.n6 < 6 then 'INCOMPLETE_HISTORICAL_WINDOW'
    when w.x6 > 0 then 'INCOMPLETE_EXTRACTION'
    when w.i6 > 0 then 'UNRESOLVED_IDENTITIES'
    when w.c6 > 0 then 'CLASSIFICATION_INCOMPLETE'
    when w.u6 > 0 then 'UOM_INCOMPLETE'
    when not f.data_fresh then 'STALE_REPORTING_COVERAGE'
    when w.a6 = 0 then 'VERIFIED_ZERO'
    when w.v6 = 6 then 'VALID'
    else 'NO_DATA'
  end as window_status_6m,
  case
    when w.n12 < 12 then 'INCOMPLETE_HISTORICAL_WINDOW'
    when w.x12 > 0 then 'INCOMPLETE_EXTRACTION'
    when w.i12 > 0 then 'UNRESOLVED_IDENTITIES'
    when w.c12 > 0 then 'CLASSIFICATION_INCOMPLETE'
    when w.u12 > 0 then 'UOM_INCOMPLETE'
    when not f.data_fresh then 'STALE_REPORTING_COVERAGE'
    when w.a12 = 0 then 'VERIFIED_ZERO'
    when w.v12 = 12 then 'VALID'
    else 'NO_DATA'
  end as window_status_12m,
  case when f.data_fresh and w.n3 = 3 and w.v3 = 3 then w.a3 end as replenishment_avg_3m,
  case when f.data_fresh and w.n6 = 6 and w.v6 = 6 then w.a6 end as replenishment_avg_6m,
  case when f.data_fresh and w.n12 = 12 and w.v12 = 12 then w.a12 end as replenishment_avg_12m,
  case when f.data_fresh and w.n6 = 6 and w.v6 = 6 then w.o6 end as operational_consumption_avg_6m,
  (f.data_fresh and w.n3 = 3 and w.v3 = 3 and w.a3 = 0) as verified_zero_3m,
  (f.data_fresh and w.n6 = 6 and w.v6 = 6 and w.a6 = 0) as verified_zero_6m,
  (f.data_fresh and w.n12 = 12 and w.v12 = 12 and w.a12 = 0) as verified_zero_12m,
  w.v3 as valid_months_3m, w.v6 as valid_months_6m, w.v12 as valid_months_12m,
  f.data_fresh, f.last_success_at, f.last_attempt_at,
  (f.data_fresh and w.n6 = 6 and w.v6 = 6) as rate_authoritative_6m
from w cross join fresh f;
