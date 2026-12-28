create or replace function regulatory.trg_eaushadhi_product_review_portal_projection()
returns trigger language plpgsql set search_path to 'regulatory', 'pg_catalog'
as $function$
declare v_candidate text;
begin
  -- saving the same Diseases / Conditions again must not clear the portal text or its approval
  if tg_op = 'UPDATE' and new.selected_diseases_conditions_text is not distinct from old.selected_diseases_conditions_text then
    return new;
  end if;
  if new.selected_diseases_conditions_text is null or btrim(new.selected_diseases_conditions_text) = '' then
    new.suggested_diseases_conditions_portal_text := null;
    new.selected_diseases_conditions_portal_text := null;
    new.diseases_conditions_portal_generation_version := null;
    new.diseases_conditions_portal_review_status := 'PENDING';
    new.diseases_conditions_portal_reviewed_by := null;
    new.diseases_conditions_portal_reviewed_at := null;
    return new;
  end if;
  v_candidate := regulatory.eaushadhi_diseases_ascii_v1(new.selected_diseases_conditions_text);
  new.suggested_diseases_conditions_portal_text := v_candidate;
  new.selected_diseases_conditions_portal_text := null;
  new.diseases_conditions_portal_generation_version := 'EAUSHADHI_ASCII_V1';
  new.diseases_conditions_portal_review_status := case when v_candidate is null then 'REVIEW_REQUIRED' else 'PENDING' end;
  new.diseases_conditions_portal_reviewed_by := null;
  new.diseases_conditions_portal_reviewed_at := null;
  return new;
end;
$function$;
