-- Independent active-batch material evidence, read-only engineering diagnostic.
-- Not a readiness verdict. No stock promises, no physical-stop inference.
-- Every active product/batch has one row; book stock is dated, not a physical count.
WITH active AS MATERIALIZED (
  SELECT product_id,batch_number,max(product_name) product_name,
         count(*) pipeline_rows,min(primary_state) primary_state,
         min(batch_uom) batch_uom,min(batch_size_declared) batch_size,
         min(fg_bulk_on_hand_base_qty) bulk_qty
  FROM public.v_batch_canonical_in_process_keyed
  WHERE primary_state <> 'TRANSFERRED_ONLY'
  GROUP BY product_id,batch_number
), bmr AS MATERIALIZED (
  SELECT a.product_id,a.batch_number,count(b.id) bmr_matches,
         count(b.id) FILTER (WHERE b.lifecycle_status='ACTIVE') active_bmr_matches,
         min(b.id) bmr_id,min(b.uom) bmr_uom,min(b.batch_size) bmr_size
  FROM active a LEFT JOIN public.bmr_details b ON b.product_id=a.product_id AND b.bn=a.batch_number
  GROUP BY 1,2
), activity AS MATERIALIZED (
  SELECT a.product_id,a.batch_number,array_agg(DISTINCT w.activity ORDER BY w.activity)
         FILTER (WHERE w.activity IS NOT NULL) activities
  FROM active a LEFT JOIN public.v_wip_batches w ON w.product_id=a.product_id AND w.batch_number=a.batch_number
  GROUP BY 1,2
), bom AS MATERIALIZED (
  SELECT a.product_id,a.batch_number,count(DISTINCT h.id) rm_bom_count,
         count(l.stock_item_id) rm_bom_lines,
         count(*) FILTER (WHERE h.id IS NOT NULL AND (h.reference_output_qty IS NULL OR h.reference_output_qty<=0
           OR lower(trim(u.code)) IS DISTINCT FROM lower(trim(b.bmr_uom)))) invalid_reference_lines
  FROM active a JOIN bmr b USING(product_id,batch_number)
  LEFT JOIN public.rm_bom_header h ON h.product_id=a.product_id
  LEFT JOIN public.inv_uom u ON u.id=h.reference_output_uom_id
  LEFT JOIN public.rm_bom_line l ON l.rm_bom_id=h.id
  GROUP BY 1,2
), sku AS MATERIALIZED (
  SELECT a.product_id,a.batch_number,count(DISTINCT s.id) active_skus,
         count(DISTINCT s.id) FILTER (WHERE r.qty_required_unit_final>0 AND NOT r.is_optional) skus_with_mandatory_pm,
         min(s.pack_size*p.conversion_to_base) FILTER (WHERE s.pack_size*p.conversion_to_base>0) min_pack_base
  FROM active a JOIN public.products p ON p.id=a.product_id
  LEFT JOIN public.product_skus s ON s.product_id=a.product_id AND s.is_active
  LEFT JOIN public.v_sku_plm_requirement_unit r ON r.sku_id=s.id
  GROUP BY 1,2
), stock AS MATERIALIZED (
  SELECT inv_stock_item_id, source_kind,count(*) stock_rows,min(qty_value) book_qty
  FROM public.v_stock_current_by_item WHERE source_kind IN ('rm','plm') GROUP BY 1,2
), rm_source AS MATERIALIZED (
  SELECT m.product_id,m.batch_number,m.rm_stock_item_id,m.rm_uom,
         count(*) source_rows, min(m.planned_rm_qty) planned_qty,min(m.issued_rm_qty) issued_qty,
         min(m.remaining_rm_qty) pending_qty,
         bool_or(m.planned_rm_qty>0 AND NOT m.is_optional_rm AND m.rm_procurement_mode='stock_required') mandatory,
         bool_or(m.has_unassigned_issues OR m.allocation_approx) issue_problem,
         bool_or(m.batch_id IS DISTINCT FROM b.bmr_id) bmr_mismatch,
         bool_or(lower(trim(m.rm_uom)) IS DISTINCT FROM lower(trim(u.code))) unit_mismatch
  FROM active a JOIN bmr b USING(product_id,batch_number)
  JOIN public.v_mrp_rm_by_batch m ON m.product_id=a.product_id AND m.batch_number=a.batch_number
  LEFT JOIN public.inv_stock_item i ON i.id=m.rm_stock_item_id LEFT JOIN public.inv_uom u ON u.id=i.default_uom_id
  GROUP BY 1,2,3,4
), rm AS MATERIALIZED (
  SELECT r.product_id,r.batch_number,
         count(*) rm_source_lines,count(*) FILTER (WHERE mandatory) rm_mandatory_lines,
         bool_or(issue_problem) rm_issue_problem,bool_or(bmr_mismatch) rm_bmr_mismatch,
         bool_or(unit_mismatch) rm_unit_mismatch,
         bool_or(source_rows<>1) rm_duplicate_line,
         count(*) FILTER (WHERE mandatory AND pending_qty>0 AND s.stock_rows IS NULL) rm_absent_book_lines,
         count(*) FILTER (WHERE mandatory AND pending_qty>0 AND s.book_qty<0) rm_negative_book_lines,
         count(*) FILTER (WHERE mandatory AND pending_qty>0 AND source_rows=1 AND NOT issue_problem
           AND NOT bmr_mismatch AND NOT unit_mismatch AND s.stock_rows=1 AND s.book_qty>=0 AND s.book_qty<pending_qty) rm_candidate_book_deficit_lines
  FROM rm_source r LEFT JOIN stock s ON s.inv_stock_item_id=r.rm_stock_item_id AND s.source_kind='rm'
  GROUP BY 1,2
), pm AS MATERIALIZED (
  SELECT m.product_id,m.batch_number,count(*) pm_source_lines,
         count(*) FILTER (WHERE planned_pm_qty_issue>0 AND NOT is_optional_pm) pm_mandatory_lines,
         array_agg(DISTINCT mode_used ORDER BY mode_used) pm_plan_modes,
         bool_or(allocation_approx_present) pm_issue_approx,
         count(*) FILTER (WHERE NOT is_optional_pm AND remaining_pm_qty_issue>0 AND s.stock_rows IS NULL) pm_absent_book_lines,
         count(*) FILTER (WHERE NOT is_optional_pm AND remaining_pm_qty_issue>0 AND s.book_qty<0) pm_negative_book_lines
  FROM active a JOIN public.v_mrp_pm_by_batch_issue_ready m USING(product_id,batch_number)
  LEFT JOIN stock s ON s.inv_stock_item_id=m.pm_stock_item_id AND s.source_kind='plm'
  GROUP BY 1,2
), coverage AS (
 SELECT a.*,b.bmr_matches,b.active_bmr_matches,b.bmr_id,b.bmr_uom,b.bmr_size,ac.activities,
        bo.rm_bom_count,bo.rm_bom_lines,bo.invalid_reference_lines,
        coalesce(r.rm_source_lines,0) rm_source_lines,coalesce(r.rm_mandatory_lines,0) rm_mandatory_lines,
        r.rm_issue_problem,r.rm_bmr_mismatch,r.rm_unit_mismatch,r.rm_duplicate_line,
        r.rm_absent_book_lines,r.rm_negative_book_lines,r.rm_candidate_book_deficit_lines,
        sk.active_skus,sk.skus_with_mandatory_pm,sk.min_pack_base,
        coalesce(p.pm_source_lines,0) pm_source_lines,coalesce(p.pm_mandatory_lines,0) pm_mandatory_lines,
        p.pm_plan_modes,p.pm_issue_approx,p.pm_absent_book_lines,p.pm_negative_book_lines,
        CASE WHEN a.pipeline_rows<>1 OR b.bmr_matches<>1 OR b.active_bmr_matches<>1 THEN 'IDENTITY_EXCEPTION'
             WHEN bo.rm_bom_count<>1 OR bo.rm_bom_lines=0 THEN 'BOM_EVIDENCE_MISSING'
             WHEN bo.invalid_reference_lines>0 THEN 'BOM_REFERENCE_EXCEPTION'
             WHEN a.primary_state IN ('FG_BULK','BOTTLED') THEN 'HISTORICAL_RM_NOT_CURRENT_STAGE'
             WHEN a.primary_state IN ('WIP','MIXED') THEN 'CURRENT_ACTIVITY_PENDING_RM_NOT_ESTABLISHED'
             WHEN coalesce(r.rm_mandatory_lines,0)=0 THEN 'MANDATORY_RM_EVIDENCE_MISSING'
             WHEN r.rm_issue_problem OR r.rm_bmr_mismatch OR r.rm_unit_mismatch OR r.rm_duplicate_line THEN 'ISSUE_OR_UNIT_RECONCILIATION_REQUIRED'
             WHEN r.rm_absent_book_lines>0 OR r.rm_negative_book_lines>0 THEN 'BOOK_STOCK_EVIDENCE_EXCEPTION'
             ELSE 'START_REQUIREMENTS_AVAILABLE_ALLOCATION_NOT_ESTABLISHED' END rm_evidence_class,
        CASE WHEN a.pipeline_rows<>1 OR b.bmr_matches<>1 OR b.active_bmr_matches<>1 THEN 'IDENTITY_EXCEPTION'
             WHEN sk.active_skus=0 THEN 'NO_ACTIVE_SKU_ROUTE_NOT_ESTABLISHED'
             WHEN a.primary_state='FG_BULK' AND a.bulk_qty>0 AND a.bulk_qty<sk.min_pack_base THEN 'BULK_BELOW_SMALLEST_ACTIVE_PACK'
             WHEN coalesce(p.pm_mandatory_lines,0)=0 THEN 'MANDATORY_PM_EVIDENCE_MISSING'
             WHEN a.primary_state='BOTTLED' THEN 'ACTUAL_PACKAGING_COMPLETION_NOT_ESTABLISHED'
             WHEN a.primary_state IN ('FG_BULK','MIXED') THEN 'RESIDUAL_PACK_COMMITMENT_NOT_ESTABLISHED'
             ELSE 'LATER_OR_CURRENT_PACK_REQUIREMENT_NOT_ESTABLISHED' END pm_evidence_class
 FROM active a JOIN bmr b USING(product_id,batch_number) JOIN activity ac USING(product_id,batch_number)
 JOIN bom bo USING(product_id,batch_number) JOIN sku sk USING(product_id,batch_number)
 LEFT JOIN rm r USING(product_id,batch_number) LEFT JOIN pm p USING(product_id,batch_number)
)
SELECT * FROM coverage ORDER BY primary_state,product_id,batch_number;
