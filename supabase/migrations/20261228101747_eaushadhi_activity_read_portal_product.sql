do $$
declare d text; a text := 'when t = ''eaushadhi_product_review'' and k ~ ''^[0-9]+$'' then k end';
  b text := 'when t in (''eaushadhi_product_review'',''eaushadhi_composition_stage'') and k ~ ''^[0-9]+$'' then k when t = ''eaushadhi_composition_run'' then (select x.product_id::text from regulatory.eaushadhi_composition_run x where x.run_id::text = k limit 1) when t = ''eaushadhi_worker_run'' then (select y.product_id::text from regulatory.eaushadhi_worker_run y where y.run_id::text = k limit 1) end';
begin
  select pg_get_functiondef(oid) into d from pg_proc where proname='rpc_eaushadhi_activity_v1' and pronamespace='public'::regnamespace;
  if position(a in d) = 0 then raise exception 'ACTIVITY_PATCH_ANCHOR_MISSING'; end if;
  execute replace(d, a, b);
end $$;
