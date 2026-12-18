-- PREPARED migration, not applied. Run only after final CI and deployment gate.
-- Use default production search_path while validating captured definitions.
SET LOCAL lock_timeout='5s';
DO $guard$ BEGIN
 IF md5(pg_get_viewdef('public.v_batch_pm_readiness'::regclass,true)) IS DISTINCT FROM '07f7ca0f1178946efc0f798bde3ab549' THEN RAISE EXCEPTION 'Definition changed: public.v_batch_pm_readiness'; END IF;
 IF md5(pg_get_viewdef('public.v_batch_rm_readiness'::regclass,true)) IS DISTINCT FROM '589ffa76b77d180f526b5cc92467e116' THEN RAISE EXCEPTION 'Definition changed: public.v_batch_rm_readiness'; END IF;
 IF md5(pg_get_viewdef('public.v_mrp_pm_by_batch'::regclass,true)) IS DISTINCT FROM 'fb85299d6675403b34debbe0886c43e2' THEN RAISE EXCEPTION 'Definition changed: public.v_mrp_pm_by_batch'; END IF;
 IF md5(pg_get_viewdef('public.v_mrp_pm_by_batch_issue_ready'::regclass,true)) IS DISTINCT FROM '7996ee1cf215c41465ee541261e5a1d1' THEN RAISE EXCEPTION 'Definition changed: public.v_mrp_pm_by_batch_issue_ready'; END IF;
 IF md5(pg_get_viewdef('public.v_mrp_rm_by_batch'::regclass,true)) IS DISTINCT FROM '5d088a29b28a87c007e81767969e0740' THEN RAISE EXCEPTION 'Definition changed: public.v_mrp_rm_by_batch'; END IF;
 IF md5(pg_get_viewdef('public.v_pm_blockers_priority_batches_current_month'::regclass,true)) IS DISTINCT FROM '1686b6f87d3430b6bfc115b5540a1ff7' THEN RAISE EXCEPTION 'Definition changed: public.v_pm_blockers_priority_batches_current_month'; END IF;
 IF md5(pg_get_viewdef('public.v_pm_reservation_priority_current_month'::regclass,true)) IS DISTINCT FROM '8c710b53c55dcfa5eb20ca9860a2536c' THEN RAISE EXCEPTION 'Definition changed: public.v_pm_reservation_priority_current_month'; END IF;
 IF md5(pg_get_viewdef('public.v_rm_blockers_priority_batches_current_month'::regclass,true)) IS DISTINCT FROM '6140131e477158470f4ab9c338082b87' THEN RAISE EXCEPTION 'Definition changed: public.v_rm_blockers_priority_batches_current_month'; END IF;
 IF md5(pg_get_viewdef('public.v_rm_reservation_priority_current_month'::regclass,true)) IS DISTINCT FROM '632367814a9f73f0863b679c3219e74e' THEN RAISE EXCEPTION 'Definition changed: public.v_rm_reservation_priority_current_month'; END IF;
 IF md5(pg_get_functiondef('public.refresh_material_status_snapshots_current_month()'::regprocedure)) IS DISTINCT FROM 'd118ffb79e4ed9bd84bd7ea0f2558b03' THEN RAISE EXCEPTION 'Definition changed: public.refresh_material_status_snapshots_current_month()'; END IF;
 IF md5(pg_get_functiondef('public.refresh_rm_status_from_reservation_current_month()'::regprocedure)) IS DISTINCT FROM 'c3856b7de6f1637e4f46b4c929a91225' THEN RAISE EXCEPTION 'Definition changed: public.refresh_rm_status_from_reservation_current_month()'; END IF;
 IF to_regclass('app_private.v_mrp_pm_requirement_components') IS NOT NULL OR to_regclass('periodic_private.v_independent_stage_material_evidence') IS NOT NULL THEN RAISE EXCEPTION 'New source name already exists'; END IF;
END $guard$;
-- PREPARED DDL only; must be regression tested before migration.
-- Preserve queue population and priority; unresolved issues retain conservative gross planning reservation, not actual remaining quantity.
-- No snapshot refresh here.
CREATE OR REPLACE VIEW public.v_mrp_rm_by_batch AS
-- PREPARED read-only SELECT body for in-place correction of public.v_mrp_rm_by_batch.
-- Not a migration or independent runtime source. Preserves existing direct BOM planning quantity formula pending loss-basis review.
-- Planned material repeated within same item/UOM/optionality is combined before joining issue evidence.
-- Normalization uses the existing inventory UOM dictionary and exact Tally UOM aliases only.
-- No guessed mass-volume conversion: incompatible or ambiguous observations remain NULL with discrepancy flags.
-- Planning remains planning; missing issue rows are not certified zero physical issuance.
WITH batches AS (
         SELECT b.id AS batch_id,
            b.product_id,
            p.item AS product_name,
            b.bn AS batch_number,
            b.batch_size,
            b.uom AS batch_uom,
            (EXISTS ( SELECT 1
                   FROM fg_bulk_stock fgs
                  WHERE ((fgs.product_id = b.product_id) AND (fgs.bn = b.bn) AND (fgs.qty_on_hand > (0)::numeric)))) AS has_bulk_stock,
            (EXISTS ( SELECT 1
                   FROM (bottled_stock_on_hand bs
                     JOIN product_skus ps ON ((ps.id = bs.sku_id)))
                  WHERE ((ps.product_id = b.product_id) AND (bs.batch_number = b.bn) AND (bs.on_hand > 0)))) AS has_bottled_stock,
                CASE
                    WHEN (EXISTS ( SELECT 1
                       FROM v_wip_batches w
                      WHERE ((w.product_id = b.product_id) AND (w.batch_number = b.bn)))) THEN 'IN_PROCESS'::text
                    WHEN (EXISTS ( SELECT 1
                       FROM bmr_card_not_initiated n
                      WHERE (n.bmr_id = b.id))) THEN 'NOT_INITIATED'::text
                    ELSE 'COMPLETED'::text
                END AS production_status
           FROM (( SELECT bmr_details.id,
                    bmr_details.item,
                    bmr_details.bn,
                    bmr_details.batch_size,
                    bmr_details.uom,
                    bmr_details.created_at,
                    bmr_details.product_id,
                    bmr_details.lifecycle_status
                   FROM bmr_details
                  WHERE (bmr_details.lifecycle_status = 'ACTIVE'::text)) b
             JOIN products p ON ((p.id = b.product_id)))
        ), rm_bom_planned_raw AS (
         SELECT bh.product_id,
            bt.batch_id,
            bt.product_name,
            bt.batch_number,
            bt.batch_size,
            bt.batch_uom,
            bt.production_status,
            bt.has_bulk_stock,
            bt.has_bottled_stock,
            l.stock_item_id AS rm_stock_item_id,
            isi.name AS rm_name,
            u.code AS rm_uom,
            bh.reference_output_qty,
            bh.process_loss_pct,
            l.qty_per_reference_output,
            l.wastage_pct,
            COALESCE(l.is_optional, false) AS is_optional_rm,
            COALESCE(isi.rm_procurement_mode, 'stock_required'::text) AS rm_procurement_mode,
            ((l.qty_per_reference_output * (bt.batch_size / NULLIF(bh.reference_output_qty, (0)::numeric))) * (((1)::numeric + COALESCE(bh.process_loss_pct, (0)::numeric)) + (COALESCE(l.wastage_pct, (0)::numeric) / 100.0))) AS planned_rm_qty
           FROM ((((rm_bom_header bh
             JOIN rm_bom_line l ON ((l.rm_bom_id = bh.id)))
             JOIN batches bt ON ((bt.product_id = bh.product_id)))
             LEFT JOIN inv_stock_item isi ON ((isi.id = l.stock_item_id)))
             LEFT JOIN inv_uom u ON ((u.id = l.uom_id)))
        ), rm_bom_planned AS (
          SELECT product_id,batch_id,product_name,batch_number,batch_size,batch_uom,production_status,has_bulk_stock,has_bottled_stock,
                 rm_stock_item_id,rm_name,rm_uom,is_optional_rm,rm_procurement_mode,sum(planned_rm_qty) AS planned_rm_qty,
                 count(*) OVER(PARTITION BY product_id,batch_id,rm_stock_item_id) AS material_groups
          FROM rm_bom_planned_raw
          GROUP BY product_id,batch_id,product_name,batch_number,batch_size,batch_uom,production_status,has_bulk_stock,has_bottled_stock,rm_stock_item_id,rm_name,rm_uom,is_optional_rm,rm_procurement_mode
        ), uom_dictionary AS (
          SELECT lower(trim(code)) AS spelling,id AS unit_id FROM inv_uom
          UNION SELECT lower(trim(tally_uom)),inv_uom_id FROM inv_tally_uom_alias
        ), uom_map AS (
          SELECT spelling,CASE WHEN count(DISTINCT unit_id)=1 THEN min(unit_id) END unit_id FROM uom_dictionary GROUP BY spelling
        ), issue_raw AS MATERIALIZED (
          SELECT u.*,m.unit_id,iu.code canonical_issue_unit,
                 COALESCE(isi.rm_procurement_mode,'stock_required'::text) AS rm_procurement_mode
          FROM v_batch_rm_usage u LEFT JOIN uom_map m ON m.spelling=lower(trim(u.material_uom_raw))
          LEFT JOIN inv_uom iu ON iu.id=m.unit_id LEFT JOIN inv_stock_item isi ON isi.id=u.stock_item_id
        ), issue_qty AS (
          SELECT product_id,min(product_name) product_name,bmr_id AS batch_id,min(bmr_bn_original) batch_number,
                 min(bmr_batch_size) bmr_batch_size,min(bmr_batch_uom) bmr_batch_uom,stock_item_id rm_stock_item_id,min(stock_item_name) rm_name,
                 CASE WHEN count(DISTINCT unit_id)=1 AND bool_and(unit_id IS NOT NULL) THEN min(canonical_issue_unit) END AS rm_uom_raw,
                 CASE WHEN count(DISTINCT unit_id)=1 AND bool_and(unit_id IS NOT NULL AND qty_issued IS NOT NULL) THEN sum(qty_issued) END AS issued_rm_qty,
                 bool_or(COALESCE(is_allocation_approx,true)) is_allocation_approx,min(first_issue_date) first_issue_date,max(last_issue_date) last_issue_date,
                 min(rm_procurement_mode) rm_procurement_mode,true issue_group_present
          FROM issue_raw GROUP BY product_id,bmr_id,stock_item_id
        ), issue_vouchers_unique AS (
          SELECT product_id,bmr_id,stock_item_id,array_agg(DISTINCT v ORDER BY v) voucher_numbers
          FROM issue_raw CROSS JOIN LATERAL unnest(voucher_numbers) v GROUP BY product_id,bmr_id,stock_item_id
        ), issue_keys_unique AS (
          SELECT product_id,bmr_id,stock_item_id,array_agg(DISTINCT k ORDER BY k) source_keys
          FROM issue_raw CROSS JOIN LATERAL unnest(source_keys) k GROUP BY product_id,bmr_id,stock_item_id
        ), rm_issues AS (
          SELECT i.*,v.voucher_numbers,k.source_keys
          FROM issue_qty i LEFT JOIN issue_vouchers_unique v ON v.product_id=i.product_id AND v.bmr_id=i.batch_id AND v.stock_item_id=i.rm_stock_item_id
          LEFT JOIN issue_keys_unique k ON k.product_id=i.product_id AND k.bmr_id=i.batch_id AND k.stock_item_id=i.rm_stock_item_id
        ), combined AS (
         SELECT COALESCE(p.product_id, i.product_id) AS product_id,
            COALESCE(p.product_name, i.product_name) AS product_name,
            COALESCE(p.batch_id, i.batch_id) AS batch_id,
            COALESCE(p.batch_number, i.batch_number) AS batch_number,
            COALESCE(p.batch_size, i.bmr_batch_size) AS batch_size,
            COALESCE(p.batch_uom, i.bmr_batch_uom) AS batch_uom,
            COALESCE(p.production_status, 'UNKNOWN'::text) AS production_status,
            COALESCE(p.has_bulk_stock, false) AS has_bulk_stock,
            COALESCE(p.has_bottled_stock, false) AS has_bottled_stock,
                CASE
                    WHEN (p.production_status IS NULL) THEN 'UNKNOWN'::text
                    WHEN (COALESCE(p.has_bulk_stock, false) AND COALESCE(p.has_bottled_stock, false)) THEN 'BULK_AND_BOTTLED'::text
                    WHEN COALESCE(p.has_bottled_stock, false) THEN 'BOTTLED_ONLY'::text
                    WHEN COALESCE(p.has_bulk_stock, false) THEN 'BULK_ONLY'::text
                    ELSE 'NONE'::text
                END AS inventory_state,
            COALESCE(p.rm_stock_item_id, i.rm_stock_item_id) AS rm_stock_item_id,
            COALESCE(p.rm_name, i.rm_name) AS rm_name,
            COALESCE(p.rm_uom, i.rm_uom_raw) AS rm_uom,
            COALESCE(p.planned_rm_qty, (0)::numeric) AS planned_rm_qty,
            CASE WHEN NOT COALESCE(i.issue_group_present,false) THEN 0::numeric
                 WHEN p.material_groups>1 OR (p.batch_id IS NOT NULL AND (i.rm_uom_raw IS NULL OR lower(trim(p.rm_uom)) IS DISTINCT FROM lower(trim(i.rm_uom_raw)))) THEN NULL::numeric
                 ELSE i.issued_rm_qty END AS issued_rm_qty,
            (COALESCE(i.is_allocation_approx,false) OR COALESCE(p.material_groups>1,false) OR
                 (COALESCE(i.issue_group_present,false) AND (i.issued_rm_qty IS NULL OR (p.batch_id IS NOT NULL AND lower(trim(p.rm_uom)) IS DISTINCT FROM lower(trim(i.rm_uom_raw)))))) AS allocation_approx,
            i.first_issue_date,
            i.last_issue_date,
            i.voucher_numbers,
            i.source_keys,
                CASE
                    WHEN COALESCE(p.material_groups>1,false) OR
                      (i.rm_stock_item_id IS NOT NULL AND (p.rm_stock_item_id IS NULL OR i.issued_rm_qty IS NULL OR lower(trim(p.rm_uom)) IS DISTINCT FROM lower(trim(i.rm_uom_raw)))) THEN true
                    ELSE false
                END AS has_unassigned_issues,
            COALESCE(p.is_optional_rm, false) AS is_optional_rm,
            COALESCE(p.rm_procurement_mode, i.rm_procurement_mode, 'stock_required'::text) AS rm_procurement_mode
           FROM (rm_bom_planned p
             FULL JOIN rm_issues i ON (((p.product_id = i.product_id) AND (p.batch_id = i.batch_id) AND (p.rm_stock_item_id = i.rm_stock_item_id))))
        )
 SELECT product_id,
    product_name,
    batch_id,
    batch_number,
    batch_size,
    batch_uom,
    production_status,
    inventory_state,
    has_bulk_stock,
    has_bottled_stock,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    CASE WHEN issued_rm_qty IS NOT NULL THEN GREATEST((planned_rm_qty-issued_rm_qty),0::numeric) END AS remaining_rm_qty,
    CASE WHEN issued_rm_qty IS NOT NULL THEN GREATEST((issued_rm_qty-planned_rm_qty),0::numeric) END AS over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    NULL::bigint AS bom_revision_id,
    NULL::text AS source_rule,
    last_issue_date AS last_issue_voucher_date,
    voucher_numbers AS issue_vouchers,
    NULL::jsonb AS rm_trace_path,
    is_optional_rm,
    rm_procurement_mode
   FROM combined
  WHERE (NOT (EXISTS ( SELECT 1
           FROM bmr_details x
          WHERE ((x.id = combined.batch_id) AND (x.lifecycle_status <> 'ACTIVE'::text)))));

CREATE OR REPLACE VIEW public.v_batch_rm_readiness AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), rm_base AS (
         SELECT m.product_id,
            max(m.batch_id) AS batch_id,
            m.batch_number,
            m.rm_stock_item_id,
            sum(COALESCE(m.planned_rm_qty, 0::numeric)) AS planned_rm_qty,
            CASE WHEN bool_and(m.issued_rm_qty IS NOT NULL) AND count(DISTINCT lower(trim(m.rm_uom)))=1 THEN sum(m.issued_rm_qty) END AS issued_rm_qty,
            CASE WHEN count(DISTINCT lower(trim(m.rm_uom)))=1 AND bool_and(m.rm_uom IS NOT NULL) THEN min(lower(trim(m.rm_uom))) END AS issue_unit,
            bool_or(COALESCE(m.has_unassigned_issues, false)) AS has_unassigned_issues,
            max(m.last_issue_voucher_date) AS last_issue_voucher_date
           FROM v_mrp_rm_by_batch m
          WHERE m.batch_number IS NOT NULL
          GROUP BY m.product_id, m.batch_number, m.rm_stock_item_id
        ), reservation AS (
         SELECT r.product_id,
            r.batch_number,
            r.rm_stock_item_id,
            bool_or(COALESCE(r.is_blocking_after_reservation, false)) AS is_blocking_after_reservation
           FROM rm_reservation_snapshot_current_month r
          WHERE r.month_start = (( SELECT params.month_start
                   FROM params))
          GROUP BY r.product_id, r.batch_number, r.rm_stock_item_id
        ), classified AS (
         SELECT b.product_id,
            b.batch_id,
            b.batch_number,
            b.rm_stock_item_id,
            b.planned_rm_qty,
            b.issued_rm_qty,
            b.issue_unit,
            b.has_unassigned_issues,
            b.last_issue_voucher_date,
            COALESCE(r.is_blocking_after_reservation, false) AS is_blocking_after_reservation
           FROM rm_base b
             LEFT JOIN reservation r ON r.product_id = b.product_id AND r.batch_number = b.batch_number AND r.rm_stock_item_id = b.rm_stock_item_id
        )
 SELECT product_id,
    batch_id,
    batch_number,
    count(*) FILTER (WHERE has_unassigned_issues = true OR is_blocking_after_reservation = true) AS rm_pending_lines,
    bool_or(has_unassigned_issues = true OR is_blocking_after_reservation = true) AS has_rm_pending,
    bool_or(has_unassigned_issues) AS has_unassigned_issues,
        CASE
            WHEN sum(COALESCE(planned_rm_qty, 0::numeric)) <= 0::numeric OR count(DISTINCT issue_unit)<>1 OR NOT bool_and(issue_unit IS NOT NULL AND issued_rm_qty IS NOT NULL AND NOT has_unassigned_issues) THEN NULL::numeric
            ELSE sum(COALESCE(issued_rm_qty, 0::numeric)) / NULLIF(sum(COALESCE(planned_rm_qty, 0::numeric)), 0::numeric)
        END AS rm_issue_completion_ratio,
        CASE
            WHEN bool_or(has_unassigned_issues = true) THEN 'RM_BLOCKED'::text
            WHEN bool_or(is_blocking_after_reservation = true) THEN 'RM_BLOCKED'::text
            ELSE 'RM_OK'::text
        END AS rm_gate_status,
    max(last_issue_voucher_date) AS last_issue_voucher_date
   FROM classified
  GROUP BY product_id, batch_id, batch_number;

CREATE OR REPLACE VIEW public.v_rm_reservation_priority_current_month AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), pq AS (
         SELECT q.month_start,
            q.queue_lane,
            q.priority_rank_v4,
            q.product_id,
            q.product_name,
            q.batch_number,
            q.primary_state,
            COALESCE(b.created_at, '1900-01-01 00:00:00'::timestamp without time zone) AS batch_created_at
           FROM app_private.mv_production_priority_queue_current_month q
             LEFT JOIN bmr_details b ON b.product_id = q.product_id AND b.bn = q.batch_number
          WHERE q.month_start = (( SELECT params.month_start
                   FROM params)) AND (q.primary_state = ANY (ARRAY['NOT_INITIATED'::text, 'WIP'::text, 'MIXED'::text]))
        ), rm_stock AS (
         SELECT s.inv_stock_item_id AS rm_stock_item_id,
            CASE WHEN count(*)=1 AND min(s.qty_value)>=0 THEN min(s.qty_value) END AS stock_qty_current
           FROM v_stock_current_by_item s WHERE s.source_kind='rm' GROUP BY s.inv_stock_item_id
        ), demand AS (
         SELECT pq.month_start,
            pq.queue_lane,
            pq.priority_rank_v4,
            pq.product_id,
            pq.product_name,
            pq.batch_number,
            pq.primary_state,
            m.batch_id,
            m.rm_stock_item_id,
            m.rm_name,
            m.rm_uom,
            COALESCE(m.planned_rm_qty, 0::numeric) AS planned_rm_qty,
            m.issued_rm_qty,
            COALESCE(m.is_optional_rm, false) AS is_optional_rm,
            COALESCE(m.rm_procurement_mode, 'stock_required'::text) AS rm_procurement_mode,
            COALESCE(m.has_unassigned_issues, false) AS has_unassigned_issues,
            CASE WHEN m.remaining_rm_qty IS NULL THEN greatest(m.planned_rm_qty,0::numeric) ELSE m.remaining_rm_qty END AS required_from_stock_qty,
            pq.batch_created_at
           FROM v_mrp_rm_by_batch m
             JOIN pq ON pq.product_id = m.product_id AND pq.batch_number = m.batch_number
          WHERE COALESCE(m.is_optional_rm, false) = false AND COALESCE(m.rm_procurement_mode, 'stock_required'::text) = 'stock_required'::text AND (m.remaining_rm_qty > 0::numeric OR COALESCE(m.has_unassigned_issues,false))
        ), ranked AS (
         SELECT d.month_start,
            d.queue_lane,
            d.priority_rank_v4,
            d.product_id,
            d.product_name,
            d.batch_number,
            d.primary_state,
            d.batch_id,
            d.rm_stock_item_id,
            d.rm_name,
            d.rm_uom,
            d.planned_rm_qty,
            d.issued_rm_qty,
            d.is_optional_rm,
            d.rm_procurement_mode,
            d.has_unassigned_issues,
            d.required_from_stock_qty,
            d.batch_created_at,
            CASE WHEN lower(trim(d.rm_uom))=lower(trim(cu.code)) THEN s.stock_qty_current END AS stock_qty_current,
            sum(d.required_from_stock_qty) OVER (PARTITION BY d.rm_stock_item_id,d.rm_uom ORDER BY d.batch_created_at, d.product_id, d.batch_number ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS higher_priority_required_qty
           FROM demand d
             LEFT JOIN rm_stock s ON s.rm_stock_item_id = d.rm_stock_item_id
             LEFT JOIN inv_stock_item si ON si.id=d.rm_stock_item_id LEFT JOIN inv_uom cu ON cu.id=si.default_uom_id
        )
 SELECT month_start,
    queue_lane,
    priority_rank_v4,
    product_id,
    product_name,
    batch_number,
    primary_state,
    batch_id,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    required_from_stock_qty,
    stock_qty_current,
    higher_priority_required_qty,
    stock_qty_current - COALESCE(higher_priority_required_qty, 0::numeric) AS available_before_reservation,
    CASE WHEN stock_qty_current IS NOT NULL THEN GREATEST(LEAST(required_from_stock_qty, GREATEST(stock_qty_current - COALESCE(higher_priority_required_qty, 0::numeric), 0::numeric)), 0::numeric) END AS reserved_qty,
    CASE WHEN stock_qty_current IS NOT NULL THEN GREATEST(required_from_stock_qty - GREATEST(LEAST(required_from_stock_qty, GREATEST(stock_qty_current - COALESCE(higher_priority_required_qty, 0::numeric), 0::numeric)), 0::numeric), 0::numeric) END AS uncovered_qty,
        CASE
            WHEN stock_qty_current IS NULL OR has_unassigned_issues THEN true
            WHEN GREATEST(required_from_stock_qty - GREATEST(LEAST(required_from_stock_qty, GREATEST(stock_qty_current - COALESCE(higher_priority_required_qty, 0::numeric), 0::numeric)), 0::numeric), 0::numeric) > 0::numeric THEN true
            ELSE false
        END AS is_blocking_after_reservation,
    has_unassigned_issues
   FROM ranked;

CREATE OR REPLACE VIEW public.v_rm_blockers_priority_batches_current_month AS
WITH params AS (
         SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start
        ), pq AS (
         SELECT q.month_start,
            q.product_id,
            q.batch_number,
            q.primary_state,
            q.rm_gate_status,
            q.rm_pending_lines,
            q.pm_gate_status,
            q.total_risk_reduction_units,
            q.stage_rank,
            q.queue_lane,
            q.priority_rank_v3
           FROM v_production_priority_queue_current_month q
          WHERE q.month_start = (( SELECT params.month_start
                   FROM params))
        ), rm_lines AS (
         SELECT m.product_id,
            m.batch_id,
            m.batch_number,
            m.rm_stock_item_id,
            m.rm_name,
            m.rm_uom,
            m.planned_rm_qty,
            m.issued_rm_qty,
            CASE WHEN m.remaining_rm_qty IS NULL OR m.has_unassigned_issues THEN NULL::numeric ELSE r.uncovered_qty END AS remaining_rm_qty,
            m.over_issued_qty,
            m.allocation_approx,
            (COALESCE(m.has_unassigned_issues,false) OR EXISTS ( SELECT 1
                   FROM mrp_rm_issue_lines il
                  WHERE il.product_id = m.product_id AND il.batch_number = m.batch_number AND il.rm_stock_item_id = m.rm_stock_item_id AND il.allocation_status = 'unassigned'::text)) AS has_unassigned_issues,
            m.last_issue_voucher_date,
            m.issue_vouchers,
            m.rm_trace_path,
            COALESCE(m.is_optional_rm, false) AS is_optional_rm,
            COALESCE(m.rm_procurement_mode, 'stock_required'::text) AS rm_procurement_mode,
            COALESCE(r.is_blocking_after_reservation, false) AS is_blocking_after_reservation,
            r.rm_stock_item_id IS NOT NULL AND r.stock_qty_current IS NULL AS stock_evidence_review
           FROM v_mrp_rm_by_batch m
             LEFT JOIN rm_reservation_snapshot_current_month r ON r.month_start = (( SELECT params.month_start
                   FROM params)) AND r.product_id = m.product_id AND r.batch_number = m.batch_number AND r.rm_stock_item_id = m.rm_stock_item_id
        )
 SELECT pq.month_start,
    pq.priority_rank_v3 AS priority_rank,
    pq.queue_lane,
    pq.product_id,
    pq.batch_number,
    pq.primary_state,
    pq.stage_rank,
    pq.rm_gate_status,
    pq.rm_pending_lines,
    pq.pm_gate_status,
    pq.total_risk_reduction_units,
    rl.batch_id,
    rl.rm_stock_item_id,
    rl.rm_name,
    rl.rm_uom,
    rl.planned_rm_qty,
    rl.issued_rm_qty,
    rl.remaining_rm_qty,
    rl.over_issued_qty,
    rl.allocation_approx,
    rl.has_unassigned_issues,
    rl.last_issue_voucher_date,
    rl.issue_vouchers,
    rl.rm_trace_path,
        CASE
            WHEN rl.has_unassigned_issues = true THEN 'RM_UNASSIGNED_ISSUE'::text
            WHEN rl.stock_evidence_review THEN 'RM_STOCK_EVIDENCE_REVIEW'::text
            WHEN COALESCE(rl.is_blocking_after_reservation, false) = true THEN 'RM_SHORTAGE'::text
            ELSE 'OTHER'::text
        END AS rm_blocker_class,
    rl.is_optional_rm,
    rl.rm_procurement_mode
   FROM pq
     JOIN rm_lines rl ON rl.product_id = pq.product_id AND rl.batch_number = pq.batch_number
  WHERE pq.rm_gate_status = 'RM_BLOCKED'::text AND (rl.has_unassigned_issues = true OR COALESCE(rl.is_blocking_after_reservation, false) = true);
CREATE OR REPLACE FUNCTION public.refresh_rm_status_from_reservation_current_month()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_month_start date := date_trunc('month', current_date)::date;
begin
  insert into public.rm_status_snapshot_current_month (
    month_start,
    product_id,
    batch_number,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    stock_qty,
    ready_stock_qty,
    receiving_stock_qty,
    effective_stock_qty,
    required_from_stock_qty,
    higher_priority_required_qty,
    available_before_reservation,
    reserved_qty,
    uncovered_qty,
    shortage_after_ready_qty,
    shortage_after_receiving_qty,
    is_optional_rm,
    rm_procurement_mode,
    has_unassigned_issues,
    is_blocking_line,
    rm_status_class,
    rm_status_reason,
    refreshed_at
  )
  with reservation_dedup as (
    select
      r.month_start,
      r.product_id,
      r.batch_number,
      r.rm_stock_item_id,
      max(r.rm_name) as rm_name,
      max(r.rm_uom) as rm_uom,
      max(coalesce(r.planned_rm_qty, 0)) as planned_rm_qty,
      case when bool_and(r.issued_rm_qty is not null) then max(r.issued_rm_qty) end as issued_rm_qty,
      bool_or(coalesce(r.has_unassigned_issues,false)) as canonical_issue_review,
      case when count(*)=1 AND min(r.stock_qty_current)>=0 then max(r.stock_qty_current) end as ready_stock_qty,
      max(coalesce(r.required_from_stock_qty, 0)) as required_from_stock_qty,
      max(coalesce(r.higher_priority_required_qty, 0)) as higher_priority_required_qty,
      max(coalesce(r.available_before_reservation, 0)) as available_before_reservation,
      case when count(*)=1 then max(r.reserved_qty) end as reserved_qty,
      case when count(*)=1 then max(r.uncovered_qty) end as uncovered_qty
    from public.rm_reservation_snapshot_current_month r
    where r.month_start = v_month_start
    group by
      r.month_start,
      r.product_id,
      r.batch_number,
      r.rm_stock_item_id
  ),
  receiving_stock as (
    select
      s.inv_stock_item_id as rm_stock_item_id,
      sum(coalesce(s.qty_value, 0)) as receiving_stock_qty
    from public.v_rm_rms_stock_current s
    where coalesce(s.mapping_status, '') = 'mapped'
      and lower(coalesce(s.stock_stage, '')) = 'receiving'
      and coalesce(s.qty_value, 0) > 0
      and s.inv_stock_item_id is not null
    group by s.inv_stock_item_id
  ),
  base as (
    select
      r.month_start,
      r.product_id,
      r.batch_number,
      r.rm_stock_item_id,
      r.rm_name,
      r.rm_uom,
      r.planned_rm_qty,
      r.issued_rm_qty,
      r.ready_stock_qty,
      coalesce(rs.receiving_stock_qty, 0) as receiving_stock_qty,
      r.required_from_stock_qty,
      r.higher_priority_required_qty,
      r.available_before_reservation,
      r.reserved_qty,
      r.uncovered_qty,
      false::boolean as is_optional_rm,
      'stock_required'::text as rm_procurement_mode,
      (r.canonical_issue_review OR public.rm_issue_actionable_exists(
        r.month_start,
        r.product_id,
        r.batch_number,
        r.rm_stock_item_id
      )) as has_actionable_issue
    from reservation_dedup r
    left join receiving_stock rs
      on rs.rm_stock_item_id = r.rm_stock_item_id
  ),
  scored as (
    select
      b.*,
      (b.ready_stock_qty + coalesce(b.receiving_stock_qty, 0)) as effective_stock_qty,
      case when not b.has_actionable_issue AND b.ready_stock_qty IS NOT NULL AND b.uncovered_qty IS NOT NULL then greatest(b.uncovered_qty,0) end as shortage_after_ready_qty,
      case when not b.has_actionable_issue AND b.ready_stock_qty IS NOT NULL AND b.uncovered_qty IS NOT NULL then greatest(b.uncovered_qty - greatest(b.receiving_stock_qty - greatest(b.higher_priority_required_qty - b.ready_stock_qty,0),0),0) end as shortage_after_receiving_qty
    from base b
  )
  select
    s.month_start,
    s.product_id,
    s.batch_number,
    s.rm_stock_item_id,
    s.rm_name,
    s.rm_uom,
    s.planned_rm_qty,
    s.issued_rm_qty,
    s.ready_stock_qty as stock_qty,
    s.ready_stock_qty,
    s.receiving_stock_qty,
    s.effective_stock_qty,
    s.required_from_stock_qty,
    s.higher_priority_required_qty,
    s.available_before_reservation,
    s.reserved_qty,
    s.uncovered_qty,
    s.shortage_after_ready_qty,
    s.shortage_after_receiving_qty,
    s.is_optional_rm,
    s.rm_procurement_mode,
    s.has_actionable_issue as has_unassigned_issues,
    (s.has_actionable_issue or s.ready_stock_qty IS NULL OR s.uncovered_qty IS NULL OR s.shortage_after_receiving_qty > 0) as is_blocking_line,
    case
      when s.has_actionable_issue then 'UNASSIGNED_ISSUE'
      when s.ready_stock_qty IS NULL OR s.uncovered_qty IS NULL then 'RM_STOCK_EVIDENCE_REVIEW'
      when s.shortage_after_receiving_qty > 0 then 'BLOCKING_SHORTAGE'
      when s.shortage_after_ready_qty > 0 and s.shortage_after_receiving_qty = 0 then 'RECEIVING_BACKED'
      else 'SUFFICIENT_STOCK_REQUIRED'
    end as rm_status_class,
    case
      when s.has_actionable_issue then 'Canonical issue discrepancy or actionable issue exists; shortage not established.'
      when s.ready_stock_qty IS NULL OR s.uncovered_qty IS NULL then 'Missing, negative or incompatible stock evidence; shortage not established.'
      when s.shortage_after_receiving_qty > 0 then 'Planning constraint after priority reservation of ready and receiving stock.'
      when s.shortage_after_ready_qty > 0 and s.shortage_after_receiving_qty = 0 then 'Covered using receiving stock pending preprocessing.'
      else 'Covered by ready stock.'
    end as rm_status_reason,
    now() as refreshed_at
  from scored s
  on conflict (month_start, product_id, batch_number, rm_stock_item_id)
  do update set
    rm_name = excluded.rm_name,
    rm_uom = excluded.rm_uom,
    planned_rm_qty = excluded.planned_rm_qty,
    issued_rm_qty = excluded.issued_rm_qty,
    stock_qty = excluded.stock_qty,
    ready_stock_qty = excluded.ready_stock_qty,
    receiving_stock_qty = excluded.receiving_stock_qty,
    effective_stock_qty = excluded.effective_stock_qty,
    required_from_stock_qty = excluded.required_from_stock_qty,
    higher_priority_required_qty = excluded.higher_priority_required_qty,
    available_before_reservation = excluded.available_before_reservation,
    reserved_qty = excluded.reserved_qty,
    uncovered_qty = excluded.uncovered_qty,
    shortage_after_ready_qty = excluded.shortage_after_ready_qty,
    shortage_after_receiving_qty = excluded.shortage_after_receiving_qty,
    is_optional_rm = excluded.is_optional_rm,
    rm_procurement_mode = excluded.rm_procurement_mode,
    has_unassigned_issues = excluded.has_unassigned_issues,
    is_blocking_line = excluded.is_blocking_line,
    rm_status_class = excluded.rm_status_class,
    rm_status_reason = excluded.rm_status_reason,
    refreshed_at = excluded.refreshed_at;

  delete from public.rm_status_snapshot_current_month s
  where s.month_start = v_month_start
    and not exists (
      select 1
      from (
        select
          r.month_start,
          r.product_id,
          r.batch_number,
          r.rm_stock_item_id
        from public.rm_reservation_snapshot_current_month r
        where r.month_start = v_month_start
        group by
          r.month_start,
          r.product_id,
          r.batch_number,
          r.rm_stock_item_id
      ) r
      where r.month_start = s.month_start
        and r.product_id = s.product_id
        and r.batch_number = s.batch_number
        and r.rm_stock_item_id = s.rm_stock_item_id
    );
end;
$function$
;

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

-- PREPARED: retain scheduled entry point, do not alter schedules or refresh source data here.
CREATE OR REPLACE FUNCTION public.refresh_material_status_snapshots_current_month()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_month_start date := date_trunc('month', current_date)::date;
begin
  perform set_config('statement_timeout', '10min', true);

  -- ============================================================
  -- PM STATUS SNAPSHOT: queue allocation evidence, not physical readiness
  -- ============================================================
  delete from public.pm_status_snapshot_current_month
  where month_start = v_month_start;

  insert into public.pm_status_snapshot_current_month (
    month_start,
    product_id,
    batch_number,
    primary_state,
    pm_stock_item_id,
    pm_name,
    pm_uom,
    planned_pm_qty,
    issued_pm_qty,
    stock_qty,
    required_from_stock_qty,
    higher_priority_required_qty,
    available_before_reservation,
    reserved_qty,
    uncovered_qty,
    is_optional_pm,
    is_override_pm,
    is_blocking_line,
    pm_status_class,
    pm_status_reason,
    refreshed_at
  )
  with pm_base as (
    select
      m.product_id,
      m.batch_number,
      max(m.primary_state) as primary_state,
      m.pm_stock_item_id,
      max(m.pm_name) as pm_name,
      max(m.pm_uom) as pm_uom,
      case when count(*)=1 then max(m.planned_pm_qty_issue) end as planned_pm_qty,
      case when count(*)=1 then max(m.issued_pm_qty) end as issued_pm_qty,
      bool_or(coalesce(m.allocation_approx_present,true)) as issue_review,
      bool_or(coalesce(m.is_optional_pm, false)) as is_optional_pm,
      bool_or(coalesce(m.is_override_pm, false)) as is_override_pm
    from public.v_mrp_pm_by_batch_issue_ready m
    where m.batch_number is not null
    group by m.product_id, m.batch_number, m.pm_stock_item_id
  ),
  pm_res as (
    select
      r.product_id,
      r.batch_number,
      r.pm_stock_item_id,
      max(r.primary_state) primary_state,
      case when count(*)=1 then max(r.stock_qty_current) end as stock_qty_current,
      case when count(*)=1 then max(r.required_from_stock_qty) end as required_from_stock_qty,
      case when count(*)=1 then max(r.higher_priority_required_qty) end as higher_priority_required_qty,
      case when count(*)=1 then max(r.available_before_reservation) end as available_before_reservation,
      case when count(*)=1 then max(r.reserved_qty) end as reserved_qty,
      case when count(*)=1 then max(r.uncovered_qty) end as uncovered_qty,
      bool_or(coalesce(r.is_blocking_after_reservation, true)) or count(*)<>1 as is_blocking_after_reservation
    from public.pm_reservation_snapshot_current_month r
    where r.month_start = v_month_start
    group by r.product_id, r.batch_number, r.pm_stock_item_id
  )
  select
    v_month_start,
    b.product_id,
    b.batch_number,
    b.primary_state,
    b.pm_stock_item_id,
    b.pm_name,
    b.pm_uom,
    b.planned_pm_qty,
    b.issued_pm_qty,
    r.stock_qty_current,
    r.required_from_stock_qty,
    r.higher_priority_required_qty,
    r.available_before_reservation,
    r.reserved_qty,
    r.uncovered_qty,
    b.is_optional_pm,
    b.is_override_pm,
    coalesce(r.is_blocking_after_reservation, false),
    case
      when b.is_optional_pm then 'OPTIONAL_PM'
      when r.pm_stock_item_id is null then 'NOT_IN_QUEUE_RESERVATION'
      when r.uncovered_qty is null then 'PM_EVIDENCE_REVIEW'
      when r.is_blocking_after_reservation and b.is_override_pm then 'LABEL_OR_OVERRIDE_BLOCKING'
      when r.is_blocking_after_reservation then 'BLOCKING_SHORTAGE'
      when b.is_optional_pm then 'OPTIONAL_PM'
      else 'SUFFICIENT_MANDATORY'
    end,
    case
      when b.is_optional_pm then 'Optional PM.'
      when r.pm_stock_item_id is null then 'No matching stage-compatible queue reservation; readiness is not established.'
      when r.uncovered_qty is null then 'Missing or incompatible allocation evidence; shortage not established.'
      when r.is_blocking_after_reservation and b.is_override_pm then 'Mandatory label / override planning allocation deficit.'
      when r.is_blocking_after_reservation then 'Mandatory PM shortage after reservation-aware allocation.'
      when b.is_optional_pm then 'Optional PM.'
      when b.issue_review then 'No gross planning deficit recorded; issue attribution requires reconciliation.'
      else 'No planning deficit in the matching queue reservation.'
    end,
    now()
  from pm_base b
  left join pm_res r
    on r.product_id = b.product_id
   and r.batch_number = b.batch_number
   and r.pm_stock_item_id = b.pm_stock_item_id AND r.primary_state=b.primary_state;

  -- Only the canonical reservation-to-status function may write the RM status snapshot.
  PERFORM public.refresh_rm_status_from_reservation_current_month();
END;
$function$;

DO $post$ BEGIN IF has_table_privilege('anon','app_private.v_mrp_pm_requirement_components','SELECT') OR has_table_privilege('authenticated','periodic_private.v_independent_stage_material_evidence','SELECT') OR has_table_privilege('anon','periodic_private.v_independent_stage_material_evidence','SELECT') THEN RAISE EXCEPTION 'Permission boundary failed'; END IF; END $post$;
