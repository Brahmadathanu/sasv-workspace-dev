-- R49 rollback (NEVER EXECUTED): removes the 21 tracked exact-settlement groups created by 20261211170000.
DO $rb$ DECLARE n int; BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  DELETE FROM public.inv_warehouse_receipt_invoice_member WHERE group_id IN (SELECT id FROM public.inv_warehouse_receipt_invoice_group WHERE evidence LIKE 'TRACKED_EXACT_SETTLEMENT 2026-12-11 run=tracked-exact-20261211%');
  DELETE FROM public.inv_warehouse_receipt_invoice_group WHERE evidence LIKE 'TRACKED_EXACT_SETTLEMENT 2026-12-11 run=tracked-exact-20261211%';
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>21 THEN RAISE EXCEPTION 'expected 21 groups, removed %',n; END IF;
END $rb$;
