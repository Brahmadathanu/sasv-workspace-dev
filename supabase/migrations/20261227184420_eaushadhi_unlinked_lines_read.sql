create or replace function public.rpc_eaushadhi_unlinked_lines_v1(p_product_id integer)
returns table(source_composition_line_id bigint)
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select r.source_composition_line_id
    from regulatory.eaushadhi_line_review r
    left join regulatory.latest_source_line_resolution l on l.source_composition_line_id = r.source_composition_line_id
   where r.product_id = p_product_id and l.ingredient_identity_id is null;
end;
$function$;
revoke all on function public.rpc_eaushadhi_unlinked_lines_v1(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_unlinked_lines_v1(integer) to authenticated;
