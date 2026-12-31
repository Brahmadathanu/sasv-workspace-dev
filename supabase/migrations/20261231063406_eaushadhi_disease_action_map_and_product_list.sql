-- Disease -> pharmacological action mapping writes, empty action list, seeded-action cleanup, Product List.
create or replace function public.rpc_eaushadhi_disease_map_save(
  p_indication_id bigint, p_name text, p_meaning text, p_action_term_ids bigint[])
returns bigint
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  v_uid uuid;
  v_id bigint := p_indication_id;
  v_name text := nullif(btrim(p_name), '');
  v_actions bigint[];
begin
  v_uid := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'PRODUCT_DETAILS_EDITOR');
  if v_name is null then raise exception using errcode='22023', message='The disease or condition needs a name'; end if;
  if v_name ~ '[,;]' then raise exception using errcode='22023', message='A name cannot contain a comma or semicolon'; end if;
  select array_agg(distinct m.action_id) into v_actions
  from regulatory.eaushadhi_therapeutic_action_map m
  where m.action_term_id = any(p_action_term_ids) and m.mapping_status = 'VERIFIED';
  if coalesce(cardinality(v_actions), 0) = 0
     or cardinality(v_actions) <> (select count(distinct x) from unnest(p_action_term_ids) x) then
    raise exception using errcode='22023', message='Choose at least one pharmacological action from the list';
  end if;
  if exists (select 1 from public.therapeutic_indication t
             where t.active and lower(btrim(t.ayurveda_sanskrit_term)) = lower(v_name)
               and t.id is distinct from p_indication_id) then
    raise exception using errcode='23505', message=format('"%s" is already in the list', v_name);
  end if;
  if v_id is null then
    insert into public.therapeutic_indication(ayurveda_sanskrit_term, modern_equivalent, created_by, updated_by)
    values (v_name, nullif(btrim(p_meaning), ''), v_uid, v_uid) returning id into v_id;
  else
    update public.therapeutic_indication
       set ayurveda_sanskrit_term = v_name, modern_equivalent = nullif(btrim(p_meaning), ''), updated_at = now(), updated_by = v_uid
     where id = v_id and active;
    if not found then raise exception using errcode='P0002', message='That disease is no longer in the list'; end if;
  end if;
  delete from public.therapeutic_indication_action where indication_id = v_id and action_id <> all(v_actions);
  insert into public.therapeutic_indication_action(indication_id, action_id, mapping_status, reviewed_by, reviewed_at, created_by, updated_by)
  select v_id, a, 'VERIFIED', v_uid, now(), v_uid, v_uid from unnest(v_actions) a
  on conflict (indication_id, action_id) do update
    set mapping_status='VERIFIED', reviewed_by=v_uid, reviewed_at=now(), updated_at=now(), updated_by=v_uid;
  return v_id;
end
$function$;
revoke all on function public.rpc_eaushadhi_disease_map_save(bigint, text, text, bigint[]) from public, anon;
grant execute on function public.rpc_eaushadhi_disease_map_save(bigint, text, text, bigint[]) to authenticated;

do $do$
declare
  v_def text := pg_get_functiondef('public.rpc_eaushadhi_product_actions_save(integer,bigint,text[],boolean)'::regprocedure);
  v_old text := 'if p_actions is null or cardinality(p_actions) = 0 then';
begin
  if position(v_old in v_def) = 0 then raise exception 'actions save function has changed; review before applying'; end if;
  execute replace(v_def, v_old, 'if p_actions is null or (p_verify and cardinality(p_actions) = 0) then');
end
$do$;

delete from regulatory.eaushadhi_product_action_review
where review_status = 'PENDING' and created_by is null and reviewed_by is null;

create or replace function public.rpc_eaushadhi_product_list_candidates()
returns table(product_id integer, product_name text, subcategory_name text, group_name text)
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select s.product_id::integer, s.product_name::text, s.subcategory_name::text, s.group_name::text
  from regulatory.licensed_product_scope s
  where not exists (select 1 from regulatory.product_dossier d where d.product_id = s.product_id)
  order by s.product_name;
end
$function$;

create or replace function public.rpc_eaushadhi_product_list_add(p_product_id integer)
returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare v_uid uuid;
begin
  v_uid := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'PRODUCT_DETAILS_EDITOR');
  return regulatory.eaushadhi_ensure_working_rows_detail_v1(p_product_id, v_uid);
end
$function$;
revoke all on function public.rpc_eaushadhi_product_list_candidates() from public, anon;
revoke all on function public.rpc_eaushadhi_product_list_add(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_product_list_candidates() to authenticated;
grant execute on function public.rpc_eaushadhi_product_list_add(integer) to authenticated;
