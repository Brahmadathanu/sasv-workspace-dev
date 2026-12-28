do $mig$
declare d text;
begin
  select pg_get_functiondef(oid) into strict d from pg_proc where proname='rpc_eaushadhi_qc_prep_run_arm_v1' and pronamespace='public'::regnamespace;
  d := regexp_replace(d, '\n[ \t]*if p_product_id <> 262 then raise exception [^\n]*end if;', '');
  if d ~ '\m262\M' then raise exception 'restriction not removed'; end if;
  execute d;
  select pg_get_functiondef(oid) into strict d from pg_proc where proname='eaushadhi_qc_prep_projection_study_v1' and pronamespace='regulatory'::regnamespace;
  d := replace(d, 'jsonb_build_object(''product_id'',p.product_id,''study_type_select_value''',
    'jsonb_build_object(''product_id'',p.product_id,''product_name'',(select v.canonical_product_name from regulatory.v_eaushadhi_server_readiness_v1 v where v.product_id=p.product_id),''study_type_select_value''');
  if position('''product_name''' in d) = 0 then raise exception 'product name not added'; end if;
  execute d;
end $mig$;
