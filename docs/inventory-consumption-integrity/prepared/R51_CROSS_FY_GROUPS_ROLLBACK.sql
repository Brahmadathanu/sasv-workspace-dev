-- R51 rollback (NEVER EXECUTED): reverses 20261211190000 (33 cross-FY exact-settlement groups, relaxed member key, company guard trigger).
DO $rb$ DECLARE n int; BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  DELETE FROM public.inv_warehouse_receipt_invoice_member WHERE group_id IN (SELECT id FROM public.inv_warehouse_receipt_invoice_group WHERE evidence LIKE 'CROSS_FY_EXACT_SETTLEMENT 2026-12-11 run=crossfy-exact-20261211%');
  DELETE FROM public.inv_warehouse_receipt_invoice_group WHERE evidence LIKE 'CROSS_FY_EXACT_SETTLEMENT 2026-12-11 run=crossfy-exact-20261211%';
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>33 THEN RAISE EXCEPTION 'expected 33 groups, removed %',n; END IF;
  DROP TRIGGER IF EXISTS trg_inv_wrim_company_guard ON public.inv_warehouse_receipt_invoice_member;
  DROP FUNCTION IF EXISTS public.inv_warehouse_receipt_invoice_member_company_guard();
  ALTER TABLE public.inv_warehouse_receipt_invoice_member DROP CONSTRAINT IF EXISTS inv_warehouse_receipt_invoice_member_group_id_fkey;
  ALTER TABLE public.inv_warehouse_receipt_invoice_member DROP CONSTRAINT IF EXISTS inv_warehouse_receipt_invoice_member_company_fkey;
  ALTER TABLE public.inv_warehouse_receipt_invoice_member ADD CONSTRAINT inv_warehouse_receipt_invoice_member_group_id_company_fkey
    FOREIGN KEY (group_id, company) REFERENCES public.inv_warehouse_receipt_invoice_group(id, company);
  DELETE FROM supabase_migrations.schema_migrations WHERE version='20261211190000';
END $rb$;
