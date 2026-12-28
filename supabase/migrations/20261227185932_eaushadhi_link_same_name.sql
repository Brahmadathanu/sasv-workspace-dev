create or replace function public.rpc_eaushadhi_link_same_name_v1(p_line_id bigint, p_ingredient_identity_id bigint, p_apply boolean default false)
returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  s regulatory.source_composition_line%rowtype;
  t record;
  v_found integer := 0; v_done integer := 0; v_skipped integer := 0;
begin
  perform public.rpc_eaushadhi_require_permission(p_apply);
  select * into s from regulatory.source_composition_line x where x.id = p_line_id;
  if s.id is null then raise exception using errcode = 'P0002', message = 'NOT_FOUND: composition line not found'; end if;
  for t in
    select r.product_id, r.source_composition_line_id as line_id, r.row_version
      from regulatory.eaushadhi_line_review r
      join regulatory.source_composition_line o on o.id = r.source_composition_line_id
      left join regulatory.latest_source_line_resolution l on l.source_composition_line_id = o.id
     where o.id <> p_line_id and l.ingredient_identity_id is null and r.review_status <> 'VERIFIED'
       and lower(btrim(o.raw_ingredient_name)) = lower(btrim(s.raw_ingredient_name))
       and lower(btrim(coalesce(o.raw_scientific_name, ''))) = lower(btrim(coalesce(s.raw_scientific_name, '')))
     order by r.product_id, r.source_composition_line_id
  loop
    v_found := v_found + 1;
    if p_apply then
      begin
        perform public.rpc_eaushadhi_line_identity_set_v1(t.product_id, t.line_id, p_ingredient_identity_id, t.row_version,
          'Linked together with another line of the same written and scientific name.');
        v_done := v_done + 1;
      exception when others then
        v_skipped := v_skipped + 1;
      end;
    end if;
  end loop;
  return jsonb_build_object('found', v_found, 'linked', v_done, 'skipped', v_skipped);
end;
$function$;
revoke all on function public.rpc_eaushadhi_link_same_name_v1(bigint, bigint, boolean) from public, anon;
grant execute on function public.rpc_eaushadhi_link_same_name_v1(bigint, bigint, boolean) to authenticated;
