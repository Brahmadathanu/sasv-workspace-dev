-- Read-only export. Substitute only the checked fiscal company label, and run
-- locally against the Stock Summary after retrieving these canonical aggregates.
with opened as materialized (
  /* OPENING_INPUT */
), eligible as materialized (
  select o.*,i.default_uom_id
  from opened o join public.inv_stock_item i on i.id=o.item_id
  where opening_status='OPENING_EVIDENCE_READY' and o.company=/* COMPANY */
), bounds as (
  select min(opening_as_of) opening_as_of,max(report_cutoff) report_cutoff from eligible
), coverage as (
  select count(d.extract_date)=b.report_cutoff-b.opening_as_of+1 complete
  from bounds b left join public.inv_movement_extract_batch d
  on d.company=/* COMPANY */ and d.status='COMPLETE'
    and d.extract_date between b.opening_as_of and b.report_cutoff group by b.report_cutoff,b.opening_as_of
), posted as materialized (
  select p.inv_stock_item_id item_id,
    sum(p.physical_qty) filter(where p.physical_qty>0 and p.uom_norm_id=e.default_uom_id) inward,
    -sum(p.physical_qty) filter(where p.physical_qty<0 and p.uom_norm_id=e.default_uom_id) outward,
    count(*) filter(where p.physical_withheld or
      (p.physical_qty is not null and p.uom_norm_id is distinct from e.default_uom_id)) held
  from public.v_inv_movement_stock_posting p join eligible e
    on p.inv_stock_item_id=e.item_id and p.company=e.company
  where p.voucher_date between e.opening_as_of and e.report_cutoff group by 1
), unmapped as (
  select p.tally_item_name,count(*) held
  from public.v_inv_movement_stock_posting p cross join bounds b
  where p.company=/* COMPANY */ and p.inv_stock_item_id is null
    and (p.physical_withheld or p.physical_qty is not null)
    and p.voucher_date between b.opening_as_of and b.report_cutoff group by 1
)
select e.summary_sha256 hash,e.company,e.report_cutoff,c.complete,
  jsonb_agg(jsonb_build_array(e.summary_row,e.item_id,e.source_opening::text,
    coalesce(p.inward,0)::text,coalesce(p.outward,0)::text,
    coalesce(p.held,0)+coalesce(u.held,0)) order by e.summary_row) rows
from eligible e cross join coverage c left join posted p using(item_id)
left join unmapped u on u.tally_item_name=e.item_name group by 1,2,3,4;
