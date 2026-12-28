do $$
declare n integer;
begin
  insert into regulatory.portal_option (portal_code, domain_code, external_id, label, parent_domain_code, parent_external_id, is_active, first_seen_at, last_seen_at, source_context)
  select 'E_AUSHADHI', v.d, v.x, v.l, '', '', true, now(), now(), jsonb_build_object('source','authenticated_live_portal_capture','dom_select',v.s,'capture_date','2026-12-28','capture_complete',true)
  from (values ('REFERENCE','175','D&C Act','#referenceId'),('INGREDIENT_TYPE','40','ACTIVE INGREDIENT (PROCESSED)','#ingredientTypeId'),('INGREDIENT_TYPE','42','SWEETNER','#ingredientTypeId'),('INGREDIENT_FORM','135','FLAKES','#ingredientFormId'),('INGREDIENT_FORM','136','WAXY FLAKES','#ingredientFormId'),('INGREDIENT_FORM','137','LIQUEFIED GAS','#ingredientFormId'),('PART_USED','183','Fruit Pericarp','#partuseId'),('PART_USED','185','Aerial Part','#partuseId'),('MEASUREMENT_UNIT','16','mcL','#unitId'),('MEASUREMENT_UNIT','18','Qs to 100','#unitId'),('MEASUREMENT_UNIT','19','Kg','#unitId')) v(d,x,l,s);
  get diagnostics n = row_count; if n <> 11 then raise exception 'PORTAL_INVENTORY_INSERT_COUNT %', n; end if;
  update regulatory.portal_option set label='Ayurvedic Pharmacopoeia of India', last_seen_at=now() where portal_code='E_AUSHADHI' and domain_code='REFERENCE' and external_id='92' and label='Ayurvedic Pharmacopoeia of india';
  get diagnostics n = row_count; if n <> 1 then raise exception 'PORTAL_INVENTORY_SPELLING_COUNT %', n; end if;
end $$;
