DO $$
BEGIN
 IF (SELECT array_agg(sku_id ORDER BY sku_id) FROM public.v_forecast_production_plan_godown) IS DISTINCT FROM ARRAY[1::bigint] THEN
   RAISE EXCEPTION 'Ineligible SKU reached production planning';
 END IF;
 IF (SELECT array_agg(product_id ORDER BY product_id) FROM public.v_product_bulk_consolidated_effective) IS DISTINCT FROM ARRAY[1::bigint]
    OR (SELECT final_make_qty FROM public.v_product_bulk_consolidated_effective) IS DISTINCT FROM 12::numeric THEN
   RAISE EXCEPTION 'Final production did not enforce eligibility and preserve valid overrides';
 END IF;
 IF (SELECT count(*) FROM public.production_qty_overrides) <> 5 THEN
   RAISE EXCEPTION 'Override history changed';
 END IF;
END
$$;
SELECT public.process_supply_rollup_refresh();
DO $$
BEGIN
 IF (SELECT count(*) FROM app_private.mv_system_plan_monthly) <> 1
    OR (SELECT count(*) FROM app_private.mv_bottled_rollup) <> 5
    OR (SELECT count(*) FROM public.supply_rollup_refresh_queue WHERE last_requested=last_run) <> 1 THEN
   RAISE EXCEPTION 'Queued refresh failed';
 END IF;
END
$$;
UPDATE public.product_skus SET is_active=false WHERE id=1;
SELECT public.process_supply_rollup_refresh();
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM app_private.mv_system_plan_monthly) THEN
   RAISE EXCEPTION 'SKU status change did not refresh the production rollup';
 END IF;
END
$$;
