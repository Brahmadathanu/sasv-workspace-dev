-- PREPARED read-only SELECT body for in-place correction of public.v_mrp_rm_by_batch.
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
          WHERE ((x.id = combined.batch_id) AND (x.lifecycle_status <> 'ACTIVE'::text)))));
