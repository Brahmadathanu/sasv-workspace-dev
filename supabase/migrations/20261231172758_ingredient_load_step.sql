-- A one-time loading step for the raw material sheet, and a small e-Aushadhi correction.
set local lock_timeout = '800ms';

-- e-Aushadhi keeps getting the plain scientific name; the variety shows only in the name to choose by.
do $do$
declare f text; d text; n text;
begin
  foreach f in array array['public.rpc_eaushadhi_ingredient_lookup_v1()', 'public.rpc_eaushadhi_ingredient_identity_search_v1(text,integer)', 'public.rpc_eaushadhi_source_issue_context(bigint)'] loop
    d := pg_get_functiondef(f::regprocedure);
    n := replace(replace(replace(d, '''scientific_name'', i.name', '''scientific_name'', coalesce(i.scientific_name, i.common_name, i.trade_name)'),
           'i.name as scientific_name', 'coalesce(i.scientific_name, i.common_name, i.trade_name) as scientific_name'), 'ii.name, ii.name,', 'ii.name, coalesce(ii.scientific_name, ii.common_name, ii.trade_name),');
    if n = d then raise exception 'Could not update %', f; end if;
    execute n;
  end loop;
end
$do$;

-- Loads parts and ingredients through the ordinary save functions, so every rule applies. Without p_apply it is a practice: everything is undone and only the count comes back.
-- To be removed after the load.
create function public.rpc_ingredient_load(p_parts jsonb, p_ingredients jsonb, p_apply boolean) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare x jsonb; r jsonb; v_ids jsonb := '[]'; v_iucn bigint; v_category bigint; v_done jsonb;
begin
  perform public.require_permission('module:product-recipes', true);
  select id into strict v_iucn from public.regulation where short_name = 'IUCN';
  for x in select value from jsonb_array_elements(p_parts) loop
    perform public.rpc_officinal_part_save((select id from public.officinal_part where lower(name) = lower(x->>'name')), x);
  end loop;
  insert into public.officinal_part_stock_class(subgroup_id, part_id)
  select s.id, o.id from public.inv_class_subgroup s join public.officinal_part o on lower(o.name) = lower(regexp_replace(s.label, '^Sugar – ', ''))
      or (s.label = 'Sugar – White Crystal' and o.name = 'White Crystal Sugar')
  on conflict (subgroup_id) do nothing;
  for x in select value from jsonb_array_elements(p_ingredients) with ordinality order by ordinality loop
    begin
      if exists (select 1 from (select jsonb_array_elements_text(x->'parts') as p union select n->>'part' from jsonb_array_elements(x->'names') n) q
                  where q.p is not null and not exists (select 1 from public.officinal_part o where lower(o.name) = lower(q.p))) then raise exception 'a part is not in the list'; end if;
      r := public.rpc_ingredient_save((x->>'id')::bigint, (x->>'row_version')::bigint, x || jsonb_build_object(
        'part_ids', (select coalesce(jsonb_agg(o.id), '[]') from jsonb_array_elements_text(x->'parts') p join public.officinal_part o on lower(o.name) = lower(p)),
        'names', (select coalesce(jsonb_agg(n || jsonb_build_object('part_id', (select o.id from public.officinal_part o where lower(o.name) = lower(n->>'part'))) order by i), '[]') from jsonb_array_elements(x->'names') with ordinality t(n, i))));
      if x->>'iucn' is not null and not exists (select 1 from public.ingredient_regulation g where g.ingredient_id = (r->>'id')::bigint and g.regulation_id = v_iucn) then
        select id into strict v_category from public.regulation_category where regulation_id = v_iucn and name like '%(' || (x->>'iucn') || ')';
        r := public.rpc_ingredient_regulations_save((r->>'id')::bigint, (r->>'row_version')::bigint, (r->'regulations') || jsonb_build_array(jsonb_build_object(
          'regulation_id', v_iucn, 'category_id', v_category, 'reference', 'IUCN Red List version 2019-3', 'note', 'From the raw material sheet; not checked against a later version.')));
      end if;
      v_ids := v_ids || (r->'id');
    exception when others then
      raise exception using errcode = 'P0001', message = format('%s: %s', concat_ws(' ', x->>'scientific_name', x->>'common_name', x->>'variety'), sqlerrm);
    end;
  end loop;
  v_done := jsonb_build_object('saved', jsonb_array_length(v_ids), 'ingredients', (select count(*) from public.ingredient), 'names', (select count(*) from public.ingredient_name),
    'ingredient_parts', (select count(*) from public.ingredient_part), 'parts', (select count(*) from public.officinal_part), 'iucn', (select count(*) from public.ingredient_regulation));
  if p_apply is not true then raise exception using errcode = 'P0001', message = 'PRACTICE ' || v_done::text; end if;
  return v_done;
end
$function$;
revoke all on function public.rpc_ingredient_load(jsonb, jsonb, boolean) from public, anon;
grant execute on function public.rpc_ingredient_load(jsonb, jsonb, boolean) to authenticated;