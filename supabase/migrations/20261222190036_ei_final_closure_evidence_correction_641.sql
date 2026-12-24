-- EI final closure evidence correction (#641). Forward-only; applied migrations are not edited.
-- Proposal: docs/executive-intelligence-r2/EI_FINAL_CLOSURE_EVIDENCE_CORRECTION_PROPOSAL_20261223.md (owner amendment takes precedence).
-- 1. Management PEQ gate figures use the PEQ evidence contract (GATE_EVIDENCE_V1): "evidence review" is never counted as blocked.
-- 2. On-screen-only data-quality diagnostics as section 'exception_diagnostics' of the existing section endpoint (never in documents).
-- 3. The PEC S5 IND calculation moves unchanged into a private core shared with EI; fuel history is included and an incomplete
--    12-month history can no longer stand in for a missing operator plan.
-- 4. Requirement evidence is captured once and carries an explicit assessment state.
-- No new table, business data, cron, grant to API roles or signature change. No PR writer change. (Only the three prior function
-- definitions are recorded in the existing app_private.material_readiness_rollback_defs store.)
-- Rollback: scripts/periodic-reporting/ei-final-closure-evidence-641-rollback.sql

-- BEGIN PREIMAGE GUARD
DO $guard$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)','f676a5e83fcddcc9f437598d7b01f60b'),
  ('periodic_private.active_queue_coverage()','8b567669b76829d9be54e86fec20cd22'),
  ('periodic_private.material_priority_v1(jsonb,jsonb,boolean)','9464e4d332dc6ec47f7c24d80a5327c5'),
  ('periodic_private.requirement_exceptions_v1(jsonb)','dbcdba4eb025da20e5db84ddeb1325bf'),
  ('app_private.material_readiness_serving_v1(boolean)','78dfb3773847678ca22ae0cb5a0834a7'),
  ('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)','ad06a1eb9790a84101a4a53752bea7f4')
 ) v(fn,hash) LOOP
  IF md5(pg_get_functiondef(r.fn::regprocedure))<>r.hash THEN
   RAISE EXCEPTION 'preimage mismatch for %', r.fn USING ERRCODE='object_not_in_prerequisite_state';
  END IF;
 END LOOP;
END $guard$;
-- END PREIMAGE GUARD

-- exact prior definitions for the rollback script (same store the earlier periodic migrations use)
INSERT INTO app_private.material_readiness_rollback_defs(name,definition,definition_md5)
SELECT v.n,pg_get_functiondef(v.fn::regprocedure),md5(pg_get_functiondef(v.fn::regprocedure)) FROM (VALUES
 ('section_v1_pre641e','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'),
 ('active_queue_coverage_pre641e','periodic_private.active_queue_coverage()'),
 ('pec_s5_unified_plan_pre641e','public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)')) v(n,fn);

-- ---- 1. PEQ gate state (server twin of public/shared/js/peq-gate-state.js: applyEvidenceContract, rmGateState, pmGateState) ----------------
CREATE FUNCTION periodic_private.peq_gate_state_v1(j jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog' AS $f$
DECLARE
 rg text:=upper(coalesce(j->>'rm_gate_status','')); pg text:=upper(coalesce(j->>'pm_gate_status',''));
 ok boolean:=CASE WHEN jsonb_typeof(j->'is_rm_ok_for_stage')='boolean' THEN (j->>'is_rm_ok_for_stage')::boolean END;
 bl boolean:=CASE WHEN jsonb_typeof(j->'is_pm_blocked')='boolean' THEN (j->>'is_pm_blocked')::boolean END;
 rg_out text:=j->>'rm_gate_status'; pg_out text:=j->>'pm_gate_status';
 lane text:=j->>'queue_lane'; re text; pe text; el text; bg text; rm text; pm text;
BEGIN
 IF j->>'evidence_contract'='GATE_EVIDENCE_V1' THEN
  re:=upper(coalesce(j->>'rm_evidence_state','')); pe:=upper(coalesce(j->>'pm_evidence_state','')); el:=j->>'evidence_lane';
  IF re NOT IN ('BLOCKED','REVIEW','RECEIVING','CLEAR','NA') OR pe NOT IN ('BLOCKED','REVIEW','CLEAR') OR coalesce(el,'') NOT IN ('1','2','3') THEN
   rg:='RM_EVIDENCE_REVIEW'; ok:=NULL; pg:='PM_EVIDENCE_REVIEW'; bl:=NULL; lane:='3';
  ELSE
   rg:=CASE re WHEN 'BLOCKED' THEN 'RM_BLOCKED' WHEN 'REVIEW' THEN 'RM_EVIDENCE_REVIEW' WHEN 'RECEIVING' THEN 'RM_RECEIVING' ELSE 'RM_OK' END;
   ok:=CASE WHEN re<>'REVIEW' THEN re<>'BLOCKED' END;
   pg:=CASE pe WHEN 'BLOCKED' THEN 'PM_BLOCKED' WHEN 'REVIEW' THEN 'PM_EVIDENCE_REVIEW' ELSE 'PM_OK' END;
   bl:=CASE WHEN pe<>'REVIEW' THEN pe='BLOCKED' END;
   lane:=el;
  END IF;
  rg_out:=rg; pg_out:=pg;
 END IF;
 IF upper(coalesce(j->>'primary_state','')) IN ('FG_BULK','BOTTLED') THEN rm:='na';
 ELSIF rg='RM_EVIDENCE_REVIEW' THEN rm:='review';
 ELSE
  bg:=CASE rg WHEN 'RM_BLOCKED' THEN 'blocked' WHEN 'RM_RECEIVING' THEN 'receiving' WHEN 'RM_OK' THEN 'ok' END;
  rm:=CASE WHEN bg IS NOT NULL THEN CASE WHEN ok IS NOT NULL AND (bg='blocked')=ok THEN 'review' ELSE bg END
           WHEN ok THEN 'ok' WHEN NOT ok THEN 'blocked' ELSE 'review' END;
 END IF;
 IF pg='PM_EVIDENCE_REVIEW' THEN pm:='review';
 ELSE
  bg:=CASE WHEN pg='PM_BLOCKED' THEN 'blocked' WHEN pg IN ('PM_OK','OK') THEN 'ok' END;
  pm:=CASE WHEN bg IS NOT NULL THEN CASE WHEN bl IS NOT NULL AND (bg='blocked')<>bl THEN 'review' ELSE bg END
           WHEN bl THEN 'blocked' WHEN NOT bl THEN 'ok' ELSE 'review' END;
 END IF;
 RETURN jsonb_build_object('rm_gate_status',rg_out,'is_rm_ok_for_stage',ok,'pm_gate_status',pg_out,'is_pm_blocked',bl,
  'rm_gate_state',rm,'pm_gate_state',pm,'queue_lane',CASE WHEN lane ~ '^[0-9]+$' THEN lane::int END);
END $f$;

-- One row per queue batch of the snapshot PEQ reads (current IST month, else the latest published month).
CREATE FUNCTION periodic_private.peq_batches_v1()
RETURNS TABLE(product_id bigint,batch_number text,primary_state text,rm text,pm text,lane int,refreshed timestamptz,month_start date)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $f$
 WITH m AS (
  SELECT coalesce(
   (SELECT s.month_start FROM public.priority_queue_snapshot_current_month s
     WHERE s.month_start=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date LIMIT 1),
   (SELECT max(s.month_start) FROM public.priority_queue_snapshot_current_month s))::date month_start
 ), x AS (
  SELECT s.product_id::bigint product_id,s.batch_number::text batch_number,s.primary_state::text primary_state,
   periodic_private.peq_gate_state_v1(to_jsonb(s)) g,s.snapshot_refreshed_at::timestamptz refreshed,m.month_start
  FROM public.priority_queue_snapshot_current_month s JOIN m ON s.month_start=m.month_start
  WHERE s.product_id IS NOT NULL AND s.batch_number IS NOT NULL
 )
 SELECT product_id,batch_number,min(primary_state),
  CASE WHEN count(DISTINCT g->>'rm_gate_state')=1 THEN min(g->>'rm_gate_state') ELSE 'review' END,
  CASE WHEN count(DISTINCT g->>'pm_gate_state')=1 THEN min(g->>'pm_gate_state') ELSE 'review' END,
  CASE WHEN count(DISTINCT g->>'queue_lane')=1 THEN min((g->>'queue_lane')::int) END,
  max(refreshed),min(month_start)
 FROM x GROUP BY product_id,batch_number
$f$;

CREATE FUNCTION periodic_private.peq_gate_summary_v1() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $f$
 WITH b AS MATERIALIZED (SELECT * FROM periodic_private.peq_batches_v1()),
 a AS MATERIALIZED (
  SELECT DISTINCT v.product_id::bigint product_id,v.batch_number::text batch_number FROM public.v_batch_canonical_in_process_keyed v
  WHERE v.primary_state<>'TRANSFERRED_ONLY' AND v.product_id IS NOT NULL AND v.batch_number IS NOT NULL
 ), c AS (
  SELECT count(*) n,
   count(*) FILTER(WHERE rm='blocked') rb,count(*) FILTER(WHERE rm='ok') rc,count(*) FILTER(WHERE rm='receiving') rr,
   count(*) FILTER(WHERE rm='na') rn,count(*) FILTER(WHERE rm='review') rv,
   count(*) FILTER(WHERE pm='blocked') pb,count(*) FILTER(WHERE pm='ok') pc,count(*) FILTER(WHERE pm='review') pv,
   count(*) FILTER(WHERE rm='blocked' AND pm<>'blocked') ro,count(*) FILTER(WHERE pm='blocked' AND rm<>'blocked') po,
   count(*) FILTER(WHERE rm='blocked' AND pm='blocked') bo,count(*) FILTER(WHERE rm='blocked' OR pm='blocked') un,
   count(*) FILTER(WHERE rm<>'review' AND pm<>'review') ass,
   count(*) FILTER(WHERE lane=3 AND rm='blocked') lrm,count(*) FILTER(WHERE lane=2 AND pm='blocked') lpm,
   min(refreshed) lo,max(refreshed) hi,min(month_start) month_start,
   md5(string_agg(product_id::text||'|'||batch_number||'|'||coalesce(primary_state,'')||'|'||rm||'|'||pm,';' ORDER BY product_id,batch_number)) rev
  FROM b
 )
 SELECT CASE WHEN c.n=0 THEN jsonb_build_object('contract','PEQ_GATE_SUMMARY_V1','state','NOT_ESTABLISHED',
   'reason','No production queue snapshot is published.','queue_batches',NULL)
 ELSE jsonb_build_object('contract','PEQ_GATE_SUMMARY_V1','state','ESTABLISHED',
  'basis','PRODUCTION_QUEUE_EVIDENCE_GATES_NOT_PHYSICAL_SHORTAGE_OR_STOPPAGE','physical_stoppage_status','NOT_ESTABLISHED',
  'month_start',c.month_start,'current_month',c.month_start=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date,
  'oldest_queue_refresh',c.lo,'newest_queue_refresh',c.hi,'source_revision',c.rev,
  'queue_batches',c.n,'assessed_batches',c.ass,'unassessed_batches',c.n-c.ass,
  'rm',jsonb_build_object('blocked',c.rb,'clear',c.rc,'receiving',c.rr,'not_applicable',c.rn,'evidence_review',c.rv),
  'pm',jsonb_build_object('blocked',c.pb,'clear',c.pc,'evidence_review',c.pv),
  'blocked_overlap',jsonb_build_object('rm_only',c.ro,'pm_only',c.po,'both',c.bo,'either',c.un),
  'peq_lens',jsonb_build_object('rm_blocked',c.lrm,'pm_blocked',c.lpm),
  'active_pipeline_batches',(SELECT count(*) FROM a),
  'queue_batches_in_active_pipeline',(SELECT count(*) FROM b JOIN a USING(product_id,batch_number))) END
 FROM c
$f$;

CREATE OR REPLACE FUNCTION periodic_private.active_queue_coverage() RETURNS jsonb
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog
 AS $coverage$
WITH a AS MATERIALIZED (
  SELECT product_id,batch_number,primary_state,in_system_base_qty_est,
   count(*) OVER(PARTITION BY product_id,batch_number) AS pipeline_key_count
  FROM public.v_batch_canonical_in_process_keyed
  WHERE primary_state<>'TRANSFERRED_ONLY'
), qs AS MATERIALIZED (
  SELECT product_id,batch_number,primary_state,snapshot_refreshed_at,periodic_private.peq_gate_state_v1(to_jsonb(s)) g
  FROM public.priority_queue_snapshot_current_month s
  WHERE month_start=date_trunc('month',current_date)::date
), q AS MATERIALIZED (
  SELECT product_id,batch_number,count(*) n,min(primary_state) stage,
    min(g->>'rm_gate_state') rm,min(g->>'pm_gate_state') pm,
    bool_or((g->>'rm_gate_status' IS NULL AND g->>'is_rm_ok_for_stage' IS NULL)
      OR (g->>'pm_gate_status' IS NULL AND g->>'is_pm_blocked' IS NULL)) unavailable,
    min(snapshot_refreshed_at) refreshed
  FROM qs GROUP BY product_id,batch_number
), d AS MATERIALIZED (
  SELECT DISTINCT product_id FROM public.v_fill_inputs_monthly
  WHERE month_start=date_trunc('month',current_date)::date AND godown_code IS NULL
), j AS MATERIALIZED (
  SELECT a.*, q.rm,q.pm,q.refreshed,
    CASE WHEN a.product_id IS NULL OR nullif(btrim(a.batch_number),'') IS NULL THEN 'MISSING_PIPELINE_KEY'
      WHEN a.pipeline_key_count<>1 THEN 'DUPLICATE_PIPELINE_KEY'
      WHEN q.n>1 THEN 'DUPLICATE_QUEUE_KEY'
      WHEN q.n=1 AND q.stage IS DISTINCT FROM a.primary_state THEN 'STAGE_MISMATCH'
      WHEN q.n=1 AND q.unavailable THEN 'GATE_NOT_AVAILABLE'
      WHEN q.n=1 THEN 'MATCHED_QUEUE_GATES'
      WHEN a.in_system_base_qty_est IS NULL THEN 'ABSENT_QUANTITY_UNKNOWN'
      WHEN a.in_system_base_qty_est<=0 THEN 'ABSENT_NONPOSITIVE_CANDIDATE_QTY'
      WHEN d.product_id IS NULL THEN 'ABSENT_NO_MONTH_DEMAND_INPUT'
      ELSE 'ABSENT_OTHER_OR_SNAPSHOT_LAG' END AS coverage
  FROM a LEFT JOIN q USING(product_id,batch_number) LEFT JOIN d ON d.product_id=a.product_id
), rows AS (
  SELECT primary_state,coverage,count(*) AS batches,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE rm='blocked') END AS rm_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE pm='blocked') END AS pm_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE rm='blocked' OR pm='blocked') END AS either_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE rm='blocked' AND pm='blocked') END AS both_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE rm IN ('ok','receiving','na') AND pm='ok') END AS no_queue_gate_flag,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE rm='review' OR pm='review') END AS evidence_review,
    min(refreshed) AS oldest_queue_refresh,max(refreshed) AS newest_queue_refresh
  FROM j GROUP BY 1,2
)
SELECT jsonb_build_object('contract','PIPELINE_QUEUE_READINESS_V1','basis','EXACT_CURRENT_QUEUE_MATCH_NOT_PHYSICAL_STOPPAGE',
 'pipeline_observed_at',statement_timestamp(),'queue_month',date_trunc('month',current_date)::date,
 'active_pipeline_rows',coalesce(sum(batches),0),
 'matched_queue_rows',coalesce(sum(batches) FILTER(WHERE coverage='MATCHED_QUEUE_GATES'),0),
 'unmatched_rows',coalesce(sum(batches) FILTER(WHERE coverage<>'MATCHED_QUEUE_GATES'),0),
 'rm_gate_flagged',sum(rm_gate_flagged),'pm_gate_flagged',sum(pm_gate_flagged),
 'either_gate_flagged',sum(either_gate_flagged),'both_gate_flagged',sum(both_gate_flagged),
 'no_queue_gate_flag',sum(no_queue_gate_flag),'evidence_review_batches',sum(evidence_review),
 'oldest_queue_refresh',min(oldest_queue_refresh),'newest_queue_refresh',max(newest_queue_refresh),
 'coverage_rows',coalesce(jsonb_agg(to_jsonb(rows) ORDER BY primary_state,coverage),'[]'::jsonb),
 'physical_stoppage_count',NULL,'physical_stoppage_status','NOT_ESTABLISHED')
 FROM rows;
$coverage$;

-- ---- 3. IND planning core shared by PEC S5 and EI --------------------------------------------------------------------------------------------
-- A consumption month is evidence for an item only when its row was written after the month had ended; a row captured earlier
-- (including zero placeholders for future months) is not an observation of that month.
CREATE FUNCTION app_private.ind_history_months_v1(p_from date,p_before date)
RETURNS TABLE(item_id bigint,month_start date)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $f$
 SELECT DISTINCT a.inv_stock_item_id::bigint,t.month_start_date::date
 FROM public.tally_consumables_monthly_snapshot t
 JOIN public.inv_stock_item_alias a ON a.tally_item_name=t.tally_item_name AND a.source_system='tally'
   AND a.inv_stock_item_id IS NOT NULL AND coalesce(a.status,'unmapped')<>'ignored'
 WHERE t.month_start_date>=p_from AND t.month_start_date<p_before
   AND t.inserted_at>=((t.month_start_date+interval '1 month')::timestamp AT TIME ZONE 'Asia/Kolkata')
$f$;

-- The PEC S5 IND calculation. No permission check of its own: callable only by the owning role, behind
-- proc_pec_s5_unified_plan (PEC read permission) and the periodic report section (materials authority).
CREATE FUNCTION app_private.ind_requirement_core_v1(p_start date,p_end date,p_method text,p_compare_history boolean)
RETURNS SETOF jsonb LANGUAGE plpgsql STABLE SET search_path TO pg_catalog,public AS $fn$
DECLARE
  v_month date := date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_h integer := (12*extract(year from age(p_end,p_start))+extract(month from age(p_end,p_start))+1)::integer;
  v_method text := p_method;
  v_cmp boolean := coalesce(p_compare_history,false);
BEGIN
    RETURN QUERY
    WITH candidates AS MATERIALIZED (
      SELECT si.id item_id,si.name item_name,si.default_uom_id uom_id,
        u.code uom_code
      FROM public.inv_stock_item si
      JOIN public.v_inv_stock_item_with_class c ON c.stock_item_id=si.id
      LEFT JOIN public.inv_uom u ON u.id=si.default_uom_id
      WHERE si.active AND c.active AND c.category_id=5
    ), plans AS MATERIALIZED (
      SELECT p.stock_item_id item_id,p.uom_id,
        sum(p.gross_required_qty) planned_gross,count(*)::integer plan_months
      FROM public.v_mrp_material_gross_requirement_ind p
      WHERE p.month_start BETWEEN p_start AND p_end
      GROUP BY 1,2
    ), history AS MATERIALIZED (
      SELECT u.inv_stock_item_id item_id,sum(u.total_consumed_qty)::numeric used12,
        count(*) FILTER(WHERE u.total_consumed_qty>0)::integer positive_months
      FROM public.v_item_consumption_monthly_by_item u
      JOIN candidates c ON c.item_id=u.inv_stock_item_id
      WHERE u.month_start_date>=(v_month-interval '12 months')::date
        AND u.month_start_date<v_month
        AND u.source_kind IN ('consumable','fuel')
      GROUP BY 1
    ), observed AS MATERIALIZED (
      SELECT o.item_id,count(*)::integer observed_months
      FROM app_private.ind_history_months_v1((v_month-interval '12 months')::date,v_month) o
      GROUP BY 1
    ), stock AS MATERIALIZED (
      SELECT s.inv_stock_item_id item_id,sum(s.qty_value) stock_qty,
        count(*) source_count,max(s.source_kind) source_kind
      FROM public.v_stock_current_by_item s
      JOIN candidates c ON c.item_id=s.inv_stock_item_id
      GROUP BY 1
    ), indent AS MATERIALIZED (
      SELECT i.stock_item_id item_id,i.uom_id,
        sum(greatest(0,i.remaining_qty)) outstanding,
        count(*) FILTER(WHERE i.remaining_qty>0) open_lines
      FROM public.v_proc_indent_line_balance i
      WHERE i.material_class_id=5 GROUP BY 1,2
    ), moq AS MATERIALIZED (
      SELECT p.stock_item_id item_id,p.uom_id,count(*) policies,max(p.moq_qty) moq_qty
      FROM public.inv_stock_item_moq_policy p
      JOIN candidates c ON c.item_id=p.stock_item_id AND c.uom_id=p.uom_id
      WHERE p.is_active AND (p.effective_from IS NULL OR p.effective_from<=v_today)
        AND (p.effective_to IS NULL OR p.effective_to>=v_today)
      GROUP BY 1,2
    ), x AS (
      SELECT c.*,p.planned_gross,p.plan_months,p.uom_id planned_uom,
        h.used12,h.positive_months,coalesce(o.observed_months,0) observed_months,
        coalesce(h.used12,0)/12*v_h usage_projected,
        s.stock_qty,s.source_count,s.source_kind,
        CASE WHEN s.source_kind='fuel'
          THEN (SELECT max(as_of_date) FROM public.tally_fuel_stock_snapshot)
          ELSE (SELECT max(as_of_date) FROM public.tally_consumables_stock_snapshot) END stock_as_of,
        coalesce(i.outstanding,0) outstanding,coalesce(i.open_lines,0) open_lines,
        coalesce(m.policies,0) policies,m.moq_qty
      FROM candidates c
      LEFT JOIN plans p ON p.item_id=c.item_id
      LEFT JOIN history h ON h.item_id=c.item_id
      LEFT JOIN observed o ON o.item_id=c.item_id
      LEFT JOIN stock s ON s.item_id=c.item_id
      LEFT JOIN indent i ON i.item_id=c.item_id AND i.uom_id=c.uom_id
      LEFT JOIN moq m ON m.item_id=c.item_id AND m.uom_id=c.uom_id
      WHERE p.item_id IS NOT NULL OR (v_method='hybrid' AND coalesce(h.used12,0)>0)
    ), y AS (
      SELECT x.*,greatest(0,coalesce(planned_gross,0)-coalesce(stock_qty,0)) plan_stock_net,
        greatest(0,usage_projected-coalesce(stock_qty,0)) history_stock_net,
        CASE
         WHEN stock_qty IS NULL OR source_count<>1
           OR source_kind NOT IN ('consumable','fuel') THEN 'STOCK_MAPPING_REVIEW'
         WHEN stock_as_of IS NULL OR stock_as_of NOT BETWEEN v_today-1 AND v_today
           THEN 'STALE_STOCK_REVIEW'
         WHEN stock_qty<0 THEN 'NEGATIVE_STOCK_REVIEW'
         WHEN uom_code IS NULL OR
           (planned_uom IS NOT NULL AND planned_uom IS DISTINCT FROM uom_id)
           THEN 'UOM_REVIEW'
         WHEN policies>1 OR (moq_qty IS NOT NULL AND moq_qty<=0)
           OR (uom_code='Nos' AND moq_qty IS NOT NULL AND moq_qty<>ceil(moq_qty))
           THEN 'MOQ_POLICY_REVIEW'
         WHEN v_method='plan' AND coalesce(plan_months,0)<>v_h
           THEN 'IND_PLAN_HORIZON_REVIEW'
         WHEN v_method='hybrid' AND (coalesce(used12,0)=0 OR observed_months<12)
           AND coalesce(plan_months,0)<>v_h
           THEN 'IND_DEMAND_SOURCE_REVIEW'
         ELSE 'AUTO_ELIGIBLE' END gate
      FROM x
    ), z AS (
      SELECT y.*,greatest(0,
        CASE WHEN v_method='plan' THEN plan_stock_net
        ELSE greatest(plan_stock_net,history_stock_net) END - outstanding
      ) net_after_indent
      FROM y
    )
    SELECT jsonb_build_object(
      'mode','s5_unified','method',v_method,'planning_method',
          CASE WHEN v_method='plan' THEN 'operational_plan' ELSE 'plan_plus_consumption' END,
      'history_comparison',v_cmp,'source','ind_operational_plan_plus_optional_history',
      'material_scope','normal','material_class_id',5,
      'stock_item_id',item_id,'stock_item_name',item_name,
      'uom_id',uom_id,'uom_code',uom_code,
      'mrp_net_qty',plan_stock_net,'planned_gross_qty',planned_gross,
      'plan_months',coalesce(plan_months,0),'coverage_months',v_h,
      'usage_12m',used12,'positive_months',coalesce(positive_months,0),
      'period_consumption',CASE WHEN v_method='hybrid' OR v_cmp THEN usage_projected END,
      'stock_qty',stock_qty,'stock_as_of',stock_as_of,
      'stock_netted_consumption',CASE WHEN v_method='hybrid' OR v_cmp THEN history_stock_net END,
      'outstanding_indent_qty',outstanding,'outstanding_indent_lines',open_lines,
      'net_after_indent',net_after_indent,'moq_qty',moq_qty,
      'gate',gate,'recommended_qty',
        CASE WHEN gate<>'AUTO_ELIGIBLE' THEN NULL
        WHEN moq_qty>0 THEN ceil(net_after_indent/moq_qty)*moq_qty
        WHEN uom_code='Nos' THEN ceil(net_after_indent)
        ELSE net_after_indent END,
      'consumption_only',planned_gross IS NULL,
      'demand_source',CASE WHEN planned_gross IS NULL THEN 'historical_forecast'
          ELSE 'operator_plan' END
    ) || jsonb_build_object('source_kind',source_kind,'history_observed_months',observed_months)
    FROM z ORDER BY item_name,item_id;
END $fn$;

-- Management view of the same calculation: one current IST calendar month, plan plus consumption, one IND category.
CREATE FUNCTION periodic_private.ind_priority_v1(complete boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $f$
 WITH p AS (SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date m),
 r AS MATERIALIZED (
  SELECT x,greatest(coalesce((x->>'planned_gross_qty')::numeric,0),coalesce((x->>'period_consumption')::numeric,0)) demand
  FROM p, app_private.ind_requirement_core_v1(p.m,p.m,'hybrid',true) x
 ), a AS (
  SELECT x,demand,(x->>'net_after_indent')::numeric net,
   (greatest(coalesce((x->>'stock_qty')::numeric,0),0)+coalesce((x->>'outstanding_indent_qty')::numeric,0))/demand cover
  FROM r WHERE x->>'gate'='AUTO_ELIGIBLE' AND demand>0
 ), k AS (
  SELECT a.*,row_number() OVER(ORDER BY cover,x->>'stock_item_name' COLLATE "C",(x->>'stock_item_id')::bigint) rank
  FROM a WHERE net>0
 ), s AS (SELECT (SELECT count(*) FROM a) assessed,(SELECT count(*) FROM k) ranked,
   EXISTS(SELECT 1 FROM r WHERE x->>'gate'<>'AUTO_ELIGIBLE') partial)
 SELECT jsonb_build_object('contract','IND_REQUIREMENT_PRIORITY_V1','category','IND',
  'basis','PEC_S5_PLAN_PLUS_CONSUMPTION_NET_OF_STOCK_AND_OPEN_INDENT_NOT_PHYSICAL_SHORTAGE',
  'planning_month',p.m,'horizon_months',1,'physical_shortage_verified',false,
  'state',CASE WHEN s.assessed>0 THEN 'ESTABLISHED' ELSE 'NOT_ESTABLISHED' END,
  'reason',CASE WHEN s.assessed=0 THEN 'Indirect-material priority is not available for this month.' END,
  'partial_coverage',s.assessed>0 AND s.partial,
  'assessed_items',CASE WHEN s.assessed>0 THEN s.assessed END,
  'ranked_items',CASE WHEN s.assessed>0 THEN s.ranked END,
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('rank',rank,'stock_item_id',(x->>'stock_item_id')::bigint,'name',x->>'stock_item_name',
     'uom',x->>'uom_code','source_kind',x->>'source_kind','demand_qty',demand,'demand_source',x->>'demand_source',
     'stock_qty',(x->>'stock_qty')::numeric,'stock_as_of',x->>'stock_as_of','outstanding_indent_qty',(x->>'outstanding_indent_qty')::numeric,
     'net_requirement_qty',net,'recommended_qty',(x->>'recommended_qty')::numeric,'cover_ratio',round(cover,4)) ORDER BY rank)
    FROM k WHERE complete OR rank<=10),'[]'::jsonb))
 FROM p,s
$f$;

-- ---- 4. Requirement evidence with an explicit assessment state --------------------------------------------------------------------------------
CREATE FUNCTION periodic_private.requirement_assessment_v1(ev jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $f$
 WITH s AS (SELECT CASE ev->>'state' WHEN 'PLANNING_EVIDENCE_ONLY' THEN 'CURRENT'
   WHEN 'SOURCE_IDENTITY_OR_EVIDENCE_CONFLICT' THEN 'CONFLICT' ELSE
   CASE WHEN coalesce(ev->>'state','NOT_ESTABLISHED')='NOT_ESTABLISHED' THEN 'NOT_ESTABLISHED' ELSE 'STALE' END END a)
 SELECT CASE WHEN s.a='CONFLICT' THEN jsonb_build_object('contract','REQUIREMENT_EXCEPTIONS_V1','state',ev->>'state',
    'reason','The material evidence rows do not reconcile with the active batches.')
  ELSE periodic_private.requirement_exceptions_v1(ev) END
  || jsonb_build_object('assessment_state',s.a,'run_id',ev#>'{freshness,run_id}','assessment_date',ev#>'{freshness,assessment_date}',
     'identity_reconciled',coalesce(ev->'identity_reconciled','false'::jsonb),'evidence_limitation','PLANNING_EVIDENCE_ONLY')
 FROM s
$f$;

-- ---- 2. On-screen-only data quality and integrity diagnostics ----------------------------------------------------------------------------------
CREATE FUNCTION periodic_private.exception_diagnostics_v1(p_batches boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog' AS $f$
DECLARE
 ev jsonb; groups jsonb:='[]'; part jsonb; nav jsonb:='{}'; mod text;
 v_month date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
 v_today date:=(now() AT TIME ZONE 'Asia/Kolkata')::date;
 missing jsonb; stale jsonb;
BEGIN
 -- navigation is offered only for a module the reader may open
 FOREACH mod IN ARRAY ARRAY['manage-rm-bom','manage-products','manage-stock-items','tally-inv-mapping','production-execution-queue','procurement-execution-console'] LOOP
  IF coalesce(public.app_has_permission('module:'||mod,'view') OR public.app_has_permission('module:'||mod,'edit'),false) THEN
   nav:=nav||jsonb_build_object(mod,mod);
  END IF;
 END LOOP;

 IF p_batches THEN
  ev:=app_private.material_readiness_serving_v1(true);
  IF ev->>'state' IN ('PLANNING_EVIDENCE_ONLY','STALE_DATE') AND jsonb_typeof(ev->'rows')='array' THEN
   WITH r AS (SELECT x FROM jsonb_array_elements(ev->'rows') x),
   d AS (
    SELECT 'MISSING_RECIPE' code,x FROM r WHERE x->>'missing_rm_basis'='true' AND x->>'primary_state' IN ('NOT_INITIATED','WIP','MIXED')
    UNION ALL SELECT 'MISSING_PACKING_ROUTE',x FROM r WHERE x->>'pm_evidence_status'='PACKING_ROUTE_NOT_ESTABLISHED'
    UNION ALL SELECT 'MISSING_PACKING_SKU_OR_REQUIREMENT',x FROM r WHERE x->>'pm_evidence_status' IN ('CURRENT_PACKING_SKU_MASTER_GAP','PM_REQUIREMENT_MASTER_GAP')
    UNION ALL SELECT 'PACKAGED_HOLDING_STOCK_RECONCILIATION',x FROM r WHERE x->>'pm_evidence_status'='PACKAGED_HOLDING_STOCK_RECONCILIATION_REQUIRED'
    UNION ALL SELECT 'ISSUE_RECONCILIATION',x FROM r WHERE x->>'rm_evidence_status'='GROSS_ISSUE_RECONCILIATION_REQUIRED'
   ), g AS (
    SELECT code,count(*) n,jsonb_agg(jsonb_build_object('key',(x->>'product_id')||':'||(x->>'batch_number'),
      'product_id',(x->>'product_id')::bigint,'product_name',p.item,'batch_number',x->>'batch_number','stage',x->>'primary_state')
      ORDER BY (x->>'product_id')::bigint,x->>'batch_number') items
    FROM d LEFT JOIN public.products p ON p.id=(d.x->>'product_id')::bigint GROUP BY code
   )
   SELECT coalesce(jsonb_agg(jsonb_build_object('code',g.code,'kind',m.kind,'title',m.title,'remedy',m.remedy,
      'navigation_module',nav->>m.module,'responsibility',NULL,'item_type','BATCH','item_count',g.n,'items',g.items,
      'assessment',jsonb_build_object('run_id',ev#>'{freshness,run_id}','assessment_date',ev#>'{freshness,assessment_date}',
        'observed_at',ev->'observed_at','state',ev->>'state')) ORDER BY g.code),'[]') INTO part
   FROM g JOIN (VALUES
    ('MISSING_RECIPE','DATA_QUALITY','Batches without mandatory recipe lines','Add or approve the mandatory raw-material lines of the product recipe.','manage-rm-bom'),
    ('MISSING_PACKING_ROUTE','DATA_QUALITY','Batches without a packing route','Set up the packing route for the product.','manage-products'),
    ('MISSING_PACKING_SKU_OR_REQUIREMENT','DATA_QUALITY','Batches with a packing SKU or packing requirement master gap','Complete the active SKU and its packing-material requirement.','manage-products'),
    ('PACKAGED_HOLDING_STOCK_RECONCILIATION','INTEGRITY','Packaged holding stock does not reconcile','Reconcile the packaged holding stock record with the batch packing records.','production-execution-queue'),
    ('ISSUE_RECONCILIATION','INTEGRITY','Material issue records need reconciliation','Reconcile the issued quantities with the batch requirement.','production-execution-queue')
   ) m(code,kind,title,remedy,module) ON m.code=g.code;
   groups:=groups||part;
  ELSE
   groups:=groups||jsonb_build_array(jsonb_build_object('code','MATERIAL_EVIDENCE_UNAVAILABLE','kind','INTEGRITY',
    'title','Batch material evidence is not available','remedy','Refresh the material evidence from the production queue.',
    'navigation_module',nav->>'production-execution-queue','responsibility',NULL,'item_type','SOURCE','item_count',1,
    'items',jsonb_build_array(jsonb_build_object('key','material_readiness','state',ev->>'state'))));
  END IF;

  WITH q AS (SELECT * FROM periodic_private.peq_batches_v1() WHERE rm='review' OR pm='review')
  SELECT CASE WHEN count(*)=0 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('code','QUEUE_EVIDENCE_REVIEW','kind','INTEGRITY',
    'title','Queue batches the production queue cannot assess','remedy','Open the batch in the production queue and complete the records behind the gate under review.',
    'navigation_module',nav->>'production-execution-queue','responsibility',NULL,'item_type','BATCH','item_count',count(*),
    'assessment',jsonb_build_object('month_start',min(q.month_start),'newest_queue_refresh',max(q.refreshed)),
    'items',jsonb_agg(jsonb_build_object('key',q.product_id||':'||q.batch_number,'product_id',q.product_id,'product_name',p.item,
      'batch_number',q.batch_number,'stage',q.primary_state,'rm_review',q.rm='review','pm_review',q.pm='review') ORDER BY q.product_id,q.batch_number))) END INTO part
  FROM q LEFT JOIN public.products p ON p.id=q.product_id;
  groups:=groups||part;

  part:=periodic_private.rm_material_priority(true);
  WITH i AS (SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(part->'items')='array' THEN part->'items' ELSE '[]'::jsonb END) x
             WHERE x->>'cause' LIKE 'STOCK_RECORD_EXCEPTION%' OR x->>'cause' LIKE 'ISSUE%')
  SELECT CASE WHEN count(*)=0 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('code','RM_STOCK_RECORD','kind','INTEGRITY',
    'title','Raw-material stock records that cannot be relied on','remedy','Correct the stock or unit record of the material in Tally or the stock mapping.',
    'navigation_module',nav->>'tally-inv-mapping','responsibility',NULL,'item_type','STOCK_ITEM','item_count',count(*),
    'items',jsonb_agg(jsonb_build_object('key','stock:'||(x->>'rm_stock_item_id'),'stock_item_id',(x->>'rm_stock_item_id')::bigint,
      'name',x->>'name','uom',x->>'uom','cause',x->>'cause','batches',(x->>'batches')::int) ORDER BY x->>'name',x->>'rm_stock_item_id'))) END INTO part
  FROM i;
  groups:=groups||part;
 END IF;

 -- Indirect materials: ingestion completeness first, then item-level records
 SELECT coalesce(jsonb_agg(to_char(g.m,'YYYY-MM') ORDER BY g.m),'[]') INTO missing
 FROM generate_series((v_month-interval '12 months')::timestamp,(v_month-interval '1 month')::timestamp,interval '1 month') g(m)
 WHERE NOT EXISTS(SELECT 1 FROM app_private.ind_history_months_v1(g.m::date,(g.m+interval '1 month')::date));
 IF jsonb_array_length(missing)>0 THEN
  groups:=groups||jsonb_build_array(jsonb_build_object('code','IND_CONSUMPTION_MONTHS_MISSING','kind','INGESTION',
   'title','Indirect-material consumption months not imported','remedy','Export each closed month from Tally and import it after the month has ended.',
   'navigation_module',NULL,'responsibility','Tally sync agent operator','item_type','MONTH','item_count',jsonb_array_length(missing),
   'items',(SELECT jsonb_agg(jsonb_build_object('key','month:'||m,'month',m) ORDER BY m) FROM jsonb_array_elements_text(missing) m)));
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('key','source:'||s.src,'source',s.src,'latest_as_of',s.d) ORDER BY s.src),'[]') INTO stale
 FROM (SELECT 'consumables' src,(SELECT max(as_of_date) FROM public.tally_consumables_stock_snapshot) d
       UNION ALL SELECT 'fuel',(SELECT max(as_of_date) FROM public.tally_fuel_stock_snapshot)) s
 WHERE s.d IS NULL OR s.d NOT BETWEEN v_today-1 AND v_today;
 IF jsonb_array_length(stale)>0 THEN
  groups:=groups||jsonb_build_array(jsonb_build_object('code','IND_STOCK_STALE','kind','INGESTION',
   'title','Indirect-material stock is out of date','remedy','Check the Tally stock export on the agent machine and import a current snapshot.',
   'navigation_module',NULL,'responsibility','Tally sync agent operator','item_type','SOURCE','item_count',jsonb_array_length(stale),'items',stale));
 END IF;
 WITH r AS (SELECT x FROM app_private.ind_requirement_core_v1(v_month,v_month,'hybrid',true) x
            WHERE x->>'gate' IN ('STOCK_MAPPING_REVIEW','NEGATIVE_STOCK_REVIEW','UOM_REVIEW','MOQ_POLICY_REVIEW','IND_DEMAND_SOURCE_REVIEW')),
 g AS (SELECT x->>'gate' code,count(*) n,jsonb_agg(jsonb_build_object('key','stock:'||(x->>'stock_item_id'),'stock_item_id',(x->>'stock_item_id')::bigint,
        'name',x->>'stock_item_name','uom',x->>'uom_code','history_observed_months',(x->>'history_observed_months')::int,'stock_as_of',x->>'stock_as_of')
        ORDER BY x->>'stock_item_name',(x->>'stock_item_id')::bigint) items FROM r GROUP BY 1)
 SELECT coalesce(jsonb_agg(jsonb_build_object('code','IND_'||g.code,'kind',m.kind,'title',m.title,'remedy',m.remedy,
    'navigation_module',nav->>m.module,'responsibility',NULL,'item_type','STOCK_ITEM','item_count',g.n,'items',g.items) ORDER BY g.code),'[]') INTO part
 FROM g JOIN (VALUES
  ('STOCK_MAPPING_REVIEW','DATA_QUALITY','Indirect materials without exactly one mapped stock source','Map the Tally stock item to one inventory item.','tally-inv-mapping'),
  ('NEGATIVE_STOCK_REVIEW','INTEGRITY','Indirect materials with negative book stock','Correct the stock record in Tally.','tally-inv-mapping'),
  ('UOM_REVIEW','DATA_QUALITY','Indirect materials with a missing or mismatched unit','Set the item unit and make the plan use the same unit.','manage-stock-items'),
  ('MOQ_POLICY_REVIEW','DATA_QUALITY','Indirect materials with an invalid minimum order quantity','Correct the minimum order quantity policy.','procurement-execution-console'),
  ('IND_DEMAND_SOURCE_REVIEW','DATA_QUALITY','Indirect materials without a complete plan or consumption history','Enter the monthly plan, or complete the consumption import.','procurement-execution-console')
 ) m(code,kind,title,remedy,module) ON m.code=g.code;
 groups:=groups||part;

 RETURN jsonb_build_object('contract','EI_EXCEPTION_DIAGNOSTICS_V1','audience','ON_SCREEN_ONLY','include_in_documents',false,
  'batch_evidence_included',p_batches,'observed_at',statement_timestamp(),'group_count',jsonb_array_length(groups),'groups',groups);
END $f$;

REVOKE ALL ON FUNCTION periodic_private.peq_gate_state_v1(jsonb),periodic_private.peq_batches_v1(),periodic_private.peq_gate_summary_v1(),
 periodic_private.ind_priority_v1(boolean),periodic_private.requirement_assessment_v1(jsonb),periodic_private.exception_diagnostics_v1(boolean),
 app_private.ind_history_months_v1(date,date),app_private.ind_requirement_core_v1(date,date,text,boolean)
 FROM PUBLIC,anon,authenticated,service_role;

-- ---- patches of the two existing entry points (anchored; owner, grants and settings are kept by CREATE OR REPLACE) ---------------------------
DO $patch$
DECLARE d text; acl text; a int; b int; old text; new text;
 fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)';
 pec constant regprocedure:='public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)';
 r record;
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid=fn;
 d:=pg_get_functiondef(fn);
 -- exact one-off replacements
 FOR r IN SELECT * FROM (VALUES
  (1,$o$WHEN k IN ('materials','procurement','material_shortages') THEN 'materials'$o$,
     $n$WHEN k IN ('materials','procurement','material_shortages','exception_diagnostics') THEN 'materials'$n$),
  (2,$o$min(rm_gate_status) rm_gate_status,bool_and(is_rm_ok_for_stage) is_rm_ok_for_stage,$o$,
     $n$periodic_private.peq_gate_state_v1((array_agg(to_jsonb(s)))[1]) g,$n$),
  (3,$o$'rm_gate_status',q.rm_gate_status,'is_rm_ok_for_stage',q.is_rm_ok_for_stage,$o$,
     $n$'rm_gate_status',q.g->'rm_gate_status','is_rm_ok_for_stage',q.g->'is_rm_ok_for_stage',
           'rm_gate_state',q.g->'rm_gate_state','pm_gate_state',q.g->'pm_gate_state',$n$),
  (4,$o$'pm_gate_status',q.pm_gate_status,'is_pm_blocked',q.is_pm_blocked) ELSE$o$,
     $n$'pm_gate_status',q.g->'pm_gate_status','is_pm_blocked',q.g->'is_pm_blocked') ELSE$n$),
  (5,$o$CASE k.kind WHEN 'RM' THEN (SELECT count(*) FROM q WHERE is_rm_ok_for_stage IS NOT NULL)
                   ELSE (SELECT count(*) FROM q WHERE is_pm_blocked IS NOT NULL) END assessed_batches,$o$,
     $n$CASE k.kind WHEN 'RM' THEN (SELECT count(*) FROM q WHERE rm IN ('ok','receiving','blocked'))
                   ELSE (SELECT count(*) FROM q WHERE pm IN ('ok','blocked')) END assessed_batches,$n$),
  (6,$o$'month_start',date_trunc('month',current_date)::date,'queue_batch_count'$o$,
     $n$'month_start',(SELECT min(month_start) FROM q),'queue_batch_count'$n$),
  (7,$o$WHEN assessed_batches<(SELECT count(*) FROM q) OR$o$,
     $n$WHEN assessed_batches<(SELECT count(*) FROM q WHERE cat.kind<>'RM' OR rm<>'na') OR$n$),
  (8,$o$'independent_material_evidence',app_private.material_readiness_serving_v1(complete),$o$,
     $n$'queue_gate_summary',periodic_private.peq_gate_summary_v1(),'ind_requirement_priority',periodic_private.ind_priority_v1(complete),
     'independent_material_evidence',CASE WHEN complete OR NOT (material_ev ? 'rows') THEN material_ev ELSE material_ev||'{"rows":null,"rows_included":false}'::jsonb END,$n$),
  (9,$o$periodic_private.requirement_exceptions_v1(app_private.material_readiness_serving_v1(true))));$o$,
     $n$periodic_private.requirement_assessment_v1(material_ev)));
   IF v#>>'{ind_requirement_priority,state}'='ESTABLISHED' THEN
     v:=jsonb_set(v,'{material_priority_v1,unsupported_distinctions}',jsonb_build_array(jsonb_build_object('distinction','IND_PRIORITY','state','ESTABLISHED',
       'reason','Indirect-material priority comes from the plan and consumption calculation.')));
   ELSE
     v:=jsonb_set(v,'{material_priority_v1,unsupported_distinctions}',jsonb_build_array(jsonb_build_object('distinction','IND_PRIORITY','state','NOT_ESTABLISHED',
       'reason','Indirect-material priority is not available for this month.')));
   END IF;$n$),
  (10,$o$v:=coalesce(v,jsonb_build_object('rows','[]'::jsonb))||jsonb_build_object(
     'blocker_evidence',blocker_evidence,$o$,
      $n$material_ev:=app_private.material_readiness_serving_v1(true);
   v:=coalesce(v,jsonb_build_object('rows','[]'::jsonb))||jsonb_build_object(
     'blocker_evidence',blocker_evidence,$n$),
  (11,$o$ WHEN 'procurement' THEN src:=$o$,
      $n$ WHEN 'exception_diagnostics' THEN src:='existing_material_queue_and_planning_evidence'; scope:='CURRENT_POSITION'; s:='PARTIAL';
   reason:='ON_SCREEN_DIAGNOSTICS_ONLY';
   v:=periodic_private.exception_diagnostics_v1(coalesce(ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
     AND caps @> '{"lenses":{"production":{"view":true}}}',false));
 WHEN 'procurement' THEN src:=$n$),
  (12,$o$ lens text; ind_ids bigint[];$o$, $n$ lens text; material_ev jsonb; ind_ids bigint[];$n$)
 ) t(i,o,n) ORDER BY i LOOP
  IF (length(d)-length(replace(d,r.o,'')))/length(r.o)<>1 THEN RAISE EXCEPTION 'section_v1 anchor % not found exactly once', r.i; END IF;
  d:=replace(d,r.o,r.n);
 END LOOP;
 -- the pipeline gate lookup reads the whole snapshot row
 a:=position('min(pm_gate_status) pm_gate_status,bool_and(is_pm_blocked) is_pm_blocked,' in d);
 IF a=0 THEN RAISE EXCEPTION 'section_v1 pipeline anchor missing'; END IF;
 d:=overlay(d placing '' from a for length('min(pm_gate_status) pm_gate_status,bool_and(is_pm_blocked) is_pm_blocked,'));
 b:=position('FROM public.priority_queue_snapshot_current_month' in substr(d,a));
 d:=overlay(d placing 'FROM public.priority_queue_snapshot_current_month s' from a+b-1 for length('FROM public.priority_queue_snapshot_current_month'));
 -- blocker evidence: one population and one gate reading, the production queue's
 a:=position('WITH queue_unique AS MATERIALIZED (' in d); b:=position('), lines AS MATERIALIZED (' in d);
 IF a=0 OR b<=a THEN RAISE EXCEPTION 'section_v1 blocker anchor missing'; END IF;
 new:=$n$WITH q AS MATERIALIZED (
     SELECT product_id,batch_number,primary_state,rm,pm,month_start,refreshed snapshot_refreshed_at FROM periodic_private.peq_batches_v1()
   ), gates AS MATERIALIZED (
     SELECT 'RM' kind,product_id,batch_number,primary_state FROM q WHERE rm='blocked'
     UNION ALL SELECT 'PM',product_id,batch_number,primary_state FROM q WHERE pm='blocked'
   $n$;
 d:=substr(d,1,a-1)||new||substr(d,b);
 old:=$o$WHERE b.month_start=date_trunc('month',current_date)::date$o$;
 IF (length(d)-length(replace(d,old,'')))/length(old)<>2 THEN RAISE EXCEPTION 'section_v1 line month anchors'; END IF;
 d:=replace(d,old,'WHERE b.month_start=(SELECT min(month_start) FROM q)');
 EXECUTE d;
 IF (SELECT proacl::text FROM pg_proc WHERE oid=fn) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;

 -- PEC S5: the IND branch now reads the shared core; arguments, permission check and output keys are unchanged
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid=pec;
 d:=pg_get_functiondef(pec);
 a:=position('  IF p_class=5 THEN' in d);
 b:=a+position('    RETURN;' in substr(d,a))-1;
 IF a=0 OR b<a THEN RAISE EXCEPTION 'PEC IND anchor missing'; END IF;
 d:=substr(d,1,a-1)||$n$  IF p_class=5 THEN
    RETURN QUERY SELECT x - 'source_kind' - 'history_observed_months'
      FROM app_private.ind_requirement_core_v1(p_start,p_end,v_method,v_cmp) x;
$n$||substr(d,b);
 EXECUTE d;
 IF (SELECT proacl::text FROM pg_proc WHERE oid=pec) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'PEC planner ACL changed'; END IF;
END $patch$;
