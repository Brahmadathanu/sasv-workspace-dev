-- The parts list keeps only the part, its abbreviation and its Malayalam name. The Sanskrit and Tamil fields were never filled.
set local lock_timeout = '800ms';
do $$ begin
  if exists (select 1 from public.officinal_part where num_nonnulls(sanskrit_roman, sanskrit_native, tamil_roman, tamil_native) > 0) then
    raise exception 'A Sanskrit or Tamil part name has been entered; nothing has been changed'; end if;
end $$;
alter table public.officinal_part drop column sanskrit_roman, drop column sanskrit_native, drop column tamil_roman, drop column tamil_native;
alter table public.officinal_part rename column short_form to abbreviation;
alter table public.officinal_part rename constraint officinal_part_short_form_check to officinal_part_abbreviation_check;
update public.officinal_part set malayalam_roman = upper(left(malayalam_roman, 1)) || substr(malayalam_roman, 2) where malayalam_roman is not null;
alter table public.officinal_part add constraint officinal_part_malayalam_roman_capital check (left(malayalam_roman, 1) = upper(left(malayalam_roman, 1)));

create or replace function public.rpc_officinal_part_save(p_id bigint, p_part jsonb) returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_id bigint := p_id; v public.officinal_part;
begin
  perform public.require_permission('module:product-recipes', true);
  select (jsonb_populate_record(null::public.officinal_part, jsonb_object_agg(e.key, app_private.clean_text(e.value)))).* into v from jsonb_each_text(p_part) e;
  if v.name is null then raise exception using errcode='22023', message='Give the name of the part'; end if;
  if v_id is null then
    insert into public.officinal_part(name) values (v.name) returning id into v_id;
  end if;
  update public.officinal_part set name = v.name, abbreviation = v.abbreviation, malayalam_native = v.malayalam_native,
         malayalam_roman = upper(left(v.malayalam_roman, 1)) || substr(v.malayalam_roman, 2) where id = v_id;          -- always starts with a capital
  if not found then raise exception using errcode='P0002', message='This part no longer exists'; end if;
  return v_id;
exception
  when unique_violation then raise exception using errcode='22023', message='This part is already in the list';
  when check_violation then raise exception using errcode='22023', message='A name is too long or in the wrong script for its language';
end
$function$;