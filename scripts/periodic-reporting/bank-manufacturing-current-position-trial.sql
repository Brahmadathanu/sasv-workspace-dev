-- Custodian-only current-position trial acquisition. Single statement snapshot.
-- No as-of date argument: current operational sources cannot prove a historical cutoff.
-- Explicit draft run 160 used for the 17 Dec 2026 trial, never implicit latest.
-- Do not import output as approved evidence or use for a bank statement.
WITH p AS MATERIALIZED (
 SELECT statement_timestamp() observed_at,160::bigint rate_run_id,
 (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date observed_date
), material AS MATERIALIZED (
 SELECT product_id, min(product_base_uom) uom, min(rm_cost_per_base_unit) rate,
 count(*) n, bool_and(coalesce(rm_costing_status='READY' AND rm_blocking_line_count=0
   AND rm_unaccepted_review_rate_line_count=0 AND rm_cost_per_base_unit IS NOT NULL
   AND nullif(btrim(product_base_uom),'') IS NOT NULL,false))
   AND count(DISTINCT product_base_uom)=1 AND count(DISTINCT rm_cost_per_base_unit)=1 AS ready
 FROM costing.sku_material_cost_snapshot
 WHERE refresh_run_id=(SELECT rate_run_id FROM p) GROUP BY product_id
), bulk AS MATERIALIZED (
 SELECT product_id,min(base_uom) uom,min(per_base) rate,
 count(*)=1 AND bool_and(per_base IS NOT NULL) AS ready
 FROM app_private.ei_production_bulk_rate((SELECT rate_run_id FROM p)) GROUP BY product_id
), bottled AS MATERIALIZED (
 SELECT product_id,sku_id,min(manufacturing_cop_per_sku) rate,
 count(*)=1 AND bool_and(coalesce(manufacturing_cop_status='READY' AND manufacturing_cop_per_sku IS NOT NULL,false)) AS ready
 FROM costing.sku_internal_loaded_cost_snapshot WHERE refresh_run_id=(SELECT rate_run_id FROM p) GROUP BY 1,2
), rates AS (
 SELECT 'WIP' stage,product_id,NULL::bigint sku_id,uom,rate FROM material WHERE ready
 UNION ALL SELECT 'FG_BULK',b.product_id,NULL::bigint,b.uom,b.rate
 FROM bulk b JOIN material m USING(product_id) WHERE b.ready AND m.ready AND b.uom=m.uom
 UNION ALL SELECT 'BOTTLED',product_id,sku_id,'PACK',rate FROM bottled WHERE ready
),
pipeline AS MATERIALIZED (
 SELECT a.*,i.bmr_id exact_bmr_id,coalesce(i.matches,0) identity_matches,
 count(*) OVER(PARTITION BY a.product_id,a.batch_number) key_count
 FROM public.v_batch_canonical_in_process_keyed a
 LEFT JOIN app_private.ei_production_bmr_identity i ON i.product_id=a.product_id AND i.bn=a.batch_number
 WHERE a.state_sources && ARRAY['wip','fg_bulk','bottled']::text[]
), bulk_ledger AS MATERIALIZED (
 SELECT product_id::bigint,batch_number,sum(qty_base) signed_balance,
 CASE WHEN abs(sum(qty_base))<0.005 THEN 0::numeric ELSE round(sum(qty_base),3) END displayed_balance,
 count(*) FILTER(WHERE qty_base IS NULL) missing_qty_lines,
 count(*) FILTER(WHERE movement_date>(SELECT observed_at FROM p) OR created_at>(SELECT observed_at FROM p)
   OR movement_date IS NULL OR created_at IS NULL) time_exception_lines
 FROM public.fg_bulk_stock_ledger GROUP BY 1,2
), packed_ledger AS MATERIALIZED (
 SELECT ps.product_id,dl.batch_number,e.sku_id,ps.pack_size,ps.uom,
 sum(e.count::numeric*lkp.affects_bottled_stock) signed_packs,
 count(*) FILTER(WHERE e.count IS NULL OR lkp.affects_bottled_stock IS NULL) missing_qty_lines,
 count(*) FILTER(WHERE dl.log_date>(SELECT observed_date FROM p) OR pe.created_at>(SELECT observed_at FROM p)
 OR dl.log_date IS NULL OR pe.created_at IS NULL) time_exception_lines
 FROM public.packaging_events pe JOIN public.event_skus e ON e.packaging_event_id=pe.id
 JOIN public.daily_work_log dl ON dl.id=pe.work_log_id JOIN public.product_skus ps ON ps.id=e.sku_id
 JOIN public.event_type_lkp lkp ON lkp.code=pe.event_type::text AND lkp.is_packaging
 GROUP BY 1,2,3,4,5
), packed_totals AS (
 SELECT product_id,batch_number,sum(signed_packs) FILTER(WHERE signed_packs>0) positive_packs
 FROM packed_ledger GROUP BY 1,2
), issue_counts AS (
 SELECT i.product_id,i.bmr_id,count(*) FILTER(WHERE i.issue_type='RM' AND i.allocation_approx=false) exact_rm_issue_lines
 FROM public.v_rm_pm_issues_clean i
 JOIN (SELECT DISTINCT product_id,exact_bmr_id FROM pipeline WHERE 'wip'=ANY(state_sources)) a
 ON a.product_id=i.product_id AND a.exact_bmr_id=i.bmr_id GROUP BY 1,2
), rows AS (
 SELECT 'WIP' stage,a.product_id,a.product_name,a.batch_number,a.exact_bmr_id bmr_id,NULL::bigint sku_id,
 a.primary_state,a.state_sources,a.identity_matches,a.key_count,
 a.expected_output_base_qty full_batch_reference_qty,NULL::numeric observed_remaining_qty,
 a.base_uom_code quantity_uom,NULL::numeric pack_size,NULL::text pack_uom,
 r.rate draft_reference_rate,
 coalesce(ic.exact_rm_issue_lines,0) recorded_exact_rm_issue_lines,
 CASE WHEN a.identity_matches<>1 OR a.key_count<>1 THEN 'BATCH_IDENTITY_REVIEW'
      WHEN cardinality(a.state_sources)<>1 THEN 'RESIDUAL_STAGE_ALLOCATION_REQUIRED'
      ELSE 'FULL_BATCH_REFERENCE_ONLY' END quantity_evidence,
 'PENDING_RM_DECLARATION_AND_RECONCILIATION_REQUIRED' material_evidence,
 a.transferred_out_base_qty transfer_history_base_qty,
 'UNRECONCILED_AT_CUTOFF' transfer_evidence
 FROM pipeline a LEFT JOIN rates r ON r.stage='WIP' AND r.product_id=a.product_id AND r.uom=a.base_uom_code
 LEFT JOIN issue_counts ic ON ic.product_id=a.product_id AND ic.bmr_id=a.exact_bmr_id
 WHERE 'wip'=ANY(a.state_sources)
 UNION ALL
 SELECT 'FG_BULK',a.product_id,a.product_name,a.batch_number,a.exact_bmr_id,NULL::bigint,
 a.primary_state,a.state_sources,a.identity_matches,a.key_count,
 NULL::numeric,b.signed_balance,a.base_uom_code,NULL::numeric,NULL::text,r.rate,NULL::bigint,
 CASE WHEN a.identity_matches<>1 OR a.key_count<>1 THEN 'BATCH_IDENTITY_REVIEW'
      WHEN b.signed_balance IS NULL OR b.signed_balance<=0 OR b.missing_qty_lines<>0 OR b.time_exception_lines<>0
        OR b.displayed_balance IS DISTINCT FROM a.fg_bulk_on_hand_base_qty THEN 'BULK_LEDGER_REVIEW'
      ELSE 'CURRENT_LEDGER_MATCH_ONLY' END,
 'NOT_APPLICABLE',a.transferred_out_base_qty,'UNRECONCILED_AT_CUTOFF'
 FROM pipeline a LEFT JOIN bulk_ledger b USING(product_id,batch_number)
 LEFT JOIN rates r ON r.stage='FG_BULK' AND r.product_id=a.product_id AND r.uom=a.base_uom_code
 WHERE 'fg_bulk'=ANY(a.state_sources)
 UNION ALL
 SELECT 'BOTTLED',b.product_id,a.product_name,b.batch_number,a.exact_bmr_id,b.sku_id,
 a.primary_state,a.state_sources,coalesce(a.identity_matches,0),coalesce(a.key_count,0),
 NULL::numeric,b.signed_packs,'PACK',b.pack_size,b.uom,
 CASE WHEN s.pack_size=b.pack_size AND s.pack_uom=b.uom THEN r.rate END,NULL::bigint,
 CASE WHEN a.product_id IS NULL OR a.identity_matches<>1 OR a.key_count<>1 THEN 'BATCH_IDENTITY_REVIEW'
      WHEN b.missing_qty_lines<>0 OR b.time_exception_lines<>0 OR NOT ('bottled'=ANY(a.state_sources))
        OR t.positive_packs IS DISTINCT FROM a.bottled_on_hand_units THEN 'PACKED_LEDGER_REVIEW'
      ELSE 'CURRENT_LEDGER_MATCH_ONLY' END,
 'NOT_APPLICABLE',a.transferred_out_base_qty,'UNRECONCILED_AT_CUTOFF'
 FROM packed_ledger b LEFT JOIN pipeline a USING(product_id,batch_number)
 LEFT JOIN packed_totals t USING(product_id,batch_number)
 LEFT JOIN rates r ON r.stage='BOTTLED' AND r.product_id=b.product_id AND r.sku_id=b.sku_id
 LEFT JOIN costing.sku_internal_loaded_cost_snapshot s ON s.refresh_run_id=(SELECT rate_run_id FROM p)
  AND s.product_id=b.product_id AND s.sku_id=b.sku_id
 WHERE b.signed_packs>0
), stats AS (
 SELECT stage,count(*) component_rows,count(*) FILTER(WHERE identity_matches=1 AND key_count=1) exact_identity_rows,
 count(*) FILTER(WHERE draft_reference_rate IS NOT NULL) reference_rate_rows,
 count(*) FILTER(WHERE quantity_evidence='CURRENT_LEDGER_MATCH_ONLY') current_ledger_matched_rows,
 count(*) FILTER(WHERE quantity_evidence='RESIDUAL_STAGE_ALLOCATION_REQUIRED') residual_allocation_rows,
 count(*) FILTER(WHERE quantity_evidence='FULL_BATCH_REFERENCE_ONLY') full_batch_reference_rows
 FROM rows GROUP BY stage
), transfer AS (
 SELECT count(*) groups,count(*) FILTER(WHERE is_exact_breakdown_match IS TRUE) exact_groups,
 count(*) FILTER(WHERE exists_in_tally AND NOT exists_in_log) tally_only,
 count(*) FILTER(WHERE exists_in_log AND NOT exists_in_tally) log_only
 FROM public.v_fg_transfer_reconciliation t CROSS JOIN p
 WHERE t.transfer_date BETWEEN date_trunc('month',p.observed_date)::date AND p.observed_date
)
SELECT jsonb_build_object('contract','MANUFACTURING_CURRENT_POSITION_TRIAL_V1',
 'observed_at',p.observed_at,'observed_date',p.observed_date,'rate_run_id',p.rate_run_id,
 'scope','CURRENT_OBSERVATION_NOT_CLOSING_POSITION','bank_issue_allowed',false,'bank_total',NULL,
 'run',(SELECT to_jsonb(x) FROM (SELECT r.valuation_date,r.overall_status,s.approved_run_id,
  coalesce(s.approved_run_id=r.id,false) AS designation_matches FROM costing.costing_refresh_run r
  LEFT JOIN costing.v_costing_period_run_status s USING(period_start) WHERE r.id=p.rate_run_id) x),
 'summary',(SELECT jsonb_agg(to_jsonb(s) ORDER BY stage) FROM stats s),
 'negative_bulk_keys',(SELECT count(*) FROM bulk_ledger WHERE displayed_balance<0),
 'negative_packed_sku_batch_keys',(SELECT count(*) FROM packed_ledger WHERE signed_packs<0),
 'positive_bulk_keys_outside_pipeline',(SELECT count(*) FROM bulk_ledger b WHERE b.displayed_balance>0
  AND NOT EXISTS(SELECT 1 FROM pipeline a WHERE a.product_id=b.product_id AND a.batch_number=b.batch_number AND 'fg_bulk'=ANY(a.state_sources))),
 'transfer_mtd',(SELECT to_jsonb(t) FROM transfer t),
 'negative_packed_evidence',(SELECT coalesce(jsonb_agg(jsonb_build_object('product_id',b.product_id,'batch_number',b.batch_number,
   'sku_id',b.sku_id,'signed_packs',b.signed_packs,'active_pipeline_key',
   EXISTS(SELECT 1 FROM pipeline a WHERE a.product_id=b.product_id AND a.batch_number=b.batch_number))
   ORDER BY b.product_id,b.batch_number,b.sku_id),'[]') FROM packed_ledger b WHERE b.signed_packs<0),
 'transfer_exceptions',(SELECT coalesce(jsonb_agg(jsonb_build_object('transfer_date',t.transfer_date,'product_id',t.product_id,
   'batch_number',t.batch_code,'recon_status',t.recon_status,'exists_in_tally',t.exists_in_tally,'exists_in_log',t.exists_in_log)
   ORDER BY t.transfer_date,t.product_id,t.batch_code),'[]') FROM public.v_fg_transfer_reconciliation t
   WHERE t.transfer_date BETWEEN date_trunc('month',p.observed_date)::date AND p.observed_date
    AND t.is_exact_breakdown_match IS DISTINCT FROM true),
 'rows',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY stage,product_id,batch_number,sku_id),'[]') FROM rows r),
 'rows_sha256',(SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) ORDER BY stage,product_id,batch_number,sku_id),'[]')::text,'UTF8')),'hex') FROM rows r)
) AS trial FROM p;
