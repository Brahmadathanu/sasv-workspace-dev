-- PREPARED, NOT APPLIED. Receipt 35 (policy accepted in principle by the owner 2026-12-09; apply needs a separate go).
-- Book-stock accounting only (not independent physical certification). Writes ONLY through the reviewed tables
-- public.inv_warehouse_receipt_invoice_group / _member (basis 'invoice_only'; mechanism tested in WAREHOUSE_RECEIPT_INVOICE_TEST.sql).
--
-- A purchase line qualifies for recorded book-stock inward only when ALL hold, evaluated per line and per period:
--  1. actual inventory allocation: the line is a canonical stock line with a godown;
--  2. supported positive signed quantity: direction IN, norm_status OK, qty_norm_signed > 0;
--  3. valid normalised UOM and a mapped stock item;
--  4. not financial-only: purchase movement class on a stock line (financial-only postings never create stock lines);
--  5. no tracking reference on the line, and no unresolved tracking relationship: the same item has no ungrouped tracked
--     purchase line in the same company (those need document-level review);
--  6. no duplicate receipt: the item has no Receipt Note - WH line dated on or before the invoice date, in any company.
--     This is transaction-period-specific: a receipt-note workflow adopted LATER never invalidates earlier invoice
--     movements; an invoice dated after the item's first receipt note is left to the existing exact receipt/invoice pairing;
--  7. not already grouped (idempotent) and no existing correction.
-- Absence of receipt notes alone is NOT sufficient. Rollback: delete groups whose evidence starts with 'INVOICE_ONLY_BOOK_RULE'.

begin;

create temp table _inv_only_lines on commit drop as
with first_receipt as (
  select inv_stock_item_id, min(voucher_date) r0
  from public.inv_movement_line
  where voucher_type = 'Receipt Note - WH' and movement_class = 'receipt_note' and inv_stock_item_id is not null
  group by 1
), ungrouped as (
  select l.* from public.inv_movement_line l
  left join public.inv_warehouse_receipt_invoice_member m using (company, voucher_guid, line_key)
  where l.movement_class = 'purchase' and m.group_id is null
), unresolved_tracking as (
  select distinct company, inv_stock_item_id from ungrouped where nullif(btrim(tracking_no), '') is not null
)
select u.company, u.inv_stock_item_id, u.uom_norm_id, u.voucher_guid, u.line_key, u.voucher_date, u.line_hash
from ungrouped u
left join first_receipt f using (inv_stock_item_id)
left join unresolved_tracking t on (t.company, t.inv_stock_item_id) = (u.company, u.inv_stock_item_id)
where u.inv_stock_item_id is not null
  and u.uom_norm_id is not null
  and u.norm_status = 'OK' and u.direction = 'IN' and u.qty_norm_signed > 0
  and nullif(btrim(u.godown), '') is not null
  and nullif(btrim(u.tracking_no), '') is null
  and t.inv_stock_item_id is null
  and (f.r0 is null or u.voucher_date < f.r0);

with grp as (
  insert into public.inv_warehouse_receipt_invoice_group (company, inv_stock_item_id, uom_id, basis, evidence)
  select distinct company, inv_stock_item_id, uom_norm_id, 'invoice_only',
         'INVOICE_ONLY_BOOK_RULE 2026-12-09: inventory-bearing purchase lines with godown, positive quantity, resolved unit, '
         || 'no tracking, dated before any receipt note for the item; book-stock inward only'
  from _inv_only_lines
  returning id, company, inv_stock_item_id, uom_id
)
insert into public.inv_warehouse_receipt_invoice_member (group_id, company, voucher_guid, line_key, voucher_date, line_hash, line_role)
select g.id, s.company, s.voucher_guid, s.line_key, s.voucher_date, s.line_hash, 'invoice'
from grp g
join _inv_only_lines s on (s.company, s.inv_stock_item_id, s.uom_norm_id) = (g.company, g.inv_stock_item_id, g.uom_id);

-- Verification before commit: every new group must read INVOICE_ONLY, with no stale member:
-- select reconciliation_status, count(*) from public.v_inv_warehouse_receipt_invoice_group_state
--  where evidence like 'INVOICE_ONLY_BOOK_RULE%' group by 1;

commit;
