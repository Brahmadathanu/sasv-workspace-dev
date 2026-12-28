do $$
declare d text; a text := 'where (p_kind is null or p_kind = '''' or kind = p_kind)';
begin
  select pg_get_functiondef(oid) into d from pg_proc where proname='rpc_eaushadhi_activity_v1' and pronamespace='public'::regnamespace;
  if position(a in d) = 0 then raise exception 'ACTIVITY_PATCH_ANCHOR_MISSING'; end if;
  execute replace(d, a, 'where not (subject = ''Product'' and verb not in (''approved'', ''reopened'')) and (p_kind is null or p_kind = '''' or kind = p_kind)');
end $$;
