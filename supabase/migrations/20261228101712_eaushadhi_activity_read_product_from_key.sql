do $$
declare d text; a text := 'else d->>''product_id'' end, '''')::integer pid';
begin
  select pg_get_functiondef(oid) into d from pg_proc where proname='rpc_eaushadhi_activity_v1' and pronamespace='public'::regnamespace;
  if position(a in d) = 0 then raise exception 'ACTIVITY_PATCH_ANCHOR_MISSING'; end if;
  execute replace(d, a, 'else coalesce(d->>''product_id'', case when t = ''eaushadhi_product_review'' and k ~ ''^[0-9]+$'' then k end) end, '''')::integer pid');
end $$;
