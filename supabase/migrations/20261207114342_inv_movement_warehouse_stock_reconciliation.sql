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
        or not exists (
          select 1 from public.inv_movement_company c where c.company=g.company
            and g.correction_effective_date between c.fy_from and c.fy_to)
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

-- Admit exact one-to-one line relationships only when multiple independent
-- materials corroborate the same voucher pair and tracking refers to the
-- actual receipt number. Unequal amounts require an evidenced correction date.
with endpoints as materialized (
  select l.* from public.inv_movement_line l
  where l.norm_status='OK' and l.direction='IN' and l.qty_norm_signed>0
    and nullif(trim(l.tracking_no),'') is not null
    and (l.voucher_type='Receipt Note - WH' or l.movement_class='purchase')
), candidates as (
  select r.company,r.inv_stock_item_id,r.uom_norm_id,r.voucher_guid receipt_guid,
         r.line_key receipt_key,r.voucher_date receipt_date,r.line_hash receipt_hash,
         i.voucher_guid invoice_guid,i.line_key invoice_key,i.voucher_date invoice_date,i.line_hash invoice_hash,
         r.voucher_number receipt_number,i.voucher_number invoice_number,
         r.qty_norm_signed=i.qty_norm_signed exact_quantity, r.godown=i.godown same_location,
         trim(r.tracking_no)=trim(r.voucher_number) tracking_names_receipt,
         count(*) over(partition by r.id) invoice_options,
         count(*) over(partition by i.id) receipt_options
  from endpoints r join endpoints i
    on (i.company,i.fy_start_date,i.inv_stock_item_id,i.uom_norm_id,trim(i.tracking_no))=
       (r.company,r.fy_start_date,r.inv_stock_item_id,r.uom_norm_id,trim(r.tracking_no))
    and i.voucher_date>=r.voucher_date
  where r.voucher_type='Receipt Note - WH' and r.movement_class='receipt_note'
    and i.movement_class='purchase'
), qualified as (
  select c.*
  from candidates c
  where exact_quantity and same_location and tracking_names_receipt
    and invoice_options=1 and receipt_options=1
), corroborated as (
  select company,receipt_guid,invoice_guid from qualified
  group by 1,2,3 having count(distinct inv_stock_item_id)>=2
), indexed as (
  select q.*,'Exact Tally tracking, receipt number, item, unit, warehouse, quantity and multiple corroborating voucher lines. Receipt '
         || receipt_number || ' ' || receipt_guid || ' line ' || receipt_key
         || ', invoice ' || invoice_number || ' ' || invoice_guid || ' line ' || invoice_key as evidence
  from qualified q join corroborated c using(company,receipt_guid,invoice_guid)
), groups as (
  insert into public.inv_warehouse_receipt_invoice_group(company,inv_stock_item_id,uom_id,basis,evidence)
  select company,inv_stock_item_id,uom_norm_id,'settled_receipt',evidence from indexed
  returning id,company,evidence
)
insert into public.inv_warehouse_receipt_invoice_member(group_id,company,voucher_guid,line_key,voucher_date,line_hash,line_role)
select g.id,g.company,m.guid,m.line_key,m.posting_date,m.line_hash,m.line_role
from groups g join indexed x using(company,evidence)
cross join lateral (values
  (x.receipt_guid,x.receipt_key,x.receipt_date,x.receipt_hash,'receipt'),
  (x.invoice_guid,x.invoice_key,x.invoice_date,x.invoice_hash,'invoice')
) m(guid,line_key,posting_date,line_hash,line_role);

-- The canonical stock equation consumes this projection. Rule 21 excludes
-- standalone voucher postings because warehouse receipts are handled here.
-- Each invoice appears once as a financial line. Its physical leg is zero when
-- matched and NULL when a relationship still needs review.
create view public.v_inv_movement_stock_posting with (security_invoker=true) as
select l.company,l.inv_stock_item_id,l.tally_item_name,l.godown,l.voucher_date,
       l.voucher_guid,l.line_key,l.uom_norm_id,
       case
         when w.voucher_guid is not null then w.physical_line_qty
         when r.return_status='VERIFIED_RETURN' then r.physical_return_qty
         when l.norm_status='OK' and l.in_stock_equation then l.qty_norm_signed
       end physical_qty,
       w.financial_purchase_qty,w.source_financial_amount,
       case
         when w.voucher_guid is not null then w.reconciliation_status
         when r.id is not null then r.return_status
         when l.in_stock_equation and l.norm_status<>'OK' then 'UOM_REVIEW'
         when l.classification_status='UNCLASSIFIED' then 'CLASSIFICATION_REVIEW'
         else 'CLASSIFIED'
       end stock_status,
       case when w.voucher_guid is not null then w.physical_line_qty is null
            when r.id is not null then r.return_status<>'VERIFIED_RETURN'
            else (l.in_stock_equation and l.norm_status<>'OK') or l.classification_status='UNCLASSIFIED'
       end physical_withheld
from public.inv_movement_line l
left join public.v_inv_warehouse_receipt_invoice_line_state w
  on (w.company,w.voucher_guid,w.line_key)=(l.company,l.voucher_guid,l.line_key)
left join public.v_inv_movement_return_projection r on r.id=l.id
union all
select g.company,g.inv_stock_item_id,i.name,null,g.correction_effective_date,
       null,'warehouse-correction:'||g.id,g.uom_id,g.physical_correction_qty,
       null,null,'DATED_CORRECTION',false
from public.v_inv_warehouse_receipt_invoice_group_state g
join public.inv_stock_item i on i.id=g.inv_stock_item_id
where g.reconciliation_status='DATED_CORRECTION';

revoke all on public.v_inv_movement_stock_posting from public,anon,authenticated;
grant select on public.v_inv_movement_stock_posting to service_role;
