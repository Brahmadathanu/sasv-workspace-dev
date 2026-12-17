-- Current source coverage screen only. Not a historical close, valuation, or evidence of issued/consumed quantity.
WITH w AS (
 SELECT p.product_id,p.batch_number,i.bmr_id,p.primary_state
 FROM public.v_batch_canonical_in_process_keyed p
 LEFT JOIN app_private.ei_production_bmr_identity i
 ON i.product_id=p.product_id AND i.bn=p.batch_number AND i.matches=1
 WHERE 'wip'=ANY(p.state_sources)
), req AS (
 SELECT r.bmr_id,count(*) AS total,count(*) FILTER(WHERE r.is_optional IS NOT TRUE) AS mandatory,
 count(*) FILTER(WHERE r.is_optional IS NOT TRUE AND (r.qty_required_final IS NULL OR r.line_uom_code IS NULL OR r.stock_item_id IS NULL)) AS incomplete
 FROM public.v_batch_rm_requirement r JOIN w ON w.bmr_id=r.bmr_id AND w.product_id=r.product_id GROUP BY r.bmr_id
), issue AS (
 SELECT i.bmr_id,count(*) AS total,
 count(*) FILTER(WHERE i.allocation_approx IS TRUE OR i.product_id IS DISTINCT FROM w.product_id OR i.stock_item_id IS NULL OR i.material_uom_raw IS NULL OR i.material_qty_split IS NULL) AS incomplete
 FROM public.v_rm_pm_issues_clean i JOIN w ON w.bmr_id=i.bmr_id
 WHERE i.issue_type='RM' GROUP BY i.bmr_id
)
SELECT w.primary_state,count(*) AS keys,count(*) FILTER(WHERE w.bmr_id IS NULL) AS identity_gap,
 count(*) FILTER(WHERE req.total>0) AS requirement_present,
 count(*) FILTER(WHERE req.mandatory>0 AND req.incomplete=0) AS mandatory_requirement_fields_present,
 count(*) FILTER(WHERE issue.total>0) AS observed_rm_issue,
 count(*) FILTER(WHERE issue.total>0 AND issue.incomplete=0) AS basic_issue_fields_present
FROM w LEFT JOIN req USING(bmr_id) LEFT JOIN issue USING(bmr_id)
GROUP BY w.primary_state ORDER BY w.primary_state;
