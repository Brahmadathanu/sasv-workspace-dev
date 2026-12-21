DO $$
BEGIN
 IF (SELECT array_agg(adjusted_bulk_to_make ORDER BY month_start) FROM v_product_bulk_consolidated WHERE product_id=1)
      IS DISTINCT FROM ARRAY[100,100,0,100]::numeric[]
    OR (SELECT array_agg(carry_to_next ORDER BY month_start) FROM v_product_bulk_consolidated WHERE product_id=1)
      IS DISTINCT FROM ARRAY[0,80,50,90]::numeric[]
    OR (SELECT array_agg(carry_to_next ORDER BY month_start) FROM v_product_bulk_consolidated WHERE product_id=2)
      IS DISTINCT FROM ARRAY[95,75,45,25]::numeric[]
 THEN RAISE EXCEPTION 'Effective production carry failed across overrides and unused months'; END IF;
END $$;
