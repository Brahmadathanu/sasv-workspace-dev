-- PREPARED integration only. The independent evaluator and queue use same canonical RM and PM requirement sources. No public report routing or migration yet.
CREATE OR REPLACE VIEW app_private.v_mrp_pm_requirement_components WITH (security_invoker=true) AS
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
        ) SELECT * FROM pm_plan_rows;
REVOKE ALL ON app_private.v_mrp_pm_requirement_components FROM PUBLIC,anon,authenticated;
GRANT SELECT ON app_private.v_mrp_pm_requirement_components TO authenticated,service_role;
-- PREPARED: canonical PM plan, actual residual stage and issue attribution. Consumer issue-ready/queue reservation corrections and tests required before deployment.
CREATE OR REPLACE VIEW public.v_mrp_pm_by_batch AS
 WITH pm_plan_rows AS (SELECT * FROM app_private.v_mrp_pm_requirement_components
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
            CASE WHEN count(distinct lower(trim(p.pm_uom)))=1 AND bool_and(p.pm_uom IS NOT NULL) THEN max(p.pm_uom) END AS pm_uom,
            CASE WHEN count(distinct lower(trim(p.pm_uom)))=1 AND bool_and(p.pm_uom IS NOT NULL AND p.planned_pm_qty IS NOT NULL AND p.planned_pm_qty>=0) THEN CASE WHEN bool_and(p.is_optional_pm) THEN sum(p.planned_pm_qty) ELSE sum(p.planned_pm_qty) FILTER(WHERE NOT p.is_optional_pm) END END AS planned_pm_qty,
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
    CASE WHEN pr.planned_pm_qty IS NULL OR lower(trim(pr.pm_uom)) IS DISTINCT FROM lower(trim(cu.code)) THEN NULL::numeric WHEN pr.primary_state IN ('FG_BULK','BOTTLED','MIXED') THEN pr.planned_pm_qty WHEN COALESCE(pi.allocation_approx_present,false) OR (pr.mixed_optionality AND pi.pm_stock_item_id IS NOT NULL) THEN NULL::numeric ELSE greatest(pr.planned_pm_qty-coalesce(pi.issued_pm_qty,0),0) END AS remaining_pm_qty,
    CASE WHEN pr.planned_pm_qty IS NULL OR lower(trim(pr.pm_uom)) IS DISTINCT FROM lower(trim(cu.code)) OR pr.primary_state IN ('FG_BULK','BOTTLED','MIXED') OR COALESCE(pi.allocation_approx_present,false) OR (pr.mixed_optionality AND pi.pm_stock_item_id IS NOT NULL) THEN NULL::numeric ELSE greatest(coalesce(pi.issued_pm_qty,0)-pr.planned_pm_qty,0) END AS over_issued_qty,
    pr.is_optional_pm,
    pr.is_override_pm,
    (pr.planned_pm_qty IS NULL OR lower(trim(pr.pm_uom)) IS DISTINCT FROM lower(trim(cu.code)) OR COALESCE(pi.allocation_approx_present, false) OR (pr.mixed_optionality AND pi.pm_stock_item_id IS NOT NULL)) AS allocation_approx_present,
    pi.first_issue_date,
    pi.last_issue_date,
    pi.issue_vouchers,
    pi.issue_source_keys
   FROM pm_plan_rollup pr LEFT JOIN inv_stock_item si ON si.id=pr.pm_stock_item_id LEFT JOIN inv_uom cu ON cu.id=si.default_uom_id
     LEFT JOIN pm_issued pi ON pi.product_id = pr.product_id AND pi.batch_number = pr.batch_number AND pi.pm_stock_item_id = pr.pm_stock_item_id;
CREATE OR REPLACE VIEW public.v_mrp_pm_by_batch_issue_ready AS
SELECT product_id,
    product_name,
    batch_number,
    bmr_id,
    primary_state,
    mode_used,
    expected_output_base_qty,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty AS planned_pm_qty_raw,
    issued_pm_qty,
    CASE WHEN upper(trim(pm_uom))='NOS' THEN ceil(planned_pm_qty) ELSE round(planned_pm_qty,3) END AS planned_pm_qty_issue,
    CASE WHEN primary_state IN ('FG_BULK','BOTTLED','MIXED') THEN CASE WHEN upper(trim(pm_uom))='NOS' THEN ceil(planned_pm_qty) ELSE round(planned_pm_qty,3) END
         WHEN allocation_approx_present OR issued_pm_qty IS NULL OR remaining_pm_qty IS NULL THEN NULL::numeric
         ELSE greatest((CASE WHEN upper(trim(pm_uom))='NOS' THEN ceil(planned_pm_qty) ELSE round(planned_pm_qty,3) END)-issued_pm_qty,0) END AS remaining_pm_qty_issue,
    CASE WHEN primary_state IN ('FG_BULK','BOTTLED','MIXED') OR allocation_approx_present OR issued_pm_qty IS NULL OR over_issued_qty IS NULL THEN NULL::numeric
         ELSE greatest(issued_pm_qty-(CASE WHEN upper(trim(pm_uom))='NOS' THEN ceil(planned_pm_qty) ELSE round(planned_pm_qty,3) END),0) END AS over_issued_qty_issue,
    is_optional_pm,
    is_override_pm,
    allocation_approx_present,
    first_issue_date,
    last_issue_date,
    issue_vouchers,
    issue_source_keys
   FROM v_mrp_pm_by_batch b;

CREATE OR REPLACE VIEW public.v_pm_reservation_priority_current_month AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), queue AS (
         SELECT q.month_start,
            q.queue_lane,
            q.priority_rank_v4,
            q.product_id,
            q.product_name,
            q.batch_number,
            q.primary_state,
            COALESCE(b.created_at, '1900-01-01 00:00:00'::timestamp without time zone) AS batch_created_at
           FROM v_production_priority_queue_current_month q
             LEFT JOIN bmr_details b ON b.product_id = q.product_id AND b.bn = q.batch_number
          WHERE q.month_start = (( SELECT params.month_start
                   FROM params))
        ), pm_lines AS (
         SELECT m.product_id,
            m.product_name,
            m.batch_number,
            m.primary_state,
            m.pm_stock_item_id,
            m.pm_name,
            m.pm_uom,
            m.planned_pm_qty_issue,
            m.issued_pm_qty,
            m.remaining_pm_qty_issue,
            COALESCE(m.is_optional_pm, false) AS is_optional_pm,
            COALESCE(m.is_override_pm, false) AS is_override_pm
           FROM v_mrp_pm_by_batch_issue_ready m
        ), pm_demand AS (
         SELECT l.product_id,
            l.product_name,
            l.batch_number,
            l.primary_state,
            l.pm_stock_item_id,
            l.pm_name,
            l.pm_uom,
            l.planned_pm_qty_issue,
            l.issued_pm_qty,
            l.is_optional_pm,
            l.is_override_pm,
                CASE
                    WHEN l.is_optional_pm THEN 0::numeric
                    ELSE COALESCE(l.remaining_pm_qty_issue,l.planned_pm_qty_issue)
                END AS required_from_stock_qty
           FROM pm_lines l
        ), pm_joined AS (
         SELECT q.month_start,
            q.queue_lane,
            q.priority_rank_v4,
            q.product_id,
            q.product_name,
            q.batch_number,
            q.primary_state,
            q.batch_created_at,
            d.pm_stock_item_id,
            d.pm_name,
            d.pm_uom,
            d.planned_pm_qty_issue,
            d.issued_pm_qty,
            d.required_from_stock_qty,
            d.is_optional_pm,
            d.is_override_pm
           FROM queue q
             JOIN pm_demand d ON d.product_id = q.product_id AND d.batch_number = q.batch_number
        ), pm_stock AS (
         SELECT s.inv_stock_item_id AS pm_stock_item_id,
            CASE WHEN count(*)=1 AND min(s.qty_value)>=0 THEN min(s.qty_value) END AS stock_qty_current
           FROM v_stock_current_by_item s
          WHERE s.source_kind = 'plm' GROUP BY s.inv_stock_item_id
        ), ordered AS (
         SELECT j.month_start,
            j.queue_lane,
            j.priority_rank_v4,
            j.product_id,
            j.product_name,
            j.batch_number,
            j.primary_state,
            j.batch_created_at,
            j.pm_stock_item_id,
            j.pm_name,
            j.pm_uom,
            j.planned_pm_qty_issue,
            j.issued_pm_qty,
            j.required_from_stock_qty,
            j.is_optional_pm,
            j.is_override_pm,
            CASE WHEN lower(trim(j.pm_uom))=lower(trim(cu.code)) THEN s.stock_qty_current END AS stock_qty_current,
            COALESCE(sum(j.required_from_stock_qty) OVER (PARTITION BY j.pm_stock_item_id,j.pm_uom ORDER BY j.queue_lane, j.batch_created_at, j.product_id, j.batch_number ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0::numeric) AS higher_priority_required_qty
           FROM pm_joined j
             LEFT JOIN pm_stock s ON s.pm_stock_item_id = j.pm_stock_item_id
             LEFT JOIN inv_stock_item si ON si.id=j.pm_stock_item_id LEFT JOIN inv_uom cu ON cu.id=si.default_uom_id
        ), final_calc AS (
         SELECT ordered.month_start,
            ordered.queue_lane,
            ordered.priority_rank_v4,
            ordered.product_id,
            ordered.product_name,
            ordered.batch_number,
            ordered.primary_state,
            ordered.batch_created_at,
            ordered.pm_stock_item_id,
            ordered.pm_name,
            ordered.pm_uom,
            ordered.planned_pm_qty_issue,
            ordered.issued_pm_qty,
            ordered.required_from_stock_qty,
            ordered.is_optional_pm,
            ordered.is_override_pm,
            ordered.stock_qty_current,
            ordered.higher_priority_required_qty,
            ordered.stock_qty_current - COALESCE(ordered.higher_priority_required_qty, 0::numeric) AS available_before_reservation,
            CASE WHEN ordered.is_optional_pm THEN 0::numeric WHEN ordered.stock_qty_current IS NOT NULL AND ordered.required_from_stock_qty IS NOT NULL THEN LEAST(ordered.required_from_stock_qty,GREATEST(ordered.stock_qty_current-ordered.higher_priority_required_qty,0)) END AS reserved_qty
           FROM ordered
        )
 SELECT month_start,
    queue_lane,
    priority_rank_v4,
    product_id,
    product_name,
    batch_number,
    primary_state,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty_issue,
    issued_pm_qty,
    required_from_stock_qty,
    is_optional_pm,
    is_override_pm,
    stock_qty_current,
    higher_priority_required_qty,
    available_before_reservation,
    reserved_qty,
    required_from_stock_qty - reserved_qty AS uncovered_qty,
    (NOT is_optional_pm AND (required_from_stock_qty IS NULL OR (required_from_stock_qty>0 AND (reserved_qty IS NULL OR required_from_stock_qty-reserved_qty>0)))) AS is_blocking_after_reservation
   FROM final_calc;

CREATE OR REPLACE VIEW public.v_batch_pm_readiness AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), pm_issue_diag AS (
         SELECT r.product_id,
            r.batch_number,
            CASE WHEN count(distinct lower(trim(r.pm_uom)))=1 AND bool_and(r.pm_uom IS NOT NULL AND r.planned_pm_qty_issue IS NOT NULL) THEN sum(r.planned_pm_qty_issue) END AS planned_pm_issue_sum,
            CASE WHEN count(distinct lower(trim(r.pm_uom)))=1 AND bool_and(r.pm_uom IS NOT NULL AND r.issued_pm_qty IS NOT NULL AND NOT r.allocation_approx_present) THEN sum(r.issued_pm_qty) END AS issued_pm_sum
           FROM v_mrp_pm_by_batch_issue_ready r
          WHERE r.primary_state = ANY (ARRAY['NOT_INITIATED'::text, 'WIP'::text, 'FG_BULK'::text, 'BOTTLED'::text, 'MIXED'::text])
          GROUP BY r.product_id, r.batch_number
        ), pm_reservation_gate AS (
         SELECT r.product_id,
            r.batch_number,
            count(*) FILTER (WHERE COALESCE(r.is_blocking_after_reservation, false) = true) AS pending_pm_lines,
            bool_or(COALESCE(r.is_blocking_after_reservation, false) = true AND COALESCE(r.is_optional_pm, false) = false) AS has_mandatory_pm_pending,
            bool_or(COALESCE(r.is_blocking_after_reservation, false) = true AND COALESCE(r.is_override_pm, false) = true) AS has_label_or_override_pending,
            bool_or(COALESCE(r.is_blocking_after_reservation, false) = true) AS has_pm_blocker
           FROM pm_reservation_snapshot_current_month r
          WHERE r.month_start = (( SELECT params.month_start
                   FROM params))
          GROUP BY r.product_id, r.batch_number
        )
 SELECT b.product_id,
    b.product_name,
    b.batch_number,
    b.primary_state,
    b.expected_output_base_qty,
    b.transferred_out_base_qty,
    b.in_system_base_qty_est,
    COALESCE(g.pending_pm_lines, 0::bigint) AS pending_pm_lines,
    COALESCE(g.has_mandatory_pm_pending, false) AS has_mandatory_pm_pending,
    COALESCE(g.has_label_or_override_pending, false) AS has_label_or_override_pending,
    d.planned_pm_issue_sum,
    d.issued_pm_sum,
        CASE
            WHEN b.primary_state IN ('FG_BULK','BOTTLED','MIXED') OR d.issued_pm_sum IS NULL OR d.planned_pm_issue_sum IS NULL OR d.planned_pm_issue_sum<=0 THEN NULL::numeric
            ELSE round(COALESCE(d.issued_pm_sum, 0::numeric) / NULLIF(d.planned_pm_issue_sum, 0::numeric), 4)
        END AS pm_issue_completion_ratio,
        CASE
            WHEN COALESCE(g.has_pm_blocker, false) = true THEN 'PM_BLOCKED'::text
            ELSE 'PM_OK'::text
        END AS pm_gate_status
   FROM v_batch_canonical_in_process b
     LEFT JOIN pm_issue_diag d ON d.product_id = b.product_id AND d.batch_number = b.batch_number
     LEFT JOIN pm_reservation_gate g ON g.product_id = b.product_id AND g.batch_number = b.batch_number;

CREATE OR REPLACE VIEW public.v_pm_blockers_priority_batches_current_month AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), pq AS (
         SELECT q.month_start,
            q.product_id,
            q.batch_number,
            q.primary_state,
            q.expected_output_base_qty,
            q.transferred_out_base_qty,
            q.in_system_base_qty_est,
            q.pm_gate_status,
            q.pending_pm_lines,
            q.has_mandatory_pm_pending,
            q.has_label_or_override_pending,
            q.pm_issue_completion_ratio,
            q.rm_gate_status,
            q.rm_pending_lines,
            q.rm_issue_completion_ratio,
            q.has_unassigned_rm_issues,
            q.candidate_supply_base_qty,
            q.is_pm_ok,
            q.is_pm_blocked,
            q.is_rm_ok_for_stage,
            q.total_risk_reduction_units,
            q.top_region,
            q.top_sku_id,
            q.top_risk_reduction_units,
            q.stage_rank,
            q.queue_lane,
            q.priority_rank_v3
           FROM v_production_priority_queue_current_month q
          WHERE q.month_start = (( SELECT params.month_start
                   FROM params))
        ), pm_lines AS (
         SELECT m.product_id,
            m.batch_number,
            m.primary_state,
            m.pm_stock_item_id,
            m.pm_name,
            m.pm_uom,
            m.planned_pm_qty_issue,
            m.issued_pm_qty,
            m.remaining_pm_qty_issue,
            m.over_issued_qty_issue,
            COALESCE(m.is_optional_pm, false) AS is_optional_pm,
            COALESCE(m.is_override_pm, false) AS is_override_pm,
            COALESCE(m.allocation_approx_present, false) AS allocation_approx_present,
            m.first_issue_date,
            m.last_issue_date,
            m.issue_vouchers,
            m.issue_source_keys,
            r.stock_qty_current AS stock_qty,
            r.uncovered_qty AS effective_shortage_qty,
            r.is_blocking_after_reservation
           FROM v_mrp_pm_by_batch_issue_ready m
             LEFT JOIN pm_reservation_snapshot_current_month r ON r.month_start = date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AND r.product_id = m.product_id AND r.batch_number = m.batch_number AND r.pm_stock_item_id = m.pm_stock_item_id
          WHERE COALESCE(m.is_optional_pm, false) = false
        )
 SELECT pq.month_start,
    pq.priority_rank_v3 AS priority_rank,
    pq.queue_lane,
    pq.product_id,
    pq.batch_number,
    pq.primary_state,
    pq.pm_gate_status,
    pq.stage_rank,
    pq.total_risk_reduction_units,
    pq.top_region,
    pq.top_sku_id,
    pq.top_risk_reduction_units,
    pm.pm_stock_item_id,
    pm.pm_name,
    pm.pm_uom,
    pm.planned_pm_qty_issue AS planned_pm_qty,
    pm.issued_pm_qty,
    pm.effective_shortage_qty AS remaining_pm_qty,
    pm.over_issued_qty_issue AS over_issued_qty,
    pm.is_optional_pm,
    pm.is_override_pm,
        CASE
            WHEN pm.effective_shortage_qty IS NULL THEN 'PM_EVIDENCE_REVIEW'::text
            WHEN pm.is_override_pm THEN 'LABEL_OR_OVERRIDE'::text
            ELSE 'MANDATORY'::text
        END AS pm_blocker_class,
    pm.allocation_approx_present,
    pm.first_issue_date,
    pm.last_issue_date,
    pm.issue_vouchers,
    pm.issue_source_keys,
    pm.stock_qty
   FROM pq
     JOIN pm_lines pm ON pm.product_id = pq.product_id AND pm.batch_number = pq.batch_number
  WHERE pm.is_blocking_after_reservation;
CREATE OR REPLACE VIEW periodic_private.v_independent_stage_material_evidence WITH (security_invoker=true) AS
-- READ-ONLY consolidated candidate. No physical-shortage/stoppage inference.
with rm_candidate as materialized (select * from public.v_mrp_rm_by_batch),
evidence as materialized (-- PREPARED evidence layer, not accepted management readiness. No DDL, no new master, no physical readiness claim.
-- This reads the canonical RM view after the planned in-place issue-grain correction;
-- for read-only preview substitute the SELECT body of canonical-rm-issue-grain-candidate.sql
-- into CTE candidate. Current-stage and later-stage evidence distinct; no monthly demand join.
with active as materialized (select product_id,batch_number,min(primary_state) primary_state,count(*) pipeline_rows,min(fg_bulk_on_hand_base_qty) bulk_qty from public.v_batch_canonical_in_process_keyed where primary_state<>'TRANSFERRED_ONLY' group by 1,2),
candidate as materialized (select * from rm_candidate),
stock as materialized (select inv_stock_item_id,count(*) n,min(qty_value) book_qty from v_stock_current_by_item where source_kind='rm' group by 1),
planned as materialized (select a.product_id,a.batch_number,c.rm_stock_item_id,c.rm_uom,c.planned_rm_qty,c.issued_rm_qty,c.remaining_rm_qty,c.allocation_approx,c.has_unassigned_issues,coalesce(f.is_semiprocess,false) semi,s.n stock_rows,s.book_qty,lower(trim(c.rm_uom)) is not distinct from lower(trim(u.code)) unit_match
 from active a join candidate c using(product_id,batch_number)
 left join v_stock_items_with_semiflag f on f.stock_item_id=c.rm_stock_item_id left join inv_stock_item i on i.id=c.rm_stock_item_id left join inv_uom u on u.id=i.default_uom_id left join stock s on s.inv_stock_item_id=c.rm_stock_item_id
 where a.primary_state='NOT_INITIATED' and c.planned_rm_qty>0 and not c.is_optional_rm and c.rm_procurement_mode='stock_required'),
gross as materialized (select rm_stock_item_id,rm_uom,sum(planned_rm_qty) gross_start_qty,count(distinct(product_id,batch_number)) batches from planned where unit_match and not allocation_approx and not has_unassigned_issues group by 1,2),
per_batch as (select p.product_id,p.batch_number,count(*) lines,bool_or(p.allocation_approx or p.has_unassigned_issues or p.issued_rm_qty is null or not p.unit_match) issue_or_unit_review,
 bool_or(p.semi) has_semi, bool_or(p.stock_rows is null or p.stock_rows<>1 or p.book_qty is null or p.book_qty<0) book_exception,
 bool_or(p.unit_match and p.stock_rows=1 and p.book_qty>=0 and p.book_qty<p.planned_rm_qty and not p.semi) gross_book_deficit,
 bool_or(p.unit_match and p.stock_rows=1 and p.book_qty>=0 and g.gross_start_qty>p.book_qty and not p.semi) aggregate_gross_contention,
 bool_or(p.issued_rm_qty>0) positive_gross_issue
 from planned p left join gross g using(rm_stock_item_id,rm_uom) group by 1,2),
classified as (select a.*,p.lines,p.issue_or_unit_review,p.has_semi,p.book_exception,p.gross_book_deficit,p.aggregate_gross_contention,p.positive_gross_issue,
 case when a.pipeline_rows<>1 then 'IDENTITY_REVIEW'
 when p.lines is null then 'NO_MANDATORY_STOCK_LINE_EVIDENCE'
 when p.issue_or_unit_review then 'ISSUE_OR_UOM_REVIEW'
 when p.positive_gross_issue then 'GROSS_ISSUE_RECONCILIATION_REQUIRED'
 when p.book_exception then 'BOOK_EVIDENCE_EXCEPTION'
 when p.has_semi then 'INTERNAL_SEMI_ROUTE_REVIEW'
 when p.gross_book_deficit then 'DIRECT_GROSS_BOOK_DEFICIT'
 when p.aggregate_gross_contention then 'START_POPULATION_GROSS_CONTENTION'
 else 'NO_GROSS_DEFICIT_OBSERVED_NOT_ALLOCATED' end reason
 from active a left join per_batch p using(product_id,batch_number) where a.primary_state='NOT_INITIATED'),
identity as materialized (
 select a.product_id,a.batch_number,count(b.id) bmr_rows,count(b.id) filter(where b.lifecycle_status='ACTIVE') active_bmr_rows
 from active a left join public.bmr_details b on b.product_id=a.product_id and b.bn=a.batch_number group by 1,2
), activity_kind as (
 select lower(trim(a.activity_name)) activity_key,count(distinct k.short_code) code_count,min(k.short_code) code
 from public.activities a left join public.activity_kinds k on k.id=a.kind_id group by 1
), activity as materialized (
 select a.product_id,a.batch_number,array_agg(distinct w.activity order by w.activity) filter(where w.activity is not null) activities,
 bool_or(k.code_count=1 and k.code in ('BTTLN','BOTLA','CAPMO','POUPA')) packing_observed,
 bool_or(k.code_count=1 and k.code='FPLSH') packaged_holding,
 bool_or(k.code_count=1 and k.code='INTST') intermediate_storage,
 bool_or(w.activity is not null and coalesce(k.code_count,0)<>1) activity_mapping_gap
 from active a left join public.v_wip_batches w using(product_id,batch_number)
 left join activity_kind k on k.activity_key=lower(trim(w.activity))
 group by 1,2
), route as materialized (
 select product_id,count(*) route_rows,min(readiness_status) route_status
 from costing.v_product_process_route_readiness where product_id in(select product_id from active) group by 1
), sku as materialized (
 select a.product_id,count(distinct s.id) filter(where s.is_active) active_skus,
        count(distinct s.id) filter(where not s.is_active) inactive_skus,
        count(distinct s.id) filter(where s.is_active and r.qty_required_unit_final>0 and not r.is_optional) active_skus_with_pm_basis,
        min(s.pack_size*p.conversion_to_base) filter(where s.is_active and s.pack_size*p.conversion_to_base>0) min_pack_base
 from(select distinct product_id from active) a join public.products p on p.id=a.product_id left join public.product_skus s on s.product_id=a.product_id left join public.v_sku_plm_requirement_unit r on r.sku_id=s.id group by 1
), corroboration as (
 select a.product_id,a.batch_number,a.primary_state,a.pipeline_rows,i.bmr_rows,i.active_bmr_rows,
 coalesce(r.route_status,'NO_CATALOGUE_RECORD') route_evidence,coalesce(r.route_rows,0) route_rows,
 w.activities,w.packing_observed,w.packaged_holding,w.intermediate_storage,w.activity_mapping_gap,
 sk.active_skus,sk.inactive_skus,sk.active_skus_with_pm_basis,sk.min_pack_base,a.bulk_qty,c.reason start_screen_reason,
 c.lines,c.issue_or_unit_review,c.has_semi,c.book_exception,c.gross_book_deficit,c.aggregate_gross_contention,c.positive_gross_issue,
 CASE
  WHEN a.pipeline_rows<>1 OR i.bmr_rows<>1 OR i.active_bmr_rows<>1 THEN 'IDENTITY_EXCEPTION'
  WHEN a.primary_state='NOT_INITIATED' THEN c.reason
  WHEN w.activity_mapping_gap THEN 'ACTIVITY_IDENTITY_EXCEPTION'
  WHEN w.packing_observed OR w.packaged_holding THEN 'RM_PRIOR_STAGE_EVIDENCE_REQUIRED'
  WHEN a.primary_state='WIP' AND w.intermediate_storage THEN 'ROUTINE_STORAGE_PENDING_RM_NOT_ESTABLISHED'
  WHEN a.primary_state IN('WIP','MIXED') THEN 'CURRENT_OPERATION_PENDING_RM_NOT_ESTABLISHED'
  WHEN a.primary_state IN('FG_BULK','BOTTLED') THEN 'HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED'
  ELSE 'STAGE_EVIDENCE_EXCEPTION' END AS rm_evidence_status,
 CASE
  WHEN a.pipeline_rows<>1 OR i.bmr_rows<>1 OR i.active_bmr_rows<>1 THEN 'IDENTITY_EXCEPTION'
  WHEN w.activity_mapping_gap THEN 'ACTIVITY_IDENTITY_EXCEPTION'
  WHEN w.packing_observed AND sk.active_skus=0 THEN 'CURRENT_PACKING_SKU_MASTER_GAP'
  WHEN w.packaged_holding THEN 'PACKAGED_HOLDING_STOCK_RECONCILIATION_REQUIRED'
  WHEN sk.active_skus>0 AND sk.active_skus_with_pm_basis=0 THEN 'PM_REQUIREMENT_MASTER_GAP'
  WHEN w.packing_observed THEN 'CURRENT_PACKING_RESIDUAL_COMMITMENT_REQUIRED'
  WHEN sk.active_skus=0 THEN 'PACKING_ROUTE_NOT_ESTABLISHED'
  WHEN a.primary_state='FG_BULK' AND a.bulk_qty>0 AND a.bulk_qty<sk.min_pack_base THEN 'BULK_BELOW_SMALLEST_ACTIVE_PACK'
  WHEN a.primary_state='BOTTLED' THEN 'PACKAGING_COMPLETION_NOT_ESTABLISHED'
  WHEN a.primary_state IN('FG_BULK','MIXED') THEN 'RESIDUAL_PACK_COMMITMENT_REQUIRED'
  WHEN a.primary_state IN('NOT_INITIATED','WIP') THEN 'LATER_PACK_REQUIREMENT_NOT_ESTABLISHED'
  ELSE 'STAGE_EVIDENCE_EXCEPTION' END AS pm_evidence_status
 from active a join identity i using(product_id,batch_number) join activity w using(product_id,batch_number)
 join sku sk using(product_id) left join route r using(product_id) left join classified c using(product_id,batch_number)
)
select *,NULL::boolean confirmed_physical_shortage,NULL::boolean confirmed_work_stoppage,
 (select max(as_of_date) from public.tally_rm_stock_snapshot) rm_book_as_of,
 (select max(as_of_date) from public.tally_plm_stock_snapshot) pm_book_as_of 
from corroboration),
pm_component as materialized (
select product_id,batch_number,primary_state,mode_used,pm_stock_item_id,pm_uom,
 sum(planned_pm_qty) filter(where not is_optional_pm) mandatory_qty,
 sum(planned_pm_qty) filter(where is_optional_pm) optional_qty
 from app_private.v_mrp_pm_requirement_components group by 1,2,3,4,5,6
),
stock as materialized (
 select source_kind,inv_stock_item_id,count(*) stock_rows,min(qty_value) book_qty
 from public.v_stock_current_by_item where source_kind in ('rm','plm') group by 1,2
),
rm_lines as materialized (
 select e.product_id,e.batch_number,e.primary_state,c.rm_stock_item_id,c.rm_uom,c.planned_rm_qty,c.issued_rm_qty,c.remaining_rm_qty,
 c.is_optional_rm,c.rm_procurement_mode,
 c.allocation_approx or c.has_unassigned_issues or c.issued_rm_qty is null or coalesce(c.over_issued_qty,0)>0 as issue_review,
 coalesce(f.is_semiprocess,false) semi,
 s.stock_rows,s.book_qty,coalesce(lower(trim(c.rm_uom))=lower(trim(u.code)),false) unit_match
 from evidence e join rm_candidate c using(product_id,batch_number)
 left join public.v_stock_items_with_semiflag f on f.stock_item_id=c.rm_stock_item_id
 left join public.inv_stock_item i on i.id=c.rm_stock_item_id left join public.inv_uom u on u.id=i.default_uom_id
 left join stock s on s.source_kind='rm' and s.inv_stock_item_id=c.rm_stock_item_id
),
rm_batch as (
 select product_id,batch_number,count(*) filter(where planned_rm_qty>0 and not is_optional_rm) mandatory_bom_lines,
 count(*) filter(where planned_rm_qty>0 and not is_optional_rm and remaining_rm_qty>0) recorded_bom_outstanding_lines,
 count(*) filter(where issue_review) rm_issue_review_lines,
 count(*) filter(where planned_rm_qty>0 and not is_optional_rm and remaining_rm_qty>0 and rm_procurement_mode='stock_required' and not semi and not issue_review and unit_match and stock_rows=1 and book_qty>=0 and book_qty<remaining_rm_qty) outstanding_book_deficit_lines,
 count(*) filter(where planned_rm_qty>0 and not is_optional_rm and (remaining_rm_qty is null or issue_review)) unresolved_outstanding_lines
 from rm_lines group by 1,2
),
pm_plan as materialized (
 select product_id,batch_number,pm_stock_item_id,pm_uom,
 case when lower(trim(pm_uom))='nos' then ceil(sum(mandatory_qty)) else round(sum(mandatory_qty),3) end gross_mandatory_qty,
 sum(mandatory_qty) mandatory_unrounded_qty,
 bool_or(mode_used='ACTUAL_BOTTLED') actual_bottled_component,
 bool_or(mode_used='FORECAST') forecast_component,bool_or(mode_used='EQUAL') equal_component
 from pm_component where mandatory_qty>0 group by 1,2,3,4
),
pm_stock_lines as materialized (
 select p.*,s.stock_rows,s.book_qty,coalesce(lower(trim(p.pm_uom))=lower(trim(u.code)),false) unit_match
 from pm_plan p left join public.inv_stock_item i on i.id=p.pm_stock_item_id left join public.inv_uom u on u.id=i.default_uom_id
 left join stock s on s.source_kind='plm' and s.inv_stock_item_id=p.pm_stock_item_id
),
pm_gross as (
 select pm_stock_item_id,pm_uom,sum(gross_mandatory_qty) aggregate_gross_qty
 from pm_stock_lines where unit_match group by 1,2
),
pm_batch as (
 select p.product_id,p.batch_number,count(*) pm_mandatory_lines,
 bool_or(actual_bottled_component) actual_bottled_component,bool_or(forecast_component) forecast_component,bool_or(equal_component) equal_component,
 count(*) filter(where not unit_match or stock_rows is distinct from 1 or book_qty is null or book_qty<0) pm_book_evidence_gaps,
 count(*) filter(where unit_match and stock_rows=1 and book_qty>=0 and book_qty<gross_mandatory_qty) pm_gross_book_deficit_lines,
 count(*) filter(where unit_match and stock_rows=1 and book_qty>=0 and book_qty<aggregate_gross_qty) pm_gross_population_contention_lines
 from pm_stock_lines p left join pm_gross g using(pm_stock_item_id,pm_uom) group by 1,2
),
uom_dict as (select lower(trim(code)) spelling,id unit_id from public.inv_uom union select lower(trim(tally_uom)),inv_uom_id from public.inv_tally_uom_alias),
uom_map as (select spelling,case when count(distinct unit_id)=1 then min(unit_id) end unit_id from uom_dict group by 1),
pm_issue_item as materialized (
 select u.product_id,u.bn_norm batch_number,u.stock_item_id,
 case when bool_and(not coalesce(u.is_allocation_approx,true) and coalesce(m.unit_id=i.default_uom_id,false) and u.qty_issued is not null and u.qty_issued>=0) then sum(u.qty_issued) end exact_recorded_qty
 from public.v_batch_pm_usage u join evidence e on e.product_id=u.product_id and e.batch_number=u.bn_norm
 left join public.inv_stock_item i on i.id=u.stock_item_id left join uom_map m on m.spelling=lower(trim(u.material_uom_raw)) group by 1,2,3
),
pm_net_screen as (
 select p.product_id,p.batch_number,
 count(*) filter(where i.stock_item_id is not null and i.exact_recorded_qty is null) matched_pm_issue_review_lines,
 count(*) filter(where i.exact_recorded_qty>p.gross_mandatory_qty) pm_recorded_issue_exceeds_gross_lines,
 count(*) filter(where (i.stock_item_id is null or i.exact_recorded_qty is not null) and p.unit_match and p.stock_rows=1 and p.book_qty>=0 and p.book_qty<greatest(p.gross_mandatory_qty-coalesce(i.exact_recorded_qty,0),0)) estimated_pm_net_book_deficit_lines
 from pm_stock_lines p left join pm_issue_item i on i.product_id=p.product_id and i.batch_number=p.batch_number and i.stock_item_id=p.pm_stock_item_id
 join evidence e on e.product_id=p.product_id and e.batch_number=p.batch_number where e.primary_state in ('NOT_INITIATED','WIP') and not coalesce(e.packing_observed,false)
 group by 1,2
),
pm_issues as (
 select e.product_id,e.batch_number,count(*) pm_usage_groups,
 count(*) filter(where coalesce(u.is_allocation_approx,true)) pm_approx_groups,
 count(*) filter(where m.unit_id is null or m.unit_id is distinct from i.default_uom_id or u.qty_issued is null) pm_issue_unit_gaps,
 count(*) filter(where not exists(select 1 from pm_plan p where p.product_id=e.product_id and p.batch_number=e.batch_number and p.pm_stock_item_id=u.stock_item_id)) pm_usage_outside_mandatory_plan_groups
 from evidence e join public.v_batch_pm_usage u on u.product_id=e.product_id and u.bn_norm=e.batch_number
 left join public.inv_stock_item i on i.id=u.stock_item_id left join uom_map m on m.spelling=lower(trim(u.material_uom_raw)) group by 1,2
)
select e.*,r.mandatory_bom_lines,r.recorded_bom_outstanding_lines,r.rm_issue_review_lines,r.outstanding_book_deficit_lines,r.unresolved_outstanding_lines,
 n.matched_pm_issue_review_lines,n.pm_recorded_issue_exceeds_gross_lines,n.estimated_pm_net_book_deficit_lines,
 p.pm_mandatory_lines,p.actual_bottled_component,p.forecast_component,p.equal_component,p.pm_book_evidence_gaps,p.pm_gross_book_deficit_lines,p.pm_gross_population_contention_lines,
 coalesce(i.pm_usage_groups,0) recorded_pm_usage_groups,coalesce(i.pm_approx_groups,0) pm_approx_groups,coalesce(i.pm_issue_unit_gaps,0) pm_issue_unit_gaps,coalesce(i.pm_usage_outside_mandatory_plan_groups,0) pm_usage_outside_mandatory_plan_groups,
 case when e.primary_state='NOT_INITIATED' then e.rm_evidence_status
 when e.primary_state in ('WIP','MIXED') then case when r.mandatory_bom_lines is null or r.mandatory_bom_lines=0 then 'WHOLE_BOM_BASIS_MISSING' when r.unresolved_outstanding_lines>0 or r.rm_issue_review_lines>0 then 'WHOLE_BOM_ISSUE_RECONCILIATION' when r.recorded_bom_outstanding_lines>0 then 'WHOLE_BOM_OUTSTANDING_OPERATION_UNCONFIRMED' else 'NO_RECORDED_BOM_OUTSTANDING_OPERATION_UNCONFIRMED' end
 else 'PRIOR_STAGE_RM_NOT_CURRENT_READINESS_EVIDENCE' end rm_planning_status,
 case when p.pm_mandatory_lines is null then 'PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS'
 when e.primary_state in ('NOT_INITIATED','WIP') and not coalesce(e.packing_observed,false) then 'LATER_STAGE_ESTIMATED_PM'
 when e.primary_state in ('FG_BULK','MIXED') then 'RESIDUAL_BULK_ESTIMATED_PM'
 when e.primary_state='BOTTLED' then 'BOTTLED_SECONDARY_GROSS_PM'
 else 'CURRENT_PACKING_COMMITMENT_UNCONFIRMED' end pm_planning_status
from evidence e left join rm_batch r using(product_id,batch_number)
left join pm_net_screen n using(product_id,batch_number) left join pm_batch p using(product_id,batch_number) left join pm_issues i using(product_id,batch_number);

REVOKE ALL ON periodic_private.v_independent_stage_material_evidence FROM PUBLIC,anon,authenticated;
