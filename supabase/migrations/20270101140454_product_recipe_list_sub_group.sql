-- Product Recipes: the product list also gives the sub-group. Only what the list returns changes; no data is touched.
set local lock_timeout = '800ms';
drop function public.rpc_product_recipe_list();
create function public.rpc_product_recipe_list()
 returns table(product_id integer, product_name text, malayalam_name text, product_status text, category text, sub_category text, product_group text, sub_group text, basis text, ingredients integer, status text, updated_at timestamp with time zone)
 language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.require_permission('module:product-recipes', false);
  return query
  select p.id::integer, p.item::text, p.malayalam_name::text, p.status::text, c.category_name::text, sc.subcategory_name::text, g.group_name::text, sg.sub_group_name::text,
         case when r.id is not null then trim_scale(r.basis_quantity)::text || ' ' || r.basis_unit || coalesce(' of ' || r.basis_weight, '') end,
         (select count(*)::int from public.product_recipe_line l where l.recipe_id = r.id),
         coalesce(r.status, 'NO_RECIPE'), r.updated_at
    from public.products p
    left join public.product_recipe r on r.product_id = p.id
    left join public.sub_groups sg on sg.id = p.sub_group_id
    left join public.product_groups g on g.id = sg.product_group_id
    left join public.sub_categories sc on sc.id = g.sub_category_id
    left join public.categories c on c.id = sc.category_id
   where r.id is not null
      or not (coalesce(c.category_name, '') = 'RM Sales' or coalesce(sc.subcategory_name, '') in ('Semi-finished Goods', 'Traded Goods'))
   order by p.item;
end
$function$;
revoke all on function public.rpc_product_recipe_list() from public, anon;
grant execute on function public.rpc_product_recipe_list() to authenticated, service_role;