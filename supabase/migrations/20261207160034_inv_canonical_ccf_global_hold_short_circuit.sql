CREATE OR REPLACE FUNCTION public.proc_pec_ccf_pr_canonical_preview(p_pr_id bigint)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE
  v_anchor date;
  v_global boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authenticated session required' USING ERRCODE='42501';
  END IF;
  PERFORM public.require_permission('module:procurement-execution-console',false);
  IF NOT EXISTS (SELECT 1 FROM public.proc_pr_header WHERE pr_id=p_pr_id) THEN
    RAISE EXCEPTION 'PR not found' USING ERRCODE='P0002';
  END IF;
  SELECT horizon_start_month INTO v_anchor FROM public.proc_pr_header WHERE pr_id=p_pr_id;
  select exists (
            select 1 from public.inv_movement_line l
            where l.voucher_type='RM - Issue' and l.inv_stock_item_id is null
              and l.voucher_date >= (v_anchor-interval '12 months')::date
              and l.voucher_date < least(v_anchor,date_trunc('month',now() at time zone 'Asia/Kolkata')::date)
              and l.movement_class not in ('production_stub','order_no_stock_effect')
              and (l.consumption_sign<>0 or l.replenishment_sign<>0 or l.classification_status='UNCLASSIFIED')
              and exists (select 1 from public.v_inv_movement_month_coverage m
                          where m.expected_company=l.company
                            and m.month_start=date_trunc('month',l.voucher_date)::date
                            and m.is_elapsed)
              and not exists (select 1 from public.inv_movement_demand_scope d
                              where (d.company,d.voucher_guid,d.line_key)=(l.company,l.voucher_guid,l.line_key))
        ) INTO v_global;
  RETURN QUERY
  WITH h AS (
    SELECT pr_id,pr_number,status,material_class_id,horizon_start_month,horizon_end_month,created_at,
      (12*EXTRACT(YEAR FROM age(horizon_end_month,horizon_start_month))
        +EXTRACT(MONTH FROM age(horizon_end_month,horizon_start_month))+1)::integer coverage_months
    FROM public.proc_pr_header WHERE pr_id=p_pr_id
  ), l AS (
    SELECT h.*, pl.pr_line_id,pl.stock_item_id,pl.uom_id,
       pl.system_suggested_qty,pl.requested_qty,COALESCE(pl.manual_delta_qty,0)::numeric manual_delta_qty,
       GREATEST(0,pl.requested_qty+COALESCE(pl.manual_delta_qty,0)) AS effective_qty,
       si.name item_name,si.active item_active,si.default_uom_id,iu.code uom_code,iu.dimension_id
    FROM h JOIN public.proc_pr_line pl ON pl.pr_id=h.pr_id
    JOIN public.inv_stock_item si ON si.id=pl.stock_item_id
    LEFT JOIN public.inv_uom iu ON iu.id=pl.uom_id
  ), monthly AS MATERIALIZED (
    SELECT m.inv_stock_item_id,m.month_start,m.month_valid,m.consumed_qty,m.month_status
    FROM public.v_inv_consumption_month_scoped m
    WHERE NOT v_global AND m.is_elapsed
      AND m.month_start >= (v_anchor-interval '12 months')::date AND m.month_start < v_anchor
      AND EXISTS(SELECT 1 FROM l WHERE l.stock_item_id=m.inv_stock_item_id)
  ), consumption AS (
    SELECT l.pr_line_id,
       CASE WHEN bool_and(c.month_valid) AND count(c.month_start)=12 AND f.fresh IS TRUE
                  AND l.default_uom_id=l.uom_id THEN sum(c.consumed_qty) END issue_qty_12m,
       CASE WHEN bool_and(c.month_valid) AND count(c.month_start)=12 AND f.fresh IS TRUE
                  AND l.default_uom_id=l.uom_id
            THEN count(*) FILTER (WHERE c.consumed_qty>0)::integer END usage_month_count,
       CASE WHEN bool_and(c.month_valid) AND count(c.month_start)=12 AND f.fresh IS TRUE
                  AND l.default_uom_id=l.uom_id THEN max(c.month_start) END latest_usage_month,
       CASE WHEN l.default_uom_id IS DISTINCT FROM l.uom_id THEN 'UOM_REVIEW'
            WHEN v_global THEN 'UNRESOLVED_IDENTITIES'
            WHEN count(c.month_start)<>12 THEN 'INCOMPLETE_HISTORICAL_WINDOW'
            WHEN NOT bool_and(c.month_valid) THEN min(c.month_status) FILTER (WHERE NOT c.month_valid)
            WHEN f.fresh IS DISTINCT FROM true THEN 'STALE_REPORTING_COVERAGE'
            WHEN sum(c.consumed_qty)=0 THEN 'VERIFIED_ZERO' ELSE 'VALID' END consumption_status
    FROM l
    LEFT JOIN monthly c
      ON c.inv_stock_item_id=l.stock_item_id
      AND c.month_start>= (l.horizon_start_month - interval '12 months')::date
      AND c.month_start< l.horizon_start_month
    CROSS JOIN (
       SELECT count(*)=8 AND count(b.extract_date)=8 AND coalesce(bool_and(b.last_attempt_status='SUCCESS'),false) fresh
       FROM generate_series(1,8) AS d(offset_days)
       CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date-d.offset_days as reporting_date) e
       LEFT JOIN public.inv_movement_company mc ON mc.active AND e.reporting_date BETWEEN mc.fy_from AND mc.fy_to
       LEFT JOIN public.v_inv_movement_receipted_day b ON b.company=mc.company AND b.extract_date=e.reporting_date
    ) f
    GROUP BY l.pr_line_id,l.default_uom_id,l.uom_id,f.fresh
  ), stock AS (
    SELECT s.inv_stock_item_id stock_item_id,COUNT(*)::integer source_rows,
       SUM(s.qty_value)::numeric on_hand_qty,
       MAX(s.source_kind) source_kind
    FROM public.v_stock_current_by_item s
    JOIN (SELECT DISTINCT stock_item_id FROM l) q ON q.stock_item_id=s.inv_stock_item_id
    GROUP BY s.inv_stock_item_id
  ), indents AS (
    SELECT ib.material_class_id,ib.stock_item_id,ib.uom_id,
       SUM(GREATEST(0,ib.remaining_qty))::numeric outstanding_indent_qty,
       COUNT(*) FILTER (WHERE ib.remaining_qty>0)::integer outstanding_indent_lines
    FROM public.v_proc_indent_line_balance ib
    JOIN (SELECT DISTINCT material_class_id,stock_item_id,uom_id FROM l) q
      ON q.material_class_id=ib.material_class_id AND q.stock_item_id=ib.stock_item_id AND q.uom_id=ib.uom_id
    GROUP BY ib.material_class_id,ib.stock_item_id,ib.uom_id
  ), moq AS (
    SELECT m.stock_item_id,m.uom_id,COUNT(*)::integer policy_count,MAX(m.moq_qty)::numeric moq_qty
    FROM public.inv_stock_item_moq_policy m JOIN (SELECT DISTINCT stock_item_id,uom_id FROM l) q
      ON q.stock_item_id=m.stock_item_id AND q.uom_id=m.uom_id
    CROSS JOIN h
    WHERE m.is_active AND (m.effective_from IS NULL OR m.effective_from<=h.horizon_start_month)
       AND (m.effective_to IS NULL OR m.effective_to>=h.horizon_start_month)
    GROUP BY m.stock_item_id,m.uom_id
  ), watermarks AS (
    SELECT (SELECT max(as_of_date) FROM public.tally_rm_stock_snapshot) rm_as_of,
           (SELECT max(as_of_date) FROM public.tally_plm_stock_snapshot) pm_as_of
  ), detail AS (
    SELECT l.*,c.issue_qty_12m,c.usage_month_count,c.latest_usage_month,c.consumption_status,
      s.on_hand_qty,s.source_kind,s.source_rows,
      COALESCE(i.outstanding_indent_qty,0) outstanding_indent_qty,
      COALESCE(i.outstanding_indent_lines,0) outstanding_indent_lines,
      COALESCE(m.policy_count,0) policy_count,m.moq_qty,
      (c.issue_qty_12m / 12) AS avg_calendar_12m,
      (c.issue_qty_12m / 12 * l.coverage_months) AS gross_consumption_coverage,
      NULL::numeric AS stock_netted_coverage,
      CASE WHEN s.source_kind='rm' THEN w.rm_as_of
           WHEN s.source_kind='plm' THEN w.pm_as_of END AS stock_watermark
    FROM l JOIN consumption c ON c.pr_line_id=l.pr_line_id
    LEFT JOIN stock s ON s.stock_item_id=l.stock_item_id
    LEFT JOIN indents i ON i.material_class_id=l.material_class_id
      AND i.stock_item_id=l.stock_item_id AND i.uom_id=l.uom_id
    LEFT JOIN moq m ON m.stock_item_id=l.stock_item_id AND m.uom_id=l.uom_id
    CROSS JOIN watermarks w
  ), computed AS (
    SELECT d.*,
      NULL::numeric AS net_coverage_after_indent,
      NULL::numeric AS rounded_ccf_candidate
    FROM detail d
  )
  SELECT jsonb_build_object(
    'pr_id',pr_id,'pr_number',pr_number,'pr_status',status,
    'pr_line_id',pr_line_id,'stock_item_id',stock_item_id,'stock_item_name',item_name,
    'material_class_id',material_class_id,'uom_id',uom_id,'uom_code',uom_code,
    'coverage_months',coverage_months,'usage_12m',issue_qty_12m,
    'months_with_usage',usage_month_count,'latest_usage_month',latest_usage_month,
    'calendar_monthly_average',avg_calendar_12m,
    'gross_coverage',gross_consumption_coverage,'stock_on_hand',NULL,
    'observed_stock_on_hand',on_hand_qty,'physical_stock_status','PHYSICAL_STOCK_UNVERIFIED',
    'consumption_status',consumption_status,
    'stock_source',source_kind,'stock_as_of',stock_watermark,
    'mrp_suggested_qty',system_suggested_qty,'pr_effective_qty',effective_qty,
    'manual_delta_qty',manual_delta_qty,'outstanding_indent_qty',outstanding_indent_qty,
    'outstanding_indent_lines',outstanding_indent_lines,
    'stock_netted_coverage',stock_netted_coverage,
    'net_coverage_after_indents',net_coverage_after_indent,
    'moq_policy_count',policy_count,'moq_qty',moq_qty,
    'illustrative_ccf_floor',rounded_ccf_candidate,
    'illustrative_increment',CASE WHEN rounded_ccf_candidate IS NOT NULL
      THEN GREATEST(0,rounded_ccf_candidate-effective_qty) ELSE NULL END,
    'review_state',CASE
      WHEN NOT item_active THEN 'INACTIVE_ITEM'
      WHEN manual_delta_qty<0 THEN 'MANUAL_OVERRIDE_REVIEW'
      WHEN consumption_status NOT IN ('VALID','VERIFIED_ZERO') THEN consumption_status
      WHEN stock_netted_coverage IS NULL THEN 'PHYSICAL_STOCK_UNVERIFIED'
      WHEN uom_code IS NULL OR policy_count>1 THEN 'UOM_OR_MOQ_POLICY_REVIEW'
      WHEN uom_code='Nos' AND moq_qty<>ceil(moq_qty) THEN 'COUNT_MOQ_REVIEW'
      WHEN usage_month_count=0 THEN 'NO_USAGE_HISTORY'
      WHEN outstanding_indent_lines>0 THEN 'OUTSTANDING_INDENTS_REVIEW'
      ELSE 'ANCHOR_AND_POLICY_REVIEW' END,
    'advisory_only',true,
    'approved_incremental_pr_qty',NULL
  )
  FROM computed
  ORDER BY pr_line_id;
END;
$function$
;
revoke all on function public.proc_pec_ccf_pr_canonical_preview(bigint) from public,anon,authenticated;
grant execute on function public.proc_pec_ccf_pr_canonical_preview(bigint) to authenticated;
