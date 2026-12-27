-- Configure a verified line-to-item and receipt schedule before producing a
-- final purchase quantity. The existing MOQ projection remains useful on its own.
CREATE VIEW public.v_mrp_material_planning_stages
WITH (security_invoker = true) AS
SELECT p.month_start, p.material_kind, p.stock_item_id, p.stock_item_name,
       p.uom_id, p.uom_code, p.gross_required_qty_pre_ceiling AS gross_requirement_qty,
       p.gross_required_qty AS stock_model_consumption_qty,
       p.opening_qty, p.net_need_qty AS stock_adjusted_net_qty,
       p.moq_qty, p.procure_qty AS moq_adjusted_before_incoming_qty, p.closing_qty,
       NULL::numeric AS verified_incoming_supply_qty,
       NULL::numeric AS final_purchase_qty,
       'pending_verified_incoming_supply'::text AS final_purchase_status
FROM public.v_mrp_procurement_plan p;

CREATE VIEW public.v_mrp_packaging_filling_requirements
WITH (security_invoker = true) AS
WITH scheduled AS (
  SELECT f.horizon_start, f.product_id, f.sku_id, max(f.units_to_fill) AS units
  FROM public.mrp_plm_fill_plan_monthly f
  JOIN public.v_mrp_horizon_active h ON f.horizon_start BETWEEN h.horizon_start AND h.horizon_end
  GROUP BY f.horizon_start, f.product_id, f.sku_id
)
SELECT d.month_start, b.product_id, d.sku_id, bom.stock_item_id AS plm_stock_item_id,
       bom.stock_item_name, bom.uom_code, coalesce(bom.is_optional,false) AS is_optional,
       floor(d.net_production_qty) AS intended_fill_units,
       coalesce(s.units,0) AS scheduled_fill_units,
       floor(d.net_production_qty) * bom.qty_required_unit_final AS intended_packaging_qty,
       coalesce(s.units,0) * bom.qty_required_unit_final AS scheduled_packaging_qty,
       (floor(d.net_production_qty)-coalesce(s.units,0)) * bom.qty_required_unit_final
         AS packaging_gap_qty,
       bom.stock_item_id IS NULL AS missing_bom
FROM public.v_forecast_production_plan_net_sku d
JOIN public.v_sku_catalog_enriched b USING (sku_id)
JOIN public.v_mrp_horizon_active h ON d.month_start BETWEEN h.horizon_start AND h.horizon_end
LEFT JOIN public.v_sku_plm_requirement_unit bom USING (sku_id)
LEFT JOIN scheduled s ON (s.horizon_start,s.product_id,s.sku_id)=(d.month_start,b.product_id,d.sku_id)
WHERE d.net_production_qty >= 1 AND b.is_active AND b.status='Active';

REVOKE ALL ON public.v_mrp_material_planning_stages, public.v_mrp_packaging_filling_requirements FROM PUBLIC, anon;
GRANT SELECT ON public.v_mrp_material_planning_stages, public.v_mrp_packaging_filling_requirements TO authenticated, service_role;
