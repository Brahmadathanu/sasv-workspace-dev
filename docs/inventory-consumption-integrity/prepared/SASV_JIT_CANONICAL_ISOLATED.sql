-- Install only in an isolated PostgreSQL instance. Keep the current MRP plan and
-- writer guards, but source the optional demand comparison from canonical history.
create schema if not exists inv_planner_isolated;

create function inv_planner_isolated.jit_mrp_plan(
  p_start date,p_end date,p_compare_consumption boolean default true
) returns setof jsonb language sql stable set search_path=pg_catalog,public as $$
  with plans as materialized (
    select p from public.proc_pec_jit_mrp_plan(p_start,p_end,false) p
  ), anchor as (
    select least(p_start,date_trunc('month',now() at time zone 'Asia/Kolkata')::date) month_start
  ), history as (
    select m.inv_stock_item_id,
      count(distinct m.month_start)=12 and bool_and(m.month_valid is true) qualified,
      sum(m.consumed_qty) consumed,
      count(*) filter (where m.consumed_qty>0) positive_months
    from public.v_inv_consumption_month_scoped m cross join anchor a
    where p_compare_consumption is true
      and m.month_start>=a.month_start-interval '12 months' and m.month_start<a.month_start
      and m.inv_stock_item_id in (select (p->>'stock_item_id')::bigint from plans)
    group by 1
  ), qualified as (
    select p, h.positive_months,
      case when h.qualified and (p->>'uom_id')::bigint=i.default_uom_id
        and exists(select 1 from public.v_inv_consumption_rate_scoped r
                   where r.inv_stock_item_id=i.id and r.data_fresh)
      then h.consumed end qty
    from plans join public.inv_stock_item i on i.id=(p->>'stock_item_id')::bigint
    left join history h on h.inv_stock_item_id=i.id
  )
  select p || jsonb_build_object(
    'consumption_comparison',p_compare_consumption is true,
    'comparison_status',case when p_compare_consumption is not true then 'DISABLED'
      when qty is null then 'WITHHELD' when qty=0 then 'VERIFIED_ZERO' else 'VALID' end,
    'usage_12m',qty,
    'positive_months',case when qty is not null then positive_months end,
    'period_consumption',qty/12*(p->>'coverage_months')::integer,
    'consumption_gap_vs_mrp',case when qty is not null then
      greatest(0,qty/12*(p->>'coverage_months')::integer-(p->>'mrp_net_qty')::numeric) end
  ) from qualified;
$$;
revoke all on function inv_planner_isolated.jit_mrp_plan(date,date,boolean) from public,anon,authenticated;

CREATE FUNCTION inv_planner_isolated.jit_generate_pr(
 p_pr_number text,p_effective_from_date date,p_horizon_start_month date,
 p_horizon_end_month date,p_generation_filters jsonb,p_notes text,
 p_compare_consumption boolean,p_confirm boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public AS $fn$
DECLARE v_id bigint;v_scope text;v_count int;v_auto int;v_review int;v_unlined int;
BEGIN
 PERFORM public.require_permission('module:procurement-execution-console',true);
 IF p_confirm IS DISTINCT FROM true THEN RAISE EXCEPTION 'JIT generation confirmation required'; END IF;
 IF p_pr_number IS NULL OR length(trim(p_pr_number))<3 THEN RAISE EXCEPTION 'PR number required'; END IF;
 IF p_horizon_start_month IS NULL OR p_horizon_end_month IS NULL THEN RAISE EXCEPTION 'JIT horizon required'; END IF;
 -- The route is owned by the server: this writer is RM + JIT-only. A caller-supplied conflicting scope is rejected.
 v_scope:=coalesce(nullif(trim(p_generation_filters->>'rm_scope'),''),'jit');
 IF v_scope<>'jit' THEN RAISE EXCEPTION 'JIT generator only accepts the RM (JIT Only) scope'; END IF;
 -- Same shared horizon lock and duplicate rule as the S4 hybrid generator (class 1, scope jit).
 PERFORM pg_advisory_xact_lock(hashtext('PEC_S4_HORIZON'),
    hashtext(p_horizon_start_month::text || ':' || p_horizon_end_month::text));
 IF EXISTS(
   SELECT 1 FROM public.proc_pr_header h
   WHERE h.status IN ('draft','active')
     AND h.horizon_start_month=p_horizon_start_month
     AND h.horizon_end_month=p_horizon_end_month
     AND (h.material_class_id IS NULL OR h.material_class_id=1)
     AND (h.material_class_id IS NULL
       OR coalesce(h.generation_filters->>'rm_scope','all') IN ('all','jit'))
 ) THEN
   RAISE EXCEPTION 'An active or draft PR already exists for this class/horizon; reconcile or revise the existing PR instead of generating a duplicate';
 END IF;
 -- Validates horizon/permission before any DML; the whole writer is atomic.
 PERFORM 1 FROM inv_planner_isolated.jit_mrp_plan(p_horizon_start_month,p_horizon_end_month,p_compare_consumption) LIMIT 1;
 v_id:=public.create_pr_from_mrp_plan_pec_internal(
  p_pr_number,p_effective_from_date,p_horizon_start_month,p_horizon_end_month,
  1,coalesce(p_generation_filters,'{}'::jsonb)
   || jsonb_build_object('rm_scope','jit','source','jit_mrp','s4_mode','jit_mrp',
      's4_generated_at',now(),'s4_automatic',true,
      'jit_consumption_comparison',coalesce(p_compare_consumption,false)),
  p_notes
 );
 INSERT INTO public.proc_pr_ccf_generation_evidence(
   pr_id,material_class_id,stock_item_id,uom_id,baseline_mrp_qty,recommended_qty,decision,evidence
 )
 SELECT v_id,(x->>'material_class_id')::bigint,(x->>'stock_item_id')::bigint,
  (x->>'uom_id')::bigint,coalesce((x->>'mrp_net_qty')::numeric,0),
  (x->>'recommended_qty')::numeric,x->>'gate',x
 FROM inv_planner_isolated.jit_mrp_plan(p_horizon_start_month,p_horizon_end_month,p_compare_consumption) x;
 GET DIAGNOSTICS v_count=ROW_COUNT;
 IF v_count=0 THEN RAISE EXCEPTION 'No JIT MRP requirement found for this horizon'; END IF;
 -- The candidate set and the MRP-created lines are defined by the same predicate; any divergence aborts.
 SELECT count(*) INTO v_unlined FROM public.proc_pr_ccf_generation_evidence e
  WHERE e.pr_id=v_id AND NOT EXISTS(SELECT 1 FROM public.proc_pr_line l
   WHERE l.pr_id=v_id AND l.material_class_id=e.material_class_id
    AND l.stock_item_id=e.stock_item_id AND l.uom_id=e.uom_id);
 IF v_unlined>0 THEN RAISE EXCEPTION 'JIT plan and MRP lines diverged (% items); nothing was written',v_unlined; END IF;
 UPDATE public.proc_pr_line l SET
   system_suggested_qty=e.recommended_qty,requested_qty=e.recommended_qty,
   manual_delta_qty=0,manual_reason=NULL,updated_at=now()
 FROM public.proc_pr_ccf_generation_evidence e
 WHERE e.pr_id=v_id AND l.pr_id=v_id AND e.decision='AUTO_ELIGIBLE'
  AND e.recommended_qty IS NOT NULL
  AND e.material_class_id=l.material_class_id AND e.stock_item_id=l.stock_item_id
  AND e.uom_id=l.uom_id;
 SELECT count(*) FILTER(WHERE decision='AUTO_ELIGIBLE'),count(*) FILTER(WHERE decision<>'AUTO_ELIGIBLE')
  INTO v_auto,v_review FROM public.proc_pr_ccf_generation_evidence WHERE pr_id=v_id;
 RETURN jsonb_build_object('pr_id',v_id,'pr_number',trim(p_pr_number),
   'total_candidates',v_count,'auto_evidenced_lines',v_auto,
   'review_required_lines',v_review,'consumption_only_lines',0,
   'mode','jit_mrp','status','draft');
END;$fn$;
REVOKE ALL ON FUNCTION inv_planner_isolated.jit_generate_pr(text,date,date,date,jsonb,text,boolean,boolean) FROM PUBLIC,anon,authenticated;
