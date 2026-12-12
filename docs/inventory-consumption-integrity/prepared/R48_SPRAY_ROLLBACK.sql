-- R48 rollback (NEVER EXECUTED). Restores wastage classification of the six spray vouchers and removes the processing hooks.
DO $rb$
DECLARE def text; n int;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  -- 1. remove hooks from ingest and reclassify (text anchors written by 20261211160000)
  def := pg_get_functiondef('public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean)'::regprocedure);
  EXECUTE replace(def, chr(10)||'  perform public.inv_movement_apply_processing_receipts(p_company, p_date, p_date);', '');
  def := pg_get_functiondef('public.inv_reclassify_movements(date,date)'::regprocedure);
  EXECUTE replace(def, chr(10)||'  perform public.inv_movement_apply_processing_receipts(c.company, p_from, p_to) from (select distinct company from inv_movement_line where voucher_date between p_from and p_to) c;', '');
  -- 2. deactivate rules first so re-resolution uses the former wastage rules
  UPDATE public.inv_movement_class_rule SET active=false WHERE note LIKE 'SPRAY1:%';
  UPDATE public.inv_movement_line l SET rule_id=x.rule_id, movement_class=x.movement_class, consumption_sign=x.consumption_sign,
    replenishment_sign=x.replenishment_sign, wastage_sign=x.wastage_sign, in_stock_equation=x.in_stock_equation, classification_status=x.classification_status
  FROM public.inv_movement_line s CROSS JOIN LATERAL public.inv_movement_resolve_line(s.tally_item_name,s.voucher_type,s.entry_mode,s.direction,s.voucher_shape,s.narration,s.godown,s.dest_godown,s.qty_orig,s.uom_orig) x
  WHERE s.movement_class IN ('processing_release','processing_output') AND l.id=s.id;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>12 THEN RAISE EXCEPTION 'rollback expected 12 lines, got %',n; END IF;
  DROP VIEW IF EXISTS public.v_inv_spray_processing_reconciliation;
  DROP FUNCTION IF EXISTS public.inv_movement_apply_processing_receipts(text,date,date);
  DELETE FROM public.inv_movement_class_rule WHERE note LIKE 'SPRAY1:%';
  -- classifier godown_regex clause and the column are left in place (inert when NULL). Registry row removal is a separate, owner-approved step.
END $rb$;
