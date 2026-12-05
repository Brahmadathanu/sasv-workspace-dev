DO $$
BEGIN
 IF (SELECT count(*) FROM v_mrp_procurement_plan) <> 4
    OR (SELECT array_agg(opening_qty ORDER BY month_start) FROM v_mrp_procurement_plan)
       IS DISTINCT FROM ARRAY[5,35,25,15]::numeric[]
    OR (SELECT array_agg(procure_qty ORDER BY month_start) FROM v_mrp_procurement_plan)
       IS DISTINCT FROM ARRAY[40,0,0,0]::numeric[] THEN
  RAISE EXCEPTION 'Overlapping MOQ policies changed the monthly stock sequence';
 END IF;
END
$$;
