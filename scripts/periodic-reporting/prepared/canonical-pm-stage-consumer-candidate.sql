-- PREPARED: canonical PM plan, actual residual stage and issue attribution. Consumer issue-ready/queue reservation corrections and tests required before deployment.
CREATE OR REPLACE VIEW public.v_mrp_pm_by_batch AS
 WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS alloc_month
        ), batch_base AS (
         SELECT b.product_id,
            b.product_name,
            b.batch_number,
            b.bmr_id,
            b.primary_state,
            b.expected_output_base_qty,
                CASE
                    WHEN b.primary_state IN ('FG_BULK','MIXED') THEN COALESCE(b.fg_bulk_on_hand_base_qty, 0::numeric)
                    ELSE COALESCE(b.expected_output_base_qty, 0::numeric)
                END AS pm_planning_base_qty
           FROM v_batch_canonical_in_process_keyed b
          WHERE b.primary_state IN ('NOT_INITIATED','WIP','FG_BULK','MIXED') AND
                CASE
                    WHEN b.primary_state IN ('FG_BULK','MIXED') THEN COALESCE(b.fg_bulk_on_hand_base_qty, 0::numeric)
                    ELSE COALESCE(b.expected_output_base_qty, 0::numeric)
                END > 0::numeric
        ), sku_um AS (
         SELECT ps.product_id,
            ps.id AS sku_id,
            ps.pack_size * COALESCE(p.conversion_to_base, 1::numeric) AS net_per_unit_base
           FROM product_skus ps
             JOIN products p ON p.id = ps.product_id
          WHERE ps.is_active = true AND (ps.pack_size * COALESCE(p.conversion_to_base, 1::numeric)) > 0::numeric
        ), shares AS (
         SELECT s.product_id,
            s.sku_id,
            s.mode_used,
            s.share_ratio
           FROM v_product_sku_share_current_month s
             JOIN params p ON p.alloc_month = s.month_start
        ), baseline_units AS (
         SELECT b.product_id,
            b.product_name,
            b.batch_number,
            b.bmr_id,
            b.primary_state,
            b.expected_output_base_qty,
            b.pm_planning_base_qty,
            sh.mode_used,
            sh.sku_id,
            um.net_per_unit_base,
            GREATEST(floor(b.pm_planning_base_qty * sh.share_ratio / NULLIF(um.net_per_unit_base, 0::numeric))::integer, 0) AS units_to_fill
           FROM batch_base b
             JOIN shares sh ON sh.product_id = b.product_id
             JOIN sku_um um ON um.product_id = sh.product_id AND um.sku_id = sh.sku_id
        ), used_rollup AS (
         SELECT bu.product_id,
            bu.batch_number,
            sum(bu.units_to_fill::numeric * bu.net_per_unit_base) AS used_base_qty
           FROM baseline_units bu
          GROUP BY bu.product_id, bu.batch_number
        ), winner AS (
         SELECT DISTINCT ON (bu.product_id, bu.batch_number) bu.product_id,
            bu.batch_number,
            bu.sku_id AS winner_sku_id,
            bu.net_per_unit_base AS winner_um
           FROM baseline_units bu
          ORDER BY bu.product_id, bu.batch_number, bu.net_per_unit_base, bu.sku_id
        ), remainder_alloc AS (
         SELECT b.product_id,
            b.batch_number,
            GREATEST(b.pm_planning_base_qty - COALESCE(u.used_base_qty, 0::numeric), 0::numeric) AS remainder_base_qty,
            w.winner_sku_id,
            w.winner_um,
            GREATEST(floor((b.pm_planning_base_qty - COALESCE(u.used_base_qty, 0::numeric)) / NULLIF(w.winner_um, 0::numeric))::integer, 0) AS extra_units
           FROM batch_base b
             LEFT JOIN used_rollup u ON u.product_id = b.product_id AND u.batch_number = b.batch_number
             JOIN winner w ON w.product_id = b.product_id AND w.batch_number = b.batch_number
        ), final_sku_units_non_bottled AS (
         SELECT bu.product_id,
            bu.product_name,
            bu.batch_number,
            bu.bmr_id,
            bu.primary_state,
            bu.expected_output_base_qty,
            bu.pm_planning_base_qty,
            bu.mode_used,
            bu.sku_id,
            bu.net_per_unit_base,
                CASE
                    WHEN bu.sku_id = ra.winner_sku_id THEN bu.units_to_fill + ra.extra_units
                    ELSE bu.units_to_fill
                END AS units_to_fill_final
           FROM baseline_units bu
             JOIN remainder_alloc ra ON ra.product_id = bu.product_id AND ra.batch_number = bu.batch_number
        ), bottled_actual_units AS (
         SELECT b.product_id,
            b.product_name,
            b.batch_number,
            b.bmr_id,
            b.primary_state,
            b.expected_output_base_qty,
            COALESCE(b.bottled_on_hand_base_qty, 0::numeric) AS pm_planning_base_qty,
            'ACTUAL_BOTTLED'::text AS mode_used,
            bs.sku_id,
            bs.pack_size * COALESCE(p.conversion_to_base, 1::numeric) AS net_per_unit_base,
            GREATEST(floor(bs.on_hand::double precision)::integer, 0) AS units_to_fill_final
           FROM v_batch_canonical_in_process_keyed b
             JOIN bottled_stock_on_hand bs ON bs.batch_number = b.batch_number
             JOIN product_skus ps ON ps.id = bs.sku_id AND ps.product_id = b.product_id
             JOIN products p ON p.id = b.product_id
          WHERE b.primary_state IN ('BOTTLED','MIXED') AND COALESCE(bs.on_hand::numeric, 0::numeric) > 0::numeric
        ), final_sku_units AS (
         SELECT x.product_id,
            x.product_name,
            x.batch_number,
            x.bmr_id,
            x.primary_state,
            x.expected_output_base_qty,
            x.pm_planning_base_qty,
            x.mode_used,
            x.sku_id,
            x.net_per_unit_base,
            x.units_to_fill_final
           FROM final_sku_units_non_bottled x
        UNION ALL
         SELECT x.product_id,
            x.product_name,
            x.batch_number,
            x.bmr_id,
            x.primary_state,
            x.expected_output_base_qty,
            x.pm_planning_base_qty,
            x.mode_used,
            x.sku_id,
            x.net_per_unit_base,
            x.units_to_fill_final
           FROM bottled_actual_units x
        ), pm_plan_rows AS (
         SELECT f.product_id,
            f.product_name,
            f.batch_number,
            f.bmr_id,
            f.primary_state,
            f.expected_output_base_qty,
            f.mode_used,
            f.sku_id,
            f.units_to_fill_final,
            r.stock_item_id AS pm_stock_item_id,
            r.stock_item_name AS pm_name,
            r.uom_code AS pm_uom,
            COALESCE(r.is_optional, false) AS is_optional_pm,
            COALESCE(r.is_override, false) AS is_override_pm,
            f.units_to_fill_final::numeric * r.qty_required_unit_final AS planned_pm_qty
           FROM final_sku_units f
             JOIN v_sku_plm_requirement_unit r ON r.sku_id = f.sku_id
             LEFT JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = r.stock_item_id
          WHERE f.units_to_fill_final > 0 AND (f.mode_used <> 'ACTUAL_BOTTLED'::text OR (COALESCE(sic.subcategory_code, ''::text) = ANY (ARRAY['label'::text, 'monocarton'::text, 'corrugated_carton_box'::text, 'product_insert'::text, 'dangler'::text, 'assorted_packing'::text])))
        ), pm_plan_rollup AS (
         SELECT p.product_id,
            max(p.product_name) AS product_name,
            p.batch_number,
            max(p.bmr_id) AS bmr_id,
            max(p.primary_state) AS primary_state,
            max(p.expected_output_base_qty) AS expected_output_base_qty,
            max(p.mode_used) AS mode_used,
            p.pm_stock_item_id,
            max(p.pm_name) AS pm_name,
            max(p.pm_uom) AS pm_uom,
            CASE WHEN bool_and(p.is_optional_pm) THEN sum(p.planned_pm_qty) ELSE sum(p.planned_pm_qty) FILTER(WHERE NOT p.is_optional_pm) END AS planned_pm_qty,
            bool_and(p.is_optional_pm) AS is_optional_pm,
            bool_or(p.is_optional_pm) AND bool_or(NOT p.is_optional_pm) AS mixed_optionality,
            bool_or(p.is_override_pm) AS is_override_pm
           FROM pm_plan_rows p
          GROUP BY p.product_id, p.batch_number, p.pm_stock_item_id
        ), uom_dictionary as (
 SELECT lower(trim(code)) spelling,id unit_id FROM inv_uom
 UNION SELECT lower(trim(tally_uom)),inv_uom_id FROM inv_tally_uom_alias
), uom_map as (
 SELECT spelling,case when count(distinct unit_id)=1 then min(unit_id) end unit_id FROM uom_dictionary GROUP BY spelling
), pm_issued_base AS (
         SELECT u.product_id,
            u.bn_norm AS batch_number,
            u.stock_item_id AS pm_stock_item_id,
            CASE WHEN bool_and(coalesce(m.unit_id=i.default_uom_id,false) AND u.qty_issued IS NOT NULL AND u.qty_issued>=0) THEN sum(u.qty_issued) END AS issued_pm_qty,
            bool_or(COALESCE(u.is_allocation_approx, true) OR NOT coalesce(m.unit_id=i.default_uom_id,false) OR u.qty_issued IS NULL OR u.qty_issued<0) AS allocation_approx_present,
            min(u.first_issue_date) AS first_issue_date,
            max(u.last_issue_date) AS last_issue_date
           FROM v_batch_pm_usage u LEFT JOIN uom_map m ON m.spelling=lower(trim(u.material_uom_raw)) LEFT JOIN inv_stock_item i ON i.id=u.stock_item_id
          GROUP BY u.product_id, u.bn_norm, u.stock_item_id
        ), pm_issued_vouchers AS (
         SELECT u.product_id,
            u.bn_norm AS batch_number,
            u.stock_item_id AS pm_stock_item_id,
            array_agg(DISTINCT x.voucher_number) FILTER (WHERE x.voucher_number IS NOT NULL) AS issue_vouchers
           FROM v_batch_pm_usage u
             LEFT JOIN LATERAL unnest(u.voucher_numbers) x(voucher_number) ON true
          GROUP BY u.product_id, u.bn_norm, u.stock_item_id
        ), pm_issued_sources AS (
         SELECT u.product_id,
            u.bn_norm AS batch_number,
            u.stock_item_id AS pm_stock_item_id,
            array_agg(DISTINCT y.source_key) FILTER (WHERE y.source_key IS NOT NULL) AS issue_source_keys
           FROM v_batch_pm_usage u
             LEFT JOIN LATERAL unnest(u.source_keys) y(source_key) ON true
          GROUP BY u.product_id, u.bn_norm, u.stock_item_id
        ), pm_issued AS (
         SELECT b.product_id,
            b.batch_number,
            b.pm_stock_item_id,
            b.issued_pm_qty,
            b.allocation_approx_present,
            b.first_issue_date,
            b.last_issue_date,
            v.issue_vouchers,
            s.issue_source_keys
           FROM pm_issued_base b
             LEFT JOIN pm_issued_vouchers v ON v.product_id = b.product_id AND v.batch_number = b.batch_number AND v.pm_stock_item_id = b.pm_stock_item_id
             LEFT JOIN pm_issued_sources s ON s.product_id = b.product_id AND s.batch_number = b.batch_number AND s.pm_stock_item_id = b.pm_stock_item_id
        )
 SELECT pr.product_id,
    pr.product_name,
    pr.batch_number,
    pr.bmr_id,
    pr.primary_state,
    pr.mode_used,
    pr.expected_output_base_qty,
    pr.pm_stock_item_id,
    pr.pm_name,
    pr.pm_uom,
    pr.planned_pm_qty,
    CASE WHEN pi.pm_stock_item_id IS NULL THEN 0::numeric ELSE pi.issued_pm_qty END AS issued_pm_qty,
    CASE WHEN pr.primary_state IN ('FG_BULK','BOTTLED','MIXED') THEN pr.planned_pm_qty WHEN COALESCE(pi.allocation_approx_present,false) OR (pr.mixed_optionality AND pi.pm_stock_item_id IS NOT NULL) THEN NULL::numeric ELSE greatest(pr.planned_pm_qty-coalesce(pi.issued_pm_qty,0),0) END AS remaining_pm_qty,
    CASE WHEN pr.primary_state IN ('FG_BULK','BOTTLED','MIXED') OR COALESCE(pi.allocation_approx_present,false) OR (pr.mixed_optionality AND pi.pm_stock_item_id IS NOT NULL) THEN NULL::numeric ELSE greatest(coalesce(pi.issued_pm_qty,0)-pr.planned_pm_qty,0) END AS over_issued_qty,
    pr.is_optional_pm,
    pr.is_override_pm,
    (COALESCE(pi.allocation_approx_present, false) OR (pr.mixed_optionality AND pi.pm_stock_item_id IS NOT NULL)) AS allocation_approx_present,
    pi.first_issue_date,
    pi.last_issue_date,
    pi.issue_vouchers,
    pi.issue_source_keys
   FROM pm_plan_rollup pr
     LEFT JOIN pm_issued pi ON pi.product_id = pr.product_id AND pi.batch_number = pr.batch_number AND pi.pm_stock_item_id = pr.pm_stock_item_id;