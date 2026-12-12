-- R50 rollback (NEVER EXECUTED): reverses 20261211180000. Removes the 118 recovered production-stub lines, restores the aggregate evidence rows
-- they replaced, then drops the recovery audit tables, detection view and the PM admission policy.
DO $rb$ DECLARE n int; BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  INSERT INTO public.inv_movement_unmapped_evidence(company,voucher_date,tally_item_name,voucher_type,direction,uom_orig,movement_class,lines,qty_sum)
    SELECT company,voucher_date,tally_item_name,voucher_type,direction,uom_orig,movement_class,evidence_lines,evidence_qty_sum
    FROM public.inv_movement_evidence_recovery ON CONFLICT DO NOTHING;
  DELETE FROM public.inv_movement_line WHERE batch_run_key='evidence-recovery-20261211';
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>118 THEN RAISE EXCEPTION 'expected 118 recovered lines, removed %',n; END IF;
  DROP VIEW IF EXISTS public.v_inv_stale_evidence_for_mapped_items;
  DELETE FROM public.inv_stock_posting_admission_policy WHERE policy_code='PRODUCTION_RECEIPT_SEMI_PM';
  DROP TABLE public.inv_movement_evidence_recovery_exception;
  DROP TABLE public.inv_movement_evidence_recovery;
  DELETE FROM supabase_migrations.schema_migrations WHERE version='20261211180000';
END $rb$;
