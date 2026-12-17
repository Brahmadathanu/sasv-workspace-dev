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
REVOKE ALL ON FUNCTION periodic_private.evaluate_bank_manufacturing_close_candidate(jsonb,jsonb) FROM PUBLIC, anon, authenticated;
