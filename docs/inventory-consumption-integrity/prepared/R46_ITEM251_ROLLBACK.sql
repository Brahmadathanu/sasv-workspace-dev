-- Rollback of 20261211120000_inv_cinnamon_leaf_oil_default_uom_kg. NOT EXECUTED.
-- Sets item 251 back to L and re-resolves its two movements, which returns them to NO_CONVERSION (the R45 resolver guard keeps the
-- 21-Mar-2026 line UNCLASSIFIED while the unit is unresolved). Then removes the registry row.
DO $rb251$
DECLARE
  l_id bigint;
  n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(60120261205::bigint);
  IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status::text IN ('queued','running','in_progress'))
    OR EXISTS (SELECT 1 FROM cron.job WHERE jobid=77 AND active)
  THEN RAISE EXCEPTION 'rollback precondition failed'; END IF;
  SELECT id INTO l_id FROM public.inv_uom WHERE code='L';
  UPDATE public.inv_stock_item SET default_uom_id=l_id WHERE id=251;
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
  IF n<>2 OR EXISTS (SELECT 1 FROM public.inv_movement_line WHERE inv_stock_item_id=251 AND norm_status<>'NO_CONVERSION')
  THEN RAISE EXCEPTION 'rollback result unexpected'; END IF;
  DELETE FROM supabase_migrations.schema_migrations WHERE version='20261211120000';
END
$rb251$;
