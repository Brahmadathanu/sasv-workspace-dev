-- Install only in a disposable database alongside SASV_JIT_CANONICAL_ISOLATED.sql.
CREATE FUNCTION inv_planner_isolated.s4_plan(
 p_start date,p_end date,p_class integer DEFAULT NULL,p_rm_scope text DEFAULT 'normal'
) RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $fn$
DECLARE v_today date:=(now() AT TIME ZONE 'Asia/Kolkata')::date;
 v_month date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
 v_h integer;
BEGIN
 PERFORM public.require_permission('module:procurement-execution-console',false);
 IF p_start IS NULL OR p_end IS NULL OR p_start<>date_trunc('month',p_start)::date
 OR p_end<>date_trunc('month',p_end)::date OR p_end<p_start
 OR p_start<(v_month-interval '1 month')::date
 OR p_start>(v_month+interval '12 months')::date
 OR (p_class IS NOT NULL AND p_class NOT IN(1,2,5))
 OR p_rm_scope NOT IN('all','normal','jit') THEN RAISE EXCEPTION 'Invalid S4 horizon/class/scope'; END IF;
 v_h:=(12*extract(year from age(p_end,p_start))+extract(month from age(p_end,p_start))+1)::integer;
 IF v_h NOT BETWEEN 1 AND 6 THEN RAISE EXCEPTION 'S4 coverage horizon must be 1–6 months'; END IF;
 RETURN QUERY
 WITH mrp AS (
  SELECT p.material_class_id::bigint class_id,p.stock_item_id,p.uom_id,
   sum(p.procure_qty)::numeric b,count(*)::int mrp_months
  FROM public.v_mrp_procurement_plan p
  JOIN public.inv_stock_item si ON si.id=p.stock_item_id
  JOIN public.v_inv_stock_item_with_class c ON c.stock_item_id=p.stock_item_id
  WHERE p.month_start BETWEEN p_start AND p_end AND c.active
   AND (p_class IS NULL OR p.material_class_id=p_class)
   AND (p.material_class_id<>1 OR c.subcategory_code NOT IN('finished_bulk_material','semifinished_goods'))
   AND (p.material_class_id<>1 OR p_rm_scope='all'
        OR (p_rm_scope='jit' AND si.rm_procurement_mode='jit_procured')
        OR (p_rm_scope='normal' AND si.rm_procurement_mode IS DISTINCT FROM 'jit_procured'))
  GROUP BY 1,2,3
 ), usage AS (
  SELECT c.inv_stock_item_id item_id,sum(c.consumed_qty)::numeric consumed,
    count(*) FILTER (WHERE c.consumed_qty>0)::integer positive_months
  FROM public.v_inv_consumption_month_scoped c
  WHERE c.month_start>=(least(v_month,p_start)-interval '12 months')::date
    AND c.month_start<least(v_month,p_start)
    AND exists (select 1 from public.v_inv_consumption_rate_scoped r
                where r.inv_stock_item_id=c.inv_stock_item_id and r.data_fresh)
  GROUP BY 1 HAVING count(distinct c.month_start)=12 AND bool_and(c.month_valid is true)
 ), consumption_only AS (
  SELECT cl.category_id class_id,si.id stock_item_id,si.default_uom_id uom_id
  FROM usage u JOIN public.inv_stock_item si ON si.id=u.item_id
  JOIN public.v_inv_stock_item_with_class cl ON cl.stock_item_id=si.id
  WHERE si.active AND u.consumed>0 AND cl.category_id IN(1,2)
   -- A consumed item already represented by any MRP UOM must not enter
   -- a second default-UOM line. Its original MRP UOM remains REVIEW_REQUIRED.
   AND NOT EXISTS(SELECT 1 FROM mrp m WHERE m.class_id=cl.category_id AND m.stock_item_id=si.id)
   AND (p_class IS NULL OR p_class=cl.category_id)
   AND (cl.category_id<>1 OR cl.subcategory_code NOT IN('finished_bulk_material','semifinished_goods'))
   AND (cl.category_id<>1 OR p_rm_scope='all'
        OR (p_rm_scope='jit' AND si.rm_procurement_mode='jit_procured')
        OR (p_rm_scope='normal' AND si.rm_procurement_mode IS DISTINCT FROM 'jit_procured'))
 ), k AS (
  SELECT class_id,stock_item_id,uom_id FROM mrp
  UNION SELECT class_id,stock_item_id,uom_id FROM consumption_only
 ), st AS (
  SELECT s.inv_stock_item_id item_id,sum(s.qty_value) qty,count(*) source_count,max(s.source_kind) source
  FROM public.v_stock_current_by_item s JOIN (SELECT DISTINCT stock_item_id FROM k) z
    ON z.stock_item_id=s.inv_stock_item_id GROUP BY 1
 ), ib AS (
  SELECT i.material_class_id class_id,i.stock_item_id,i.uom_id,
   sum(greatest(0,i.remaining_qty)) unfulfilled,
   count(*) FILTER(WHERE i.remaining_qty>0) open_lines
  FROM public.v_proc_indent_line_balance i
  JOIN k ON k.class_id=i.material_class_id AND k.stock_item_id=i.stock_item_id AND k.uom_id=i.uom_id
  GROUP BY 1,2,3
 ), mq AS (
  SELECT m.stock_item_id,m.uom_id,count(*) policies,max(m.moq_qty) moq
  FROM public.inv_stock_item_moq_policy m
  JOIN (SELECT DISTINCT stock_item_id,uom_id FROM k) q ON q.stock_item_id=m.stock_item_id AND q.uom_id=m.uom_id
  WHERE m.is_active AND (m.effective_from IS NULL OR m.effective_from<=v_today)
   AND (m.effective_to IS NULL OR m.effective_to>=v_today) GROUP BY 1,2
 ), x AS (
  SELECT k.class_id,k.stock_item_id,k.uom_id,si.name item_name,un.code uom_code,
   coalesce(m.b,0) mrp_net,coalesce(m.mrp_months,0) mrp_months,
   u.consumed usage12,u.positive_months,
   s.qty stock_qty,s.source_count,s.source,
   coalesce(ib.unfulfilled,0) indent_qty,coalesce(ib.open_lines,0) open_indent_lines,
   coalesce(mq.policies,0) policies,mq.moq,si.default_uom_id,
   CASE WHEN k.class_id=1 THEN (SELECT max(as_of_date) FROM public.tally_rm_stock_snapshot)
        WHEN k.class_id=2 THEN (SELECT max(as_of_date) FROM public.tally_plm_stock_snapshot) END stock_as_of,
   u.consumed/12*v_h period_usage
  FROM k JOIN public.inv_stock_item si ON si.id=k.stock_item_id
   LEFT JOIN public.inv_uom un ON un.id=k.uom_id
   LEFT JOIN mrp m ON m.class_id=k.class_id AND m.stock_item_id=k.stock_item_id AND m.uom_id=k.uom_id
   LEFT JOIN usage u ON u.item_id=k.stock_item_id
   LEFT JOIN st s ON s.item_id=k.stock_item_id
   LEFT JOIN ib ON ib.class_id=k.class_id AND ib.stock_item_id=k.stock_item_id AND ib.uom_id=k.uom_id
   LEFT JOIN mq ON mq.stock_item_id=k.stock_item_id AND mq.uom_id=k.uom_id
 ), y AS (
 SELECT x.*,case when period_usage is not null then greatest(0,period_usage-coalesce(stock_qty,0)) end usage_stock_net,
  case when period_usage is not null then greatest(0,greatest(mrp_net,greatest(0,period_usage-coalesce(stock_qty,0)))-indent_qty) end net_after_indent,
  CASE WHEN class_id NOT IN(1,2) THEN 'MRP_ONLY_OTHER_CLASS'
   WHEN stock_qty IS NULL OR source_count<>1 OR source<>CASE WHEN class_id=1 THEN 'rm' ELSE 'plm' END THEN 'STOCK_MAPPING_REVIEW'
   WHEN stock_as_of IS NULL OR stock_as_of NOT BETWEEN v_today-1 AND v_today THEN 'STALE_STOCK_REVIEW'
   WHEN stock_qty<0 THEN 'NEGATIVE_STOCK_REVIEW'
   WHEN default_uom_id IS DISTINCT FROM uom_id OR uom_code IS NULL THEN 'UOM_REVIEW'
   WHEN policies>1 OR (moq IS NOT NULL AND moq<=0)
      OR (uom_code='Nos' AND moq IS NOT NULL AND moq<>ceil(moq)) THEN 'MOQ_POLICY_REVIEW'
   WHEN mrp_months NOT IN(0,v_h) THEN 'MRP_HORIZON_REVIEW'
   WHEN usage12 IS NULL THEN 'CANONICAL_USAGE_WITHHELD'
   ELSE 'AUTO_ELIGIBLE' END gate
 FROM x
 ), z AS (
  SELECT y.*,CASE WHEN gate<>'AUTO_ELIGIBLE' THEN NULL::numeric
   WHEN moq>0 THEN ceil(net_after_indent/moq)*moq
   WHEN uom_code='Nos' THEN ceil(net_after_indent)
   ELSE net_after_indent END qty FROM y
 )
 SELECT jsonb_build_object(
  'material_class_id',class_id,'stock_item_id',stock_item_id,'stock_item_name',item_name,
  'uom_id',uom_id,'uom_code',uom_code,'mrp_net_qty',mrp_net,
  'usage_12m',usage12,'positive_months',positive_months,'coverage_months',v_h,
  'period_consumption',period_usage,'stock_qty',stock_qty,'stock_as_of',stock_as_of,
  'stock_netted_consumption',usage_stock_net,'outstanding_indent_qty',indent_qty,
  'outstanding_indent_lines',open_indent_lines,'net_after_indent',net_after_indent,
  'moq_qty',moq,'gate',gate,'recommended_qty',qty,'consumption_only',mrp_months=0,
  'increment_vs_mrp',CASE WHEN qty IS NOT NULL THEN greatest(0,qty-mrp_net) END
 ) FROM z ORDER BY class_id,item_name;
END;$fn$;
CREATE FUNCTION inv_planner_isolated.s4_generate_pr(
 p_pr_number text,p_effective_from_date date,p_horizon_start_month date,
 p_horizon_end_month date,p_material_class_id integer,p_generation_filters jsonb,p_notes text,
 p_confirm boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public AS $fn$
DECLARE v_id bigint;v_scope text;v_count int;v_auto int;v_review int;v_missing int;
BEGIN
 PERFORM public.require_permission('module:procurement-execution-console',true);
 IF p_confirm IS DISTINCT FROM true THEN RAISE EXCEPTION 'S4 generation confirmation required'; END IF;
 IF p_pr_number IS NULL OR length(trim(p_pr_number))<3 THEN RAISE EXCEPTION 'PR number required'; END IF;
 IF p_horizon_start_month IS NULL OR p_horizon_end_month IS NULL THEN RAISE EXCEPTION 'S4 horizon required'; END IF;
 v_scope:=coalesce(nullif(trim(p_generation_filters->>'rm_scope'),''),'normal');
 -- Prevent two overlapping draft/active PRs with the same complete horizon.
 -- Shared horizon lock serializes concurrent creators across class and RM scope.
 PERFORM pg_advisory_xact_lock(hashtext('PEC_S4_HORIZON'),
    hashtext(p_horizon_start_month::text || ':' || p_horizon_end_month::text));
 IF EXISTS(
   SELECT 1 FROM public.proc_pr_header h
   WHERE h.status IN ('draft','active')
     AND h.horizon_start_month=p_horizon_start_month
     AND h.horizon_end_month=p_horizon_end_month
     AND (p_material_class_id IS NULL OR h.material_class_id IS NULL
       OR h.material_class_id=p_material_class_id)
     AND (p_material_class_id IS NULL OR h.material_class_id IS NULL
       OR p_material_class_id<>1 OR h.material_class_id<>1
       OR v_scope='all' OR coalesce(h.generation_filters->>'rm_scope','all')='all'
       OR coalesce(h.generation_filters->>'rm_scope','all')=v_scope)
 ) THEN
   RAISE EXCEPTION 'An active or draft PR already exists for this class/horizon; reconcile or revise the existing PR instead of generating a duplicate';
 END IF;
 -- Atomic: on any failure all newly created lines, header and evidence roll back.
 -- Preflight is permission-checked and validates the planning horizon before DML.
 PERFORM 1 FROM inv_planner_isolated.s4_plan(p_horizon_start_month,p_horizon_end_month,p_material_class_id,v_scope) LIMIT 1;
 v_id:=public.create_pr_from_mrp_plan_pec_internal(
  p_pr_number,p_effective_from_date,p_horizon_start_month,p_horizon_end_month,
  p_material_class_id,coalesce(p_generation_filters,'{}'::jsonb)
   || jsonb_build_object('source','hybrid_mrp_ccf','s4_mode','12_calendar_months',
      's4_generated_at',now(),'s4_automatic',true),
  p_notes
 );
 INSERT INTO public.proc_pr_ccf_generation_evidence(
   pr_id,material_class_id,stock_item_id,uom_id,baseline_mrp_qty,recommended_qty,decision,evidence
 )
 SELECT v_id,(x->>'material_class_id')::bigint,(x->>'stock_item_id')::bigint,
  (x->>'uom_id')::bigint,coalesce((x->>'mrp_net_qty')::numeric,0),
  (x->>'recommended_qty')::numeric,x->>'gate',x
 FROM inv_planner_isolated.s4_plan(p_horizon_start_month,p_horizon_end_month,p_material_class_id,v_scope) x;
 GET DIAGNOSTICS v_count=ROW_COUNT;
 IF v_count=0 THEN RAISE EXCEPTION 'No eligible planning materials found for this PR'; END IF;

 -- Auto update only fully evidenced lines. Store original MRP in immutable audit.
 UPDATE public.proc_pr_line l SET
   system_suggested_qty=e.recommended_qty,
   requested_qty=e.recommended_qty,
   manual_delta_qty=0,
   manual_reason=NULL,
   updated_at=now()
 FROM public.proc_pr_ccf_generation_evidence e
 WHERE e.pr_id=v_id AND l.pr_id=v_id AND e.decision='AUTO_ELIGIBLE'
  AND e.recommended_qty IS NOT NULL
  AND e.material_class_id=l.material_class_id AND e.stock_item_id=l.stock_item_id
  AND e.uom_id=l.uom_id;

 -- Consumption-only and other planning candidates absent from MRP have
 -- their own lines, with 0 qty + review status if not evidence eligible.
 INSERT INTO public.proc_pr_line(
   pr_id,material_class_id,stock_item_id,uom_id,
   system_suggested_qty,requested_qty,manual_delta_qty,manual_reason
 )
 SELECT v_id,e.material_class_id,e.stock_item_id,e.uom_id,
    CASE WHEN e.decision='AUTO_ELIGIBLE' THEN coalesce(e.recommended_qty,0) ELSE 0 END,
    CASE WHEN e.decision='AUTO_ELIGIBLE' THEN coalesce(e.recommended_qty,0) ELSE 0 END,
    0,NULL
 FROM public.proc_pr_ccf_generation_evidence e
 WHERE e.pr_id=v_id AND NOT EXISTS(
   SELECT 1 FROM public.proc_pr_line l
   WHERE l.pr_id=v_id AND l.material_class_id=e.material_class_id
    AND l.stock_item_id=e.stock_item_id AND l.uom_id=e.uom_id
 );
 SELECT count(*) FILTER(WHERE decision='AUTO_ELIGIBLE'),
  count(*) FILTER(WHERE decision<>'AUTO_ELIGIBLE'),
  count(*) FILTER(WHERE (evidence->>'consumption_only')::boolean)
 INTO v_auto,v_review,v_missing
 FROM public.proc_pr_ccf_generation_evidence WHERE pr_id=v_id;
 RETURN jsonb_build_object('pr_id',v_id,'pr_number',trim(p_pr_number),
   'total_candidates',v_count,'auto_evidenced_lines',v_auto,
   'review_required_lines',v_review,'consumption_only_lines',v_missing,
   'mode','hybrid_mrp_ccf','status','draft');
END;$fn$;
CREATE FUNCTION inv_planner_isolated.ccf_preview(p_pr_id bigint)
RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $fn$
BEGIN
  PERFORM public.require_permission('module:procurement-execution-console',false);
  IF NOT EXISTS (SELECT 1 FROM public.proc_pr_header WHERE pr_id=p_pr_id) THEN
    RAISE EXCEPTION 'PR not found' USING ERRCODE='P0002';
  END IF;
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
       si.name item_name,si.active item_active,iu.code uom_code,iu.dimension_id
    FROM h JOIN public.proc_pr_line pl ON pl.pr_id=h.pr_id
    JOIN public.inv_stock_item si ON si.id=pl.stock_item_id
    LEFT JOIN public.inv_uom iu ON iu.id=pl.uom_id
  ), consumption AS (
    SELECT l.pr_line_id,
       CASE WHEN count(distinct c.month_start)=12 AND bool_and(c.month_valid is true)
          AND bool_and(l.uom_id=si.default_uom_id)
          AND bool_and(coalesce(r.data_fresh,false))
         THEN sum(c.consumed_qty) END issue_qty_12m,
       count(c.month_start) FILTER (WHERE c.consumed_qty>0 AND c.month_valid)::integer usage_month_count,
       max(c.month_start) FILTER (WHERE c.consumed_qty>0 AND c.month_valid) AS latest_usage_month
    FROM l
    JOIN public.inv_stock_item si ON si.id=l.stock_item_id
    LEFT JOIN public.v_inv_consumption_rate_scoped r ON r.inv_stock_item_id=l.stock_item_id
    LEFT JOIN public.v_inv_consumption_month_scoped c
     ON c.inv_stock_item_id=l.stock_item_id
     AND c.month_start>= (l.horizon_start_month - interval '12 months')::date
     AND c.month_start< l.horizon_start_month
    GROUP BY l.pr_line_id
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
    SELECT l.*,c.issue_qty_12m,c.usage_month_count,c.latest_usage_month,
      s.on_hand_qty,s.source_kind,s.source_rows,
      COALESCE(i.outstanding_indent_qty,0) outstanding_indent_qty,
      COALESCE(i.outstanding_indent_lines,0) outstanding_indent_lines,
      COALESCE(m.policy_count,0) policy_count,m.moq_qty,
      (c.issue_qty_12m / 12) AS avg_calendar_12m,
      (c.issue_qty_12m / 12 * l.coverage_months) AS gross_consumption_coverage,
      CASE WHEN c.issue_qty_12m IS NOT NULL THEN GREATEST(0,(c.issue_qty_12m / 12 * l.coverage_months) - COALESCE(s.on_hand_qty,0)) END AS stock_netted_coverage,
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
      CASE WHEN d.issue_qty_12m IS NOT NULL THEN GREATEST(0,d.stock_netted_coverage-d.outstanding_indent_qty) END AS net_coverage_after_indent,
      CASE WHEN d.issue_qty_12m IS NULL OR d.on_hand_qty IS NULL OR d.uom_code IS NULL OR d.policy_count>1
               OR (d.uom_code='Nos' AND d.moq_qty IS NOT NULL AND d.moq_qty<>ceil(d.moq_qty))
           THEN NULL::numeric
           WHEN d.moq_qty>0 THEN ceil(GREATEST(0,d.stock_netted_coverage-d.outstanding_indent_qty)/d.moq_qty)*d.moq_qty
           WHEN d.uom_code='Nos' THEN ceil(GREATEST(0,d.stock_netted_coverage-d.outstanding_indent_qty))
           ELSE GREATEST(0,d.stock_netted_coverage-d.outstanding_indent_qty)
      END AS rounded_ccf_candidate
    FROM detail d
  )
  SELECT jsonb_build_object(
    'pr_id',pr_id,'pr_number',pr_number,'pr_status',status,
    'pr_line_id',pr_line_id,'stock_item_id',stock_item_id,'stock_item_name',item_name,
    'material_class_id',material_class_id,'uom_id',uom_id,'uom_code',uom_code,
    'coverage_months',coverage_months,'usage_12m',issue_qty_12m,
    'months_with_usage',case when issue_qty_12m is not null then usage_month_count end,
    'latest_usage_month',case when issue_qty_12m is not null then latest_usage_month end,
    'calendar_monthly_average',avg_calendar_12m,
    'gross_coverage',gross_consumption_coverage,'stock_on_hand',on_hand_qty,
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
      WHEN issue_qty_12m IS NULL THEN 'CANONICAL_USAGE_WITHHELD'
      WHEN NOT item_active THEN 'INACTIVE_ITEM'
      WHEN manual_delta_qty<0 THEN 'MANUAL_OVERRIDE_REVIEW'
      WHEN on_hand_qty IS NULL OR stock_watermark IS NULL THEN 'STOCK_SOURCE_REVIEW'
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
$fn$;

CREATE FUNCTION inv_planner_isolated.ccf_apply_draft_line(
  p_pr_line_id bigint,
  p_expected_effective_qty numeric,
  p_expected_ccf_floor numeric,
  p_expected_stock_as_of date,
  p_reason text,
  p_confirm boolean
)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public
AS $fn$
DECLARE
  v_pr_id bigint;
  v_pr_status text;
  v_pr_created timestamptz;
  v_requested numeric;
  v_effective numeric;
  v_delta numeric;
  v_existing_reason text;
  v_preview jsonb;
  v_floor numeric;
  v_source_date date;
  v_review_state text;
  v_pr_number text;
BEGIN
  PERFORM public.require_permission('module:procurement-execution-console',true);
  IF p_confirm IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Explicit consumption-coverage approval is required';
  END IF;
  IF length(trim(coalesce(p_reason,'')))<20 THEN
    RAISE EXCEPTION 'Provide an audit reason of at least 20 characters';
  END IF;
  IF p_pr_line_id IS NULL OR p_expected_effective_qty IS NULL
      OR p_expected_ccf_floor IS NULL OR p_expected_stock_as_of IS NULL THEN
    RAISE EXCEPTION 'Expected PR line, quantity, floor and stock watermark are required';
  END IF;

  SELECT pl.pr_id INTO v_pr_id FROM public.proc_pr_line pl
    WHERE pl.pr_line_id=p_pr_line_id;
  IF v_pr_id IS NULL THEN RAISE EXCEPTION 'PR line not found'; END IF;

  -- Canonical locking order: header, then line. No stale read is trusted.
  SELECT h.status,h.created_at,h.pr_number
    INTO v_pr_status,v_pr_created,v_pr_number
  FROM public.proc_pr_header h WHERE h.pr_id=v_pr_id FOR UPDATE;
  IF v_pr_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'CCF is editable only on draft PRs';
  END IF;
  SELECT pl.requested_qty,COALESCE(pl.manual_delta_qty,0),
         COALESCE(pl.manual_reason,''),GREATEST(0,pl.requested_qty+COALESCE(pl.manual_delta_qty,0))
    INTO v_requested,v_delta,v_existing_reason,v_effective
  FROM public.proc_pr_line pl
  WHERE pl.pr_line_id=p_pr_line_id AND pl.pr_id=v_pr_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PR line was changed; reopen coverage preview'; END IF;
  IF v_delta<>0 OR v_existing_reason<>'' THEN
    RAISE EXCEPTION 'Manually adjusted PR line requires separate review';
  END IF;
  IF v_effective IS DISTINCT FROM p_expected_effective_qty THEN
    RAISE EXCEPTION 'PR quantity changed; reopen coverage preview';
  END IF;

  SELECT x INTO v_preview FROM inv_planner_isolated.ccf_preview(v_pr_id) x
  WHERE (x->>'pr_line_id')::bigint=p_pr_line_id;
  IF v_preview IS NULL THEN RAISE EXCEPTION 'Coverage evidence unavailable'; END IF;
  v_review_state := v_preview->>'review_state';
  IF v_review_state IS DISTINCT FROM 'ANCHOR_AND_POLICY_REVIEW' THEN
    RAISE EXCEPTION 'Coverage evidence requires additional review: %',v_review_state;
  END IF;
  IF COALESCE((v_preview->>'months_with_usage')::integer,0)=0 THEN
    RAISE EXCEPTION 'No verified consumption history';
  END IF;
  IF COALESCE((v_preview->>'outstanding_indent_lines')::integer,0)<>0 THEN
    RAISE EXCEPTION 'Outstanding indent reconciliation is required';
  END IF;
  IF (v_preview->>'stock_on_hand')::numeric < 0 THEN
    RAISE EXCEPTION 'Negative stock balance requires review';
  END IF;
  v_source_date := (v_preview->>'stock_as_of')::date;
  IF v_source_date IS NULL OR v_source_date<>p_expected_stock_as_of
      OR v_source_date<>((v_pr_created AT TIME ZONE 'Asia/Kolkata')::date)
      OR v_source_date<>((now() AT TIME ZONE 'Asia/Kolkata')::date) THEN
    RAISE EXCEPTION 'Stock/PR source anchor changed; reopen evidence review';
  END IF;
  v_floor := (v_preview->>'illustrative_ccf_floor')::numeric;
  IF v_floor IS NULL OR v_floor<=v_effective OR v_floor IS DISTINCT FROM p_expected_ccf_floor THEN
    RAISE EXCEPTION 'Coverage floor is stale, unavailable or does not exceed this PR line';
  END IF;
  IF v_floor>1000000000 THEN
    RAISE EXCEPTION 'Coverage quantity exceeds safety threshold; separate review required';
  END IF;

  -- Preserve original system/production MRP suggestion. Audit the CCF increase
  -- as a deliberately accepted manual delta through existing guarded lifecycle.
  PERFORM public.proc_pr_set_manual_delta_pec_internal(
    p_pr_line_id,
    v_floor - v_requested,
    trim(p_reason) || ' [S4 CCF, 12 calendar months, stock-as-of '
      || v_source_date::text || ', approved by ' || auth.uid()::text || ']'
  );
  RETURN jsonb_build_object(
    'pr_id',v_pr_id,'pr_number',v_pr_number,
    'pr_line_id',p_pr_line_id,'previous_effective_qty',v_effective,
    'new_effective_qty',v_floor,'approved_increment',v_floor-v_effective,
    'stock_as_of',v_source_date,'action','CCF_APPROVED_DRAFT_ONLY'
  );
END;
$fn$;
revoke all on function inv_planner_isolated.s4_plan(date,date,integer,text) from public,anon,authenticated;
revoke all on function inv_planner_isolated.s4_generate_pr(text,date,date,date,integer,jsonb,text,boolean) from public,anon,authenticated;
revoke all on function inv_planner_isolated.ccf_preview(bigint) from public,anon,authenticated;
revoke all on function inv_planner_isolated.ccf_apply_draft_line(bigint,numeric,numeric,date,text,boolean) from public,anon,authenticated;
