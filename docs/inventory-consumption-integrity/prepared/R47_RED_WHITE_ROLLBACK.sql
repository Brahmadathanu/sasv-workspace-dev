-- Rollback of 20261211150000_inv_red_white_cap_shell_identity_separation. NOT EXECUTED.
DO $rwrb$
DECLARE gid bigint; n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'rollback precondition failed'; END IF;
  SELECT id INTO gid FROM public.inv_warehouse_receipt_invoice_group WHERE inv_stock_item_id=1289 AND company='SASV 2024-2025' AND basis='invoice_only';
  IF gid IS NULL THEN RAISE EXCEPTION 'separation group missing'; END IF;
  UPDATE public.inv_warehouse_receipt_invoice_member m SET group_id=976
   FROM public.inv_movement_line l WHERE l.id=56992 AND l.company=m.company AND l.voucher_guid=m.voucher_guid AND l.line_key=m.line_key AND m.group_id=gid;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'member restore %',n; END IF;
  DELETE FROM public.inv_warehouse_receipt_invoice_group WHERE id=gid;
  UPDATE public.inv_movement_line SET inv_stock_item_id=2694 WHERE id IN (56992,78070,154155,128758) AND inv_stock_item_id=1289;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>4 THEN RAISE EXCEPTION 'line restore %',n; END IF;
  UPDATE public.inv_stock_item_alias SET inv_stock_item_id=2694,
    note='Owner-approved Regas fallback: Red / White alternative mapped to preferred Dark Maroon / White cap-shell stock item 2694; original Tally identity retained for source matching.'
   WHERE id=988;
  UPDATE public.inv_stock_item SET notes='Superseded for current procurement/BOM by stock item 2694 (Dark Maroon / White Regas). Red / White remains an accepted Tally alias and alternative physical cap shell; original records retained. Owner 2026-11-11.' WHERE id=1289;
  DELETE FROM supabase_migrations.schema_migrations WHERE version='20261211150000';
END
$rwrb$;
