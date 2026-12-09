-- PREPARED, NOT APPLIED. Receipt 35. Governed invoice-only allocations for items that have no receipt-note process.
-- Writes ONLY through the reviewed tables public.inv_warehouse_receipt_invoice_group / _member (basis 'invoice_only',
-- tested in WAREHOUSE_RECEIPT_INVOICE_TEST.sql). Requires owner approval of the evidence rule below before any run.
--
-- Evidence rule (all must hold per company + item + unit; derived from production data only, no workbook input):
--  1. every currently ungrouped 'purchase' line of that item in that company is a resolved, inward, positive line;
--  2. NO line of that item carries a tracking reference, and the item has NO Receipt Note - WH line in ANY company,
--     so no receipt exists that this invoice could duplicate and no tracked receipt/invoice relationship is skipped.
-- Not admitted: any item with a tracking reference (real relationships need document-level review), any item that has
-- receipt notes (duplicate risk), unresolved units, returns. The invoice date is the posting date used.
-- Local acceptance (Tally book comparison, counts only) is reported in receipt 35; it is not an input to this SQL.
-- Idempotent: lines already grouped are skipped. Rollback: delete the groups whose evidence starts with 'INVOICE_ONLY_ITEM_RULE'.

begin;

create temp table _inv_only_scope on commit drop as
with ungrouped as (
  select l.* from public.inv_movement_line l
  left join public.inv_warehouse_receipt_invoice_member m using (company, voucher_guid, line_key)
  where l.movement_class = 'purchase' and m.group_id is null
), items as (
  select u.company, u.inv_stock_item_id, min(u.uom_norm_id) uom_norm_id
  from ungrouped u
  where u.inv_stock_item_id is not null
  group by 1, 2
  having bool_and(u.norm_status = 'OK' and u.direction = 'IN' and u.qty_norm_signed > 0)
     and count(distinct u.uom_norm_id) = 1
)
select i.company, i.inv_stock_item_id, i.uom_norm_id
from items i
where not exists (select 1 from public.inv_movement_line t
                  where t.inv_stock_item_id = i.inv_stock_item_id and nullif(btrim(t.tracking_no), '') is not null)
  and not exists (select 1 from public.inv_movement_line r
                  where r.inv_stock_item_id = i.inv_stock_item_id
                    and r.voucher_type = 'Receipt Note - WH' and r.movement_class = 'receipt_note');

with grp as (
  insert into public.inv_warehouse_receipt_invoice_group (company, inv_stock_item_id, uom_id, basis, evidence)
  select company, inv_stock_item_id, uom_norm_id, 'invoice_only',
         'INVOICE_ONLY_ITEM_RULE 2026-12-09: item has no receipt-note line in any company and no tracking reference; '
         || 'purchase invoice is the only physical-movement document'
  from _inv_only_scope
  returning id, company, inv_stock_item_id, uom_id
)
insert into public.inv_warehouse_receipt_invoice_member (group_id, company, voucher_guid, line_key, voucher_date, line_hash, line_role)
select g.id, l.company, l.voucher_guid, l.line_key, l.voucher_date, l.line_hash, 'invoice'
from grp g
join public.inv_movement_line l
  on l.company = g.company and l.inv_stock_item_id = g.inv_stock_item_id and l.uom_norm_id = g.uom_id
 and l.movement_class = 'purchase'
left join public.inv_warehouse_receipt_invoice_member m on (m.company, m.voucher_guid, m.line_key) = (l.company, l.voucher_guid, l.line_key)
where m.group_id is null;

-- Verification (run before commit): every new group must read INVOICE_ONLY and no member may be stale.
-- select reconciliation_status, count(*) from public.v_inv_warehouse_receipt_invoice_group_state
--  where evidence like 'INVOICE_ONLY_ITEM_RULE%' group by 1;   -- expect only INVOICE_ONLY

commit;
