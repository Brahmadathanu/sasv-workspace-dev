create function regulatory.eaushadhi_portal_text_four_eyes_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is not null
     and new.diseases_conditions_portal_review_status = 'VERIFIED'
     and old.diseases_conditions_portal_review_status is distinct from 'VERIFIED' then
    perform regulatory.eaushadhi_four_eyes_check_v1(v_uid, old.saved_for_review_by);
  end if;
  return new;
end;
$function$;

revoke all on function regulatory.eaushadhi_portal_text_four_eyes_guard() from public;

create trigger eaushadhi_product_review_portal_text_four_eyes
  before update on regulatory.eaushadhi_product_review
  for each row execute function regulatory.eaushadhi_portal_text_four_eyes_guard();
