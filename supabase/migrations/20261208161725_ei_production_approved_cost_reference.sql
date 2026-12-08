-- EI-only read contracts. All private helpers are callable only by their owner.
-- The exact preimages used by rollback must match the installed public contracts.
DO $$
BEGIN
  IF md5(pg_get_functiondef('public.get_mis_production_value_summary(date,date)'::regprocedure))
       <> '22713fb1ffd29fc2d0006903360d7964'
    OR md5(pg_get_functiondef('public.ei_management_alerts()'::regprocedure))
       <> '89031ef3e03a4de82ec07e2f0e25716c' THEN
    RAISE EXCEPTION 'EI production or alerts live function has drifted from rollback preimage';
  END IF;
END
$$;
CREATE FUNCTION app_private.ei_production_cost_reference(p_cutoff date)
RETURNS TABLE(run_id bigint, period_start date, valuation_date date, approved_at timestamptz)
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  WITH designation AS (
    SELECT DISTINCT ON (d.refresh_run_id)
           d.refresh_run_id, d.period_start, d.designation, d.designated_at, d.id
    FROM costing.costing_run_designation d
    WHERE d.designated_at < (p_cutoff + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
    ORDER BY d.refresh_run_id, d.designated_at DESC, d.id DESC
  ), approved_period AS (
    SELECT DISTINCT ON (d.period_start)
           r.id, d.period_start, r.valuation_date, d.designated_at
    FROM designation d
    JOIN costing.costing_refresh_run r ON r.id = d.refresh_run_id AND r.period_start = d.period_start
    WHERE d.designation = 'APPROVED'
      AND r.overall_status = 'SUCCESS'
      AND r.valuation_context_source = 'CAPTURED_AT_REQUEST'
      AND r.finished_at < (p_cutoff + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND d.period_start <= p_cutoff AND r.valuation_date <= p_cutoff
    ORDER BY d.period_start, d.designated_at DESC, d.id DESC
  )
  SELECT a.id, a.period_start, a.valuation_date, a.designated_at
  FROM approved_period a
  JOIN costing.costing_run_retention_ledger l ON l.refresh_run_id=a.id
    AND l.detail_state IN ('DETAILS_UNVERIFIED','DETAILS_AVAILABLE')
  ORDER BY a.valuation_date DESC, a.designated_at DESC, a.id DESC
  LIMIT 1
$$;

CREATE FUNCTION app_private.ei_production_bulk_rate(v_run bigint)
RETURNS TABLE(product_id bigint, base_uom text, per_base numeric)
LANGUAGE sql STABLE SET search_path = pg_catalog
AS $$
  WITH
  rm AS (
    SELECT product_id,min(rm_cost_per_base_unit) r,max(rm_cost_per_base_unit) max_r
    FROM costing.sku_material_cost_snapshot WHERE refresh_run_id=v_run GROUP BY product_id
  ),
  labour AS (
    SELECT product_id,
           product_direct_labour_allocation/nullif(monthly_product_base_qty,0) r
    FROM costing.product_direct_labour_workload_snapshot WHERE refresh_run_id=v_run
  ),
  production_oh AS (
    SELECT product_id,min(production_overhead_cost_per_base_uom) r,
           max(production_overhead_cost_per_base_uom) max_r
    FROM costing.sku_production_overhead_allocation_snapshot
    WHERE refresh_run_id=v_run GROUP BY product_id
  ),
  qc AS (
    SELECT product_id,qc_cost_per_product_base_uom r
    FROM costing.product_qc_allocation_snapshot WHERE refresh_run_id=v_run
  ),
  conv AS (
    SELECT product_id,min(internal_conversion_cost_per_product_base_uom) r,
           max(internal_conversion_cost_per_product_base_uom) max_r
    FROM costing.sku_internal_material_conversion_snapshot
    WHERE refresh_run_id=v_run GROUP BY product_id
  ),
  stores AS (
    SELECT a.product_id,
           sum(a.monthly_sku_allocation_amount*w.rm_workload_units /
                nullif(w.unified_workload_units,0)) /
             nullif(sum(w.monthly_sku_base_qty),0) r,
           count(*) filter (where a.allocation_status IS DISTINCT FROM 'READY'
             or w.sku_id is null or w.allocation_status IS DISTINCT FROM 'READY' or w.monthly_sku_base_qty <= 0
             or w.unified_workload_units <= 0 or w.rm_workload_units < 0
             or w.pm_workload_units < 0
             or abs(w.rm_workload_units+w.pm_workload_units-w.unified_workload_units)>0.000001)
             invalid_count
    FROM costing.sku_materials_stores_allocation_snapshot a
    LEFT JOIN costing.sku_materials_stores_workload_snapshot w
      ON w.refresh_run_id=a.refresh_run_id AND w.sku_id=a.sku_id
    WHERE a.refresh_run_id=v_run
    GROUP BY a.product_id
  ),
  rate AS (
    SELECT p.id product_id,p.uom_base base_uom,
      CASE WHEN rm.r>0 AND rm.r=rm.max_r AND l.r>=0
         AND oh.r>=0 AND oh.r=oh.max_r AND q.r>=0
         AND c.r>=0 AND c.r=c.max_r AND s.r>=0 AND s.invalid_count=0
        THEN rm.r+l.r+oh.r+q.r+c.r+s.r ELSE NULL END per_base
    FROM public.products p
    LEFT JOIN rm ON rm.product_id=p.id
    LEFT JOIN labour l ON l.product_id=p.id
    LEFT JOIN production_oh oh ON oh.product_id=p.id
    LEFT JOIN qc q ON q.product_id=p.id
    LEFT JOIN conv c ON c.product_id=p.id
    LEFT JOIN stores s ON s.product_id=p.id
  )
  SELECT rate.product_id::bigint, rate.base_uom::text, rate.per_base FROM rate
$$;

-- Current register keys and completed same-BMR renames share one identity rule.
-- Keep collisions visible to consumers so they can withhold ambiguous identities.
CREATE VIEW app_private.ei_production_bmr_identity WITH (security_invoker=true) AS
WITH identities AS (
    SELECT b.product_id, b.bn, b.id
    FROM public.bmr_details b
    UNION
    SELECT c.product_id, c.old_bn, c.old_bmr_id
    FROM public.bmr_administrative_corrections c
    WHERE c.status = 'COMPLETED' AND c.operation_type = 'CORRECT_BMR_NUMBER'
      AND c.old_bmr_id = c.new_bmr_id
    UNION
    SELECT c.product_id, c.new_bn, c.new_bmr_id
    FROM public.bmr_administrative_corrections c
    WHERE c.status = 'COMPLETED' AND c.operation_type = 'CORRECT_BMR_NUMBER'
      AND c.old_bmr_id = c.new_bmr_id
  )
SELECT i.product_id, i.bn, min(i.id) AS bmr_id, count(*) AS matches
FROM identities i
GROUP BY i.product_id,i.bn;

REVOKE ALL ON app_private.ei_production_bmr_identity FROM PUBLIC,anon,authenticated;

CREATE FUNCTION app_private.ei_production_receipts(p_cutoff date)
RETURNS TABLE(row_key text, product_id bigint, batch_number text, source_id bigint,
              uom text, receipt_date date, evidence_date date, net_qty numeric,
              bmr_id bigint, evidence_state text)
LANGUAGE sql STABLE SET search_path = pg_catalog SET timezone = 'Asia/Kolkata'
AS $$
  WITH movements AS (
    SELECT l.*,
      l.reason_code IN ('FG bulk storage','FG bulk storage (In Storage)') AS original,
      CASE WHEN l.source_table = 'daily_work_log' AND l.source_id IS NOT NULL
           THEN 'dwl:' || l.source_id ELSE 'ledger:' || l.id END AS lineage_key
    FROM public.fg_bulk_stock_ledger l
    WHERE (
       l.source_table = 'daily_work_log' AND l.reason_code IN (
         'FG bulk storage','FG bulk storage (In Storage)',
         'FG bulk storage (update)','FG bulk storage (delete)')
       OR l.reason_code = 'ONE_TIME_DWL_DELETE_CORRECTION'
    )
    AND (l.movement_date IS NULL OR l.movement_date::date <= p_cutoff)
    AND (l.reason_code IN ('FG bulk storage','FG bulk storage (In Storage)')
         OR l.created_at IS NULL OR l.created_at::date <= p_cutoff)
  ), receipt AS (
    SELECT m.lineage_key, m.product_id, m.batch_number, m.source_id, m.uom,
      min(m.movement_date::date) FILTER (WHERE m.original) AS receipt_date,
      max(m.movement_date::date) AS evidence_date,
      count(*) FILTER (WHERE m.original) AS originals,
      count(*) FILTER (WHERE m.original AND m.qty_base > 0) AS positive_originals,
      bool_or(m.movement_date IS NULL OR (NOT m.original AND m.created_at IS NULL)) AS missing_date,
      sum(m.qty_base) AS net_qty
    FROM movements m
    GROUP BY 1,2,3,4,5
  ), keys AS (
    SELECT r.*, count(*) OVER (PARTITION BY r.lineage_key) AS keys_per_source
    FROM receipt r
  )
  SELECT jsonb_build_array(r.lineage_key,r.product_id,r.batch_number,r.uom)::text,
    r.product_id::bigint, r.batch_number, r.source_id::bigint, r.uom,
    r.receipt_date, r.evidence_date, r.net_qty,
    CASE WHEN i.matches = 1 THEN i.bmr_id::bigint END,
    CASE WHEN r.missing_date THEN 'MISSING_DATE'
         WHEN r.originals <> 1 OR r.positive_originals <> 1 OR r.keys_per_source <> 1
           OR r.lineage_key NOT LIKE 'dwl:%' OR r.net_qty < 0 THEN 'REVIEW_LINEAGE'
         WHEN r.net_qty = 0 THEN 'REVERSED'
         WHEN i.matches > 1 THEN 'AMBIGUOUS_BMR'
         WHEN b.id IS NULL THEN 'MISSING_BMR'
         WHEN b.uom IS DISTINCT FROM r.uom OR r.uom IS NULL THEN 'UOM_MISMATCH'
         ELSE 'RECORDED' END
  FROM keys r
  LEFT JOIN app_private.ei_production_bmr_identity i ON i.product_id = r.product_id AND i.bn = r.batch_number
  LEFT JOIN public.bmr_details b ON b.id = i.bmr_id AND i.matches = 1
$$;

CREATE VIEW app_private.ei_production_sku_operation_source WITH (security_invoker=true) AS
SELECT e.id AS event_id, e.work_log_id, s.id AS event_sku_id, s.sku_id, p.product_id, w.batch_number,
  coalesce(w.completed_on,w.log_date)::date AS operational_date, s.count AS packs,
  e.event_type::text AS event_type,
  CASE WHEN t.is_packaging AND t.affects_bulk_stock=-1 AND t.affects_bottled_stock=1 THEN 'FILLING'
       WHEN t.affects_bottled_stock=-1 AND t.affects_bulk_stock=0 THEN 'FG_TRANSFER'
       WHEN t.code IS NULL THEN 'UNCLASSIFIED'
       ELSE 'OTHER' END AS measure,
  CASE WHEN s.id IS NULL THEN 'MISSING_SKU_LINE'
       WHEN p.id IS NULL THEN 'MISSING_SKU'
       WHEN w.id IS NULL OR coalesce(w.completed_on,w.log_date) IS NULL THEN 'MISSING_DATE'
       WHEN t.code IS NULL THEN 'MISSING_CLASSIFICATION'
       WHEN s.count IS NULL OR s.count<=0 THEN 'INVALID_COUNT'
       ELSE 'RECORDED' END AS evidence_state
FROM public.packaging_events e
LEFT JOIN public.event_skus s ON s.packaging_event_id=e.id
LEFT JOIN public.product_skus p ON p.id=s.sku_id
LEFT JOIN public.event_type_lkp t ON t.label=e.event_type::text
LEFT JOIN public.daily_work_log w ON w.id=e.work_log_id
UNION ALL
SELECT NULL,w.id,NULL,NULL,NULL,w.batch_number,coalesce(w.completed_on,w.log_date)::date,
  NULL,NULL,'UNCLASSIFIED','MISSING_SKU_EVENT'
FROM public.daily_work_log w
WHERE nullif(btrim(w.sku_breakdown),'') IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.packaging_events e WHERE e.work_log_id=w.id);

REVOKE ALL ON app_private.ei_production_sku_operation_source FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION app_private.ei_production_cost_reference(date),
  app_private.ei_production_bulk_rate(bigint), app_private.ei_production_receipts(date)
  FROM PUBLIC,anon,authenticated;

-- Isolated production reference policy replacement. Preserve existing function signature and grants.
CREATE OR REPLACE FUNCTION public.get_mis_production_value_summary(p_report_month date, p_as_of_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_month date;
  v_cutoff date;
  v_run bigint;
  v_valuation date;
  v_reference jsonb;
  v_result jsonb;
BEGIN
  IF NOT app_private.ei_has_capability('role:ei-lens-production') THEN
    RAISE EXCEPTION 'MIS view permission required' USING ERRCODE = '42501';
  END IF;
  IF p_report_month IS NULL OR p_report_month <> date_trunc('month',p_report_month::timestamp)::date THEN
    RAISE EXCEPTION 'report month must be the first of the month' USING ERRCODE = '22023';
  END IF;
  v_month := p_report_month;
  v_cutoff := least(
    coalesce(p_as_of_date, (now() at time zone 'Asia/Kolkata')::date),
    (now() at time zone 'Asia/Kolkata')::date,
    (v_month + interval '1 month - 1 day')::date
  );
  IF v_cutoff < v_month THEN
    RAISE EXCEPTION 'as-of date before report month' USING ERRCODE = '22023';
  END IF;
  SELECT r.run_id,r.valuation_date,to_jsonb(r)
    INTO v_run,v_valuation,v_reference
  FROM app_private.ei_production_cost_reference(v_cutoff) r;
  IF v_run IS NULL THEN
    RETURN jsonb_build_object(
      'report_month',v_month,'as_of_date',v_cutoff,
      'status','NO_ELIGIBLE_APPROVED_COST','plan_status','LIVE_INDICATIVE',
      'completed_reference_value',NULL,'plan_achievement_pct',NULL,
      'comparability','NOT_COMPARABLE'
    );
  END IF;

  WITH receipt AS MATERIALIZED (
    SELECT r.* FROM app_private.ei_production_receipts(v_cutoff) r
    WHERE coalesce(r.receipt_date,r.evidence_date) BETWEEN v_month AND v_cutoff
  ), priced_receipt AS (
    SELECT rec.*, CASE WHEN rec.uom=r.base_uom THEN rec.net_qty*r.per_base END value
    FROM receipt rec LEFT JOIN app_private.ei_production_bulk_rate(v_run) r ON r.product_id=rec.product_id
    WHERE rec.evidence_state='RECORDED'
  ), correction AS (
    SELECT count(*) n FROM receipt WHERE evidence_state='REVIEW_LINEAGE'
  ),
  -- The full reconciliation view requires very expensive historical aggregation.
  -- Use the latest complete Tally voucher snapshot observed by requested as-of.
  -- This yields Tally book amount, NOT log-matching/valuation exception evidence.
  transfer_snapshot AS (
    SELECT max(t.as_of_date) as_of_date
    FROM public.tally_fg_transfer_voucher_lines t
    WHERE t.as_of_date<=v_cutoff
  ),
  transfer AS (
    SELECT t.transfer_amount book_transfer_value,t.voucher_date,
           t.as_of_date
    FROM public.tally_fg_transfer_voucher_lines t
    JOIN transfer_snapshot s ON t.as_of_date=s.as_of_date
    WHERE t.voucher_date>=v_month AND t.voucher_date<=v_cutoff
      AND t.is_cancelled IS FALSE AND t.is_optional IS FALSE
  )
  SELECT jsonb_build_object(
      'report_month',v_month,'as_of_date',v_cutoff,
      'cost_reference',v_reference,'approved_cost_run_id',v_run,'cost_reference_basis','LATEST_ELIGIBLE_APPROVED','approved_cost_valuation_date',v_valuation,
      'status','BULK_RECEIPT_COVERED_REFERENCE','plan_status','UNAVAILABLE_PENDING_FROZEN_PLAN',
      'component_policy','RM_STORES_PM_EXCLUDED',
      'planned_product_count',NULL,
      'planned_unvalued_count',NULL,
      'planned_reference_covered_value',NULL,
      'receipt_event_count',(SELECT count(*) FROM priced_receipt),
      'receipt_unvalued_count',(SELECT count(*) FROM priced_receipt WHERE value IS NULL),
      'receipt_correction_event_count',(SELECT n FROM correction),
      'receipt_reference_covered_value',
        CASE WHEN (SELECT n FROM correction)=0
             THEN (SELECT sum(value) FROM priced_receipt) ELSE NULL END,
      'receipt_value_status',
        CASE WHEN (SELECT n FROM correction)>0 THEN 'BLOCKED_CORRECTION_LINEAGE'
             WHEN (SELECT count(*) FROM priced_receipt WHERE value IS NULL)>0
             THEN 'PARTIAL_COVERAGE' ELSE 'COVERED_SUBTOTAL' END,
      'tally_fg_transfer_book_value',(SELECT sum(book_transfer_value) FROM transfer),
      'transfer_line_count',(SELECT count(*) FROM transfer),
      'tally_snapshot_as_of',(SELECT as_of_date FROM transfer_snapshot),
      'transfer_reconciliation_status','NOT_CHECKED_BY_BOOK_TOTAL',
      'transfer_missing_amount_lines',(SELECT count(*) FROM transfer
        WHERE book_transfer_value IS NULL),
      'completed_reference_value',NULL,
      'completed_status','NOT_VERIFIED',
      'plan_achievement_pct',NULL,
      'comparability','NOT_COMPARABLE'
  ) INTO v_result;
  RETURN v_result;
END;
$function$;

-- Current issue expansion is evidence for gross recorded issues. Its grain cannot
-- certify completeness, returns, or zero net issue value.
CREATE FUNCTION app_private.ei_production_issue_values(p_cutoff date, p_run bigint, p_batch_ids bigint[])
RETURNS TABLE(bmr_id bigint, evidence jsonb)
LANGUAGE sql STABLE SET search_path=pg_catalog SET timezone='Asia/Kolkata'
AS $$
  WITH raw AS MATERIALIZED (
    SELECT i.*,count(*) OVER (PARTITION BY i.id) AS expanded_rows
    FROM public.v_rm_pm_issues_clean i
    WHERE i.voucher_date<=p_cutoff AND i.inserted_at::date<=p_cutoff
      AND i.bmr_id=ANY(p_batch_ids)
      AND i.issue_type IN ('RM','PM')
  ), product_names AS (
    SELECT lower(btrim(p.item)) AS name,min(p.id) AS product_id
    FROM public.products p GROUP BY 1 HAVING count(*)=1
  ), unique_batch_numbers AS (
    SELECT upper(btrim(b.bn)) AS bn,min(b.id) AS bmr_id
    FROM public.bmr_details b GROUP BY 1 HAVING count(*)=1
  ), snapshots AS (
    SELECT 'RM' AS kind,r.product_id,r.purchase_stock_item_id AS stock_item_id,
      r.purchase_uom_code AS uom,r.selected_rate,
      r.approval_block_flag IS NOT TRUE AND r.calculation_warning_flag IS NOT TRUE
        AND r.selected_uom_id=r.purchase_uom_id AND r.rate_date<=r.valuation_date AS qualified
    FROM costing.product_rm_material_cost_line_snapshot r
    WHERE r.refresh_run_id=p_run
    UNION ALL
    SELECT 'PM',p.product_id,p.stock_item_id,p.uom_code,p.selected_rate,
      p.approval_block_flag IS NOT TRUE AND p.required_missing_rate_block_flag IS NOT TRUE
        AND p.selected_uom_id=p.uom_id AND p.rate_date<=p.valuation_date
    FROM costing.sku_pm_material_cost_line_snapshot p WHERE p.refresh_run_id=p_run
  ), rates AS (
    SELECT s.kind,s.product_id,s.stock_item_id,s.uom,min(s.selected_rate) AS rate
    FROM snapshots s GROUP BY 1,2,3,4
    HAVING bool_and(coalesce(s.qualified AND s.selected_rate>0,false))
      AND min(s.selected_rate)=max(s.selected_rate)
  ), screened AS (
    SELECT r.bmr_id,r.issue_type,r.material_qty_split,r.voucher_date,
      c.rate,
      CASE
        WHEN r.id IS NULL OR r.expanded_rows<>1 OR r.allocation_approx IS DISTINCT FROM false
          OR r.bn_count IS DISTINCT FROM 1 OR r.bn_source IS DISTINCT FROM 'FG'
          OR r.material_qty_original IS NULL OR r.material_qty_original IS DISTINCT FROM r.material_qty_split
          OR r.material_qty_split<=0 THEN 'ISSUE_ALLOCATION_UNVERIFIED'
        WHEN b.bmr_id IS NULL OR p.product_id IS NULL OR r.product_id IS DISTINCT FROM p.product_id
          OR r.product_id IS DISTINCT FROM master.product_id THEN 'ISSUE_IDENTITY_UNVERIFIED'
        WHEN i.id IS NULL OR r.material_uom_raw IS DISTINCT FROM u.code THEN 'ISSUE_UOM_OR_ITEM_UNVERIFIED'
        WHEN c.rate IS NULL THEN 'APPROVED_RATE_UNAVAILABLE'
      END AS issue
    FROM raw r
    JOIN public.bmr_details master ON master.id=r.bmr_id
    LEFT JOIN unique_batch_numbers b ON b.bmr_id=r.bmr_id AND b.bn=upper(btrim(r.batch_number))
    LEFT JOIN product_names p ON p.name=lower(btrim(regexp_replace(r.product_name_raw,'^\s*RM\s*-\s*','','i')))
    LEFT JOIN public.inv_stock_item i ON i.id=r.stock_item_id
    LEFT JOIN public.inv_uom u ON u.id=i.default_uom_id
    LEFT JOIN rates c ON c.kind=r.issue_type AND c.product_id=r.product_id
      AND c.stock_item_id=i.id AND c.uom=u.code
  ), by_kind AS (
    SELECT s.bmr_id,s.issue_type,
      jsonb_build_object(
        'basis','GROSS_RECORDED_ISSUE_REFERENCE','currency','INR','as_of_date',p_cutoff,
        'status',CASE WHEN count(*) FILTER (WHERE s.issue IS NULL)>0 THEN 'PARTIAL' ELSE 'UNAVAILABLE' END,
        'value',sum(s.material_qty_split*s.rate) FILTER (WHERE s.issue IS NULL),
        'observed_count',count(*),'qualified_count',count(*) FILTER (WHERE s.issue IS NULL),
        'latest_voucher_date',max(s.voucher_date),
        'issue_codes',to_jsonb(ARRAY['NET_ISSUE_RECONCILIATION_UNVERIFIED']) ||
          coalesce(to_jsonb(array_agg(DISTINCT s.issue ORDER BY s.issue) FILTER (WHERE s.issue IS NOT NULL)),'[]')
      ) AS evidence
    FROM screened s GROUP BY s.bmr_id,s.issue_type
  )
  SELECT k.bmr_id::bigint,jsonb_object_agg(k.issue_type,k.evidence) FROM by_kind k GROUP BY k.bmr_id
$$;

REVOKE ALL ON FUNCTION app_private.ei_production_issue_values(date,bigint,bigint[]) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ei_production_performance(
  p_mode text, p_from date DEFAULT NULL, p_to date DEFAULT NULL,
  p_product_id bigint DEFAULT NULL, p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0, p_export boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET timezone = 'Asia/Kolkata'
AS $$
DECLARE
  today date := current_date;
  period_from date := coalesce(p_from,date_trunc('month',today)::date);
  cutoff date := coalesce(p_to,today);
  reference jsonb;
  cost_run bigint;
  result jsonb;
  missing_issue CONSTANT jsonb := '{"basis":"GROSS_RECORDED_ISSUE_REFERENCE","currency":"INR","status":"UNAVAILABLE","value":null,"observed_count":0,"qualified_count":0,"issue_codes":["NO_OBSERVED_ISSUE_EVIDENCE"]}';
BEGIN
  IF NOT app_private.ei_has_capability('role:ei-lens-production') THEN
    RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('summary','manufacturing','filling-packing','pipeline','exceptions')
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200
     OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 OR p_export IS NULL
     OR NOT isfinite(period_from) OR NOT isfinite(cutoff)
     OR period_from > cutoff OR cutoff > today
     OR (p_mode = 'pipeline' AND (p_from IS NOT NULL OR p_to IS NOT NULL)) THEN
    RAISE EXCEPTION 'Invalid production scope' USING ERRCODE='22023';
  END IF;
  SELECT r.run_id,to_jsonb(r) INTO cost_run,reference
  FROM app_private.ei_production_cost_reference(cutoff) r;

  WITH receipts AS MATERIALIZED (
    SELECT r.* FROM app_private.ei_production_receipts(cutoff) r
    WHERE p_mode IN ('summary','manufacturing','filling-packing','exceptions')
      AND (p_product_id IS NULL OR r.product_id=p_product_id)
  ), period_receipts AS MATERIALIZED (
    SELECT r.*,
      CASE WHEN r.evidence_state IN ('RECORDED','MISSING_BMR','AMBIGUOUS_BMR','UOM_MISMATCH')
        THEN r.net_qty END AS recorded_qty,
      CASE WHEN r.evidence_state='RECORDED' AND r.uom=rate.base_uom
        THEN r.net_qty*rate.per_base END AS receipt_reference_value
    FROM receipts r
    LEFT JOIN app_private.ei_production_bulk_rate(cost_run) rate ON rate.product_id=r.product_id
    WHERE coalesce(r.receipt_date,r.evidence_date) BETWEEN period_from AND cutoff
       OR r.evidence_state='MISSING_DATE'
  ), cumulative AS (
    SELECT r.bmr_id, min(r.receipt_date) AS first_receipt_date,
      CASE WHEN bool_and(r.evidence_state IN ('RECORDED','REVERSED'))
           THEN sum(r.net_qty) END AS cumulative_recorded_qty
    FROM receipts r WHERE r.bmr_id IS NOT NULL GROUP BY r.bmr_id
  ), manufacturing AS (
    SELECT r.*, b.batch_size AS current_corrected_batch_size, b.uom AS bmr_uom,
      b.lifecycle_status, c.cumulative_recorded_qty,
      CASE WHEN change.id IS NULL THEN b.batch_size ELSE change.old_bmr_batch_size END AS corrected_batch_size,
      plan.batch_plan_batch_id, plan.plan_header_id, plan.planned_batch_size,
      plan.plan_status, plan.plan_status_observed_at,
      bom.process_loss_pct, plan.bmr_linked_at
    FROM period_receipts r
    LEFT JOIN public.bmr_details b ON b.id=r.bmr_id
    LEFT JOIN cumulative c ON c.bmr_id=b.id
    LEFT JOIN LATERAL (
      SELECT a.id,a.old_bmr_batch_size FROM public.bmr_administrative_corrections a
      WHERE a.old_bmr_id=b.id AND a.product_id=b.product_id AND a.status='COMPLETED'
        AND a.operation_type='CORRECT_BMR_SIZE' AND a.executed_at::date>cutoff
      ORDER BY a.executed_at,a.id LIMIT 1
    ) change ON true
    LEFT JOIN LATERAL (
      SELECT m.id AS batch_plan_batch_id,h.id AS plan_header_id,m.batch_size AS planned_batch_size,m.bmr_linked_at,
        h.updated_at AS plan_status_observed_at,
        CASE WHEN lower(h.status)='applied' AND h.updated_at::date>h.window_to THEN 'RETROSPECTIVELY_APPLIED'
             ELSE upper(h.status) END AS plan_status
      FROM public.batch_plan_batches m JOIN public.batch_plan_headers h ON h.id=m.header_id
      WHERE m.bmr_id=b.id AND m.product_id=b.product_id
      ORDER BY m.month_start DESC,m.id LIMIT 1
    ) plan ON true
    LEFT JOIN LATERAL (
      SELECT min(h.process_loss_pct) AS process_loss_pct
      FROM public.rm_bom_header h JOIN public.inv_uom u ON u.id=h.reference_output_uom_id
      WHERE h.product_id=r.product_id
        AND h.created_at::date<=c.first_receipt_date AND h.last_updated_at::date<=c.first_receipt_date
        AND h.reference_output_qty>0 AND h.process_loss_pct>=0 AND h.process_loss_pct<100
        AND u.code=b.uom
      HAVING count(*)=1
    ) bom ON true
    WHERE p_mode='manufacturing'
  ), sku_observations AS (
    SELECT s.event_id,s.work_log_id,s.event_sku_id,s.sku_id,s.product_id,s.batch_number,
      s.operational_date,s.event_type,s.measure,
      CASE WHEN correction.correction_id IS NULL THEN s.packs ELSE correction.old_count END AS packs,
      CASE WHEN correction.correction_id IS NOT NULL AND s.evidence_state IN ('RECORDED','INVALID_COUNT')
        THEN CASE WHEN correction.old_count>0 THEN 'RECORDED'
                  WHEN correction.old_count=0 THEN 'REVERSED'
                  ELSE 'REVIEW_SKU_CORRECTION' END
        ELSE s.evidence_state END AS evidence_state
    FROM app_private.ei_production_sku_operation_source s
    LEFT JOIN LATERAL (
      SELECT c.correction_id,c.old_count
      FROM app_private.mis_fg_pack_correction c
      WHERE c.event_sku_id=s.event_sku_id AND c.packaging_event_id=s.event_id AND c.sku_id=s.sku_id
        AND c.product_id=s.product_id AND c.corrected_at::date>cutoff
      ORDER BY c.corrected_at,c.correction_id LIMIT 1
    ) correction ON true
    WHERE p_mode IN ('summary','filling-packing','exceptions')
      AND (p_product_id IS NULL OR s.product_id=p_product_id)
      AND (s.operational_date BETWEEN period_from AND cutoff OR s.operational_date IS NULL)
  ), sku AS MATERIALIZED (
    SELECT s.*,
      CASE WHEN s.measure='FILLING' AND s.evidence_state='RECORDED' THEN
        CASE WHEN EXISTS (
          SELECT 1 FROM receipts r WHERE r.product_id=s.product_id AND r.batch_number=s.batch_number
            AND r.evidence_state='RECORDED' AND r.net_qty>0 AND r.receipt_date<=s.operational_date
        ) THEN 'BULK_RECEIPT_OBSERVED' ELSE 'BULK_RECEIPT_UNVERIFIED' END
      END AS manufacturing_coverage
    FROM sku_observations s
  ), pipeline_scope AS MATERIALIZED (
    SELECT b.*, identity.bmr_id AS resolved_bmr_id,
      'pipeline:'||jsonb_build_array(b.product_id,b.batch_number)::text AS pipeline_key
    FROM public.v_batch_canonical_in_process_keyed b
    LEFT JOIN app_private.ei_production_bmr_identity identity
      ON identity.product_id=b.product_id AND identity.bn=b.batch_number AND identity.matches=1
    WHERE p_mode='pipeline' AND (p_product_id IS NULL OR b.product_id=p_product_id)
  ), pipeline_page AS MATERIALIZED (
    SELECT b.* FROM pipeline_scope b ORDER BY b.pipeline_key COLLATE "C"
    OFFSET CASE WHEN p_export THEN 0 ELSE p_offset END
    LIMIT CASE WHEN NOT p_export THEN p_limit
      WHEN (SELECT count(*) FROM pipeline_scope)<=20000 THEN NULL ELSE 0 END
  ), issue_values AS MATERIALIZED (
    SELECT issue.* FROM app_private.ei_production_issue_values(
      cutoff,cost_run,ARRAY(SELECT DISTINCT b.resolved_bmr_id::bigint FROM pipeline_page b WHERE b.resolved_bmr_id IS NOT NULL)
    ) issue WHERE p_mode='pipeline'
  ), packed_stock AS (
    SELECT s.product_id,b.batch_number,count(*) AS observed_lines,
      count(rate.per_pack) AS valued_lines,sum(b.on_hand*rate.per_pack) AS covered_value
    FROM public.bottled_stock_on_hand b
    JOIN public.product_skus s ON s.id=b.sku_id
    JOIN pipeline_page page ON page.product_id=s.product_id AND page.batch_number=b.batch_number
    LEFT JOIN LATERAL (
      SELECT min(c.prime_cost_per_sku) AS per_pack
      FROM costing.sku_prime_cost_snapshot c
      WHERE c.refresh_run_id=cost_run AND c.sku_id=s.id AND c.product_id=s.product_id
        AND c.pack_size=s.pack_size AND c.pack_uom=s.uom AND c.prime_costing_status='READY'
        AND c.prime_cost_per_sku>0
      HAVING count(*)=1
    ) rate ON true
    WHERE p_mode='pipeline' AND b.on_hand>0 AND (p_product_id IS NULL OR s.product_id=p_product_id)
    GROUP BY 1,2
  ), pipeline AS (
    SELECT b.pipeline_key,b.product_id,b.product_name,b.batch_number,r.id::bigint AS bmr_id,b.primary_state,b.state_sources,
      b.base_uom_code,b.fg_bulk_on_hand_base_qty,b.bottled_on_hand_units,b.bottled_on_hand_base_qty,
      b.wip_started_on,b.wip_due_date,b.last_fg_bulk_updated,b.last_transfer_date,
      r.batch_size AS corrected_batch_size,r.uom AS bmr_uom,
      jsonb_build_object(
        'scope','CURRENT_BATCH','as_of_date',cutoff,'cost_reference',reference,
        'RM',coalesce(issue.evidence->'RM',missing_issue),
        'PM',coalesce(issue.evidence->'PM',missing_issue)
      ) AS material_issue_reference,
      jsonb_build_object(
        'basis','APPROVED_SKU_PRIME_COST','value',packed.covered_value,
        'observed_count',coalesce(packed.observed_lines,0),'qualified_count',coalesce(packed.valued_lines,0),
        'status',CASE WHEN coalesce(packed.valued_lines,0)=0 THEN 'UNAVAILABLE'
          WHEN packed.valued_lines<packed.observed_lines THEN 'PARTIAL' ELSE 'OBSERVED_LINES_VALUED' END
      ) AS packed_stock_reference,
      CASE WHEN b.base_uom_code=rate.base_uom AND rate.per_base IS NOT NULL THEN b.fg_bulk_on_hand_base_qty*rate.per_base END
        AS remaining_bulk_reference_value
    FROM pipeline_page b
    LEFT JOIN public.bmr_details r ON r.id=b.resolved_bmr_id AND r.product_id=b.product_id
    LEFT JOIN app_private.ei_production_bulk_rate(cost_run) rate ON rate.product_id=b.product_id
    LEFT JOIN issue_values issue ON issue.bmr_id=r.id
    LEFT JOIN packed_stock packed ON packed.product_id=b.product_id AND packed.batch_number=b.batch_number
    WHERE p_mode='pipeline' AND (p_product_id IS NULL OR b.product_id=p_product_id)
  ), plan_headers AS (
    SELECT h.id, h.plan_month, h.window_from, h.window_to, h.updated_at AS status_observed_at,
      CASE WHEN lower(h.status)='applied' AND h.updated_at::date>h.window_to THEN 'RETROSPECTIVELY_APPLIED'
           ELSE upper(h.status) END AS current_status,
      CASE WHEN h.updated_at::date<=cutoff THEN upper(h.status) ELSE 'UNVERIFIED_AS_OF' END AS status_as_of
    FROM public.batch_plan_headers h
    WHERE p_mode='summary' AND h.created_at::date<=cutoff
      AND h.window_from<=cutoff AND h.window_to>=period_from
      AND (p_product_id IS NULL OR EXISTS (
        SELECT 1 FROM public.batch_plan_batches m WHERE m.header_id=h.id AND m.product_id=p_product_id))
  ), data AS (
    SELECT 'manufacturing:'||m.row_key AS row_key, to_jsonb(m)||jsonb_build_object(
      'standard_finished_qty', m.corrected_batch_size*(1-m.process_loss_pct/100),
      'planned_standard_finished_qty', m.planned_batch_size*(1-m.process_loss_pct/100),
      'actual_manufacturing_yield_pct', 100*m.cumulative_recorded_qty/
        nullif(m.corrected_batch_size*(1-m.process_loss_pct/100),0),
      'yield_basis','CUMULATIVE_QUALIFIED_RECEIPTS_AS_OF',
      'completion_status','NOT_CERTIFIED',
      'planned_standard_basis','CURRENT_MAPPING_WITH_APPLICABLE_BOM') AS detail
    FROM manufacturing m
    UNION ALL
    SELECT CASE WHEN s.event_id IS NULL THEN 'work-log:'||s.work_log_id
         ELSE 'sku:'||s.event_id||':'||coalesce(s.event_sku_id::text,'missing') END,to_jsonb(s)
    FROM sku s WHERE p_mode='filling-packing'
    UNION ALL
    SELECT b.pipeline_key,to_jsonb(b)-'pipeline_key' FROM pipeline b
    UNION ALL
    SELECT 'receipt:'||r.row_key,to_jsonb(r) FROM period_receipts r
    WHERE p_mode='exceptions' AND r.evidence_state NOT IN ('RECORDED','REVERSED')
    UNION ALL
    SELECT CASE WHEN s.event_id IS NULL THEN 'work-log:'||s.work_log_id
         ELSE 'sku:'||s.event_id||':'||coalesce(s.event_sku_id::text,'missing') END,to_jsonb(s)
    FROM sku s WHERE p_mode='exceptions'
      AND (s.evidence_state NOT IN ('RECORDED','REVERSED') OR s.manufacturing_coverage='BULK_RECEIPT_UNVERIFIED')
  ), ranked AS MATERIALIZED (
    SELECT row_key,detail,row_number() OVER (ORDER BY row_key COLLATE "C") AS ordinal FROM data
  ), receipt_uom AS (
    SELECT uom,sum(recorded_qty) AS recorded_qty,count(recorded_qty) AS receipt_count,
      count(DISTINCT bmr_id) FILTER (WHERE recorded_qty IS NOT NULL AND evidence_state='RECORDED') AS identified_batch_count
    FROM period_receipts WHERE recorded_qty IS NOT NULL GROUP BY uom
  ), sku_totals AS (
    SELECT measure,sum(packs) AS recorded_packs,count(*) AS sku_line_count
    FROM sku WHERE evidence_state='RECORDED' AND measure IN ('FILLING','FG_TRANSFER') GROUP BY measure
  ), tally AS (
    SELECT max(t.as_of_date) AS snapshot FROM public.tally_fg_transfer_voucher_lines t
    WHERE p_mode='summary' AND p_product_id IS NULL AND t.as_of_date<=cutoff
  ), book AS (
    SELECT tally.snapshot,sum(t.transfer_amount) AS book_amount,count(t.as_of_date) AS line_count,
      count(t.transfer_amount) AS amount_line_count
    FROM tally LEFT JOIN public.tally_fg_transfer_voucher_lines t ON t.as_of_date=tally.snapshot
      AND t.voucher_date BETWEEN period_from AND cutoff
      AND t.is_cancelled IS FALSE AND t.is_optional IS FALSE GROUP BY tally.snapshot
  ), row_count AS (
    SELECT CASE WHEN p_mode='pipeline' THEN (SELECT count(*) FROM pipeline_scope)
      ELSE (SELECT count(*) FROM ranked) END AS total
  )
  SELECT jsonb_build_object(
    'mode',p_mode,'period_from',CASE WHEN p_mode<>'pipeline' THEN period_from END,
    'as_of_date',cutoff,'product_id',p_product_id,'currency','INR','cost_reference',reference,
    'coverage','OBSERVED_SOURCE_EVIDENCE','plan_achievement_pct',NULL,
    'total_rows',n.total,'has_more',NOT p_export AND n.total>p_offset+p_limit,
    'export_scope',CASE WHEN NOT p_export THEN 'CURRENT_PAGE_ONLY'
      WHEN n.total<=20000 THEN 'ALL_FILTERED' ELSE 'LIMIT_EXCEEDED' END,
    'rows',coalesce((SELECT jsonb_agg(x.detail||jsonb_build_object('row_key',x.row_key) ORDER BY ordinal)
      FROM ranked x WHERE p_mode='pipeline' OR (p_export AND n.total<=20000)
        OR (NOT p_export AND ordinal>p_offset AND ordinal<=p_offset+p_limit)),'[]'::jsonb)
  ) || CASE WHEN p_mode='summary' THEN jsonb_build_object(
    'receipt_quantities',coalesce((SELECT jsonb_agg(to_jsonb(u) ORDER BY u.uom) FROM receipt_uom u),'[]'),
    'identified_batch_count',(SELECT count(DISTINCT r.bmr_id) FROM period_receipts r WHERE r.evidence_state='RECORDED'),
    'sku_operations',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.measure) FROM sku_totals s),'[]'),
    'plans',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.window_from,h.id) FROM plan_headers h),'[]'),
    'receipt_reference_value',(SELECT sum(receipt_reference_value) FROM period_receipts),
    'receipt_reference_valued_count',(SELECT count(receipt_reference_value) FROM period_receipts),
    'receipt_reference_observed_count',(SELECT count(*) FROM period_receipts),
    'receipt_reference_basis','APPROVED_BULK_REFERENCE_RM_STORES_PM_EXCLUDED',
    'receipt_reference_status',(SELECT CASE
      WHEN count(receipt_reference_value)=0 THEN 'UNAVAILABLE'
      WHEN count(receipt_reference_value)<count(*) FILTER (WHERE evidence_state<>'REVERSED') THEN 'PARTIAL'
      ELSE 'OBSERVED_LINES_VALUED' END FROM period_receipts),
    'tally_transfer',(SELECT to_jsonb(b)||jsonb_build_object('reconciliation_status','NOT_CHECKED_BY_BOOK_TOTAL') FROM book b)
  ) ELSE '{}'::jsonb END
  || CASE WHEN p_mode IN ('summary','exceptions') THEN jsonb_build_object(
    'observed_receipt_groups',(SELECT count(*) FROM period_receipts),
    'observed_sku_rows',(SELECT count(*) FROM sku)
  ) ELSE '{}'::jsonb END INTO result FROM row_count n;
  RETURN result;
END
$$;

REVOKE ALL ON FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.ei_management_alerts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
 SET timezone TO 'Asia/Kolkata'
AS $function$
DECLARE
 result jsonb;
 prod jsonb;
 sales_review jsonb;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-alerts') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 IF app_private.ei_has_capability('role:ei-lens-production') THEN
   prod := public.ei_production_performance('exceptions',p_limit=>1);
 END IF;
 IF app_private.ei_has_capability('role:ei-lens-sales') THEN
   sales_review := public.ei_sales_exceptions(p_limit=>1,p_activity=>'NET_RETURNS');
 END IF;
 WITH allowed AS MATERIALIZED (
 SELECT app_private.ei_has_capability('role:ei-lens-materials') AS materials,
        app_private.ei_has_capability('role:ei-lens-production') AS production,
        app_private.ei_has_capability('role:ei-lens-finished-goods') AS finished_goods,
        app_private.ei_has_capability('role:ei-lens-finance') AS finance,
        app_private.ei_has_capability('role:ei-debtor-kyc') AS kyc
 ), inventory AS (
 SELECT CASE WHEN count(*)=1 THEN max(report_date) END AS report_date,CASE WHEN count(*)=1 THEN max(valuation_gap_item_count) END AS valuation_gap_item_count,CASE WHEN count(*)=1 THEN max(unclassified_item_count) END AS unclassified_item_count,CASE WHEN count(*)=1 THEN max(duplicate_item_row_count) END AS duplicate_item_row_count,CASE WHEN count(*)=1 THEN max(missing_item_id_count) END AS missing_item_id_count FROM public.v_mis_inventory_tab_summary WHERE (SELECT materials FROM allowed)
 ), pipeline AS (
 SELECT CASE WHEN count(*)=1 THEN max(overdue_work_in_process_batch_count) END AS overdue_work_in_process_batch_count FROM public.v_mis_batch_pipeline WHERE (SELECT production FROM allowed)
 ), fg AS (
 SELECT count(*) AS observed_groups,count(*) FILTER(WHERE recon_status='MISSING_LOG') AS missing_log_groups,
   count(*) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS NOT NULL) AS comparable_groups,
   count(*) FILTER(WHERE exists_in_log AND exists_in_tally AND is_exact_breakdown_match IS FALSE) AS different_breakdown_groups,
   max(transfer_date) AS evidence_date
 FROM public.v_fg_transfer_reconciliation WHERE transfer_date>=date_trunc('month',current_date)::date AND transfer_date<=current_date AND (SELECT finished_goods FROM allowed)
 ), debtor_kyc AS (
 SELECT max(report_date) AS evidence_date,
   count(DISTINCT coalesce('debtor:'||debtor_id,'ledger:'||nullif(lower(btrim(party_name)),'')))
     FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE') AS findings,
   coalesce(sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors' AND kyc_status<>'ACTIVE'),0)
     * CASE WHEN sum(outstanding_amount_tally_value) FILTER (WHERE group_name='Sundry Debtors')<0 THEN -1 ELSE 1 END AS exposure_amount
 FROM public.v_mis_finance_outstanding_detail WHERE (SELECT finance FROM allowed)
 ), alerts AS (
 SELECT v.key,v.label,i.report_date AS evidence_date,v.findings FROM inventory i CROSS JOIN LATERAL (VALUES
 ('inventory.valuation_gap','Inventory valuation gaps',i.valuation_gap_item_count),
 ('inventory.unclassified','Unclassified inventory',i.unclassified_item_count),
 ('inventory.duplicate_identity','Duplicate inventory identities',i.duplicate_item_row_count),
 ('inventory.missing_identity','Missing inventory identities',i.missing_item_id_count)) v(key,label,findings) WHERE (SELECT materials FROM allowed)
 UNION ALL SELECT 'production.overdue_wip','Overdue work in process',current_date,overdue_work_in_process_batch_count FROM pipeline WHERE (SELECT production FROM allowed)
 UNION ALL SELECT 'fg.missing_log','FG transfer groups missing production log',evidence_date,CASE WHEN observed_groups>0 THEN missing_log_groups END FROM fg WHERE (SELECT finished_goods FROM allowed)
 UNION ALL SELECT 'fg.transfer_breakdown_mismatch','FG transfer groups with different pack breakdowns',
   evidence_date,CASE WHEN comparable_groups>0 THEN different_breakdown_groups END FROM fg WHERE (SELECT finished_goods FROM allowed)
 UNION ALL SELECT 'finance.debtor_kyc_incomplete','Outstanding debtors without active KYC',evidence_date,
   CASE WHEN evidence_date IS NOT NULL THEN findings END FROM debtor_kyc WHERE (SELECT finance FROM allowed)
 UNION ALL SELECT 'production.evidence_gaps','Production records requiring evidence review',
   (prod->>'as_of_date')::date,
   CASE WHEN (prod->>'observed_receipt_groups')::bigint+(prod->>'observed_sku_rows')::bigint>0
     THEN (prod->>'total_rows')::bigint END
 WHERE prod IS NOT NULL
 UNION ALL SELECT 'sales.net_returns','SKUs with net recorded returns',
   (sales_review->>'anchor')::date,
   CASE WHEN sales_review->>'anchor' IS NOT NULL THEN (sales_review->>'total')::bigint END
 WHERE sales_review IS NOT NULL
 )
 SELECT jsonb_build_object('catalogue','EXECUTIVE_REVIEW','coverage','PARTIAL_CATALOGUE','rows',coalesce(jsonb_agg(to_jsonb(alerts)||jsonb_build_object('state',CASE WHEN findings IS NULL THEN 'UNAVAILABLE' WHEN findings>0 THEN 'REVIEW' ELSE 'CLEAR' END,'severity','REVIEW_ONLY') || CASE WHEN key='finance.debtor_kyc_incomplete' THEN jsonb_build_object(
   'exposure_amount',(SELECT CASE WHEN evidence_date IS NOT NULL THEN exposure_amount END FROM debtor_kyc),
   'deep_link',CASE WHEN (SELECT kyc FROM allowed) THEN jsonb_build_object('lens','finance','panel','debtor-kyc','partition','unclassified') END) WHEN key='production.evidence_gaps' THEN jsonb_build_object(
   'evidence_basis','OBSERVED_PRODUCTION_RECORDS',
   'deep_link',jsonb_build_object('lens','production','panel','exceptions'))
 WHEN key='sales.net_returns' THEN jsonb_build_object(
   'evidence_basis','RECORDED_NET_PACKAGE_COUNTS',
   'deep_link',CASE WHEN evidence_date IS NOT NULL THEN jsonb_build_object('lens','sales','panel','exceptions','activity','NET_RETURNS') END)
 WHEN key LIKE 'inventory.%' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','inventory','panel','exceptions'))
 WHEN key='production.overdue_wip' THEN jsonb_build_object(
   'deep_link',jsonb_build_object('lens','production','panel','pipeline'))
 ELSE '{}'::jsonb END
 ORDER BY key),'[]'::jsonb)) INTO result FROM alerts;
 RETURN result;
END $function$;
