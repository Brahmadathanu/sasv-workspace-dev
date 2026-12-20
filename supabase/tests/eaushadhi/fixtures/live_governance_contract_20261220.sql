-- Read-only snapshot of the LIVE governance functions (project qhmoqtxpeasamtlxaoak), captured 2026-12-20
-- via pg_get_functiondef. TEST FIXTURE ONLY: it lets the isolated database exercise the real four-eyes /
-- saver-tracking / portal-entry-gate behaviour. It is never deployed. Bodies are verbatim from live
-- (the live bodies are the authority; if live changes, regenerate this file).

create function regulatory.eaushadhi_has_role_v1(p_user uuid, p_role text) returns boolean
 language sql stable security definer set search_path to 'public','regulatory','pg_temp' as $f$
  select p_user is not null and exists(select 1 from regulatory.eaushadhi_role_grant g
    where g.user_id=p_user and g.role=p_role and g.active);
$f$;

create function regulatory.eaushadhi_four_eyes_check_v1(p_actor uuid, p_verifier uuid) returns void
 language plpgsql stable security definer set search_path to 'public','regulatory','pg_temp' as $f$
begin
  if not regulatory.eaushadhi_has_role_v1(p_actor,'APPROVER') then
    raise exception using errcode='42501', message='APPROVER_ROLE_REQUIRED',
      hint='Only a colleague with the Approver role can approve this step.'; end if;
  if p_verifier is null then
    raise exception using errcode='42501', message='FOUR_EYES_NOT_SAVED_FOR_REVIEW',
      hint='Save this step for review first; a different person then approves it.'; end if;
  if p_verifier = p_actor then
    raise exception using errcode='42501', message='FOUR_EYES_SAME_PERSON',
      hint='You saved this step for review. A different approver must approve it.'; end if;
end
$f$;

create function regulatory.eaushadhi_review_content_v1(p_table text, p_row jsonb) returns jsonb
 language sql immutable set search_path to 'pg_temp' as $f$
  select case p_table
    when 'eaushadhi_product_review' then jsonb_build_array(
      p_row->'selected_permission_purpose_term_id', p_row->'selected_composition_title',
      p_row->'selected_diseases_conditions_text', p_row->'selected_contains_bhang', p_row->'selected_contains_opium',
      p_row->'selected_contains_other_narcotic', p_row->'selected_contains_schedule_e1',
      p_row->'selected_contains_self_generated_alcohol')
    when 'eaushadhi_product_classification_review' then jsonb_build_array(
      p_row->'selected_product_type_option_id', p_row->'selected_product_category_option_id',
      p_row->'selected_product_subtype_option_id', p_row->'selected_subtype_mode')
    when 'eaushadhi_line_review' then jsonb_build_array(
      p_row->'selected_ingredient_type_option_id', p_row->'selected_ingredient_form_option_id',
      p_row->'selected_part_used_option_id', p_row->'selected_measurement_option_id',
      p_row->'selected_reference_work_term_id')
    when 'eaushadhi_qc_preparation' then jsonb_build_array(p_row->'draft_payload')
  end
$f$;

create function regulatory.eaushadhi_four_eyes_guard() returns trigger
 language plpgsql security definer set search_path to 'public','regulatory','pg_temp' as $f$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return new; end if;
  if (to_jsonb(new)->>TG_ARGV[0]) = 'VERIFIED' and (to_jsonb(old)->>TG_ARGV[0]) is distinct from 'VERIFIED' then
    perform regulatory.eaushadhi_four_eyes_check_v1(v_uid, old.saved_for_review_by);
    if regulatory.eaushadhi_review_content_v1(TG_TABLE_NAME, to_jsonb(new))
         is distinct from regulatory.eaushadhi_review_content_v1(TG_TABLE_NAME, to_jsonb(old)) then
      raise exception using errcode='42501', message='FOUR_EYES_CHANGED_ON_APPROVE',
        hint='You changed this step while approving it. Save your changes for review first; a different person then approves.';
    end if;
  end if;
  return new;
end
$f$;

create function regulatory.eaushadhi_saver_track() returns trigger
 language plpgsql security definer set search_path to 'public','regulatory','pg_temp' as $f$
declare v_uid uuid := auth.uid(); v_new text; v_old text;
begin
  v_new := to_jsonb(new)->>TG_ARGV[0];
  if TG_OP = 'INSERT' then
    if v_uid is not null and v_new not in ('PENDING','VERIFIED') then
      new.saved_for_review_by := v_uid; new.saved_for_review_at := now();
    else
      new.saved_for_review_by := null; new.saved_for_review_at := null;
    end if;
    return new;
  end if;
  v_old := to_jsonb(old)->>TG_ARGV[0];
  if TG_ARGV[1] = 'claim' then
    if v_uid is not null and v_new not in ('PENDING','VERIFIED') and v_old is distinct from 'VERIFIED'
       and new.saved_for_review_by is null then
      new.saved_for_review_by := v_uid; new.saved_for_review_at := now();
    end if;
    return new;
  end if;
  new.saved_for_review_by := old.saved_for_review_by; new.saved_for_review_at := old.saved_for_review_at;
  if v_new = 'VERIFIED' then return new; end if;
  if v_old = 'VERIFIED' or v_new = 'PENDING' then
    new.saved_for_review_by := null; new.saved_for_review_at := null; return new;
  end if;
  if v_uid is not null and regulatory.eaushadhi_review_content_v1(TG_TABLE_NAME, to_jsonb(new))
       is distinct from regulatory.eaushadhi_review_content_v1(TG_TABLE_NAME, to_jsonb(old)) then
    new.saved_for_review_by := v_uid; new.saved_for_review_at := now();
  end if;
  return new;
end
$f$;

create function regulatory.eaushadhi_portal_entry_enabled_v1(p_product_id integer) returns boolean
 language sql stable security definer set search_path to 'public','regulatory','pg_temp' as $f$
  select coalesce((select g.enabled from regulatory.eaushadhi_portal_entry_gate g where g.product_id = p_product_id), false);
$f$;

create function regulatory.eaushadhi_portal_entry_require_v1(p_product_id integer) returns void
 language plpgsql stable security definer set search_path to 'public','regulatory','pg_temp' as $f$
begin
  if not regulatory.eaushadhi_portal_entry_enabled_v1(p_product_id) then
    raise exception using errcode='42501', message='PORTAL_ENTRY_NOT_ENABLED',
      hint='Portal entry is not enabled for this product. An Approver must enable it first.';
  end if;
end
$f$;

create function public.rpc_eaushadhi_require_permission(p_edit boolean default false) returns uuid
 language plpgsql security definer set search_path to 'public','pg_temp' as $f$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception using errcode='42501',message='Not authenticated'; end if;
  if not exists (select 1 from public.user_permissions_canonical up where up.user_id=v_user and up.target='module:e-aushadhi-automation' and ((not p_edit and (up.can_view=true or up.can_edit=true)) or (p_edit and up.can_edit=true))) then
    raise exception using errcode='42501',message='e-Aushadhi Automation permission is required';
  end if;
  return v_user;
end; $f$;

-- Triggers as installed live (product_review / classification_review / line_review / qc_preparation).
create trigger eaushadhi_product_review_four_eyes before update on regulatory.eaushadhi_product_review
  for each row execute function regulatory.eaushadhi_four_eyes_guard('review_status');
create trigger eaushadhi_product_review_saver_1_track before insert or update on regulatory.eaushadhi_product_review
  for each row execute function regulatory.eaushadhi_saver_track('review_status','track');
create trigger eaushadhi_product_review_saver_2_claim before update of review_status on regulatory.eaushadhi_product_review
  for each row execute function regulatory.eaushadhi_saver_track('review_status','claim');
create trigger eaushadhi_line_review_four_eyes before update on regulatory.eaushadhi_line_review
  for each row execute function regulatory.eaushadhi_four_eyes_guard('review_status');
create trigger eaushadhi_line_review_saver_1_track before insert or update on regulatory.eaushadhi_line_review
  for each row execute function regulatory.eaushadhi_saver_track('review_status','track');
create trigger eaushadhi_line_review_saver_2_claim before update of review_status on regulatory.eaushadhi_line_review
  for each row execute function regulatory.eaushadhi_saver_track('review_status','claim');
create trigger eaushadhi_qc_preparation_four_eyes before update on regulatory.eaushadhi_qc_preparation
  for each row execute function regulatory.eaushadhi_four_eyes_guard('preparation_status');
create trigger eaushadhi_qc_preparation_saver_1_track before insert or update on regulatory.eaushadhi_qc_preparation
  for each row execute function regulatory.eaushadhi_saver_track('preparation_status','track');
create trigger eaushadhi_qc_preparation_saver_2_claim before update of preparation_status on regulatory.eaushadhi_qc_preparation
  for each row execute function regulatory.eaushadhi_saver_track('preparation_status','claim');

-- live regulatory.eaushadhi_worker_content_hash (server-side hashing authority for Product Details payloads)
create function regulatory.eaushadhi_worker_content_hash(p_payload jsonb) returns text
 language sql immutable set search_path to 'public','regulatory','extensions','pg_temp' as $f$
with action_items as (
  select coalesce(jsonb_agg((e.value - array['review_status','is_verified','row_version']::text[]) order by e.ord), '[]'::jsonb) as value
  from jsonb_array_elements(coalesce(p_payload->'actions','[]'::jsonb)) with ordinality as e(value, ord)
), composition_items as (
  select coalesce(jsonb_agg((e.value - array['review_status','is_verified','row_version','source_composition_line_id']::text[]) order by e.ord), '[]'::jsonb) as value
  from jsonb_array_elements(coalesce(p_payload->'composition','[]'::jsonb)) with ordinality as e(value, ord)
), classification_item as (
  select case when jsonb_typeof(p_payload->'classification') = 'object'
    then (p_payload->'classification') - array['review_status','is_verified','row_version']::text[] else '{}'::jsonb end as value
), canonical as (
  select jsonb_build_object('product', coalesce(p_payload->'product','{}'::jsonb),
    'details', coalesce(p_payload->'details','{}'::jsonb) - array['review_status','is_verified','row_version']::text[],
    'actions', action_items.value, 'composition', composition_items.value,
    'evidence', coalesce(p_payload->'evidence','{}'::jsonb), 'classification', classification_item.value) as value
  from action_items, composition_items, classification_item
)
select encode(digest(convert_to(canonical.value::text,'UTF8'),'sha256'),'hex') from canonical;
$f$;
