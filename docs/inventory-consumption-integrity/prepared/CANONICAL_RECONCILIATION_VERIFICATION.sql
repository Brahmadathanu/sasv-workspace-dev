-- Read-only reconciliation controls against the live canonical projections.
select return_status,count(*) lines
from public.v_inv_movement_return_projection
group by 1 order by 1;

select g.reconciliation_status,
       count(*) settlements,
       count(*) filter (where p.physical=g.receipt_qty and p.financial=g.financial_purchase_qty) validated
from public.v_inv_warehouse_receipt_invoice_group_state g
cross join lateral (
  select sum(physical_line_qty) physical,sum(financial_purchase_qty) financial
  from public.v_inv_warehouse_receipt_invoice_line_state l where l.reconciliation_group_id=g.id
) p
where g.reconciliation_status='EXACT_SETTLEMENT'
group by 1;

-- Physical equation by registered company, material and canonical unit.
-- Use a verified opening quantity at the position immediately before p.from_date.
-- A NULL net movement indicates relevant unresolved physical posting.
with p(company,stock_item_id,from_date,to_date) as (
  values ('SASV 2026-2027',1762::bigint,date '2026-04-01',date '2026-05-31')
)
select l.company,l.inv_stock_item_id,l.uom_norm_id,
       count(*) filter(where l.physical_withheld) withheld_physical_lines,
       case when not bool_or(l.physical_withheld) then sum(l.physical_qty) end net_physical_movement,
       sum(l.financial_purchase_qty) net_financial_purchase_quantity,
       sum(l.source_financial_amount) source_financial_amount
from p join public.v_inv_movement_stock_posting l
  on l.company=p.company and l.inv_stock_item_id=p.stock_item_id
 and l.voucher_date between p.from_date and p.to_date
group by 1,2,3;
