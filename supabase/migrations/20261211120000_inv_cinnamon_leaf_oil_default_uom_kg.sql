-- Cinnamon Leaf Oil (inv_stock_item 251): canonical default unit L -> Kg, then re-resolve its two movements.
-- Evidence (local, not in Git): Tally stock item master for all three years lists base unit Kg., and the Stock
-- Summary closing 2.9 Kg = opening 1 + inward 2 - outward 0.1. No density or Kg/L conversion is introduced.
-- Item 251 has no BOM, template, indent, purchase request, MRP, vendor-rate, invoice-group or UOM-map reference.
DO $uom251$
DECLARE
  kg bigint;
  n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'item 251 precondition failed: queue not idle or cron 77 active'; END IF;
  SELECT id INTO kg FROM public.inv_uom WHERE code='Kg';
  IF kg IS NULL THEN RAISE EXCEPTION 'Kg unit missing'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_stock_item i JOIN public.inv_uom u ON u.id=i.default_uom_id
                 WHERE i.id=251 AND i.name='Cinnamon Leaf Oil' AND u.code='L')
  THEN RAISE EXCEPTION 'item 251 is not Cinnamon Leaf Oil with default unit L'; END IF;
  IF (SELECT count(*) FROM public.inv_movement_line WHERE inv_stock_item_id=251)<>2
    OR (SELECT count(*) FROM public.inv_movement_line WHERE inv_stock_item_id=251 AND norm_status='NO_CONVERSION' AND uom_orig='Kg.')<>2
  THEN RAISE EXCEPTION 'item 251 movement population changed'; END IF;
  IF EXISTS (SELECT 1 FROM public.plm_bom_line WHERE stock_item_id=251)
    OR EXISTS (SELECT 1 FROM public.plm_tpl_line WHERE stock_item_id=251)
    OR EXISTS (SELECT 1 FROM public.proc_indent_line WHERE stock_item_id=251)
    OR EXISTS (SELECT 1 FROM public.proc_pr_line WHERE stock_item_id=251)
    OR EXISTS (SELECT 1 FROM public.inv_item_tally_uom_map WHERE inv_stock_item_id=251)
    OR EXISTS (SELECT 1 FROM public.inv_warehouse_receipt_invoice_group WHERE inv_stock_item_id=251)
    OR EXISTS (SELECT 1 FROM public.inv_rm_form_conversion WHERE consume_stock_item_id=251 OR purchase_stock_item_id=251)
  THEN RAISE EXCEPTION 'item 251 now has dependencies'; END IF;

  UPDATE public.inv_stock_item SET default_uom_id=kg WHERE id=251 AND default_uom_id<>kg;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'unit update count %',n; END IF;

  UPDATE public.inv_movement_line l SET
    qty_norm_signed=x.qty_norm_signed, uom_norm_id=x.uom_norm_id, uom_factor=x.uom_factor, norm_status=x.norm_status,
    rule_id=x.rule_id, movement_class=x.movement_class, consumption_sign=x.consumption_sign,
    replenishment_sign=x.replenishment_sign, wastage_sign=x.wastage_sign,
    in_stock_equation=x.in_stock_equation, classification_status=x.classification_status
  FROM public.inv_movement_line s
  CROSS JOIN LATERAL public.inv_movement_resolve_line(s.tally_item_name,s.voucher_type,s.entry_mode,s.direction,s.voucher_shape,
    s.narration,s.godown,s.dest_godown,s.qty_orig,s.uom_orig) x
  WHERE s.inv_stock_item_id=251 AND l.id=s.id;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>2 THEN RAISE EXCEPTION 're-resolve count %',n; END IF;

  IF EXISTS (SELECT 1 FROM public.inv_movement_line WHERE inv_stock_item_id=251 AND (norm_status<>'OK' OR uom_norm_id<>kg OR qty_norm_signed NOT IN (2,-0.1)
       OR consumption_sign<>0 OR replenishment_sign<>0 OR wastage_sign<>0))
  THEN RAISE EXCEPTION 'item 251 re-resolve result unexpected'; END IF;
END
$uom251$;
