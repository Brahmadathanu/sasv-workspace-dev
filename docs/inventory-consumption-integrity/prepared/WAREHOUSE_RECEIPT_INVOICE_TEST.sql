-- Execute after the candidate DDL in the same transaction, then roll back.
insert into public.inv_movement_company(company,fy_from,fy_to)
values ('warehouse-fixture-A','2000-04-01','2001-03-31'),
       ('warehouse-fixture-B','2001-04-01','2002-03-31');

create temp table warehouse_fixture_cases (
  scenario text primary key,
  basis text not null,
  receipts numeric[] not null,
  invoices numeric[] not null,
  correction_date date,
  expected_status text not null,
  expected_delta numeric,
  expected_uninvoiced numeric
) on commit drop;

insert into warehouse_fixture_cases values
 ('exact','settled_receipt','{100}','{100}',null,'EXACT_SETTLEMENT',null,0),
 ('invoice-only','invoice_only','{}','{100}',null,'INVOICE_ONLY',null,null),
 ('receipt-only','open_receipt','{100}','{}',null,'OPEN_RECEIPT',null,100),
 ('many-receipts','settled_receipt','{60,40}','{100}',null,'EXACT_SETTLEMENT',null,0),
 ('many-invoices','settled_receipt','{100}','{60,40}',null,'EXACT_SETTLEMENT',null,0),
 ('partial','open_receipt','{100}','{40}',null,'OPEN_RECEIPT',null,60),
 ('increased','settled_receipt','{100}','{140}','2000-08-01','DATED_CORRECTION',40,0),
 ('reduced','settled_receipt','{100}','{60}','2000-08-01','DATED_CORRECTION',-40,0),
 ('undated','settled_receipt','{100}','{140}',null,'CORRECTION_DATE_REQUIRED',null,null);

insert into public.inv_warehouse_receipt_invoice_group
  (company,inv_stock_item_id,uom_id,basis,evidence,correction_effective_date,correction_date_evidence)
select 'warehouse-fixture-A',1762,5,basis,scenario,correction_date,
       case when correction_date is not null then 'Fixture correction evidence' end
from warehouse_fixture_cases;

insert into public.inv_movement_line
  (company,fy_start_date,voucher_guid,line_key,voucher_date,voucher_type,tally_item_name,
   inv_stock_item_id,tracking_no,direction,qty_orig,uom_orig,qty_signed_orig,qty_norm_signed,
   uom_norm_id,uom_factor,norm_status,amount,movement_class,classification_status,line_hash)
select 'warehouse-fixture-A','2000-04-01',f.scenario||'-'||x.role,x.n::text,
       case when x.role='receipt' then date '2000-06-01' else date '2000-07-01' end,
       case when x.role='receipt' then 'Receipt Note - WH' else 'Credit Purchase' end,
       'Fixture label',1762,'duplicate-reference','IN',x.qty,'Nos',x.qty,x.qty,5,1,'OK',-x.qty*3,
       case when x.role='receipt' then 'receipt_note' else 'purchase' end,'CLASSIFIED','initial'
from warehouse_fixture_cases f
cross join lateral (
  select 'receipt' role,qty,n from unnest(f.receipts) with ordinality as r(qty,n)
  union all select 'invoice',qty,n from unnest(f.invoices) with ordinality as i(qty,n)
) x;

insert into public.inv_warehouse_receipt_invoice_member
  (group_id,company,voucher_guid,line_key,voucher_date,line_hash,line_role)
select g.id,l.company,l.voucher_guid,l.line_key,l.voucher_date,l.line_hash,
       case when l.movement_class='receipt_note' then 'receipt' else 'invoice' end
from public.inv_warehouse_receipt_invoice_group g
join public.inv_movement_line l on l.company=g.company
 and l.voucher_guid in (g.evidence||'-receipt',g.evidence||'-invoice');

-- These unallocated lines share the exact invoice voucher ID, item tracking
-- reference, or both. Neither other material nor another company is joined.
insert into public.inv_movement_line
  (company,fy_start_date,voucher_guid,line_key,voucher_date,voucher_type,tally_item_name,
   inv_stock_item_id,tracking_no,direction,qty_orig,uom_orig,qty_signed_orig,qty_norm_signed,
   uom_norm_id,uom_factor,norm_status,amount,movement_class,classification_status,line_hash)
values ('warehouse-fixture-A','2000-04-01','exact-invoice','other','2000-07-01','Credit Purchase','Other label',
        1654,'duplicate-reference','IN',10,'Nos',10,10,5,1,'OK',-30,'purchase','CLASSIFIED','initial'),
       ('warehouse-fixture-B','2001-04-01','exact-invoice','1','2001-04-01','Credit Purchase','Fixture label',
        1762,'duplicate-reference','IN',100,'Nos',100,100,5,1,'OK',-300,'purchase','CLASSIFIED','initial');

do $tests$
begin
  if exists (
    select 1 from warehouse_fixture_cases f
    join public.v_inv_warehouse_receipt_invoice_group_state s on s.evidence=f.scenario
    where (s.reconciliation_status,s.physical_correction_qty,s.uninvoiced_qty)
      is distinct from (f.expected_status,f.expected_delta,f.expected_uninvoiced)
  ) then raise exception 'Receipt settlement case failed'; end if;

  if exists (
    select 1 from public.v_inv_warehouse_receipt_invoice_line_state s
    where (s.company='warehouse-fixture-B' or s.line_key='other')
      and (s.reconciliation_group_id is not null or s.physical_line_qty is not null)
  ) then raise exception 'Unreviewed line was matched or posted'; end if;

  if not exists (
    select 1 from public.v_inv_warehouse_receipt_invoice_line_state
    where company='warehouse-fixture-A' and voucher_guid='invoice-only-invoice'
      and physical_line_qty=100 and financial_purchase_qty=100 and source_financial_amount=-300
      and voucher_date=date '2000-07-01'
  ) then raise exception 'Invoice-only date, quantity or financial value changed'; end if;

  if not exists (
    select 1 from public.v_inv_warehouse_receipt_invoice_line_state
    where company='warehouse-fixture-A' and voucher_guid='increased-invoice'
      and physical_line_qty=0 and financial_purchase_qty=140 and source_financial_amount=-420
      and voucher_date=date '2000-07-01'
  ) then raise exception 'Matched invoice posted physical quantity or changed financial value'; end if;

  update public.inv_movement_line set line_hash='amended',qty_norm_signed=110
  where company='warehouse-fixture-A' and voucher_guid='exact-invoice' and line_key='1';
  update public.inv_movement_line set voucher_date='2000-07-02'
  where company='warehouse-fixture-A' and voucher_guid='partial-invoice';
  delete from public.inv_movement_line
  where company='warehouse-fixture-A' and voucher_guid='many-receipts-invoice';

  if (select count(*) from public.v_inv_warehouse_receipt_invoice_group_state
      where company='warehouse-fixture-A' and reconciliation_status='STALE_SOURCE')<>3
  then raise exception 'Amendment, move or deletion failed to reopen its relationship'; end if;

  if has_table_privilege('authenticated','public.v_inv_warehouse_receipt_invoice_line_state','select')
    or has_table_privilege('anon','public.inv_warehouse_receipt_invoice_member','select')
  then raise exception 'Reconciliation evidence exposed to non-service roles'; end if;
end
$tests$;

select 'Warehouse receipt and invoice rollback fixtures passed' result;
