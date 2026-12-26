-- Rollback of 20261224100000_ind_final_planning_correction_641.sql (#641): restores the exact production definitions, options and grants of the
-- replaced objects, the eight aliases' flags, notes and audit timestamps, removes the A5 mapping only if it is unchanged and nothing depends on it,
-- and drops what the migration added.  Acquired data, the migration ledger and every history row are untouched.  Fails closed (whole transaction).
-- Run as a single transaction by an owner role: psql -v ON_ERROR_STOP=1 -1 -f ind-final-correction-641-rollback.sql
SET search_path TO public, pg_catalog;

DO $guard$
DECLARE r record;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped)
    OR to_regclass('app_private.v_ind_item_month_evidence') IS NULL THEN
  RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: the correction is not applied; nothing to roll back'; END IF;
 IF md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8' THEN
  RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: the PEC planner changed; refusing'; END IF;
 -- the post-image must be exactly what the migration produced: a later change is reviewed by a person, never overwritten
 FOR r IN SELECT * FROM (VALUES
  ('app_private.ind_fy_close_readiness_v1(date)','96695abaa3079b9cb650dc49deab3578'),
  ('app_private.ind_history_months_v1(date,date)','fe98d6a781337bade833ce01c3c1a047'),
  ('app_private.ind_requirement_core_v1(date,date,text,boolean)','9587d4ef04907bee4c3e78cafb88b583'),
  ('app_private.ind_source_uom_v1(bigint,text)','0465f79edaa18b406fcf98812c508a96'),
  ('app_private.inv_alias_lifecycle_guard_v1()','661d9bbf4496fb07c02dd673fdc522f3'),
  ('periodic_private.exception_diagnostics_v1(boolean)','d41d039e9e49f05b1d90cb12bed7ca45'),
  ('periodic_private.ind_priority_v1(boolean)','0d88e6a79aa6df166fff9dec206c4166')
 ) v(o,h) LOOP
  IF to_regprocedure(r.o) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.o)))<>r.h THEN RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: % differs from the migration post-image; refusing to overwrite it',r.o; END IF;
 END LOOP;
 FOR r IN SELECT * FROM (VALUES
  ('app_private.v_ind_item_month_evidence','79fee48eea660e634ba3a274f19d016c'),
  ('public.v_item_consumption_ind_monthly','67ddd1b02c21e73da0f773032aa2d6b5'),
  ('public.v_stock_current_by_item','ace46c5e812ed0d735204aace436a033')
 ) v(o,h) LOOP
  IF to_regclass(r.o) IS NULL OR md5(pg_get_viewdef(to_regclass(r.o),true))<>r.h THEN RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: % differs from the migration post-image; refusing to overwrite it',r.o; END IF;
 END LOOP;
 -- lifecycle state: exactly the eight retirements, nothing else retired, identities and audit untouched, both guards in place
 IF (SELECT count(*) FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias)<>8
    OR EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias AND id NOT IN (1868,1867,1862,1875,1892,2121,2129,1863)) THEN
  RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: the set of retired aliases is not exactly the eight the migration retired'; END IF;
 IF EXISTS (SELECT 1 FROM public.inv_stock_item_alias a WHERE NOT a.is_current_stock_alias AND (a.status<>'mapped' OR a.source_system<>'tally' OR a.source_kind<>'consumable'
      OR a.last_updated_by IS NOT NULL OR a.alias_key<>public.normalise_alias_key(a.tally_item_name))) THEN
  RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: a retired alias identity or audit field changed since the migration'; END IF;
 IF (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.inv_stock_item_alias'::regclass AND tgname LIKE 'inv_stock_item_alias_lifecycle%' AND tgenabled='O')<>2 THEN
  RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: the lifecycle triggers are not as the migration left them'; END IF;
END $guard$;

CREATE TEMP TABLE _ind_final_rb AS
 SELECT 'view' k, c.oid::regclass::text n, pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'') v FROM pg_class c
   WHERE c.oid IN ('public.v_stock_current_by_item'::regclass,'public.v_item_consumption_ind_monthly'::regclass)
 UNION ALL SELECT 'relopt', c.oid::regclass::text, c.reloptions::text FROM pg_class c WHERE c.oid IN ('public.v_stock_current_by_item'::regclass,'public.v_item_consumption_ind_monthly'::regclass) AND c.reloptions IS NOT NULL
 UNION ALL SELECT 'fn', p.oid::regprocedure::text, pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text FROM pg_proc p
   WHERE p.oid IN ('app_private.ind_history_months_v1(date,date)'::regprocedure,'app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure,
                   'periodic_private.ind_priority_v1(boolean)'::regprocedure,'periodic_private.exception_diagnostics_v1(boolean)'::regprocedure);

-- 1. definitions, reverse order of the migration (the callers first, the evidence view after nothing depends on it)
-- BEGIN PREIMAGE DEFS
CREATE OR REPLACE FUNCTION periodic_private.exception_diagnostics_v1(p_batches boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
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
 FROM (SELECT 'consumables' src,(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group <> 'FUEL') d
       UNION ALL SELECT 'fuel',(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group = 'FUEL')) s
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
END $function$;
CREATE OR REPLACE FUNCTION periodic_private.ind_priority_v1(complete boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION app_private.ind_requirement_core_v1(p_start date, p_end date, p_method text, p_compare_history boolean)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
          THEN (SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group = 'FUEL')
          ELSE (SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group <> 'FUEL') END stock_as_of,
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
END $function$;
CREATE OR REPLACE FUNCTION app_private.ind_history_months_v1(p_from date, p_before date)
 RETURNS TABLE(item_id bigint, month_start date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT DISTINCT a.inv_stock_item_id::bigint,t.month_start_date::date
 FROM public.tally_ind_monthly_consumption t
 JOIN public.inv_stock_item_alias a ON a.tally_item_name=t.tally_item_name AND a.source_system='tally'
   AND a.inv_stock_item_id IS NOT NULL AND coalesce(a.status,'unmapped')<>'ignored'
 WHERE t.month_start_date>=p_from AND t.month_start_date<p_before
   AND t.observation_state='OBSERVED'
$function$;
CREATE OR REPLACE VIEW public.v_item_consumption_ind_monthly WITH (security_invoker=true) AS
 WITH base AS (
         SELECT t.month_start_date,
            t.fy_start_date,
            t.month_label,
            t.tally_item_name,
            t.out_qty_value,
            a.inv_stock_item_id
           FROM tally_ind_monthly_consumption t
             JOIN inv_stock_item_alias a ON a.tally_item_name = t.tally_item_name AND a.source_system = 'tally'::text AND a.inv_stock_item_id IS NOT NULL AND COALESCE(a.status, 'unmapped'::text) <> 'ignored'::text
          WHERE t.observation_state = 'OBSERVED'::text
        )
 SELECT s.id AS inv_stock_item_id,
    s.code,
    s.name,
    cm.category_id,
    cat.code AS category_code,
    cat.label AS category_label,
    cm.subcategory_id,
    subcat.code AS subcategory_code,
    subcat.label AS subcategory_label,
    cm.group_id,
    grp.code AS group_code,
    grp.label AS group_label,
    cm.subgroup_id,
    sgr.code AS subgroup_code,
    sgr.label AS subgroup_label,
        CASE
            WHEN grp.id = 40 THEN 'fuel'::text
            ELSE 'consumable'::text
        END AS source_kind,
    b.fy_start_date,
    b.month_start_date,
    b.month_label,
    0::numeric AS rm_pm_issue_qty,
    sum(b.out_qty_value) AS consumable_out_qty
   FROM base b
     JOIN inv_stock_item s ON s.id = b.inv_stock_item_id
     LEFT JOIN inv_stock_item_class_map cm ON cm.stock_item_id = s.id
     LEFT JOIN inv_class_category cat ON cat.id = cm.category_id
     LEFT JOIN inv_class_subcategory subcat ON subcat.id = cm.subcategory_id
     LEFT JOIN inv_class_group grp ON grp.id = cm.group_id
     LEFT JOIN inv_class_subgroup sgr ON sgr.id = cm.subgroup_id
  GROUP BY s.id, s.code, s.name, cm.category_id, cat.code, cat.label, cm.subcategory_id, subcat.code, subcat.label, cm.group_id, grp.code, grp.label, cm.subgroup_id, sgr.code, sgr.label, (
        CASE
            WHEN grp.id = 40 THEN 'fuel'::text
            ELSE 'consumable'::text
        END), b.fy_start_date, b.month_start_date, b.month_label;
CREATE OR REPLACE VIEW public.v_stock_current_by_item WITH (security_barrier=true, security_invoker=true) AS
 SELECT source_kind,
    inv_stock_item_id,
    code,
    name,
    qty_value,
    avg_rate_value,
    category_id,
    category_code,
    category_label,
    subcategory_id,
    subcategory_code,
    subcategory_label,
    group_id,
    group_code,
    group_label,
    subgroup_id,
    subgroup_code,
    subgroup_label
   FROM ( WITH latest_rm AS (
                 SELECT max(tally_rm_stock_snapshot.as_of_date) AS as_of_date
                   FROM tally_rm_stock_snapshot
                ), rm_rows AS (
                 SELECT s.id,
                    s.as_of_date,
                    s.tally_item_name,
                    s.qty_value,
                    s.rate_value,
                    s.source_key,
                    s.inserted_at
                   FROM tally_rm_stock_snapshot s
                     JOIN latest_rm d USING (as_of_date)
                ), rm_stock AS (
                 SELECT a.source_kind,
                    sic.stock_item_id AS inv_stock_item_id,
                    sic.code,
                    sic.name,
                    sum(r.qty_value) AS qty_value,
                    avg(r.rate_value) FILTER (WHERE r.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id,
                    sic.category_code,
                    sic.category_label,
                    sic.subcategory_id,
                    sic.subcategory_code,
                    sic.subcategory_label,
                    sic.group_id,
                    sic.group_code,
                    sic.group_label,
                    sic.subgroup_id,
                    sic.subgroup_code,
                    sic.subgroup_label
                   FROM rm_rows r
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'rm'::text AND a.status = 'mapped'::text AND a.alias_key = normalise_alias_key(r.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                ), latest_plm AS (
                 SELECT max(tally_plm_stock_snapshot.as_of_date) AS as_of_date
                   FROM tally_plm_stock_snapshot
                ), plm_rows AS (
                 SELECT s.id,
                    s.as_of_date,
                    s.tally_item_name,
                    s.qty_value,
                    s.rate_value,
                    s.source_key,
                    s.inserted_at
                   FROM tally_plm_stock_snapshot s
                     JOIN latest_plm d USING (as_of_date)
                ), plm_stock AS (
                 SELECT a.source_kind,
                    sic.stock_item_id AS inv_stock_item_id,
                    sic.code,
                    sic.name,
                    sum(p.qty_value) AS qty_value,
                    avg(p.rate_value) FILTER (WHERE p.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id,
                    sic.category_code,
                    sic.category_label,
                    sic.subcategory_id,
                    sic.subcategory_code,
                    sic.subcategory_label,
                    sic.group_id,
                    sic.group_code,
                    sic.group_label,
                    sic.subgroup_id,
                    sic.subgroup_code,
                    sic.subgroup_label
                   FROM plm_rows p
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'plm'::text AND a.status = 'mapped'::text AND a.alias_key = normalise_alias_key(p.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                ), latest_cons AS (
                 SELECT max(i.as_of_date) AS as_of_date
                   FROM tally_ind_stock_snapshot i
                  WHERE i.source_group <> 'FUEL'::text
                ), cons_rows AS (
                 SELECT s.id,
                    s.as_of_date,
                    s.tally_item_name,
                    s.qty_value,
                    s.rate_value,
                    s.source_key,
                    s.inserted_at
                   FROM tally_ind_stock_snapshot s
                     JOIN latest_cons d USING (as_of_date)
                  WHERE s.source_group <> 'FUEL'::text
                ), cons_stock AS (
                 SELECT a.source_kind,
                    sic.stock_item_id AS inv_stock_item_id,
                    sic.code,
                    sic.name,
                        CASE
                            WHEN bool_or(c.qty_value IS NULL) OR count(*) < (( SELECT count(*) AS count
                               FROM inv_stock_item_alias x
                              WHERE x.inv_stock_item_id = sic.stock_item_id AND x.source_system = 'tally'::text AND x.source_kind = 'consumable'::text AND x.status = 'mapped'::text)) THEN NULL::numeric
                            ELSE sum(c.qty_value)
                        END AS qty_value,
                    avg(c.rate_value) FILTER (WHERE c.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id,
                    sic.category_code,
                    sic.category_label,
                    sic.subcategory_id,
                    sic.subcategory_code,
                    sic.subcategory_label,
                    sic.group_id,
                    sic.group_code,
                    sic.group_label,
                    sic.subgroup_id,
                    sic.subgroup_code,
                    sic.subgroup_label
                   FROM cons_rows c
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'consumable'::text AND a.status = 'mapped'::text AND a.alias_key = normalise_alias_key(c.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                ), latest_fuel AS (
                 SELECT max(i.as_of_date) AS as_of_date
                   FROM tally_ind_stock_snapshot i
                  WHERE i.source_group = 'FUEL'::text
                ), fuel_rows AS (
                 SELECT s.id,
                    s.as_of_date,
                    s.tally_item_name,
                    s.qty_value,
                    s.rate_value,
                    s.source_key,
                    s.inserted_at
                   FROM tally_ind_stock_snapshot s
                     JOIN latest_fuel d USING (as_of_date)
                  WHERE s.source_group = 'FUEL'::text
                ), fuel_stock AS (
                 SELECT a.source_kind,
                    sic.stock_item_id AS inv_stock_item_id,
                    sic.code,
                    sic.name,
                        CASE
                            WHEN bool_or(f.qty_value IS NULL) OR count(*) < (( SELECT count(*) AS count
                               FROM inv_stock_item_alias x
                              WHERE x.inv_stock_item_id = sic.stock_item_id AND x.source_system = 'tally'::text AND x.source_kind = 'fuel'::text AND x.status = 'mapped'::text)) THEN NULL::numeric
                            ELSE sum(f.qty_value)
                        END AS qty_value,
                    avg(f.rate_value) FILTER (WHERE f.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id,
                    sic.category_code,
                    sic.category_label,
                    sic.subcategory_id,
                    sic.subcategory_code,
                    sic.subcategory_label,
                    sic.group_id,
                    sic.group_code,
                    sic.group_label,
                    sic.subgroup_id,
                    sic.subgroup_code,
                    sic.subgroup_label
                   FROM fuel_rows f
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'fuel'::text AND a.status = 'mapped'::text AND a.alias_key = normalise_alias_key(f.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                )
         SELECT rm_stock.source_kind,
            rm_stock.inv_stock_item_id,
            rm_stock.code,
            rm_stock.name,
            rm_stock.qty_value,
            rm_stock.avg_rate_value,
            rm_stock.category_id,
            rm_stock.category_code,
            rm_stock.category_label,
            rm_stock.subcategory_id,
            rm_stock.subcategory_code,
            rm_stock.subcategory_label,
            rm_stock.group_id,
            rm_stock.group_code,
            rm_stock.group_label,
            rm_stock.subgroup_id,
            rm_stock.subgroup_code,
            rm_stock.subgroup_label
           FROM rm_stock
        UNION ALL
         SELECT plm_stock.source_kind,
            plm_stock.inv_stock_item_id,
            plm_stock.code,
            plm_stock.name,
            plm_stock.qty_value,
            plm_stock.avg_rate_value,
            plm_stock.category_id,
            plm_stock.category_code,
            plm_stock.category_label,
            plm_stock.subcategory_id,
            plm_stock.subcategory_code,
            plm_stock.subcategory_label,
            plm_stock.group_id,
            plm_stock.group_code,
            plm_stock.group_label,
            plm_stock.subgroup_id,
            plm_stock.subgroup_code,
            plm_stock.subgroup_label
           FROM plm_stock
        UNION ALL
         SELECT cons_stock.source_kind,
            cons_stock.inv_stock_item_id,
            cons_stock.code,
            cons_stock.name,
            cons_stock.qty_value,
            cons_stock.avg_rate_value,
            cons_stock.category_id,
            cons_stock.category_code,
            cons_stock.category_label,
            cons_stock.subcategory_id,
            cons_stock.subcategory_code,
            cons_stock.subcategory_label,
            cons_stock.group_id,
            cons_stock.group_code,
            cons_stock.group_label,
            cons_stock.subgroup_id,
            cons_stock.subgroup_code,
            cons_stock.subgroup_label
           FROM cons_stock
        UNION ALL
         SELECT fuel_stock.source_kind,
            fuel_stock.inv_stock_item_id,
            fuel_stock.code,
            fuel_stock.name,
            fuel_stock.qty_value,
            fuel_stock.avg_rate_value,
            fuel_stock.category_id,
            fuel_stock.category_code,
            fuel_stock.category_label,
            fuel_stock.subcategory_id,
            fuel_stock.subcategory_code,
            fuel_stock.subcategory_label,
            fuel_stock.group_id,
            fuel_stock.group_code,
            fuel_stock.group_label,
            fuel_stock.subgroup_id,
            fuel_stock.subgroup_code,
            fuel_stock.subgroup_label
           FROM fuel_stock) source
  WHERE ( SELECT app_private.ei_read_material_stock() AS ei_read_material_stock);
-- CREATE OR REPLACE VIEW replaces the option list: the exact stored option text is put back unchanged
DO $opt$
DECLARE r record; s text;
BEGIN
 FOR r IN SELECT n,v FROM _ind_final_rb WHERE k='relopt' LOOP
  SELECT string_agg(split_part(x,'=',1)||'='||quote_literal(split_part(x,'=',2)),', ') INTO s FROM unnest(r.v::text[]) x;
  EXECUTE format('ALTER VIEW %s SET (%s)',r.n,s);
 END LOOP;
END $opt$;
-- END PREIMAGE DEFS

-- 2. the additions
DROP VIEW app_private.v_ind_item_month_evidence;
DROP FUNCTION app_private.ind_source_uom_v1(bigint,text);
DROP FUNCTION app_private.ind_fy_close_readiness_v1(date);
DROP TRIGGER inv_stock_item_alias_lifecycle_guard_641 ON public.inv_stock_item_alias;
DROP TRIGGER inv_stock_item_alias_lifecycle_truncate_641 ON public.inv_stock_item_alias;
DROP FUNCTION app_private.inv_alias_lifecycle_guard_v1();

-- 3. the eight aliases back to their production preimage (only while the migration's own note is still the last word)
DO $alias$
DECLARE r record; n integer:=0; v_txt text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
   (1868,'A5 Paper Bundle',NULL::text,'2026-04-25T10:48:25.774761+00'::timestamptz,'Copier Paper - A5 (80 GSM)'),
   (1867,'Note Book College Size',NULL,'2026-04-25T10:48:25.774761+00','Note Book - School Size (160-180P)'),
   (1862,'Note Book School Size',NULL,'2026-04-25T10:48:25.774761+00','Note Book - College / A4 Size (160-180P)'),
   (1875,'Stapler Pin No. 10',NULL,'2026-04-25T10:48:25.774761+00','Stapler Pin No. 10 - 1M (Regular Size)'),
   (1892,'Surgical Cotton - 300 G (400 G)',NULL,'2026-04-25T10:48:25.774761+00','Absorbent Cotton Wool IP'),
   (2121,'Absorbent Surgical Cotton','Former Tally name renamed to Absorbent Cotton Wool IP; preserve historical snapshot linkage','2026-10-24T05:39:37.403547+00','Absorbent Cotton Wool IP'),
   (2129,'Finger Cap','Prospective exact-name mapping; verify source_kind and UOM when Tally snapshot first arrives.','2026-10-26T09:07:15.651372+00','Finger Grip'),
   (1863,'A4 Paper Bundle','Owner confirmed identical A4 paper identity; consolidated 2662 into 2813 on 2026-11-28','2026-11-28T08:56:19.579895+00','Copier Paper - A4 (80 GSM)')
 ) v(id,name,note,lua,cur) LOOP
  v_txt:=concat_ws(E'\n',r.note,'Retired as a current stock name by the IND final correction (#641, 2026-12-24); replaced by "'||r.cur||'". Historical resolution is preserved.');
  UPDATE public.inv_stock_item_alias a SET is_current_stock_alias=true, note=r.note, last_updated_at=r.lua
   WHERE a.id=r.id AND a.tally_item_name=r.name AND NOT a.is_current_stock_alias AND a.note IS NOT DISTINCT FROM v_txt
     AND a.status='mapped' AND a.source_system='tally' AND a.source_kind='consumable' AND a.last_updated_by IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: alias % is not in the state the migration left it (changed since, or not retired); review manually',r.id; END IF;
  n:=n+1;
 END LOOP;
 IF n<>8 THEN RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: % aliases restored, expected 8',n; END IF;
END $alias$;

-- 4. the A5 mapping: removed only when it is exactly what the migration inserted and no governed record depends on it
DO $a5$
DECLARE v_key text:=public.normalise_alias_key('Copier Paper - A5 (80 GSM)'); v_id bigint; v_dep boolean:=false;
BEGIN
 SELECT id INTO v_id FROM public.inv_stock_item_alias WHERE alias_key=v_key AND source_system='tally' AND source_kind='consumable' AND inv_stock_item_id=2663 AND status='mapped'
   AND is_current_stock_alias AND note='Current Tally name of the A5 copier paper (#641 final correction, 2026-12-24).' AND created_by IS NULL AND last_updated_by IS NULL;
 IF v_id IS NULL THEN RAISE NOTICE 'IND_FINAL_641_ROLLBACK: the A5 mapping is absent or has been changed since; it is kept'; RETURN; END IF;
 IF to_regclass('public.inv_movement_line') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.inv_movement_line l WHERE public.normalise_alias_key(l.tally_item_name)=$1 AND l.inv_stock_item_id IS NOT NULL)' INTO v_dep USING v_key;
 END IF;
 IF NOT v_dep AND to_regclass('public.tally_purchases_vreg_snapshot') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.tally_purchases_vreg_snapshot p WHERE public.normalise_alias_key(p.tally_item_name)=$1)' INTO v_dep USING v_key;
 END IF;
 IF v_dep THEN RAISE NOTICE 'IND_FINAL_641_ROLLBACK: movement records now depend on the A5 mapping; it is kept'; RETURN; END IF;
 DELETE FROM public.inv_stock_item_alias WHERE id=v_id;
END $a5$;

ALTER TABLE public.inv_stock_item_alias DROP COLUMN is_current_stock_alias;

-- 5. exact restoration, or nothing
DO $post$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_current_by_item'::regclass,'3745ce177ff4a24c45ea8da2d5ec35b9'),('public.v_item_consumption_ind_monthly'::regclass,'281ab2ae6a44263997ed6442d9414982')
 ) v(o,h) LOOP
  IF md5(pg_get_viewdef(r.o,true))<>r.h THEN RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: % was not restored exactly',r.o; END IF;
 END LOOP;
 FOR r IN SELECT * FROM (VALUES
  ('app_private.ind_history_months_v1(date,date)'::regprocedure,'9f5098de098a69984465b2f14dc0c64c'),('app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure,'f35d347390fb6d746435712976f15548'),
  ('periodic_private.ind_priority_v1(boolean)'::regprocedure,'5ba5bef1598ed6490890eb0b8490aa91'),('periodic_private.exception_diagnostics_v1(boolean)'::regprocedure,'85f7bfe80767823d1775b8408d269e83')
 ) v(o,h) LOOP
  IF md5(pg_get_functiondef(r.o))<>r.h THEN RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: % was not restored exactly',r.o; END IF;
 END LOOP;
 FOR r IN SELECT * FROM _ind_final_rb WHERE k='view' LOOP
  IF (SELECT pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'') FROM pg_class c WHERE c.oid=r.n::regclass)<>r.v THEN
   RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: owner, ACL or options of % differ',r.n; END IF;
 END LOOP;
 FOR r IN SELECT * FROM _ind_final_rb WHERE k='fn' LOOP
  IF (SELECT pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text FROM pg_proc p WHERE p.oid=r.n::regprocedure)<>r.v THEN
   RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: owner, ACL or security mode of % differ',r.n; END IF;
 END LOOP;
 IF md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8' THEN RAISE EXCEPTION 'IND_FINAL_641_ROLLBACK: planner changed'; END IF;
END $post$;
DROP TABLE _ind_final_rb;
