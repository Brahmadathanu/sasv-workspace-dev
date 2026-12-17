-- Exact live preimages on 17 December 2026. No auto-apply.
DO $preimage$ BEGIN
 IF md5(pg_get_functiondef('public.ei_periodic_generate_v1(text,date)'::regprocedure)) <> '117ef2e8a90f83909c90b328d196ff46' THEN RAISE EXCEPTION 'Reporting preimage drift: ei_periodic_generate_v1(text,date)'; END IF;
 IF md5(pg_get_functiondef('public.ei_periodic_report_document_v1(text,date)'::regprocedure)) <> '620ea97cfb6faebd664dff66edf0e052' THEN RAISE EXCEPTION 'Reporting preimage drift: ei_periodic_report_document_v1(text,date)'; END IF;
 IF md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure)) <> '5b780f0baa5ff6092fa0bf8ffc44f78d' THEN RAISE EXCEPTION 'Reporting preimage drift: periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'; END IF;
END $preimage$;
-- PREPARED ONLY: do not apply to production. This candidate consumes server-built,
-- reconciled private closing evidence, never client JSON. The close acquisition,
-- authenticated Finance approval binding, and canonical report RPC integration
-- remain independent gates. No grants to end users, no automatic migration.
CREATE FUNCTION periodic_private.evaluate_bank_manufacturing_close_candidate(
  close_evidence jsonb, requested_stages jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog
AS $bank_wip_core$
WITH
allowed(stage,ord) AS (VALUES ('WIP',1),('FG_BULK',2),('BOTTLED',3)),
input AS (
 SELECT $1::jsonb AS evidence,coalesce($2::jsonb,'["WIP","FG_BULK","BOTTLED"]'::jsonb) AS selection
),
ctx AS (
 SELECT i.*,
  (evidence->>'period_end')::date AS period_end,
  (evidence->>'cutoff')::timestamptz AS cutoff,
  (evidence->>'rate_run_id')::bigint AS rate_run_id,
  evidence->>'source_revision' AS source_revision,
  evidence->>'finance_approval' AS finance_approval,
  (evidence->>'rate_run_approved')::boolean IS TRUE AS rate_run_approved,
  (evidence->>'shared_reconciled')::boolean IS TRUE AS shared_reconciled
 FROM input i
),
selection_check AS (
 SELECT c.*,
  jsonb_typeof(selection)='array'
  AND jsonb_array_length(CASE WHEN jsonb_typeof(selection)='array' THEN selection ELSE '[]'::jsonb END)>0
  AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(selection)='array' THEN selection ELSE '[]'::jsonb END) x(v)
    WHERE NOT EXISTS(SELECT 1 FROM allowed a WHERE to_jsonb(a.stage)=x.v)
  ) AS selection_valid
 FROM ctx c
),
scope AS (
 SELECT c.*,
  CASE WHEN selection_valid THEN ARRAY(SELECT a.stage FROM allowed a WHERE selection @> jsonb_build_array(a.stage) ORDER BY ord) END AS selected_stages
 FROM selection_check c
),
manifest AS (
 SELECT m.* FROM scope s CROSS JOIN LATERAL jsonb_to_recordset(
  CASE WHEN jsonb_typeof(s.evidence->'stage_manifest')='array' THEN s.evidence->'stage_manifest' ELSE '[]'::jsonb END
 ) m(stage text,expected_rows integer,coverage_reconciled boolean)
),
components AS (
 SELECT r.* FROM scope s CROSS JOIN LATERAL jsonb_to_recordset(
  CASE WHEN jsonb_typeof(s.evidence->'components')='array' THEN s.evidence->'components' ELSE '[]'::jsonb END
 ) r(component_key text,stage text,substage text,product_id bigint,bmr_id bigint,batch_number text,sku_id bigint,
     quantity numeric,uom text,rate numeric,rate_uom text,rate_basis text,rate_run_id bigint,pending_rm_value numeric,
     quantity_verified boolean,rate_verified boolean,material_evidence_verified boolean,transfer_excluded boolean,
     zero_rate_authorized boolean)
),
checked AS (
 SELECT r.*,
  coalesce(
   nullif(btrim(component_key),'') IS NOT NULL AND product_id>0 AND bmr_id>0
   AND nullif(btrim(batch_number),'') IS NOT NULL AND quantity>0
   AND nullif(btrim(uom),'') IS NOT NULL AND uom=rate_uom
   AND rate>=0 AND (rate>0 OR zero_rate_authorized IS TRUE)
   AND r.rate_run_id=s.rate_run_id
   AND quantity_verified IS TRUE AND rate_verified IS TRUE AND transfer_excluded IS TRUE
   AND CASE
     WHEN stage='WIP' THEN sku_id IS NULL AND rate_basis='APPROVED_STANDARD_RM'
          AND material_evidence_verified IS TRUE
          AND ((substage='RM_COMPLETE' AND pending_rm_value=0)
            OR (substage='RM_PENDING' AND pending_rm_value>0 AND pending_rm_value<=quantity*rate))
     WHEN stage='FG_BULK' THEN sku_id IS NULL AND substage='BULK'
          AND rate_basis='APPROVED_BULK_MANUFACTURING_COST' AND pending_rm_value IS NULL
     WHEN stage='BOTTLED' THEN sku_id>0 AND substage='PACKED'
          AND uom='PACK' AND rate_basis='APPROVED_SKU_MANUFACTURING_COP' AND pending_rm_value IS NULL
     ELSE false END,false
  ) AS row_qualified,
  CASE WHEN stage='WIP' THEN quantity*rate-pending_rm_value ELSE quantity*rate END AS value_exact
 FROM components r CROSS JOIN scope s
),
stage_checks AS (
 SELECT a.stage,a.ord,
   (SELECT count(*) FROM checked r WHERE r.stage=a.stage) AS actual_rows,
   (SELECT count(*) FROM checked r WHERE r.stage=a.stage AND NOT r.row_qualified) AS invalid_rows,
   (SELECT count(*) FROM manifest m WHERE m.stage=a.stage) AS manifest_rows,
   coalesce((SELECT bool_and(m.coverage_reconciled IS TRUE AND m.expected_rows>=0
        AND m.expected_rows=(SELECT count(*) FROM checked r WHERE r.stage=a.stage)) FROM manifest m WHERE m.stage=a.stage),false) AS coverage_ok,
   coalesce((SELECT sum(r.value_exact) FROM checked r WHERE r.stage=a.stage AND r.row_qualified),0::numeric) AS exact_subtotal
 FROM allowed a
),
gate AS (
 SELECT s.*,
  coalesce(selection_valid,false)
  AND period_end=(date_trunc('month',period_end)+interval '1 month - 1 day')::date
  AND cutoff=((period_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
  AND rate_run_id>0 AND nullif(btrim(source_revision),'') IS NOT NULL AND nullif(btrim(finance_approval),'') IS NOT NULL
  AND rate_run_approved AND shared_reconciled
  AND jsonb_typeof(evidence->'approved_stages')='array'
  AND NOT EXISTS(SELECT 1 FROM unnest(selected_stages) a(stage) WHERE NOT coalesce(evidence->'approved_stages' @> jsonb_build_array(a.stage),false))
  AND NOT EXISTS(SELECT 1 FROM checked r WHERE r.stage IS NULL OR NOT EXISTS(SELECT 1 FROM allowed a WHERE a.stage=r.stage))
  AND NOT EXISTS(SELECT 1 FROM manifest m WHERE m.stage IS NULL OR NOT EXISTS(SELECT 1 FROM allowed a WHERE a.stage=m.stage))
  AND NOT EXISTS(SELECT 1 FROM components GROUP BY component_key HAVING count(*)>1 OR component_key IS NULL OR btrim(component_key)='')
  AND NOT EXISTS(SELECT 1 FROM components GROUP BY product_id,bmr_id,stage,sku_id HAVING count(*)>1)
  AND NOT EXISTS(SELECT 1 FROM stage_checks a WHERE a.stage=ANY(selected_stages) AND (a.manifest_rows<>1 OR NOT a.coverage_ok OR a.invalid_rows>0))
  AS qualified
 FROM scope s
)
SELECT jsonb_build_object(
 'selection_valid',coalesce(g.selection_valid,false),
 'selected_stages',to_jsonb(g.selected_stages),
 'excluded_stages',CASE WHEN g.selection_valid THEN to_jsonb(ARRAY(SELECT a.stage FROM allowed a WHERE NOT a.stage=ANY(g.selected_stages) ORDER BY ord)) END,
 'period_end',g.period_end,'cutoff',g.cutoff,'source_revision',g.source_revision,'rate_run_id',g.rate_run_id,
 'qualified',coalesce(g.qualified,false),'bank_issue_allowed',coalesce(g.qualified,false),
 'scope_label',CASE WHEN NOT g.selection_valid THEN NULL WHEN cardinality(g.selected_stages)=3 THEN 'COMPLETE_MANUFACTURING_INVENTORY' ELSE 'SELECTED_MANUFACTURING_STAGES_ONLY' END,
 'rows',CASE WHEN g.qualified THEN coalesce((SELECT jsonb_agg(jsonb_build_object('component_key',r.component_key,'stage',r.stage,'substage',r.substage,'product_id',r.product_id,'bmr_id',r.bmr_id,'batch_number',r.batch_number,'sku_id',r.sku_id,'quantity',r.quantity,'uom',r.uom,'rate',r.rate,'rate_basis',r.rate_basis,'pending_rm_value',r.pending_rm_value,'value_exact',r.value_exact) ORDER BY r.stage,r.product_id,r.bmr_id,r.sku_id,r.component_key) FROM checked r WHERE r.stage=ANY(g.selected_stages)),'[]'::jsonb) END,
 'stage_totals',CASE WHEN g.qualified THEN (SELECT jsonb_object_agg(a.stage,a.exact_subtotal ORDER BY a.ord) FROM stage_checks a WHERE a.stage=ANY(g.selected_stages)) END,
 'bank_total_exact',CASE WHEN g.qualified THEN (SELECT sum(a.exact_subtotal) FROM stage_checks a WHERE a.stage=ANY(g.selected_stages)) END,
 'bank_total',CASE WHEN g.qualified THEN (SELECT round(sum(a.exact_subtotal),2) FROM stage_checks a WHERE a.stage=ANY(g.selected_stages)) END
) AS result
FROM gate g;
$bank_wip_core$;
REVOKE ALL ON FUNCTION periodic_private.evaluate_bank_manufacturing_close_candidate(jsonb,jsonb) FROM PUBLIC, anon, authenticated, service_role;

-- PREPARED ONLY. Apply after isolated PG16/17 integration acceptance, not to production now.
-- Existing canonical close table. No additional close table and no public write endpoint.
SET LOCAL lock_timeout='5s';
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM periodic_private.wip_close) THEN
   RAISE EXCEPTION 'Existing close data requires explicit migration review';
 END IF;
END $guard$;
ALTER TABLE periodic_private.wip_close
 ADD COLUMN bank_meta jsonb,
 ADD COLUMN bank_approved_at timestamptz,
 ADD COLUMN bank_approver_reference text,
 ADD COLUMN bank_approved_digest text;
ALTER TABLE periodic_private.wip_close DROP CONSTRAINT wip_close_inputs_check;
ALTER TABLE periodic_private.wip_close ADD CONSTRAINT wip_close_inputs_check
 CHECK (jsonb_typeof(inputs)='array' AND (bank_meta IS NOT NULL OR jsonb_array_length(inputs)>0));
ALTER TABLE periodic_private.wip_close ADD CONSTRAINT bank_close_approval_binding CHECK (
 (finance_approval IS NULL AND bank_approved_at IS NULL AND bank_approver_reference IS NULL AND bank_approved_digest IS NULL)
 OR (bank_meta IS NOT NULL AND finance_approval IS NOT NULL AND bank_approved_at IS NOT NULL
 AND nullif(btrim(bank_approver_reference),'') IS NOT NULL AND nullif(btrim(bank_approved_digest),'') IS NOT NULL)
);
REVOKE ALL ON periodic_private.wip_close FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION periodic_private.bank_close_digest(w periodic_private.wip_close)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(w.period_end,
   extract(epoch FROM w.cutoff),w.source_revision,w.inputs,w.expected,w.bank_meta)::text,'UTF8')),'hex')
$$;
CREATE FUNCTION periodic_private.bank_close_rate_approved(p_end date,p_run bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM costing.v_costing_period_run_status s
    JOIN costing.costing_refresh_run r ON r.id=s.approved_run_id
      AND r.period_start=s.period_start AND r.valuation_date=p_end
      AND r.overall_status='SUCCESS' AND r.final_snapshot_status='SUCCESS'
    WHERE s.period_start=date_trunc('month',p_end)::date
      AND s.approved_run_id=p_run AND s.approved_at IS NOT NULL
      AND s.approved_run_valuation_date=p_end AND s.official_valuation_date=p_end)
$$;
CREATE FUNCTION periodic_private.bank_rate_candidates(p_run bigint)
RETURNS TABLE(stage text,product_id bigint,sku_id bigint,uom text,rate numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $rate_rows$
WITH material AS MATERIALIZED (
 SELECT product_id, min(product_base_uom) uom, min(rm_cost_per_base_unit) rate,
 count(*) n, bool_and(coalesce(rm_costing_status='READY' AND rm_blocking_line_count=0
   AND rm_unaccepted_review_rate_line_count=0 AND rm_cost_per_base_unit IS NOT NULL
   AND nullif(btrim(product_base_uom),'') IS NOT NULL,false))
   AND count(DISTINCT product_base_uom)=1 AND count(DISTINCT rm_cost_per_base_unit)=1 AS ready
 FROM costing.sku_material_cost_snapshot
 WHERE refresh_run_id=p_run GROUP BY product_id
), bulk AS MATERIALIZED (
 SELECT product_id,min(base_uom) uom,min(per_base) rate,
 count(*)=1 AND bool_and(per_base IS NOT NULL) AS ready
 FROM app_private.ei_production_bulk_rate(p_run) GROUP BY product_id
), bottled AS MATERIALIZED (
 SELECT product_id,sku_id,min(manufacturing_cop_per_sku) rate,
 count(*)=1 AND bool_and(coalesce(manufacturing_cop_status='READY' AND manufacturing_cop_per_sku IS NOT NULL,false)) AS ready
 FROM costing.sku_internal_loaded_cost_snapshot WHERE refresh_run_id=p_run GROUP BY 1,2
), rates AS (
 SELECT 'WIP' stage,product_id,NULL::bigint sku_id,uom,rate FROM material WHERE ready
 UNION ALL SELECT 'FG_BULK',b.product_id,NULL::bigint,b.uom,b.rate
 FROM bulk b JOIN material m USING(product_id) WHERE b.ready AND m.ready AND b.uom=m.uom
 UNION ALL SELECT 'BOTTLED',product_id,sku_id,'PACK',rate FROM bottled WHERE ready
)
SELECT r.stage,r.product_id,r.sku_id,r.uom,r.rate FROM rates r;
$rate_rows$;
CREATE FUNCTION periodic_private.bank_close_rates_match(p_inputs jsonb,p_run bigint)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $rates$
WITH rates AS MATERIALIZED (SELECT * FROM periodic_private.bank_rate_candidates(p_run))
SELECT NOT EXISTS(
 SELECT 1 FROM jsonb_to_recordset(p_inputs) x(stage text,product_id bigint,sku_id bigint,uom text,rate numeric)
 WHERE NOT EXISTS(SELECT 1 FROM rates r WHERE r.stage=x.stage AND r.product_id=x.product_id
   AND r.sku_id IS NOT DISTINCT FROM x.sku_id AND r.uom=x.uom AND r.rate=x.rate)
);
$rates$;

REVOKE ALL ON FUNCTION periodic_private.bank_rate_candidates(bigint),
periodic_private.bank_close_rates_match(jsonb,bigint) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION periodic_private.bank_close_evidence(w periodic_private.wip_close,p_approval text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('period_end',w.period_end,'cutoff',w.cutoff,'source_revision',w.source_revision,
 'rate_run_id',(w.bank_meta->>'rate_run_id')::bigint,'rate_run_approved',
 periodic_private.bank_close_rate_approved(w.period_end,(w.bank_meta->>'rate_run_id')::bigint),
 'shared_reconciled',coalesce((w.bank_meta->>'shared_reconciled')::boolean,false)
 AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['capture_reference','quantity_reconciliation_reference',
  'transfer_reconciliation_reference','pending_rm_reference','siddha_scope_reference','rate_reconciliation_reference']) k
  WHERE nullif(btrim(w.bank_meta->>k),'') IS NULL)
 AND (NOT (w.bank_meta ? 'raw_capture') OR (
 nullif(btrim(w.bank_meta->>'cutoff_bridge_reference'),'') IS NOT NULL
 AND w.bank_meta->>'raw_capture_sha256'=encode(sha256(convert_to((w.bank_meta->'raw_capture')::text,'UTF8')),'hex')
 AND w.bank_meta->>'capture_reference'=w.bank_meta->>'raw_capture_sha256')),
 'finance_approval',p_approval,'approved_stages',jsonb_build_array('WIP','FG_BULK','BOTTLED'),
 'stage_manifest',w.expected,'components',w.inputs)
$$;
-- Custodian staging only. Inputs are NOT a client/API import contract: a reviewed server
-- acquisition job must construct them from frozen evidence; human declarations need source references.
-- An uncertified draft can contain exceptions and is never rendered as a bank statement.
CREATE FUNCTION periodic_private.current_bank_observation(p_rate_period date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog
SET "TimeZone" TO 'Asia/Kolkata' AS $observation$
WITH p AS MATERIALIZED (
 SELECT statement_timestamp() observed_at,(SELECT latest_success_run_id FROM costing.v_costing_period_run_status
 WHERE period_start=p_rate_period) rate_run_id,
 (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::date observed_date
), rates AS MATERIALIZED (
 SELECT r.* FROM p CROSS JOIN LATERAL periodic_private.bank_rate_candidates(p.rate_run_id) r
), pipeline AS MATERIALIZED (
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
 'summary',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY stage),'[]') FROM stats s),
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

$observation$;
REVOKE ALL ON FUNCTION periodic_private.current_bank_observation(date) FROM PUBLIC,anon,authenticated,service_role;
-- Exactly one monthly raw observation in the existing close row. The observation is not
-- proof of cutoff: a reviewed bridge from exclusive cutoff to actual observation is required.
-- Custodian-only; no cron or public write endpoint.
CREATE FUNCTION periodic_private.bank_capture_window(p_end date,p_observed timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $window$
 SELECT coalesce(p_observed >= ((p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata')
 AND p_observed < ((p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata')+interval '15 minutes',false)
$window$;
REVOKE ALL ON FUNCTION periodic_private.bank_capture_window(date,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION periodic_private.capture_bank_month_end(p_end date)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp
SET "TimeZone" TO 'Asia/Kolkata' AS $capture$
DECLARE cutoff_at timestamptz; raw jsonb; digest text; manifest jsonb;
BEGIN
 IF p_end IS NULL OR NOT isfinite(p_end) OR p_end<date '2000-01-01'
 OR p_end<>(date_trunc('month',p_end)+interval '1 month - 1 day')::date THEN RAISE invalid_parameter_value; END IF;
 cutoff_at:=(p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata';
 IF NOT periodic_private.bank_capture_window(p_end,statement_timestamp()) THEN
   RAISE EXCEPTION 'Current observation outside month-end capture window' USING ERRCODE='55000';
 END IF;
 IF NOT pg_try_advisory_xact_lock(620636,p_end-date '2000-01-01') THEN
   RAISE EXCEPTION 'Close acquisition already in progress' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT 1 FROM periodic_private.wip_close WHERE period_end=p_end) THEN
   RAISE EXCEPTION 'Close evidence already exists' USING ERRCODE='55000';
 END IF;
 raw:=periodic_private.current_bank_observation(date_trunc('month',p_end)::date)
   ||jsonb_build_object('capture_completed_at',clock_timestamp());
 IF NOT periodic_private.bank_capture_window(p_end,clock_timestamp()) THEN
   RAISE EXCEPTION 'Capture did not complete inside month-end window' USING ERRCODE='55000';
 END IF;
 digest:=encode(sha256(convert_to(raw::text,'UTF8')),'hex');
 SELECT jsonb_agg(jsonb_build_object('stage',a.stage,'expected_rows',
  (SELECT count(*) FROM jsonb_array_elements(raw->'rows') x WHERE x->>'stage'=a.stage),
  'coverage_reconciled',false) ORDER BY a.ord)
 INTO manifest FROM (VALUES ('WIP',1),('FG_BULK',2),('BOTTLED',3)) a(stage,ord);
 INSERT INTO periodic_private.wip_close(period_end,cutoff,source_revision,inputs,expected,bank_meta)
 VALUES(p_end,cutoff_at,'CAPTURE:'||digest,'[]',manifest,
 jsonb_build_object('raw_capture',raw,'raw_capture_sha256',digest,'capture_reference',digest,
 'rate_run_id',raw->'rate_run_id','shared_reconciled',false));
 RETURN digest;
END $capture$;
REVOKE ALL ON FUNCTION periodic_private.capture_bank_month_end(date) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION periodic_private.stage_bank_close(p_end date,p_revision text,p_meta jsonb,p_components jsonb,p_manifest jsonb)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE w periodic_private.wip_close; previous periodic_private.wip_close;
BEGIN
 IF p_end IS NULL OR NOT isfinite(p_end) OR p_end<date '2000-01-01'
 OR p_end<>(date_trunc('month',p_end)+interval '1 month - 1 day')::date
 OR ((p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata')>statement_timestamp()
 OR nullif(btrim(p_revision),'') IS NULL
 OR jsonb_typeof(p_meta) IS DISTINCT FROM 'object'
 OR jsonb_typeof(p_components) IS DISTINCT FROM 'array'
 OR jsonb_typeof(p_manifest) IS DISTINCT FROM 'array'
 OR jsonb_array_length(p_manifest)=0 THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(620636, p_end-date '2000-01-01');
 SELECT * INTO previous FROM periodic_private.wip_close WHERE period_end=p_end FOR UPDATE;
 IF FOUND AND (previous.finance_approval IS NOT NULL OR previous.bank_meta IS NULL) THEN
   RAISE EXCEPTION 'Approved or legacy close cannot be overwritten' USING ERRCODE='55000';
 END IF;
 IF NOT FOUND OR NOT (previous.bank_meta ? 'raw_capture') THEN
  p_meta:=p_meta-'raw_capture'-'raw_capture_sha256';
 ELSE
  p_meta:=(p_meta-'raw_capture'-'raw_capture_sha256'-'capture_reference')||
   jsonb_build_object('raw_capture',previous.bank_meta->'raw_capture',
    'raw_capture_sha256',previous.bank_meta->'raw_capture_sha256','capture_reference',previous.bank_meta->'capture_reference');
 END IF;
 INSERT INTO periodic_private.wip_close(period_end,cutoff,source_revision,inputs,expected,bank_meta)
 VALUES(p_end,(p_end+1)::timestamp AT TIME ZONE 'Asia/Kolkata',p_revision,p_components,p_manifest,p_meta)
 ON CONFLICT(period_end) DO UPDATE SET source_revision=excluded.source_revision,
 inputs=excluded.inputs,expected=excluded.expected,bank_meta=excluded.bank_meta
 RETURNING * INTO w;
 RETURN periodic_private.bank_close_digest(w);
END $$;
-- Binding to external, documented Finance decision; approver reference is an attestation,
-- not a claim of signed-in Finance identity. This function is private, not an issuer permission.
CREATE FUNCTION periodic_private.approve_bank_close(p_end date,p_digest text,p_decision_reference text,p_approver_reference text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE w periodic_private.wip_close; result jsonb;
BEGIN
 IF nullif(btrim(p_digest),'') IS NULL OR nullif(btrim(p_decision_reference),'') IS NULL
 OR nullif(btrim(p_approver_reference),'') IS NULL THEN RAISE invalid_parameter_value; END IF;
 PERFORM pg_advisory_xact_lock(620636,p_end-date '2000-01-01');
 SELECT * INTO w FROM periodic_private.wip_close WHERE period_end=p_end FOR UPDATE;
 IF NOT FOUND OR w.bank_meta IS NULL OR w.finance_approval IS NOT NULL
 OR w.cutoff>statement_timestamp() OR periodic_private.bank_close_digest(w) IS DISTINCT FROM p_digest THEN
   RAISE EXCEPTION 'Close missing, already approved or changed' USING ERRCODE='55000';
 END IF;
 -- Bank labels frozen from canonical product/SKU metadata at close, never looked up later.
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(w.inputs) x
    WHERE nullif(btrim(x->>'product_name'),'') IS NULL
       OR (x->>'stage'='BOTTLED' AND nullif(btrim(x->>'sku_name'),'') IS NULL)) THEN
   RAISE EXCEPTION 'Frozen product/SKU labels required' USING ERRCODE='55000';
 END IF;
 IF NOT periodic_private.bank_close_rates_match(w.inputs,(w.bank_meta->>'rate_run_id')::bigint) THEN
  RAISE EXCEPTION 'Component rate differs from eligible canonical Costing rate' USING ERRCODE='55000';
 END IF;
 result:=periodic_private.evaluate_bank_manufacturing_close_candidate(
   periodic_private.bank_close_evidence(w,p_decision_reference),NULL);
 IF result->>'qualified' IS DISTINCT FROM 'true' THEN
   RAISE EXCEPTION 'Complete reconciled close and same-date approved costing run required' USING ERRCODE='55000';
 END IF;
 UPDATE periodic_private.wip_close SET finance_approval=p_decision_reference,
 bank_approved_at=statement_timestamp(),bank_approver_reference=p_approver_reference,
 bank_approved_digest=p_digest WHERE period_end=p_end;
 RETURN p_digest;
END $$;
CREATE FUNCTION periodic_private.protect_approved_bank_close()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.bank_approved_at IS NOT NULL THEN
  RAISE EXCEPTION 'Approved close is immutable; governed correction required' USING ERRCODE='55000';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER protect_approved_bank_close BEFORE UPDATE OR DELETE ON periodic_private.wip_close
 FOR EACH ROW EXECUTE FUNCTION periodic_private.protect_approved_bank_close();

CREATE FUNCTION periodic_private.read_bank_close(p_end date,p_stages jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE w periodic_private.wip_close; result jsonb; full_result jsonb;
BEGIN
 SELECT * INTO w FROM periodic_private.wip_close WHERE period_end=p_end;
 IF NOT FOUND OR w.bank_meta IS NULL OR w.finance_approval IS NULL OR w.bank_approved_at IS NULL
 OR w.cutoff>statement_timestamp() OR periodic_private.bank_close_digest(w) IS DISTINCT FROM w.bank_approved_digest THEN
   RETURN jsonb_build_object('qualified',false,'bank_issue_allowed',false,'rows','[]'::jsonb,'reason','APPROVED_CLOSE_REQUIRED');
 END IF;
 -- Complete close remains the approval basis. Stage exclusion cannot bypass a missing stage.
 full_result:=periodic_private.evaluate_bank_manufacturing_close_candidate(periodic_private.bank_close_evidence(w,w.finance_approval),NULL);
 IF full_result->>'qualified' IS DISTINCT FROM 'true' THEN
   RETURN jsonb_build_object('qualified',false,'bank_issue_allowed',false,'rows','[]'::jsonb,'reason','CLOSE_OR_RATE_APPROVAL_NO_LONGER_ELIGIBLE');
 END IF;
 result:=periodic_private.evaluate_bank_manufacturing_close_candidate(periodic_private.bank_close_evidence(w,w.finance_approval),p_stages);
 IF result->>'qualified' IS DISTINCT FROM 'true' THEN RAISE invalid_parameter_value; END IF;
 SELECT jsonb_set(result,'{rows}',coalesce(jsonb_agg(item.value||jsonb_build_object(
  'product_name',x->>'product_name','sku_name',x->>'sku_name') ORDER BY item.ord),'[]'::jsonb))
 INTO result FROM jsonb_array_elements(result->'rows') WITH ORDINALITY item(value,ord)
 JOIN jsonb_array_elements(w.inputs) x ON x->>'component_key'=item.value->>'component_key';
 RETURN result||jsonb_build_object('finance_approval_reference',w.finance_approval,'finance_approver_reference',w.bank_approver_reference,
 'approved_at',w.bank_approved_at,'evidence_digest',w.bank_approved_digest,'contract','BANK_MANUFACTURING_CLOSE_V1');
END $$;
REVOKE ALL ON FUNCTION periodic_private.bank_close_digest(periodic_private.wip_close),
 periodic_private.bank_close_rate_approved(date,bigint),periodic_private.bank_close_evidence(periodic_private.wip_close,text),
 periodic_private.stage_bank_close(date,text,jsonb,jsonb,jsonb),periodic_private.approve_bank_close(date,text,text,text),
 periodic_private.protect_approved_bank_close(),periodic_private.read_bank_close(date,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION periodic_private.active_queue_coverage() RETURNS jsonb
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog
 AS $coverage$
WITH a AS MATERIALIZED (
  SELECT product_id,batch_number,primary_state,in_system_base_qty_est,
   count(*) OVER(PARTITION BY product_id,batch_number) AS pipeline_key_count
  FROM public.v_batch_canonical_in_process_keyed
  WHERE primary_state<>'TRANSFERRED_ONLY'
), q AS MATERIALIZED (
  SELECT product_id,batch_number,count(*) n,min(primary_state) stage,
    bool_and(is_rm_ok_for_stage) rm_ok,bool_and(is_pm_blocked) pm_block,
    min(snapshot_refreshed_at) refreshed
  FROM public.priority_queue_snapshot_current_month
  WHERE month_start=date_trunc('month',current_date)::date
  GROUP BY product_id,batch_number
), d AS MATERIALIZED (
  SELECT DISTINCT product_id FROM public.v_fill_inputs_monthly
  WHERE month_start=date_trunc('month',current_date)::date AND godown_code IS NULL
), j AS MATERIALIZED (
  SELECT a.*, q.rm_ok,q.pm_block,q.refreshed,
    CASE WHEN a.product_id IS NULL OR nullif(btrim(a.batch_number),'') IS NULL THEN 'MISSING_PIPELINE_KEY'
      WHEN a.pipeline_key_count<>1 THEN 'DUPLICATE_PIPELINE_KEY'
      WHEN q.n>1 THEN 'DUPLICATE_QUEUE_KEY'
      WHEN q.n=1 AND q.stage IS DISTINCT FROM a.primary_state THEN 'STAGE_MISMATCH'
      WHEN q.n=1 AND (q.rm_ok IS NULL OR q.pm_block IS NULL) THEN 'GATE_NOT_AVAILABLE'
      WHEN q.n=1 THEN 'MATCHED_QUEUE_GATES'
      WHEN a.in_system_base_qty_est IS NULL THEN 'ABSENT_QUANTITY_UNKNOWN'
      WHEN a.in_system_base_qty_est<=0 THEN 'ABSENT_NONPOSITIVE_CANDIDATE_QTY'
      WHEN d.product_id IS NULL THEN 'ABSENT_NO_MONTH_DEMAND_INPUT'
      ELSE 'ABSENT_OTHER_OR_SNAPSHOT_LAG' END AS coverage
  FROM a LEFT JOIN q USING(product_id,batch_number) LEFT JOIN d ON d.product_id=a.product_id
), rows AS (
  SELECT primary_state,coverage,count(*) AS batches,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE NOT rm_ok) END AS rm_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE pm_block) END AS pm_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE (NOT rm_ok OR pm_block)) END AS either_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE NOT rm_ok AND pm_block) END AS both_gate_flagged,
    CASE WHEN coverage='MATCHED_QUEUE_GATES' THEN count(*) FILTER(WHERE rm_ok AND NOT pm_block) END AS no_queue_gate_flag,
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
 'no_queue_gate_flag',sum(no_queue_gate_flag),
 'oldest_queue_refresh',min(oldest_queue_refresh),'newest_queue_refresh',max(newest_queue_refresh),
 'coverage_rows',coalesce(jsonb_agg(to_jsonb(rows) ORDER BY primary_state,coverage),'[]'::jsonb),
 'physical_stoppage_count',NULL,'physical_stoppage_status','NOT_ESTABLISHED')
 FROM rows;

$coverage$;
REVOKE ALL ON FUNCTION periodic_private.active_queue_coverage() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION periodic_private.section_v1(c jsonb, ops jsonb, k text, lim integer, offn integer, complete boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
 caps jsonb:=c->'capabilities'; kind text:=c->>'kind'; f date:=(c->>'from')::date;
 d date:=(c->>'to')::date; m date:=(c->>'mtd_from')::date; v jsonb; mode text;
 src text; reason text; s text:='PROVISIONAL'; scope text:='PERIOD_FLOW';
 lens text; ind_ids bigint[]; ind_preview jsonb; ind_evidence jsonb; blocker_evidence jsonb; a date; b date; prev date; last_day date; w periodic_private.wip_close; n int;
 envelope jsonb:=jsonb_build_object('contract_version',1,'report_id',c->>'report_id','section',k,
 'retrieved_at',statement_timestamp(),'limit',CASE WHEN NOT complete THEN lim END,'offset',offn);
BEGIN
 IF k IS NULL OR (kind='wip')<>(k='wip') THEN RAISE invalid_parameter_value; END IF;
 lens:=CASE
 WHEN k IN ('sales','sales_mtd','sales_fytd','sales_territory','sales_products','sales_skus',
 'sales_coverage','sales_refresh','sales_comparison','sales_daily') THEN 'sales'
 WHEN k IN ('production_summary','production_previous','production_prior_year','production_fytd',
 'production_prior_fytd','manufacturing','filling_packing','production_exceptions','production_daily',
 'pipeline','plan_attainment','production_value') THEN 'production'
 WHEN k IN ('finance','collections','payments','profitability','wip','kyc') THEN 'finance'
 WHEN k IN ('materials','procurement','material_shortages') THEN 'materials'
 WHEN k IN ('alerts','finished_goods') THEN k END;
 IF lens IS NULL THEN RAISE invalid_parameter_value; END IF;
 IF NOT coalesce((caps->'lenses'->lens->>'view')::boolean,false)
 OR (k='kyc' AND (caps#>>'{specialized,kyc,view}') IS DISTINCT FROM 'true')
 OR (k='plan_attainment' AND ops->>'supply-batch-plan' IS DISTINCT FROM 'true')
 OR (k='material_shortages' AND NOT (ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
     AND caps @> '{"lenses":{"production":{"view":true}}}'))
 OR (k='procurement' AND NOT (ops @> '{"stock-purchase-explorer":true}' AND caps @> '{"lenses":{"finance":{"view":true}}}'))
 OR (k IN ('wip','profitability','production_value') AND ops->>'costing-control-center' IS DISTINCT FROM 'true')
 OR (k='wip' AND NOT (ops @> '{"wip-stock":true}' AND caps @> '{"lenses":{"production":{"view":true},"materials":{"view":true}}}'))
 THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL); END IF;
 IF k IN ('production_daily','sales_daily') AND kind<>'weekly' THEN
   RETURN envelope||jsonb_build_object('status','NOT_APPLICABLE','data',NULL);
 END IF;
 CASE k
 WHEN 'sales','sales_mtd','sales_fytd' THEN
   src:='ei_sales_period_groups'; reason:='MAPPED_ONLY_NO_CERTIFIED_GROWTH';
   prev:=(c->>'previous_from')::date; last_day:=(c->>'previous_to')::date;
   a:=(c->>'prior_year_from')::date; b:=(c->>'prior_year_to')::date;
   IF k='sales_fytd' THEN
     f:=(c->>'fy_from')::date; a:=(c->>'prior_fy_from')::date; b:=(c->>'prior_fy_to')::date;
   ELSIF k='sales_mtd' THEN
     f:=m; prev:=(m-interval '1 month')::date; last_day:=CASE WHEN d=(m+interval '1 month')::date-1 THEN m-1 ELSE least(prev+(d-m),m-1) END;
     a:=(m-interval '1 year')::date; b:=(c->>'prior_fy_to')::date;
   END IF;
   v:=jsonb_build_object('current',periodic_private.sales(f,d),'prior_year',periodic_private.sales(a,b));
   IF k<>'sales_fytd' THEN v:=v||jsonb_build_object('previous',periodic_private.sales(prev,last_day)); END IF;
   IF EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'PROVISIONAL') THEN s:='PARTIAL'; END IF;
   IF NOT EXISTS(SELECT FROM jsonb_each(v) x WHERE x.value->>'status'<>'UNAVAILABLE') THEN s:='UNAVAILABLE'; END IF;
 WHEN 'sales_daily' THEN
   src:='ei_sales_period_groups';
   SELECT jsonb_build_object('rows',jsonb_agg(periodic_private.sales(f+i,f+i) ORDER BY i)) INTO v FROM generate_series(0,6) i;
   IF EXISTS(SELECT FROM jsonb_array_elements(v->'rows') x WHERE x->>'status'<>'PROVISIONAL') THEN s:='PARTIAL'; END IF;
 WHEN 'sales_territory','sales_products','sales_skus' THEN
   src:='ei_sales_territory';
   v:=public.ei_sales_territory(p_from=>f,p_to=>d,p_group=>CASE k WHEN 'sales_products' THEN 'product'
      WHEN 'sales_skus' THEN 'sku' ELSE 'region' END,p_period=>'custom',p_limit=>lim,p_offset=>offn,p_export=>complete);
 WHEN 'sales_coverage' THEN src:='ei_sales_coverage'; scope:='ANCHOR_MONTH'; f:=m; v:=public.ei_sales_coverage(d);
 WHEN 'sales_comparison' THEN src:='ei_sales_comparison'; scope:='ANCHOR_MTD'; f:=m;
   BEGIN v:=public.ei_sales_comparison(d); EXCEPTION WHEN invalid_parameter_value THEN reason:='ANCHOR_NOT_AVAILABLE'; END;
 WHEN 'sales_refresh' THEN scope:='LATEST_POSITION'; src:='ei_sales_refresh_status'; v:=public.ei_sales_refresh_status();
   IF v->>'coverage'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;
 WHEN 'production_daily' THEN
   src:='ei_production_performance';
   SELECT jsonb_build_object('rows',jsonb_agg(public.ei_production_performance('summary',f+i,f+i) ORDER BY i))
   INTO v FROM generate_series(0,6) i;
 WHEN 'production_summary','production_previous','production_prior_year','production_fytd','production_prior_fytd',
      'manufacturing','filling_packing','production_exceptions','pipeline' THEN
   src:='ei_production_performance';
   mode:=CASE k WHEN 'manufacturing' THEN k WHEN 'pipeline' THEN k WHEN 'filling_packing' THEN 'filling-packing'
     WHEN 'production_exceptions' THEN 'exceptions' ELSE 'summary' END;
   IF k='production_previous' THEN f:=(c->>'previous_from')::date; d:=(c->>'previous_to')::date;
   ELSIF k='production_prior_year' THEN f:=(c->>'prior_year_from')::date; d:=(c->>'prior_year_to')::date;
   ELSIF k='production_fytd' THEN f:=(c->>'fy_from')::date;
   ELSIF k='production_prior_fytd' THEN f:=(c->>'prior_fy_from')::date; d:=(c->>'prior_fy_to')::date;
   ELSIF mode='pipeline' THEN scope:='CURRENT_POSITION'; f:=NULL; d:=NULL; END IF;
   v:=public.ei_production_performance(mode,f,d,p_limit=>lim,p_offset=>offn,p_export=>complete);
   IF mode='pipeline' AND jsonb_typeof(v->'rows')='array' THEN
     v:=jsonb_set(v,'{rows}',(SELECT coalesce(jsonb_agg(j||jsonb_build_object('past_due_days',
       CASE WHEN j->>'primary_state'='WIP' AND j->>'wip_due_date' IS NOT NULL
            THEN greatest(current_date-(j->>'wip_due_date')::date,0) END) ORDER BY i),'[]')
       FROM jsonb_array_elements(v->'rows') WITH ORDINALITY t(j,i)));
   END IF;
   IF mode='pipeline' AND jsonb_typeof(v->'rows')='array'
      AND ops @> '{"production-execution-queue":true,"mrp-material-board":true}'
      AND caps @> '{"lenses":{"materials":{"view":true}}}' THEN
     -- Only exact current-month product/batch matches with a compatible stage.
     -- Unmatched/ambiguous/stage-mismatched rows have no gate fields.
     WITH q AS MATERIALIZED (
       SELECT product_id,batch_number,min(primary_state) primary_state,
              min(rm_gate_status) rm_gate_status,bool_and(is_rm_ok_for_stage) is_rm_ok_for_stage,
              min(pm_gate_status) pm_gate_status,bool_and(is_pm_blocked) is_pm_blocked,
              max(snapshot_refreshed_at) snapshot_refreshed_at
       FROM public.priority_queue_snapshot_current_month
       WHERE month_start=date_trunc('month',current_date)::date
       GROUP BY product_id,batch_number HAVING count(*)=1
     ), enriched AS (
       SELECT j,ord,q.product_id matched,q.snapshot_refreshed_at,
         CASE WHEN q.is_rm_ok_for_stage IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object(
           'rm_gate_status',q.rm_gate_status,'is_rm_ok_for_stage',q.is_rm_ok_for_stage)) ELSE '{}'::jsonb END
         || CASE WHEN q.is_pm_blocked IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object(
           'pm_gate_status',q.pm_gate_status,'is_pm_blocked',q.is_pm_blocked)) ELSE '{}'::jsonb END
         || jsonb_strip_nulls(jsonb_build_object('gate_snapshot_refreshed_at',q.snapshot_refreshed_at)) gates
       FROM jsonb_array_elements(v->'rows') WITH ORDINALITY t(j,ord)
       LEFT JOIN q ON q.product_id::text=j->>'product_id' AND q.batch_number=j->>'batch_number'
                  AND q.primary_state=j->>'primary_state'
     )
     SELECT v||jsonb_build_object('rows',coalesce(jsonb_agg(j||gates ORDER BY ord),'[]'::jsonb),
        'queue_gate_evidence',jsonb_build_object('scope','CURRENT_MONTH_QUEUE','month_start',date_trunc('month',current_date)::date,
        'matched_rows',count(matched),'page_rows',count(*),'oldest_refresh',min(snapshot_refreshed_at),'newest_refresh',max(snapshot_refreshed_at)))
     INTO v FROM enriched;
     v:=v||jsonb_build_object('active_queue_coverage',periodic_private.active_queue_coverage());
   END IF;
 WHEN 'plan_attainment' THEN src:='v_batch_plan_batches_status+ei_production_receipts'; scope:='CURRENT_APPLIED_COHORT_MTD';
   f:=m; v:=periodic_private.plan(m,d); reason:='OBSERVED_RECEIPT_NOT_COMPLETION'; s:='PARTIAL';
 WHEN 'material_shortages' THEN src:='priority_queue+rm_pm_status_snapshots'; scope:='CURRENT_POSITION';
   v:=periodic_private.constraints_v1(date_trunc('month',current_date)::date); reason:='LINE_EVIDENCE_NOT_ADDITIVE'; s:='PARTIAL';
   -- Match canonical blocker details to the exact assessed current queue, not to a
   -- physical-shortage heuristic. Preserve the existing constraint rows separately.
   WITH q AS MATERIALIZED (
     SELECT product_id,batch_number,min(primary_state) primary_state,
       bool_and(is_rm_ok_for_stage) is_rm_ok_for_stage,bool_and(is_pm_blocked) is_pm_blocked,
       max(snapshot_refreshed_at) snapshot_refreshed_at
     FROM public.priority_queue_snapshot_current_month
     WHERE month_start=date_trunc('month',current_date)::date
       AND product_id IS NOT NULL AND batch_number IS NOT NULL
     GROUP BY product_id,batch_number HAVING count(*)=1
   ), gates AS MATERIALIZED (
     SELECT 'RM' kind,product_id,batch_number,primary_state FROM q WHERE is_rm_ok_for_stage=false
     UNION ALL SELECT 'PM',product_id,batch_number,primary_state FROM q WHERE is_pm_blocked=true
   ), lines AS MATERIALIZED (
     SELECT 'RM' kind,b.product_id,b.batch_number,b.primary_state,b.rm_stock_item_id material_id,
       b.rm_name material,b.rm_uom uom,b.rm_blocker_class blocker_class
     FROM public.rm_blockers_snapshot_current_month b JOIN gates g
       ON g.kind='RM' AND g.product_id=b.product_id AND g.batch_number=b.batch_number AND g.primary_state=b.primary_state
     WHERE b.month_start=date_trunc('month',current_date)::date
     UNION ALL
     SELECT 'PM',b.product_id,b.batch_number,b.primary_state,b.pm_stock_item_id,b.pm_name,b.pm_uom,b.pm_blocker_class
     FROM public.pm_blockers_snapshot_current_month b JOIN gates g
       ON g.kind='PM' AND g.product_id=b.product_id AND g.batch_number=b.batch_number AND g.primary_state=b.primary_state
     WHERE b.month_start=date_trunc('month',current_date)::date
   ), material_counts AS (
     SELECT l.kind,l.material_id,min(l.material COLLATE "C") material,
       CASE WHEN count(DISTINCT uom)=1 THEN min(uom) END uom,
       count(*) blocker_lines,count(DISTINCT (product_id,batch_number)) affected_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='RM_SHORTAGE') shortage_class_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='RM_UNASSIGNED_ISSUE') unassigned_issue_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='MANDATORY') mandatory_batches,
       count(DISTINCT (product_id,batch_number)) FILTER(WHERE blocker_class='LABEL_OR_OVERRIDE') label_override_batches
     FROM lines l WHERE l.material_id IS NOT NULL AND nullif(btrim(l.material),'') IS NOT NULL
     GROUP BY l.kind,l.material_id
   ), ranked AS MATERIALIZED (
     SELECT mc.*,row_number() OVER(PARTITION BY mc.kind ORDER BY mc.affected_batches DESC,mc.blocker_lines DESC,mc.material COLLATE "C",mc.material_id) rank
     FROM material_counts mc
   ), categories AS (
     SELECT k.kind,
       CASE k.kind WHEN 'RM' THEN (SELECT count(*) FROM q WHERE is_rm_ok_for_stage IS NOT NULL)
                   ELSE (SELECT count(*) FROM q WHERE is_pm_blocked IS NOT NULL) END assessed_batches,
       (SELECT count(*) FROM gates g WHERE g.kind=k.kind) gate_blocked_batches,
       (SELECT count(DISTINCT (product_id,batch_number)) FROM lines l WHERE l.kind=k.kind) explained_batches,
       (SELECT count(*) FROM lines l WHERE l.kind=k.kind) blocker_lines,
       (SELECT count(DISTINCT material_id) FROM lines l WHERE l.kind=k.kind AND material_id IS NOT NULL AND nullif(btrim(material),'') IS NOT NULL) named_materials,
       (SELECT coalesce(jsonb_agg(to_jsonb(reason_row) ORDER BY reason_row.blocker_class COLLATE "C"),'[]'::jsonb)
          FROM (SELECT coalesce(blocker_class,'UNCLASSIFIED') blocker_class,count(*) blocker_lines,
               count(DISTINCT (product_id,batch_number)) affected_batches FROM lines l WHERE l.kind=k.kind GROUP BY 1) reason_row) reason_breakdown,
       (SELECT coalesce(jsonb_agg(to_jsonb(r)-'kind' ORDER BY r.rank),'[]'::jsonb) FROM ranked r
          WHERE r.kind=k.kind AND (complete OR r.rank<=10)) priority_items
     FROM (VALUES ('RM'),('PM')) k(kind)
   )
   SELECT jsonb_build_object('contract','peq_material_blocker_evidence_v1','basis','CURRENT_QUEUE_GATE_MATCHED_BLOCKERS',
      'month_start',date_trunc('month',current_date)::date,'queue_batch_count',(SELECT count(*) FROM q),
      'oldest_queue_refresh',(SELECT min(snapshot_refreshed_at) FROM q),'newest_queue_refresh',(SELECT max(snapshot_refreshed_at) FROM q),
      'categories',(SELECT jsonb_agg(jsonb_build_object('kind',cat.kind,'assessed_batches',assessed_batches,
        'gate_blocked_batches',CASE WHEN assessed_batches>0 THEN gate_blocked_batches END,
        'explained_batches',CASE WHEN assessed_batches>0 THEN explained_batches END,
        'unexplained_batches',CASE WHEN assessed_batches>0 THEN gate_blocked_batches-explained_batches END,
        'blocker_lines',CASE WHEN assessed_batches>0 THEN blocker_lines END,'named_materials',named_materials,
        'priority_items',priority_items,'reason_breakdown',reason_breakdown,
        'evidence_state',CASE WHEN assessed_batches=0 THEN 'UNASSESSED' WHEN assessed_batches<(SELECT count(*) FROM q) OR explained_batches<gate_blocked_batches THEN 'PARTIAL' ELSE 'OBSERVED_COMPLETE' END)
        ORDER BY cat.kind DESC) FROM categories cat),
      'rows',CASE WHEN complete THEN (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.kind,l.product_id,l.batch_number,l.material_id,l.blocker_class,l.material),'[]'::jsonb) FROM lines l) END,
      'rows_included',complete,'line_count',(SELECT count(*) FROM lines))
   INTO blocker_evidence;
   v:=coalesce(v,jsonb_build_object('rows','[]'::jsonb))||jsonb_build_object('blocker_evidence',blocker_evidence);
   src:='priority_queue+rm_pm_status_snapshots+rm_pm_blocker_snapshots';

 WHEN 'procurement' THEN src:='v_purchases_by_item'; v:=periodic_private.purchases(f,d); reason:='OBSERVED_VOUCHERS_ONLY'; s:='PARTIAL';
 WHEN 'production_value' THEN src:='get_mis_production_value_summary'; f:=m; v:=public.get_mis_production_value_summary(m,d);
   IF v->>'receipt_value_status'='PARTIAL_COVERAGE' THEN s:='PARTIAL'; reason:='PARTIAL_COVERAGE'; END IF;
 WHEN 'finance' THEN src:='get_mis_finance_ageing_summary'; scope:='LATEST_POSITION'; v:=public.get_mis_finance_ageing_summary();
 WHEN 'materials' THEN src:='get_mis_inventory_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_inventory_scope_analytics();
   -- Reuse the existing access-checked C2 preview. Do not read withheld stock/MOS or bypass freshness.
   IF v IS NOT NULL AND ops->>'stock-purchase-explorer'='true'
      AND coalesce(public.app_has_permission('module:inventory-c2-preview','view') OR public.app_has_permission('module:inventory-c2-preview','edit'),false)
      AND EXISTS(SELECT 1 FROM app_private.inv_c2_preview_control WHERE singleton AND enabled)
      AND EXISTS(SELECT 1 FROM app_private.inv_c2_serving_state st WHERE singleton AND serving_enabled AND status='FRESH'
         AND materialised_at IS NOT NULL AND now()-materialised_at<max_age AND row_count>0
         AND fingerprint IS NOT NULL AND fingerprint=app_private.inv_c2_serving_fingerprint())
   THEN
     SELECT array_agg(DISTINCT inv_stock_item_id) INTO ind_ids FROM app_private.ei_inventory_scope()
       WHERE category_code='IND' AND NOT f_unclassified AND NOT f_duplicate_identity AND NOT f_missing_identity AND inv_stock_item_id IS NOT NULL;
     IF cardinality(ind_ids) BETWEEN 1 AND 500 THEN
       BEGIN ind_preview:=public.inv_c2_stock_mos_preview('stock-purchase-explorer',ind_ids);
       EXCEPTION WHEN insufficient_privilege THEN ind_preview:=NULL; END;
       IF ind_preview->>'source'='SERVING' AND ind_preview->>'enabled'='true' THEN
         WITH names AS MATERIALIZED (
           SELECT inv_stock_item_id,item_name,uom FROM app_private.ei_inventory_scope()
           WHERE category_code='IND' AND NOT f_unclassified AND NOT f_duplicate_identity AND NOT f_missing_identity
             AND inv_stock_item_id=ANY(ind_ids)
         ), observed AS (
           SELECT n.*,x,(x->>'stock_qty')::numeric stock,(x->>'avg_monthly_6m')::numeric monthly,(x->>'mos_months')::numeric cover
           FROM jsonb_array_elements(ind_preview->'rows') x JOIN names n ON n.inv_stock_item_id::text=x->>'stock_item_id'
           WHERE x->>'stock_status' IN ('VERIFIED_BOOK_STOCK','VERIFIED_ZERO_STOCK')
             AND x->>'rate_status_6m'='VALID' AND x->>'mos_status'='AVAILABLE'
         ), ranked AS (
           SELECT *,row_number() OVER(ORDER BY cover,item_name COLLATE "C",inv_stock_item_id) rank
           FROM observed WHERE stock>=0 AND monthly>0 AND cover>=0 AND cover<1
         )
         SELECT jsonb_build_object('priority_items',coalesce((SELECT jsonb_agg(jsonb_build_object(
           'item_id',inv_stock_item_id,'name',item_name,'uom',uom,'stock_qty',stock,'monthly_consumption',monthly,
           'months_of_cover',cover,'rank',rank,'basis','CERTIFIED_OBSERVED_LOW_COVER',
           'stock_as_of_date',x->>'stock_as_of_date','certified_cutoff',x->>'certified_cutoff') ORDER BY rank)
           FROM ranked WHERE rank<=10),'[]'::jsonb),
           'priority_evidence',jsonb_build_object('basis','C2_CERTIFIED_OBSERVED_SCOPE','scope_items',cardinality(ind_ids),
           'assessed_items',(SELECT count(*) FROM observed),'low_cover_items',(SELECT count(*) FROM ranked),
           'materialised_at',ind_preview->>'materialised_at')) INTO ind_evidence;
         SELECT jsonb_set(v,'{by_category}',coalesce(jsonb_agg(CASE WHEN x->>'code'='IND' THEN x||ind_evidence ELSE x END ORDER BY ord),'[]'::jsonb))
         INTO v FROM jsonb_array_elements(v->'by_category') WITH ORDINALITY t(x,ord);
       END IF;
     END IF;
   END IF;
 WHEN 'finished_goods' THEN src:='get_mis_finished_goods_scope_analytics'; scope:='LATEST_POSITION'; v:=public.get_mis_finished_goods_scope_analytics();
 WHEN 'kyc' THEN src:='ei_debtor_kyc_overview'; scope:='CURRENT_POSITION'; v:=public.ei_debtor_kyc_overview();
 WHEN 'alerts' THEN src:='ei_management_alerts'; scope:='CURRENT_POSITION'; v:=public.ei_management_alerts();
   IF (v->>'unavailable_checks')::int>0 OR v->>'partial_reason' IS NOT NULL THEN s:='PARTIAL'; END IF;
 WHEN 'wip' THEN src:='wip_close'; scope:='CLOSING_POSITION'; f:=d;
   v:=periodic_private.read_bank_close(d,c->'bank_stages');
   IF v->>'qualified'='true' THEN s:='CERTIFIED';
   ELSE s:='PARTIAL'; reason:=coalesce(v->>'reason','APPROVED_CLOSE_REQUIRED'); END IF;
 WHEN 'collections','payments','profitability' THEN
   -- Check lenses first. Planned integrations never consult balances or cost estimates.
   RETURN envelope||jsonb_build_object('status','COMING_SOON','reason','SOURCE_INTEGRATION_PENDING',
     'scope',scope,'from',f,'to',d,'source',NULL,'data',NULL);
 END CASE;
 IF lens='sales' AND v->>'import_completeness'='NOT_CERTIFIED' THEN s:='PARTIAL'; reason:='NOT_CERTIFIED'; END IF;
 IF v IS NULL OR v='null'::jsonb THEN s:='UNAVAILABLE'; reason:=coalesce(reason,'NO_EVIDENCE'); END IF;
 IF scope IN ('CURRENT_POSITION','LATEST_POSITION') THEN f:=NULL; d:=NULL; END IF;
 IF complete AND k IN ('sales_products','sales_skus','sales_territory','manufacturing','filling_packing','pipeline','production_exceptions')
   AND v IS NOT NULL AND (v->>'export_scope' IS DISTINCT FROM 'ALL_FILTERED'
     OR jsonb_array_length(v->'rows') IS DISTINCT FROM coalesce(v->>'total_rows',v->>'total')::int) THEN
   RAISE EXCEPTION 'Source export did not reconcile' USING ERRCODE='54000';
 END IF;
 IF v->>'export_scope'='LIMIT_EXCEEDED' OR (complete AND (v->>'has_more')::boolean) THEN
   RAISE EXCEPTION 'Incomplete source export' USING ERRCODE='54000'; END IF;
 IF k IN ('material_shortages','plan_attainment','procurement','wip','production_daily','sales_daily') AND v IS NOT NULL THEN
   n:=jsonb_array_length(v->'rows');
   IF NOT complete THEN
     v:=jsonb_set(v,'{rows}',(SELECT coalesce(jsonb_agg(x ORDER BY i),'[]') FROM jsonb_array_elements(v->'rows')
       WITH ORDINALITY t(x,i) WHERE i>offn AND i<=offn+lim));
   END IF;
   v:=v||jsonb_build_object('total_rows',n,'has_more',NOT complete AND n>offn+lim);
 END IF;
 RETURN envelope||jsonb_build_object('status',s,'scope',scope,'from',f,'to',d,'source',src,'reason',reason,'data',v);
EXCEPTION WHEN insufficient_privilege THEN RETURN envelope||jsonb_build_object('status','WITHHELD','data',NULL);
END $function$;
CREATE OR REPLACE FUNCTION public.ei_periodic_generate_v1(p_kind text, p_end date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
 SET statement_timeout TO '30s'
 SET "TimeZone" TO 'Asia/Kolkata'
 SET "DateStyle" TO 'ISO, YMD'
AS $function$
DECLARE c jsonb; ops jsonb; result uuid;
BEGIN
 SELECT public.ei_periodic_report_context_v1(p_kind,p_end),periodic_private.access_v1() INTO c,ops;
 PERFORM periodic_private.require_issuer(c);
 IF p_kind='wip' THEN RAISE EXCEPTION 'Bank statements are on-demand only' USING ERRCODE='0A000'; END IF;
 INSERT INTO periodic_private.snapshots(actor,kind,period_end,rights,body)
 VALUES(auth.uid(),p_kind,p_end,jsonb_build_array(c->'capabilities',ops),periodic_private.render(c,ops))
 RETURNING id INTO result;
 RETURN result;
END $function$;
CREATE FUNCTION public.ei_periodic_report_document_v1(p_kind text,p_end date,p_stages jsonb)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog','pg_temp'
 SET statement_timeout TO '30s' SET "TimeZone" TO 'Asia/Kolkata' SET "DateStyle" TO 'ISO, YMD'
AS $document$
DECLARE c jsonb; ops jsonb; doc jsonb;
BEGIN
 SELECT public.ei_periodic_report_context_v1(p_kind,p_end),periodic_private.access_v1() INTO c,ops;
 PERFORM periodic_private.require_issuer(c);
 IF p_stages IS NOT NULL THEN
  IF p_kind<>'wip' OR jsonb_typeof(p_stages) IS DISTINCT FROM 'array' THEN RAISE invalid_parameter_value; END IF;
  IF jsonb_array_length(p_stages)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_stages) x
     WHERE x NOT IN ('"WIP"'::jsonb,'"FG_BULK"'::jsonb,'"BOTTLED"'::jsonb)) THEN RAISE invalid_parameter_value; END IF;
  c:=c||jsonb_build_object('bank_stages',p_stages);
 END IF;
 doc:=periodic_private.render(c,ops);
 RETURN (doc-'publication_state'-'audience'-'generation_state'-'bank_stages')
   ||jsonb_build_object('generation_state','ON_DEMAND','audience','REQUESTER_ONLY');
END $document$;
REVOKE ALL ON FUNCTION public.ei_periodic_report_document_v1(text,date,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ei_periodic_report_document_v1(text,date,jsonb) TO authenticated;
-- Backward-compatible two-argument entry point delegates to the same implementation.
CREATE OR REPLACE FUNCTION public.ei_periodic_report_document_v1(p_kind text,p_end date)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog','pg_temp'
 SET statement_timeout TO '30s' SET "TimeZone" TO 'Asia/Kolkata' SET "DateStyle" TO 'ISO, YMD'
AS $document$
 SELECT public.ei_periodic_report_document_v1(p_kind,p_end,NULL::jsonb)
$document$;

-- Current-position trial for authorized bank-report issuers, separate from official
-- document generation. No historical period or arbitrary prior-rate-run parameters.
CREATE FUNCTION public.ei_periodic_manufacturing_trial_v1(p_stages jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp
SET statement_timeout TO '30s' SET "TimeZone" TO 'Asia/Kolkata' SET "DateStyle" TO 'ISO, YMD'
AS $trial$
DECLARE c jsonb; ops jsonb; caps jsonb; chosen jsonb; result jsonb; selected jsonb; counts jsonb;
BEGIN
 c:=public.ei_periodic_report_context_v1('wip',date_trunc('month',current_date)::date-1);
 PERFORM periodic_private.require_issuer(c);
 caps:=c->'capabilities'; ops:=periodic_private.access_v1();
 IF NOT coalesce(caps @> '{"lenses":{"finance":{"view":true},"production":{"view":true},"materials":{"view":true}}}',false)
 OR NOT coalesce(ops @> '{"costing-control-center":true,"wip-stock":true}',false) THEN RAISE insufficient_privilege; END IF;
 chosen:=coalesce(p_stages,'["WIP","FG_BULK","BOTTLED"]'::jsonb);
 IF jsonb_typeof(chosen) IS DISTINCT FROM 'array' THEN RAISE invalid_parameter_value; END IF;
 IF jsonb_array_length(chosen)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements(chosen) x
 WHERE x NOT IN ('"WIP"'::jsonb,'"FG_BULK"'::jsonb,'"BOTTLED"'::jsonb)) THEN RAISE invalid_parameter_value; END IF;
 SELECT jsonb_agg(a.stage ORDER BY a.ord) INTO chosen FROM (VALUES ('WIP',1),('FG_BULK',2),('BOTTLED',3)) a(stage,ord)
 WHERE chosen @> jsonb_build_array(a.stage);
 result:=periodic_private.current_bank_observation(date_trunc('month',current_date)::date);
 SELECT coalesce(jsonb_agg(x ORDER BY ord),'[]') INTO selected FROM jsonb_array_elements(result->'rows') WITH ORDINALITY t(x,ord)
 WHERE chosen @> jsonb_build_array(x->>'stage');
 SELECT coalesce(jsonb_agg(x ORDER BY ord),'[]') INTO counts FROM jsonb_array_elements(result->'summary') WITH ORDINALITY t(x,ord)
 WHERE chosen @> jsonb_build_array(x->>'stage');
 RETURN (result-'rows'-'summary'-'rows_sha256')||jsonb_build_object('rows',selected,'summary',counts,
 'selected_stages',chosen,'all_source_rows_sha256',result->>'rows_sha256','bank_issue_allowed',false,'bank_total',NULL);
END $trial$;
REVOKE ALL ON FUNCTION public.ei_periodic_manufacturing_trial_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ei_periodic_manufacturing_trial_v1(jsonb) TO authenticated;
