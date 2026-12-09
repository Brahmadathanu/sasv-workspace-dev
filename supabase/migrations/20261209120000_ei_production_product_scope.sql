-- Extend the existing single Production RPC; no parallel reporting path.
CREATE VIEW app_private.ei_production_product_catalogue WITH (security_invoker=true) AS
SELECT p.id::bigint AS product_id,p.item AS product_name,p.status AS product_status,
 c.id::bigint AS category_id,c.category_name,sc.id::bigint AS sub_category_id,sc.subcategory_name AS sub_category_name,
 g.id::bigint AS group_id,g.group_name,sg.id::bigint AS sub_group_id,sg.sub_group_name
FROM public.products p
LEFT JOIN public.sub_groups sg ON sg.id=p.sub_group_id
LEFT JOIN public.product_groups g ON g.id=sg.product_group_id
LEFT JOIN public.sub_categories sc ON sc.id=g.sub_category_id
LEFT JOIN public.categories c ON c.id=sc.category_id;
REVOKE ALL ON app_private.ei_production_product_catalogue FROM PUBLIC,anon,authenticated;

CREATE FUNCTION app_private.ei_production_validate_scope(q text,f jsonb) RETURNS void
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE k text; v jsonb;
BEGIN
 IF length(q)>200 OR jsonb_typeof(f)<>'object' THEN
   RAISE EXCEPTION 'Invalid production product scope' USING ERRCODE='22023';
 END IF;
 FOR k,v IN SELECT * FROM jsonb_each(f) LOOP
   IF k NOT IN ('category_id','sub_category_id','group_id','sub_group_id')
      OR jsonb_typeof(v)<>'number' OR v::text !~ '^[0-9]{1,10}$' THEN
     RAISE EXCEPTION 'Invalid production classification filter' USING ERRCODE='22023';
   END IF;
   IF (v::text)::numeric>2147483647 THEN RAISE EXCEPTION 'Invalid production classification filter' USING ERRCODE='22023'; END IF;
 END LOOP;
END $$;

CREATE FUNCTION app_private.ei_production_product_matches(p app_private.ei_production_product_catalogue,q text,f jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT (q IS NULL OR strpos(lower(p.product_name),lower(q))>0)
 AND (NOT f?'category_id' OR coalesce(p.category_id,0)=(f->>'category_id')::bigint)
 AND (NOT f?'sub_category_id' OR coalesce(p.sub_category_id,0)=(f->>'sub_category_id')::bigint)
 AND (NOT f?'group_id' OR coalesce(p.group_id,0)=(f->>'group_id')::bigint)
 AND (NOT f?'sub_group_id' OR coalesce(p.sub_group_id,0)=(f->>'sub_group_id')::bigint)
$$;
REVOKE ALL ON FUNCTION app_private.ei_production_validate_scope(text,jsonb),app_private.ei_production_product_matches(app_private.ei_production_product_catalogue,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ei_production_product_lookup(p_search text DEFAULT NULL,p_filters jsonb DEFAULT '{}'::jsonb,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE q text:=nullif(btrim(p_search),''); f jsonb:=coalesce(p_filters,'{}'::jsonb); result jsonb;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-production') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 PERFORM app_private.ei_production_validate_scope(q,f);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 THEN RAISE EXCEPTION 'Invalid lookup page' USING ERRCODE='22023'; END IF;
 WITH matched AS MATERIALIZED (
 SELECT p.* FROM app_private.ei_production_product_catalogue p
 WHERE app_private.ei_production_product_matches(p,q,f)
 ), page AS (
 SELECT * FROM matched ORDER BY lower(product_name) COLLATE "C",product_id LIMIT p_limit OFFSET p_offset
 ), hierarchy AS (
 SELECT DISTINCT category_id,category_name,sub_category_id,sub_category_name,group_id,group_name,sub_group_id,sub_group_name FROM app_private.ei_production_product_catalogue
 )
 SELECT jsonb_build_object('search',q,'filters',f,'total_rows',(SELECT count(*) FROM matched),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY lower(p.product_name) COLLATE "C",p.product_id) FROM page p),'[]'::jsonb),
 'hierarchy',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.category_id,h.sub_category_id,h.group_id,h.sub_group_id) FROM hierarchy h),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.ei_production_product_lookup(text,jsonb,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ei_production_product_lookup(text,jsonb,integer,integer) TO authenticated;

DROP FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean);
CREATE FUNCTION public.ei_production_performance(
  p_mode text, p_from date DEFAULT NULL, p_to date DEFAULT NULL,
  p_product_id bigint DEFAULT NULL, p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0, p_export boolean DEFAULT false,
  p_search text DEFAULT NULL, p_filters jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET timezone = 'Asia/Kolkata'
AS $$
DECLARE
  today date := current_date;
  period_from date := coalesce(p_from,date_trunc('month',today)::date);
  cutoff date := coalesce(p_to,today);
  reference jsonb;
  cost_run bigint;
  result jsonb;
  search_term text := nullif(btrim(p_search),'');
  filters jsonb := coalesce(p_filters,'{}'::jsonb);
  scoped boolean;
  matched_ids bigint[];
  missing_issue CONSTANT jsonb := '{"basis":"GROSS_RECORDED_ISSUE_REFERENCE","currency":"INR","status":"UNAVAILABLE","value":null,"observed_count":0,"qualified_count":0,"issue_codes":["NO_OBSERVED_ISSUE_EVIDENCE"]}';
BEGIN
  IF NOT app_private.ei_has_capability('role:ei-lens-production') THEN
    RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('summary','manufacturing','filling-packing','pipeline','exceptions')
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200
     OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 OR p_export IS NULL
     OR NOT isfinite(period_from) OR NOT isfinite(cutoff)
     OR period_from > cutoff OR cutoff > today
     OR (p_mode = 'pipeline' AND (p_from IS NOT NULL OR p_to IS NOT NULL)) THEN
    RAISE EXCEPTION 'Invalid production scope' USING ERRCODE='22023';
  END IF;
  PERFORM app_private.ei_production_validate_scope(search_term,filters);
  scoped := p_product_id IS NOT NULL OR search_term IS NOT NULL OR filters <> '{}'::jsonb;
  IF scoped THEN
    SELECT ARRAY(SELECT p.product_id FROM app_private.ei_production_product_catalogue p
      WHERE (p_product_id IS NULL OR p.product_id=p_product_id)
      AND app_private.ei_production_product_matches(p,search_term,filters)) INTO matched_ids;
  END IF;
  SELECT r.run_id,to_jsonb(r) INTO cost_run,reference
  FROM app_private.ei_production_cost_reference(cutoff) r;

  WITH receipts AS MATERIALIZED (
    SELECT r.* FROM app_private.ei_production_receipts(cutoff) r
    WHERE p_mode IN ('summary','manufacturing','filling-packing','exceptions')
      AND (NOT scoped OR r.product_id=ANY(matched_ids))
  ), period_receipts AS MATERIALIZED (
    SELECT r.*,
      CASE WHEN r.evidence_state IN ('RECORDED','MISSING_BMR','AMBIGUOUS_BMR','UOM_MISMATCH')
        THEN r.net_qty END AS recorded_qty,
      CASE WHEN r.evidence_state='RECORDED' AND r.uom=rate.base_uom
        THEN r.net_qty*rate.per_base END AS receipt_reference_value
    FROM receipts r
    LEFT JOIN app_private.ei_production_bulk_rate(cost_run) rate ON rate.product_id=r.product_id
    WHERE coalesce(r.receipt_date,r.evidence_date) BETWEEN period_from AND cutoff
       OR r.evidence_state='MISSING_DATE'
  ), cumulative AS (
    SELECT r.bmr_id, min(r.receipt_date) AS first_receipt_date,
      CASE WHEN bool_and(r.evidence_state IN ('RECORDED','REVERSED'))
           THEN sum(r.net_qty) END AS cumulative_recorded_qty
    FROM receipts r WHERE r.bmr_id IS NOT NULL GROUP BY r.bmr_id
  ), manufacturing AS (
    SELECT r.*, b.batch_size AS current_corrected_batch_size, b.uom AS bmr_uom,
      b.lifecycle_status, c.cumulative_recorded_qty,
      CASE WHEN change.id IS NULL THEN b.batch_size ELSE change.old_bmr_batch_size END AS corrected_batch_size,
      plan.batch_plan_batch_id, plan.plan_header_id, plan.planned_batch_size,
      plan.plan_status, plan.plan_status_observed_at,
      bom.process_loss_pct, plan.bmr_linked_at
    FROM period_receipts r
    LEFT JOIN public.bmr_details b ON b.id=r.bmr_id
    LEFT JOIN cumulative c ON c.bmr_id=b.id
    LEFT JOIN LATERAL (
      SELECT a.id,a.old_bmr_batch_size FROM public.bmr_administrative_corrections a
      WHERE a.old_bmr_id=b.id AND a.product_id=b.product_id AND a.status='COMPLETED'
        AND a.operation_type='CORRECT_BMR_SIZE' AND a.executed_at::date>cutoff
      ORDER BY a.executed_at,a.id LIMIT 1
    ) change ON true
    LEFT JOIN LATERAL (
      SELECT m.id AS batch_plan_batch_id,h.id AS plan_header_id,m.batch_size AS planned_batch_size,m.bmr_linked_at,
        h.updated_at AS plan_status_observed_at,
        CASE WHEN lower(h.status)='applied' AND h.updated_at::date>h.window_to THEN 'RETROSPECTIVELY_APPLIED'
             ELSE upper(h.status) END AS plan_status
      FROM public.batch_plan_batches m JOIN public.batch_plan_headers h ON h.id=m.header_id
      WHERE m.bmr_id=b.id AND m.product_id=b.product_id
      ORDER BY m.month_start DESC,m.id LIMIT 1
    ) plan ON true
    LEFT JOIN LATERAL (
      SELECT min(h.process_loss_pct) AS process_loss_pct
      FROM public.rm_bom_header h JOIN public.inv_uom u ON u.id=h.reference_output_uom_id
      WHERE h.product_id=r.product_id
        AND h.created_at::date<=c.first_receipt_date AND h.last_updated_at::date<=c.first_receipt_date
        AND h.reference_output_qty>0 AND h.process_loss_pct>=0 AND h.process_loss_pct<100
        AND u.code=b.uom
      HAVING count(*)=1
    ) bom ON true
    WHERE p_mode='manufacturing'
  ), sku_observations AS (
    SELECT s.event_id,s.work_log_id,s.event_sku_id,s.sku_id,s.product_id,s.batch_number,
      s.operational_date,s.event_type,s.measure,
      CASE WHEN correction.correction_id IS NULL THEN s.packs ELSE correction.old_count END AS packs,
      CASE WHEN correction.correction_id IS NOT NULL AND s.evidence_state IN ('RECORDED','INVALID_COUNT')
        THEN CASE WHEN correction.old_count>0 THEN 'RECORDED'
                  WHEN correction.old_count=0 THEN 'REVERSED'
                  ELSE 'REVIEW_SKU_CORRECTION' END
        ELSE s.evidence_state END AS evidence_state
    FROM app_private.ei_production_sku_operation_source s
    LEFT JOIN LATERAL (
      SELECT c.correction_id,c.old_count
      FROM app_private.mis_fg_pack_correction c
      WHERE c.event_sku_id=s.event_sku_id AND c.packaging_event_id=s.event_id AND c.sku_id=s.sku_id
        AND c.product_id=s.product_id AND c.corrected_at::date>cutoff
      ORDER BY c.corrected_at,c.correction_id LIMIT 1
    ) correction ON true
    WHERE p_mode IN ('summary','filling-packing','exceptions')
      AND (NOT scoped OR s.product_id=ANY(matched_ids))
      AND (s.operational_date BETWEEN period_from AND cutoff OR s.operational_date IS NULL)
  ), sku AS MATERIALIZED (
    SELECT s.*,
      CASE WHEN s.measure='FILLING' AND s.evidence_state='RECORDED' THEN
        CASE WHEN EXISTS (
          SELECT 1 FROM receipts r WHERE r.product_id=s.product_id AND r.batch_number=s.batch_number
            AND r.evidence_state='RECORDED' AND r.net_qty>0 AND r.receipt_date<=s.operational_date
        ) THEN 'BULK_RECEIPT_OBSERVED' ELSE 'BULK_RECEIPT_UNVERIFIED' END
      END AS manufacturing_coverage
    FROM sku_observations s
  ), pipeline_scope AS MATERIALIZED (
    SELECT b.*, identity.bmr_id AS resolved_bmr_id,
      'pipeline:'||jsonb_build_array(b.product_id,b.batch_number)::text AS pipeline_key
    FROM public.v_batch_canonical_in_process_keyed b
    LEFT JOIN app_private.ei_production_bmr_identity identity
      ON identity.product_id=b.product_id AND identity.bn=b.batch_number AND identity.matches=1
    WHERE p_mode='pipeline' AND (NOT scoped OR b.product_id=ANY(matched_ids))
  ), pipeline_page AS MATERIALIZED (
    SELECT b.* FROM pipeline_scope b ORDER BY b.pipeline_key COLLATE "C"
    OFFSET CASE WHEN p_export THEN 0 ELSE p_offset END
    LIMIT CASE WHEN NOT p_export THEN p_limit
      WHEN (SELECT count(*) FROM pipeline_scope)<=20000 THEN NULL ELSE 0 END
  ), issue_values AS MATERIALIZED (
    SELECT issue.* FROM app_private.ei_production_issue_values(
      cutoff,cost_run,ARRAY(SELECT DISTINCT b.resolved_bmr_id::bigint FROM pipeline_page b WHERE b.resolved_bmr_id IS NOT NULL)
    ) issue WHERE p_mode='pipeline'
  ), packed_stock AS (
    SELECT s.product_id,b.batch_number,count(*) AS observed_lines,
      count(rate.per_pack) AS valued_lines,sum(b.on_hand*rate.per_pack) AS covered_value
    FROM public.bottled_stock_on_hand b
    JOIN public.product_skus s ON s.id=b.sku_id
    JOIN pipeline_page page ON page.product_id=s.product_id AND page.batch_number=b.batch_number
    LEFT JOIN LATERAL (
      SELECT min(c.prime_cost_per_sku) AS per_pack
      FROM costing.sku_prime_cost_snapshot c
      WHERE c.refresh_run_id=cost_run AND c.sku_id=s.id AND c.product_id=s.product_id
        AND c.pack_size=s.pack_size AND c.pack_uom=s.uom AND c.prime_costing_status='READY'
        AND c.prime_cost_per_sku>0
      HAVING count(*)=1
    ) rate ON true
    WHERE p_mode='pipeline' AND b.on_hand>0 AND (NOT scoped OR s.product_id=ANY(matched_ids))
    GROUP BY 1,2
  ), pipeline AS (
    SELECT b.pipeline_key,b.product_id,b.product_name,b.batch_number,r.id::bigint AS bmr_id,b.primary_state,b.state_sources,
      b.base_uom_code,b.fg_bulk_on_hand_base_qty,b.bottled_on_hand_units,b.bottled_on_hand_base_qty,
      b.wip_started_on,b.wip_due_date,b.last_fg_bulk_updated,b.last_transfer_date,
      r.batch_size AS corrected_batch_size,r.uom AS bmr_uom,
      jsonb_build_object(
        'scope','CURRENT_BATCH','as_of_date',cutoff,'cost_reference',reference,
        'RM',coalesce(issue.evidence->'RM',missing_issue),
        'PM',coalesce(issue.evidence->'PM',missing_issue)
      ) AS material_issue_reference,
      jsonb_build_object(
        'basis','APPROVED_SKU_PRIME_COST','value',packed.covered_value,
        'observed_count',coalesce(packed.observed_lines,0),'qualified_count',coalesce(packed.valued_lines,0),
        'status',CASE WHEN coalesce(packed.valued_lines,0)=0 THEN 'UNAVAILABLE'
          WHEN packed.valued_lines<packed.observed_lines THEN 'PARTIAL' ELSE 'OBSERVED_LINES_VALUED' END
      ) AS packed_stock_reference,
      CASE WHEN b.base_uom_code=rate.base_uom AND rate.per_base IS NOT NULL THEN b.fg_bulk_on_hand_base_qty*rate.per_base END
        AS remaining_bulk_reference_value
    FROM pipeline_page b
    LEFT JOIN public.bmr_details r ON r.id=b.resolved_bmr_id AND r.product_id=b.product_id
    LEFT JOIN app_private.ei_production_bulk_rate(cost_run) rate ON rate.product_id=b.product_id
    LEFT JOIN issue_values issue ON issue.bmr_id=r.id
    LEFT JOIN packed_stock packed ON packed.product_id=b.product_id AND packed.batch_number=b.batch_number
    WHERE p_mode='pipeline' AND (NOT scoped OR b.product_id=ANY(matched_ids))
  ), plan_headers AS (
    SELECT h.id, h.plan_month, h.window_from, h.window_to, h.updated_at AS status_observed_at,
      CASE WHEN lower(h.status)='applied' AND h.updated_at::date>h.window_to THEN 'RETROSPECTIVELY_APPLIED'
           ELSE upper(h.status) END AS current_status,
      CASE WHEN h.updated_at::date<=cutoff THEN upper(h.status) ELSE 'UNVERIFIED_AS_OF' END AS status_as_of
    FROM public.batch_plan_headers h
    WHERE p_mode='summary' AND h.created_at::date<=cutoff
      AND h.window_from<=cutoff AND h.window_to>=period_from
      AND (NOT scoped OR EXISTS (
        SELECT 1 FROM public.batch_plan_batches m WHERE m.header_id=h.id AND m.product_id=ANY(matched_ids)))
  ), data AS (
    SELECT 'manufacturing:'||m.row_key AS row_key, to_jsonb(m)||jsonb_build_object(
      'standard_finished_qty', m.corrected_batch_size*(1-m.process_loss_pct/100),
      'planned_standard_finished_qty', m.planned_batch_size*(1-m.process_loss_pct/100),
      'actual_manufacturing_yield_pct', 100*m.cumulative_recorded_qty/
        nullif(m.corrected_batch_size*(1-m.process_loss_pct/100),0),
      'yield_basis','CUMULATIVE_QUALIFIED_RECEIPTS_AS_OF',
      'completion_status','NOT_CERTIFIED',
      'planned_standard_basis','CURRENT_MAPPING_WITH_APPLICABLE_BOM') AS detail
    FROM manufacturing m
    UNION ALL
    SELECT CASE WHEN s.event_id IS NULL THEN 'work-log:'||s.work_log_id
         ELSE 'sku:'||s.event_id||':'||coalesce(s.event_sku_id::text,'missing') END,to_jsonb(s)
    FROM sku s WHERE p_mode='filling-packing'
    UNION ALL
    SELECT b.pipeline_key,to_jsonb(b)-'pipeline_key' FROM pipeline b
    UNION ALL
    SELECT 'receipt:'||r.row_key,to_jsonb(r) FROM period_receipts r
    WHERE p_mode='exceptions' AND r.evidence_state NOT IN ('RECORDED','REVERSED')
    UNION ALL
    SELECT CASE WHEN s.event_id IS NULL THEN 'work-log:'||s.work_log_id
         ELSE 'sku:'||s.event_id||':'||coalesce(s.event_sku_id::text,'missing') END,to_jsonb(s)
    FROM sku s WHERE p_mode='exceptions'
      AND (s.evidence_state NOT IN ('RECORDED','REVERSED') OR s.manufacturing_coverage='BULK_RECEIPT_UNVERIFIED')
  ), ranked AS MATERIALIZED (
    SELECT d.row_key,d.detail||jsonb_build_object(
      'product_name',p.product_name,'category_id',p.category_id,'category_name',p.category_name,
      'sub_category_id',p.sub_category_id,'sub_category_name',p.sub_category_name,
      'group_id',p.group_id,'group_name',p.group_name,'sub_group_id',p.sub_group_id,'sub_group_name',p.sub_group_name,
      'sku_pack_size',s.pack_size,'sku_pack_uom',s.uom,
      'sku_name',CASE WHEN s.id IS NOT NULL AND p.product_name IS NOT NULL
        THEN concat_ws(' ',p.product_name,s.pack_size::text,s.uom) END
    ) AS detail,row_number() OVER (ORDER BY d.row_key COLLATE "C") AS ordinal
    FROM data d LEFT JOIN app_private.ei_production_product_catalogue p ON p.product_id=(d.detail->>'product_id')::bigint
    LEFT JOIN public.product_skus s ON s.id=(d.detail->>'sku_id')::bigint AND s.product_id=p.product_id
  ), receipt_uom AS (
    SELECT uom,sum(recorded_qty) AS recorded_qty,count(recorded_qty) AS receipt_count,
      count(DISTINCT bmr_id) FILTER (WHERE recorded_qty IS NOT NULL AND evidence_state='RECORDED') AS identified_batch_count
    FROM period_receipts WHERE recorded_qty IS NOT NULL GROUP BY uom
  ), sku_totals AS (
    SELECT measure,sum(packs) AS recorded_packs,count(*) AS sku_line_count
    FROM sku WHERE evidence_state='RECORDED' AND measure IN ('FILLING','FG_TRANSFER') GROUP BY measure
  ), tally AS (
    SELECT max(t.as_of_date) AS snapshot FROM public.tally_fg_transfer_voucher_lines t
    WHERE p_mode='summary' AND NOT scoped AND t.as_of_date<=cutoff
  ), book AS (
    SELECT tally.snapshot,sum(t.transfer_amount) AS book_amount,count(t.as_of_date) AS line_count,
      count(t.transfer_amount) AS amount_line_count
    FROM tally LEFT JOIN public.tally_fg_transfer_voucher_lines t ON t.as_of_date=tally.snapshot
      AND t.voucher_date BETWEEN period_from AND cutoff
      AND t.is_cancelled IS FALSE AND t.is_optional IS FALSE GROUP BY tally.snapshot
  ), row_count AS (
    SELECT CASE WHEN p_mode='pipeline' THEN (SELECT count(*) FROM pipeline_scope)
      ELSE (SELECT count(*) FROM ranked) END AS total
  )
  SELECT jsonb_build_object(
    'mode',p_mode,'period_from',CASE WHEN p_mode<>'pipeline' THEN period_from END,
    'as_of_date',cutoff,'product_id',p_product_id,'search',search_term,'filters',filters,'currency','INR','cost_reference',reference,
    'coverage','OBSERVED_SOURCE_EVIDENCE','plan_achievement_pct',NULL,
    'total_rows',n.total,'has_more',NOT p_export AND n.total>p_offset+p_limit,
    'export_scope',CASE WHEN NOT p_export THEN 'CURRENT_PAGE_ONLY'
      WHEN n.total<=20000 THEN 'ALL_FILTERED' ELSE 'LIMIT_EXCEEDED' END,
    'rows',coalesce((SELECT jsonb_agg(x.detail||jsonb_build_object('row_key',x.row_key) ORDER BY ordinal)
      FROM ranked x WHERE p_mode='pipeline' OR (p_export AND n.total<=20000)
        OR (NOT p_export AND ordinal>p_offset AND ordinal<=p_offset+p_limit)),'[]'::jsonb)
  ) || CASE WHEN p_mode='summary' THEN jsonb_build_object(
    'receipt_quantities',coalesce((SELECT jsonb_agg(to_jsonb(u) ORDER BY u.uom) FROM receipt_uom u),'[]'),
    'identified_batch_count',(SELECT count(DISTINCT r.bmr_id) FROM period_receipts r WHERE r.evidence_state='RECORDED'),
    'sku_operations',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.measure) FROM sku_totals s),'[]'),
    'plans',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.window_from,h.id) FROM plan_headers h),'[]'),
    'receipt_reference_value',(SELECT sum(receipt_reference_value) FROM period_receipts),
    'receipt_reference_valued_count',(SELECT count(receipt_reference_value) FROM period_receipts),
    'receipt_reference_observed_count',(SELECT count(*) FROM period_receipts),
    'receipt_reference_basis','APPROVED_BULK_REFERENCE_RM_STORES_PM_EXCLUDED',
    'receipt_reference_status',(SELECT CASE
      WHEN count(receipt_reference_value)=0 THEN 'UNAVAILABLE'
      WHEN count(receipt_reference_value)<count(*) FILTER (WHERE evidence_state<>'REVERSED') THEN 'PARTIAL'
      ELSE 'OBSERVED_LINES_VALUED' END FROM period_receipts),
    'tally_transfer',(SELECT to_jsonb(b)||jsonb_build_object('reconciliation_status',CASE WHEN scoped THEN 'UNAVAILABLE' ELSE 'NOT_CHECKED_BY_BOOK_TOTAL' END,'scope_reason',CASE WHEN scoped THEN 'ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE' END) FROM book b)
  ) ELSE '{}'::jsonb END
  || CASE WHEN p_mode IN ('summary','exceptions') THEN jsonb_build_object(
    'observed_receipt_groups',(SELECT count(*) FROM period_receipts),
    'observed_sku_rows',(SELECT count(*) FROM sku)
  ) ELSE '{}'::jsonb END INTO result FROM row_count n;
  RETURN result;
END
$$;

REVOKE ALL ON FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean,text,jsonb)
  TO authenticated;
 THEN
     RAISE EXCEPTION 'Invalid production classification filter' USING ERRCODE='22023';
   END IF;
 END LOOP;
END $$;

CREATE FUNCTION app_private.ei_production_product_matches(p app_private.ei_production_product_catalogue,q text,f jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT (q IS NULL OR strpos(lower(p.product_name),lower(q))>0)
 AND (NOT f?'category_id' OR coalesce(p.category_id,0)=(f->>'category_id')::bigint)
 AND (NOT f?'sub_category_id' OR coalesce(p.sub_category_id,0)=(f->>'sub_category_id')::bigint)
 AND (NOT f?'group_id' OR coalesce(p.group_id,0)=(f->>'group_id')::bigint)
 AND (NOT f?'sub_group_id' OR coalesce(p.sub_group_id,0)=(f->>'sub_group_id')::bigint)
$$;
REVOKE ALL ON FUNCTION app_private.ei_production_validate_scope(text,jsonb),app_private.ei_production_product_matches(app_private.ei_production_product_catalogue,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.ei_production_product_lookup(p_search text DEFAULT NULL,p_filters jsonb DEFAULT '{}'::jsonb,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE q text:=nullif(btrim(p_search),''); f jsonb:=coalesce(p_filters,'{}'::jsonb); result jsonb;
BEGIN
 IF NOT app_private.ei_has_capability('role:ei-lens-production') THEN RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501'; END IF;
 PERFORM app_private.ei_production_validate_scope(q,f);
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 THEN RAISE EXCEPTION 'Invalid lookup page' USING ERRCODE='22023'; END IF;
 WITH matched AS MATERIALIZED (
 SELECT p.* FROM app_private.ei_production_product_catalogue p
 WHERE app_private.ei_production_product_matches(p,q,f)
 ), page AS (
 SELECT * FROM matched ORDER BY lower(product_name) COLLATE "C",product_id LIMIT p_limit OFFSET p_offset
 ), hierarchy AS (
 SELECT DISTINCT category_id,category_name,sub_category_id,sub_category_name,group_id,group_name,sub_group_id,sub_group_name FROM app_private.ei_production_product_catalogue
 )
 SELECT jsonb_build_object('search',q,'filters',f,'total_rows',(SELECT count(*) FROM matched),
 'rows',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY lower(p.product_name) COLLATE "C",p.product_id) FROM page p),'[]'::jsonb),
 'hierarchy',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.category_id,h.sub_category_id,h.group_id,h.sub_group_id) FROM hierarchy h),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.ei_production_product_lookup(text,jsonb,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ei_production_product_lookup(text,jsonb,integer,integer) TO authenticated;

DROP FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean);
CREATE FUNCTION public.ei_production_performance(
  p_mode text, p_from date DEFAULT NULL, p_to date DEFAULT NULL,
  p_product_id bigint DEFAULT NULL, p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0, p_export boolean DEFAULT false,
  p_search text DEFAULT NULL, p_filters jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET timezone = 'Asia/Kolkata'
AS $$
DECLARE
  today date := current_date;
  period_from date := coalesce(p_from,date_trunc('month',today)::date);
  cutoff date := coalesce(p_to,today);
  reference jsonb;
  cost_run bigint;
  result jsonb;
  search_term text := nullif(btrim(p_search),'');
  filters jsonb := coalesce(p_filters,'{}'::jsonb);
  scoped boolean;
  matched_ids bigint[];
  missing_issue CONSTANT jsonb := '{"basis":"GROSS_RECORDED_ISSUE_REFERENCE","currency":"INR","status":"UNAVAILABLE","value":null,"observed_count":0,"qualified_count":0,"issue_codes":["NO_OBSERVED_ISSUE_EVIDENCE"]}';
BEGIN
  IF NOT app_private.ei_has_capability('role:ei-lens-production') THEN
    RAISE EXCEPTION 'Executive access denied' USING ERRCODE='42501';
  END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('summary','manufacturing','filling-packing','pipeline','exceptions')
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200
     OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 OR p_export IS NULL
     OR NOT isfinite(period_from) OR NOT isfinite(cutoff)
     OR period_from > cutoff OR cutoff > today
     OR (p_mode = 'pipeline' AND (p_from IS NOT NULL OR p_to IS NOT NULL)) THEN
    RAISE EXCEPTION 'Invalid production scope' USING ERRCODE='22023';
  END IF;
  PERFORM app_private.ei_production_validate_scope(search_term,filters);
  scoped := p_product_id IS NOT NULL OR search_term IS NOT NULL OR filters <> '{}'::jsonb;
  IF scoped THEN
    SELECT ARRAY(SELECT p.product_id FROM app_private.ei_production_product_catalogue p
      WHERE (p_product_id IS NULL OR p.product_id=p_product_id)
      AND app_private.ei_production_product_matches(p,search_term,filters)) INTO matched_ids;
  END IF;
  SELECT r.run_id,to_jsonb(r) INTO cost_run,reference
  FROM app_private.ei_production_cost_reference(cutoff) r;

  WITH receipts AS MATERIALIZED (
    SELECT r.* FROM app_private.ei_production_receipts(cutoff) r
    WHERE p_mode IN ('summary','manufacturing','filling-packing','exceptions')
      AND (NOT scoped OR r.product_id=ANY(matched_ids))
  ), period_receipts AS MATERIALIZED (
    SELECT r.*,
      CASE WHEN r.evidence_state IN ('RECORDED','MISSING_BMR','AMBIGUOUS_BMR','UOM_MISMATCH')
        THEN r.net_qty END AS recorded_qty,
      CASE WHEN r.evidence_state='RECORDED' AND r.uom=rate.base_uom
        THEN r.net_qty*rate.per_base END AS receipt_reference_value
    FROM receipts r
    LEFT JOIN app_private.ei_production_bulk_rate(cost_run) rate ON rate.product_id=r.product_id
    WHERE coalesce(r.receipt_date,r.evidence_date) BETWEEN period_from AND cutoff
       OR r.evidence_state='MISSING_DATE'
  ), cumulative AS (
    SELECT r.bmr_id, min(r.receipt_date) AS first_receipt_date,
      CASE WHEN bool_and(r.evidence_state IN ('RECORDED','REVERSED'))
           THEN sum(r.net_qty) END AS cumulative_recorded_qty
    FROM receipts r WHERE r.bmr_id IS NOT NULL GROUP BY r.bmr_id
  ), manufacturing AS (
    SELECT r.*, b.batch_size AS current_corrected_batch_size, b.uom AS bmr_uom,
      b.lifecycle_status, c.cumulative_recorded_qty,
      CASE WHEN change.id IS NULL THEN b.batch_size ELSE change.old_bmr_batch_size END AS corrected_batch_size,
      plan.batch_plan_batch_id, plan.plan_header_id, plan.planned_batch_size,
      plan.plan_status, plan.plan_status_observed_at,
      bom.process_loss_pct, plan.bmr_linked_at
    FROM period_receipts r
    LEFT JOIN public.bmr_details b ON b.id=r.bmr_id
    LEFT JOIN cumulative c ON c.bmr_id=b.id
    LEFT JOIN LATERAL (
      SELECT a.id,a.old_bmr_batch_size FROM public.bmr_administrative_corrections a
      WHERE a.old_bmr_id=b.id AND a.product_id=b.product_id AND a.status='COMPLETED'
        AND a.operation_type='CORRECT_BMR_SIZE' AND a.executed_at::date>cutoff
      ORDER BY a.executed_at,a.id LIMIT 1
    ) change ON true
    LEFT JOIN LATERAL (
      SELECT m.id AS batch_plan_batch_id,h.id AS plan_header_id,m.batch_size AS planned_batch_size,m.bmr_linked_at,
        h.updated_at AS plan_status_observed_at,
        CASE WHEN lower(h.status)='applied' AND h.updated_at::date>h.window_to THEN 'RETROSPECTIVELY_APPLIED'
             ELSE upper(h.status) END AS plan_status
      FROM public.batch_plan_batches m JOIN public.batch_plan_headers h ON h.id=m.header_id
      WHERE m.bmr_id=b.id AND m.product_id=b.product_id
      ORDER BY m.month_start DESC,m.id LIMIT 1
    ) plan ON true
    LEFT JOIN LATERAL (
      SELECT min(h.process_loss_pct) AS process_loss_pct
      FROM public.rm_bom_header h JOIN public.inv_uom u ON u.id=h.reference_output_uom_id
      WHERE h.product_id=r.product_id
        AND h.created_at::date<=c.first_receipt_date AND h.last_updated_at::date<=c.first_receipt_date
        AND h.reference_output_qty>0 AND h.process_loss_pct>=0 AND h.process_loss_pct<100
        AND u.code=b.uom
      HAVING count(*)=1
    ) bom ON true
    WHERE p_mode='manufacturing'
  ), sku_observations AS (
    SELECT s.event_id,s.work_log_id,s.event_sku_id,s.sku_id,s.product_id,s.batch_number,
      s.operational_date,s.event_type,s.measure,
      CASE WHEN correction.correction_id IS NULL THEN s.packs ELSE correction.old_count END AS packs,
      CASE WHEN correction.correction_id IS NOT NULL AND s.evidence_state IN ('RECORDED','INVALID_COUNT')
        THEN CASE WHEN correction.old_count>0 THEN 'RECORDED'
                  WHEN correction.old_count=0 THEN 'REVERSED'
                  ELSE 'REVIEW_SKU_CORRECTION' END
        ELSE s.evidence_state END AS evidence_state
    FROM app_private.ei_production_sku_operation_source s
    LEFT JOIN LATERAL (
      SELECT c.correction_id,c.old_count
      FROM app_private.mis_fg_pack_correction c
      WHERE c.event_sku_id=s.event_sku_id AND c.packaging_event_id=s.event_id AND c.sku_id=s.sku_id
        AND c.product_id=s.product_id AND c.corrected_at::date>cutoff
      ORDER BY c.corrected_at,c.correction_id LIMIT 1
    ) correction ON true
    WHERE p_mode IN ('summary','filling-packing','exceptions')
      AND (NOT scoped OR s.product_id=ANY(matched_ids))
      AND (s.operational_date BETWEEN period_from AND cutoff OR s.operational_date IS NULL)
  ), sku AS MATERIALIZED (
    SELECT s.*,
      CASE WHEN s.measure='FILLING' AND s.evidence_state='RECORDED' THEN
        CASE WHEN EXISTS (
          SELECT 1 FROM receipts r WHERE r.product_id=s.product_id AND r.batch_number=s.batch_number
            AND r.evidence_state='RECORDED' AND r.net_qty>0 AND r.receipt_date<=s.operational_date
        ) THEN 'BULK_RECEIPT_OBSERVED' ELSE 'BULK_RECEIPT_UNVERIFIED' END
      END AS manufacturing_coverage
    FROM sku_observations s
  ), pipeline_scope AS MATERIALIZED (
    SELECT b.*, identity.bmr_id AS resolved_bmr_id,
      'pipeline:'||jsonb_build_array(b.product_id,b.batch_number)::text AS pipeline_key
    FROM public.v_batch_canonical_in_process_keyed b
    LEFT JOIN app_private.ei_production_bmr_identity identity
      ON identity.product_id=b.product_id AND identity.bn=b.batch_number AND identity.matches=1
    WHERE p_mode='pipeline' AND (NOT scoped OR b.product_id=ANY(matched_ids))
  ), pipeline_page AS MATERIALIZED (
    SELECT b.* FROM pipeline_scope b ORDER BY b.pipeline_key COLLATE "C"
    OFFSET CASE WHEN p_export THEN 0 ELSE p_offset END
    LIMIT CASE WHEN NOT p_export THEN p_limit
      WHEN (SELECT count(*) FROM pipeline_scope)<=20000 THEN NULL ELSE 0 END
  ), issue_values AS MATERIALIZED (
    SELECT issue.* FROM app_private.ei_production_issue_values(
      cutoff,cost_run,ARRAY(SELECT DISTINCT b.resolved_bmr_id::bigint FROM pipeline_page b WHERE b.resolved_bmr_id IS NOT NULL)
    ) issue WHERE p_mode='pipeline'
  ), packed_stock AS (
    SELECT s.product_id,b.batch_number,count(*) AS observed_lines,
      count(rate.per_pack) AS valued_lines,sum(b.on_hand*rate.per_pack) AS covered_value
    FROM public.bottled_stock_on_hand b
    JOIN public.product_skus s ON s.id=b.sku_id
    JOIN pipeline_page page ON page.product_id=s.product_id AND page.batch_number=b.batch_number
    LEFT JOIN LATERAL (
      SELECT min(c.prime_cost_per_sku) AS per_pack
      FROM costing.sku_prime_cost_snapshot c
      WHERE c.refresh_run_id=cost_run AND c.sku_id=s.id AND c.product_id=s.product_id
        AND c.pack_size=s.pack_size AND c.pack_uom=s.uom AND c.prime_costing_status='READY'
        AND c.prime_cost_per_sku>0
      HAVING count(*)=1
    ) rate ON true
    WHERE p_mode='pipeline' AND b.on_hand>0 AND (NOT scoped OR s.product_id=ANY(matched_ids))
    GROUP BY 1,2
  ), pipeline AS (
    SELECT b.pipeline_key,b.product_id,b.product_name,b.batch_number,r.id::bigint AS bmr_id,b.primary_state,b.state_sources,
      b.base_uom_code,b.fg_bulk_on_hand_base_qty,b.bottled_on_hand_units,b.bottled_on_hand_base_qty,
      b.wip_started_on,b.wip_due_date,b.last_fg_bulk_updated,b.last_transfer_date,
      r.batch_size AS corrected_batch_size,r.uom AS bmr_uom,
      jsonb_build_object(
        'scope','CURRENT_BATCH','as_of_date',cutoff,'cost_reference',reference,
        'RM',coalesce(issue.evidence->'RM',missing_issue),
        'PM',coalesce(issue.evidence->'PM',missing_issue)
      ) AS material_issue_reference,
      jsonb_build_object(
        'basis','APPROVED_SKU_PRIME_COST','value',packed.covered_value,
        'observed_count',coalesce(packed.observed_lines,0),'qualified_count',coalesce(packed.valued_lines,0),
        'status',CASE WHEN coalesce(packed.valued_lines,0)=0 THEN 'UNAVAILABLE'
          WHEN packed.valued_lines<packed.observed_lines THEN 'PARTIAL' ELSE 'OBSERVED_LINES_VALUED' END
      ) AS packed_stock_reference,
      CASE WHEN b.base_uom_code=rate.base_uom AND rate.per_base IS NOT NULL THEN b.fg_bulk_on_hand_base_qty*rate.per_base END
        AS remaining_bulk_reference_value
    FROM pipeline_page b
    LEFT JOIN public.bmr_details r ON r.id=b.resolved_bmr_id AND r.product_id=b.product_id
    LEFT JOIN app_private.ei_production_bulk_rate(cost_run) rate ON rate.product_id=b.product_id
    LEFT JOIN issue_values issue ON issue.bmr_id=r.id
    LEFT JOIN packed_stock packed ON packed.product_id=b.product_id AND packed.batch_number=b.batch_number
    WHERE p_mode='pipeline' AND (NOT scoped OR b.product_id=ANY(matched_ids))
  ), plan_headers AS (
    SELECT h.id, h.plan_month, h.window_from, h.window_to, h.updated_at AS status_observed_at,
      CASE WHEN lower(h.status)='applied' AND h.updated_at::date>h.window_to THEN 'RETROSPECTIVELY_APPLIED'
           ELSE upper(h.status) END AS current_status,
      CASE WHEN h.updated_at::date<=cutoff THEN upper(h.status) ELSE 'UNVERIFIED_AS_OF' END AS status_as_of
    FROM public.batch_plan_headers h
    WHERE p_mode='summary' AND h.created_at::date<=cutoff
      AND h.window_from<=cutoff AND h.window_to>=period_from
      AND (NOT scoped OR EXISTS (
        SELECT 1 FROM public.batch_plan_batches m WHERE m.header_id=h.id AND m.product_id=ANY(matched_ids)))
  ), data AS (
    SELECT 'manufacturing:'||m.row_key AS row_key, to_jsonb(m)||jsonb_build_object(
      'standard_finished_qty', m.corrected_batch_size*(1-m.process_loss_pct/100),
      'planned_standard_finished_qty', m.planned_batch_size*(1-m.process_loss_pct/100),
      'actual_manufacturing_yield_pct', 100*m.cumulative_recorded_qty/
        nullif(m.corrected_batch_size*(1-m.process_loss_pct/100),0),
      'yield_basis','CUMULATIVE_QUALIFIED_RECEIPTS_AS_OF',
      'completion_status','NOT_CERTIFIED',
      'planned_standard_basis','CURRENT_MAPPING_WITH_APPLICABLE_BOM') AS detail
    FROM manufacturing m
    UNION ALL
    SELECT CASE WHEN s.event_id IS NULL THEN 'work-log:'||s.work_log_id
         ELSE 'sku:'||s.event_id||':'||coalesce(s.event_sku_id::text,'missing') END,to_jsonb(s)
    FROM sku s WHERE p_mode='filling-packing'
    UNION ALL
    SELECT b.pipeline_key,to_jsonb(b)-'pipeline_key' FROM pipeline b
    UNION ALL
    SELECT 'receipt:'||r.row_key,to_jsonb(r) FROM period_receipts r
    WHERE p_mode='exceptions' AND r.evidence_state NOT IN ('RECORDED','REVERSED')
    UNION ALL
    SELECT CASE WHEN s.event_id IS NULL THEN 'work-log:'||s.work_log_id
         ELSE 'sku:'||s.event_id||':'||coalesce(s.event_sku_id::text,'missing') END,to_jsonb(s)
    FROM sku s WHERE p_mode='exceptions'
      AND (s.evidence_state NOT IN ('RECORDED','REVERSED') OR s.manufacturing_coverage='BULK_RECEIPT_UNVERIFIED')
  ), ranked AS MATERIALIZED (
    SELECT d.row_key,d.detail||jsonb_build_object(
      'product_name',p.product_name,'category_id',p.category_id,'category_name',p.category_name,
      'sub_category_id',p.sub_category_id,'sub_category_name',p.sub_category_name,
      'group_id',p.group_id,'group_name',p.group_name,'sub_group_id',p.sub_group_id,'sub_group_name',p.sub_group_name,
      'sku_pack_size',s.pack_size,'sku_pack_uom',s.uom,
      'sku_name',CASE WHEN s.id IS NOT NULL AND p.product_name IS NOT NULL
        THEN concat_ws(' ',p.product_name,s.pack_size::text,s.uom) END
    ) AS detail,row_number() OVER (ORDER BY d.row_key COLLATE "C") AS ordinal
    FROM data d LEFT JOIN app_private.ei_production_product_catalogue p ON p.product_id=(d.detail->>'product_id')::bigint
    LEFT JOIN public.product_skus s ON s.id=(d.detail->>'sku_id')::bigint AND s.product_id=p.product_id
  ), receipt_uom AS (
    SELECT uom,sum(recorded_qty) AS recorded_qty,count(recorded_qty) AS receipt_count,
      count(DISTINCT bmr_id) FILTER (WHERE recorded_qty IS NOT NULL AND evidence_state='RECORDED') AS identified_batch_count
    FROM period_receipts WHERE recorded_qty IS NOT NULL GROUP BY uom
  ), sku_totals AS (
    SELECT measure,sum(packs) AS recorded_packs,count(*) AS sku_line_count
    FROM sku WHERE evidence_state='RECORDED' AND measure IN ('FILLING','FG_TRANSFER') GROUP BY measure
  ), tally AS (
    SELECT max(t.as_of_date) AS snapshot FROM public.tally_fg_transfer_voucher_lines t
    WHERE p_mode='summary' AND NOT scoped AND t.as_of_date<=cutoff
  ), book AS (
    SELECT tally.snapshot,sum(t.transfer_amount) AS book_amount,count(t.as_of_date) AS line_count,
      count(t.transfer_amount) AS amount_line_count
    FROM tally LEFT JOIN public.tally_fg_transfer_voucher_lines t ON t.as_of_date=tally.snapshot
      AND t.voucher_date BETWEEN period_from AND cutoff
      AND t.is_cancelled IS FALSE AND t.is_optional IS FALSE GROUP BY tally.snapshot
  ), row_count AS (
    SELECT CASE WHEN p_mode='pipeline' THEN (SELECT count(*) FROM pipeline_scope)
      ELSE (SELECT count(*) FROM ranked) END AS total
  )
  SELECT jsonb_build_object(
    'mode',p_mode,'period_from',CASE WHEN p_mode<>'pipeline' THEN period_from END,
    'as_of_date',cutoff,'product_id',p_product_id,'search',search_term,'filters',filters,'currency','INR','cost_reference',reference,
    'coverage','OBSERVED_SOURCE_EVIDENCE','plan_achievement_pct',NULL,
    'total_rows',n.total,'has_more',NOT p_export AND n.total>p_offset+p_limit,
    'export_scope',CASE WHEN NOT p_export THEN 'CURRENT_PAGE_ONLY'
      WHEN n.total<=20000 THEN 'ALL_FILTERED' ELSE 'LIMIT_EXCEEDED' END,
    'rows',coalesce((SELECT jsonb_agg(x.detail||jsonb_build_object('row_key',x.row_key) ORDER BY ordinal)
      FROM ranked x WHERE p_mode='pipeline' OR (p_export AND n.total<=20000)
        OR (NOT p_export AND ordinal>p_offset AND ordinal<=p_offset+p_limit)),'[]'::jsonb)
  ) || CASE WHEN p_mode='summary' THEN jsonb_build_object(
    'receipt_quantities',coalesce((SELECT jsonb_agg(to_jsonb(u) ORDER BY u.uom) FROM receipt_uom u),'[]'),
    'identified_batch_count',(SELECT count(DISTINCT r.bmr_id) FROM period_receipts r WHERE r.evidence_state='RECORDED'),
    'sku_operations',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.measure) FROM sku_totals s),'[]'),
    'plans',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.window_from,h.id) FROM plan_headers h),'[]'),
    'receipt_reference_value',(SELECT sum(receipt_reference_value) FROM period_receipts),
    'receipt_reference_valued_count',(SELECT count(receipt_reference_value) FROM period_receipts),
    'receipt_reference_observed_count',(SELECT count(*) FROM period_receipts),
    'receipt_reference_basis','APPROVED_BULK_REFERENCE_RM_STORES_PM_EXCLUDED',
    'receipt_reference_status',(SELECT CASE
      WHEN count(receipt_reference_value)=0 THEN 'UNAVAILABLE'
      WHEN count(receipt_reference_value)<count(*) FILTER (WHERE evidence_state<>'REVERSED') THEN 'PARTIAL'
      ELSE 'OBSERVED_LINES_VALUED' END FROM period_receipts),
    'tally_transfer',(SELECT to_jsonb(b)||jsonb_build_object('reconciliation_status',CASE WHEN scoped THEN 'UNAVAILABLE' ELSE 'NOT_CHECKED_BY_BOOK_TOTAL' END,'scope_reason',CASE WHEN scoped THEN 'ALL_PRODUCT_BOOK_SNAPSHOT_NOT_ATTRIBUTABLE' END) FROM book b)
  ) ELSE '{}'::jsonb END
  || CASE WHEN p_mode IN ('summary','exceptions') THEN jsonb_build_object(
    'observed_receipt_groups',(SELECT count(*) FROM period_receipts),
    'observed_sku_rows',(SELECT count(*) FROM sku)
  ) ELSE '{}'::jsonb END INTO result FROM row_count n;
  RETURN result;
END
$$;

REVOKE ALL ON FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ei_production_performance(text,date,date,bigint,integer,integer,boolean,text,jsonb)
  TO authenticated;
