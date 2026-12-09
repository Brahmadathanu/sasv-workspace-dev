-- PREPARED, NOT APPLIED. Receipt 34. Separates stock-posting eligibility from consumption classification.
--
-- Scope: only the book-stock posting projection v_inv_movement_stock_posting. No fact row is
-- changed, no classification is changed, no consumption/replenishment sign is changed, and the
-- consumption-rate, planner (S4/S5/JIT/CCF) and MRP objects are not touched. The view has no
-- dependent database objects (verified on production, 2026-12-09), so replacing it is reversible
-- by re-creating the previous definition (rollback below).
--
-- Admitted (physical quantity only, never demand):
--  P1  one-sided 'Stock Journal : RMS' lines that remain UNCLASSIFIED with a resolved unit. The Tally
--      voucher itself is the evidence of a signed quantity. The consumption classification hold
--      is deliberately RETAINED: classification_status stays UNCLASSIFIED, so consumption windows
--      stay CLASSIFICATION_INCOMPLETE and a bare "Return" never reverses consumption.
--  P2  inward 'production_stub' lines of an ACTIVE semi-finished item, resolved unit, positive quantity.
--      These are the internally manufactured receipts of the journal's own RM issues. Their signs
--      stay 0/0/0, so they are never external procurement demand.
-- Everything classified by an earlier rule (linked returns, inter-godown transfers, outsourcing
-- custody, material conversion, receipt notes, warehouse receipt/invoice pairs) takes the existing
-- branch first and is untouched.

begin;

create table if not exists public.inv_stock_posting_admission_policy (
  policy_code      text primary key,
  voucher_type     text not null,
  voucher_shape    text,
  direction        text check (direction in ('IN','OUT')),
  movement_class   text not null,
  item_subcategory_code text,
  posted_status    text not null,
  active           boolean not null default true,
  note             text not null,
  created_at       timestamptz not null default now()
);
alter table public.inv_stock_posting_admission_policy enable row level security;
revoke all on public.inv_stock_posting_admission_policy from public, anon, authenticated;
grant select on public.inv_stock_posting_admission_policy to service_role;

insert into public.inv_stock_posting_admission_policy
  (policy_code, voucher_type, voucher_shape, direction, movement_class, item_subcategory_code, posted_status, note)
values
 ('RMS_ONE_SIDED_IN',  'Stock Journal : RMS', 'IN_ONLY',  'IN',  'unclassified', null,
  'STOCK_POSTED_CONSUMPTION_HOLD',
  'Signed quantity admitted to the stock equation; consumption classification hold retained.'),
 ('RMS_ONE_SIDED_OUT', 'Stock Journal : RMS', 'OUT_ONLY', 'OUT', 'unclassified', null,
  'STOCK_POSTED_CONSUMPTION_HOLD',
  'Signed quantity admitted to the stock equation; consumption classification hold retained.'),
 ('PRODUCTION_RECEIPT_SEMI', 'RM - Issue', 'BOTH', 'IN', 'production_stub', 'semifinished_goods',
  'PRODUCTION_RECEIPT',
  'Internally manufactured receipt of a semi-finished item; stock only, never procurement demand.')
on conflict (policy_code) do nothing;

create or replace view public.v_inv_movement_stock_posting with (security_invoker=true) as
with adm as (
  select l.id, p.posted_status
  from public.inv_movement_line l
  join public.inv_stock_posting_admission_policy p
    on p.active
   and p.voucher_type = l.voucher_type
   and p.movement_class = l.movement_class
   and p.direction = l.direction
   and (p.voucher_shape is null or p.voucher_shape = l.voucher_shape)
  left join public.v_inv_stock_item_with_class c on c.stock_item_id = l.inv_stock_item_id
  where l.norm_status = 'OK'
    and l.inv_stock_item_id is not null
    and l.qty_norm_signed is not null
    and (p.item_subcategory_code is null
         or (c.subcategory_code = p.item_subcategory_code and c.active))
    and (p.policy_code <> 'PRODUCTION_RECEIPT_SEMI' or l.qty_norm_signed > 0)
)
select l.company,l.inv_stock_item_id,l.tally_item_name,l.godown,l.voucher_date,
       l.voucher_guid,l.line_key,l.uom_norm_id,
       case
         when w.voucher_guid is not null then w.physical_line_qty
         when r.return_status='VERIFIED_RETURN' then r.physical_return_qty
         when l.norm_status='OK' and l.in_stock_equation then l.qty_norm_signed
         when a.id is not null then l.qty_norm_signed
       end physical_qty,
       w.financial_purchase_qty,w.source_financial_amount,
       case
         when w.voucher_guid is not null then w.reconciliation_status
         when r.id is not null then r.return_status
         when l.in_stock_equation and l.norm_status<>'OK' then 'UOM_REVIEW'
         when a.id is not null then a.posted_status
         when l.classification_status='UNCLASSIFIED' then 'CLASSIFICATION_REVIEW'
         else 'CLASSIFIED'
       end stock_status,
       case when w.voucher_guid is not null then w.physical_line_qty is null
            when r.id is not null then r.return_status<>'VERIFIED_RETURN'
            when a.id is not null and not l.in_stock_equation then false
            else (l.in_stock_equation and l.norm_status<>'OK') or l.classification_status='UNCLASSIFIED'
       end physical_withheld
from public.inv_movement_line l
left join public.v_inv_warehouse_receipt_invoice_line_state w
  on (w.company,w.voucher_guid,w.line_key)=(l.company,l.voucher_guid,l.line_key)
left join public.v_inv_movement_return_projection r on r.id=l.id
left join adm a on a.id=l.id
union all
select g.company,g.inv_stock_item_id,i.name,null,g.correction_effective_date,
       null,'warehouse-correction:'||g.id,g.uom_id,g.physical_correction_qty,
       null,null,'DATED_CORRECTION',false
from public.v_inv_warehouse_receipt_invoice_group_state g
join public.inv_stock_item i on i.id=g.inv_stock_item_id
where g.reconciliation_status='DATED_CORRECTION';

revoke all on public.v_inv_movement_stock_posting from public,anon,authenticated;
grant select on public.v_inv_movement_stock_posting to service_role;

commit;

-- ROLLBACK (manual): re-create the view exactly as in 20261207114342_inv_movement_warehouse_stock_reconciliation.sql
-- (lines 176-207), then: drop table public.inv_stock_posting_admission_policy;
