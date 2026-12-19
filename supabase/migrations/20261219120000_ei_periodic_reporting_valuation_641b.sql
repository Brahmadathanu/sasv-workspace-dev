-- Issue 641 owner follow-up (19 Dec 2026), server package. Disposable-fixture and production-identical text.
-- WP-01 departmental valuation classification (established / provisional / unavailable), WP-02 stage-aware RM priority from canonical book evidence,
-- WP-03 raw unmapped sales quantification. No new tables, no snapshots, no bank gate change: bank_rate_candidates() is untouched and still decides what is
-- ESTABLISHED. Reversible by valuation-641b-rollback-body.sql (restores the departmental statement and section_v1 definitions captured below).
CREATE TABLE IF NOT EXISTS app_private.material_readiness_rollback_defs(name text PRIMARY KEY,definition text NOT NULL,definition_md5 text NOT NULL,captured_at timestamptz NOT NULL DEFAULT now());
INSERT INTO app_private.material_readiness_rollback_defs(name,definition,definition_md5)
SELECT n||'_pre641b',pg_get_functiondef(o::regprocedure),md5(pg_get_functiondef(o::regprocedure)) FROM (VALUES
 ('departmental_statement','periodic_private.departmental_statement(date,jsonb)'),
 ('section_v1','periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)')) v(n,o)
ON CONFLICT (name) DO NOTHING;

-- ---------------------------------------------------------------------------------------------------------------------------------------------
-- Valuation candidates for the departmental statement ONLY. ESTABLISHED = exactly what the bank gate accepts. PROVISIONAL = the costing run's own complete
-- cost for the cutoff (every component present and consistent) whose only open point is an unaccepted rate-provenance warning on resolved lines
-- (stale purchase rate, stock-valuation fallback, manual rate). A missing rate, an internal-source review, an approval block, an unknown warning, an
-- incomplete cost component or an inconsistent unit keeps the line UNAVAILABLE: no partial cost, no current-rate substitution.
CREATE OR REPLACE FUNCTION periodic_private.dept_valuation_candidates(p_run bigint)
RETURNS TABLE(stage text,product_id bigint,sku_id bigint,uom text,rate numeric,valuation_class text,reason text,provenance jsonb)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog' AS $v$
WITH est AS MATERIALIZED (SELECT e.stage,e.product_id,e.sku_id,e.uom,e.rate FROM periodic_private.bank_rate_candidates(p_run) e),
mat AS MATERIALIZED (
 SELECT product_id,min(product_base_uom) uom,min(rm_cost_per_base_unit) rate,count(*) n,
  count(DISTINCT product_base_uom) uoms,count(DISTINCT rm_cost_per_base_unit) rates,
  bool_and(coalesce(rm_costing_status='READY' AND rm_blocking_line_count=0 AND rm_unaccepted_review_rate_line_count=0,false)) AS ready,
  bool_and(coalesce(rm_costing_status='REVIEW_REQUIRED' AND rm_blocking_line_count=0,false)) AS review_only,
  bool_and(rm_cost_per_base_unit IS NOT NULL AND rm_cost_per_base_unit>0 AND nullif(btrim(product_base_uom),'') IS NOT NULL) AS priced,
  max(rm_blocking_line_count) blocking
 FROM costing.sku_material_cost_snapshot WHERE refresh_run_id=p_run GROUP BY product_id
), rml AS MATERIALIZED (
 SELECT product_id,count(*) lines,
  count(*) FILTER(WHERE rate_warning_code='STALE_PURCHASE_RATE' AND rate_resolution_status='RESOLVED') stale,
  count(*) FILTER(WHERE rate_warning_code='STOCK_VALUATION_FALLBACK' AND rate_resolution_status='RESOLVED') fallback,
  count(*) FILTER(WHERE rate_warning_code='MANUAL_RATE_USED' AND rate_resolution_status='RESOLVED') manual,
  count(*) FILTER(WHERE rate_warning_code='INTERNAL_SOURCE_REVIEW_REQUIRED' OR rate_resolution_status='REVIEW_REQUIRED') internal_review,
  count(*) FILTER(WHERE rate_resolution_status='MISSING' OR selected_rate IS NULL) missing,
  count(*) FILTER(WHERE approval_block_flag) blocked,
  count(*) FILTER(WHERE rate_warning_code IS NOT NULL AND rate_warning_code NOT IN ('STALE_PURCHASE_RATE','STOCK_VALUATION_FALLBACK','MANUAL_RATE_USED','INTERNAL_SOURCE_REVIEW_REQUIRED','MISSING_MATERIAL_RATE')) unknown_warning
 FROM costing.product_rm_material_cost_line_snapshot WHERE refresh_run_id=p_run GROUP BY product_id
), bulk AS MATERIALIZED (
 SELECT product_id,min(base_uom) uom,min(per_base) rate,count(*)=1 AND bool_and(per_base IS NOT NULL) ready
 FROM app_private.ei_production_bulk_rate(p_run) GROUP BY product_id
), fg AS (
 SELECT 'FG_BULK'::text stage,pr.product_id,NULL::bigint sku_id,b.uom,b.rate,
  CASE WHEN EXISTS(SELECT 1 FROM est e WHERE e.stage='FG_BULK' AND e.product_id=pr.product_id) THEN 'ESTABLISHED'
       WHEN coalesce(b.ready,false) AND m.review_only AND m.priced AND m.uoms=1 AND m.rates=1 AND b.uom=m.uom AND r.lines>0
         AND r.missing=0 AND r.internal_review=0 AND r.blocked=0 AND r.unknown_warning=0 AND r.stale+r.fallback+r.manual>0 THEN 'PROVISIONAL'
       ELSE 'UNAVAILABLE' END valuation_class,
  CASE WHEN EXISTS(SELECT 1 FROM est e WHERE e.stage='FG_BULK' AND e.product_id=pr.product_id) THEN NULL
       WHEN m.product_id IS NULL THEN 'NO_COSTING_SNAPSHOT_FOR_PRODUCT'
       WHEN coalesce(r.missing,0)>0 THEN 'RM_RATE_MISSING'
       WHEN coalesce(r.internal_review,0)>0 THEN 'INTERNAL_SOURCE_REVIEW_REQUIRED'
       WHEN coalesce(m.blocking,0)>0 OR coalesce(r.blocked,0)>0 THEN 'RM_BLOCKED'
       WHEN coalesce(r.unknown_warning,0)>0 THEN 'RM_UNRECOGNISED_WARNING'
       WHEN m.uoms<>1 OR m.rates<>1 THEN 'RM_RATE_OR_UNIT_NOT_UNIQUE'
       WHEN NOT m.ready AND NOT (m.review_only AND m.priced AND coalesce(r.stale+r.fallback+r.manual,0)>0) THEN 'RM_REVIEW_PROVENANCE_NOT_VALIDATED'
       WHEN NOT coalesce(b.ready,false) THEN 'BULK_COST_COMPONENT_INCOMPLETE'
       WHEN b.uom<>m.uom THEN 'UOM_INCONSISTENT'
       ELSE 'NOT_ELIGIBLE' END reason,
  jsonb_build_object('stale_purchase_rate_lines',coalesce(r.stale,0),'stock_valuation_fallback_lines',coalesce(r.fallback,0),'manual_rate_lines',coalesce(r.manual,0),
    'internal_source_review_lines',coalesce(r.internal_review,0),'missing_rate_lines',coalesce(r.missing,0),'rm_lines',coalesce(r.lines,0)) provenance
 FROM (SELECT product_id FROM mat UNION SELECT product_id FROM bulk) pr LEFT JOIN bulk b USING(product_id) LEFT JOIN mat m USING(product_id) LEFT JOIN rml r USING(product_id)
), skurm AS MATERIALIZED (
 SELECT sku_id,count(*) FILTER(WHERE rate_warning_code='STALE_PURCHASE_RATE' AND rate_resolution_status='RESOLVED') stale,
  count(*) FILTER(WHERE rate_warning_code='STOCK_VALUATION_FALLBACK' AND rate_resolution_status='RESOLVED') fallback,
  count(*) FILTER(WHERE rate_warning_code='MANUAL_RATE_USED' AND rate_resolution_status='RESOLVED') manual,
  count(*) FILTER(WHERE rate_warning_code='INTERNAL_SOURCE_REVIEW_REQUIRED' OR rate_resolution_status='REVIEW_REQUIRED') internal_review,
  count(*) FILTER(WHERE rate_resolution_status='MISSING' OR selected_rate IS NULL) missing,
  count(*) FILTER(WHERE approval_block_flag) blocked,
  count(*) FILTER(WHERE rate_warning_code IS NOT NULL AND rate_warning_code NOT IN ('STALE_PURCHASE_RATE','STOCK_VALUATION_FALLBACK','MANUAL_RATE_USED','INTERNAL_SOURCE_REVIEW_REQUIRED','MISSING_MATERIAL_RATE')) unknown_warning
 FROM costing.sku_rm_material_cost_line_snapshot WHERE refresh_run_id=p_run GROUP BY sku_id
), skupm AS MATERIALIZED (
 SELECT sku_id,count(*) FILTER(WHERE rate_warning_code='STALE_PURCHASE_RATE' AND rate_resolution_status='RESOLVED') stale,
  count(*) FILTER(WHERE rate_warning_code='STOCK_VALUATION_FALLBACK' AND rate_resolution_status='RESOLVED') fallback,
  count(*) FILTER(WHERE rate_warning_code='MANUAL_RATE_USED' AND rate_resolution_status='RESOLVED') manual,
  count(*) FILTER(WHERE rate_resolution_status='MISSING' OR selected_rate IS NULL) missing,
  count(*) FILTER(WHERE approval_block_flag OR required_missing_rate_block_flag) blocked,
  count(*) FILTER(WHERE rate_warning_code IS NOT NULL AND rate_warning_code NOT IN ('STALE_PURCHASE_RATE','STOCK_VALUATION_FALLBACK','MANUAL_RATE_USED','MISSING_MATERIAL_RATE')) unknown_warning
 FROM costing.sku_pm_material_cost_line_snapshot WHERE refresh_run_id=p_run GROUP BY sku_id
), sk AS MATERIALIZED (
 SELECT s.product_id,s.sku_id,min(s.manufacturing_cop_per_sku) rate,count(*) n,min(s.manufacturing_cop_status) st,min(s.allocation_resolution_status) alloc
 FROM costing.sku_internal_loaded_cost_snapshot s WHERE s.refresh_run_id=p_run GROUP BY 1,2
), btl AS (
 SELECT 'BOTTLED'::text stage,k.product_id,k.sku_id,'PACK'::text uom,k.rate,
  CASE WHEN EXISTS(SELECT 1 FROM est e WHERE e.stage='BOTTLED' AND e.product_id=k.product_id AND e.sku_id=k.sku_id) THEN 'ESTABLISHED'
       WHEN k.n=1 AND k.st='REVIEW_REQUIRED' AND k.alloc='READY' AND k.rate IS NOT NULL
         AND coalesce(rr.missing+rr.internal_review+rr.blocked+rr.unknown_warning,0)=0 AND coalesce(pp.missing+pp.blocked+pp.unknown_warning,0)=0
         AND coalesce(rr.stale+rr.fallback+rr.manual+pp.stale+pp.fallback+pp.manual,0)>0 THEN 'PROVISIONAL'
       ELSE 'UNAVAILABLE' END valuation_class,
  CASE WHEN EXISTS(SELECT 1 FROM est e WHERE e.stage='BOTTLED' AND e.product_id=k.product_id AND e.sku_id=k.sku_id) THEN NULL
       WHEN k.n<>1 THEN 'SKU_COST_SNAPSHOT_NOT_UNIQUE'
       WHEN k.st='BLOCKED' THEN 'SKU_COST_BLOCKED'
       WHEN coalesce(rr.missing,0)>0 OR coalesce(pp.missing,0)>0 THEN 'SKU_MATERIAL_RATE_MISSING'
       WHEN coalesce(rr.internal_review,0)>0 THEN 'INTERNAL_SOURCE_REVIEW_REQUIRED'
       WHEN coalesce(rr.blocked,0)>0 OR coalesce(pp.blocked,0)>0 THEN 'SKU_MATERIAL_BLOCKED'
       WHEN coalesce(rr.unknown_warning,0)>0 OR coalesce(pp.unknown_warning,0)>0 THEN 'SKU_UNRECOGNISED_WARNING'
       WHEN k.alloc IS DISTINCT FROM 'READY' THEN 'SKU_ALLOCATION_REVIEW'
       WHEN k.rate IS NULL THEN 'SKU_COST_COMPONENT_INCOMPLETE'
       WHEN k.st='REVIEW_REQUIRED' THEN 'SKU_REVIEW_PROVENANCE_NOT_VALIDATED'
       ELSE 'NOT_ELIGIBLE' END reason,
  jsonb_build_object('rm_stale_purchase_rate_lines',coalesce(rr.stale,0),'rm_stock_valuation_fallback_lines',coalesce(rr.fallback,0),'rm_manual_rate_lines',coalesce(rr.manual,0),
    'pm_stale_purchase_rate_lines',coalesce(pp.stale,0),'pm_stock_valuation_fallback_lines',coalesce(pp.fallback,0),'pm_manual_rate_lines',coalesce(pp.manual,0),
    'internal_source_review_lines',coalesce(rr.internal_review,0),'missing_rate_lines',coalesce(rr.missing,0)+coalesce(pp.missing,0)) provenance
 FROM sk k LEFT JOIN skurm rr USING(sku_id) LEFT JOIN skupm pp USING(sku_id)
)
SELECT f.stage,f.product_id,f.sku_id,f.uom,f.rate,f.valuation_class,f.reason,f.provenance FROM fg f
UNION ALL SELECT t.stage,t.product_id,t.sku_id,t.uom,t.rate,t.valuation_class,t.reason,t.provenance FROM btl t
$v$;

-- ---------------------------------------------------------------------------------------------------------------------------------------------
-- Late-entered or business-dated movements behind a "recorded and business-date balances differ" line, and the cause of each excluded negative bottled key.
-- Evidence only: nothing is adjusted, and neither balance is chosen over the other.
CREATE OR REPLACE FUNCTION periodic_private.dept_balance_evidence(p_stage text,p_product bigint,p_batch text,p_sku bigint,p_end date,p_cutoff timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $b$
DECLARE r jsonb;
BEGIN
 IF p_stage='FG_BULK' THEN
  SELECT jsonb_build_object('recorded_balance',sum(qty_base) FILTER(WHERE created_at<p_cutoff AND movement_date::date<=p_end),
    'business_date_balance',sum(qty_base) FILTER(WHERE movement_date::date<=p_end),
    'late_entered_movements',count(*) FILTER(WHERE created_at>=p_cutoff AND movement_date::date<=p_end),
    'movements',(SELECT coalesce(jsonb_agg(jsonb_build_object('entered_at',x.created_at,'business_date',x.movement_date::date,'quantity',x.qty_base) ORDER BY x.created_at),'[]')
      FROM (SELECT created_at,movement_date,qty_base FROM public.fg_bulk_stock_ledger l2 WHERE l2.product_id=p_product AND l2.batch_number=p_batch
            AND l2.movement_date::date<=p_end AND l2.created_at>=p_cutoff ORDER BY l2.created_at LIMIT 8) x))
   INTO r FROM public.fg_bulk_stock_ledger l WHERE l.product_id=p_product AND l.batch_number=p_batch;
 ELSE
  SELECT jsonb_build_object('recorded_balance',sum(e.count::numeric*lkp.affects_bottled_stock) FILTER(WHERE pe.created_at<p_cutoff AND dl.log_date<=p_end),
    'business_date_balance',sum(e.count::numeric*lkp.affects_bottled_stock) FILTER(WHERE dl.log_date<=p_end),
    'late_entered_movements',count(*) FILTER(WHERE pe.created_at>=p_cutoff AND dl.log_date<=p_end),
    'movements',(SELECT coalesce(jsonb_agg(jsonb_build_object('entered_at',x.created_at,'business_date',x.log_date,'quantity',x.q) ORDER BY x.created_at),'[]')
      FROM (SELECT pe2.created_at,dl2.log_date,e2.count::numeric*l2.affects_bottled_stock q FROM public.packaging_events pe2 JOIN public.event_skus e2 ON e2.packaging_event_id=pe2.id
            JOIN public.daily_work_log dl2 ON dl2.id=pe2.work_log_id JOIN public.event_type_lkp l2 ON l2.code=pe2.event_type::text AND l2.is_packaging
            WHERE e2.sku_id=p_sku AND dl2.batch_number=p_batch AND dl2.log_date<=p_end AND pe2.created_at>=p_cutoff ORDER BY pe2.created_at LIMIT 8) x))
   INTO r FROM public.packaging_events pe JOIN public.event_skus e ON e.packaging_event_id=pe.id JOIN public.daily_work_log dl ON dl.id=pe.work_log_id
    JOIN public.event_type_lkp lkp ON lkp.code=pe.event_type::text AND lkp.is_packaging
   WHERE e.sku_id=p_sku AND dl.batch_number=p_batch;
 END IF;
 RETURN r;
END $b$;

CREATE OR REPLACE FUNCTION periodic_private.dept_negative_bottled_diagnosis(p_product bigint,p_batch text,p_sku bigint,p_end date,p_cutoff timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $n$
 SELECT jsonb_build_object('packing_events',count(*) FILTER(WHERE lkp.affects_bottled_stock>0),'transfer_events',count(*) FILTER(WHERE lkp.affects_bottled_stock<0),
  'packed_units',coalesce(sum(e.count::numeric) FILTER(WHERE lkp.affects_bottled_stock>0),0),'transferred_units',coalesce(sum(e.count::numeric) FILTER(WHERE lkp.affects_bottled_stock<0),0),
  'cause',CASE WHEN count(*) FILTER(WHERE lkp.affects_bottled_stock>0)=0 THEN 'TRANSFER_WITHOUT_PACKING_EVENT' ELSE 'TRANSFER_EXCEEDS_RECORDED_PACKING' END)
 FROM public.packaging_events pe JOIN public.event_skus e ON e.packaging_event_id=pe.id JOIN public.daily_work_log dl ON dl.id=pe.work_log_id
 JOIN public.event_type_lkp lkp ON lkp.code=pe.event_type::text AND lkp.is_packaging
 WHERE e.sku_id=p_sku AND dl.batch_number=p_batch AND pe.created_at<p_cutoff AND dl.log_date<=p_end
$n$;

-- ---------------------------------------------------------------------------------------------------------------------------------------------
-- Applies the classification to a finished departmental statement. The base statement (ledger balances, identity, bank-gate rates, exclusions, totals) is
-- unchanged: value_exact and statement_total keep their meaning (ESTABLISHED lines only). WIP rows stay a separately identified standard-cost estimate.
CREATE OR REPLACE FUNCTION periodic_private.dept_valuation_overlay(p_end date,p_cutoff timestamptz,p_run bigint,j jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $o$
DECLARE out_rows jsonb; st text; stg jsonb:=j->'stage_status'; ss jsonb; est_t numeric; prv_t numeric; n_est int; n_prv int; n_un int; tot_est numeric:=0; tot_prv numeric:=0;
 tot_un int:=0; excl int:=0; unavailable_stage boolean:=false; classes jsonb:='{}'; notes jsonb:=j->'stage_notes'; nk jsonb; i int; blocked_total boolean:=false; cand jsonb:='[]';
BEGIN
 IF p_run IS NOT NULL THEN SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]') INTO cand FROM periodic_private.dept_valuation_candidates(p_run) c; END IF;
 SELECT coalesce(jsonb_agg(
   CASE WHEN x->>'stage'='WIP' THEN x||jsonb_build_object('valuation_class','STANDARD_COST_ESTIMATE','valuation_reason',x->>'unvalued_reason')
        WHEN x->>'value_exact' IS NOT NULL THEN x||jsonb_build_object('valuation_class','ESTABLISHED','valuation_reason',NULL::text)
        WHEN x->>'unvalued_reason'='RECORDED_AND_BUSINESS_DATE_BALANCE_DIFFER' THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason','HISTORICAL_BALANCE_DISCREPANCY',
          'balance_evidence',periodic_private.dept_balance_evidence(x->>'stage',(x->>'product_id')::bigint,x->>'batch_number',(x->>'sku_id')::bigint,p_end,p_cutoff))
        WHEN x->>'unvalued_reason'='BATCH_IDENTITY_NOT_ESTABLISHED' THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason','BATCH_IDENTITY_NOT_ESTABLISHED')
        WHEN c.valuation_class='PROVISIONAL' AND x->>'quantity' IS NOT NULL THEN x||jsonb_build_object('valuation_class','PROVISIONAL','valuation_reason','PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS',
          'unvalued_reason','PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS','rate',c.rate,'rate_basis',(SELECT j->'valuation'->>'basis')||':'||p_run||':PROVISIONAL',
          'value_provisional',(x->>'quantity')::numeric*c.rate,'provenance',c.provenance)
        ELSE x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason',coalesce(c.reason,CASE x->>'stage' WHEN 'FG_BULK' THEN 'NO_COSTING_SNAPSHOT_FOR_PRODUCT' ELSE 'NO_SKU_COST_SNAPSHOT' END),'provenance',c.provenance) END
   ORDER BY ord),'[]') INTO out_rows
 FROM jsonb_array_elements(j->'rows') WITH ORDINALITY t(x,ord)
 LEFT JOIN jsonb_to_recordset(cand) AS c(stage text,product_id bigint,sku_id bigint,uom text,rate numeric,valuation_class text,reason text,provenance jsonb) ON c.stage=x->>'stage' AND c.product_id=(x->>'product_id')::bigint AND c.sku_id IS NOT DISTINCT FROM (x->>'sku_id')::bigint;
 FOR st IN SELECT jsonb_object_keys(stg) LOOP
  ss:=stg->st;
  IF ss->>'status'<>'AVAILABLE' THEN IF st<>'WIP' THEN unavailable_stage:=true; END IF; CONTINUE; END IF;
  IF st='WIP' THEN CONTINUE; END IF;
  SELECT count(*) FILTER(WHERE x->>'valuation_class'='ESTABLISHED'),count(*) FILTER(WHERE x->>'valuation_class'='PROVISIONAL'),count(*) FILTER(WHERE x->>'valuation_class'='UNAVAILABLE'),
   sum((x->>'value_exact')::numeric) FILTER(WHERE x->>'valuation_class'='ESTABLISHED'),sum((x->>'value_provisional')::numeric) FILTER(WHERE x->>'valuation_class'='PROVISIONAL')
   INTO n_est,n_prv,n_un,est_t,prv_t FROM jsonb_array_elements(out_rows) x WHERE x->>'stage'=st;
  stg:=jsonb_set(stg,ARRAY[st],ss||jsonb_build_object('established_lines',n_est,'provisional_lines',n_prv,'unavailable_lines',n_un,
    'established_subtotal',coalesce(est_t,0),'provisional_subtotal',coalesce(prv_t,0),'subtotal_basis','ESTABLISHED_AND_PROVISIONAL_REPORTED_SEPARATELY'));
  tot_est:=tot_est+coalesce(est_t,0); tot_prv:=tot_prv+coalesce(prv_t,0); tot_un:=tot_un+n_un; excl:=excl+coalesce((ss->>'excluded_exception_keys')::int,0);
 END LOOP;
 -- Diagnose every excluded negative bottled key individually (evidence only).
 IF jsonb_typeof(notes)='array' THEN
  SELECT coalesce(jsonb_agg(CASE WHEN n->>'stage'='BOTTLED' AND jsonb_typeof(n->'negative_keys')='array' THEN
    n||jsonb_build_object('negative_keys',(SELECT coalesce(jsonb_agg(k||jsonb_build_object('diagnosis',periodic_private.dept_negative_bottled_diagnosis((k->>'product_id')::bigint,k->>'batch_number',(k->>'sku_id')::bigint,p_end,p_cutoff)) ORDER BY ord2),'[]')
      FROM jsonb_array_elements(n->'negative_keys') WITH ORDINALITY u(k,ord2))) ELSE n END ORDER BY ord),'[]') INTO notes FROM jsonb_array_elements(notes) WITH ORDINALITY t(n,ord);
 END IF;
 RETURN (j-'rows'-'stage_status'-'stage_notes')||jsonb_build_object('rows',out_rows,'stage_status',stg,'stage_notes',notes,
  'valuation_totals',jsonb_build_object('contract','DEPARTMENTAL_VALUATION_CLASSES_V1',
    'established_total',tot_est,'provisional_total',tot_prv,'unavailable_lines',tot_un,'excluded_exception_keys',excl,'stage_unavailable',unavailable_stage,
    'established_and_provisional_total',CASE WHEN tot_un=0 AND excl=0 AND NOT unavailable_stage THEN tot_est+tot_prv END,
    'total_state',CASE WHEN tot_un=0 AND excl=0 AND NOT unavailable_stage THEN CASE WHEN tot_prv=0 THEN 'COMPLETE_ESTABLISHED' ELSE 'COMPLETE_INCLUDES_PROVISIONAL' END ELSE 'INCOMPLETE' END,
    'wip_estimate_included',false),
  'valuation',(j->'valuation')||jsonb_build_object('footer',(j->'valuation'->>'footer')||CASE WHEN tot_prv>0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(out_rows) x WHERE x->>'valuation_class'='PROVISIONAL')
    THEN ' Provisional lines use the costing run''s complete cost for the month-end; their raw- or packing-material rates carry reviewed warnings (stale purchase rate, stock-valuation fallback or manual rate) that are not yet accepted. They are shown and subtotalled separately and are not part of the established total.' ELSE '' END));
END $o$;

-- ---------------------------------------------------------------------------------------------------------------------------------------------
-- WP-02: stage-aware RM priority, derived from the same canonical sources the independent evidence view reads (not-initiated batches, mandatory
-- stock-required lines, current book stock), reconciled to the serving layer's batch counts before it is claimed. Book evidence only.
CREATE OR REPLACE FUNCTION periodic_private.rm_priority_lines()
RETURNS TABLE(product_id bigint,batch_number text,rm_stock_item_id bigint,rm_name text,rm_uom text,planned_rm_qty numeric,issued_rm_qty numeric,allocation_approx boolean,has_unassigned_issues boolean,stock_rows bigint,book_qty numeric,semi boolean,unit_match boolean)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $l$
 WITH active AS (SELECT k.product_id,k.batch_number FROM public.v_batch_canonical_in_process_keyed k WHERE k.primary_state='NOT_INITIATED' GROUP BY 1,2),
 stock AS (SELECT v.inv_stock_item_id,count(*) n,min(v.qty_value) q FROM public.v_stock_current_by_item v WHERE v.source_kind='rm' GROUP BY 1)
 SELECT a.product_id,a.batch_number::text,c.rm_stock_item_id,c.rm_name,c.rm_uom,c.planned_rm_qty,c.issued_rm_qty,c.allocation_approx,c.has_unassigned_issues,s.n,s.q,
  coalesce(f.is_semiprocess,false),
  (lower(btrim(c.rm_uom)) IS NOT DISTINCT FROM lower(btrim(u.code)))
 FROM active a JOIN public.v_mrp_rm_by_batch c ON c.product_id=a.product_id AND c.batch_number=a.batch_number
 LEFT JOIN stock s ON s.inv_stock_item_id=c.rm_stock_item_id
 LEFT JOIN public.v_stock_items_with_semiflag f ON f.stock_item_id=c.rm_stock_item_id LEFT JOIN public.inv_uom u ON u.id=f.default_uom_id
 WHERE c.planned_rm_qty>0 AND NOT c.is_optional_rm AND c.rm_procurement_mode='stock_required'
$l$;
CREATE OR REPLACE FUNCTION periodic_private.rm_material_priority(p_complete boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $p$
DECLARE items jsonb; summ jsonb; derived int; canon int; nb int;
BEGIN
 SELECT count(DISTINCT (l.product_id,l.batch_number)) FILTER(WHERE l.stock_rows IS NULL OR l.stock_rows<>1 OR l.book_qty IS NULL OR l.book_qty<0),count(DISTINCT (l.product_id,l.batch_number))
  INTO derived,nb FROM periodic_private.rm_priority_lines() l;
 SELECT count(*) INTO canon FROM app_private.material_readiness_current WHERE rm_evidence_status='BOOK_EVIDENCE_EXCEPTION';
 WITH gross AS (SELECT rm_stock_item_id,rm_uom,sum(planned_rm_qty) gross_qty FROM periodic_private.rm_priority_lines() WHERE unit_match AND NOT allocation_approx AND NOT has_unassigned_issues GROUP BY 1,2),
 it AS (
  SELECT l.rm_stock_item_id,min(l.rm_name) name,min(l.rm_uom) uom,min(l.book_qty) book_qty,sum(l.planned_rm_qty) planned_qty,count(DISTINCT (l.product_id,l.batch_number)) batches,
   CASE WHEN bool_or(l.stock_rows IS NULL) THEN 'STOCK_RECORD_EXCEPTION_NO_STOCK_ROW'
        WHEN bool_or(l.stock_rows<>1) THEN 'STOCK_RECORD_EXCEPTION_DUPLICATE_ROWS'
        WHEN bool_or(l.book_qty IS NULL) THEN 'STOCK_RECORD_EXCEPTION_NO_QUANTITY'
        WHEN bool_or(l.book_qty<0) THEN 'STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY'
        WHEN bool_or(l.semi) THEN 'INTERNAL_SEMI_ROUTE'
        WHEN bool_or(l.unit_match AND l.book_qty<l.planned_rm_qty) THEN 'RECORDED_QUANTITY_BELOW_REQUIREMENT'
        WHEN bool_or(l.unit_match AND g.gross_qty>l.book_qty) THEN 'COMPETING_DEMAND'
        WHEN bool_or(l.allocation_approx OR l.has_unassigned_issues OR NOT l.unit_match OR l.issued_rm_qty>0) THEN 'ISSUE_OR_UNIT_DISCREPANCY'
        ELSE 'NO_GROSS_DEFICIT_OBSERVED' END cause,
   count(DISTINCT (l.product_id,l.batch_number)) FILTER(WHERE l.unit_match AND l.book_qty IS NOT NULL AND l.book_qty<l.planned_rm_qty AND NOT l.semi) below_batches,
   max(g.gross_qty) gross_qty
  FROM periodic_private.rm_priority_lines() l LEFT JOIN gross g ON g.rm_stock_item_id=l.rm_stock_item_id AND g.rm_uom=l.rm_uom GROUP BY l.rm_stock_item_id),
 ranked AS (SELECT it.*,row_number() OVER(ORDER BY (cause LIKE 'STOCK_RECORD_EXCEPTION%') DESC,batches DESC,name) rank FROM it WHERE cause<>'NO_GROSS_DEFICIT_OBSERVED')
 SELECT coalesce(jsonb_agg(jsonb_build_object('rank',rank,'rm_stock_item_id',rm_stock_item_id,'name',name,'uom',uom,'cause',cause,'batches',batches,'book_quantity',book_qty,
    'planned_quantity_total',planned_qty,'gross_start_quantity',gross_qty) ORDER BY rank) FILTER(WHERE p_complete OR rank<=12),'[]'),
  (SELECT coalesce(jsonb_agg(jsonb_build_object('cause',cause,'items',n,'batches_with_item',b) ORDER BY b DESC),'[]') FROM (SELECT cause,count(*) n,sum(batches) b FROM ranked GROUP BY cause) z)
  INTO items,summ FROM ranked;
 RETURN jsonb_build_object('contract','RM_MATERIAL_PRIORITY_V1','basis','NOT_INITIATED_MANDATORY_STOCK_REQUIRED_RM_RECORDED_BOOK_STOCK','population','NOT_INITIATED',
   'state',CASE WHEN derived=canon THEN 'ESTABLISHED' ELSE 'NOT_RECONCILED' END,
   'reconciliation',jsonb_build_object('stock_record_exception_batches_derived',derived,'stock_record_exception_batches_in_evidence',canon,'reconciles',derived=canon),
   'batches_assessed',nb,'items',CASE WHEN derived=canon THEN items ELSE '[]'::jsonb END,'cause_summary',CASE WHEN derived=canon THEN summ ELSE '[]'::jsonb END,'items_complete',p_complete,
   'packing_material',jsonb_build_object('state','NOT_ESTABLISHED','reason','The canonical packing-material evidence is assessed per batch; no per-item packing requirement source is available, so no packing priority is claimed.'),
   'limitation','Recorded book stock only: not a physical count, not an allocation, and not a statement that work has stopped.');
EXCEPTION WHEN undefined_table OR undefined_column OR undefined_function THEN
 RETURN jsonb_build_object('contract','RM_MATERIAL_PRIORITY_V1','state','NOT_ESTABLISHED','reason','SOURCE_NOT_AVAILABLE','items','[]'::jsonb);
END $p$;

-- ---------------------------------------------------------------------------------------------------------------------------------------------
-- WP-03: the financial significance of raw sales rows that do not reach the mapped sales (no unique SKU or godown alias).
CREATE OR REPLACE FUNCTION periodic_private.sales_raw_unmapped(f date,t date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $s$
DECLARE r jsonb;
BEGIN
 WITH sk AS MATERIALIZED (SELECT public.normalize_key(sa.alias_text) k,count(*) n FROM public.sku_aliases sa JOIN public.product_skus p ON p.id=sa.sku_id GROUP BY 1),
 gd AS MATERIALIZED (SELECT public.normalize_key(ga.alias_text) k,count(*) n FROM public.godown_aliases ga JOIN public.godowns g ON g.id=ga.godown_id GROUP BY 1),
 x AS (SELECT s.tally_item_name,s.billed_amount_value amt,
   CASE WHEN coalesce(sk.n,0)=0 THEN 'SKU_ALIAS_MISSING' WHEN sk.n>1 THEN 'SKU_ALIAS_AMBIGUOUS' WHEN coalesce(gd.n,0)=0 THEN 'GODOWN_ALIAS_MISSING' WHEN gd.n>1 THEN 'GODOWN_ALIAS_AMBIGUOUS' END cause
  FROM public.tally_sales_vreg_snapshot s LEFT JOIN sk ON sk.k=public.normalize_key(s.tally_item_name) LEFT JOIN gd ON gd.k=public.normalize_key(s.godown_label)
  WHERE s.voucher_date BETWEEN f AND t)
 SELECT jsonb_build_object('contract','SALES_RAW_UNMAPPED_V1','from',f,'to',t,'raw_rows',count(*),'raw_value',sum(amt),
   'unmapped_rows',count(*) FILTER(WHERE cause IS NOT NULL),'unmapped_value',coalesce(sum(amt) FILTER(WHERE cause IS NOT NULL),0),
   'unmapped_value_share_pct',CASE WHEN sum(amt)<>0 THEN round(100*coalesce(sum(amt) FILTER(WHERE cause IS NOT NULL),0)/sum(amt),2) END,
   'causes',(SELECT coalesce(jsonb_agg(jsonb_build_object('cause',cause,'rows',n,'value',v,'items',i) ORDER BY v DESC),'[]') FROM (SELECT cause,count(*) n,sum(amt) v,count(DISTINCT tally_item_name) i FROM x WHERE cause IS NOT NULL GROUP BY cause) c),
   'top_items',(SELECT coalesce(jsonb_agg(jsonb_build_object('item',tally_item_name,'cause',cause,'rows',n,'value',v) ORDER BY v DESC),'[]') FROM
      (SELECT tally_item_name,cause,count(*) n,sum(amt) v FROM x WHERE cause IS NOT NULL GROUP BY 1,2 ORDER BY sum(amt) DESC LIMIT 8) y))
 INTO r FROM x;
 RETURN r;
EXCEPTION WHEN undefined_table OR undefined_column OR undefined_function THEN
 RETURN jsonb_build_object('contract','SALES_RAW_UNMAPPED_V1','state','NOT_ESTABLISHED','reason','SOURCE_NOT_AVAILABLE');
END $s$;

REVOKE ALL ON FUNCTION periodic_private.dept_valuation_candidates(bigint),periodic_private.dept_balance_evidence(text,bigint,text,bigint,date,timestamptz),
 periodic_private.dept_negative_bottled_diagnosis(bigint,text,bigint,date,timestamptz),periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb),
 periodic_private.rm_material_priority(boolean),periodic_private.rm_priority_lines(),periodic_private.sales_raw_unmapped(date,date) FROM PUBLIC,anon,authenticated,service_role;

-- ---------------------------------------------------------------------------------------------------------------------------------------------
-- Hook the new functions into the existing statement and section (single, exact replacements; the patch fails loudly if the text is not found once).
DO $patch$
DECLARE d text; n text;
BEGIN
 d:=pg_get_functiondef('periodic_private.departmental_statement(date,jsonb)'::regprocedure);
 n:=replace(d,' RETURN jsonb_build_object(''contract'',''DEPARTMENTAL_MANUFACTURING_STATEMENT_V1'',''period_end'',p_end,',' RETURN periodic_private.dept_valuation_overlay(p_end,cutoff_at,run_id,jsonb_build_object(''contract'',''DEPARTMENTAL_MANUFACTURING_STATEMENT_V1'',''period_end'',p_end,');
 IF n=d THEN RAISE EXCEPTION 'departmental_statement hook text not found'; END IF;
 -- close the extra parenthesis of the wrapped RETURN: the statement ends with "...ELSE '' END));\nEND"
 IF position(E' ELSE '''' END));\nEND' IN n)=0 THEN RAISE EXCEPTION 'departmental_statement tail text not found'; END IF;
 n:=replace(n,E' ELSE '''' END));\nEND',E' ELSE '''' END)));\nEND');
 EXECUTE n;
 d:=pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure);
 n:=replace(d,'''independent_material_evidence'',app_private.material_readiness_serving_v1(complete),','''independent_material_evidence'',app_private.material_readiness_serving_v1(complete),''rm_material_priority'',periodic_private.rm_material_priority(complete),');
 IF n=d THEN RAISE EXCEPTION 'section_v1 priority hook text not found'; END IF;
 d:=n;
 n:=replace(d,'''days_not_yet_available'',','''raw_unmapped'',periodic_private.sales_raw_unmapped(date_trunc(''month'',least(d,lat))::date,least(d,lat)),''days_not_yet_available'',');
 IF n=d THEN RAISE EXCEPTION 'section_v1 unmapped hook text not found'; END IF;
 EXECUTE n;
END $patch$;
