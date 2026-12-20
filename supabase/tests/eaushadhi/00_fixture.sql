-- 00_fixture.sql — disposable-database fixture for the e-Aushadhi server regression gate (EA-SERVER-FINAL).
-- Builds, in an EMPTY database, the minimum Supabase shell (roles, auth.uid(), extensions) and structural stand-ins
-- for the live tables/views that the candidate migrations read or write. Column lists and constraints were taken
-- read-only from the live catalog on 2026-12-20. This file never touches production and is run by
-- scripts/eaushadhi-server-final-regression.mjs against an explicitly supplied disposable cluster.
--
-- KNOWN FIXTURE STAND-INS (documented in SERVER_FINAL_REGRESSION_20261220.md):
--   * public.v_product_details is a TABLE here (live: a view over the product hierarchy).
--   * regulatory.eaushadhi_qc_readiness_v1(uuid) is a simplified stub (live: B4 readiness with evidence recheck).
--   * The live governance functions are loaded verbatim from fixtures/live_governance_contract_20261220.sql.
\set ON_ERROR_STOP on
set client_min_messages = warning;

do $r$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $r$;

create schema if not exists auth;
create schema if not exists extensions;
create schema if not exists regulatory;
create schema if not exists test;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists dblink with schema extensions;

create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

grant usage on schema public, auth, extensions, test to anon, authenticated, service_role;
grant usage on schema regulatory to authenticated, service_role;     -- usage only: no table privileges (as live)

-- ---------------------------------------------------------------------------------------------------------------
-- assertion helpers (suite output is parsed by the runner: ASSERT_PASS| / ASSERT_FAIL|)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function test.ok(p_name text, p_cond boolean) returns void language plpgsql as $f$
begin
  if p_cond is true then raise notice 'ASSERT_PASS|%', p_name;
  else raise exception 'ASSERT_FAIL|%', p_name; end if;
end $f$;

create or replace function test.eq(p_name text, p_actual anyelement, p_expected anyelement) returns void language plpgsql as $f$
begin
  if p_actual is not distinct from p_expected then raise notice 'ASSERT_PASS|%', p_name;
  else raise exception 'ASSERT_FAIL|% (expected %, got %)', p_name, p_expected, p_actual; end if;
end $f$;

-- Runs p_sql and expects an error whose SQLSTATE equals p_state (when given) and whose message matches p_like.
create or replace function test.raises(p_name text, p_sql text, p_state text, p_like text) returns void language plpgsql as $f$
declare v_state text; v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    if (p_state is null or v_state = p_state) and (p_like is null or v_msg ilike p_like) then
      raise notice 'ASSERT_PASS|%', p_name; return;
    end if;
    raise exception 'ASSERT_FAIL|% (wrong error: % / %)', p_name, v_state, v_msg;
  end;
  raise exception 'ASSERT_FAIL|% (no error raised)', p_name;
end $f$;

create or replace function test.login(p_user uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
  execute 'set local role authenticated';
end $f$;
create or replace function test.login_anon() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $f$;
create or replace function test.logout() returns void language plpgsql as $f$
begin execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true); end $f$;

-- Well-known users
create or replace function test.u(p_name text) returns uuid language sql immutable as $f$
  select case p_name
    when 'viewer'    then '00000000-0000-4000-8000-000000000001'::uuid
    when 'editor'    then '00000000-0000-4000-8000-000000000002'::uuid
    when 'editor2'   then '00000000-0000-4000-8000-000000000003'::uuid
    when 'approver'  then '00000000-0000-4000-8000-000000000004'::uuid
    when 'approver2' then '00000000-0000-4000-8000-000000000005'::uuid
    when 'nobody'    then '00000000-0000-4000-8000-000000000006'::uuid end
$f$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- tables (structure per live catalog; cross-schema FKs omitted)
-- ---------------------------------------------------------------------------------------------------------------
create table public.products (id integer primary key, item text not null, sub_group_id integer not null default 1,
  malayalam_name text, status text not null default 'ACTIVE', uom_base text, conversion_to_base numeric,
  is_seasonal boolean, is_llt boolean, manufacture_lead_time_months integer, season_profile_id integer, is_pto boolean not null default false);
create table public.skus (id serial primary key, product_id integer not null references public.products(id), sku_code text not null);
create table public.user_permissions_canonical (user_id uuid not null, target text not null, can_view boolean not null,
  can_edit boolean not null, meta jsonb, updated_at timestamptz not null default now(), primary key (user_id, target));
-- FIXTURE STAND-IN for the live view public.v_product_details
create table public.v_product_details (product_id integer, product_name text, malayalam_name text, uom_base text, status text,
  sub_group_name text, group_name text, subcategory_name text, category_name text, product_hierarchy text);

create table regulatory.controlled_term (id bigserial primary key, domain_code text not null, code text not null, label text not null,
  description text, linked_inv_uom_id bigint, is_active boolean not null default true, created_at timestamptz default now(),
  created_by uuid, updated_at timestamptz default now(), updated_by uuid);
create table regulatory.portal_option (id bigserial primary key, portal_code text not null, domain_code text not null,
  external_id text not null, label text not null, is_active boolean not null default true);
create table regulatory.controlled_term_alias (id bigserial primary key, domain_code text not null, controlled_term_id bigint not null,
  alias_text text not null, alias_key text, mapping_status text not null, match_basis text, comparison_evidence jsonb not null default '{}',
  mapping_reason text, effective_from timestamptz, effective_to timestamptz, verified_by uuid, verified_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid);
create table regulatory.term_portal_mapping (id bigserial primary key, controlled_term_id bigint not null, portal_code text not null,
  portal_option_id bigint not null, mapping_status text not null, effective_from date, effective_to date, mapping_reason text,
  verified_by uuid, verified_at timestamptz, created_at timestamptz not null default now(), created_by uuid, match_basis text,
  comparison_evidence jsonb not null default '{}');
create or replace function regulatory.normalize_controlled_term_alias(p_text text) returns text language sql immutable strict set search_path to ''
as $f$ select lower(regexp_replace(btrim(p_text), '[[:space:]]+', ' ', 'g')); $f$;

create table regulatory.product_dossier (product_id integer primary key, scope_decision text not null default 'HOLD', scope_reason text,
  system_term_id bigint, medicine_class_term_id bigint, dosage_form_term_id bigint, subtype_term_id bigint, permission_purpose_term_id bigint,
  portal_product_name text, remarks text, composition_title text, diseases_conditions_text text, classical_shelf_life_route text,
  dossier_status text not null default 'DISCOVERED', row_version bigint not null default 1, reviewed_by uuid, reviewed_at timestamptz,
  approved_by uuid, approved_at timestamptz, created_at timestamptz not null default now(), created_by uuid,
  updated_at timestamptz not null default now(), updated_by uuid, portal_shelfmonth_route text);
create table regulatory.product_pharmacological_action (product_id integer not null, action_text text);
create table regulatory.product_controlled_declaration (product_id integer not null, verification_status text not null);
create table regulatory.formulation_version (id bigserial primary key, product_id integer not null, version_no integer not null default 1,
  composition_title text not null default 't', status text not null, effective_to date, authority_type text not null default 'X');
create table regulatory.reconciliation_issue (id bigserial primary key, product_id integer not null, issue_code text not null default 'X',
  severity text not null, status text not null, details_json jsonb not null default '{}');
create table regulatory.source_product_resolution (id bigserial primary key, source_product_record_id bigint not null default 1,
  product_id integer, resolution_status text not null, match_method text, confidence numeric, rationale text, resolved_at timestamptz not null default now());
create table regulatory.source_composition_line (id bigserial primary key, source_import_id bigint not null default 1, source_row_no integer,
  source_product_name text not null default 'x', matched_product_id integer, match_status text not null, raw_ingredient_name text,
  raw_part_used text, raw_reference_text text, raw_quantity_text text, raw_unit_text text, raw_json jsonb not null default '{}',
  created_at timestamptz not null default now());
create index source_composition_line_product_idx on regulatory.source_composition_line (matched_product_id);
create table regulatory.document_asset (id bigserial primary key, document_type text not null, storage_bucket text not null,
  storage_path text not null, original_file_name text not null, mime_type text, file_size_bytes bigint, content_sha256 text,
  source_document_id bigint, source_page_from integer, source_page_to integer, generation_status text not null default 'SOURCE',
  is_active boolean not null default true, metadata_json jsonb not null default '{}', created_at timestamptz not null default now(),
  created_by uuid, unique (storage_bucket, storage_path),
  check (document_type in ('CONSOLIDATED_LICENSE_SCAN','APPROVED_PRODUCT_COPY','QC_TEST_REPORT','PORTAL_UPLOAD_ARTIFACT','OTHER')),
  check (content_sha256 is null or content_sha256 ~ '^[0-9a-fA-F]{64}$'));
create table regulatory.product_document (product_id integer not null, document_asset_id bigint not null, document_purpose text not null,
  is_current boolean not null default true, mapping_notes text, created_at timestamptz not null default now(), created_by uuid,
  primary key (product_id, document_asset_id, document_purpose),
  check (document_purpose in ('APPROVED_PRODUCT_COPY','LICENSE_SOURCE','SUPPORTING_DOCUMENT')));
create unique index product_document_current_uidx on regulatory.product_document (product_id, document_purpose) where is_current;
create table regulatory.audit_event (id bigserial primary key, entity_schema text not null, entity_table text not null, entity_key text,
  action text not null, old_data jsonb, new_data jsonb, actor_user_id uuid, application_name text, occurred_at timestamptz not null default now());
create index audit_event_entity_idx on regulatory.audit_event (entity_schema, entity_table, entity_key);

create table regulatory.eaushadhi_role_grant (grant_id bigserial primary key, user_id uuid not null, role text not null,
  active boolean not null default true, note text, granted_by uuid, granted_at timestamptz not null default now(), revoked_by uuid, revoked_at timestamptz);
create table regulatory.eaushadhi_product_workflow (product_id integer primary key, review_status text not null default 'PENDING',
  entry_status text not null default 'NOT_STARTED', row_version bigint not null default 1, verified_by uuid, verified_at timestamptz,
  entry_started_by uuid, entry_started_at timestamptz, entered_by uuid, entered_at timestamptz, portal_verified_by uuid, portal_verified_at timestamptz,
  submitted_by uuid, submitted_at timestamptz, portal_product_ref text, workflow_notes text, created_at timestamptz not null default now(),
  created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  check (review_status in ('PENDING','IN_REVIEW','VERIFIED','BLOCKED')),
  check (entry_status in ('NOT_STARTED','IN_PROGRESS','ENTERED','PORTAL_VERIFIED','SUBMITTED')),
  check (review_status <> 'VERIFIED' or (verified_by is not null and verified_at is not null)),
  check (entry_status = 'NOT_STARTED' or (entry_status = 'IN_PROGRESS' and entry_started_at is not null)
      or (entry_status = 'ENTERED' and entered_at is not null)
      or (entry_status = 'PORTAL_VERIFIED' and entered_at is not null and portal_verified_at is not null)
      or (entry_status = 'SUBMITTED' and entered_at is not null and portal_verified_at is not null and submitted_at is not null)));
create table regulatory.eaushadhi_product_review (product_id integer primary key, suggested_permission_purpose_term_id bigint,
  selected_permission_purpose_term_id bigint, selected_composition_title text, selected_diseases_conditions_text text,
  selected_contains_bhang boolean, selected_contains_opium boolean, selected_contains_other_narcotic boolean,
  selected_contains_schedule_e1 boolean, selected_contains_self_generated_alcohol boolean, review_status text not null default 'PENDING',
  suggestion_basis jsonb not null default '{}', review_notes text, row_version bigint not null default 1, reviewed_by uuid, reviewed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  suggested_diseases_conditions_portal_text text, selected_diseases_conditions_portal_text text, diseases_conditions_portal_generation_version text,
  diseases_conditions_portal_review_status text not null default 'PENDING', diseases_conditions_portal_reviewed_by uuid,
  diseases_conditions_portal_reviewed_at timestamptz, diseases_conditions_portal_review_notes text, saved_for_review_by uuid, saved_for_review_at timestamptz);
create table regulatory.eaushadhi_product_classification_review (product_id integer primary key, suggested_product_type_option_id bigint,
  selected_product_type_option_id bigint, suggested_product_category_option_id bigint, selected_product_category_option_id bigint,
  suggested_product_subtype_option_id bigint, selected_product_subtype_option_id bigint, selected_subtype_mode text not null default 'UNRESOLVED',
  review_status text not null default 'PENDING', suggestion_basis jsonb not null default '{}', review_notes text, row_version bigint not null default 1,
  reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(),
  updated_by uuid, saved_for_review_by uuid, saved_for_review_at timestamptz);
create table regulatory.eaushadhi_product_action_review (product_id integer not null, sequence_no integer not null, action_text text not null,
  review_status text not null default 'PENDING', row_version bigint not null default 1, reviewed_by uuid, reviewed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid default auth.uid(), updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(), saved_for_review_by uuid, saved_for_review_at timestamptz, primary key (product_id, sequence_no));
create table regulatory.eaushadhi_line_review (source_composition_line_id bigint primary key, product_id integer not null,
  suggested_ingredient_type_option_id bigint, suggested_ingredient_form_option_id bigint, suggested_part_used_option_id bigint,
  suggested_measurement_option_id bigint, selected_ingredient_type_option_id bigint, selected_ingredient_form_option_id bigint,
  selected_part_used_option_id bigint, selected_measurement_option_id bigint, review_status text not null default 'PENDING',
  suggestion_basis jsonb not null default '{}', review_notes text, row_version bigint not null default 1, reviewed_by uuid, reviewed_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid, updated_at timestamptz not null default now(), updated_by uuid,
  suggested_reference_work_term_id bigint, selected_reference_work_term_id bigint, saved_for_review_by uuid, saved_for_review_at timestamptz);
create index eaushadhi_line_review_product_idx on regulatory.eaushadhi_line_review (product_id, review_status);
create table regulatory.eaushadhi_portal_entry_gate (product_id integer primary key, enabled boolean not null, enabled_by uuid,
  enabled_at timestamptz, notes text not null default '', updated_by uuid, updated_at timestamptz not null default now());
create table regulatory.eaushadhi_worker_run (run_id uuid primary key default gen_random_uuid(), product_id integer not null,
  run_status text not null default 'RUNNING' check (run_status in ('RUNNING','ENTERED','PORTAL_VERIFIED')),
  start_workflow_row_version bigint not null default 1, current_workflow_row_version bigint not null default 1, start_content_hash text not null default 'h',
  start_payload_hash text, portal_product_ref text, start_context jsonb not null default '{}', entered_audit jsonb, compare_report jsonb,
  started_by uuid not null default auth.uid(), started_at timestamptz not null default now(), entered_by uuid, entered_at timestamptz,
  portal_verified_by uuid, portal_verified_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  last_save_outcome text, last_save_observed_at timestamptz, last_save_evidence jsonb);
create unique index eaushadhi_worker_run_active_product_uidx on regulatory.eaushadhi_worker_run (product_id) where run_status in ('RUNNING','ENTERED');
create table regulatory.eaushadhi_composition_stage (product_id integer primary key,
  stage_status text not null default 'NOT_STARTED' check (stage_status in ('NOT_STARTED','PARTIAL','PORTAL_VERIFIED')),
  row_version bigint not null default 1, content_hash text, workflow_row_version bigint, governed_line_count integer not null default 0,
  portal_match_count integer not null default 0, latest_evidence jsonb not null default '{}', portal_verified_by uuid, portal_verified_at timestamptz,
  created_by uuid, created_at timestamptz not null default now(), updated_by uuid, updated_at timestamptz not null default now());
create table regulatory.eaushadhi_composition_run (run_id uuid primary key default gen_random_uuid(), product_id integer not null,
  target_source_composition_line_id bigint not null default 0,
  run_status text not null check (run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS','SAVE_REJECTED','ROW_VERIFIED')),
  armed_by uuid not null default auth.uid(), armed_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index eaushadhi_composition_run_active_product_uidx on regulatory.eaushadhi_composition_run (product_id)
  where run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS');
create index eaushadhi_composition_run_product_started_idx on regulatory.eaushadhi_composition_run (product_id, armed_at desc);
create table regulatory.eaushadhi_qc_preparation (preparation_id uuid primary key default gen_random_uuid(), product_id integer not null,
  source_key text not null, draft_payload jsonb not null default '{}',
  preparation_status text not null default 'PREPARING' check (preparation_status in ('PREPARING','REVIEW_REQUIRED','VERIFIED')),
  row_version bigint not null default 1, verified_payload_hash text, verified_by uuid, verified_at timestamptz,
  created_at timestamptz not null default now(), created_by uuid not null default auth.uid(), updated_at timestamptz not null default now(),
  updated_by uuid not null default auth.uid(), saved_for_review_by uuid, saved_for_review_at timestamptz, unique (product_id, source_key),
  check ((preparation_status = 'VERIFIED' and verified_by is not null and verified_at is not null and verified_payload_hash is not null)
      or (preparation_status <> 'VERIFIED' and verified_by is null and verified_at is null and verified_payload_hash is null)));
create index eaushadhi_qc_preparation_product_idx on regulatory.eaushadhi_qc_preparation (product_id, preparation_status);
create table regulatory.eaushadhi_qc_evidence_binding (binding_id bigserial primary key, preparation_id uuid not null, preparation_row_version bigint not null,
  verified_payload_hash text not null, reservation_id uuid not null default gen_random_uuid(), report_version_no integer not null default 1,
  document_asset_id bigint not null default 0, storage_bucket text not null default 'b', storage_path text not null default 'p',
  storage_object_id uuid not null default gen_random_uuid(), storage_object_version text not null default 'v', verified_sha256 text not null default 'x',
  verified_size_bytes bigint not null default 1, bytes_checked_at timestamptz not null default now(), byte_event_id bigint not null default 1,
  attested_reviewed_against_report boolean not null default true, fact_evidence jsonb not null default '{}', bound_by uuid not null default auth.uid(),
  bound_at timestamptz not null default now(), unique (preparation_id, preparation_row_version));
create table regulatory.eaushadhi_qc_lab_basis (lab_basis_id bigserial primary key, preparation_id uuid not null, preparation_row_version bigint not null default 1,
  binding_id bigint not null default 0, decision_action text not null default 'INITIAL', supersedes_lab_basis_id bigint,
  basis_status text not null default 'PROVISIONALLY_APPROVED' check (basis_status in ('PROVISIONALLY_APPROVED','WITHDRAWN')),
  legal_lab_identity_verified boolean not null default false check (legal_lab_identity_verified = false),
  portal_eligibility_verified boolean not null default false check (portal_eligibility_verified = false));
create table regulatory.eaushadhi_qc_stage (product_id integer primary key,
  stage_status text not null default 'NOT_STARTED' check (stage_status in ('NOT_STARTED','PARTIAL','PORTAL_VERIFIED')),
  row_version bigint not null default 1, content_hash text, workflow_row_version bigint, composition_stage_row_version bigint,
  governed_record_count integer not null default 0, portal_match_count integer not null default 0, latest_evidence jsonb not null default '{}',
  portal_verified_by uuid, portal_verified_at timestamptz, created_by uuid, created_at timestamptz not null default now(), updated_by uuid,
  updated_at timestamptz not null default now());
create table regulatory.eaushadhi_qc_prep_run (run_id uuid primary key default gen_random_uuid(), product_id integer not null, preparation_id uuid not null,
  run_status text not null check (run_status in ('SAVE_ARMED','PRE_SAVE_ABORTED','SAVE_CONFIRMED','SAVE_AMBIGUOUS','SAVE_UNAUTHORIZED','SAVE_FOUND_UNAUTHORIZED',
    'SAVE_REJECTED','SAVE_NOT_SAVED','ROW_MISMATCH','ROW_VERIFIED_DOCUMENT_NOT_VERIFIED','DOCUMENT_MISMATCH','FULLY_VERIFIED')),
  save_outcome text, armed_by uuid not null default auth.uid(), armed_at timestamptz not null default now());
create unique index qc_prep_run_one_active_uk on regulatory.eaushadhi_qc_prep_run (product_id)
  where run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS','SAVE_UNAUTHORIZED','SAVE_FOUND_UNAUTHORIZED','ROW_MISMATCH','DOCUMENT_MISMATCH');

-- live definition of the licensed scope view and the dossier readiness view (verbatim semantics)
create view regulatory.licensed_product_scope as
  select product_id, product_name, malayalam_name, status, category_name, subcategory_name, sub_group_name as group_name, sub_group_name, product_hierarchy
    from public.v_product_details v where lower(btrim(subcategory_name)) = any (array['classical','proprietary']);
create view regulatory.v_product_dossier_readiness as
 select d.product_id, p.item as product_name, d.scope_decision, d.dossier_status,
  array_remove(array[
   case when d.scope_decision <> 'IN_SCOPE' then 'NOT_IN_SCOPE' end,
   case when d.system_term_id is null then 'SYSTEM_MISSING' end,
   case when d.medicine_class_term_id is null then 'MEDICINE_CLASS_MISSING' end,
   case when d.dosage_form_term_id is null then 'DOSAGE_FORM_MISSING' end,
   case when d.subtype_term_id is null then 'SUBTYPE_MISSING' end,
   case when d.permission_purpose_term_id is null then 'PERMISSION_PURPOSE_MISSING' end,
   case when nullif(btrim(coalesce(d.composition_title,'')),'') is null then 'COMPOSITION_TITLE_MISSING' end,
   case when nullif(btrim(coalesce(d.diseases_conditions_text,'')),'') is null then 'DISEASES_CONDITIONS_MISSING' end,
   case when not exists (select 1 from regulatory.product_pharmacological_action a where a.product_id = d.product_id) then 'PHARMACOLOGICAL_ACTION_MISSING' end,
   case when not exists (select 1 from regulatory.product_controlled_declaration cd where cd.product_id = d.product_id and cd.verification_status = 'VERIFIED') then 'CONTROLLED_DECLARATION_UNVERIFIED' end,
   case when not exists (select 1 from regulatory.formulation_version f where f.product_id = d.product_id and f.status = 'APPROVED' and f.effective_to is null) then 'APPROVED_FORMULATION_MISSING' end,
   case when not exists (select 1 from regulatory.product_document pd where pd.product_id = d.product_id and pd.document_purpose = 'APPROVED_PRODUCT_COPY' and pd.is_current) then 'APPROVED_PRODUCT_COPY_MISSING' end,
   case when exists (select 1 from regulatory.reconciliation_issue ri where ri.product_id = d.product_id and ri.status in ('OPEN','IN_REVIEW') and ri.severity in ('ERROR','BLOCKER')) then 'BLOCKING_RECONCILIATION_ISSUE' end
  ], null) as blocking_reasons,
  (d.scope_decision = 'IN_SCOPE' and d.system_term_id is not null and d.medicine_class_term_id is not null and d.dosage_form_term_id is not null
   and d.subtype_term_id is not null and d.permission_purpose_term_id is not null
   and nullif(btrim(coalesce(d.composition_title,'')),'') is not null and nullif(btrim(coalesce(d.diseases_conditions_text,'')),'') is not null
   and exists (select 1 from regulatory.product_pharmacological_action a where a.product_id = d.product_id)
   and exists (select 1 from regulatory.product_controlled_declaration cd where cd.product_id = d.product_id and cd.verification_status = 'VERIFIED')
   and exists (select 1 from regulatory.formulation_version f where f.product_id = d.product_id and f.status = 'APPROVED' and f.effective_to is null)
   and exists (select 1 from regulatory.product_document pd where pd.product_id = d.product_id and pd.document_purpose = 'APPROVED_PRODUCT_COPY' and pd.is_current)
   and not exists (select 1 from regulatory.reconciliation_issue ri where ri.product_id = d.product_id and ri.status in ('OPEN','IN_REVIEW') and ri.severity in ('ERROR','BLOCKER'))) as is_ready_for_product_entry
 from regulatory.product_dossier d join public.products p on p.id = d.product_id;

-- SIMPLIFIED STAND-IN for the live B4 readiness function (evidence recheck omitted): provisional lab basis => READY_PROVISIONAL.
create or replace function regulatory.eaushadhi_qc_readiness_v1(p_preparation_id uuid) returns jsonb
language sql stable security definer set search_path to 'regulatory','pg_temp' as $f$
  select case
    when not exists (select 1 from regulatory.eaushadhi_qc_evidence_binding b where b.preparation_id = p_preparation_id)
      then jsonb_build_object('status','NOT_READY','reasons',jsonb_build_array('EVIDENCE_NOT_VALID'))
    when exists (select 1 from regulatory.eaushadhi_qc_lab_basis l where l.preparation_id = p_preparation_id and l.basis_status = 'PROVISIONALLY_APPROVED')
      then jsonb_build_object('status','READY_PROVISIONAL','reasons','[]'::jsonb)
    else jsonb_build_object('status','READY','reasons','[]'::jsonb) end
$f$;

-- live regulatory.trg_audit_row (verbatim) installed on the audited review tables, as live
create or replace function regulatory.trg_audit_row() returns trigger language plpgsql security definer set search_path to '' as $f$
declare v_old jsonb; v_new jsonb; v_key text;
begin
  if tg_op = 'INSERT' then v_old := null; v_new := to_jsonb(new);
  elsif tg_op = 'UPDATE' then v_old := to_jsonb(old); v_new := to_jsonb(new);
  else v_old := to_jsonb(old); v_new := null; end if;
  v_key := coalesce(v_new->>'id', v_new->>'product_id', v_new->>'study_id', v_old->>'id', v_old->>'product_id', v_old->>'study_id');
  insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, old_data, new_data, actor_user_id, application_name)
  values (tg_table_schema, tg_table_name, v_key, tg_op, v_old, v_new, auth.uid(), current_setting('application_name', true));
  return case when tg_op = 'DELETE' then old else new end;
end $f$;
create trigger eaushadhi_product_workflow_audit after insert or update or delete on regulatory.eaushadhi_product_workflow for each row execute function regulatory.trg_audit_row();
create trigger eaushadhi_product_review_audit after insert or update or delete on regulatory.eaushadhi_product_review for each row execute function regulatory.trg_audit_row();
create trigger eaushadhi_line_review_audit after insert or update or delete on regulatory.eaushadhi_line_review for each row execute function regulatory.trg_audit_row();

-- live governance functions + triggers (four-eyes, saver tracking, portal-entry gate, permission check)
\ir fixtures/live_governance_contract_20261220.sql

\ir fixtures/scenario_helpers.sql

-- Supabase-style default: no table privileges for API roles on regulatory.*; functions executable by PUBLIC unless revoked.
revoke all on all tables in schema regulatory from public, anon, authenticated;
grant select on regulatory.eaushadhi_composition_stage to service_role;
