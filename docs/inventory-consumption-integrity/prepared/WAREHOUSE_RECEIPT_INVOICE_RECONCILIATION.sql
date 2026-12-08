-- Isolated acceptance candidate. Store reviewed line allocations; the stock
-- reconciler must consume the qualified projection before changing rule 21.
set local lock_timeout='2s';

create table public.inv_warehouse_receipt_invoice_group (
  id bigint generated always as identity primary key,
  company text not null references public.inv_movement_company(company),
  inv_stock_item_id bigint not null references public.inv_stock_item(id),
  uom_id bigint not null references public.inv_uom(id),
  basis text not null check (basis in ('open_receipt','settled_receipt','invoice_only')),
  evidence text not null check (length(trim(evidence))>0),
  correction_effective_date date,
  correction_date_evidence text,
  reviewed_at timestamptz not null default now(),
  unique (id,company),
  check ((correction_effective_date is null and correction_date_evidence is null) or
         (basis='settled_receipt' and correction_effective_date is not null and
          coalesce(length(trim(correction_date_evidence)),0)>0))
);

create table public.inv_warehouse_receipt_invoice_member (
  group_id bigint not null,
  company text not null,
  voucher_guid text not null,
  line_key text not null,
  voucher_date date not null,
  line_hash text not null,
  line_role text not null check (line_role in ('receipt','invoice')),
  primary key (company,voucher_guid,line_key),
  foreign key (group_id,company) references public.inv_warehouse_receipt_invoice_group(id,company)
);

create index inv_warehouse_receipt_invoice_member_group_idx
on public.inv_warehouse_receipt_invoice_member(group_id);

alter table public.inv_warehouse_receipt_invoice_group enable row level security;
alter table public.inv_warehouse_receipt_invoice_member enable row level security;
revoke all on public.inv_warehouse_receipt_invoice_group,public.inv_warehouse_receipt_invoice_member
from public,anon,authenticated;
grant select,insert,update,delete
on public.inv_warehouse_receipt_invoice_group,public.inv_warehouse_receipt_invoice_member to service_role;

-- Ingestion can replace line IDs, move dates, amend hashes or delete vouchers.
-- An outdated member stays visible and cannot suppress an invoice silently.
create view public.v_inv_warehouse_receipt_invoice_group_state with (security_invoker=true) as
with totals as (
  select g.id,
    count(*) filter (where m.line_role='receipt') receipt_members,
    count(*) filter (where m.line_role='invoice') invoice_members,
    count(*) filter (where m.group_id is not null and l.id is null) stale_members,
    coalesce(sum(l.qty_norm_signed) filter (where m.line_role='receipt'),0) receipt_qty,
    coalesce(sum(l.qty_norm_signed) filter (where m.line_role='invoice'),0) financial_purchase_qty,
    min(l.voucher_date) filter (where m.line_role='receipt') first_receipt_date,
    max(l.voucher_date) filter (where m.line_role='receipt') last_receipt_date,
    min(l.voucher_date) filter (where m.line_role='invoice') first_invoice_date
  from public.inv_warehouse_receipt_invoice_group g
  left join public.inv_warehouse_receipt_invoice_member m on m.group_id=g.id
  left join public.inv_movement_line l
    on (l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash)=
       (m.company,m.voucher_guid,m.line_key,m.voucher_date,m.line_hash)
    and l.inv_stock_item_id=g.inv_stock_item_id and l.uom_norm_id=g.uom_id
    and l.norm_status='OK' and l.direction='IN' and l.qty_norm_signed>0
    and ((m.line_role='receipt' and l.voucher_type='Receipt Note - WH' and l.movement_class='receipt_note')
      or (m.line_role='invoice' and l.movement_class='purchase'))
  group by g.id
), checked as (
  select g.*,t.receipt_members,t.invoice_members,t.stale_members,t.receipt_qty,t.financial_purchase_qty,
    t.first_receipt_date,t.last_receipt_date,t.first_invoice_date,
    case
      when t.stale_members>0 then 'STALE_SOURCE'
      when g.basis='invoice_only' and t.receipt_members=0 and t.invoice_members>0 then 'INVOICE_ONLY'
      when t.receipt_members=0 or (g.basis='settled_receipt' and t.invoice_members=0)
        or g.basis='invoice_only' then 'INCOMPLETE_GROUP'
      when t.first_invoice_date<t.first_receipt_date then 'CHRONOLOGY_REVIEW'
      when g.basis='open_receipt' and t.financial_purchase_qty<=t.receipt_qty then 'OPEN_RECEIPT'
      when g.basis='open_receipt' then 'QUANTITY_REVIEW'
      when t.financial_purchase_qty=t.receipt_qty then 'EXACT_SETTLEMENT'
      when g.correction_effective_date is null then 'CORRECTION_DATE_REQUIRED'
      when g.correction_effective_date<t.first_receipt_date
        or g.correction_effective_date>=(now() at time zone 'Asia/Kolkata')::date then 'CORRECTION_DATE_REVIEW'
      else 'DATED_CORRECTION'
    end reconciliation_status
  from public.inv_warehouse_receipt_invoice_group g join totals t using (id)
)
select c.*,
       case when reconciliation_status in ('OPEN_RECEIPT','EXACT_SETTLEMENT','DATED_CORRECTION')
            then least(receipt_qty,financial_purchase_qty) end linked_qty,
       case when reconciliation_status='OPEN_RECEIPT' then receipt_qty-financial_purchase_qty
            when reconciliation_status in ('EXACT_SETTLEMENT','DATED_CORRECTION') then 0 end uninvoiced_qty,
       case when reconciliation_status='DATED_CORRECTION' then financial_purchase_qty-receipt_qty end physical_correction_qty
from checked c;

-- Receipt and financial lines stay identifiable at their source posting dates.
-- A group adjustment is a separate stock posting, consumed once from group state.
-- Unreviewed or invalid invoice relationships remain explicitly unavailable.
create view public.v_inv_warehouse_receipt_invoice_line_state with (security_invoker=true) as
select l.company,l.fy_start_date,l.voucher_date,l.voucher_guid,l.line_key,l.line_hash,l.tracking_no,
       l.godown,l.inv_stock_item_id,l.uom_norm_id,l.movement_class,g.id reconciliation_group_id,
       coalesce(g.reconciliation_status,
         case when l.movement_class='receipt_note' then 'UNALLOCATED_RECEIPT'
              when l.movement_class='purchase_return' then 'PURCHASE_RETURN_REVIEW'
              else 'INVOICE_RELATIONSHIP_REVIEW' end) reconciliation_status,
       case when l.movement_class in ('purchase','purchase_return') then l.qty_norm_signed end financial_purchase_qty,
       case when l.movement_class in ('purchase','purchase_return') then l.amount end source_financial_amount,
       case
         when l.norm_status<>'OK' then null
         when l.movement_class='receipt_note' then l.qty_norm_signed
         when g.reconciliation_status='INVOICE_ONLY' then l.qty_norm_signed
         when g.reconciliation_status in ('OPEN_RECEIPT','EXACT_SETTLEMENT','DATED_CORRECTION') then 0
       end physical_line_qty
from public.inv_movement_line l
left join public.inv_warehouse_receipt_invoice_member m using (company,voucher_guid,line_key)
left join public.v_inv_warehouse_receipt_invoice_group_state g on g.id=m.group_id
where (l.voucher_type='Receipt Note - WH' and l.movement_class='receipt_note' and l.direction='IN')
   or l.movement_class in ('purchase','purchase_return');

revoke all on public.v_inv_warehouse_receipt_invoice_group_state,public.v_inv_warehouse_receipt_invoice_line_state
from public,anon,authenticated;
grant select on public.v_inv_warehouse_receipt_invoice_group_state,public.v_inv_warehouse_receipt_invoice_line_state
to service_role;
