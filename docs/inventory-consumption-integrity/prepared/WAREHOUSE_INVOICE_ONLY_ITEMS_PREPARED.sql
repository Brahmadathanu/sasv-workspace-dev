-- Receipt 36. G6 invoice-only book-stock admission: the EXACT transactional script executed in production on 2026-12-09
-- (single transaction; assertions abort and roll back everything; no data outside the two reviewed tables is written).
-- Book-stock accounting only (not independent physical certification). A purchase line qualifies only when ALL hold,
-- evaluated per line and per period:
--  1. actual inventory allocation: canonical stock line with a godown;  2. direction IN, norm_status OK, qty_norm_signed > 0;
--  3. mapped stock item and resolved normalised unit;  4. genuine purchase class (movement_class = 'purchase'), never a Journal;
--  5. no tracking reference on the line and no unresolved tracking relationship (same company/item has no ungrouped tracked line);
--  6. no duplicate receipt: the item has no 'Receipt Note - WH' line dated on or before the invoice date. The earliest-receipt
--     date is item-wide ACROSS the three fiscal-year companies on purpose: they are consecutive periods of the same entity and
--     warehouse, so a receipt-note workflow adopted in one period governs later invoice dates, while earlier invoice movements
--     stay valid (a future workflow never retrospectively invalidates them). Invoices on/after the date fall to the existing
--     exact receipt/invoice pairing;
--  7. not already a member of a group (idempotent; no conflicting prior membership).
-- Rollback scoped to the EXACT groups created (ids recorded in 36_EXECUTION_RECEIPT.md); the evidence token is a cross-check only:
--   delete from public.inv_warehouse_receipt_invoice_member where group_id = any(<exact id list>);
--   delete from public.inv_warehouse_receipt_invoice_group where id = any(<exact id list>) and evidence like '%run=inv-only-20261209a%';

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
select u.company, u.inv_stock_item_id, u.uom_norm_id, u.voucher_guid, u.line_key, u.voucher_date, u.line_hash, u.qty_norm_signed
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

create temp table _before_posting on commit drop as
select voucher_guid, line_key, physical_qty, stock_status from public.v_inv_movement_stock_posting where voucher_guid is not null;
create temp table _before_groups on commit drop as
select id, reconciliation_status, physical_correction_qty from public.v_inv_warehouse_receipt_invoice_group_state;

create temp table _new_groups on commit drop as
with grp as (
  insert into public.inv_warehouse_receipt_invoice_group (company, inv_stock_item_id, uom_id, basis, evidence)
  select distinct company, inv_stock_item_id, uom_norm_id, 'invoice_only',
         'INVOICE_ONLY_BOOK_RULE 2026-12-09 run=inv-only-20261209a: inventory-bearing purchase lines with godown, positive quantity, '
         || 'resolved unit, no tracking relationship, dated before any receipt note for the item; recorded book-stock inward only'
  from _inv_only_lines
  returning id, company, inv_stock_item_id, uom_id
)
select * from grp;

insert into public.inv_warehouse_receipt_invoice_member (group_id, company, voucher_guid, line_key, voucher_date, line_hash, line_role)
select g.id, s.company, s.voucher_guid, s.line_key, s.voucher_date, s.line_hash, 'invoice'
from _new_groups g
join _inv_only_lines s on (s.company, s.inv_stock_item_id, s.uom_norm_id) = (g.company, g.inv_stock_item_id, g.uom_id);

do $assert$
declare n_lines int; n_groups int; n_members int; bad int; q_in numeric; q_posted numeric;
begin
  select count(*) into n_lines from _inv_only_lines;
  select count(*) into n_groups from _new_groups;
  select count(*) into n_members from public.inv_warehouse_receipt_invoice_member where group_id in (select id from _new_groups);
  if n_lines = 0 then return; end if; -- idempotent re-run: nothing eligible remains
  if n_groups = 0 then raise exception 'ASSERT lines without groups'; end if;
  if n_members <> n_lines then raise exception 'ASSERT member count % <> eligible lines %', n_members, n_lines; end if;
  if n_groups <> (select count(distinct (company, inv_stock_item_id, uom_norm_id)) from _inv_only_lines) then raise exception 'ASSERT group count'; end if;
  select count(*) into bad from public.v_inv_warehouse_receipt_invoice_group_state s where s.id in (select id from _new_groups) and s.reconciliation_status <> 'INVOICE_ONLY';
  if bad <> 0 then raise exception 'ASSERT % new groups are not INVOICE_ONLY', bad; end if;
  select count(*) into bad from (select company, voucher_guid, line_key from public.inv_warehouse_receipt_invoice_member group by 1,2,3 having count(*) > 1) d;
  if bad <> 0 then raise exception 'ASSERT % lines belong to more than one group', bad; end if;
  select count(*) into bad from public.inv_warehouse_receipt_invoice_member m
    join public.inv_movement_line l using (company, voucher_guid, line_key)
   where m.group_id in (select id from _new_groups)
     and (l.line_hash is distinct from m.line_hash or l.movement_class <> 'purchase' or l.direction <> 'IN' or l.norm_status <> 'OK'
          or l.inv_stock_item_id is distinct from (select g.inv_stock_item_id from _new_groups g where g.id = m.group_id)
          or l.uom_norm_id is distinct from (select g.uom_id from _new_groups g where g.id = m.group_id));
  if bad <> 0 then raise exception 'ASSERT % stale or inconsistent members', bad; end if;
  select coalesce(sum(qty_norm_signed),0) into q_in from _inv_only_lines;
  select coalesce(sum(p.physical_qty),0) into q_posted from public.v_inv_movement_stock_posting p
    join _inv_only_lines s on (s.company, s.voucher_guid, s.line_key) = (p.company, p.voucher_guid, p.line_key);
  if q_in <> q_posted then raise exception 'ASSERT posted quantity % <> invoice quantity %', q_posted, q_in; end if;
  select count(*) into bad from public.v_inv_movement_stock_posting p
    join _before_posting b on (b.voucher_guid, b.line_key) = (p.voucher_guid, p.line_key)
   where not exists (select 1 from _inv_only_lines s where (s.voucher_guid, s.line_key) = (p.voucher_guid, p.line_key))
     and (b.physical_qty is distinct from p.physical_qty or b.stock_status is distinct from p.stock_status);
  if bad <> 0 then raise exception 'ASSERT % unrelated posting rows changed', bad; end if;
  select count(*) into bad from public.v_inv_warehouse_receipt_invoice_group_state s join _before_groups b using (id)
   where b.reconciliation_status is distinct from s.reconciliation_status or b.physical_correction_qty is distinct from s.physical_correction_qty;
  if bad <> 0 then raise exception 'ASSERT % pre-existing groups changed', bad; end if;
end $assert$;

commit;

select (select count(*) from public.inv_warehouse_receipt_invoice_group where evidence like '%run=inv-only-20261209a%') groups,
       (select count(*) from public.inv_warehouse_receipt_invoice_member m join public.inv_warehouse_receipt_invoice_group g on g.id=m.group_id where g.evidence like '%run=inv-only-20261209a%') members,
       (select min(id) from public.inv_warehouse_receipt_invoice_group where evidence like '%run=inv-only-20261209a%') min_id,
       (select max(id) from public.inv_warehouse_receipt_invoice_group where evidence like '%run=inv-only-20261209a%') max_id,
       (select md5(string_agg(id::text, ',' order by id)) from public.inv_warehouse_receipt_invoice_group where evidence like '%run=inv-only-20261209a%') id_md5,
       (select array_agg(id order by id) from public.inv_warehouse_receipt_invoice_group where evidence like '%run=inv-only-20261209a%') ids;
