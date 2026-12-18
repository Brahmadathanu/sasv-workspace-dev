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
