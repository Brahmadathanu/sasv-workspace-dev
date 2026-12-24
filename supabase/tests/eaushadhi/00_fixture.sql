-- 00_fixture.sql — disposable-database fixture for the e-Aushadhi server regression gate (EA-SERVER-FINAL).
-- Builds, in an EMPTY database, the minimum Supabase shell (roles, auth.uid(), extensions) and structural stand-ins
-- for the live tables/views that the candidate migrations read or write. Column lists and constraints were taken
-- read-only from the live catalog on 2026-12-20. This file never touches production and is run by
-- scripts/eaushadhi-server-final-regression.mjs against an explicitly supplied disposable cluster.
--
-- KNOWN FIXTURE STAND-INS (documented in SERVER_FINAL_REGRESSION_20261220.md):
--   * public.v_product_details is a TABLE here (live: a view over the product hierarchy).
--   * regulatory.eaushadhi_qc_readiness_v1 / evidence_recheck / fact_evidence_reasons are now the LIVE definitions (catalog/10_catalog_functions.sql).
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
-- Production role attributes / memberships (read-only inspection 2026-12-20). `postgres` and `supabase_storage_admin` memberships are
-- platform-managed and deliberately not created here (cluster-global roles; they would trip the runner's disposable-cluster marker).
do $r$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $r$;
grant anon, authenticated, service_role to authenticator;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists dblink with schema extensions;

create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

grant usage on schema public, auth, extensions, test to anon, authenticated, service_role;
grant usage on schema regulatory to service_role;     -- live: ONLY service_role holds USAGE on regulatory; clients reach it solely through SECURITY DEFINER RPCs
-- live default privileges (pg_default_acl, 2026-12-20): objects created later inherit exactly what production objects inherited
alter default privileges in schema regulatory revoke all on tables from public, anon, authenticated;
alter default privileges in schema regulatory grant select, insert, update, delete on tables to service_role;
alter default privileges in schema regulatory revoke all on sequences from public, anon, authenticated;
alter default privileges in schema regulatory grant usage, select on sequences to service_role;
alter default privileges in schema regulatory revoke execute on functions from public, anon, authenticated;
alter default privileges in schema regulatory grant execute on functions to service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- assertion helpers (suite output is parsed by the runner: ASSERT_PASS| / ASSERT_FAIL|)
-- ---------------------------------------------------------------------------------------------------------------
create or replace function test.ok(p_name text, p_cond boolean) returns void language plpgsql as $f$
begin
  if p_cond is true then raise notice 'ASSERT_PASS|%', p_name;
  else raise exception 'ASSERT_FAIL|%', p_name; end if;
end $f$;

-- diagnostic form: the detail is shown only when the assertion fails
create or replace function test.ok(p_name text, p_cond boolean, p_detail text) returns void language plpgsql as $f$
begin
  if p_cond is true then raise notice 'ASSERT_PASS|%', p_name;
  else raise exception 'ASSERT_FAIL|% [%]', p_name, p_detail; end if;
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
-- ---------------------------------------------------------------------------------------------------------------
-- production catalog (faithful structure; see catalog/ and docs/eaushadhi/SERVER_FINAL_REGRESSION_20261220.md)
-- ---------------------------------------------------------------------------------------------------------------
set check_function_bodies = off;
\ir fixtures/live_governance_contract_20261220.sql
set check_function_bodies = on;
\ir catalog/10_catalog_functions.sql
\ir catalog/11_catalog_tables.sql

-- live definition of the licensed scope view and the dossier readiness view (verbatim semantics)
create view regulatory.licensed_product_scope with (security_invoker = true) as
  select product_id, product_name, malayalam_name, status, category_name, subcategory_name, sub_group_name as group_name, sub_group_name, product_hierarchy
    from public.v_product_details v where lower(btrim(subcategory_name)) = any (array['classical','proprietary']);
create view regulatory.v_product_dossier_readiness with (security_invoker = true) as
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



\ir fixtures/scenario_helpers.sql

-- production table/view privilege profile (catalog/grants_fingerprint.sql compares this to the live catalog)
\ir catalog/12_grants.sql
