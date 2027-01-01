-- Product Recipes: the disclosed ingredient list of every product. Tables start empty; e-Aushadhi is not touched.
set local lock_timeout='5s';

create table public.product_recipe (
  id bigint generated always as identity primary key,
  product_id integer not null unique references public.products(id) on delete restrict,
  basis_quantity numeric not null default 10 check (basis_quantity > 0),
  basis_unit text not null default 'mL' check (btrim(basis_unit) <> ''),          -- mL, g, Capsule, Tablet, Pill ...
  basis_weight text check (btrim(basis_weight) <> ''),                            -- "450 mg" in "Capsule of 450 mg"
  wording text not null default 'is processed out of' check (wording in ('is processed out of', 'contains')),
  status text not null default 'TO_CHECK' check (status in ('TO_CHECK', 'IN_REVIEW', 'APPROVED')),
  row_version bigint not null default 1,
  sent_by uuid, sent_at timestamptz,
  approved_by uuid, approved_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid,
  check ((status = 'APPROVED') = (approved_at is not null)));

create table public.product_recipe_line (
  id bigint generated always as identity primary key,
  recipe_id bigint not null references public.product_recipe(id) on delete restrict,
  line_no integer not null check (line_no > 0),
  material_identity_id bigint references public.inv_material_identity(id) on delete restrict,
  part_term_id bigint references regulatory.controlled_term(id) on delete restrict,
  quantity numeric check (quantity > 0),
  is_qs boolean not null default false,
  uom_id bigint references public.inv_uom(id) on delete restrict,
  publication_id integer references public.publication_details(id) on delete restrict,
  reference_chapter text, reference_page text, reference_yoga text,
  note text,
  source_text jsonb,                                                              -- wording as it stood in the sheet
  check (not (is_qs and (quantity is not null or uom_id is not null))),
  constraint product_recipe_line_order unique (recipe_id, line_no) deferrable initially deferred);
create index ix_product_recipe_line_material on public.product_recipe_line (material_identity_id);

create table public.product_recipe_history (
  id bigint generated always as identity primary key,
  recipe_id bigint not null references public.product_recipe(id) on delete restrict,
  action text not null check (action in ('LOADED', 'SAVED', 'SENT', 'APPROVED', 'REOPENED')),
  reason text,
  snapshot jsonb not null,
  acted_by uuid, acted_at timestamptz not null default now());
create index ix_product_recipe_history on public.product_recipe_history (recipe_id, id desc);

-- No direct reads or writes; everything goes through the functions below.
do $do$
declare t text;
begin
  foreach t in array array['product_recipe', 'product_recipe_line', 'product_recipe_history'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('create policy external_reviewer_quarantine on public.%I as restrictive for all to authenticated using (not (select app_is_external_reviewer())) with check (not (select app_is_external_reviewer()))', t);
    execute format('create trigger external_reviewer_reject_dml before insert or delete or update or truncate on public.%I for each statement execute function app_external_reviewer_reject_dml()', t);
  end loop;
end
$do$;

-- Its own permission. The menu entry is added later, together with the screen.
insert into public.permission_targets(key, kind, label, sort_order, is_assignable)
values ('module:product-recipes', 'module', 'Product Recipes', 646, true);
insert into public.user_permissions_canonical(user_id, target, can_view, can_edit)
select user_id, 'module:product-recipes', can_view, can_edit
  from public.user_permissions_canonical where target = 'module:e-aushadhi-automation' and (can_view or can_edit);

create function app_private.product_recipe_snapshot(p_recipe_id bigint) returns jsonb
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
  select jsonb_build_object(
    'basis_quantity', r.basis_quantity, 'basis_unit', r.basis_unit, 'basis_weight', r.basis_weight, 'wording', r.wording,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'line_no', l.line_no, 'material_identity_id', l.material_identity_id,
               'name', m.canonical_name, 'malayalam_name', m.malayalam_name_native, 'scientific_name', m.scientific_name,
               'part_term_id', l.part_term_id, 'part', t.label,
               'quantity', l.quantity, 'is_qs', l.is_qs, 'uom_id', l.uom_id, 'unit', u.code,
               'publication_id', l.publication_id, 'book', b.text_name,
               'reference_chapter', l.reference_chapter, 'reference_page', l.reference_page, 'reference_yoga', l.reference_yoga,
               'note', l.note, 'source_text', l.source_text) order by l.line_no)
        from public.product_recipe_line l
        left join public.inv_material_identity m on m.id = l.material_identity_id
        left join regulatory.controlled_term t on t.id = l.part_term_id
        left join public.inv_uom u on u.id = l.uom_id
        left join public.publication_details b on b.id = l.publication_id
       where l.recipe_id = r.id), '[]'::jsonb))
    from public.product_recipe r where r.id = p_recipe_id;
$function$;

-- Locks the recipe and refuses a stale screen.
create function app_private.product_recipe_lock(p_product_id integer, p_row_version bigint) returns public.product_recipe
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare r public.product_recipe;
begin
  perform public.require_permission('module:product-recipes', true);
  select * into r from public.product_recipe where product_id = p_product_id for update;
  if not found then raise exception using errcode='P0002', message='This product has no recipe yet'; end if;
  if r.row_version is distinct from p_row_version then
    raise exception using errcode='40001', message='Someone else changed this recipe. Reload it and try again.';
  end if;
  return r;
end
$function$;

create function public.rpc_product_recipe_list()
returns table(product_id integer, product_name text, malayalam_name text, product_status text, category text, sub_category text, product_group text,
              basis text, ingredients integer, status text, updated_at timestamptz)
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.require_permission('module:product-recipes', false);
  return query
  select p.id::integer, p.item::text, p.malayalam_name::text, p.status::text, c.category_name::text, sc.subcategory_name::text, g.group_name::text,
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

create function public.rpc_product_recipe_get(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare r public.product_recipe;
begin
  perform public.require_permission('module:product-recipes', false);
  select * into r from public.product_recipe where product_id = p_product_id;
  if not found then return null; end if;
  return app_private.product_recipe_snapshot(r.id) || jsonb_build_object(
    'product_id', r.product_id, 'status', r.status, 'row_version', r.row_version,
    'sent_by_me', coalesce(r.sent_by = auth.uid(), false), 'approved_by_me', coalesce(r.approved_by = auth.uid(), false), 'approved_at', r.approved_at,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'action', h.action, 'reason', h.reason, 'by', h.acted_by, 'at', h.acted_at, 'snapshot', h.snapshot) order by h.id desc), '[]'::jsonb)
                  from public.product_recipe_history h where h.recipe_id = r.id));
end
$function$;

-- Lists for the pickers: ingredients with every name, parts, units and books.
create function public.rpc_product_recipe_lookup() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.require_permission('module:product-recipes', false);
  return jsonb_build_object(
    'ingredients', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.canonical_name, 'scientific_name', m.scientific_name, 'sanskrit_name', m.sanskrit_name,
        'malayalam_name', m.malayalam_name_native, 'tamil_name', m.tamil_name,
        'names', (select coalesce(jsonb_agg(distinct n.name_value), '[]'::jsonb) from public.inv_material_identity_name n where n.material_identity_id = m.id and n.active),
        'part_term_ids', (select coalesce(jsonb_agg(distinct t.id), '[]'::jsonb) from public.inv_material_identity_part x
                            join regulatory.controlled_term t on t.domain_code = 'PART_USED' and lower(t.label) = lower(x.canonical_part_name)
                           where x.material_identity_id = m.id and x.active),
        'used_in', (select count(distinct l.recipe_id) from public.product_recipe_line l where l.material_identity_id = m.id)) order by m.canonical_name), '[]'::jsonb)
      from public.inv_material_identity m where m.active),
    'parts', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.label) order by lower(t.label)), '[]'::jsonb) from regulatory.controlled_term t where t.domain_code = 'PART_USED' and t.is_active),
    'units', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'code', u.code) order by u.id), '[]'::jsonb) from public.inv_uom u),
    'books', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.text_name) order by b.text_name), '[]'::jsonb) from public.publication_details b));
end
$function$;

-- One save for the whole recipe: basis, lines and their order. Creates the recipe when there is none.
create function public.rpc_product_recipe_save(p_product_id integer, p_row_version bigint, p_recipe jsonb) returns bigint
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  r public.product_recipe; v_uid uuid := auth.uid(); v_line jsonb; v_no integer := 0; v_id bigint; v_keep bigint[] := '{}'; v_last public.product_recipe_history;
begin
  perform public.require_permission('module:product-recipes', true);
  if jsonb_typeof(p_recipe->'lines') is distinct from 'array' then raise exception using errcode='22023', message='The recipe lines are missing'; end if;
  if p_row_version is null then
    insert into public.product_recipe(product_id, created_by, updated_by) values (p_product_id, v_uid, v_uid) on conflict (product_id) do nothing returning * into r;
    if r.id is null then raise exception using errcode='40001', message='Someone else has started this recipe. Reload it and try again.'; end if;
  else
    r := app_private.product_recipe_lock(p_product_id, p_row_version);
  end if;
  if r.status = 'APPROVED' then raise exception using errcode='55000', message='This recipe is approved. Reopen it before changing it.'; end if;

  for v_line in select value from jsonb_array_elements(p_recipe->'lines') loop
    v_no := v_no + 1;
    if (v_line->>'part_term_id') is not null and not exists (
         select 1 from regulatory.controlled_term t where t.id = (v_line->>'part_term_id')::bigint and t.domain_code = 'PART_USED') then
      raise exception using errcode='22023', message=format('Line %s: choose the part from the list', v_no);
    end if;
    v_id := (v_line->>'id')::bigint;
    if v_id is null then
      insert into public.product_recipe_line(recipe_id, line_no) values (r.id, v_no) returning id into v_id;
    end if;
    update public.product_recipe_line set
      line_no = v_no, material_identity_id = (v_line->>'material_identity_id')::bigint, part_term_id = (v_line->>'part_term_id')::bigint,
      quantity = (v_line->>'quantity')::numeric, is_qs = coalesce((v_line->>'is_qs')::boolean, false), uom_id = (v_line->>'uom_id')::bigint,
      publication_id = (v_line->>'publication_id')::integer, reference_chapter = nullif(btrim(v_line->>'reference_chapter'), ''),
      reference_page = nullif(btrim(v_line->>'reference_page'), ''), reference_yoga = nullif(btrim(v_line->>'reference_yoga'), ''),
      note = nullif(btrim(v_line->>'note'), '')
     where id = v_id and recipe_id = r.id;
    if not found or v_id = any(v_keep) then raise exception using errcode='22023', message=format('Line %s does not belong to this recipe', v_no); end if;
    v_keep := v_keep || v_id;
  end loop;
  delete from public.product_recipe_line where recipe_id = r.id and id <> all(v_keep);

  update public.product_recipe set
    basis_quantity = coalesce((p_recipe->>'basis_quantity')::numeric, basis_quantity), basis_unit = coalesce(nullif(btrim(p_recipe->>'basis_unit'), ''), basis_unit),
    basis_weight = nullif(btrim(p_recipe->>'basis_weight'), ''), wording = coalesce(p_recipe->>'wording', wording),
    status = 'TO_CHECK', sent_by = null, sent_at = null, row_version = row_version + 1, updated_at = now(), updated_by = v_uid
   where id = r.id returning * into r;

  -- Autosaves by one person within half an hour stay one history entry.
  select * into v_last from public.product_recipe_history where recipe_id = r.id order by id desc limit 1;
  if v_last.action = 'SAVED' and v_last.acted_by = v_uid and v_last.acted_at > now() - interval '30 minutes' then
    update public.product_recipe_history set snapshot = app_private.product_recipe_snapshot(r.id) where id = v_last.id;
  else
    insert into public.product_recipe_history(recipe_id, action, snapshot, acted_by) values (r.id, 'SAVED', app_private.product_recipe_snapshot(r.id), v_uid);
  end if;
  return r.row_version;
end
$function$;

-- What still stops approval; empty means nothing. A blank part is allowed (salts, sugar) unless the sheet named one we do not know.
create function app_private.product_recipe_gaps(p_recipe_id bigint) returns text[]
language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(array_agg(g.message order by g.line_no), '{}') from (
    select 0 as line_no, 'The recipe has no ingredients' as message where not exists (select 1 from public.product_recipe_line where recipe_id = p_recipe_id)
    union all
    select l.line_no, format('Line %s: %s missing', l.line_no, concat_ws(', ',
             case when l.material_identity_id is null then 'ingredient' end,
             case when (l.part_term_id is null and coalesce(btrim(l.source_text->>'part'), '') not in ('', '-')) then 'part used' end,
             case when not l.is_qs and (l.quantity is null or l.uom_id is null) then 'quantity' end,
             case when x.proprietary and l.publication_id is null then 'book' end))
      from public.product_recipe_line l
      join public.product_recipe r on r.id = l.recipe_id
      cross join lateral (select exists (
        select 1 from public.products p join public.sub_groups sg on sg.id = p.sub_group_id join public.product_groups g on g.id = sg.product_group_id
          join public.sub_categories sc on sc.id = g.sub_category_id where p.id = r.product_id and sc.subcategory_name = 'Proprietary') as proprietary) x
     where l.recipe_id = p_recipe_id
       and (l.material_identity_id is null or (l.part_term_id is null and coalesce(btrim(l.source_text->>'part'), '') not in ('', '-')) or (not l.is_qs and (l.quantity is null or l.uom_id is null)) or (x.proprietary and l.publication_id is null))) g;
$function$;

create function public.rpc_product_recipe_send(p_product_id integer, p_row_version bigint) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare r public.product_recipe; v_gaps text[];
begin
  r := app_private.product_recipe_lock(p_product_id, p_row_version);
  if r.status <> 'TO_CHECK' then raise exception using errcode='55000', message='Only a recipe marked To check can be sent for review'; end if;
  v_gaps := app_private.product_recipe_gaps(r.id);
  if cardinality(v_gaps) > 0 then raise exception using errcode='23514', message=array_to_string(v_gaps, E'\n'); end if;
  update public.product_recipe set status = 'IN_REVIEW', sent_by = auth.uid(), sent_at = now(), row_version = row_version + 1, updated_at = now() where id = r.id;
  insert into public.product_recipe_history(recipe_id, action, snapshot, acted_by) values (r.id, 'SENT', app_private.product_recipe_snapshot(r.id), auth.uid());
  return r.row_version + 1;
end
$function$;

create function public.rpc_product_recipe_approve(p_product_id integer, p_row_version bigint) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare r public.product_recipe; v_gaps text[];
begin
  r := app_private.product_recipe_lock(p_product_id, p_row_version);
  if r.status <> 'IN_REVIEW' then raise exception using errcode='55000', message='Send the recipe for review first'; end if;
  if r.sent_by = auth.uid() then raise exception using errcode='42501', message='You sent this recipe for review. Another person must approve it.'; end if;
  v_gaps := app_private.product_recipe_gaps(r.id);
  if cardinality(v_gaps) > 0 then raise exception using errcode='23514', message=array_to_string(v_gaps, E'\n'); end if;
  update public.product_recipe set status = 'APPROVED', approved_by = auth.uid(), approved_at = now(), row_version = row_version + 1, updated_at = now() where id = r.id;
  insert into public.product_recipe_history(recipe_id, action, snapshot, acted_by) values (r.id, 'APPROVED', app_private.product_recipe_snapshot(r.id), auth.uid());
  return r.row_version + 1;
end
$function$;

create function public.rpc_product_recipe_reopen(p_product_id integer, p_row_version bigint, p_reason text, p_confirm text) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare r public.product_recipe;
begin
  r := app_private.product_recipe_lock(p_product_id, p_row_version);
  if r.status <> 'APPROVED' then raise exception using errcode='55000', message='Only an approved recipe can be reopened'; end if;
  if r.approved_by = auth.uid() then raise exception using errcode='42501', message='You approved this recipe. Another person must reopen it.'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then raise exception using errcode='23514', message='Give a reason of at least 10 characters'; end if;
  if p_confirm is distinct from 'REOPEN' then raise exception using errcode='23514', message='Type REOPEN to confirm'; end if;
  update public.product_recipe set status = 'TO_CHECK', approved_by = null, approved_at = null, sent_by = null, sent_at = null,
         row_version = row_version + 1, updated_at = now() where id = r.id;
  insert into public.product_recipe_history(recipe_id, action, reason, snapshot, acted_by)
  values (r.id, 'REOPENED', btrim(p_reason), app_private.product_recipe_snapshot(r.id), auth.uid());
  return r.row_version + 1;
end
$function$;

do $do$
declare f text;
begin
  foreach f in array array['public.rpc_product_recipe_list()', 'public.rpc_product_recipe_get(integer)', 'public.rpc_product_recipe_lookup()',
    'public.rpc_product_recipe_save(integer,bigint,jsonb)', 'public.rpc_product_recipe_send(integer,bigint)',
    'public.rpc_product_recipe_approve(integer,bigint)', 'public.rpc_product_recipe_reopen(integer,bigint,text,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['app_private.product_recipe_snapshot(bigint)', 'app_private.product_recipe_lock(integer,bigint)', 'app_private.product_recipe_gaps(bigint)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end
$do$;