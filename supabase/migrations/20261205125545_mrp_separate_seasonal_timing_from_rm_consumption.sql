-- The seasonal overlay apportions existing RM demand to purchase months.
-- The inventory consumption projection must use each BOM requirement once.
-- Preserve the overlay-run reference for readers of the gross interface.
SET LOCAL search_path TO public, pg_catalog;
SET LOCAL lock_timeout = '5s';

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
            p.baseline_required_qty AS source_qty,
            o.overlay_run_id AS seasonal_overlay_run_id,
            p.conversion_applied
           FROM v_mrp_rm_procurement_pre_net_baseline_purchase_form p
             LEFT JOIN v_mrp_rm_overlay_season_monthly_active o
               ON o.month_start = p.month_start AND o.rm_stock_item_id = p.rm_stock_item_id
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
