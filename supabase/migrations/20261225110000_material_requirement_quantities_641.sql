-- Material requirement quantities for the periodic report (#641, R3 server package, part 2 of 3).
--
-- WHY.  The Materials priority block ranks the RM and PM that block queue batches, but the reader still has to open the procurement console to learn HOW MUCH is
-- required.  This part adds the quantities, taken from the ONE canonical procurement calculation and never recomputed here.
--
-- WHAT.  A new ON-DEMAND report section `material_quantities` (like exception_diagnostics it is NOT part of ei_periodic_report_document_v1: periodic_private.render never
-- calls it).  Reason, measured on production: the two canonical planner calls cost 2.0-2.4 s each, and the monthly document already takes 18-22 s of its 30 s statement
-- timeout; adding about 4.7 s would leave no margin, and timeouts may not be raised.  The client requests the section once after the document and attaches each block to the
-- ranked material by (kind, material id); screen, PDF and infographic share that single response.
--   periodic_private.material_quantities_v1() returns, per material present in the current-month queue evidence, an additive block built from
--     * public.proc_pec_s5_unified_plan(month, month, class, 'normal', 'plan', false) - the canonical PEC planner: mrp_net_qty (already stock-netted and MOQ-rounded by
--       v_mrp_procurement_plan, so stock is NEVER deducted a second time), outstanding indent quantity, net_after_indent, MOQ, stock, stock date, eligibility gate;
--     * public.v_mrp_procurement_plan (same month) - gross_required_qty, the planner's own input;
--     * public.rm_/pm_reservation_snapshot_current_month - the governed queue allocation evidence, kept SEPARATE as queue_basis (required_from_stock_qty, uncovered_qty):
--       a queue allocation deficit is not a procurement requirement; the two are never added, netted or substituted for each other.
--   Planning month = the current month in Asia/Kolkata (the queue snapshot is the current month; the planner accepts only the current and following months).
--
-- STATES (per material).  ESTABLISHED (gate AUTO_ELIGIBLE) | PROVISIONAL (MOQ_POLICY_REVIEW: quantities valid, purchase rounding under review) | REVIEW_REQUIRED (stock
-- mapping, stale or negative stock, unit, horizon or quantity review: only the gross requirement is given, stock-dependent quantities are omitted) | NOT_IN_PROCUREMENT_PLAN
-- (just-in-time or semi-finished route: no quantity) | UNIT_MISMATCH (queue unit differs from plan unit: no quantity).  A quantity that is not available is ABSENT, never zero.
--
-- SOURCE CONSISTENCY.  The section states which material assessment it was read against (readiness_run_id, readiness_calculated_at, readiness_assessment_date) so that the client can compare it
-- with the report document it accompanies (the document's evidence carries the same run id).  A mismatch means a refresh happened between the two reads: the client then does not combine them.
--
-- ACCESS.  Requires VIEW on module:procurement-execution-console (the planner's own gate) and the same queue-module and production-lens rights as material_shortages.
-- Anyone else receives the section status WITHHELD with no data (the existing mechanism); the planner is never called for them.
--
-- section_v1 is patched by three anchored replacements (each anchor must occur exactly once), guarded by the exact production pre-image; the pre-image is captured to
-- app_private.r3_rollback_defs (part 2) in the same transaction and restored by scripts/ind-canonical-641/r3-quantities-641-rollback.sql.  No table, cache or snapshot is added.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';

DO $guard$
DECLARE fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; d text;
BEGIN
 CREATE TABLE IF NOT EXISTS app_private.r3_rollback_defs(part int NOT NULL, signature text NOT NULL, definition text NOT NULL, def_md5 text NOT NULL,
   acl text, captured_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(part,signature));
 REVOKE ALL ON app_private.r3_rollback_defs FROM PUBLIC;
 IF EXISTS(SELECT 1 FROM app_private.r3_rollback_defs WHERE part=2) THEN RAISE NOTICE 'R3 part 2 already applied'; RETURN; END IF;
 d:=pg_get_functiondef(fn);
 IF md5(d) IS DISTINCT FROM '4deba97365d13ff50d718b973df7689f' THEN
  RAISE EXCEPTION 'R3 part 2: section_v1 is not the pinned production pre-image (md5 %)', md5(d);
 END IF;
 INSERT INTO app_private.r3_rollback_defs(part,signature,definition,def_md5,acl) VALUES(2,fn::text,d,md5(d),(SELECT proacl::text FROM pg_proc WHERE oid=fn));
END $guard$;

CREATE OR REPLACE FUNCTION periodic_private.material_quantities_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $f$
DECLARE
 mth date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
 c constant text:='MATERIAL_REQUIREMENT_QUANTITIES_V1';
 out jsonb;
BEGIN
 IF NOT coalesce(public.app_has_permission('module:procurement-execution-console','view'),false) THEN RAISE insufficient_privilege; END IF;
 BEGIN
  WITH pl AS MATERIALIZED (
    SELECT 'RM'::text kind,(x->>'stock_item_id')::bigint id,x FROM public.proc_pec_s5_unified_plan(mth,mth,1,'normal','plan',false) x
    UNION ALL
    SELECT 'PM',(x->>'stock_item_id')::bigint,x FROM public.proc_pec_s5_unified_plan(mth,mth,2,'normal','plan',false) x),
  gr AS MATERIALIZED (
    SELECT CASE material_class_id WHEN 1 THEN 'RM' ELSE 'PM' END kind,stock_item_id id,sum(gross_required_qty) gross
    FROM public.v_mrp_procurement_plan WHERE month_start=mth AND material_class_id IN (1,2) GROUP BY 1,2),
  q AS MATERIALIZED (
    SELECT 'RM'::text kind,rm_stock_item_id id,count(DISTINCT rm_uom) nu,min(rm_uom) uom,sum(required_from_stock_qty) req,sum(uncovered_qty) unc
      FROM public.rm_reservation_snapshot_current_month WHERE month_start=mth AND rm_stock_item_id IS NOT NULL GROUP BY rm_stock_item_id
    UNION ALL
    SELECT 'PM',pm_stock_item_id,count(DISTINCT pm_uom),min(pm_uom),sum(required_from_stock_qty),sum(uncovered_qty)
      FROM public.pm_reservation_snapshot_current_month WHERE month_start=mth AND pm_stock_item_id IS NOT NULL GROUP BY pm_stock_item_id),
  u AS MATERIALIZED (
    SELECT kind,id FROM q
    UNION SELECT 'RM',rm_stock_item_id FROM public.rm_blockers_snapshot_current_month WHERE month_start=mth AND rm_stock_item_id IS NOT NULL
    UNION SELECT 'PM',pm_stock_item_id FROM public.pm_blockers_snapshot_current_month WHERE month_start=mth AND pm_stock_item_id IS NOT NULL),
  blk AS (
    SELECT u.kind,u.id,
     CASE WHEN pl.x IS NULL THEN 'NOT_IN_PROCUREMENT_PLAN'
          WHEN q.nu>1 OR (q.uom IS NOT NULL AND lower(q.uom) IS DISTINCT FROM lower(pl.x->>'uom_code')) THEN 'UNIT_MISMATCH'
          WHEN pl.x->>'gate'='AUTO_ELIGIBLE' THEN 'ESTABLISHED'
          WHEN pl.x->>'gate'='MOQ_POLICY_REVIEW' THEN 'PROVISIONAL'
          ELSE 'REVIEW_REQUIRED' END st,
     pl.x px,gr.gross,q.uom quom,q.req,q.unc
    FROM u LEFT JOIN pl ON pl.kind=u.kind AND pl.id=u.id LEFT JOIN gr ON gr.kind=u.kind AND gr.id=u.id LEFT JOIN q ON q.kind=u.kind AND q.id=u.id),
  fin AS (
    SELECT kind,id,st,
     CASE WHEN st IN ('NOT_IN_PROCUREMENT_PLAN','UNIT_MISMATCH') THEN jsonb_build_object('state',st)
     ELSE jsonb_strip_nulls(jsonb_build_object('state',st,'gate',px->>'gate','uom',px->>'uom_code',
       'gross_required_qty',round(gross,3),
       'stock_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'stock_qty')::numeric,3) END,
       'mrp_net_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'mrp_net_qty')::numeric,3) END,
       'outstanding_indent_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'outstanding_indent_qty')::numeric,3) END,
       'net_requirement_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'net_after_indent')::numeric,3) END,
       'moq_qty',CASE WHEN st IN ('ESTABLISHED','PROVISIONAL') THEN round((px->>'moq_qty')::numeric,3) END,
       'queue_basis',CASE WHEN quom IS NOT NULL THEN jsonb_build_object('required_from_stock_qty',round(req,3),'uncovered_qty',round(unc,3)) END)) END b
    FROM blk),
  perkind AS (
    SELECT kind,jsonb_object_agg(id::text,b) items,
      jsonb_build_object('materials',count(*),'established',count(*) FILTER (WHERE st='ESTABLISHED'),'provisional',count(*) FILTER (WHERE st='PROVISIONAL'),
        'review_required',count(*) FILTER (WHERE st='REVIEW_REQUIRED'),'not_in_procurement_plan',count(*) FILTER (WHERE st='NOT_IN_PROCUREMENT_PLAN'),
        'unit_mismatch',count(*) FILTER (WHERE st='UNIT_MISMATCH')) cnt,
      count(*) n,count(*) FILTER (WHERE st='ESTABLISHED') ok
    FROM fin GROUP BY kind)
  SELECT jsonb_build_object('contract',c,
     'state',CASE WHEN (SELECT coalesce(sum(n),0) FROM perkind)=0 THEN 'NO_QUEUE_MATERIALS' WHEN (SELECT sum(ok)=sum(n) FROM perkind) THEN 'ESTABLISHED' ELSE 'PARTIAL' END,
     'planning_month',mth,'stock_as_of',(SELECT max((x->>'stock_as_of')::date) FROM pl),'scope','NORMAL_PROCUREMENT_PLAN','method','plan','horizon_months',1,
     'source','proc_pec_s5_unified_plan',
     'computed_at',statement_timestamp(),
     'readiness_run_id',(SELECT run_id FROM app_private.material_readiness_control WHERE singleton),
     'readiness_calculated_at',(SELECT calculated_at FROM app_private.material_readiness_control WHERE singleton),
     'readiness_assessment_date',(SELECT assessment_date FROM app_private.material_readiness_control WHERE singleton),
     'basis','Required quantities come from the procurement planner for the planning month: gross requirement, then net requirement after recorded stock and outstanding indents, with purchase rounding. Queue basis is the queue allocation evidence and is a separate measure; it is not a procurement requirement.',
     'counts',coalesce((SELECT jsonb_object_agg(kind,cnt) FROM perkind),'{}'::jsonb),
     'items',coalesce((SELECT jsonb_object_agg(kind,items) FROM perkind),'{}'::jsonb))
  INTO out;
  RETURN out;
 EXCEPTION WHEN insufficient_privilege THEN RAISE;
 WHEN OTHERS THEN
  RETURN jsonb_build_object('contract',c,'state','UNAVAILABLE','reason','PLANNER_NOT_READ','sqlstate',SQLSTATE,'planning_month',mth,'items','{}'::jsonb);
 END;
END $f$;
REVOKE ALL ON FUNCTION periodic_private.material_quantities_v1() FROM PUBLIC;

DO $patch$
DECLARE fn constant regprocedure:='periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; d text; acl text; r record; n int;
BEGIN
 SELECT proacl::text INTO acl FROM pg_proc WHERE oid=fn;
 d:=pg_get_functiondef(fn);
 IF position('material_quantities' in d)>0 THEN RAISE NOTICE 'section_v1 already has the material_quantities section'; RETURN; END IF;
 FOR r IN SELECT * FROM (VALUES
  (1,$o$WHEN k IN ('materials','procurement','material_shortages','exception_diagnostics') THEN 'materials'$o$,
     $n$WHEN k IN ('materials','procurement','material_shortages','exception_diagnostics','material_quantities') THEN 'materials'$n$),
  (2,$o$OR (k='material_shortages' AND NOT (ops @>$o$,
     $n$OR (k IN ('material_shortages','material_quantities') AND NOT (ops @>$n$),
  (3,$o$ WHEN 'exception_diagnostics' THEN src:='existing_material_queue_and_planning_evidence';$o$,
     $n$ WHEN 'material_quantities' THEN src:='proc_pec_s5_unified_plan+queue_reservation_snapshots'; scope:='CURRENT_POSITION'; s:='PARTIAL';
   reason:='PLANNING_EVIDENCE_NOT_PHYSICAL_SHORTAGE'; v:=periodic_private.material_quantities_v1();
 WHEN 'exception_diagnostics' THEN src:='existing_material_queue_and_planning_evidence';$n$)) t(i,o,n) ORDER BY i LOOP
  n:=(length(d)-length(replace(d,r.o,'')))/length(r.o);
  IF n<>1 THEN RAISE EXCEPTION 'section_v1 quantities anchor % found % times, expected once', r.i, n; END IF;
  d:=replace(d,r.o,r.n);
 END LOOP;
 EXECUTE d;
 IF (SELECT proacl::text FROM pg_proc WHERE oid=fn) IS DISTINCT FROM acl THEN RAISE EXCEPTION 'section_v1 ACL changed'; END IF;
 IF position('periodic_private.material_quantities_v1()' in pg_get_functiondef(fn))=0 THEN RAISE EXCEPTION 'section_v1 does not serve material_quantities'; END IF;
END $patch$;
