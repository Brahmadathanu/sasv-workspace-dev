-- Independent receipt and invoice narrations both name bill 130 dated 31 December 2025.
do $$
declare changed integer;
begin
  with pair as materialized (
    select r.company,r.inv_stock_item_id,r.uom_norm_id,r.voucher_guid receipt_guid,r.line_key receipt_key,
           r.voucher_date receipt_date,r.line_hash receipt_hash,
           i.voucher_guid invoice_guid,i.line_key invoice_key,i.voucher_date invoice_date,i.line_hash invoice_hash
    from public.inv_movement_line r
    join public.inv_movement_line i
      on (i.company,i.fy_start_date,i.inv_stock_item_id,i.uom_norm_id,i.godown,trim(i.tracking_no),i.qty_norm_signed)
       = (r.company,r.fy_start_date,r.inv_stock_item_id,r.uom_norm_id,r.godown,trim(r.tracking_no),r.qty_norm_signed)
    where r.line_hash='e692f6295ba9a85d0bf29000899037c325f15704e9f1a1575c97e1ee895b7b0e'
      and i.line_hash='d87057e73a4641b4866585e41c5e84e1a175c20aba51f9a076b955c6c63b1638'
      and r.voucher_type='Receipt Note - WH' and r.movement_class='receipt_note' and i.movement_class='purchase'
      and r.norm_status='OK' and i.norm_status='OK' and r.direction='IN' and i.direction='IN'
      and r.qty_norm_signed>0 and i.voucher_date>=r.voucher_date and trim(r.tracking_no)=trim(r.voucher_number)
      and not exists (select 1 from public.inv_warehouse_receipt_invoice_member m where m.company=r.company
        and (m.voucher_guid,m.line_key) in ((r.voucher_guid,r.line_key),(i.voucher_guid,i.line_key)))
  ), inserted as (
    insert into public.inv_warehouse_receipt_invoice_group(company,inv_stock_item_id,uom_id,basis,evidence)
    select company,inv_stock_item_id,uom_norm_id,'settled_receipt',
      'Receipt 25 and invoice 130 each independently cite bill 130 dated 31 December 2025. Exact tracking, warehouse, item, unit and 25 Kg quantity.'
    from pair
    returning id,company
  )
  insert into public.inv_warehouse_receipt_invoice_member(group_id,company,voucher_guid,line_key,voucher_date,line_hash,line_role)
  select g.id,g.company,m.guid,m.line_key,m.posting_date,m.line_hash,m.line_role
  from inserted g join pair p using(company)
  cross join lateral (values
    (p.receipt_guid,p.receipt_key,p.receipt_date,p.receipt_hash,'receipt'),
    (p.invoice_guid,p.invoice_key,p.invoice_date,p.invoice_hash,'invoice')
  ) m(guid,line_key,posting_date,line_hash,line_role);
  get diagnostics changed = row_count;
  if changed <> 2 then
    raise exception 'Expected one confirmed receipt and invoice pair, found % members',changed;
  end if;
end
$$;
