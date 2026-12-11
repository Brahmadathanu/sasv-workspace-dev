-- Execute under an existing authenticated Sales lens in a read-only transaction.
-- Output is limited to dates, failure classes and counts.
WITH windows(lo,hi) AS (
 VALUES (date '2025-04-01',date '2025-11-30'),(date '2026-04-01',date '2026-11-30')
), projected AS MATERIALIZED (
 SELECT p.sales_date,p.raw_row_id,p.billed_amount
 FROM windows w CROSS JOIN LATERAL public.ei_sales_product_rows(w.lo,w.hi) p
), source_rows AS MATERIALIZED (
 SELECT s.id,s.voucher_date,
   public.normalize_key(s.tally_item_name) AS item_key,public.normalize_key(s.godown_label) AS godown_key
 FROM windows w JOIN public.tally_sales_vreg_snapshot s ON s.voucher_date BETWEEN w.lo AND w.hi
 LEFT JOIN LATERAL (
   SELECT e.scope FROM public.sales_item_scope e
   WHERE e.alias_key=public.normalize_key(s.tally_item_name) AND e.effective_from<=s.voucher_date
   ORDER BY e.effective_from DESC,e.id DESC LIMIT 1
 ) scope_event ON true
 WHERE scope_event.scope IS NULL OR scope_event.scope IN ('UNCLASSIFIED','SASV_HISTORICAL_PACK','SASV_SAMPLE')
), exceptional AS MATERIALIZED (
 SELECT s.*,p.raw_row_id IS NULL AS unmatched
 FROM source_rows s LEFT JOIN projected p ON p.sales_date=s.voucher_date AND p.raw_row_id=s.id
 WHERE p.raw_row_id IS NULL OR p.billed_amount IS NULL
), classified AS (
 SELECT e.voucher_date,CASE
   WHEN NOT unmatched THEN 'MISSING_BILLED_AMOUNT'
   WHEN sku.matches=0 AND godown.matches=0 THEN 'MISSING_SKU_AND_GODOWN_IDENTITY'
   WHEN sku.matches=0 THEN 'MISSING_SKU_IDENTITY'
   WHEN godown.matches=0 THEN 'MISSING_GODOWN_IDENTITY'
   WHEN sku.matches>1 OR godown.matches>1 THEN 'AMBIGUOUS_MAPPING'
   ELSE 'OTHER_PROJECTION_MISMATCH' END AS cause
 FROM exceptional e
 CROSS JOIN LATERAL (
   SELECT count(*) AS matches FROM public.sku_aliases a JOIN public.product_skus k ON k.id=a.sku_id
   WHERE public.normalize_key(a.alias_text)=e.item_key
 ) sku
 CROSS JOIN LATERAL (
   SELECT count(*) AS matches FROM public.godown_aliases a JOIN public.godowns g ON g.id=a.godown_id
   WHERE public.normalize_key(a.alias_text)=e.godown_key
 ) godown
), duplicate_projection AS (
 SELECT sales_date AS voucher_date,'DUPLICATE_PROJECTION_IDENTITY' AS cause,count(*) AS affected_rows
 FROM (
   SELECT sales_date,raw_row_id FROM projected
   GROUP BY sales_date,raw_row_id HAVING count(*)>1 OR raw_row_id IS NULL
 ) p GROUP BY sales_date
)
SELECT voucher_date,cause,count(*) AS affected_rows FROM classified GROUP BY 1,2
UNION ALL
SELECT voucher_date,cause,affected_rows FROM duplicate_projection
ORDER BY 1,2;
