-- Read-only. Pairs external-custody dispatches (Material Out, class transfer_custody, godown 'Haridev, Moovattupuzha')
-- with the Wastage vouchers that release the same item and exact quantity from that custody godown.
-- Link key = item + external godown + exact quantity + date order (not date proximity or an assumed yield).
with disp as (
  select company, voucher_date, voucher_number mo_no, inv_stock_item_id item_id, tally_item_name item, qty_orig qty, uom_orig uom
  from public.inv_movement_line
  where movement_class = 'transfer_custody' and direction = 'IN' and godown ilike '%haridev%'),
rel as (
  select company, voucher_date, voucher_number w_no, inv_stock_item_id item_id, qty_orig out_qty
  from public.inv_movement_line
  where voucher_type = 'Wastage' and direction = 'OUT' and godown ilike '%haridev%'),
rcpt as (
  select company, voucher_date, voucher_number w_no, inv_stock_item_id item_id, sum(qty_orig) in_qty
  from public.inv_movement_line
  where voucher_type = 'Wastage' and direction = 'IN'
  group by 1,2,3,4)
select d.item, d.voucher_date dispatched, d.mo_no, d.qty dispatched_qty,
       r.voucher_date released, r.w_no, r.out_qty, c.in_qty processed_output,
       round(100*c.in_qty/nullif(d.qty,0),1) output_pct, d.qty - c.in_qty mass_reduction
from disp d
left join rel r on r.item_id = d.item_id and r.out_qty = d.qty and r.voucher_date >= d.voucher_date
left join rcpt c on c.company = r.company and c.voucher_date = r.voucher_date and c.w_no = r.w_no and c.item_id = r.item_id
order by d.voucher_date;
