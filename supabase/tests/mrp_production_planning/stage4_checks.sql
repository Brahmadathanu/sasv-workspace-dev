DO $$
BEGIN
 IF (SELECT count(*) FROM v_mrp_material_gross_requirement_rm) <> 1
    OR (SELECT gross_required_qty FROM v_mrp_material_gross_requirement_rm) IS DISTINCT FROM 5::numeric
    OR (SELECT seasonal_overlay_run_id FROM v_mrp_material_gross_requirement_rm)
       IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN
  RAISE EXCEPTION 'Seasonal procurement overlay altered consumption or its run reference';
 END IF;
END
$$;
