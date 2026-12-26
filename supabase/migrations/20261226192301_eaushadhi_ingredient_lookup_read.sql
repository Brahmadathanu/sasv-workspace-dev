-- Read-only lookup for the Composition "Add line" form: each item of the material master with all its names, its recorded parts
-- and each part's verified e-Aushadhi portal name. Units are not restricted here. No data is changed.
create or replace function public.rpc_eaushadhi_ingredient_lookup_v1() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return jsonb_build_object(
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('name', t.label, 'portal', o.label) order by t.label)
        from regulatory.controlled_term t
        left join regulatory.term_portal_mapping tm on tm.controlled_term_id = t.id and tm.portal_code = 'E_AUSHADHI'
             and tm.mapping_status = 'VERIFIED' and tm.effective_to is null
        left join regulatory.portal_option o on o.id = tm.portal_option_id
       where t.domain_code = 'PART_USED' and t.is_active), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ingredient_identity_id', i.id,
               'canonical_name', m.canonical_name,
               'scientific_name', m.scientific_name,
               'names', coalesce((
                 select jsonb_agg(jsonb_build_object('type', n.name_type, 'value', n.name_value) order by n.is_preferred desc, n.name_value)
                   from public.inv_material_identity_name n
                  where n.material_identity_id = m.id and n.active), '[]'::jsonb),
               'parts', coalesce((
                 select jsonb_agg(p.canonical_part_name order by p.canonical_part_name)
                   from public.inv_material_identity_part p
                  where p.material_identity_id = m.id and p.active), '[]'::jsonb))
             order by m.canonical_name)
        from regulatory.ingredient_identity i
        join public.inv_material_identity m on m.id = i.material_identity_id
       where i.is_active), '[]'::jsonb));
end $f$;

revoke all on function public.rpc_eaushadhi_ingredient_lookup_v1() from public, anon;
grant execute on function public.rpc_eaushadhi_ingredient_lookup_v1() to authenticated;
