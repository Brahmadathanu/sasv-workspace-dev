-- Prepared in-place query-plan optimization only. No change to source rules or output.
CREATE OR REPLACE VIEW periodic_private.v_independent_stage_material_evidence WITH (security_invoker=true) AS
WITH rm_candidate AS MATERIALIZED (
         SELECT v_mrp_rm_by_batch.product_id,
            v_mrp_rm_by_batch.product_name,
            v_mrp_rm_by_batch.batch_id,
            v_mrp_rm_by_batch.batch_number,
            v_mrp_rm_by_batch.batch_size,
            v_mrp_rm_by_batch.batch_uom,
            v_mrp_rm_by_batch.production_status,
            v_mrp_rm_by_batch.inventory_state,
            v_mrp_rm_by_batch.has_bulk_stock,
            v_mrp_rm_by_batch.has_bottled_stock,
            v_mrp_rm_by_batch.rm_stock_item_id,
            v_mrp_rm_by_batch.rm_name,
            v_mrp_rm_by_batch.rm_uom,
            v_mrp_rm_by_batch.planned_rm_qty,
            v_mrp_rm_by_batch.issued_rm_qty,
            v_mrp_rm_by_batch.remaining_rm_qty,
            v_mrp_rm_by_batch.over_issued_qty,
            v_mrp_rm_by_batch.allocation_approx,
            v_mrp_rm_by_batch.has_unassigned_issues,
            v_mrp_rm_by_batch.bom_revision_id,
            v_mrp_rm_by_batch.source_rule,
            v_mrp_rm_by_batch.last_issue_voucher_date,
            v_mrp_rm_by_batch.issue_vouchers,
            v_mrp_rm_by_batch.rm_trace_path,
            v_mrp_rm_by_batch.is_optional_rm,
            v_mrp_rm_by_batch.rm_procurement_mode
           FROM public.v_mrp_rm_by_batch
           WHERE EXISTS (SELECT 1 FROM public.v_batch_canonical_in_process_keyed p
             WHERE p.primary_state<>'TRANSFERRED_ONLY' AND p.product_id=v_mrp_rm_by_batch.product_id AND p.batch_number=v_mrp_rm_by_batch.batch_number)
        ), evidence AS MATERIALIZED (
         WITH active AS MATERIALIZED (
                 SELECT v_batch_canonical_in_process_keyed.product_id,
                    v_batch_canonical_in_process_keyed.batch_number,
                    min(v_batch_canonical_in_process_keyed.primary_state) AS primary_state,
                    count(*) AS pipeline_rows,
                    min(v_batch_canonical_in_process_keyed.fg_bulk_on_hand_base_qty) AS bulk_qty
                   FROM v_batch_canonical_in_process_keyed
                  WHERE v_batch_canonical_in_process_keyed.primary_state <> 'TRANSFERRED_ONLY'::text
                  GROUP BY v_batch_canonical_in_process_keyed.product_id, v_batch_canonical_in_process_keyed.batch_number
                ), candidate AS NOT MATERIALIZED (
                 SELECT rm_candidate.product_id,
                    rm_candidate.product_name,
                    rm_candidate.batch_id,
                    rm_candidate.batch_number,
                    rm_candidate.batch_size,
                    rm_candidate.batch_uom,
                    rm_candidate.production_status,
                    rm_candidate.inventory_state,
                    rm_candidate.has_bulk_stock,
                    rm_candidate.has_bottled_stock,
                    rm_candidate.rm_stock_item_id,
                    rm_candidate.rm_name,
                    rm_candidate.rm_uom,
                    rm_candidate.planned_rm_qty,
                    rm_candidate.issued_rm_qty,
                    rm_candidate.remaining_rm_qty,
                    rm_candidate.over_issued_qty,
                    rm_candidate.allocation_approx,
                    rm_candidate.has_unassigned_issues,
                    rm_candidate.bom_revision_id,
                    rm_candidate.source_rule,
                    rm_candidate.last_issue_voucher_date,
                    rm_candidate.issue_vouchers,
                    rm_candidate.rm_trace_path,
                    rm_candidate.is_optional_rm,
                    rm_candidate.rm_procurement_mode
                   FROM rm_candidate
                ), stock AS MATERIALIZED (
                 SELECT v_stock_current_by_item.inv_stock_item_id,
                    count(*) AS n,
                    min(v_stock_current_by_item.qty_value) AS book_qty
                   FROM v_stock_current_by_item
                  WHERE v_stock_current_by_item.source_kind = 'rm'::text
                  GROUP BY v_stock_current_by_item.inv_stock_item_id
                ), planned AS MATERIALIZED (
                 SELECT a.product_id,
                    a.batch_number,
                    c.rm_stock_item_id,
                    c.rm_uom,
                    c.planned_rm_qty,
                    c.issued_rm_qty,
                    c.remaining_rm_qty,
                    c.allocation_approx,
                    c.has_unassigned_issues,
                    COALESCE(f.is_semiprocess, false) AS semi,
                    s.n AS stock_rows,
                    s.book_qty,
                    NOT lower(TRIM(BOTH FROM c.rm_uom)) IS DISTINCT FROM lower(TRIM(BOTH FROM u.code)) AS unit_match
                   FROM active a
                     JOIN candidate c USING (product_id, batch_number)
                     LEFT JOIN v_stock_items_with_semiflag f ON f.stock_item_id = c.rm_stock_item_id
                     LEFT JOIN inv_stock_item i_1 ON i_1.id = c.rm_stock_item_id
                     LEFT JOIN inv_uom u ON u.id = i_1.default_uom_id
                     LEFT JOIN stock s ON s.inv_stock_item_id = c.rm_stock_item_id
                  WHERE a.primary_state = 'NOT_INITIATED'::text AND c.planned_rm_qty > 0::numeric AND NOT c.is_optional_rm AND c.rm_procurement_mode = 'stock_required'::text
                ), gross AS MATERIALIZED (
                 SELECT planned.rm_stock_item_id,
                    planned.rm_uom,
                    sum(planned.planned_rm_qty) AS gross_start_qty,
                    count(DISTINCT ROW(planned.product_id, planned.batch_number)) AS batches
                   FROM planned
                  WHERE planned.unit_match AND NOT planned.allocation_approx AND NOT planned.has_unassigned_issues
                  GROUP BY planned.rm_stock_item_id, planned.rm_uom
                ), per_batch AS MATERIALIZED (
                 SELECT p_1.product_id,
                    p_1.batch_number,
                    count(*) AS lines,
                    bool_or(p_1.allocation_approx OR p_1.has_unassigned_issues OR p_1.issued_rm_qty IS NULL OR NOT p_1.unit_match) AS issue_or_unit_review,
                    bool_or(p_1.semi) AS has_semi,
                    bool_or(p_1.stock_rows IS NULL OR p_1.stock_rows <> 1 OR p_1.book_qty IS NULL OR p_1.book_qty < 0::numeric) AS book_exception,
                    bool_or(p_1.unit_match AND p_1.stock_rows = 1 AND p_1.book_qty >= 0::numeric AND p_1.book_qty < p_1.planned_rm_qty AND NOT p_1.semi) AS gross_book_deficit,
                    bool_or(p_1.unit_match AND p_1.stock_rows = 1 AND p_1.book_qty >= 0::numeric AND g.gross_start_qty > p_1.book_qty AND NOT p_1.semi) AS aggregate_gross_contention,
                    bool_or(p_1.issued_rm_qty > 0::numeric) AS positive_gross_issue
                   FROM planned p_1
                     LEFT JOIN gross g USING (rm_stock_item_id, rm_uom)
                  GROUP BY p_1.product_id, p_1.batch_number
                ), classified AS MATERIALIZED (
                 SELECT a.product_id,
                    a.batch_number,
                    a.primary_state,
                    a.pipeline_rows,
                    a.bulk_qty,
                    p_1.lines,
                    p_1.issue_or_unit_review,
                    p_1.has_semi,
                    p_1.book_exception,
                    p_1.gross_book_deficit,
                    p_1.aggregate_gross_contention,
                    p_1.positive_gross_issue,
                        CASE
                            WHEN a.pipeline_rows <> 1 THEN 'IDENTITY_REVIEW'::text
                            WHEN p_1.lines IS NULL THEN 'NO_MANDATORY_STOCK_LINE_EVIDENCE'::text
                            WHEN p_1.issue_or_unit_review THEN 'ISSUE_OR_UOM_REVIEW'::text
                            WHEN p_1.positive_gross_issue THEN 'GROSS_ISSUE_RECONCILIATION_REQUIRED'::text
                            WHEN p_1.book_exception THEN 'BOOK_EVIDENCE_EXCEPTION'::text
                            WHEN p_1.has_semi THEN 'INTERNAL_SEMI_ROUTE_REVIEW'::text
                            WHEN p_1.gross_book_deficit THEN 'DIRECT_GROSS_BOOK_DEFICIT'::text
                            WHEN p_1.aggregate_gross_contention THEN 'START_POPULATION_GROSS_CONTENTION'::text
                            ELSE 'NO_GROSS_DEFICIT_OBSERVED_NOT_ALLOCATED'::text
                        END AS reason
                   FROM active a
                     LEFT JOIN per_batch p_1 USING (product_id, batch_number)
                  WHERE a.primary_state = 'NOT_INITIATED'::text
                ), identity AS MATERIALIZED (
                 SELECT a.product_id,
                    a.batch_number,
                    count(b.id) AS bmr_rows,
                    count(b.id) FILTER (WHERE b.lifecycle_status = 'ACTIVE'::text) AS active_bmr_rows
                   FROM active a
                     LEFT JOIN bmr_details b ON b.product_id = a.product_id AND b.bn = a.batch_number
                  GROUP BY a.product_id, a.batch_number
                ), activity_kind AS MATERIALIZED (
                 SELECT lower(TRIM(BOTH FROM a.activity_name)) AS activity_key,
                    count(DISTINCT k.short_code) AS code_count,
                    min(k.short_code) AS code
                   FROM activities a
                     LEFT JOIN activity_kinds k ON k.id = a.kind_id
                  GROUP BY (lower(TRIM(BOTH FROM a.activity_name)))
                ), activity AS MATERIALIZED (
                 SELECT a.product_id,
                    a.batch_number,
                    array_agg(DISTINCT w.activity ORDER BY w.activity) FILTER (WHERE w.activity IS NOT NULL) AS activities,
                    bool_or(k.code_count = 1 AND (k.code = ANY (ARRAY['BTTLN'::text, 'BOTLA'::text, 'CAPMO'::text, 'POUPA'::text]))) AS packing_observed,
                    bool_or(k.code_count = 1 AND k.code = 'FPLSH'::text) AS packaged_holding,
                    bool_or(k.code_count = 1 AND k.code = 'INTST'::text) AS intermediate_storage,
                    bool_or(w.activity IS NOT NULL AND COALESCE(k.code_count, 0::bigint) <> 1) AS activity_mapping_gap
                   FROM active a
                     LEFT JOIN v_wip_batches w USING (product_id, batch_number)
                     LEFT JOIN activity_kind k ON k.activity_key = lower(TRIM(BOTH FROM w.activity))
                  GROUP BY a.product_id, a.batch_number
                ), route AS MATERIALIZED (
                 SELECT v_product_process_route_readiness.product_id,
                    count(*) AS route_rows,
                    min(v_product_process_route_readiness.readiness_status) AS route_status
                   FROM costing.v_product_process_route_readiness
                  WHERE (v_product_process_route_readiness.product_id IN ( SELECT active.product_id
                           FROM active))
                  GROUP BY v_product_process_route_readiness.product_id
                ), sku AS MATERIALIZED (
                 SELECT a.product_id,
                    count(DISTINCT s.id) FILTER (WHERE s.is_active) AS active_skus,
                    count(DISTINCT s.id) FILTER (WHERE NOT s.is_active) AS inactive_skus,
                    count(DISTINCT s.id) FILTER (WHERE s.is_active AND r_1.qty_required_unit_final > 0::numeric AND NOT r_1.is_optional) AS active_skus_with_pm_basis,
                    min(s.pack_size * p_1.conversion_to_base) FILTER (WHERE s.is_active AND (s.pack_size * p_1.conversion_to_base) > 0::numeric) AS min_pack_base
                   FROM ( SELECT DISTINCT active.product_id
                           FROM active) a
                     JOIN products p_1 ON p_1.id = a.product_id
                     LEFT JOIN product_skus s ON s.product_id = a.product_id
                     LEFT JOIN v_sku_plm_requirement_unit r_1 ON r_1.sku_id = s.id
                  GROUP BY a.product_id
                ), corroboration AS MATERIALIZED (
                 SELECT a.product_id,
                    a.batch_number,
                    a.primary_state,
                    a.pipeline_rows,
                    i_1.bmr_rows,
                    i_1.active_bmr_rows,
                    COALESCE(r_1.route_status, 'NO_CATALOGUE_RECORD'::text) AS route_evidence,
                    COALESCE(r_1.route_rows, 0::bigint) AS route_rows,
                    w.activities,
                    w.packing_observed,
                    w.packaged_holding,
                    w.intermediate_storage,
                    w.activity_mapping_gap,
                    sk.active_skus,
                    sk.inactive_skus,
                    sk.active_skus_with_pm_basis,
                    sk.min_pack_base,
                    a.bulk_qty,
                    c.reason AS start_screen_reason,
                    c.lines,
                    c.issue_or_unit_review,
                    c.has_semi,
                    c.book_exception,
                    c.gross_book_deficit,
                    c.aggregate_gross_contention,
                    c.positive_gross_issue,
                        CASE
                            WHEN a.pipeline_rows <> 1 OR i_1.bmr_rows <> 1 OR i_1.active_bmr_rows <> 1 THEN 'IDENTITY_EXCEPTION'::text
                            WHEN a.primary_state = 'NOT_INITIATED'::text THEN c.reason
                            WHEN w.activity_mapping_gap THEN 'ACTIVITY_IDENTITY_EXCEPTION'::text
                            WHEN w.packing_observed OR w.packaged_holding THEN 'RM_PRIOR_STAGE_EVIDENCE_REQUIRED'::text
                            WHEN a.primary_state = 'WIP'::text AND w.intermediate_storage THEN 'ROUTINE_STORAGE_PENDING_RM_NOT_ESTABLISHED'::text
                            WHEN a.primary_state = ANY (ARRAY['WIP'::text, 'MIXED'::text]) THEN 'CURRENT_OPERATION_PENDING_RM_NOT_ESTABLISHED'::text
                            WHEN a.primary_state = ANY (ARRAY['FG_BULK'::text, 'BOTTLED'::text]) THEN 'HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED'::text
                            ELSE 'STAGE_EVIDENCE_EXCEPTION'::text
                        END AS rm_evidence_status,
                        CASE
                            WHEN a.pipeline_rows <> 1 OR i_1.bmr_rows <> 1 OR i_1.active_bmr_rows <> 1 THEN 'IDENTITY_EXCEPTION'::text
                            WHEN w.activity_mapping_gap THEN 'ACTIVITY_IDENTITY_EXCEPTION'::text
                            WHEN w.packing_observed AND sk.active_skus = 0 THEN 'CURRENT_PACKING_SKU_MASTER_GAP'::text
                            WHEN w.packaged_holding THEN 'PACKAGED_HOLDING_STOCK_RECONCILIATION_REQUIRED'::text
                            WHEN sk.active_skus > 0 AND sk.active_skus_with_pm_basis = 0 THEN 'PM_REQUIREMENT_MASTER_GAP'::text
                            WHEN w.packing_observed THEN 'CURRENT_PACKING_RESIDUAL_COMMITMENT_REQUIRED'::text
                            WHEN sk.active_skus = 0 THEN 'PACKING_ROUTE_NOT_ESTABLISHED'::text
                            WHEN a.primary_state = 'FG_BULK'::text AND a.bulk_qty > 0::numeric AND a.bulk_qty < sk.min_pack_base THEN 'BULK_BELOW_SMALLEST_ACTIVE_PACK'::text
                            WHEN a.primary_state = 'BOTTLED'::text THEN 'PACKAGING_COMPLETION_NOT_ESTABLISHED'::text
                            WHEN a.primary_state = ANY (ARRAY['FG_BULK'::text, 'MIXED'::text]) THEN 'RESIDUAL_PACK_COMMITMENT_REQUIRED'::text
                            WHEN a.primary_state = ANY (ARRAY['NOT_INITIATED'::text, 'WIP'::text]) THEN 'LATER_PACK_REQUIREMENT_NOT_ESTABLISHED'::text
                            ELSE 'STAGE_EVIDENCE_EXCEPTION'::text
                        END AS pm_evidence_status
                   FROM active a
                     JOIN identity i_1 USING (product_id, batch_number)
                     JOIN activity w USING (product_id, batch_number)
                     JOIN sku sk USING (product_id)
                     LEFT JOIN route r_1 USING (product_id)
                     LEFT JOIN classified c USING (product_id, batch_number)
                )
         SELECT corroboration.product_id,
            corroboration.batch_number,
            corroboration.primary_state,
            corroboration.pipeline_rows,
            corroboration.bmr_rows,
            corroboration.active_bmr_rows,
            corroboration.route_evidence,
            corroboration.route_rows,
            corroboration.activities,
            corroboration.packing_observed,
            corroboration.packaged_holding,
            corroboration.intermediate_storage,
            corroboration.activity_mapping_gap,
            corroboration.active_skus,
            corroboration.inactive_skus,
            corroboration.active_skus_with_pm_basis,
            corroboration.min_pack_base,
            corroboration.bulk_qty,
            corroboration.start_screen_reason,
            corroboration.lines,
            corroboration.issue_or_unit_review,
            corroboration.has_semi,
            corroboration.book_exception,
            corroboration.gross_book_deficit,
            corroboration.aggregate_gross_contention,
            corroboration.positive_gross_issue,
            corroboration.rm_evidence_status,
            corroboration.pm_evidence_status,
            NULL::boolean AS confirmed_physical_shortage,
            NULL::boolean AS confirmed_work_stoppage,
            ( SELECT max(tally_rm_stock_snapshot.as_of_date) AS max
                   FROM tally_rm_stock_snapshot) AS rm_book_as_of,
            ( SELECT max(tally_plm_stock_snapshot.as_of_date) AS max
                   FROM tally_plm_stock_snapshot) AS pm_book_as_of
           FROM corroboration
        ), pm_component AS MATERIALIZED (
         SELECT v_mrp_pm_requirement_components.product_id,
            v_mrp_pm_requirement_components.batch_number,
            v_mrp_pm_requirement_components.primary_state,
            v_mrp_pm_requirement_components.mode_used,
            v_mrp_pm_requirement_components.pm_stock_item_id,
            v_mrp_pm_requirement_components.pm_uom,
            sum(v_mrp_pm_requirement_components.planned_pm_qty) FILTER (WHERE NOT v_mrp_pm_requirement_components.is_optional_pm) AS mandatory_qty,
            sum(v_mrp_pm_requirement_components.planned_pm_qty) FILTER (WHERE v_mrp_pm_requirement_components.is_optional_pm) AS optional_qty
           FROM app_private.v_mrp_pm_requirement_components
          GROUP BY v_mrp_pm_requirement_components.product_id, v_mrp_pm_requirement_components.batch_number, v_mrp_pm_requirement_components.primary_state, v_mrp_pm_requirement_components.mode_used, v_mrp_pm_requirement_components.pm_stock_item_id, v_mrp_pm_requirement_components.pm_uom
        ), stock AS MATERIALIZED (
         SELECT v_stock_current_by_item.source_kind,
            v_stock_current_by_item.inv_stock_item_id,
            count(*) AS stock_rows,
            min(v_stock_current_by_item.qty_value) AS book_qty
           FROM v_stock_current_by_item
          WHERE v_stock_current_by_item.source_kind = ANY (ARRAY['rm'::text, 'plm'::text])
          GROUP BY v_stock_current_by_item.source_kind, v_stock_current_by_item.inv_stock_item_id
        ), rm_lines AS MATERIALIZED (
         SELECT e_1.product_id,
            e_1.batch_number,
            e_1.primary_state,
            c.rm_stock_item_id,
            c.rm_uom,
            c.planned_rm_qty,
            c.issued_rm_qty,
            c.remaining_rm_qty,
            c.is_optional_rm,
            c.rm_procurement_mode,
            c.allocation_approx OR c.has_unassigned_issues OR c.issued_rm_qty IS NULL OR COALESCE(c.over_issued_qty, 0::numeric) > 0::numeric AS issue_review,
            COALESCE(f.is_semiprocess, false) AS semi,
            s.stock_rows,
            s.book_qty,
            COALESCE(lower(TRIM(BOTH FROM c.rm_uom)) = lower(TRIM(BOTH FROM u.code)), false) AS unit_match
           FROM evidence e_1
             JOIN rm_candidate c USING (product_id, batch_number)
             LEFT JOIN v_stock_items_with_semiflag f ON f.stock_item_id = c.rm_stock_item_id
             LEFT JOIN inv_stock_item i_1 ON i_1.id = c.rm_stock_item_id
             LEFT JOIN inv_uom u ON u.id = i_1.default_uom_id
             LEFT JOIN stock s ON s.source_kind = 'rm'::text AND s.inv_stock_item_id = c.rm_stock_item_id
        ), rm_batch AS MATERIALIZED (
         SELECT rm_lines.product_id,
            rm_lines.batch_number,
            count(*) FILTER (WHERE rm_lines.planned_rm_qty > 0::numeric AND NOT rm_lines.is_optional_rm) AS mandatory_bom_lines,
            count(*) FILTER (WHERE rm_lines.planned_rm_qty > 0::numeric AND NOT rm_lines.is_optional_rm AND rm_lines.remaining_rm_qty > 0::numeric) AS recorded_bom_outstanding_lines,
            count(*) FILTER (WHERE rm_lines.issue_review) AS rm_issue_review_lines,
            count(*) FILTER (WHERE rm_lines.planned_rm_qty > 0::numeric AND NOT rm_lines.is_optional_rm AND rm_lines.remaining_rm_qty > 0::numeric AND rm_lines.rm_procurement_mode = 'stock_required'::text AND NOT rm_lines.semi AND NOT rm_lines.issue_review AND rm_lines.unit_match AND rm_lines.stock_rows = 1 AND rm_lines.book_qty >= 0::numeric AND rm_lines.book_qty < rm_lines.remaining_rm_qty) AS outstanding_book_deficit_lines,
            count(*) FILTER (WHERE rm_lines.planned_rm_qty > 0::numeric AND NOT rm_lines.is_optional_rm AND (rm_lines.remaining_rm_qty IS NULL OR rm_lines.issue_review)) AS unresolved_outstanding_lines
           FROM rm_lines
          GROUP BY rm_lines.product_id, rm_lines.batch_number
        ), pm_plan AS MATERIALIZED (
         SELECT pm_component.product_id,
            pm_component.batch_number,
            pm_component.pm_stock_item_id,
            pm_component.pm_uom,
                CASE
                    WHEN lower(TRIM(BOTH FROM pm_component.pm_uom)) = 'nos'::text THEN ceil(sum(pm_component.mandatory_qty))
                    ELSE round(sum(pm_component.mandatory_qty), 3)
                END AS gross_mandatory_qty,
            sum(pm_component.mandatory_qty) AS mandatory_unrounded_qty,
            bool_or(pm_component.mode_used = 'ACTUAL_BOTTLED'::text) AS actual_bottled_component,
            bool_or(pm_component.mode_used = 'FORECAST'::text) AS forecast_component,
            bool_or(pm_component.mode_used = 'EQUAL'::text) AS equal_component
           FROM pm_component
          WHERE pm_component.mandatory_qty > 0::numeric
          GROUP BY pm_component.product_id, pm_component.batch_number, pm_component.pm_stock_item_id, pm_component.pm_uom
        ), pm_stock_lines AS MATERIALIZED (
         SELECT p_1.product_id,
            p_1.batch_number,
            p_1.pm_stock_item_id,
            p_1.pm_uom,
            p_1.gross_mandatory_qty,
            p_1.mandatory_unrounded_qty,
            p_1.actual_bottled_component,
            p_1.forecast_component,
            p_1.equal_component,
            s.stock_rows,
            s.book_qty,
            COALESCE(lower(TRIM(BOTH FROM p_1.pm_uom)) = lower(TRIM(BOTH FROM u.code)), false) AS unit_match
           FROM pm_plan p_1
             LEFT JOIN inv_stock_item i_1 ON i_1.id = p_1.pm_stock_item_id
             LEFT JOIN inv_uom u ON u.id = i_1.default_uom_id
             LEFT JOIN stock s ON s.source_kind = 'plm'::text AND s.inv_stock_item_id = p_1.pm_stock_item_id
        ), pm_gross AS MATERIALIZED (
         SELECT pm_stock_lines.pm_stock_item_id,
            pm_stock_lines.pm_uom,
            sum(pm_stock_lines.gross_mandatory_qty) AS aggregate_gross_qty
           FROM pm_stock_lines
          WHERE pm_stock_lines.unit_match
          GROUP BY pm_stock_lines.pm_stock_item_id, pm_stock_lines.pm_uom
        ), pm_batch AS MATERIALIZED (
         SELECT p_1.product_id,
            p_1.batch_number,
            count(*) AS pm_mandatory_lines,
            bool_or(p_1.actual_bottled_component) AS actual_bottled_component,
            bool_or(p_1.forecast_component) AS forecast_component,
            bool_or(p_1.equal_component) AS equal_component,
            count(*) FILTER (WHERE NOT p_1.unit_match OR p_1.stock_rows IS DISTINCT FROM 1 OR p_1.book_qty IS NULL OR p_1.book_qty < 0::numeric) AS pm_book_evidence_gaps,
            count(*) FILTER (WHERE p_1.unit_match AND p_1.stock_rows = 1 AND p_1.book_qty >= 0::numeric AND p_1.book_qty < p_1.gross_mandatory_qty) AS pm_gross_book_deficit_lines,
            count(*) FILTER (WHERE p_1.unit_match AND p_1.stock_rows = 1 AND p_1.book_qty >= 0::numeric AND p_1.book_qty < g.aggregate_gross_qty) AS pm_gross_population_contention_lines
           FROM pm_stock_lines p_1
             LEFT JOIN pm_gross g USING (pm_stock_item_id, pm_uom)
          GROUP BY p_1.product_id, p_1.batch_number
        ), uom_dict AS (
         SELECT lower(TRIM(BOTH FROM inv_uom.code)) AS spelling,
            inv_uom.id AS unit_id
           FROM inv_uom
        UNION
         SELECT lower(TRIM(BOTH FROM inv_tally_uom_alias.tally_uom)) AS lower,
            inv_tally_uom_alias.inv_uom_id
           FROM inv_tally_uom_alias
        ), uom_map AS MATERIALIZED (
         SELECT uom_dict.spelling,
                CASE
                    WHEN count(DISTINCT uom_dict.unit_id) = 1 THEN min(uom_dict.unit_id)
                    ELSE NULL::bigint
                END AS unit_id
           FROM uom_dict
          GROUP BY uom_dict.spelling
        ), pm_issue_item AS MATERIALIZED (
         SELECT u.product_id,
            u.bn_norm AS batch_number,
            u.stock_item_id,
                CASE
                    WHEN bool_and(NOT COALESCE(u.is_allocation_approx, true) AND COALESCE(m.unit_id = i_1.default_uom_id, false) AND u.qty_issued IS NOT NULL AND u.qty_issued >= 0::numeric) THEN sum(u.qty_issued)
                    ELSE NULL::numeric
                END AS exact_recorded_qty
           FROM v_batch_pm_usage u
             JOIN evidence e_1 ON e_1.product_id = u.product_id AND e_1.batch_number = u.bn_norm
             LEFT JOIN inv_stock_item i_1 ON i_1.id = u.stock_item_id
             LEFT JOIN uom_map m ON m.spelling = lower(TRIM(BOTH FROM u.material_uom_raw))
          GROUP BY u.product_id, u.bn_norm, u.stock_item_id
        ), pm_net_screen AS MATERIALIZED (
         SELECT p_1.product_id,
            p_1.batch_number,
            count(*) FILTER (WHERE i_1.stock_item_id IS NOT NULL AND i_1.exact_recorded_qty IS NULL) AS matched_pm_issue_review_lines,
            count(*) FILTER (WHERE i_1.exact_recorded_qty > p_1.gross_mandatory_qty) AS pm_recorded_issue_exceeds_gross_lines,
            count(*) FILTER (WHERE (i_1.stock_item_id IS NULL OR i_1.exact_recorded_qty IS NOT NULL) AND p_1.unit_match AND p_1.stock_rows = 1 AND p_1.book_qty >= 0::numeric AND p_1.book_qty < GREATEST(p_1.gross_mandatory_qty - COALESCE(i_1.exact_recorded_qty, 0::numeric), 0::numeric)) AS estimated_pm_net_book_deficit_lines
           FROM pm_stock_lines p_1
             LEFT JOIN pm_issue_item i_1 ON i_1.product_id = p_1.product_id AND i_1.batch_number = p_1.batch_number AND i_1.stock_item_id = p_1.pm_stock_item_id
             JOIN evidence e_1 ON e_1.product_id = p_1.product_id AND e_1.batch_number = p_1.batch_number
          WHERE (e_1.primary_state = ANY (ARRAY['NOT_INITIATED'::text, 'WIP'::text])) AND NOT COALESCE(e_1.packing_observed, false)
          GROUP BY p_1.product_id, p_1.batch_number
        ), pm_issues AS MATERIALIZED (
         SELECT e_1.product_id,
            e_1.batch_number,
            count(*) AS pm_usage_groups,
            count(*) FILTER (WHERE COALESCE(u.is_allocation_approx, true)) AS pm_approx_groups,
            count(*) FILTER (WHERE m.unit_id IS NULL OR m.unit_id IS DISTINCT FROM i_1.default_uom_id OR u.qty_issued IS NULL) AS pm_issue_unit_gaps,
            count(*) FILTER (WHERE NOT (EXISTS ( SELECT 1
                   FROM pm_plan p_1
                  WHERE p_1.product_id = e_1.product_id AND p_1.batch_number = e_1.batch_number AND p_1.pm_stock_item_id = u.stock_item_id))) AS pm_usage_outside_mandatory_plan_groups
           FROM evidence e_1
             JOIN v_batch_pm_usage u ON u.product_id = e_1.product_id AND u.bn_norm = e_1.batch_number
             LEFT JOIN inv_stock_item i_1 ON i_1.id = u.stock_item_id
             LEFT JOIN uom_map m ON m.spelling = lower(TRIM(BOTH FROM u.material_uom_raw))
          GROUP BY e_1.product_id, e_1.batch_number
        )
 SELECT e.product_id,
    e.batch_number,
    e.primary_state,
    e.pipeline_rows,
    e.bmr_rows,
    e.active_bmr_rows,
    e.route_evidence,
    e.route_rows,
    e.activities,
    e.packing_observed,
    e.packaged_holding,
    e.intermediate_storage,
    e.activity_mapping_gap,
    e.active_skus,
    e.inactive_skus,
    e.active_skus_with_pm_basis,
    e.min_pack_base,
    e.bulk_qty,
    e.start_screen_reason,
    e.lines,
    e.issue_or_unit_review,
    e.has_semi,
    e.book_exception,
    e.gross_book_deficit,
    e.aggregate_gross_contention,
    e.positive_gross_issue,
    e.rm_evidence_status,
    e.pm_evidence_status,
    e.confirmed_physical_shortage,
    e.confirmed_work_stoppage,
    e.rm_book_as_of,
    e.pm_book_as_of,
    r.mandatory_bom_lines,
    r.recorded_bom_outstanding_lines,
    r.rm_issue_review_lines,
    r.outstanding_book_deficit_lines,
    r.unresolved_outstanding_lines,
    n.matched_pm_issue_review_lines,
    n.pm_recorded_issue_exceeds_gross_lines,
    n.estimated_pm_net_book_deficit_lines,
    p.pm_mandatory_lines,
    p.actual_bottled_component,
    p.forecast_component,
    p.equal_component,
    p.pm_book_evidence_gaps,
    p.pm_gross_book_deficit_lines,
    p.pm_gross_population_contention_lines,
    COALESCE(i.pm_usage_groups, 0::bigint) AS recorded_pm_usage_groups,
    COALESCE(i.pm_approx_groups, 0::bigint) AS pm_approx_groups,
    COALESCE(i.pm_issue_unit_gaps, 0::bigint) AS pm_issue_unit_gaps,
    COALESCE(i.pm_usage_outside_mandatory_plan_groups, 0::bigint) AS pm_usage_outside_mandatory_plan_groups,
        CASE
            WHEN e.primary_state = 'NOT_INITIATED'::text THEN e.rm_evidence_status
            WHEN e.primary_state = ANY (ARRAY['WIP'::text, 'MIXED'::text]) THEN
            CASE
                WHEN r.mandatory_bom_lines IS NULL OR r.mandatory_bom_lines = 0 THEN 'WHOLE_BOM_BASIS_MISSING'::text
                WHEN r.unresolved_outstanding_lines > 0 OR r.rm_issue_review_lines > 0 THEN 'WHOLE_BOM_ISSUE_RECONCILIATION'::text
                WHEN r.recorded_bom_outstanding_lines > 0 THEN 'WHOLE_BOM_OUTSTANDING_OPERATION_UNCONFIRMED'::text
                ELSE 'NO_RECORDED_BOM_OUTSTANDING_OPERATION_UNCONFIRMED'::text
            END
            ELSE 'PRIOR_STAGE_RM_NOT_CURRENT_READINESS_EVIDENCE'::text
        END AS rm_planning_status,
        CASE
            WHEN p.pm_mandatory_lines IS NULL THEN 'PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS'::text
            WHEN (e.primary_state = ANY (ARRAY['NOT_INITIATED'::text, 'WIP'::text])) AND NOT COALESCE(e.packing_observed, false) THEN 'LATER_STAGE_ESTIMATED_PM'::text
            WHEN e.primary_state = ANY (ARRAY['FG_BULK'::text, 'MIXED'::text]) THEN 'RESIDUAL_BULK_ESTIMATED_PM'::text
            WHEN e.primary_state = 'BOTTLED'::text THEN 'BOTTLED_SECONDARY_GROSS_PM'::text
            ELSE 'CURRENT_PACKING_COMMITMENT_UNCONFIRMED'::text
        END AS pm_planning_status
   FROM evidence e
     LEFT JOIN rm_batch r USING (product_id, batch_number)
     LEFT JOIN pm_net_screen n USING (product_id, batch_number)
     LEFT JOIN pm_batch p USING (product_id, batch_number)
     LEFT JOIN pm_issues i USING (product_id, batch_number);
