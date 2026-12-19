-- Issue 641 final acceptance errata: (1) the quantity unit of a bulk line comes from the canonical product base UOM, independent of any rate; a provisional bulk
-- rate is used only when its unit equals that base unit; (2) a provisional bottled rate additionally requires the costing pack size and UOM to equal the SKU master's.
-- Bank gate, approvals and legacy keys unchanged.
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
 SELECT s.product_id,s.sku_id,min(s.manufacturing_cop_per_sku) rate,count(*) n,min(s.manufacturing_cop_status) st,min(s.allocation_resolution_status) alloc,
  count(*) FILTER(WHERE EXISTS(SELECT 1 FROM public.product_skus ps WHERE ps.id=s.sku_id AND ps.pack_size=s.pack_size AND lower(btrim(ps.uom))=lower(btrim(s.pack_uom)))) pack_ok
 FROM costing.sku_internal_loaded_cost_snapshot s WHERE s.refresh_run_id=p_run GROUP BY 1,2
), btl AS (
 SELECT 'BOTTLED'::text stage,k.product_id,k.sku_id,'PACK'::text uom,k.rate,
  CASE WHEN EXISTS(SELECT 1 FROM est e WHERE e.stage='BOTTLED' AND e.product_id=k.product_id AND e.sku_id=k.sku_id) THEN 'ESTABLISHED'
       WHEN k.n=1 AND k.pack_ok=1 AND k.st='REVIEW_REQUIRED' AND k.alloc='READY' AND k.rate IS NOT NULL
         AND coalesce(rr.missing+rr.internal_review+rr.blocked+rr.unknown_warning,0)=0 AND coalesce(pp.missing+pp.blocked+pp.unknown_warning,0)=0
         AND coalesce(rr.stale+rr.fallback+rr.manual+pp.stale+pp.fallback+pp.manual,0)>0 THEN 'PROVISIONAL'
       ELSE 'UNAVAILABLE' END valuation_class,
  CASE WHEN EXISTS(SELECT 1 FROM est e WHERE e.stage='BOTTLED' AND e.product_id=k.product_id AND e.sku_id=k.sku_id) THEN NULL
       WHEN k.n<>1 THEN 'SKU_COST_SNAPSHOT_NOT_UNIQUE'
       WHEN k.st='BLOCKED' THEN 'SKU_COST_BLOCKED'
       WHEN k.pack_ok<>1 THEN 'SKU_PACK_SIZE_OR_UOM_MISMATCH'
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
CREATE OR REPLACE FUNCTION periodic_private.dept_valuation_overlay(p_end date,p_cutoff timestamptz,p_run bigint,j jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $o$
DECLARE out_rows jsonb; st text; stg jsonb:=j->'stage_status'; ss jsonb; est_t numeric; prv_t numeric; n_est int; n_prv int; n_un int; tot_est numeric:=0; tot_prv numeric:=0;
 tot_un int:=0; excl int:=0; unavailable_stage boolean:=false; classes jsonb:='{}'; notes jsonb:=j->'stage_notes'; nk jsonb; i int; blocked_total boolean:=false; cand jsonb:='[]'; baseuom jsonb:='{}';
BEGIN
 SELECT coalesce(jsonb_object_agg(id::text,uom_base),'{}') INTO baseuom FROM public.products WHERE nullif(btrim(uom_base),'') IS NOT NULL;
 IF p_run IS NOT NULL THEN SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]') INTO cand FROM periodic_private.dept_valuation_candidates(p_run) c; END IF;
 SELECT coalesce(jsonb_agg(
   CASE WHEN x->>'stage'='FG_BULK' AND x->>'uom' IS NULL AND x->>'quantity' IS NOT NULL AND baseuom ? (x->>'product_id') AND x->>'unvalued_reason'='NO_RATE_FOR_PRODUCT_AT_CUTOFF'
          AND NOT (c.valuation_class='PROVISIONAL' AND lower(btrim(c.uom))=lower(btrim(baseuom->>(x->>'product_id')))) THEN
        x||jsonb_build_object('uom',baseuom->>(x->>'product_id'),'uom_source','PRODUCT_BASE_UOM','valuation_class','UNAVAILABLE',
          'valuation_reason',CASE WHEN c.valuation_class='PROVISIONAL' THEN 'UOM_INCONSISTENT' ELSE coalesce(c.reason,'NO_COSTING_SNAPSHOT_FOR_PRODUCT') END,'provenance',c.provenance)
        WHEN x->>'stage'='WIP' THEN x||jsonb_build_object('valuation_class','STANDARD_COST_ESTIMATE','valuation_reason',x->>'unvalued_reason')
        WHEN x->>'value_exact' IS NOT NULL THEN x||jsonb_build_object('valuation_class','ESTABLISHED','valuation_reason',NULL::text)
        WHEN x->>'unvalued_reason'='RECORDED_AND_BUSINESS_DATE_BALANCE_DIFFER' THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason','HISTORICAL_BALANCE_DISCREPANCY',
          'balance_evidence',periodic_private.dept_balance_evidence(x->>'stage',(x->>'product_id')::bigint,x->>'batch_number',(x->>'sku_id')::bigint,p_end,p_cutoff))
        WHEN x->>'unvalued_reason'='BATCH_IDENTITY_NOT_ESTABLISHED' THEN x||jsonb_build_object('valuation_class','UNAVAILABLE','valuation_reason','BATCH_IDENTITY_NOT_ESTABLISHED')
        WHEN c.valuation_class='PROVISIONAL' AND x->>'quantity' IS NOT NULL THEN x||jsonb_build_object('valuation_class','PROVISIONAL','valuation_reason','PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS',
          'unvalued_reason','PROVISIONAL_RATE_WITH_REVIEWED_WARNINGS','uom',CASE WHEN x->>'stage'='FG_BULK' THEN coalesce(baseuom->>(x->>'product_id'),c.uom) ELSE x->>'uom' END,'uom_source',CASE WHEN x->>'stage'<>'FG_BULK' THEN 'PACK' WHEN baseuom ? (x->>'product_id') THEN 'PRODUCT_BASE_UOM' ELSE 'RATE_UOM' END,'rate',c.rate,'rate_basis',(SELECT j->'valuation'->>'basis')||':'||p_run||':PROVISIONAL',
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
REVOKE ALL ON FUNCTION periodic_private.dept_valuation_candidates(bigint),periodic_private.dept_valuation_overlay(date,timestamptz,bigint,jsonb) FROM PUBLIC,anon,authenticated,service_role;
