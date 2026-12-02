-- Run as the database owner with inclusive psql variables first_parent and last_parent.
-- A zero count means exact parity in this range in one MVCC snapshot.
WITH expected AS (
  SELECT p.id AS parent_id,j.ordinality::integer,nullif(lower(btrim(j.party)),'') AS party_key,
    j.actual_qty,j.billed_qty,j.billed_amount,j.billed_amount_abs
  FROM public.tally_sales_vreg_snapshot p
  CROSS JOIN LATERAL ROWS FROM (jsonb_to_recordset(p.customer_breakdown) AS
    (party text,actual_qty numeric,billed_qty numeric,billed_amount numeric,billed_amount_abs numeric))
    WITH ORDINALITY AS j
  WHERE p.id BETWEEN :'first_parent'::bigint AND :'last_parent'::bigint
), actual AS (
  SELECT parent_id,ordinality,party_key,actual_qty,billed_qty,billed_amount,billed_amount_abs
  FROM app_private.ei_sales_customer_entry
  WHERE parent_id BETWEEN :'first_parent'::bigint AND :'last_parent'::bigint
)
SELECT count(*) AS mismatches
FROM expected e FULL JOIN actual a USING (parent_id,ordinality)
WHERE e.parent_id IS NULL OR a.parent_id IS NULL OR
  (e.party_key,e.actual_qty,e.billed_qty,e.billed_amount,e.billed_amount_abs) IS DISTINCT FROM
  (a.party_key,a.actual_qty,a.billed_qty,a.billed_amount,a.billed_amount_abs);
