alter table regulatory.eaushadhi_product_review add column diseases_conditions_portal_saved_by uuid;

create or replace function regulatory.eaushadhi_portal_text_four_eyes_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid();
  v_changed boolean := new.selected_diseases_conditions_portal_text is distinct from old.selected_diseases_conditions_portal_text;
  v_system boolean := new.selected_diseases_conditions_portal_text is not distinct from new.suggested_diseases_conditions_portal_text;
begin
  new.diseases_conditions_portal_saved_by := old.diseases_conditions_portal_saved_by;
  if new.diseases_conditions_portal_review_status = 'VERIFIED'
     and old.diseases_conditions_portal_review_status is distinct from 'VERIFIED' then
    if v_uid is null then return new; end if;
    if v_changed and not v_system then
      raise exception using errcode='42501', message='FOUR_EYES_CHANGED_ON_APPROVE',
        hint='You reworded the portal text while approving it. Save it first; a different person then approves.';
    end if;
    if v_changed then new.diseases_conditions_portal_saved_by := null; end if;
    perform regulatory.eaushadhi_four_eyes_check_v1(v_uid,
      coalesce(new.diseases_conditions_portal_saved_by, old.saved_for_review_by));
  elsif v_changed then
    new.diseases_conditions_portal_saved_by :=
      case when new.selected_diseases_conditions_portal_text is null or v_system then null else v_uid end;
  end if;
  return new;
end;
$function$;

drop function public.rpc_eaushadhi_product_portal_text_get(integer);
create function public.rpc_eaushadhi_product_portal_text_get(p_product_id integer)
returns table(product_id integer, canonical_text text, suggested_portal_text text, selected_portal_text text, generation_version text, portal_review_status text, portal_review_notes text, row_version bigint, reviewed_by uuid, reviewed_at timestamptz, wording_typed boolean, wording_typed_by_me boolean)
language plpgsql security definer set search_path to 'public', 'regulatory', 'auth', 'pg_temp'
as $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select pr.product_id, pr.selected_diseases_conditions_text, pr.suggested_diseases_conditions_portal_text,
    pr.selected_diseases_conditions_portal_text, pr.diseases_conditions_portal_generation_version,
    pr.diseases_conditions_portal_review_status, pr.diseases_conditions_portal_review_notes, pr.row_version,
    pr.diseases_conditions_portal_reviewed_by, pr.diseases_conditions_portal_reviewed_at,
    pr.diseases_conditions_portal_saved_by is not null,
    coalesce(pr.diseases_conditions_portal_saved_by = auth.uid(), false)
  from regulatory.eaushadhi_product_review pr
  where pr.product_id = p_product_id;
end;
$function$;
revoke all on function public.rpc_eaushadhi_product_portal_text_get(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_product_portal_text_get(integer) to authenticated, service_role;
