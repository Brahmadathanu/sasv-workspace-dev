-- Performance follow-up to the 641b migration: evaluate the canonical RM book lines once (they were read three times, about 8 s on production).
CREATE OR REPLACE FUNCTION periodic_private.rm_material_priority(p_complete boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','pg_temp' AS $p$
DECLARE items jsonb; summ jsonb; derived int; canon int; nb int;
BEGIN
 SELECT count(*) INTO canon FROM app_private.material_readiness_current WHERE rm_evidence_status='BOOK_EVIDENCE_EXCEPTION';
 WITH l AS MATERIALIZED (SELECT * FROM periodic_private.rm_priority_lines()),
 cnt AS (SELECT count(DISTINCT (product_id,batch_number)) FILTER(WHERE stock_rows IS NULL OR stock_rows<>1 OR book_qty IS NULL OR book_qty<0) c_derived,count(DISTINCT (product_id,batch_number)) c_nb FROM l),
 gross AS (SELECT rm_stock_item_id,rm_uom,sum(planned_rm_qty) gross_qty FROM l WHERE unit_match AND NOT allocation_approx AND NOT has_unassigned_issues GROUP BY 1,2),
 it AS (
  SELECT l.rm_stock_item_id,min(l.rm_name) name,min(l.rm_uom) uom,min(l.book_qty) book_qty,sum(l.planned_rm_qty) planned_qty,count(DISTINCT (l.product_id,l.batch_number)) batches,
   CASE WHEN bool_or(l.stock_rows IS NULL) THEN 'STOCK_RECORD_EXCEPTION_NO_STOCK_ROW'
        WHEN bool_or(l.stock_rows<>1) THEN 'STOCK_RECORD_EXCEPTION_DUPLICATE_ROWS'
        WHEN bool_or(l.book_qty IS NULL) THEN 'STOCK_RECORD_EXCEPTION_NO_QUANTITY'
        WHEN bool_or(l.book_qty<0) THEN 'STOCK_RECORD_EXCEPTION_NEGATIVE_BOOK_QUANTITY'
        WHEN bool_or(l.semi) THEN 'INTERNAL_SEMI_ROUTE'
        WHEN bool_or(l.unit_match AND l.book_qty<l.planned_rm_qty) THEN 'RECORDED_QUANTITY_BELOW_REQUIREMENT'
        WHEN bool_or(l.unit_match AND g.gross_qty>l.book_qty) THEN 'COMPETING_DEMAND'
        WHEN bool_or(l.allocation_approx OR l.has_unassigned_issues OR NOT l.unit_match OR l.issued_rm_qty>0) THEN 'ISSUE_OR_UNIT_DISCREPANCY'
        ELSE 'NO_GROSS_DEFICIT_OBSERVED' END cause,
   max(g.gross_qty) gross_qty
  FROM l LEFT JOIN gross g ON g.rm_stock_item_id=l.rm_stock_item_id AND g.rm_uom=l.rm_uom GROUP BY l.rm_stock_item_id),
 ranked AS (SELECT it.*,row_number() OVER(ORDER BY (cause LIKE 'STOCK_RECORD_EXCEPTION%') DESC,batches DESC,name) rank FROM it WHERE cause<>'NO_GROSS_DEFICIT_OBSERVED')
 SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('rank',rank,'rm_stock_item_id',rm_stock_item_id,'name',name,'uom',uom,'cause',cause,'batches',batches,'book_quantity',book_qty,
    'planned_quantity_total',planned_qty,'gross_start_quantity',gross_qty) ORDER BY rank) FILTER(WHERE p_complete OR rank<=12),'[]') FROM ranked),
  (SELECT coalesce(jsonb_agg(jsonb_build_object('cause',cause,'items',n,'batches_with_item',b) ORDER BY b DESC),'[]') FROM (SELECT cause,count(*) n,sum(batches) b FROM ranked GROUP BY cause) z),
  (SELECT c_derived FROM cnt),(SELECT c_nb FROM cnt)
  INTO items,summ,derived,nb;
 RETURN jsonb_build_object('contract','RM_MATERIAL_PRIORITY_V1','basis','NOT_INITIATED_MANDATORY_STOCK_REQUIRED_RM_RECORDED_BOOK_STOCK','population','NOT_INITIATED',
   'state',CASE WHEN derived=canon THEN 'ESTABLISHED' ELSE 'NOT_RECONCILED' END,
   'reconciliation',jsonb_build_object('stock_record_exception_batches_derived',derived,'stock_record_exception_batches_in_evidence',canon,'reconciles',derived=canon),
   'batches_assessed',nb,'items',CASE WHEN derived=canon THEN items ELSE '[]'::jsonb END,'cause_summary',CASE WHEN derived=canon THEN summ ELSE '[]'::jsonb END,'items_complete',p_complete,
   'packing_material',jsonb_build_object('state','NOT_ESTABLISHED','reason','The canonical packing-material evidence is assessed per batch; no per-item packing requirement source is available, so no packing priority is claimed.'),
   'limitation','Recorded book stock only: not a physical count, not an allocation, and not a statement that work has stopped.');
EXCEPTION WHEN undefined_table OR undefined_column OR undefined_function THEN
 RETURN jsonb_build_object('contract','RM_MATERIAL_PRIORITY_V1','state','NOT_ESTABLISHED','reason','SOURCE_NOT_AVAILABLE','items','[]'::jsonb);
END $p$;
REVOKE ALL ON FUNCTION periodic_private.rm_material_priority(boolean) FROM PUBLIC,anon,authenticated,service_role;
