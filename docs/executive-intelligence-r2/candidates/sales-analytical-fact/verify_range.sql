-- Run as the database owner with inclusive psql variables first_parent and last_parent.
-- A zero count means exact parity in this range in one MVCC snapshot. Both sides
-- are compared by their text keys, independently of the write path.
WITH expected AS (
  SELECT p.id AS parent_id,coalesce(j.ordinality::integer,0) AS ordinality,p.voucher_date,
    public.normalize_key(p.tally_item_name) AS item_key,public.normalize_key(p.godown_label) AS depot_key,
    nullif(lower(btrim(j.party)),'') AS party_key,
    coalesce(j.actual_qty,CASE WHEN j.ordinality IS NULL THEN p.act_qty_value END) AS actual_qty,
    coalesce(j.billed_qty,CASE WHEN j.ordinality IS NULL THEN p.bill_qty_value END) AS billed_qty,
    coalesce(j.billed_amount,CASE WHEN j.ordinality IS NULL THEN p.billed_amount_value END) AS billed_amount,
    coalesce(j.billed_amount_abs,CASE WHEN j.ordinality IS NULL THEN p.billed_amount_abs END) AS billed_amount_abs,
    CASE WHEN coalesce(j.ordinality,0)<=1 THEN p.inserted_at END AS parent_inserted_at,
    CASE WHEN coalesce(j.ordinality,0)<=1 THEN p.act_qty_value END AS parent_actual_qty,
    CASE WHEN coalesce(j.ordinality,0)<=1 THEN p.bill_qty_value END AS parent_billed_qty,
    CASE WHEN coalesce(j.ordinality,0)<=1 THEN p.billed_amount_value END AS parent_billed_amount,
    CASE WHEN coalesce(j.ordinality,0)<=1 THEN p.billed_amount_abs END AS parent_billed_amount_abs
  FROM public.tally_sales_vreg_snapshot p
  LEFT JOIN LATERAL ROWS FROM (jsonb_to_recordset(p.customer_breakdown) AS
    (party text,actual_qty numeric,billed_qty numeric,billed_amount numeric,billed_amount_abs numeric))
    WITH ORDINALITY AS j ON true
  WHERE p.id BETWEEN :'first_parent'::bigint AND :'last_parent'::bigint
    AND p.voucher_date IS NOT NULL AND p.tally_item_name IS NOT NULL AND p.godown_label IS NOT NULL
), actual AS (
  SELECT f.parent_id,f.ordinality,f.voucher_date,li.key AS item_key,ld.key AS depot_key,lp.key AS party_key,
    f.actual_qty,f.billed_qty,f.billed_amount,f.billed_amount_abs,f.parent_inserted_at,
    f.parent_actual_qty,f.parent_billed_qty,f.parent_billed_amount,f.parent_billed_amount_abs
  FROM app_private.ei_sales_fact f
  JOIN app_private.ei_sales_label li ON li.id=f.item_id AND li.kind='I'
  JOIN app_private.ei_sales_label ld ON ld.id=f.depot_id AND ld.kind='D'
  LEFT JOIN app_private.ei_sales_label lp ON lp.id=f.party_id AND lp.kind='P'
  WHERE f.parent_id BETWEEN :'first_parent'::bigint AND :'last_parent'::bigint
)
SELECT count(*) AS mismatches
FROM expected e FULL JOIN actual a USING (parent_id,ordinality)
WHERE e.parent_id IS NULL OR a.parent_id IS NULL OR
  (e.voucher_date,e.item_key,e.depot_key,e.party_key,e.actual_qty,e.billed_qty,e.billed_amount,e.billed_amount_abs,
   e.parent_inserted_at,e.parent_actual_qty,e.parent_billed_qty,e.parent_billed_amount,e.parent_billed_amount_abs)
  IS DISTINCT FROM
  (a.voucher_date,a.item_key,a.depot_key,a.party_key,a.actual_qty,a.billed_qty,a.billed_amount,a.billed_amount_abs,
   a.parent_inserted_at,a.parent_actual_qty,a.parent_billed_qty,a.parent_billed_amount,a.parent_billed_amount_abs);
