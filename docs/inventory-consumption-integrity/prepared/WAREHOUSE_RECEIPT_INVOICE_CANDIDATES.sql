-- Read-only candidate inventory. Tracking references are evidence for review.
-- These rows do not post stock, allocate quantities, or change financial purchase data.
with source_lines as materialized (
  select l.company,l.fy_start_date,l.voucher_date,l.voucher_guid,l.line_key,l.line_hash,
         l.voucher_number,l.inv_stock_item_id,l.uom_norm_id,l.qty_norm_signed,l.amount,
         nullif(trim(l.tracking_no),'') tracking_ref,l.godown,l.movement_class
  from public.inv_movement_line l
  where l.direction='IN' and l.norm_status='OK' and l.qty_norm_signed>0
    and (l.voucher_type='Receipt Note - WH' or l.movement_class='purchase')
), receipts as (
  select * from source_lines where movement_class='receipt_note'
), invoices as (
  select * from source_lines where movement_class='purchase'
), candidates as (
  select r.company,r.fy_start_date,r.inv_stock_item_id,r.uom_norm_id,r.tracking_ref,
         r.voucher_number receipt_number,r.voucher_date receipt_date,
         r.voucher_guid receipt_guid,r.line_key receipt_line_key,r.line_hash receipt_hash,
         i.voucher_number invoice_number,i.voucher_date invoice_date,
         i.voucher_guid invoice_guid,i.line_key invoice_line_key,i.line_hash invoice_hash,
         r.qty_norm_signed receipt_qty,i.qty_norm_signed invoice_qty,
         i.amount source_invoice_amount,i.qty_norm_signed-r.qty_norm_signed candidate_delta,
         r.godown is not distinct from i.godown same_location,
         count(*) over (partition by r.company,r.voucher_guid,r.line_key) invoice_candidates,
         count(*) over (partition by i.company,i.voucher_guid,i.line_key) receipt_candidates
  from receipts r join invoices i
    on (i.company,i.fy_start_date,i.inv_stock_item_id,i.uom_norm_id,i.tracking_ref)
     = (r.company,r.fy_start_date,r.inv_stock_item_id,r.uom_norm_id,r.tracking_ref)
    and i.voucher_date>=r.voucher_date
    and lower(r.tracking_ref) not in ('not applicable','none')
)
select *,
       case when greatest(invoice_candidates,receipt_candidates)>1 then 'MULTIPLE_CANDIDATES'
            when not same_location then 'LOCATION_REVIEW'
            when receipt_qty<>invoice_qty then 'QUANTITY_AND_COUNTERPART_REVIEW'
            else 'COUNTERPART_REVIEW' end review_status
from candidates
order by company,receipt_date,receipt_guid,receipt_line_key,invoice_date,invoice_guid,invoice_line_key;
