-- READ-ONLY consolidated candidate. No physical-shortage/stoppage inference.
with rm_candidate as materialized (-- PREPARED read-only SELECT body for in-place correction of public.v_mrp_rm_by_batch.
-- Not a migration or independent runtime source. Preserves existing direct BOM planning quantity formula pending loss-basis review.
-- Planned material repeated within same item/UOM/optionality is combined before joining issue evidence.
-- Normalization uses the existing inventory UOM dictionary and exact Tally UOM aliases only.
-- No guessed mass-volume conversion: incompatible or ambiguous observations remain NULL with discrepancy flags.
-- Planning remains planning; missing issue rows are not certified zero physical issuance.
WITH batches AS (
         SELECT b.id AS batch_id,
            b.product_id,
            p.item AS product_name,
            b.bn AS batch_number,
            b.batch_size,
            b.uom AS batch_uom,
            (EXISTS ( SELECT 1
                   FROM fg_bulk_stock fgs
                  WHERE ((fgs.product_id = b.product_id) AND (fgs.bn = b.bn) AND (fgs.qty_on_hand > (0)::numeric)))) AS has_bulk_stock,
            (EXISTS ( SELECT 1
                   FROM (bottled_stock_on_hand bs
                     JOIN product_skus ps ON ((ps.id = bs.sku_id)))
                  WHERE ((ps.product_id = b.product_id) AND (bs.batch_number = b.bn) AND (bs.on_hand > 0)))) AS has_bottled_stock,
                CASE
                    WHEN (EXISTS ( SELECT 1
                       FROM v_wip_batches w
                      WHERE ((w.product_id = b.product_id) AND (w.batch_number = b.bn)))) THEN 'IN_PROCESS'::text
                    WHEN (EXISTS ( SELECT 1
                       FROM bmr_card_not_initiated n
                      WHERE (n.bmr_id = b.id))) THEN 'NOT_INITIATED'::text
                    ELSE 'COMPLETED'::text
                END AS production_status
           FROM (( SELECT bmr_details.id,
                    bmr_details.item,
                    bmr_details.bn,
                    bmr_details.batch_size,
                    bmr_details.uom,
                    bmr_details.created_at,
                    bmr_details.product_id,
                    bmr_details.lifecycle_status
                   FROM bmr_details
                  WHERE (bmr_details.lifecycle_status = 'ACTIVE'::text)) b
             JOIN products p ON ((p.id = b.product_id)))
        ), rm_bom_planned_raw AS (
         SELECT bh.product_id,
            bt.batch_id,
            bt.product_name,
            bt.batch_number,
            bt.batch_size,
            bt.batch_uom,
            bt.production_status,
            bt.has_bulk_stock,
            bt.has_bottled_stock,
            l.stock_item_id AS rm_stock_item_id,
            isi.name AS rm_name,
            u.code AS rm_uom,
            bh.reference_output_qty,
            bh.process_loss_pct,
            l.qty_per_reference_output,
            l.wastage_pct,
            COALESCE(l.is_optional, false) AS is_optional_rm,
            COALESCE(isi.rm_procurement_mode, 'stock_required'::text) AS rm_procurement_mode,
            ((l.qty_per_reference_output * (bt.batch_size / NULLIF(bh.reference_output_qty, (0)::numeric))) * (((1)::numeric + COALESCE(bh.process_loss_pct, (0)::numeric)) + (COALESCE(l.wastage_pct, (0)::numeric) / 100.0))) AS planned_rm_qty
           FROM ((((rm_bom_header bh
             JOIN rm_bom_line l ON ((l.rm_bom_id = bh.id)))
             JOIN batches bt ON ((bt.product_id = bh.product_id)))
             LEFT JOIN inv_stock_item isi ON ((isi.id = l.stock_item_id)))
             LEFT JOIN inv_uom u ON ((u.id = l.uom_id)))
        ), rm_bom_planned AS (
          SELECT product_id,batch_id,product_name,batch_number,batch_size,batch_uom,production_status,has_bulk_stock,has_bottled_stock,
                 rm_stock_item_id,rm_name,rm_uom,is_optional_rm,rm_procurement_mode,sum(planned_rm_qty) AS planned_rm_qty,
                 count(*) OVER(PARTITION BY product_id,batch_id,rm_stock_item_id) AS material_groups
          FROM rm_bom_planned_raw
          GROUP BY product_id,batch_id,product_name,batch_number,batch_size,batch_uom,production_status,has_bulk_stock,has_bottled_stock,rm_stock_item_id,rm_name,rm_uom,is_optional_rm,rm_procurement_mode
        ), uom_dictionary AS (
          SELECT lower(trim(code)) AS spelling,id AS unit_id FROM inv_uom
          UNION SELECT lower(trim(tally_uom)),inv_uom_id FROM inv_tally_uom_alias
        ), uom_map AS (
          SELECT spelling,CASE WHEN count(DISTINCT unit_id)=1 THEN min(unit_id) END unit_id FROM uom_dictionary GROUP BY spelling
        ), issue_raw AS MATERIALIZED (
          SELECT u.*,m.unit_id,iu.code canonical_issue_unit,
                 COALESCE(isi.rm_procurement_mode,'stock_required'::text) AS rm_procurement_mode
          FROM v_batch_rm_usage u LEFT JOIN uom_map m ON m.spelling=lower(trim(u.material_uom_raw))
          LEFT JOIN inv_uom iu ON iu.id=m.unit_id LEFT JOIN inv_stock_item isi ON isi.id=u.stock_item_id
        ), issue_qty AS (
          SELECT product_id,min(product_name) product_name,bmr_id AS batch_id,min(bmr_bn_original) batch_number,
                 min(bmr_batch_size) bmr_batch_size,min(bmr_batch_uom) bmr_batch_uom,stock_item_id rm_stock_item_id,min(stock_item_name) rm_name,
                 CASE WHEN count(DISTINCT unit_id)=1 AND bool_and(unit_id IS NOT NULL) THEN min(canonical_issue_unit) END AS rm_uom_raw,
                 CASE WHEN count(DISTINCT unit_id)=1 AND bool_and(unit_id IS NOT NULL AND qty_issued IS NOT NULL) THEN sum(qty_issued) END AS issued_rm_qty,
                 bool_or(COALESCE(is_allocation_approx,true)) is_allocation_approx,min(first_issue_date) first_issue_date,max(last_issue_date) last_issue_date,
                 min(rm_procurement_mode) rm_procurement_mode,true issue_group_present
          FROM issue_raw GROUP BY product_id,bmr_id,stock_item_id
        ), issue_vouchers_unique AS (
          SELECT product_id,bmr_id,stock_item_id,array_agg(DISTINCT v ORDER BY v) voucher_numbers
          FROM issue_raw CROSS JOIN LATERAL unnest(voucher_numbers) v GROUP BY product_id,bmr_id,stock_item_id
        ), issue_keys_unique AS (
          SELECT product_id,bmr_id,stock_item_id,array_agg(DISTINCT k ORDER BY k) source_keys
          FROM issue_raw CROSS JOIN LATERAL unnest(source_keys) k GROUP BY product_id,bmr_id,stock_item_id
        ), rm_issues AS (
          SELECT i.*,v.voucher_numbers,k.source_keys
          FROM issue_qty i LEFT JOIN issue_vouchers_unique v ON v.product_id=i.product_id AND v.bmr_id=i.batch_id AND v.stock_item_id=i.rm_stock_item_id
          LEFT JOIN issue_keys_unique k ON k.product_id=i.product_id AND k.bmr_id=i.batch_id AND k.stock_item_id=i.rm_stock_item_id
        ), combined AS (
         SELECT COALESCE(p.product_id, i.product_id) AS product_id,
            COALESCE(p.product_name, i.product_name) AS product_name,
            COALESCE(p.batch_id, i.batch_id) AS batch_id,
            COALESCE(p.batch_number, i.batch_number) AS batch_number,
            COALESCE(p.batch_size, i.bmr_batch_size) AS batch_size,
            COALESCE(p.batch_uom, i.bmr_batch_uom) AS batch_uom,
            COALESCE(p.production_status, 'UNKNOWN'::text) AS production_status,
            COALESCE(p.has_bulk_stock, false) AS has_bulk_stock,
            COALESCE(p.has_bottled_stock, false) AS has_bottled_stock,
                CASE
                    WHEN (p.production_status IS NULL) THEN 'UNKNOWN'::text
                    WHEN (COALESCE(p.has_bulk_stock, false) AND COALESCE(p.has_bottled_stock, false)) THEN 'BULK_AND_BOTTLED'::text
                    WHEN COALESCE(p.has_bottled_stock, false) THEN 'BOTTLED_ONLY'::text
                    WHEN COALESCE(p.has_bulk_stock, false) THEN 'BULK_ONLY'::text
                    ELSE 'NONE'::text
                END AS inventory_state,
            COALESCE(p.rm_stock_item_id, i.rm_stock_item_id) AS rm_stock_item_id,
            COALESCE(p.rm_name, i.rm_name) AS rm_name,
            COALESCE(p.rm_uom, i.rm_uom_raw) AS rm_uom,
            COALESCE(p.planned_rm_qty, (0)::numeric) AS planned_rm_qty,
            CASE WHEN NOT COALESCE(i.issue_group_present,false) THEN 0::numeric
                 WHEN p.material_groups>1 OR (p.batch_id IS NOT NULL AND (i.rm_uom_raw IS NULL OR lower(trim(p.rm_uom)) IS DISTINCT FROM lower(trim(i.rm_uom_raw)))) THEN NULL::numeric
                 ELSE i.issued_rm_qty END AS issued_rm_qty,
            (COALESCE(i.is_allocation_approx,false) OR COALESCE(p.material_groups>1,false) OR
                 (COALESCE(i.issue_group_present,false) AND (i.issued_rm_qty IS NULL OR (p.batch_id IS NOT NULL AND lower(trim(p.rm_uom)) IS DISTINCT FROM lower(trim(i.rm_uom_raw)))))) AS allocation_approx,
            i.first_issue_date,
            i.last_issue_date,
            i.voucher_numbers,
            i.source_keys,
                CASE
                    WHEN COALESCE(p.material_groups>1,false) OR
                      (i.rm_stock_item_id IS NOT NULL AND (p.rm_stock_item_id IS NULL OR i.issued_rm_qty IS NULL OR lower(trim(p.rm_uom)) IS DISTINCT FROM lower(trim(i.rm_uom_raw)))) THEN true
                    ELSE false
                END AS has_unassigned_issues,
            COALESCE(p.is_optional_rm, false) AS is_optional_rm,
            COALESCE(p.rm_procurement_mode, i.rm_procurement_mode, 'stock_required'::text) AS rm_procurement_mode
           FROM (rm_bom_planned p
             FULL JOIN rm_issues i ON (((p.product_id = i.product_id) AND (p.batch_id = i.batch_id) AND (p.rm_stock_item_id = i.rm_stock_item_id))))
        )
 SELECT product_id,
    product_name,
    batch_id,
    batch_number,
    batch_size,
    batch_uom,
    production_status,
    inventory_state,
    has_bulk_stock,
    has_bottled_stock,
    rm_stock_item_id,
    rm_name,
    rm_uom,
    planned_rm_qty,
    issued_rm_qty,
    CASE WHEN issued_rm_qty IS NOT NULL THEN GREATEST((planned_rm_qty-issued_rm_qty),0::numeric) END AS remaining_rm_qty,
    CASE WHEN issued_rm_qty IS NOT NULL THEN GREATEST((issued_rm_qty-planned_rm_qty),0::numeric) END AS over_issued_qty,
    allocation_approx,
    has_unassigned_issues,
    NULL::bigint AS bom_revision_id,
    NULL::text AS source_rule,
    last_issue_date AS last_issue_voucher_date,
    voucher_numbers AS issue_vouchers,
    NULL::jsonb AS rm_trace_path,
    is_optional_rm,
    rm_procurement_mode
   FROM combined
  WHERE (NOT (EXISTS ( SELECT 1
           FROM bmr_details x
          WHERE ((x.id = combined.batch_id) AND (x.lifecycle_status <> 'ACTIVE'::text)))))),
evidence as materialized (-- PREPARED evidence layer, not accepted management readiness. No DDL, no new master, no physical readiness claim.
-- This reads the canonical RM view after the planned in-place issue-grain correction;
-- for read-only preview substitute the SELECT body of canonical-rm-issue-grain-candidate.sql
-- into CTE candidate. Current-stage and later-stage evidence distinct; no monthly demand join.
with active as materialized (select product_id,batch_number,min(primary_state) primary_state,count(*) pipeline_rows,min(fg_bulk_on_hand_base_qty) bulk_qty from public.v_batch_canonical_in_process_keyed where primary_state<>'TRANSFERRED_ONLY' group by 1,2),
candidate as materialized (select * from rm_candidate),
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
from corroboration),
pm_component as materialized (WITH params AS (
         SELECT (date_trunc('month'::text, (CURRENT_DATE)::timestamp with time zone))::date AS alloc_month
        ), batch_base AS (
         SELECT b.product_id,
            b.product_name,
            b.batch_number,
            b.bmr_id,
            b.primary_state,
            b.expected_output_base_qty,
                CASE
                    WHEN (b.primary_state = ANY(ARRAY['FG_BULK'::text,'MIXED'::text])) THEN COALESCE(b.fg_bulk_on_hand_base_qty, (0)::numeric)
                    ELSE COALESCE(b.expected_output_base_qty, (0)::numeric)
                END AS pm_planning_base_qty
           FROM v_batch_canonical_in_process_keyed b
          WHERE ((b.primary_state IN ('NOT_INITIATED','WIP','FG_BULK','MIXED')) AND (
                CASE
                    WHEN (b.primary_state = ANY(ARRAY['FG_BULK'::text,'MIXED'::text])) THEN COALESCE(b.fg_bulk_on_hand_base_qty, (0)::numeric)
                    ELSE COALESCE(b.expected_output_base_qty, (0)::numeric)
                END > (0)::numeric))
        ), sku_um AS (
         SELECT ps.product_id,
            ps.id AS sku_id,
            (ps.pack_size * COALESCE(p.conversion_to_base, (1)::numeric)) AS net_per_unit_base
           FROM (product_skus ps
             JOIN products p ON ((p.id = ps.product_id)))
          WHERE ((ps.is_active = true) AND ((ps.pack_size * COALESCE(p.conversion_to_base, (1)::numeric)) > (0)::numeric))
        ), shares AS (
         SELECT s.product_id,
            s.sku_id,
            s.mode_used,
            s.share_ratio
           FROM (v_product_sku_share_current_month s
             JOIN params p ON ((p.alloc_month = s.month_start)))
        ), baseline_units AS (
         SELECT b.product_id,
            b.product_name,
            b.batch_number,
            b.bmr_id,
            b.primary_state,
            b.expected_output_base_qty,
            b.pm_planning_base_qty,
            sh.mode_used,
            sh.sku_id,
            um.net_per_unit_base,
            GREATEST((floor(((b.pm_planning_base_qty * sh.share_ratio) / NULLIF(um.net_per_unit_base, (0)::numeric))))::integer, 0) AS units_to_fill
           FROM ((batch_base b
             JOIN shares sh ON ((sh.product_id = b.product_id)))
             JOIN sku_um um ON (((um.product_id = sh.product_id) AND (um.sku_id = sh.sku_id))))
        ), used_rollup AS (
         SELECT bu.product_id,
            bu.batch_number,
            sum(((bu.units_to_fill)::numeric * bu.net_per_unit_base)) AS used_base_qty
           FROM baseline_units bu
          GROUP BY bu.product_id, bu.batch_number
        ), winner AS (
         SELECT DISTINCT ON (bu.product_id, bu.batch_number) bu.product_id,
            bu.batch_number,
            bu.sku_id AS winner_sku_id,
            bu.net_per_unit_base AS winner_um
           FROM baseline_units bu
          ORDER BY bu.product_id, bu.batch_number, bu.net_per_unit_base, bu.sku_id
        ), remainder_alloc AS (
         SELECT b.product_id,
            b.batch_number,
            GREATEST((b.pm_planning_base_qty - COALESCE(u.used_base_qty, (0)::numeric)), (0)::numeric) AS remainder_base_qty,
            w.winner_sku_id,
            w.winner_um,
            GREATEST((floor(((b.pm_planning_base_qty - COALESCE(u.used_base_qty, (0)::numeric)) / NULLIF(w.winner_um, (0)::numeric))))::integer, 0) AS extra_units
           FROM ((batch_base b
             LEFT JOIN used_rollup u ON (((u.product_id = b.product_id) AND (u.batch_number = b.batch_number))))
             JOIN winner w ON (((w.product_id = b.product_id) AND (w.batch_number = b.batch_number))))
        ), final_sku_units_non_bottled AS (
         SELECT bu.product_id,
            bu.product_name,
            bu.batch_number,
            bu.bmr_id,
            bu.primary_state,
            bu.expected_output_base_qty,
            bu.pm_planning_base_qty,
            bu.mode_used,
            bu.sku_id,
            bu.net_per_unit_base,
                CASE
                    WHEN (bu.sku_id = ra.winner_sku_id) THEN (bu.units_to_fill + ra.extra_units)
                    ELSE bu.units_to_fill
                END AS units_to_fill_final
           FROM (baseline_units bu
             JOIN remainder_alloc ra ON (((ra.product_id = bu.product_id) AND (ra.batch_number = bu.batch_number))))
        ), bottled_actual_units AS (
         SELECT b.product_id,
            b.product_name,
            b.batch_number,
            b.bmr_id,
            b.primary_state,
            b.expected_output_base_qty,
            COALESCE(b.bottled_on_hand_base_qty, (0)::numeric) AS pm_planning_base_qty,
            'ACTUAL_BOTTLED'::text AS mode_used,
            bs.sku_id,
            (bs.pack_size * COALESCE(p.conversion_to_base, (1)::numeric)) AS net_per_unit_base,
            GREATEST((floor((bs.on_hand)::double precision))::integer, 0) AS units_to_fill_final
           FROM (((v_batch_canonical_in_process_keyed b
             JOIN bottled_stock_on_hand bs ON ((bs.batch_number = b.batch_number)))
             JOIN product_skus ps ON (((ps.id = bs.sku_id) AND (ps.product_id = b.product_id))))
             JOIN products p ON ((p.id = b.product_id)))
          WHERE ((b.primary_state IN ('BOTTLED','MIXED')) AND (COALESCE((bs.on_hand)::numeric, (0)::numeric) > (0)::numeric))
        ), final_sku_units AS (
         SELECT x.product_id,
            x.product_name,
            x.batch_number,
            x.bmr_id,
            x.primary_state,
            x.expected_output_base_qty,
            x.pm_planning_base_qty,
            x.mode_used,
            x.sku_id,
            x.net_per_unit_base,
            x.units_to_fill_final
           FROM final_sku_units_non_bottled x
        UNION ALL
         SELECT x.product_id,
            x.product_name,
            x.batch_number,
            x.bmr_id,
            x.primary_state,
            x.expected_output_base_qty,
            x.pm_planning_base_qty,
            x.mode_used,
            x.sku_id,
            x.net_per_unit_base,
            x.units_to_fill_final
           FROM bottled_actual_units x
        ), pm_plan_rows AS (
         SELECT f.product_id,
            f.product_name,
            f.batch_number,
            f.bmr_id,
            f.primary_state,
            f.expected_output_base_qty,
            f.mode_used,
            f.sku_id,
            f.units_to_fill_final,
            r.stock_item_id AS pm_stock_item_id,
            r.stock_item_name AS pm_name,
            r.uom_code AS pm_uom,
            COALESCE(r.is_optional, false) AS is_optional_pm,
            COALESCE(r.is_override, false) AS is_override_pm,
            ((f.units_to_fill_final)::numeric * r.qty_required_unit_final) AS planned_pm_qty
           FROM ((final_sku_units f
             JOIN v_sku_plm_requirement_unit r ON ((r.sku_id = f.sku_id)))
             LEFT JOIN v_inv_stock_item_with_class sic ON ((sic.stock_item_id = r.stock_item_id)))
          WHERE ((f.units_to_fill_final > 0) AND ((f.mode_used <> 'ACTUAL_BOTTLED'::text) OR (COALESCE(sic.subcategory_code, ''::text) = ANY (ARRAY['label'::text, 'monocarton'::text, 'corrugated_carton_box'::text, 'product_insert'::text, 'dangler'::text, 'assorted_packing'::text]))))
        ), mandatory_component as (
 select product_id,batch_number,primary_state,mode_used,pm_stock_item_id,pm_uom,
 sum(planned_pm_qty) filter(where not is_optional_pm) mandatory_qty,
 sum(planned_pm_qty) filter(where is_optional_pm) optional_qty
 from pm_plan_rows group by 1,2,3,4,5,6
)
select * from mandatory_component where mandatory_qty>0 or optional_qty>0),
stock as materialized (
 select source_kind,inv_stock_item_id,count(*) stock_rows,min(qty_value) book_qty
 from public.v_stock_current_by_item where source_kind in ('rm','plm') group by 1,2
),
rm_lines as materialized (
 select e.product_id,e.batch_number,e.primary_state,c.rm_stock_item_id,c.rm_uom,c.planned_rm_qty,c.issued_rm_qty,c.remaining_rm_qty,
 c.is_optional_rm,c.rm_procurement_mode,
 c.allocation_approx or c.has_unassigned_issues or c.issued_rm_qty is null or coalesce(c.over_issued_qty,0)>0 as issue_review,
 coalesce(f.is_semiprocess,false) semi,
 s.stock_rows,s.book_qty,coalesce(lower(trim(c.rm_uom))=lower(trim(u.code)),false) unit_match
 from evidence e join rm_candidate c using(product_id,batch_number)
 left join public.v_stock_items_with_semiflag f on f.stock_item_id=c.rm_stock_item_id
 left join public.inv_stock_item i on i.id=c.rm_stock_item_id left join public.inv_uom u on u.id=i.default_uom_id
 left join stock s on s.source_kind='rm' and s.inv_stock_item_id=c.rm_stock_item_id
),
rm_batch as (
 select product_id,batch_number,count(*) filter(where planned_rm_qty>0 and not is_optional_rm) mandatory_bom_lines,
 count(*) filter(where planned_rm_qty>0 and not is_optional_rm and remaining_rm_qty>0) recorded_bom_outstanding_lines,
 count(*) filter(where issue_review) rm_issue_review_lines,
 count(*) filter(where planned_rm_qty>0 and not is_optional_rm and remaining_rm_qty>0 and rm_procurement_mode='stock_required' and not semi and not issue_review and unit_match and stock_rows=1 and book_qty>=0 and book_qty<remaining_rm_qty) outstanding_book_deficit_lines,
 count(*) filter(where planned_rm_qty>0 and not is_optional_rm and (remaining_rm_qty is null or issue_review)) unresolved_outstanding_lines
 from rm_lines group by 1,2
),
pm_plan as materialized (
 select product_id,batch_number,pm_stock_item_id,pm_uom,
 case when lower(trim(pm_uom))='nos' then ceil(sum(mandatory_qty)) else round(sum(mandatory_qty),3) end gross_mandatory_qty,
 sum(mandatory_qty) mandatory_unrounded_qty,
 bool_or(mode_used='ACTUAL_BOTTLED') actual_bottled_component,
 bool_or(mode_used='FORECAST') forecast_component,bool_or(mode_used='EQUAL') equal_component
 from pm_component where mandatory_qty>0 group by 1,2,3,4
),
pm_stock_lines as materialized (
 select p.*,s.stock_rows,s.book_qty,coalesce(lower(trim(p.pm_uom))=lower(trim(u.code)),false) unit_match
 from pm_plan p left join public.inv_stock_item i on i.id=p.pm_stock_item_id left join public.inv_uom u on u.id=i.default_uom_id
 left join stock s on s.source_kind='plm' and s.inv_stock_item_id=p.pm_stock_item_id
),
pm_gross as (
 select pm_stock_item_id,pm_uom,sum(gross_mandatory_qty) aggregate_gross_qty
 from pm_stock_lines where unit_match group by 1,2
),
pm_batch as (
 select p.product_id,p.batch_number,count(*) pm_mandatory_lines,
 bool_or(actual_bottled_component) actual_bottled_component,bool_or(forecast_component) forecast_component,bool_or(equal_component) equal_component,
 count(*) filter(where not unit_match or stock_rows is distinct from 1 or book_qty is null or book_qty<0) pm_book_evidence_gaps,
 count(*) filter(where unit_match and stock_rows=1 and book_qty>=0 and book_qty<gross_mandatory_qty) pm_gross_book_deficit_lines,
 count(*) filter(where unit_match and stock_rows=1 and book_qty>=0 and book_qty<aggregate_gross_qty) pm_gross_population_contention_lines
 from pm_stock_lines p left join pm_gross g using(pm_stock_item_id,pm_uom) group by 1,2
),
uom_dict as (select lower(trim(code)) spelling,id unit_id from public.inv_uom union select lower(trim(tally_uom)),inv_uom_id from public.inv_tally_uom_alias),
uom_map as (select spelling,case when count(distinct unit_id)=1 then min(unit_id) end unit_id from uom_dict group by 1),
pm_issue_item as materialized (
 select u.product_id,u.bn_norm batch_number,u.stock_item_id,
 case when bool_and(not coalesce(u.is_allocation_approx,true) and coalesce(m.unit_id=i.default_uom_id,false) and u.qty_issued is not null and u.qty_issued>=0) then sum(u.qty_issued) end exact_recorded_qty
 from public.v_batch_pm_usage u join evidence e on e.product_id=u.product_id and e.batch_number=u.bn_norm
 left join public.inv_stock_item i on i.id=u.stock_item_id left join uom_map m on m.spelling=lower(trim(u.material_uom_raw)) group by 1,2,3
),
pm_net_screen as (
 select p.product_id,p.batch_number,
 count(*) filter(where i.stock_item_id is not null and i.exact_recorded_qty is null) matched_pm_issue_review_lines,
 count(*) filter(where i.exact_recorded_qty>p.gross_mandatory_qty) pm_recorded_issue_exceeds_gross_lines,
 count(*) filter(where (i.stock_item_id is null or i.exact_recorded_qty is not null) and p.unit_match and p.stock_rows=1 and p.book_qty>=0 and p.book_qty<greatest(p.gross_mandatory_qty-coalesce(i.exact_recorded_qty,0),0)) estimated_pm_net_book_deficit_lines
 from pm_stock_lines p left join pm_issue_item i on i.product_id=p.product_id and i.batch_number=p.batch_number and i.stock_item_id=p.pm_stock_item_id
 join evidence e on e.product_id=p.product_id and e.batch_number=p.batch_number where e.primary_state in ('NOT_INITIATED','WIP') and not coalesce(e.packing_observed,false)
 group by 1,2
),
pm_issues as (
 select e.product_id,e.batch_number,count(*) pm_usage_groups,
 count(*) filter(where coalesce(u.is_allocation_approx,true)) pm_approx_groups,
 count(*) filter(where m.unit_id is null or m.unit_id is distinct from i.default_uom_id or u.qty_issued is null) pm_issue_unit_gaps,
 count(*) filter(where not exists(select 1 from pm_plan p where p.product_id=e.product_id and p.batch_number=e.batch_number and p.pm_stock_item_id=u.stock_item_id)) pm_usage_outside_mandatory_plan_groups
 from evidence e join public.v_batch_pm_usage u on u.product_id=e.product_id and u.bn_norm=e.batch_number
 left join public.inv_stock_item i on i.id=u.stock_item_id left join uom_map m on m.spelling=lower(trim(u.material_uom_raw)) group by 1,2
)
select e.*,r.mandatory_bom_lines,r.recorded_bom_outstanding_lines,r.rm_issue_review_lines,r.outstanding_book_deficit_lines,r.unresolved_outstanding_lines,
 n.matched_pm_issue_review_lines,n.pm_recorded_issue_exceeds_gross_lines,n.estimated_pm_net_book_deficit_lines,
 p.pm_mandatory_lines,p.actual_bottled_component,p.forecast_component,p.equal_component,p.pm_book_evidence_gaps,p.pm_gross_book_deficit_lines,p.pm_gross_population_contention_lines,
 coalesce(i.pm_usage_groups,0) recorded_pm_usage_groups,coalesce(i.pm_approx_groups,0) pm_approx_groups,coalesce(i.pm_issue_unit_gaps,0) pm_issue_unit_gaps,coalesce(i.pm_usage_outside_mandatory_plan_groups,0) pm_usage_outside_mandatory_plan_groups,
 case when e.primary_state='NOT_INITIATED' then e.rm_evidence_status
 when e.primary_state in ('WIP','MIXED') then case when r.mandatory_bom_lines is null or r.mandatory_bom_lines=0 then 'WHOLE_BOM_BASIS_MISSING' when r.unresolved_outstanding_lines>0 or r.rm_issue_review_lines>0 then 'WHOLE_BOM_ISSUE_RECONCILIATION' when r.recorded_bom_outstanding_lines>0 then 'WHOLE_BOM_OUTSTANDING_OPERATION_UNCONFIRMED' else 'NO_RECORDED_BOM_OUTSTANDING_OPERATION_UNCONFIRMED' end
 else 'PRIOR_STAGE_RM_NOT_CURRENT_READINESS_EVIDENCE' end rm_planning_status,
 case when p.pm_mandatory_lines is null then 'PM_PLAN_MISSING_OR_NO_FILLABLE_UNITS'
 when e.primary_state in ('NOT_INITIATED','WIP') and not coalesce(e.packing_observed,false) then 'LATER_STAGE_ESTIMATED_PM'
 when e.primary_state in ('FG_BULK','MIXED') then 'RESIDUAL_BULK_ESTIMATED_PM'
 when e.primary_state='BOTTLED' then 'BOTTLED_SECONDARY_GROSS_PM'
 else 'CURRENT_PACKING_COMMITMENT_UNCONFIRMED' end pm_planning_status
from evidence e left join rm_batch r using(product_id,batch_number)
left join pm_net_screen n using(product_id,batch_number) left join pm_batch p using(product_id,batch_number) left join pm_issues i using(product_id,batch_number);
