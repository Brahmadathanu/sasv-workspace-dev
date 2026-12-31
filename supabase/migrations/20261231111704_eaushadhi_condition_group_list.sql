-- Lists every condition group, including one that has no action yet (the screens cannot see those without it).
create function public.rpc_eaushadhi_group_list()
returns table(group_id bigint, group_name text, system_id bigint, system_name text)
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select g.id, g.name, s.id, s.name
    from public.condition_group g
    join public.body_system s on s.id = g.body_system_id
   where g.active and s.active
   order by s.name, g.name;
end
$function$;
revoke all on function public.rpc_eaushadhi_group_list() from public, anon;
grant execute on function public.rpc_eaushadhi_group_list() to authenticated;
