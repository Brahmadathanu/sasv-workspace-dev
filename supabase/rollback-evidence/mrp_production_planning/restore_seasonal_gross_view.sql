BEGIN;
CREATE OR REPLACE VIEW public.v_mrp_material_gross_requirement_rm AS
WITH raw AS (
         SELECT 'raw_material'::text AS material_kind,
            p.month_start,
            p.rm_stock_item_id AS stock_item_id,
            p.required_uom_id AS source_uom_id,
                CASE
                    WHEN su.dimension_id = du.dimension_id THEN si.default_uom_id
                    ELSE p.required_uom_id
                END AS target_uom_id,
            p.final_required_pre_net_qty AS source_qty,
            p.seasonal_overlay_run_id,
            p.conversion_applied
           FROM v_mrp_rm_procurement_pre_net_purchase_form p
             JOIN inv_stock_item si ON si.id = p.rm_stock_item_id
             JOIN inv_uom su ON su.id = p.required_uom_id
             JOIN inv_uom du ON du.id = si.default_uom_id
        )
 SELECT material_kind,
    month_start,
    stock_item_id,
    target_uom_id AS uom_id,
    sum(source_qty * mrp_uom_factor_strict(source_uom_id, target_uom_id)) AS gross_required_qty,
    seasonal_overlay_run_id,
    bool_or(conversion_applied) AS conversion_applied
   FROM raw
  GROUP BY material_kind, month_start, stock_item_id, target_uom_id, seasonal_overlay_run_id;
COMMIT;
