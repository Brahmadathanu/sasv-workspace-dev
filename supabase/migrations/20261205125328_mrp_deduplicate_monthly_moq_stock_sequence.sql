-- Keep one monthly stock recursion per material and UOM. Use the greatest
-- active minimum for projection, as in the existing procurement review
-- calculations. Overlapping policies still require master-data review.
SET LOCAL search_path TO public, pg_catalog;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE VIEW public.v_mrp_procurement_plan WITH (security_invoker = true) AS
WITH RECURSIVE h AS (
         SELECT v.horizon_start,
            v.horizon_end,
            v.overlay_run_id
           FROM v_mrp_horizon_active v
        ), moq AS (
         SELECT m.stock_item_id,
            m.material_kind,
            max(m.moq_qty) AS moq_qty,
            m.uom_id AS moq_uom_id
           FROM inv_stock_item_moq_policy m
          WHERE m.is_active = true AND (m.effective_from IS NULL OR m.effective_from <= CURRENT_DATE) AND (m.effective_to IS NULL OR m.effective_to >= CURRENT_DATE)
          GROUP BY m.stock_item_id, m.material_kind, m.uom_id
        ), base AS (
         SELECT g.material_kind,
            g.stock_item_id,
            g.stock_item_name,
            g.uom_id,
            g.uom_code,
            u.dimension_id AS uom_dimension_id,
            g.month_start,
            g.gross_required_qty AS gross_required_qty_pre_ceiling,
                CASE
                    WHEN u.dimension_id = 3 THEN ceil(g.gross_required_qty)
                    ELSE g.gross_required_qty
                END AS gross_required_qty_post_ceiling,
            u.dimension_id = 3 AND g.gross_required_qty <> ceil(g.gross_required_qty) AS gross_ceiling_applied,
            g.opening_qty_anchor,
            row_number() OVER (PARTITION BY g.material_kind, g.stock_item_id, g.uom_id ORDER BY g.month_start) AS month_seq,
            COALESCE(m.moq_qty, 0::numeric) AS moq_qty
           FROM v_mrp_material_month_grid g
             LEFT JOIN inv_uom u ON u.id = g.uom_id
             LEFT JOIN moq m ON m.material_kind = g.material_kind AND m.stock_item_id = g.stock_item_id AND m.moq_uom_id = g.uom_id
        ), rec AS (
         SELECT b.material_kind,
            b.stock_item_id,
            b.stock_item_name,
            b.uom_id,
            b.uom_code,
            b.uom_dimension_id,
            b.month_start,
            b.month_seq,
            b.gross_required_qty_pre_ceiling,
            b.gross_required_qty_post_ceiling,
            b.gross_ceiling_applied,
            b.moq_qty,
            b.opening_qty_anchor AS opening_qty,
            0::numeric AS carry_in_excess,
            GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) AS net_need_qty,
            GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) AS procure_qty_pre_ceiling,
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) / b.moq_qty) * b.moq_qty
                END AS procure_qty_post_ceiling,
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) / b.moq_qty) * b.moq_qty
                END AS procure_qty,
            GREATEST(0::numeric, b.opening_qty_anchor +
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) / b.moq_qty) * b.moq_qty
                END - b.gross_required_qty_post_ceiling) AS closing_qty,
            GREATEST(0::numeric, b.opening_qty_anchor +
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - b.opening_qty_anchor) / b.moq_qty) * b.moq_qty
                END - b.gross_required_qty_post_ceiling) AS carry_out_excess
           FROM base b
          WHERE b.month_seq = 1
        UNION ALL
         SELECT b.material_kind,
            b.stock_item_id,
            b.stock_item_name,
            b.uom_id,
            b.uom_code,
            b.uom_dimension_id,
            b.month_start,
            b.month_seq,
            b.gross_required_qty_pre_ceiling,
            b.gross_required_qty_post_ceiling,
            b.gross_ceiling_applied,
            b.moq_qty,
            r.closing_qty AS opening_qty,
            r.carry_out_excess AS carry_in_excess,
            GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) AS net_need_qty,
            GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) AS procure_qty_pre_ceiling,
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) / b.moq_qty) * b.moq_qty
                END AS procure_qty_post_ceiling,
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) / b.moq_qty) * b.moq_qty
                END AS procure_qty,
            GREATEST(0::numeric, r.closing_qty +
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) / b.moq_qty) * b.moq_qty
                END - b.gross_required_qty_post_ceiling) AS closing_qty,
            GREATEST(0::numeric, r.closing_qty +
                CASE
                    WHEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) = 0::numeric THEN 0::numeric
                    WHEN b.moq_qty IS NULL OR b.moq_qty <= 0::numeric THEN GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty)
                    ELSE ceil(GREATEST(0::numeric, b.gross_required_qty_post_ceiling - r.closing_qty) / b.moq_qty) * b.moq_qty
                END - b.gross_required_qty_post_ceiling) AS carry_out_excess
           FROM rec r
             JOIN base b ON b.material_kind = r.material_kind AND b.stock_item_id = r.stock_item_id AND b.uom_id = r.uom_id AND b.month_seq = (r.month_seq + 1)
        )
 SELECT material_kind,
    stock_item_id,
    stock_item_name,
    uom_id,
    uom_code,
    uom_dimension_id,
    month_start,
    opening_qty,
    gross_required_qty_pre_ceiling,
    gross_required_qty_post_ceiling,
    gross_required_qty_post_ceiling AS gross_required_qty,
    gross_ceiling_applied,
    net_need_qty,
    moq_qty,
    procure_qty_pre_ceiling,
    procure_qty_post_ceiling,
    procure_qty,
    closing_qty,
    carry_in_excess,
    carry_out_excess,
        CASE material_kind
            WHEN 'raw_material'::text THEN 1
            WHEN 'packaging_material'::text THEN 2
            ELSE 5
        END AS material_class_id
   FROM rec;
