-- Receipt 36 exact rollback evidence (production changes of 2026-12-09). NOT executed. Run top to bottom inside one transaction.
-- Order is the reverse of application: G6 data, G4, G1; G2 (empty supersession table, no payload applied) last.
begin;

-- G6: exact groups created by run inv-only-20261209a: ids 208..2192 (1,985 groups, 9,721 members; contiguous; md5 of the ordered id list
-- 511eeaa79c861d22048aac2ca7041989). The evidence token is a cross-check, not the selector.
do $$ begin
  if (select count(*) from public.inv_warehouse_receipt_invoice_group where id between 208 and 2192
        and basis='invoice_only' and evidence like '%run=inv-only-20261209a%') <> 1985 then
    raise exception 'G6 rollback: group set differs from the recorded run';
  end if;
end $$;
delete from public.inv_warehouse_receipt_invoice_member where group_id between 208 and 2192
  and group_id in (select id from public.inv_warehouse_receipt_invoice_group where evidence like '%run=inv-only-20261209a%');
delete from public.inv_warehouse_receipt_invoice_group where id between 208 and 2192 and evidence like '%run=inv-only-20261209a%';

-- G4: restore the G1 view (below), drop Journal policies/column, restore the six-rule integrity function (20261208111917), drop structure objects.
-- (view body: see G1 block; the two functions are re-created from their registered migrations.)
delete from public.inv_stock_posting_admission_policy where policy_code in ('JOURNAL_LEDGER_STOCK_IN','JOURNAL_LEDGER_STOCK_OUT');
-- re-create public.v_inv_movement_stock_posting EXACTLY as in supabase/migrations/20261209140000_inv_stock_posting_admission.sql, then:
alter table public.inv_stock_posting_admission_policy drop column if exists required_parse_flag;
drop function if exists public.record_inv_movement_structure(text,date,text,text,jsonb);
drop table if exists public.inv_movement_structure_exception;
drop table if exists public.inv_movement_structure_day;
-- then re-run the app_private.inv_integrity_exceptions() definition from supabase/migrations/20261208111917_inv_integrity_alert_rules.sql
delete from supabase_migrations.schema_migrations where version in ('20261209142000');

-- G1: re-create the view captured live immediately before application (pg_get_viewdef, security_invoker=true), 13 columns:
--   physical_qty = case when w.voucher_guid is not null then w.physical_line_qty
--                       when r.return_status='VERIFIED_RETURN' then r.physical_return_qty
--                       when l.norm_status='OK' and l.in_stock_equation then l.qty_norm_signed end
--   stock_status / physical_withheld without the admission branch; no `adm` CTE; second UNION branch unchanged (DATED_CORRECTION).
-- (the full pre-change text is the 20261207114342 view, lines 176-207 of that migration)
drop table if exists public.inv_stock_posting_admission_policy;
delete from supabase_migrations.schema_migrations where version in ('20261209140000');

-- G2: no payload row was applied.
drop view if exists app_private.sasv_opening_evidence_effective;
drop table if exists app_private.sasv_opening_evidence_supersession;
delete from supabase_migrations.schema_migrations where version in ('20261209141000');

-- Do not commit until the verification below returns the pre-change figures:
--   v_inv_movement_stock_posting status counts: CLASSIFICATION_REVIEW 21,420; CLASSIFIED 142,683; EXACT_SETTLEMENT 414; INVOICE_RELATIONSHIP_REVIEW 11,269;
--   MISSING_ORIGINAL_ISSUE 75; PURCHASE_RETURN_REVIEW 120; UNALLOCATED_RECEIPT 82; UOM_REVIEW 192; VERIFIED_RETURN 6.
rollback; -- replace with commit only after the view body has been restored and verified
