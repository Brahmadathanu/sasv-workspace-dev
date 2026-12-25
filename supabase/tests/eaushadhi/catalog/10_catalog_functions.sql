-- 10_catalog_functions.sql — live function bodies (regulatory/public) transcribed from pg_get_functiondef via read-only catalog
-- inspection of the production project on 2026-12-20. Bodies are verbatim except where noted. Loaded with
-- check_function_bodies = off because plpgsql/sql bodies reference tables created afterwards.
set check_function_bodies = off;
create extension if not exists pg_trgm with schema extensions;

-- external-reviewer quarantine support (RLS restrictive policy + DML guard trigger depend on these)
create table if not exists public.external_reviewer_access_subject (user_id uuid primary key);

create or replace function public.app_is_external_reviewer() returns boolean language sql stable security definer
set search_path to 'pg_catalog', 'public' as $function$
  SELECT EXISTS (SELECT 1 FROM public.external_reviewer_access_subject e WHERE e.user_id = auth.uid());
$function$;

create or replace function public.app_external_reviewer_reject_dml() returns trigger language plpgsql
set search_path to 'pg_catalog', 'public' as $function$
BEGIN
  IF auth.uid() IS NOT NULL AND public.app_is_external_reviewer() THEN
    RAISE EXCEPTION 'External reviewer accounts are not permitted to modify SASV records'
      USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$function$;

-- NOTE (documented normalisation): live public.set_audit_cols body uses CRLF line endings; the fingerprint strips CR.
create or replace function public.set_audit_cols() returns trigger language plpgsql security definer
set search_path to 'public' as $function$
begin
  if tg_op = 'INSERT' then
    if NEW.created_at is null then NEW.created_at := now(); end if;
    NEW.updated_at := now();

    if NEW.created_by is null then NEW.created_by := auth.uid(); end if;
    NEW.updated_by := auth.uid();
  elsif tg_op = 'UPDATE' then
    NEW.updated_at := now();
    NEW.updated_by := auth.uid();
  end if;
  return NEW;
end;
$function$;

create or replace function regulatory.normalize_controlled_term_alias(p_text text) returns text language sql immutable strict
set search_path to '' as $function$
  select lower(regexp_replace(btrim(p_text), '[[:space:]]+', ' ', 'g'));
$function$;

create or replace function regulatory.trg_set_updated_at() returns trigger language plpgsql set search_path to '' as $function$
begin
  new.updated_at := now();
  if to_jsonb(new) ? 'row_version' and tg_op = 'UPDATE' then
    new := jsonb_populate_record(new, jsonb_build_object(
      'row_version', coalesce((to_jsonb(old)->>'row_version')::bigint, 0) + 1
    ));
  end if;
  return new;
end;
$function$;

create or replace function regulatory.trg_audit_row() returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_old jsonb;
  v_new jsonb;
  v_key text;
begin
  if tg_op = 'INSERT' then
    v_old := null;
    v_new := to_jsonb(new);
  elsif tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
  else
    v_old := to_jsonb(old);
    v_new := null;
  end if;

  v_key := coalesce(
    v_new->>'id', v_new->>'product_id', v_new->>'study_id',
    v_old->>'id', v_old->>'product_id', v_old->>'study_id'
  );

  insert into regulatory.audit_event(
    entity_schema, entity_table, entity_key, action,
    old_data, new_data, actor_user_id, application_name
  )
  values (
    tg_table_schema, tg_table_name, v_key, tg_op,
    v_old, v_new, auth.uid(), current_setting('application_name', true)
  );

  return case when tg_op = 'DELETE' then old else new end;
end;
$function$;

create or replace function regulatory.trg_guard_audit_immutable() returns trigger language plpgsql set search_path to '' as $function$
begin
  raise exception 'regulatory.audit_event is append-only';
end;
$function$;

create or replace function regulatory.assert_term_domain(p_term_id bigint, p_expected_domain text) returns void language plpgsql stable
set search_path to '' as $function$
begin
  if p_term_id is null then
    return;
  end if;

  if not exists (
    select 1
    from regulatory.controlled_term t
    where t.id = p_term_id
      and t.domain_code = p_expected_domain
      and t.is_active
  ) then
    raise exception 'Controlled term % is not an active % term', p_term_id, p_expected_domain;
  end if;
end;
$function$;

create or replace function regulatory.trg_validate_product_dossier_terms() returns trigger language plpgsql set search_path to '' as $function$
begin
  perform regulatory.assert_term_domain(new.system_term_id, 'SYSTEM');
  perform regulatory.assert_term_domain(new.medicine_class_term_id, 'MEDICINE_CLASS');
  perform regulatory.assert_term_domain(new.dosage_form_term_id, 'DOSAGE_FORM');
  perform regulatory.assert_term_domain(new.subtype_term_id, 'PRODUCT_SUBTYPE');
  perform regulatory.assert_term_domain(new.permission_purpose_term_id, 'PERMISSION_PURPOSE');
  return new;
end;
$function$;

create or replace function regulatory.trg_validate_pharmacological_action_term() returns trigger language plpgsql set search_path to '' as $function$
begin
  perform regulatory.assert_term_domain(new.action_term_id, 'PHARMACOLOGICAL_ACTION');
  return new;
end;
$function$;

create or replace function regulatory.trg_guard_approved_formulation() returns trigger language plpgsql set search_path to '' as $function$
begin
  if tg_op = 'DELETE' and old.status = 'APPROVED' then
    raise exception 'Approved formulation versions cannot be deleted; retire them instead';
  end if;

  if tg_op = 'UPDATE' and old.status = 'APPROVED' then
    if new.status not in ('APPROVED','RETIRED') then
      raise exception 'Approved formulation may only remain approved or be retired';
    end if;

    if (
      to_jsonb(new) - array['status','effective_to','updated_at','updated_by']
    ) is distinct from (
      to_jsonb(old) - array['status','effective_to','updated_at','updated_by']
    ) then
      raise exception 'Approved formulation content is immutable; create a new version';
    end if;

    if new.status = 'RETIRED' and new.effective_to is null then
      raise exception 'Retiring an approved formulation requires effective_to';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$function$;

create or replace function regulatory.reject_source_evidence_mutation() returns trigger language plpgsql set search_path to '' as $function$
begin
  raise exception 'Source evidence is append-only: %.% cannot be updated or deleted',
    tg_table_schema, tg_table_name;
end;
$function$;

create or replace function regulatory.enforce_product_resolution_scope() returns trigger language plpgsql set search_path to '' as $function$
begin
  -- FIXTURE STAND-IN: live body reads regulatory.source_product_record and public.v_product_details. The
  -- source_product_record table is not modelled; this package never inserts into source_product_resolution.
  return new;
end;
$function$;

create or replace function regulatory.enforce_one_verified_reference_mapping() returns trigger language plpgsql
set search_path to 'regulatory', 'pg_temp' as $function$
begin
  if new.mapping_status = 'VERIFIED'
     and (new.effective_from is null or new.effective_from <= now())
     and (new.effective_to is null or new.effective_to > now())
     and exists (select 1 from regulatory.controlled_term ct
                 where ct.id = new.controlled_term_id and ct.domain_code = 'REFERENCE_WORK')
     and exists (select 1 from regulatory.portal_option po
                 where po.id = new.portal_option_id and po.domain_code = 'REFERENCE')
     and exists (
       select 1 from regulatory.term_portal_mapping m
       where m.controlled_term_id = new.controlled_term_id
         and m.portal_code = 'E_AUSHADHI'
         and m.mapping_status = 'VERIFIED' and m.id is distinct from new.id
         and (m.effective_from is null or m.effective_from <= now())
         and (m.effective_to is null or m.effective_to > now())
     ) then
    raise exception 'Only one active VERIFIED E_AUSHADHI REFERENCE mapping is allowed per canonical term'
      using errcode = '23505';
  end if;
  return new;
end
$function$;

create or replace function regulatory.eaushadhi_diseases_ascii_v1(p_text text) returns text language plpgsql immutable strict
set search_path to 'pg_catalog' as $function$
declare
  v text := p_text;
begin
  v := replace(v, 'R̥', 'Ri');
  v := replace(v, 'r̥', 'ri');

  v := replace(v, 'Ś', 'Sh');
  v := replace(v, 'ś', 'sh');
  v := replace(v, 'Ṣ', 'Sh');
  v := replace(v, 'ṣ', 'sh');

  v := replace(v, 'Ā', 'A');
  v := replace(v, 'ā', 'a');
  v := replace(v, 'Ī', 'I');
  v := replace(v, 'ī', 'i');
  v := replace(v, 'Ū', 'U');
  v := replace(v, 'ū', 'u');
  v := replace(v, 'Ē', 'E');
  v := replace(v, 'ē', 'e');
  v := replace(v, 'Ō', 'O');
  v := replace(v, 'ō', 'o');

  v := replace(v, 'Ṛ', 'Ri');
  v := replace(v, 'ṛ', 'ri');
  v := replace(v, 'Ṭ', 'T');
  v := replace(v, 'ṭ', 't');
  v := replace(v, 'Ḍ', 'D');
  v := replace(v, 'ḍ', 'd');
  v := replace(v, 'Ṇ', 'N');
  v := replace(v, 'ṇ', 'n');
  v := replace(v, 'Ḷ', 'L');
  v := replace(v, 'ḷ', 'l');
  v := replace(v, 'Ñ', 'Ny');
  v := replace(v, 'ñ', 'ny');
  v := replace(v, 'Ṅ', 'Ng');
  v := replace(v, 'ṅ', 'ng');
  v := replace(v, 'ṉ', 'n');
  v := replace(v, 'Ḥ', 'H');
  v := replace(v, 'ḥ', 'h');
  v := replace(v, 'Ṃ', 'M');
  v := replace(v, 'ṃ', 'm');
  v := replace(v, 'Ṁ', 'M');
  v := replace(v, 'ṁ', 'm');

  if v ~ '[^\x00-\x7F]' then
    return null;
  end if;

  v := regexp_replace(v, '[^A-Za-z0-9 ,;:/@.''-]+', ' ', 'g');
  v := regexp_replace(v, '[[:space:]]+', ' ', 'g');
  -- Remove whitespace accidentally introduced immediately before allowed punctuation.
  v := regexp_replace(v, '[[:space:]]+([,;:/.])', '\1', 'g');
  v := btrim(v);

  if v = '' then
    return null;
  end if;

  return v;
end;
$function$;

create or replace function regulatory.trg_eaushadhi_product_review_portal_projection() returns trigger language plpgsql
set search_path to 'regulatory', 'pg_catalog' as $function$
declare
  v_candidate text;
begin
  if new.selected_diseases_conditions_text is null
     or btrim(new.selected_diseases_conditions_text) = '' then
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
  new.diseases_conditions_portal_review_status :=
    case when v_candidate is null then 'REVIEW_REQUIRED' else 'PENDING' end;
  new.diseases_conditions_portal_reviewed_by := null;
  new.diseases_conditions_portal_reviewed_at := null;

  return new;
end;
$function$;

create or replace function regulatory.eaushadhi_qc_evidence_binding_immutable() returns trigger language plpgsql
set search_path to 'pg_temp' as $function$
begin raise exception using errcode='55000', message='QC evidence binding is append-only'; end $function$;

create or replace function regulatory.eaushadhi_worker_content_hash(p_payload jsonb) returns text language sql immutable
set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $function$
with action_items as (
  select coalesce(
    jsonb_agg((e.value - array['review_status','is_verified','row_version']::text[]) order by e.ord),
    '[]'::jsonb
  ) as value
  from jsonb_array_elements(coalesce(p_payload->'actions','[]'::jsonb)) with ordinality as e(value, ord)
), composition_items as (
  select coalesce(
    jsonb_agg((e.value - array['review_status','is_verified','row_version','source_composition_line_id']::text[]) order by e.ord),
    '[]'::jsonb
  ) as value
  from jsonb_array_elements(coalesce(p_payload->'composition','[]'::jsonb)) with ordinality as e(value, ord)
), classification_item as (
  select case
    when jsonb_typeof(p_payload->'classification') = 'object' then
      (p_payload->'classification') - array['review_status','is_verified','row_version']::text[]
    else '{}'::jsonb
  end as value
), canonical as (
  select jsonb_build_object(
    'product', coalesce(p_payload->'product','{}'::jsonb),
    'details', coalesce(p_payload->'details','{}'::jsonb) - array['review_status','is_verified','row_version']::text[],
    'actions', action_items.value,
    'composition', composition_items.value,
    'evidence', coalesce(p_payload->'evidence','{}'::jsonb),
    'classification', classification_item.value
  ) as value
  from action_items, composition_items, classification_item
)
select encode(digest(convert_to(canonical.value::text,'UTF8'),'sha256'),'hex')
from canonical;
$function$;

create or replace function regulatory.eaushadhi_action_saver_track() returns trigger language plpgsql security definer
set search_path to 'public', 'regulatory', 'pg_temp' as $function$
begin
  new.saved_for_review_by := old.saved_for_review_by; new.saved_for_review_at := old.saved_for_review_at;
  if old.review_status = 'VERIFIED' and new.review_status <> 'VERIFIED' then
    new.saved_for_review_by := null; new.saved_for_review_at := null;
  end if;
  return new;
end
$function$;

create or replace function regulatory.eaushadhi_four_eyes_action_guard() returns trigger language plpgsql security definer
set search_path to 'public', 'regulatory', 'pg_temp' as $function$
declare v_uid uuid := auth.uid(); v_key text;
begin
  if v_uid is null then
    if TG_OP = 'INSERT' then new.saved_for_review_by := null; new.saved_for_review_at := null; return new; end if;
    return old;
  end if;
  if TG_OP = 'DELETE' then
    v_key := 'eaushadhi_four_eyes.action_' || old.product_id;
    if old.review_status <> 'VERIFIED' and old.saved_for_review_by is not null then
      perform set_config(v_key, old.saved_for_review_by::text, true);
    end if;
    return old;
  end if;
  if new.review_status = 'VERIFIED' then
    new.saved_for_review_by := nullif(current_setting('eaushadhi_four_eyes.action_' || new.product_id, true), '')::uuid;
    perform regulatory.eaushadhi_four_eyes_check_v1(v_uid, new.saved_for_review_by);
    new.saved_for_review_at := null;
  elsif new.review_status = 'PENDING' then
    new.saved_for_review_by := null; new.saved_for_review_at := null;
  else
    new.saved_for_review_by := v_uid; new.saved_for_review_at := now();
  end if;
  return new;
end
$function$;

create or replace function regulatory.eaushadhi_saver_track() returns trigger language plpgsql security definer
set search_path to 'public', 'regulatory', 'pg_temp' as $function$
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
    -- R5: runs after 'track' (name order); first stage save claims an empty saver.
    -- A reopen (OLD VERIFIED) never claims: all reopen paths require OLD VERIFIED (R2 wins).
    if v_uid is not null and v_new not in ('PENDING','VERIFIED') and v_old is distinct from 'VERIFIED'
       and new.saved_for_review_by is null then
      new.saved_for_review_by := v_uid; new.saved_for_review_at := now();
    end if;
    return new;
  end if;
  -- 'track': pin first, then apply R2/R3/R4.
  new.saved_for_review_by := old.saved_for_review_by; new.saved_for_review_at := old.saved_for_review_at;
  if v_new = 'VERIFIED' then return new; end if;                                     -- R7 handled by guard
  if v_old = 'VERIFIED' or v_new = 'PENDING' then                                    -- R2, R3
    new.saved_for_review_by := null; new.saved_for_review_at := null; return new;
  end if;
  if v_uid is not null and regulatory.eaushadhi_review_content_v1(TG_TABLE_NAME, to_jsonb(new))
       is distinct from regulatory.eaushadhi_review_content_v1(TG_TABLE_NAME, to_jsonb(old)) then  -- R4
    new.saved_for_review_by := v_uid; new.saved_for_review_at := now();
  end if;
  return new;                                                                         -- R6
end
$function$;

create or replace function regulatory.eaushadhi_qc_fact_evidence_reasons_v1(p_fact_evidence jsonb) returns text[] language plpgsql immutable
set search_path to 'pg_temp' as $function$
declare v_reasons text[] := '{}'; v_fact text; v_item jsonb;
begin
  if p_fact_evidence is null or jsonb_typeof(p_fact_evidence) <> 'object' then return array['FACT_EVIDENCE_REQUIRED']; end if;
  for v_fact in select jsonb_object_keys(p_fact_evidence) loop
    if v_fact <> all(array['study_start_date','study_end_date','report_date','testing_protocol','batches','shelf_life_months']) then
      v_reasons := array_append(v_reasons, 'FACT_UNKNOWN_'||upper(v_fact)); end if;
  end loop;
  foreach v_fact in array array['study_start_date','study_end_date','report_date','testing_protocol','batches','shelf_life_months'] loop
    v_item := p_fact_evidence->v_fact;
    if v_item is null or jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item->'supported_by_report') <> 'boolean' then
      v_reasons := array_append(v_reasons, 'FACT_STATUS_REQUIRED_'||upper(v_fact));
    elsif (v_item->>'supported_by_report')::boolean = true
      and length(btrim(coalesce(v_item->>'source_reference',''))) < 5 then
      v_reasons := array_append(v_reasons, 'SUPPORTED_FACT_REFERENCE_REQUIRED_'||upper(v_fact));
    elsif (v_item->>'supported_by_report')::boolean = false
      and length(btrim(coalesce(v_item->>'evidence_note',''))) < 10 then
      v_reasons := array_append(v_reasons, 'UNSUPPORTED_FACT_NOTE_REQUIRED_'||upper(v_fact));
    end if;
  end loop;
  return v_reasons;
end $function$;

create or replace function regulatory.eaushadhi_qc_evidence_recheck_v1(p_preparation_id uuid) returns jsonb language plpgsql stable security definer
set search_path to 'public', 'regulatory', 'pg_temp' as $function$
declare p regulatory.eaushadhi_qc_preparation%rowtype; b regulatory.eaushadhi_qc_evidence_binding%rowtype;
  r regulatory.eaushadhi_qc_report_reservation%rowtype; o record; v_reasons text[] := '{}'; v_sup boolean := false;
begin
  select * into p from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id;
  if not found then return jsonb_build_object('valid',false,'reasons',jsonb_build_array('PREPARATION_MISSING'),'checked_at',now()); end if;
  if p.preparation_status <> 'VERIFIED' then v_reasons := array_append(v_reasons,'NOT_SOURCE_VERIFIED'); end if;
  select * into b from regulatory.eaushadhi_qc_evidence_binding
   where preparation_id=p.preparation_id order by preparation_row_version desc limit 1;
  if not found then
    v_reasons := array_append(v_reasons,'NO_BINDING');
  else
    v_sup := exists(select 1 from regulatory.eaushadhi_qc_evidence_supersession s where s.binding_id=b.binding_id);
    if v_sup then v_reasons := array_append(v_reasons,'BINDING_SUPERSEDED'); end if;
    if b.preparation_row_version <> p.row_version then v_reasons := array_append(v_reasons,'BINDING_STALE_PREPARATION_VERSION'); end if;
    if b.verified_payload_hash is distinct from p.verified_payload_hash then v_reasons := array_append(v_reasons,'PAYLOAD_HASH_CHANGED'); end if;
    if (p.draft_payload->>'report_sha256') is distinct from b.verified_sha256 then v_reasons := array_append(v_reasons,'PAYLOAD_REPORT_MISMATCH'); end if;
    if cardinality(regulatory.eaushadhi_qc_fact_evidence_reasons_v1(b.fact_evidence)) > 0 then v_reasons := array_append(v_reasons,'FACT_EVIDENCE_INCOMPLETE'); end if;
    select * into r from regulatory.eaushadhi_qc_report_reservation where reservation_id=b.reservation_id;
    if not found then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_RESERVATION_ID');
    else
      if r.status is distinct from 'REGISTERED' or r.integrity_status is distinct from 'VERIFIED_BYTES' then
        v_reasons := array_append(v_reasons,'RESERVATION_NOT_VERIFIED_BYTES'); end if;
      if r.preparation_id is distinct from b.preparation_id then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_PREPARATION_ID'); end if;
      if r.product_id is distinct from p.product_id then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_PRODUCT_ID'); end if;
      if r.version_no is distinct from b.report_version_no then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_REPORT_VERSION'); end if;
      if r.expected_bucket is distinct from b.storage_bucket then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_STORAGE_BUCKET'); end if;
      if r.expected_storage_path is distinct from b.storage_path then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_STORAGE_PATH'); end if;
      if r.storage_object_id is distinct from b.storage_object_id then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_STORAGE_OBJECT_ID'); end if;
      if r.storage_object_version is distinct from b.storage_object_version then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_STORAGE_OBJECT_VERSION'); end if;
      if r.document_asset_id is distinct from b.document_asset_id then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_DOCUMENT_ASSET_ID'); end if;
      if r.verified_sha256 is distinct from b.verified_sha256 then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_VERIFIED_SHA256'); end if;
      if r.verified_size_bytes is distinct from b.verified_size_bytes then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_VERIFIED_SIZE'); end if;
      if r.bytes_checked_at is distinct from b.bytes_checked_at then v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_BYTES_CHECKED_AT'); end if;
    end if;
    if not exists(select 1 from regulatory.eaushadhi_qc_report_event e where e.event_id=b.byte_event_id
         and e.reservation_id=b.reservation_id and e.event_type='BYTES_VERIFIED'
         and e.event_payload->>'computed_sha256'=b.verified_sha256
         and e.event_payload->>'object_version'=b.storage_object_version) then
      v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_BYTE_EVENT'); end if;
    select so.id, so.bucket_id, so.name, so.version, so.metadata->>'size' sz, so.archived_at, coalesce(so.is_delete_marker,false) del into o
      from storage.objects so where so.id=b.storage_object_id;
    if not found or o.del or o.archived_at is not null then
      v_reasons := array_append(v_reasons,'OBJECT_MISSING');
    else
      if o.bucket_id is distinct from b.storage_bucket or o.name is distinct from b.storage_path then v_reasons := array_append(v_reasons,'OBJECT_LOCATION_CHANGED'); end if;
      if o.version is distinct from b.storage_object_version then v_reasons := array_append(v_reasons,'OBJECT_CHANGED'); end if;
      if o.sz is distinct from b.verified_size_bytes::text then v_reasons := array_append(v_reasons,'SIZE_CHANGED'); end if;
    end if;
    if exists(select 1 from storage.objects so where so.bucket_id=b.storage_bucket and so.name=b.storage_path and so.id is distinct from b.storage_object_id) then
      v_reasons := array_append(v_reasons,'OBJECT_CHANGED'); end if;
    if not exists(select 1 from regulatory.document_asset da where da.id=b.document_asset_id and da.is_active
         and da.document_type='QC_TEST_REPORT' and da.storage_bucket=b.storage_bucket and da.storage_path=b.storage_path) then
      v_reasons := array_append(v_reasons,'TUPLE_MISMATCH_DOCUMENT_ASSET'); end if;
    if not exists(select 1 from regulatory.document_asset da where da.id=b.document_asset_id and da.is_active
         and da.generation_status='VERIFIED' and da.metadata_json->>'verified_sha256'=b.verified_sha256) then
      v_reasons := array_append(v_reasons,'ASSET_NOT_VERIFIED'); end if;
    if exists(select 1 from regulatory.eaushadhi_qc_report_reservation x where x.preparation_id=p.preparation_id
         and x.status='REGISTERED' and x.version_no > b.report_version_no) then
      v_reasons := array_append(v_reasons,'SUPERSEDED_BY_NEWER_REPORT'); end if;
  end if;
  return jsonb_build_object('valid', cardinality(v_reasons)=0, 'reasons', to_jsonb(v_reasons),
    'binding_id', b.binding_id, 'reservation_id', b.reservation_id, 'verified_sha256', b.verified_sha256,
    'binding_superseded', v_sup, 'fact_evidence', b.fact_evidence,
    'portal_laboratory_candidate_status', 'CANDIDATE_ONLY_NOT_GOVERNED_BY_B3', 'checked_at', now());
end $function$;

create or replace function regulatory.eaushadhi_qc_readiness_v1(p_preparation_id uuid) returns jsonb language plpgsql stable security definer
set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $function$
declare p regulatory.eaushadhi_qc_preparation%rowtype; v_re jsonb; b regulatory.eaushadhi_qc_evidence_binding%rowtype;
  v_reasons text[] := '{}'; v_supported text[] := '{}'; v_asserted jsonb := '[]'; v_fact text; v_acc regulatory.eaushadhi_qc_fact_acceptance%rowtype;
  lb regulatory.eaushadhi_qc_lab_basis%rowtype; v_lab jsonb := null; v_acc_ids bigint[] := '{}'; v_flags text[] := '{}';
  v_provisional boolean := false;
begin
  select * into p from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id;
  if not found then return jsonb_build_object('status','NOT_READY','reasons',jsonb_build_array('PREPARATION_MISSING'),'checked_at',now()); end if;
  v_re := regulatory.eaushadhi_qc_evidence_recheck_v1(p_preparation_id);
  if (v_re->>'valid')::boolean is distinct from true then
    select array_agg('EVIDENCE_'||x) into v_reasons from jsonb_array_elements_text(v_re->'reasons') x;
    v_reasons := coalesce(v_reasons, array['EVIDENCE_NOT_VALID']);
  else
    select * into b from regulatory.eaushadhi_qc_evidence_binding where binding_id=(v_re->>'binding_id')::bigint;
    if encode(extensions.digest(convert_to(p.draft_payload::text,'UTF8'),'sha256'),'hex') is distinct from b.verified_payload_hash then
      v_reasons := array_append(v_reasons,'PAYLOAD_DRIFT_SINCE_VERIFY'); end if;
    foreach v_fact in array array['study_start_date','study_end_date','report_date','testing_protocol','batches','shelf_life_months'] loop
      if (b.fact_evidence->v_fact->>'supported_by_report')::boolean then
        v_supported := array_append(v_supported, v_fact);
      else
        -- B5 R2: the HEAD of the correction chain governs (originals retained, never overwritten)
        select * into v_acc from regulatory.eaushadhi_qc_fact_acceptance a where a.binding_id=b.binding_id and a.fact_key=v_fact
          and not exists(select 1 from regulatory.eaushadhi_qc_fact_acceptance n where n.supersedes_acceptance_id=a.acceptance_id)
          order by a.acceptance_id desc limit 1;
        if not found then
          v_reasons := array_append(v_reasons, 'FACT_ACCEPTANCE_MISSING_'||upper(v_fact));
          v_asserted := v_asserted || jsonb_build_array(jsonb_build_object('fact',v_fact,'accepted',false,'note',b.fact_evidence->v_fact->>'evidence_note'));
        else
          v_acc_ids := array_append(v_acc_ids, v_acc.acceptance_id);
          if v_acc.accepted_by = b.bound_by then
            v_flags := array_append(v_flags, 'SELF_ACCEPTED_'||upper(v_fact));
            v_reasons := array_append(v_reasons, 'FACT_SELF_ACCEPTED_'||upper(v_fact));  -- R2: blocking; needs a distinct editor
          end if;
          v_asserted := v_asserted || jsonb_build_array(jsonb_build_object('fact',v_fact,'accepted',true,
            'acceptance_id',v_acc.acceptance_id,'basis_category',v_acc.basis_category,'self_accepted',v_acc.accepted_by=b.bound_by,
            'accepted_by',v_acc.accepted_by,'accepted_at',v_acc.accepted_at,'basis_note',v_acc.basis_note,
            'supersedes_acceptance_id',v_acc.supersedes_acceptance_id,'correction_reason',v_acc.correction_reason,
            'chain_length',(select count(*) from regulatory.eaushadhi_qc_fact_acceptance c where c.binding_id=b.binding_id and c.fact_key=v_fact)));
        end if;
      end if;
    end loop;
  end if;
  -- lab governance (outsourced QC only). Head of the decision chain governs.
  if coalesce(p.draft_payload->>'quality_control_mode','') = 'OUT' then
    select * into lb from regulatory.eaushadhi_qc_lab_basis l where l.preparation_id=p.preparation_id
      and not exists(select 1 from regulatory.eaushadhi_qc_lab_basis n where n.supersedes_lab_basis_id=l.lab_basis_id)
      order by l.lab_basis_id desc limit 1;
    if not found then v_reasons := array_append(v_reasons,'LAB_DECISION_MISSING');
    else
      v_lab := jsonb_build_object('lab_basis_id',lb.lab_basis_id,'decision_action',lb.decision_action,
        'supersedes_lab_basis_id',lb.supersedes_lab_basis_id,'internal_selection',lb.basis_status,'basis_type',lb.basis_type,
        'report_issuer',lb.issuer_name,'portal_laboratory',lb.portal_lab_label,'portal_external_id',lb.portal_external_id,
        'legal_lab_identity_verified',lb.legal_lab_identity_verified,'portal_eligibility_verified',lb.portal_eligibility_verified,
        'issuer_equals_portal_laboratory', null,
        'statement','Portal laboratory is an internal provisional selection. It is not the report issuer, and the two have not been verified as the same legal laboratory.',
        'binding_id',lb.binding_id,'preparation_row_version',lb.preparation_row_version,'recorded_by',lb.recorded_by,'recorded_at',lb.recorded_at,
        'rationale',lb.basis_note,'document_reference',lb.document_reference);
      if lb.basis_status = 'WITHDRAWN' then v_reasons := array_append(v_reasons,'LAB_DECISION_WITHDRAWN');
      elsif lb.basis_status = 'PROVISIONALLY_APPROVED' then v_provisional := true; end if;
      if b.binding_id is null or lb.binding_id is distinct from b.binding_id or lb.preparation_row_version is distinct from p.row_version then
        v_reasons := array_append(v_reasons,'LAB_DECISION_STALE_BINDING'); end if;
      if lb.issuer_name is distinct from btrim(coalesce(p.draft_payload->>'source_report_issuer',''))
         or lb.portal_lab_label is distinct from btrim(coalesce(p.draft_payload->>'portal_laboratory_candidate','')) then
        v_reasons := array_append(v_reasons,'LAB_DECISION_STALE_FIELDS'); end if;
      if not exists(select 1 from regulatory.portal_option o where o.id=lb.portal_option_id and o.is_active
           and btrim(o.label)=lb.portal_lab_label and o.external_id=lb.portal_external_id) then
        v_reasons := array_append(v_reasons,'LAB_PORTAL_OPTION_INACTIVE'); end if;
      if lb.document_asset_id is not null and not exists(select 1 from regulatory.document_asset da where da.id=lb.document_asset_id and da.is_active) then
        v_reasons := array_append(v_reasons,'LAB_BASIS_DOCUMENT_INACTIVE'); end if;
    end if;
  end if;
  if v_provisional then v_flags := array_append(v_flags,'LAB_PROVISIONAL_LEGAL_IDENTITY_UNVERIFIED'); end if;
  return jsonb_build_object(
    'status', case when cardinality(v_reasons)>0 then 'NOT_READY' when v_provisional then 'READY_PROVISIONAL' else 'READY' end,
    'reasons', to_jsonb(v_reasons), 'flags', to_jsonb(v_flags),
    'preparation_id', p.preparation_id, 'preparation_row_version', p.row_version,
    'binding_id', b.binding_id, 'verified_by', b.bound_by, 'verified_at', b.bound_at, 'evidence_valid', (v_re->>'valid')::boolean,
    'report_supported_facts', to_jsonb(v_supported), 'operator_asserted_facts', v_asserted,
    'lab_basis', v_lab,
    'readiness_tuple', encode(extensions.digest(convert_to(jsonb_build_object('p',p.preparation_id,'rv',p.row_version,'b',b.binding_id,
       'acc',to_jsonb(v_acc_ids),'lab',lb.lab_basis_id,'sha',b.verified_sha256,'objver',b.storage_object_version)::text,'UTF8'),'sha256'),'hex'),
    'canonical_promotion', 'BLOCKED_OUT_OF_SCOPE_B4', 'portal_submission', 'NOT_PART_OF_READINESS',
    'checked_at', now());
end $function$;
-- (from historical migration 20260902093158; fingerprint-compared only via trigger definition)
create or replace function regulatory.trg_validate_eaushadhi_line_review_options() returns trigger
language plpgsql set search_path=regulatory,pg_temp as $$
declare v_domain text; v_id bigint;
begin
  foreach v_id in array array[new.suggested_ingredient_type_option_id,new.selected_ingredient_type_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'INGREDIENT_TYPE' then raise exception 'Portal option % is not INGREDIENT_TYPE',v_id; end if; end if;
  end loop;
  foreach v_id in array array[new.suggested_ingredient_form_option_id,new.selected_ingredient_form_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'INGREDIENT_FORM' then raise exception 'Portal option % is not INGREDIENT_FORM',v_id; end if; end if;
  end loop;
  foreach v_id in array array[new.suggested_part_used_option_id,new.selected_part_used_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'PART_USED' then raise exception 'Portal option % is not PART_USED',v_id; end if; end if;
  end loop;
  foreach v_id in array array[new.suggested_measurement_option_id,new.selected_measurement_option_id] loop
    if v_id is not null then select domain_code into v_domain from regulatory.portal_option where id=v_id; if v_domain is distinct from 'MEASUREMENT_UNIT' then raise exception 'Portal option % is not MEASUREMENT_UNIT',v_id; end if; end if;
  end loop;
  return new;
end; $$;
set check_function_bodies = on;
