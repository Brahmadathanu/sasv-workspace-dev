-- PREPARED evidence layer, not accepted management readiness. No DDL, no new master, no physical readiness claim.
-- This reads the canonical RM view after the planned in-place issue-grain correction;
-- for read-only preview substitute the SELECT body of canonical-rm-issue-grain-candidate.sql
-- into CTE candidate. Current-stage and later-stage evidence distinct; no monthly demand join.
with active as materialized (select product_id,batch_number,min(primary_state) primary_state,count(*) pipeline_rows,min(fg_bulk_on_hand_base_qty) bulk_qty from public.v_batch_canonical_in_process_keyed where primary_state<>'TRANSFERRED_ONLY' group by 1,2),
candidate as materialized (select * from public.v_mrp_rm_by_batch),
stock as materialized (select inv_stock_item_id,count(*) n,min(qty_value) book_qty from v_stock_current_by_item where source_kind='rm' group by 1),
planned as materialized (select a.product_id,a.batch_number,c.rm_stock_item_id,c.rm_uom,c.planned_rm_qty,c.issued_rm_qty,c.remaining_rm_qty,c.allocation_approx,c.has_unassigned_issues,coalesce(f.is_semiprocess,false) semi,s.n stock_rows,s.book_qty,lower(trim(c.rm_uom)) is not distinct from lower(trim(u.code)) unit_match
 from active a join candidate c using(product_id,batch_number)
 left join v_stock_items_with_semiflag f on f.stock_item_id=c.rm_stock_item_id left join inv_stock_item i on i.id=c.rm_stock_item_id left join inv_uom u on u.id=i.default_uom_id left join stock s on s.inv_stock_item_id=c.rm_stock_item_id
 where a.primary_state='NOT_INITIATED' and c.planned_rm_qty>0 and not c.is_optional_rm and c.rm_procurement_mode='stock_required'),
gross as materialized (select rm_stock_item_id,rm_uom,sum(planned_rm_qty) gross_start_qty,count(distinct(product_id,batch_number)) batches from planned where unit_match and not allocation_approx and not has_unassigned_issues group by 1,2),
per_batch as (select p.product_id,p.batch_number,count(*) lines,bool_or(p.allocation_approx or p.has_unassigned_issues or p.issued_rm_qty is null or not p.unit_match) issue_or_unit_review,
 bool_or(p.semi) has_semi, bool_or(p.stock_rows is null or p.stock_rows<>1 or p.book_qty is null or p.book_qty<0) book_exception,
 bool_or(p.unit_match and p.stock_rows=1 and p.book_qty>=0 and p.book_qty<p.planned_rm_qty and not p.semi) gross_book_deficit,
 bool_or(p.unit_match and p.stock_rows=1 and p.book_qty>=0 and g.gross_start_qty>p.book_qty and not p.semi) aggregate_gross_contention,
 bool_or(p.issued_rm_qty>0) positive_gross_issue
 from planned p left join gross g using(rm_stock_item_id,rm_uom) group by 1,2),
classified as (select a.*,p.lines,p.issue_or_unit_review,p.has_semi,p.book_exception,p.gross_book_deficit,p.aggregate_gross_contention,p.positive_gross_issue,
 case when a.pipeline_rows<>1 then 'IDENTITY_REVIEW'
 when p.lines is null then 'NO_MANDATORY_STOCK_LINE_EVIDENCE'
 when p.issue_or_unit_review then 'ISSUE_OR_UOM_REVIEW'
 when p.positive_gross_issue then 'GROSS_ISSUE_RECONCILIATION_REQUIRED'
 when p.book_exception then 'BOOK_EVIDENCE_EXCEPTION'
 when p.has_semi then 'INTERNAL_SEMI_ROUTE_REVIEW'
 when p.gross_book_deficit then 'DIRECT_GROSS_BOOK_DEFICIT'
 when p.aggregate_gross_contention then 'START_POPULATION_GROSS_CONTENTION'
 else 'NO_GROSS_DEFICIT_OBSERVED_NOT_ALLOCATED' end reason
 from active a left join per_batch p using(product_id,batch_number) where a.primary_state='NOT_INITIATED'),
identity as materialized (
 select a.product_id,a.batch_number,count(b.id) bmr_rows,count(b.id) filter(where b.lifecycle_status='ACTIVE') active_bmr_rows
 from active a left join public.bmr_details b on b.product_id=a.product_id and b.bn=a.batch_number group by 1,2
), activity_kind as (
 select lower(trim(a.activity_name)) activity_key,count(distinct k.short_code) code_count,min(k.short_code) code
 from public.activities a left join public.activity_kinds k on k.id=a.kind_id group by 1
), activity as materialized (
 select a.product_id,a.batch_number,array_agg(distinct w.activity order by w.activity) filter(where w.activity is not null) activities,
 bool_or(k.code_count=1 and k.code in ('BTTLN','BOTLA','CAPMO','POUPA')) packing_observed,
 bool_or(k.code_count=1 and k.code='FPLSH') packaged_holding,
 bool_or(k.code_count=1 and k.code='INTST') intermediate_storage,
 bool_or(w.activity is not null and coalesce(k.code_count,0)<>1) activity_mapping_gap
 from active a left join public.v_wip_batches w using(product_id,batch_number)
 left join activity_kind k on k.activity_key=lower(trim(w.activity))
 group by 1,2
), route as materialized (
 select product_id,count(*) route_rows,min(readiness_status) route_status
 from costing.v_product_process_route_readiness where product_id in(select product_id from active) group by 1
), sku as materialized (
 select a.product_id,count(distinct s.id) filter(where s.is_active) active_skus,
        count(distinct s.id) filter(where not s.is_active) inactive_skus,
        count(distinct s.id) filter(where s.is_active and r.qty_required_unit_final>0 and not r.is_optional) active_skus_with_pm_basis,
        min(s.pack_size*p.conversion_to_base) filter(where s.is_active and s.pack_size*p.conversion_to_base>0) min_pack_base
 from(select distinct product_id from active) a join public.products p on p.id=a.product_id left join public.product_skus s on s.product_id=a.product_id left join public.v_sku_plm_requirement_unit r on r.sku_id=s.id group by 1
), corroboration as (
 select a.product_id,a.batch_number,a.primary_state,a.pipeline_rows,i.bmr_rows,i.active_bmr_rows,
 coalesce(r.route_status,'NO_CATALOGUE_RECORD') route_evidence,coalesce(r.route_rows,0) route_rows,
 w.activities,w.packing_observed,w.packaged_holding,w.intermediate_storage,w.activity_mapping_gap,
 sk.active_skus,sk.inactive_skus,sk.active_skus_with_pm_basis,sk.min_pack_base,a.bulk_qty,c.reason start_screen_reason,
 c.lines,c.issue_or_unit_review,c.has_semi,c.book_exception,c.gross_book_deficit,c.aggregate_gross_contention,c.positive_gross_issue,
 CASE
  WHEN a.pipeline_rows<>1 OR i.bmr_rows<>1 OR i.active_bmr_rows<>1 THEN 'IDENTITY_EXCEPTION'
  WHEN a.primary_state='NOT_INITIATED' THEN c.reason
  WHEN w.activity_mapping_gap THEN 'ACTIVITY_IDENTITY_EXCEPTION'
  WHEN w.packing_observed OR w.packaged_holding THEN 'RM_PRIOR_STAGE_EVIDENCE_REQUIRED'
  WHEN a.primary_state='WIP' AND w.intermediate_storage THEN 'ROUTINE_STORAGE_PENDING_RM_NOT_ESTABLISHED'
  WHEN a.primary_state IN('WIP','MIXED') THEN 'CURRENT_OPERATION_PENDING_RM_NOT_ESTABLISHED'
  WHEN a.primary_state IN('FG_BULK','BOTTLED') THEN 'HISTORICAL_RM_CURRENT_APPLICABILITY_NOT_ESTABLISHED'
  ELSE 'STAGE_EVIDENCE_EXCEPTION' END AS rm_evidence_status,
 CASE
  WHEN a.pipeline_rows<>1 OR i.bmr_rows<>1 OR i.active_bmr_rows<>1 THEN 'IDENTITY_EXCEPTION'
  WHEN w.activity_mapping_gap THEN 'ACTIVITY_IDENTITY_EXCEPTION'
  WHEN w.packing_observed AND sk.active_skus=0 THEN 'CURRENT_PACKING_SKU_MASTER_GAP'
  WHEN w.packaged_holding THEN 'PACKAGED_HOLDING_STOCK_RECONCILIATION_REQUIRED'
  WHEN sk.active_skus>0 AND sk.active_skus_with_pm_basis=0 THEN 'PM_REQUIREMENT_MASTER_GAP'
  WHEN w.packing_observed THEN 'CURRENT_PACKING_RESIDUAL_COMMITMENT_REQUIRED'
  WHEN sk.active_skus=0 THEN 'PACKING_ROUTE_NOT_ESTABLISHED'
  WHEN a.primary_state='FG_BULK' AND a.bulk_qty>0 AND a.bulk_qty<sk.min_pack_base THEN 'BULK_BELOW_SMALLEST_ACTIVE_PACK'
  WHEN a.primary_state='BOTTLED' THEN 'PACKAGING_COMPLETION_NOT_ESTABLISHED'
  WHEN a.primary_state IN('FG_BULK','MIXED') THEN 'RESIDUAL_PACK_COMMITMENT_REQUIRED'
  WHEN a.primary_state IN('NOT_INITIATED','WIP') THEN 'LATER_PACK_REQUIREMENT_NOT_ESTABLISHED'
  ELSE 'STAGE_EVIDENCE_EXCEPTION' END AS pm_evidence_status
 from active a join identity i using(product_id,batch_number) join activity w using(product_id,batch_number)
 join sku sk using(product_id) left join route r using(product_id) left join classified c using(product_id,batch_number)
)
select *,NULL::boolean confirmed_physical_shortage,NULL::boolean confirmed_work_stoppage,
 (select max(as_of_date) from public.tally_rm_stock_snapshot) rm_book_as_of,
 (select max(as_of_date) from public.tally_plm_stock_snapshot) pm_book_as_of 
from corroboration;
