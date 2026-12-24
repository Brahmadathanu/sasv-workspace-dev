-- E-Aushadhi native manual preparation: server implementation (EA-NATIVE-PREP, 2026-12-23).
--
-- Authority: owner authorization "Native Manual Preparation: Server Implementation Authorization" (accepted architecture:
-- docs/eaushadhi/SERVER_HANDOVER_AUTOMATIC_PREPARATION_20261223.md revision 3, commit 9a6e403b291caf3f80fcd45cc8167d08b02d84a9).
--
-- WHAT THIS CHANGES (additive; no historical migration is edited; no production role is assigned; no data is rewritten)
--   1  Responsibility roles. eaushadhi_role_grant accepts six new roles (PRODUCT_DETAILS_EDITOR, COMPOSITION_EDITOR, DOCUMENT_EDITOR,
--      QC_EDITOR, TERMINOLOGY_EDITOR, ADMINISTRATOR). A single-row setting (default NOT ENFORCED) decides whether the responsibility
--      is required in addition to module edit access. With enforcement off every existing RPC behaves exactly as before; the owner
--      switches enforcement on only after the proposed role assignments are applied (docs/eaushadhi/NATIVE_PREPARATION_ROLE_TRANSITION_20261223.md).
--   2  Native working rows. regulatory.eaushadhi_ensure_working_rows_v1 (internal, no client grant) creates the dossier (when the licensed
--      product has none) and the three working rows transparently, inside the first authorised write, never on a read.
--   3  Manual composition. source_composition_line may now be a MANUAL line with no import parent (line_origin IMPORT/BACKFILL/MANUAL,
--      match_status DIRECT_ENTRY). New RPCs add/edit/remove a line, select an existing ingredient identity, create a shared identity
--      (terminology responsibility) and read the preparation state without mutating anything.
--   4  Controlled revisions. An APPROVER opens a revision (a DRAFT formulation_version while an APPROVED one exists); execution readiness is
--      invalidated at once; the previous approved formulation and its evidence are immutable; promotion retires the old version and
--      approves the replacement atomically.
--   5  Controlled backfill. regulatory.eaushadhi_backfill_composition_v1 / _product_details_v1 (service role only) write through the same
--      canonical structures, never overwrite manual, verified or approved data, report conflicts and are idempotent.
--   6  Readiness. v_eaushadhi_server_readiness_v1 no longer needs an import or a verified source resolution; same columns, new vocabulary.
--
-- ROLLBACK: this migration is one transaction. To retract after deployment: set the enforcement setting to false (RPC or SQL), and
-- re-apply the previous definitions listed in docs/eaushadhi/NATIVE_PREPARATION_AFFECTED_OBJECTS_20261223.md. No row of any
-- existing table is modified by the migration itself (the new column defaults to IMPORT for every existing line).
-- (no explicit transaction statements: the migration runner applies the file as one transaction, like the earlier e-Aushadhi migrations)

-- helper available for the duration of this transaction only -------------------------------------------------------------------
create or replace function pg_temp.ea_rep(p_text text, p_old text, p_new text, p_label text) returns text language plpgsql as $f$
declare v_n integer;
begin
  v_n := (length(p_text) - length(replace(p_text, p_old, ''))) / greatest(length(p_old), 1);
  if v_n <> 1 then raise exception 'native-prep patch anchor % matched % times (expected exactly 1)', p_label, v_n; end if;
  return replace(p_text, p_old, p_new);
end $f$;

-- 1. RESPONSIBILITY ROLES ----------------------------------------------------------------------------------------------------
do $$
declare v_name text;
begin
  select c.conname into v_name from pg_constraint c
   where c.conrelid = 'regulatory.eaushadhi_role_grant'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%VERIFIER%';
  if v_name is not null then execute format('alter table regulatory.eaushadhi_role_grant drop constraint %I', v_name); end if;
  alter table regulatory.eaushadhi_role_grant add constraint eaushadhi_role_grant_role_check check (role = any (array[
    'VERIFIER','APPROVER','PRODUCT_DETAILS_EDITOR','COMPOSITION_EDITOR','DOCUMENT_EDITOR','QC_EDITOR','TERMINOLOGY_EDITOR','ADMINISTRATOR']));
end $$;

create table if not exists regulatory.eaushadhi_responsibility_setting (
  singleton boolean primary key default true check (singleton),
  enforced boolean not null default false,
  changed_by uuid,
  changed_at timestamptz not null default now(),
  reason text);
insert into regulatory.eaushadhi_responsibility_setting(singleton, enforced) values (true, false) on conflict (singleton) do nothing;
alter table regulatory.eaushadhi_responsibility_setting enable row level security;
alter table regulatory.eaushadhi_responsibility_setting force row level security;
revoke all on regulatory.eaushadhi_responsibility_setting from public, anon, authenticated;
grant select, insert, update, delete on regulatory.eaushadhi_responsibility_setting to service_role;
do $$ begin
  if to_regprocedure('regulatory.trg_audit_row()') is not null and not exists (select 1 from pg_trigger where tgname = 'eaushadhi_responsibility_setting_audit') then
    create trigger eaushadhi_responsibility_setting_audit after insert or delete or update on regulatory.eaushadhi_responsibility_setting
      for each row execute function regulatory.trg_audit_row();
  end if;
  if to_regprocedure('public.app_external_reviewer_reject_dml()') is not null and not exists (select 1 from pg_trigger where tgname = 'external_reviewer_reject_dml' and tgrelid = 'regulatory.eaushadhi_responsibility_setting'::regclass) then
    create trigger external_reviewer_reject_dml before insert or delete or update or truncate on regulatory.eaushadhi_responsibility_setting
      for each statement execute function public.app_external_reviewer_reject_dml();
  end if;
end $$;

create or replace function regulatory.eaushadhi_responsibility_enforced_v1() returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select coalesce((select s.enforced from regulatory.eaushadhi_responsibility_setting s where s.singleton), false)
$f$;

-- ONE implementation of "may this user act in this responsibility": used by the write guards (require), the Edge Function wrapper and the
-- read-only preparation state (what the UI may offer). Module edit access is necessary; once enforcement is on the responsibility is also required.
-- There is deliberately no verification shortcut: a verify flag on a save carries preparation content, so it needs the same editor responsibility.
-- Independent verification and approval are separate RPCs (verify / review / promote) guarded by VERIFIER / APPROVER and the four-eyes triggers.
create or replace function regulatory.eaushadhi_responsibility_allows_v1(p_actor uuid, p_role text) returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select p_actor is not null and (not regulatory.eaushadhi_responsibility_enforced_v1() or regulatory.eaushadhi_has_role_v1(p_actor, p_role))
$f$;

create or replace function regulatory.eaushadhi_require_responsibility_v1(p_actor uuid, p_role text) returns uuid
language plpgsql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
begin
  if p_actor is null then
    raise exception using errcode = '42501', message = 'RESPONSIBILITY_ROLE_REQUIRED: not authenticated';
  end if;
  if regulatory.eaushadhi_responsibility_allows_v1(p_actor, p_role) then return p_actor; end if;
  raise exception using errcode = '42501', message = format('RESPONSIBILITY_ROLE_REQUIRED: this action needs the %s responsibility', p_role),
    hint = 'Ask an administrator to assign the responsibility, or ask a colleague who holds it.';
end $f$;

-- module edit access as a boolean (the write guard raises; the read-only state reports)
create or replace function regulatory.eaushadhi_module_can_edit_v1(p_actor uuid) returns boolean
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select exists (select 1 from public.user_permissions_canonical up where up.user_id = p_actor and up.target = 'module:e-aushadhi-automation' and up.can_edit)
$f$;
revoke all on function regulatory.eaushadhi_module_can_edit_v1(uuid) from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_responsibility_allows_v1(uuid, text) from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_responsibility_enforced_v1() from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_require_responsibility_v1(uuid, text) from public, anon, authenticated;

-- callable by the Edge Functions (caller JWT) so document byte checks follow the same responsibility rule
create or replace function public.rpc_eaushadhi_require_responsibility_v1(p_role text) returns uuid
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  if p_role is null or p_role not in ('PRODUCT_DETAILS_EDITOR','COMPOSITION_EDITOR','DOCUMENT_EDITOR','QC_EDITOR','TERMINOLOGY_EDITOR') then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: unknown responsibility';
  end if;
  return regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), p_role);
end $f$;
revoke all on function public.rpc_eaushadhi_require_responsibility_v1(text) from public, anon;
grant execute on function public.rpc_eaushadhi_require_responsibility_v1(text) to authenticated, service_role;

create or replace function public.rpc_eaushadhi_role_grant_set_v1(p_user_id uuid, p_role text, p_active boolean, p_note text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := public.rpc_eaushadhi_require_permission(true); v_id bigint;
begin
  if p_user_id is null or p_role is null or p_active is null then
    raise exception using errcode = '22023', message = 'User, role and active flag required'; end if;
  if p_role in ('VERIFIER', 'APPROVER') then
    if not regulatory.eaushadhi_has_role_v1(v_actor, 'APPROVER') then
      raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED'; end if;
  elsif p_role in ('PRODUCT_DETAILS_EDITOR','COMPOSITION_EDITOR','DOCUMENT_EDITOR','QC_EDITOR','TERMINOLOGY_EDITOR') then
    if not regulatory.eaushadhi_has_role_v1(v_actor, 'ADMINISTRATOR') then
      raise exception using errcode = '42501', message = 'ADMINISTRATOR_ROLE_REQUIRED',
        hint = 'Only an administrator can assign a preparation responsibility.'; end if;
  elsif p_role = 'ADMINISTRATOR' then
    raise exception using errcode = '42501', message = 'ADMINISTRATOR_ASSIGNED_OUTSIDE_RPC',
      hint = 'The administrator role is assigned only through the owner-approved service-role procedure.';
  else
    raise exception using errcode = '22023', message = 'User, role and active flag required';
  end if;
  if p_user_id = v_actor then raise exception using errcode = '42501', message = 'SELF_GRANT_NOT_ALLOWED'; end if;
  if p_active then
    insert into regulatory.eaushadhi_role_grant(user_id, role, note, granted_by)
    values (p_user_id, p_role, nullif(btrim(p_note), ''), v_actor)
    on conflict (user_id, role) where active do nothing returning grant_id into v_id;
  else
    update regulatory.eaushadhi_role_grant set active = false, revoked_by = v_actor, revoked_at = now()
     where user_id = p_user_id and role = p_role and active returning grant_id into v_id;
  end if;
  return jsonb_build_object('ok', true, 'changed', v_id is not null, 'grant_id', v_id);
end $f$;

create or replace function public.rpc_eaushadhi_my_roles_v1() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_user uuid := public.rpc_eaushadhi_require_permission(false);
begin
  return jsonb_build_object(
    'user_id', v_user,
    'is_verifier', regulatory.eaushadhi_has_role_v1(v_user, 'VERIFIER'),
    'is_approver', regulatory.eaushadhi_has_role_v1(v_user, 'APPROVER'),
    'can_edit', exists(select 1 from public.user_permissions_canonical up where up.user_id = v_user
                       and up.target = 'module:e-aushadhi-automation' and up.can_edit),
    'responsibility_enforced', regulatory.eaushadhi_responsibility_enforced_v1(),
    'is_administrator', regulatory.eaushadhi_has_role_v1(v_user, 'ADMINISTRATOR'),
    'is_product_details_editor', regulatory.eaushadhi_has_role_v1(v_user, 'PRODUCT_DETAILS_EDITOR'),
    'is_composition_editor', regulatory.eaushadhi_has_role_v1(v_user, 'COMPOSITION_EDITOR'),
    'is_document_editor', regulatory.eaushadhi_has_role_v1(v_user, 'DOCUMENT_EDITOR'),
    'is_qc_editor', regulatory.eaushadhi_has_role_v1(v_user, 'QC_EDITOR'),
    'is_terminology_editor', regulatory.eaushadhi_has_role_v1(v_user, 'TERMINOLOGY_EDITOR'));
end $f$;

create or replace function public.rpc_eaushadhi_responsibility_enforcement_set_v1(p_enabled boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := public.rpc_eaushadhi_require_permission(true); v_missing text[];
begin
  if not regulatory.eaushadhi_has_role_v1(v_actor, 'ADMINISTRATOR') then
    raise exception using errcode = '42501', message = 'ADMINISTRATOR_ROLE_REQUIRED'; end if;
  if p_enabled is null or length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: enabled flag and a reason of at least 10 characters are required'; end if;
  if p_enabled then
    select array_agg(r.role order by r.role) into v_missing
      from unnest(array['PRODUCT_DETAILS_EDITOR','COMPOSITION_EDITOR','DOCUMENT_EDITOR','QC_EDITOR','TERMINOLOGY_EDITOR','APPROVER']) r(role)
     where not exists (select 1 from regulatory.eaushadhi_role_grant g where g.role = r.role and g.active);
    if v_missing is not null then
      raise exception using errcode = '55000', message = 'RESPONSIBILITY_HOLDERS_MISSING: ' || array_to_string(v_missing, ','),
        hint = 'Enforcement is refused until every responsibility has at least one active holder.'; end if;
  end if;
  update regulatory.eaushadhi_responsibility_setting set enforced = p_enabled, changed_by = v_actor, changed_at = now(), reason = btrim(p_reason)
   where singleton;
  return jsonb_build_object('ok', true, 'enforced', p_enabled);
end $f$;
revoke all on function public.rpc_eaushadhi_responsibility_enforcement_set_v1(boolean, text) from public, anon;
grant execute on function public.rpc_eaushadhi_responsibility_enforcement_set_v1(boolean, text) to authenticated, service_role;

-- 2. SCHEMA: MANUAL LINES, ORIGIN, EVIDENCE ROLES, OPEN-REVISION UNIQUENESS -------------------------------------------------------
alter table regulatory.source_composition_line alter column source_import_id drop not null;
alter table regulatory.source_composition_line add column if not exists line_origin text not null default 'IMPORT';
do $$
declare v_name text;
begin
  select c.conname into v_name from pg_constraint c
   where c.conrelid = 'regulatory.source_composition_line'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%match_status%';
  if v_name is not null then execute format('alter table regulatory.source_composition_line drop constraint %I', v_name); end if;
  alter table regulatory.source_composition_line add constraint source_composition_line_match_status_check
    check (match_status = any (array['UNMATCHED','AUTO_MATCHED','REVIEW_REQUIRED','VERIFIED','REJECTED','DIRECT_ENTRY']));
  if not exists (select 1 from pg_constraint where conname = 'source_composition_line_origin_check') then
    alter table regulatory.source_composition_line add constraint source_composition_line_origin_check
      check (line_origin in ('IMPORT','BACKFILL','MANUAL') and ((line_origin = 'MANUAL') = (source_import_id is null)));
  end if;
  select c.conname into v_name from pg_constraint c
   where c.conrelid = 'regulatory.formulation_line_evidence'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%evidence_role%';
  if v_name is not null then execute format('alter table regulatory.formulation_line_evidence drop constraint %I', v_name); end if;
  alter table regulatory.formulation_line_evidence add constraint formulation_line_evidence_role_check
    check (evidence_role = any (array['STRUCTURED_SOURCE','APPROVED_AUTHORITY','REFERENCE_AUTHORITY','OPERATIONAL_CROSSCHECK','MANUAL_ENTRY','BACKFILL_SOURCE']));
end $$;
create unique index if not exists source_composition_line_manual_row_key
  on regulatory.source_composition_line (matched_product_id, source_row_no) where source_import_id is null;
create unique index if not exists formulation_version_open_revision_uidx
  on regulatory.formulation_version (product_id) where status = 'DRAFT';

-- Historical formulation evidence must not be rewritable indirectly through working-line changes.
create or replace function regulatory.eaushadhi_guard_evidenced_source_line() returns trigger
language plpgsql security definer set search_path to 'regulatory', 'pg_temp' as $f$
begin
  if exists (select 1 from regulatory.formulation_line_evidence e
               join regulatory.formulation_line fl on fl.id = e.formulation_line_id
               join regulatory.formulation_version fv on fv.id = fl.formulation_version_id
              where e.source_line_id = old.id and fv.status in ('APPROVED', 'RETIRED')) then
    if tg_op = 'DELETE' then
      raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: this source line is evidence of an approved formulation and cannot be deleted';
    end if;
    if (to_jsonb(new) - 'match_status') is distinct from (to_jsonb(old) - 'match_status') then
      raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: this source line is evidence of an approved formulation and cannot be changed',
        hint = 'Open a controlled revision; the line is replaced by a new line and this one stays as history.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $f$;
revoke all on function regulatory.eaushadhi_guard_evidenced_source_line() from public, anon, authenticated;
drop trigger if exists source_composition_line_evidence_guard on regulatory.source_composition_line;
create trigger source_composition_line_evidence_guard before update or delete on regulatory.source_composition_line
  for each row execute function regulatory.eaushadhi_guard_evidenced_source_line();

-- 3. ENSURE WORKING ROWS (internal) ------------------------------------------------------------------------------------------------
-- The scope rule is shared by the writes and by the backfill dry run. A licensed product with no dossier is acceptable (the dossier is created
-- on the first authorised write); an explicit OUT_OF_SCOPE/HOLD decision or an ambiguous licensed classification is never silently overridden.
-- ONE definition of the licensed-product universe, of an ambiguous licence classification and of an ambiguous product name. The production readiness
-- view is rebuilt below to read these same columns (it no longer carries its own copy), and every eligibility check reads them through the helper.
create or replace view regulatory.v_eaushadhi_product_identity_v1 as
 with univ as (
   select d.product_id from regulatory.product_dossier d where d.scope_decision = 'IN_SCOPE'
   union
   select l.product_id from regulatory.licensed_product_scope l
 ), lic as (
   select l.product_id,
          count(distinct coalesce(lower(btrim(l.subcategory_name)), '')) > 1 as class_conflict,
          count(distinct coalesce(lower(btrim(l.category_name)), '')) > 1 as system_conflict,
          min(l.subcategory_name) as classification,
          min(l.category_name) as system_of_medicine
     from regulatory.licensed_product_scope l group by l.product_id
 )
 select u.product_id,
        l.product_id is not null as in_licensed_scope,
        coalesce(l.class_conflict, false) as class_conflict,
        coalesce(l.system_conflict, false) as system_conflict,
        l.classification, l.system_of_medicine,
        p.id is not null as product_exists,
        p.item as product_item,
        count(*) filter (where p.id is not null) over (partition by lower(btrim(p.item))) as name_count
   from univ u left join lic l on l.product_id = u.product_id left join public.products p on p.id = u.product_id;
revoke all on regulatory.v_eaushadhi_product_identity_v1 from public, anon, authenticated;

create or replace function regulatory.eaushadhi_licensed_scope_state_v1(p_product_id integer, out licensed boolean, out identity_conflict boolean) returns record
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select coalesce(bool_or(i.in_licensed_scope), false),
         coalesce(bool_or(i.class_conflict or i.system_conflict or i.name_count > 1), false)
    from regulatory.v_eaushadhi_product_identity_v1 i where i.product_id = p_product_id
$f$;
revoke all on function regulatory.eaushadhi_licensed_scope_state_v1(integer) from public, anon, authenticated;

-- Confirmed master mappings only: the licensed system / medicine class name must match exactly one active controlled term. No match (or several) = no
-- derivation; the employee then selects the term explicitly in Product Details.
create or replace function regulatory.eaushadhi_derive_dossier_terms_v1(p_product_id integer, out system_term_id bigint, out medicine_class_term_id bigint) returns record
language plpgsql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
declare v_sys text; v_cls text; v_n integer; v_id bigint; v_conf boolean;
begin
  select i.system_of_medicine, i.classification, (i.class_conflict or i.system_conflict) into v_sys, v_cls, v_conf
    from regulatory.v_eaushadhi_product_identity_v1 i where i.product_id = p_product_id;
  if coalesce(v_conf, true) then return; end if;
  if nullif(btrim(coalesce(v_sys, '')), '') is not null then
    select count(*), min(t.id) into v_n, v_id from regulatory.controlled_term t
     where t.domain_code = 'SYSTEM' and t.is_active and (upper(t.code) = upper(btrim(v_sys)) or lower(t.label) = lower(btrim(v_sys)));
    if v_n = 1 then system_term_id := v_id; end if;
  end if;
  if nullif(btrim(coalesce(v_cls, '')), '') is not null then
    select count(*), min(t.id) into v_n, v_id from regulatory.controlled_term t
     where t.domain_code = 'MEDICINE_CLASS' and t.is_active
       and (upper(t.code) = upper(btrim(v_cls)) or lower(t.label) in (lower(btrim(v_cls)), lower(btrim(v_cls)) || ' medicine'));
    if v_n = 1 then medicine_class_term_id := v_id; end if;
  end if;
end $f$;
revoke all on function regulatory.eaushadhi_derive_dossier_terms_v1(integer) from public, anon, authenticated;

-- Working draft of the four classification terms of the dossier. They are committed to the dossier only by the Product Details verification (the same
-- lifecycle as the permission purpose, composition title and diseases text), never written to the dossier by a draft save or a backfill.
alter table regulatory.eaushadhi_product_review add column if not exists selected_system_term_id bigint references regulatory.controlled_term(id) on delete restrict;
alter table regulatory.eaushadhi_product_review add column if not exists selected_medicine_class_term_id bigint references regulatory.controlled_term(id) on delete restrict;
alter table regulatory.eaushadhi_product_review add column if not exists selected_dosage_form_term_id bigint references regulatory.controlled_term(id) on delete restrict;
alter table regulatory.eaushadhi_product_review add column if not exists selected_subtype_term_id bigint references regulatory.controlled_term(id) on delete restrict;

-- Operational eligibility. A product that is not in the licensed-product universe can never be prepared, whatever an existing dossier says: an
-- IN_SCOPE dossier is a historical record, not an authorisation. Reads, readiness and audit access are unaffected (they never call this check).
create or replace function regulatory.eaushadhi_working_scope_check_v1(p_product_id integer) returns void
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_scope text; v_licensed boolean; v_conflict boolean;
begin
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product id must be a positive integer'; end if;
  select s.licensed, s.identity_conflict into v_licensed, v_conflict from regulatory.eaushadhi_licensed_scope_state_v1(p_product_id) s;
  if not v_licensed then
    raise exception using errcode = 'P0002', message = format('NOT_FOUND: product %s is not in the licensed-product universe', p_product_id),
      hint = 'An existing dossier does not make a product eligible; the product must be licensed.'; end if;
  select d.scope_decision into v_scope from regulatory.product_dossier d where d.product_id = p_product_id;
  if found and v_scope <> 'IN_SCOPE' then
    raise exception using errcode = '55000', message = format('PRODUCT_NOT_IN_SCOPE: the dossier decision for product %s is %s', p_product_id, v_scope),
      hint = 'The explicit scope decision is respected; change it deliberately before preparing the product.'; end if;
  if v_conflict then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product identity or licensed classification is unresolved (identity conflict); resolve it before preparing the product'; end if;
end $f$;
revoke all on function regulatory.eaushadhi_working_scope_check_v1(integer) from public, anon, authenticated;

-- The QC writes address a preparation or a report reservation, not a product: resolve the product, then apply the SAME check.
create or replace function regulatory.eaushadhi_working_scope_check_for_qc_prep_v1(p_preparation_id uuid) returns void
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_product integer;
begin
  select q.product_id into v_product from regulatory.eaushadhi_qc_preparation q where q.preparation_id = p_preparation_id;
  if v_product is not null then perform regulatory.eaushadhi_working_scope_check_v1(v_product); end if;   -- an unknown id is refused by the RPC's own validation
end $f$;
revoke all on function regulatory.eaushadhi_working_scope_check_for_qc_prep_v1(uuid) from public, anon, authenticated;
create or replace function regulatory.eaushadhi_working_scope_check_for_qc_reservation_v1(p_reservation_id uuid) returns void
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_product integer;
begin
  select r.product_id into v_product from regulatory.eaushadhi_qc_report_reservation r where r.reservation_id = p_reservation_id;
  if v_product is not null then perform regulatory.eaushadhi_working_scope_check_v1(v_product); end if;
end $f$;
revoke all on function regulatory.eaushadhi_working_scope_check_for_qc_reservation_v1(uuid) from public, anon, authenticated;

-- Creates only what is missing and reports exactly what THIS call created (ON CONFLICT DO NOTHING keeps concurrent first writes exact).
-- Every target is checked on every call (a workflow that exists never implies that the product review, classification review or dossier exist).
create or replace function regulatory.eaushadhi_ensure_working_rows_detail_v1(p_product_id integer, p_actor uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_wf integer := 0; v_pr integer := 0; v_cr integer := 0; v_dossier integer := 0; v_sys bigint; v_cls bigint;
begin
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  -- every manual first write and every backfill takes this per-product lock first, so they are strictly ordered and never interleave
  perform pg_advisory_xact_lock(hashtextextended('eaushadhi:backfill:' || p_product_id::text, 0));
  select d.system_term_id, d.medicine_class_term_id into v_sys, v_cls from regulatory.eaushadhi_derive_dossier_terms_v1(p_product_id) d;
  insert into regulatory.product_dossier(product_id, scope_decision, scope_reason, dossier_status, system_term_id, medicine_class_term_id, created_by, updated_by)
  values (p_product_id, 'IN_SCOPE', 'Licensed product prepared natively (no import record is needed)', 'DISCOVERED', v_sys, v_cls, p_actor, p_actor)
  on conflict (product_id) do nothing;
  get diagnostics v_dossier = row_count;
  insert into regulatory.eaushadhi_product_workflow(product_id, created_by) values (p_product_id, p_actor) on conflict (product_id) do nothing;
  get diagnostics v_wf = row_count;
  insert into regulatory.eaushadhi_product_review(product_id, created_by, suggestion_basis)
    values (p_product_id, p_actor, jsonb_build_object('created_by', 'native_preparation')) on conflict (product_id) do nothing;
  get diagnostics v_pr = row_count;
  insert into regulatory.eaushadhi_product_classification_review(product_id, created_by, suggestion_basis)
    values (p_product_id, p_actor, jsonb_build_object('created_by', 'native_preparation')) on conflict (product_id) do nothing;
  get diagnostics v_cr = row_count;
  return jsonb_build_object('dossier', v_dossier, 'workflow', v_wf, 'product_review', v_pr, 'classification_review', v_cr);
end $f$;
revoke all on function regulatory.eaushadhi_ensure_working_rows_detail_v1(integer, uuid) from public, anon, authenticated;

-- Returns true when this call created the named target row ('workflow' by default; 'dossier', 'product_review' or 'classification_review').
-- The version handshake of a first save uses the flag of the row ITS version belongs to. Never called by a read.
drop function if exists regulatory.eaushadhi_ensure_working_rows_v1(integer, uuid);
create or replace function regulatory.eaushadhi_ensure_working_rows_v1(p_product_id integer, p_actor uuid, p_target text default 'workflow') returns boolean
language sql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select coalesce((regulatory.eaushadhi_ensure_working_rows_detail_v1(p_product_id, p_actor)->>p_target)::integer, 0) > 0
$f$;
revoke all on function regulatory.eaushadhi_ensure_working_rows_v1(integer, uuid, text) from public, anon, authenticated;

-- 4. RESPONSIBILITY + FIRST-WRITE PATCHES FOR THE EXISTING RPCs (exact-anchor, idempotent, fail closed) ------------------------------
-- (No soft variant: an ineligible product is refused by every mutation; a scope or identity error is never swallowed.)

-- Each target body is read from the catalog and the single permission call is wrapped; nothing else in the body changes,
-- so the signature, ACL, owner, search_path and every other behaviour are exactly what is deployed.
create or replace function pg_temp.ea_patch(p_ident text, p_role text, p_ensure_product text, p_expected text, p_required boolean default true, p_target text default 'workflow') returns void
language plpgsql as $f$
declare
  v_oid oid; v_def text; v_new text; v_n integer; v_anchor constant text := 'public.rpc_eaushadhi_require_permission(true)'; v_call text; v_ens text;
begin
  select p.oid into v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = p_ident;
  if v_oid is null then
    if p_required then raise exception 'native-prep patch target missing: %', p_ident; end if;
    return;
  end if;
  v_def := pg_get_functiondef(v_oid);
  if position('eaushadhi_require_responsibility_v1' in v_def) > 0 then return; end if;
  v_n := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  if v_n <> 1 then raise exception 'native-prep patch anchor count % for % (expected 1)', v_n, p_ident; end if;
  v_call := format('regulatory.eaushadhi_require_responsibility_v1(%s, %L)', v_anchor, p_role);
  v_new := replace(v_def, v_anchor, v_call);
  if p_ensure_product is not null then
    -- the actor variable is the one assigned from the (now wrapped) permission call; a bare PERFORM form uses the caller identity
    if v_new ~ '\m(v_\w+)\s*:=\s*regulatory\.eaushadhi_require_responsibility_v1\(' then
      v_ens := case when p_expected is not null
        then format('if regulatory.eaushadhi_ensure_working_rows_v1(%s, \2, %L) and %s = 0 then %s := 1; end if;', p_ensure_product, p_target, p_expected, p_expected)
        else format('perform regulatory.eaushadhi_ensure_working_rows_v1(%s, \2);', p_ensure_product) end;
      v_def := v_new;
      v_new := regexp_replace(v_def, '(\m(v_\w+)\s*:=\s*regulatory\.eaushadhi_require_responsibility_v1\([^;]*\);)', '\1' || E'\n  ' || v_ens);
    else
      v_ens := case when p_expected is not null
        then format('if regulatory.eaushadhi_ensure_working_rows_v1(%s, auth.uid(), %L) and %s = 0 then %s := 1; end if;', p_ensure_product, p_target, p_expected, p_expected)
        else format('perform regulatory.eaushadhi_ensure_working_rows_v1(%s, auth.uid());', p_ensure_product) end;
      v_def := v_new;
      v_new := regexp_replace(v_def, '(\mperform\s+regulatory\.eaushadhi_require_responsibility_v1\([^;]*\);)', '\1' || E'\n  ' || v_ens);
    end if;
    if v_new = v_def then raise exception 'native-prep ensure anchor not found in %', p_ident; end if;
  end if;
  execute v_new;
end $f$;

-- Inserts one canonical guard statement straight after the responsibility check of a legacy RPC (same exact-anchor, idempotent, fail-closed discipline).
create or replace function pg_temp.ea_guard(p_ident text, p_call text) returns void
language plpgsql as $f$
declare v_oid oid; v_def text; v_new text;
begin
  select p.oid into v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname || '.' || p.proname = p_ident;
  if v_oid is null then raise exception 'native-prep guard target missing: %', p_ident; end if;
  v_def := pg_get_functiondef(v_oid);
  if position(p_call in v_def) > 0 then return; end if;
  if v_def ~ 'eaushadhi_require_responsibility_v1\([^;]*;' then
    v_new := regexp_replace(v_def, '(eaushadhi_require_responsibility_v1\([^;]*;)', '\1' || E'\n  ' || p_call);
  elsif v_def ~ 'rpc_eaushadhi_require_permission\(true\)[^;]*;' then
    v_new := regexp_replace(v_def, '(rpc_eaushadhi_require_permission\(true\)[^;]*;)', '\1' || E'\n  ' || p_call);
  else raise exception 'native-prep guard anchor not found in %', p_ident; end if;
  if v_new = v_def then raise exception 'native-prep guard did not change %', p_ident; end if;
  execute v_new;
end $f$;

do $$ begin
-- Product Details responsibility (information, classification, pharmacological action, portal text, remarks / shelf-life route)
-- rpc_eaushadhi_product_review_save is recreated in full in the Product Details section below (new optional classification-term arguments).
perform pg_temp.ea_patch('public.rpc_eaushadhi_product_classification_review_save',     'PRODUCT_DETAILS_EDITOR', 'p_product_id', 'p_expected_row_version', true, 'classification_review');
perform pg_temp.ea_patch('public.rpc_eaushadhi_product_actions_save',                   'PRODUCT_DETAILS_EDITOR', 'p_product_id', 'p_expected_workflow_row_version', true, 'workflow');
perform pg_temp.ea_patch('public.rpc_eaushadhi_product_portal_text_save',               'PRODUCT_DETAILS_EDITOR', 'p_product_id', 'p_expected_row_version', true, 'product_review');
perform pg_temp.ea_patch('public.rpc_eaushadhi_product_dossier_portal_fields_save',     'PRODUCT_DETAILS_EDITOR', 'p_product_id', 'p_expected_row_version', true, 'dossier');
perform pg_temp.ea_patch('public.rpc_eaushadhi_reopen_product_review',                  'PRODUCT_DETAILS_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_reopen_product_classification',          'PRODUCT_DETAILS_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_reopen_product_actions',                 'PRODUCT_DETAILS_EDITOR', null, null);
-- Composition responsibility (selecting existing identities, line review, corrections, reference wording)
perform pg_temp.ea_patch('public.rpc_eaushadhi_save_line_review',                       'COMPOSITION_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_reopen_line_review',                     'COMPOSITION_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_correct_working_source_line',            'COMPOSITION_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_resolve_source_issue',                   'COMPOSITION_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_set_source_reference_bulk_v1',           'COMPOSITION_EDITOR', null, null);
-- Document responsibility (these two register evidence for a product that may not have working rows yet)
perform pg_temp.ea_patch('public.rpc_eaushadhi_register_supporting_document_v1',        'DOCUMENT_EDITOR', 'p_product_id', null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_register_approved_product_copy',         'DOCUMENT_EDITOR', 'p_product_id', null);
-- QC responsibility
perform pg_temp.ea_patch('public.rpc_eaushadhi_qc_preparation_save_v1',                 'QC_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_qc_preparation_reopen_v1',               'QC_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_qc_report_reserve_v1',                   'QC_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_qc_report_register_v1',                  'QC_EDITOR', null, null);
-- Shared terminology responsibility
perform pg_temp.ea_patch('public.rpc_eaushadhi_reference_work_create',                  'TERMINOLOGY_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_reference_alias_draft_create',           'TERMINOLOGY_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_reference_portal_mapping_draft_create',   'TERMINOLOGY_EDITOR', null, null);
perform pg_temp.ea_patch('public.rpc_eaushadhi_capture_portal_vocabulary',              'TERMINOLOGY_EDITOR', null, null);
-- Canonical guards on every legacy composition mutation path (membership, licensed scope, portal entry, open revision, evidence immutability)
perform pg_temp.ea_guard('public.rpc_eaushadhi_correct_working_source_line', 'perform regulatory.eaushadhi_composition_legacy_correct_guard_v1(p_source_composition_line_id, p_raw_ingredient_name, p_raw_scientific_name, p_raw_part_used, p_raw_quantity_text, p_raw_quantity_value, p_raw_unit_text);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_resolve_source_issue',        'perform regulatory.eaushadhi_composition_line_guard_v1(p_source_composition_line_id, true);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_save_line_review',            'perform regulatory.eaushadhi_composition_line_guard_v1(p_source_composition_line_id, false);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_reopen_line_review',          'perform regulatory.eaushadhi_composition_line_guard_v1(p_source_composition_line_id, false);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_set_source_reference_bulk_v1', 'perform regulatory.eaushadhi_composition_product_guard_v1(p_product_id);');

-- Eligibility: the SAME canonical scope/identity check guards every other product mutation (reopen, verification, promotion, QC). Reads are never guarded.
perform pg_temp.ea_guard('public.rpc_eaushadhi_reopen_product_review',         'perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_reopen_product_classification', 'perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_reopen_product_actions',        'perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_verify_product',                'perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_qc_preparation_save_v1',        'perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_qc_report_reserve_v1',          'perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_qc_preparation_reopen_v1',      'perform regulatory.eaushadhi_working_scope_check_for_qc_prep_v1(p_preparation_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_qc_preparation_verify_v2',      'perform regulatory.eaushadhi_working_scope_check_for_qc_prep_v1(p_preparation_id);');
perform pg_temp.ea_guard('public.rpc_eaushadhi_qc_report_register_v1',         'perform regulatory.eaushadhi_working_scope_check_for_qc_reservation_v1(p_reservation_id);');
end $$;

-- Document byte check (service wrapper): the actor is passed by the Edge Function; fail closed on the same responsibility
do $$ begin
  if to_regprocedure('public.rpc_eaushadhi_support_doc_record_byte_check_v1(integer,bigint,uuid,uuid,text,text,bigint)') is not null then
    create or replace function public.rpc_eaushadhi_support_doc_record_byte_check_v1(p_product_id integer, p_asset_id bigint, p_actor uuid, p_object_id uuid, p_object_version text, p_computed_sha256 text, p_computed_size bigint)
      returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $g$
    begin
      -- a missing actor is rejected by the recorder's own validation (error precedence unchanged); a present actor must hold the responsibility
      if p_actor is not null then perform regulatory.eaushadhi_require_responsibility_v1(p_actor, 'DOCUMENT_EDITOR'); end if;
      return regulatory.eaushadhi_support_doc_record_byte_check_v1(p_asset_id, p_object_id, p_object_version, p_computed_sha256, p_computed_size, p_product_id, p_actor);
    end $g$;
  end if;
end $$;

-- QC report byte check (service wrapper): same discipline as the supporting-document wrapper. The Edge Function passes the caller's actor; a present actor must
-- hold QC_EDITOR at the moment of recording (so a revocation between the Edge pre-check and the record is honoured). The wrapper is still service-role only.
do $$ begin
  if to_regprocedure('public.rpc_eaushadhi_qc_report_record_byte_check_v1(uuid,uuid,uuid,text,text,bigint,boolean)') is not null then
    create or replace function public.rpc_eaushadhi_qc_report_record_byte_check_v1(p_reservation_id uuid, p_actor uuid, p_object_id uuid, p_object_version text, p_computed_sha256 text, p_computed_size bigint, p_pdf_header_ok boolean)
      returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $g$
    begin
      if p_actor is not null then perform regulatory.eaushadhi_require_responsibility_v1(p_actor, 'QC_EDITOR'); end if;
      return regulatory.eaushadhi_qc_report_record_byte_check_v1(p_reservation_id, p_actor, p_object_id, p_object_version, p_computed_sha256, p_computed_size, p_pdf_header_ok);
    end $g$;
  end if;
end $$;

-- Storage: object writes into the evidence bucket also need a document or QC responsibility once enforcement is on.
-- Storage writes are category-specific once enforcement is on: QC test reports (path prefix qc-test-report/) need QC_EDITOR; every other evidence object
-- (supporting documents, approved product copies, anything else in the bucket) needs DOCUMENT_EDITOR. Both are a no-op while enforcement is off.
create or replace function regulatory.eaushadhi_storage_write_allowed_v1(p_name text) returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select not regulatory.eaushadhi_responsibility_enforced_v1()
      or regulatory.eaushadhi_has_role_v1(auth.uid(), case when p_name like 'qc-test-report/%' then 'QC_EDITOR' else 'DOCUMENT_EDITOR' end)
$f$;
revoke all on function regulatory.eaushadhi_storage_write_allowed_v1(text) from public, anon;
grant execute on function regulatory.eaushadhi_storage_write_allowed_v1(text) to authenticated, service_role;
do $$
declare r record; v_using text; v_check text;
begin
  if to_regclass('storage.objects') is null then return; end if;
  for r in select p.polname, p.polcmd, pg_get_expr(p.polqual, p.polrelid) as q, pg_get_expr(p.polwithcheck, p.polrelid) as wc
             from pg_policy p where p.polrelid = 'storage.objects'::regclass and p.polname in ('eaushadhi_evidence_insert','eaushadhi_evidence_update','eaushadhi_evidence_delete')
  loop
    if coalesce(r.q, '') like '%eaushadhi_storage_write_allowed_v1%' or coalesce(r.wc, '') like '%eaushadhi_storage_write_allowed_v1%' then continue; end if;
    v_using := case when r.q is not null then format('(%s) and regulatory.eaushadhi_storage_write_allowed_v1(name)', r.q) end;
    v_check := case when r.wc is not null then format('(%s) and regulatory.eaushadhi_storage_write_allowed_v1(name)', r.wc) end;
    execute format('alter policy %I on storage.objects%s%s', r.polname,
      case when v_using is not null then ' using (' || v_using || ')' else '' end,
      case when v_check is not null then ' with check (' || v_check || ')' else '' end);
  end loop;
end $$;

-- Error classification: the new refusal is a permission refusal
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('regulatory.eaushadhi_error_class_v1(text,text)'::regprocedure);
  if position('RESPONSIBILITY_ROLE_REQUIRED' in v_def) = 0 then
    v_new := pg_temp.ea_rep(v_def, 'APPROVER_ROLE_REQUIRED|', 'APPROVER_ROLE_REQUIRED|RESPONSIBILITY_ROLE_REQUIRED|ADMINISTRATOR_ROLE_REQUIRED|', 'error_class');
    execute v_new;
  end if;
end $$;

-- Open-revision guards on the three working-line mutation paths: an APPROVED formulation blocks them only when no controlled revision is open
do $$
declare
  v_name text; v_def text; v_new text;
  v_old constant text := $a$fv.status = 'APPROVED'$a$;
  v_repl constant text := $a$fv.status = 'APPROVED' and not exists (select 1 from regulatory.formulation_version rv where rv.product_id = fv.product_id and rv.status = 'DRAFT' and rv.authority_type = 'WORKING_DRAFT')$a$;
begin
  foreach v_name in array array['public.rpc_eaushadhi_reopen_line_review', 'public.rpc_eaushadhi_correct_working_source_line', 'public.rpc_eaushadhi_set_source_reference_bulk_v1'] loop
    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname || '.' || p.proname = v_name;
    if v_def is null then raise exception 'native-prep revision guard target missing: %', v_name; end if;
    if position('authority_type = ''WORKING_DRAFT''' in v_def) > 0 then continue; end if;
    v_new := pg_temp.ea_rep(v_def, v_old, v_repl, v_name);
    execute v_new;
  end loop;
end $$;

-- Introducing a NEW shared reference wording changes shared terminology: it also needs the terminology responsibility (no composition role can create terminology).
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.rpc_eaushadhi_set_source_reference_bulk_v1(integer,uuid,text,boolean,text,jsonb)'::regprocedure);
  if position('TERMINOLOGY_EDITOR' in v_def) > 0 then return; end if;
  v_new := pg_temp.ea_rep(v_def, E'    v_is_new := true;\n', E'    v_is_new := true;\n    perform regulatory.eaushadhi_require_responsibility_v1(v_user, ''TERMINOLOGY_EDITOR'');\n', 'bulk_reference_new_wording');
  execute v_new;
end $$;

-- The in-place correction gains an OPTIONAL optimistic-concurrency argument (the line review's row version). The canonical save passes it; deployed clients
-- that do not send it keep working (compatibility). Retirement: when the clients send it, the default is removed and the argument becomes required.
do $$
declare v_def text; v_new text; v_old regprocedure;
begin
  v_old := to_regprocedure('public.rpc_eaushadhi_correct_working_source_line(bigint,text,text,text,text,numeric,text,text)');
  if v_old is null then return; end if;
  v_def := pg_get_functiondef(v_old);
  v_new := pg_temp.ea_rep(v_def, 'p_correction_reason text)', 'p_correction_reason text, p_expected_row_version bigint DEFAULT NULL::bigint)', 'correct_signature');
  v_new := pg_temp.ea_rep(v_new, E'  if found and v_review.review_status = ''VERIFIED'' then',
    E'  if p_expected_row_version is not null and (not found or v_review.row_version is distinct from p_expected_row_version) then\n    raise exception using errcode=''40001'', message=format(''STALE_ROW_VERSION: line changed; expected version %s, current version %s'', p_expected_row_version, v_review.row_version);\n  end if;\n  if found and v_review.review_status = ''VERIFIED'' then', 'correct_expected_version');
  execute v_new;
  execute 'drop function public.rpc_eaushadhi_correct_working_source_line(bigint,text,text,text,text,numeric,text,text)';
  execute 'revoke all on function public.rpc_eaushadhi_correct_working_source_line(bigint,text,text,text,text,numeric,text,text,bigint) from public, anon';
  execute 'grant execute on function public.rpc_eaushadhi_correct_working_source_line(bigint,text,text,text,text,numeric,text,text,bigint) to authenticated, service_role';
end $$;

-- 5. MANUAL COMPOSITION RPCs -------------------------------------------------------------------------------------------------------
-- Canonical line identity used to refuse duplicates and to match backfilled lines: normalised name | scientific name | part used.
create or replace function regulatory.eaushadhi_line_key_v1(p_name text, p_scientific text, p_part text) returns text
language sql immutable set search_path to 'pg_temp' as $f$
  select lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g')) || '|'
      || lower(regexp_replace(btrim(coalesce(p_scientific, '')), '\s+', ' ', 'g')) || '|'
      || lower(regexp_replace(btrim(coalesce(p_part, '')), '\s+', ' ', 'g'))
$f$;
revoke all on function regulatory.eaushadhi_line_key_v1(text, text, text) from public, anon, authenticated;

-- A working-composition change is allowed only before portal entry and, if an approved formulation exists, only inside an open revision.
-- ONE rule: the state function answers (the read-only preparation state reports it), the guard raises it (every composition write calls it).
create or replace function regulatory.eaushadhi_composition_edit_state_v1(p_product_id integer) returns text
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_entry text; v_scope text; v_licensed boolean; v_conflict boolean;
begin
  select s.licensed, s.identity_conflict into v_licensed, v_conflict from regulatory.eaushadhi_licensed_scope_state_v1(p_product_id) s;
  if not v_licensed then return 'NOT_LICENSED'; end if;
  select d.scope_decision into v_scope from regulatory.product_dossier d where d.product_id = p_product_id;
  if v_scope is not null and v_scope <> 'IN_SCOPE' then return 'PRODUCT_NOT_IN_SCOPE'; end if;
  if v_conflict then return 'IDENTITY_CONFLICT'; end if;
  select w.entry_status into v_entry from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id;
  if coalesce(v_entry, 'NOT_STARTED') <> 'NOT_STARTED' then return 'PORTAL_ENTRY_STARTED'; end if;
  if exists (select 1 from regulatory.formulation_version fv where fv.product_id = p_product_id and fv.status = 'APPROVED' and fv.effective_to is null)
     and not exists (select 1 from regulatory.formulation_version rv where rv.product_id = p_product_id and rv.status = 'DRAFT' and rv.authority_type = 'WORKING_DRAFT') then
    return 'FORMULATION_APPROVED'; end if;
  return null;
end $f$;
revoke all on function regulatory.eaushadhi_composition_edit_state_v1(integer) from public, anon, authenticated;

-- ONE per-product serialisation lock (the same key the backfills and every first write take): composition mutations, revision open/cancel/promotion and the
-- backfills are strictly ordered per product. Always taken BEFORE any row lock so there is a single lock order. Re-entrant within a transaction.
create or replace function regulatory.eaushadhi_product_lock_v1(p_product_id integer) returns void
language sql security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select pg_advisory_xact_lock(hashtextextended('eaushadhi:backfill:' || p_product_id::text, 0))
$f$;
revoke all on function regulatory.eaushadhi_product_lock_v1(integer) from public, anon, authenticated;

create or replace function regulatory.eaushadhi_composition_edit_guard_v1(p_product_id integer) returns void
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_state text;
begin
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);   -- serialise first: membership, duplicate and revision state are read only after this
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);   -- the licensed-scope rule applies to every composition write (detailed refusals)
  v_state := regulatory.eaushadhi_composition_edit_state_v1(p_product_id);
  if v_state = 'PORTAL_ENTRY_STARTED' then
    raise exception using errcode = '55000', message = 'PORTAL_ENTRY_STARTED: portal entry has already started for this product; the composition can no longer be changed here'; end if;
  if v_state = 'FORMULATION_APPROVED' then
    raise exception using errcode = '55000', message = 'FORMULATION_APPROVED: this product has an approved formulation; an approver must open a controlled revision before the composition is changed'; end if;
end $f$;
revoke all on function regulatory.eaushadhi_composition_edit_guard_v1(integer) from public, anon, authenticated;

-- A line is evidence once an approved (or retired) formulation version points at it; evidence is replaced, never edited.
create or replace function regulatory.eaushadhi_line_is_evidenced_v1(p_line_id bigint) returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select exists (select 1 from regulatory.formulation_line_evidence e join regulatory.formulation_line fl on fl.id = e.formulation_line_id
                    join regulatory.formulation_version fv on fv.id = fl.formulation_version_id
                   where e.source_line_id = p_line_id and fv.status in ('APPROVED', 'RETIRED'))
$f$;
revoke all on function regulatory.eaushadhi_line_is_evidenced_v1(bigint) from public, anon, authenticated;

-- ONE duplicate rule for a working composition, shared by manual entry, the legacy correction path and the backfill.
-- Key = ingredient name | scientific name | part used. A line with the same key AND the same quantity, unit and reference is an accidental duplicate
-- (DUPLICATE). The same key with different details can be a legitimate composition (the same ingredient and part in another form or preparation
-- context), so it is reported as SAME_INGREDIENT and needs an explicit confirmation from the person entering it; it is never merged or overwritten.
create or replace function regulatory.eaushadhi_line_signature_v1(p_qtext text, p_qvalue numeric, p_unit text, p_ref text) returns text
language sql immutable set search_path to 'pg_temp' as $f$
  select lower(regexp_replace(btrim(coalesce(p_qtext, '')), '\s+', ' ', 'g')) || '|' || coalesce(p_qvalue::text, '') || '|'
      || lower(regexp_replace(btrim(coalesce(p_unit, '')), '\s+', ' ', 'g')) || '|' || lower(regexp_replace(btrim(coalesce(p_ref, '')), '\s+', ' ', 'g'))
$f$;
revoke all on function regulatory.eaushadhi_line_signature_v1(text, numeric, text, text) from public, anon, authenticated;

create or replace function regulatory.eaushadhi_line_conflict_v1(p_product_id integer, p_exclude_line bigint, p_name text, p_scientific text, p_part text,
                                                                 p_qtext text, p_qvalue numeric, p_unit text, p_ref text) returns text
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_key text := regulatory.eaushadhi_line_key_v1(p_name, p_scientific, p_part); v_sig text := regulatory.eaushadhi_line_signature_v1(p_qtext, p_qvalue, p_unit, p_ref);
        v_same integer; v_dup integer;
begin
  select count(*), count(*) filter (where regulatory.eaushadhi_line_signature_v1(s.raw_quantity_text, s.raw_quantity_value, s.raw_unit_text, s.raw_reference_text) = v_sig)
    into v_same, v_dup
    from regulatory.eaushadhi_line_review lr join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
   where lr.product_id = p_product_id and (p_exclude_line is null or s.id <> p_exclude_line)
     and regulatory.eaushadhi_line_key_v1(s.raw_ingredient_name, s.raw_scientific_name, s.raw_part_used) = v_key;
  return case when v_dup > 0 then 'DUPLICATE' when v_same > 0 then 'SAME_INGREDIENT' end;
end $f$;
revoke all on function regulatory.eaushadhi_line_conflict_v1(integer, bigint, text, text, text, text, numeric, text, text) from public, anon, authenticated;

-- Shared guards for every legacy path that changes a working composition line. Each one applies the canonical safeguards: the line must be a working
-- member, the product must still be licensed and in scope, portal entry must not have started, an approved formulation needs an open revision,
-- and (for the paths that change identity or source text) evidence lines are immutable.
create or replace function regulatory.eaushadhi_composition_line_guard_v1(p_line_id bigint, p_block_evidenced boolean default false) returns integer
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_product integer;
begin
  select lr.product_id into v_product from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = p_line_id;
  if v_product is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: this source line is not part of a working composition'; end if;
  perform regulatory.eaushadhi_product_lock_v1(v_product);
  -- membership is re-read under the lock: a racing removal or cancellation is seen, never overtaken
  select lr.product_id into v_product from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = p_line_id;
  if v_product is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: this source line is not part of a working composition'; end if;
  perform regulatory.eaushadhi_working_scope_check_v1(v_product);
  perform regulatory.eaushadhi_composition_edit_guard_v1(v_product);
  if p_block_evidenced and regulatory.eaushadhi_line_is_evidenced_v1(p_line_id) then
    raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: this line is evidence of an approved formulation; replace the line in a controlled revision instead'; end if;
  return v_product;
end $f$;
revoke all on function regulatory.eaushadhi_composition_line_guard_v1(bigint, boolean) from public, anon, authenticated;

create or replace function regulatory.eaushadhi_composition_product_guard_v1(p_product_id integer) returns void
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  perform regulatory.eaushadhi_composition_edit_guard_v1(p_product_id);
end $f$;
revoke all on function regulatory.eaushadhi_composition_product_guard_v1(integer) from public, anon, authenticated;

-- legacy in-place correction: the shared guard plus the shared duplicate rule (no new SAME_INGREDIENT pair may be created through this path)
create or replace function regulatory.eaushadhi_composition_legacy_correct_guard_v1(p_line_id bigint, p_name text, p_sci text, p_part text, p_qtext text, p_qvalue numeric, p_unit text) returns void
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_product integer; v_line regulatory.source_composition_line%rowtype; v_c text;
begin
  v_product := regulatory.eaushadhi_composition_line_guard_v1(p_line_id, true);
  if nullif(btrim(coalesce(p_name, '')), '') is null then return; end if;   -- blank names are refused by the correction's own validation
  select s.* into v_line from regulatory.source_composition_line s where s.id = p_line_id;
  v_c := regulatory.eaushadhi_line_conflict_v1(v_product, p_line_id, p_name, p_sci, p_part, p_qtext, p_qvalue, p_unit, v_line.raw_reference_text);
  if v_c = 'DUPLICATE' then
    raise exception using errcode = '23505', message = 'DUPLICATE_LINE: this ingredient (name, scientific name, part used, quantity, unit and reference) is already in the composition'; end if;
  if v_c = 'SAME_INGREDIENT'
     and regulatory.eaushadhi_line_key_v1(v_line.raw_ingredient_name, v_line.raw_scientific_name, v_line.raw_part_used) is distinct from regulatory.eaushadhi_line_key_v1(p_name, p_sci, p_part) then
    raise exception using errcode = '23505', message = 'SAME_INGREDIENT_NEEDS_CONFIRMATION: another line already has this ingredient and part; add it as a separate line in the composition editor and confirm it'; end if;
end $f$;
revoke all on function regulatory.eaushadhi_composition_legacy_correct_guard_v1(bigint, text, text, text, text, numeric, text) from public, anon, authenticated;

-- membership or content changed: the product-level verification no longer describes the composition
create or replace function regulatory.eaushadhi_composition_touch_workflow_v1(p_product_id integer, p_actor uuid, p_note text) returns bigint
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_rv bigint;
begin
  update regulatory.eaushadhi_product_workflow w
     set row_version = w.row_version + 1,
         review_status = case when w.review_status = 'VERIFIED' then 'IN_REVIEW' else w.review_status end,
         verified_by = case when w.review_status = 'VERIFIED' then null else w.verified_by end,
         verified_at = case when w.review_status = 'VERIFIED' then null else w.verified_at end,
         workflow_notes = concat_ws(E'\n', nullif(btrim(w.workflow_notes), ''), p_note),
         updated_by = p_actor
   where w.product_id = p_product_id returning w.row_version into v_rv;
  return v_rv;
end $f$;
revoke all on function regulatory.eaushadhi_composition_touch_workflow_v1(integer, uuid, text) from public, anon, authenticated;

create or replace function public.rpc_eaushadhi_composition_line_save_v1(
  p_product_id integer, p_line_id bigint, p_expected_row_version bigint,
  p_ingredient_name text, p_scientific_name text, p_part_used text,
  p_quantity_text text, p_quantity_value numeric, p_unit_text text, p_reference_text text, p_reason text,
  p_confirm_distinct_entry boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare
  v_actor uuid; v_wf regulatory.eaushadhi_product_workflow%rowtype; v_created boolean; v_expected bigint;
  v_name text; v_sci text; v_part text; v_qtext text; v_unit text; v_ref text; v_key text; v_pname text;
  v_line regulatory.source_composition_line%rowtype; v_review regulatory.eaushadhi_line_review%rowtype; v_old_review regulatory.eaushadhi_line_review%rowtype; v_conflict text;
  v_latest regulatory.source_line_resolution%rowtype; v_new_id bigint; v_row_no integer; v_evidenced boolean; v_replaced bigint; v_wf_rv bigint; v_rv bigint; v_status text;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'COMPOSITION_EDITOR');
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product id must be a positive integer'; end if;
  v_name := nullif(btrim(coalesce(p_ingredient_name, '')), '');
  v_sci := nullif(btrim(coalesce(p_scientific_name, '')), '');
  v_part := nullif(btrim(coalesce(p_part_used, '')), '');
  v_qtext := nullif(btrim(coalesce(p_quantity_text, '')), '');
  v_unit := nullif(btrim(coalesce(p_unit_text, '')), '');
  v_ref := nullif(btrim(coalesce(p_reference_text, '')), '');
  if v_name is null then raise exception using errcode = '22023', message = 'INVALID_INPUT: ingredient name is required'; end if;
  if length(v_name) > 300 or length(coalesce(v_sci, '')) > 300 or length(coalesce(v_part, '')) > 200 or length(coalesce(v_qtext, '')) > 200
     or length(coalesce(v_unit, '')) > 100 or length(coalesce(v_ref, '')) > 500 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a value is too long'; end if;
  if p_quantity_value is not null and p_quantity_value < 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: quantity cannot be negative'; end if;
  if p_line_id is not null and length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a reason is required to change an existing line'; end if;
  v_key := regulatory.eaushadhi_line_key_v1(v_name, v_sci, v_part);

  v_created := regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, v_actor);
  select * into v_wf from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  perform regulatory.eaushadhi_composition_edit_guard_v1(p_product_id);

  if p_line_id is null then
    v_expected := p_expected_row_version;
    if v_created and v_expected = 0 then v_expected := 1; end if;
    if v_wf.row_version is distinct from v_expected then
      raise exception using errcode = '40001', message = format('STALE_ROW_VERSION: product workflow changed; expected version %s, current version %s', p_expected_row_version, v_wf.row_version); end if;
    v_conflict := regulatory.eaushadhi_line_conflict_v1(p_product_id, null, v_name, v_sci, v_part, v_qtext, p_quantity_value, v_unit, v_ref);
  else
    select lr.* into v_review from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = p_line_id and lr.product_id = p_product_id for update;
    if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: composition line not found for this product'; end if;
    if v_review.row_version is distinct from p_expected_row_version then
      raise exception using errcode = '40001', message = format('STALE_ROW_VERSION: line changed; expected version %s, current version %s', p_expected_row_version, v_review.row_version); end if;
    if v_review.review_status = 'VERIFIED' then
      raise exception using errcode = '55000', message = 'Verified ingredient line is locked. Reopen it for correction before editing.'; end if;
    v_conflict := regulatory.eaushadhi_line_conflict_v1(p_product_id, p_line_id, v_name, v_sci, v_part, v_qtext, p_quantity_value, v_unit, v_ref);
    select s.* into v_line from regulatory.source_composition_line s where s.id = p_line_id for update;
    v_evidenced := regulatory.eaushadhi_line_is_evidenced_v1(p_line_id);
  end if;

  if v_conflict = 'DUPLICATE' then
    raise exception using errcode = '23505', message = 'DUPLICATE_LINE: this ingredient (name, scientific name, part used, quantity, unit and reference) is already in the composition'; end if;
  if v_conflict = 'SAME_INGREDIENT' and not coalesce(p_confirm_distinct_entry, false) then
    raise exception using errcode = '23505', message = 'SAME_INGREDIENT_NEEDS_CONFIRMATION: another line already has this ingredient and part with different details; if this is a genuinely separate line (for example another form or preparation), confirm it',
      hint = 'Resubmit with p_confirm_distinct_entry = true, or change the existing line instead.'; end if;

  if p_line_id is not null and not v_evidenced then
    -- in-place correction through the existing governed path (identity / part / unit invalidation, issue resolution, review reset)
    perform public.rpc_eaushadhi_correct_working_source_line(p_line_id, v_name, v_sci, v_part, v_qtext, p_quantity_value, v_unit, btrim(p_reason), p_expected_row_version);
    update regulatory.source_composition_line s set raw_reference_text = v_ref where s.id = p_line_id and s.raw_reference_text is distinct from v_ref;
    v_new_id := p_line_id;
  else
    select coalesce(v_wf_rv, 0) into v_wf_rv;
    select coalesce(max(s.source_row_no), 0) + 1 into v_row_no from regulatory.source_composition_line s
     where s.matched_product_id = p_product_id and s.source_import_id is null;
    select coalesce(nullif(btrim(v.product_name), ''), 'Product ' || p_product_id) into v_pname from public.v_product_details v where v.product_id = p_product_id;
    v_pname := coalesce(v_pname, 'Product ' || p_product_id);
    insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, line_origin,
        raw_ingredient_name, raw_scientific_name, raw_part_used, raw_reference_text, raw_quantity_text, raw_quantity_value, raw_unit_text, created_by)
    values (null, v_row_no, v_pname, p_product_id, 'DIRECT_ENTRY', 'MANUAL', v_name, v_sci, v_part, v_ref, v_qtext, p_quantity_value, v_unit, v_actor)
    returning id into v_new_id;
    if p_line_id is null then
      insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, created_by, suggestion_basis)
      values (v_new_id, p_product_id, v_actor, jsonb_build_object('origin', 'MANUAL') || case when v_conflict = 'SAME_INGREDIENT' then jsonb_build_object('confirmed_same_ingredient', true) else '{}'::jsonb end);
    else
      -- the old line is evidence of an approved formulation: it stays as history; a new line takes its place in the working composition
      v_replaced := p_line_id;
      select slr.* into v_latest from regulatory.latest_source_line_resolution l join regulatory.source_line_resolution slr on slr.id = l.id where l.source_composition_line_id = p_line_id;
      if found and regulatory.eaushadhi_line_key_v1(v_line.raw_ingredient_name, v_line.raw_scientific_name, null) = regulatory.eaushadhi_line_key_v1(v_name, v_sci, null) then
        insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, ingredient_type_term_id, ingredient_form_term_id,
            part_used_term_id, reference_publication_id, resolution_status, match_method, rationale, resolved_by, measurement_unit_term_id)
        values (v_new_id, p_product_id, v_latest.ingredient_identity_id, v_latest.ingredient_type_term_id, v_latest.ingredient_form_term_id,
            case when coalesce(v_line.raw_part_used, '') = coalesce(v_part, '') then v_latest.part_used_term_id end, v_latest.reference_publication_id,
            'REVIEW_REQUIRED', 'REVISION_REPLACEMENT', 'Replacement of line ' || p_line_id || ' inside a controlled revision. Reason: ' || btrim(p_reason), v_actor,
            case when coalesce(v_line.raw_unit_text, '') = coalesce(v_unit, '') then v_latest.measurement_unit_term_id end);
      end if;
      insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, created_by, suggestion_basis, review_notes,
          selected_ingredient_type_option_id, selected_ingredient_form_option_id,
          selected_part_used_option_id, selected_measurement_option_id, selected_reference_work_term_id)
      values (v_new_id, p_product_id, v_actor, jsonb_build_object('origin', 'MANUAL', 'replaces_source_composition_line_id', p_line_id),
          'Replacement inside a controlled revision: ' || btrim(p_reason),
          v_review.selected_ingredient_type_option_id, v_review.selected_ingredient_form_option_id,
          case when coalesce(v_line.raw_part_used, '') = coalesce(v_part, '') then v_review.selected_part_used_option_id end,
          case when coalesce(v_line.raw_unit_text, '') = coalesce(v_unit, '') then v_review.selected_measurement_option_id end, v_review.selected_reference_work_term_id);
      delete from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = p_line_id;
      update regulatory.source_composition_line s set match_status = 'REJECTED' where s.id = p_line_id;
    end if;
  end if;

  v_wf_rv := regulatory.eaushadhi_composition_touch_workflow_v1(p_product_id, v_actor,
    case when p_line_id is null then '[LINE ADDED] ' || v_name when v_replaced is not null then '[LINE REPLACED] ' || v_name else '[LINE CHANGED] ' || v_name end);
  select lr.row_version, lr.review_status into v_rv, v_status from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = v_new_id;
  return jsonb_build_object('ok', true, 'product_id', p_product_id, 'line_id', v_new_id, 'replaced_line_id', v_replaced, 'origin',
    (select s.line_origin from regulatory.source_composition_line s where s.id = v_new_id),
    'review_status', v_status, 'row_version', v_rv, 'workflow_row_version', v_wf_rv, 'working_rows_created', v_created);
end $f$;

create or replace function public.rpc_eaushadhi_composition_line_remove_v1(p_product_id integer, p_line_id bigint, p_expected_row_version bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid; v_review regulatory.eaushadhi_line_review%rowtype; v_name text; v_wf_rv bigint; v_evidenced boolean;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'COMPOSITION_EDITOR');
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  if p_product_id is null or p_line_id is null or length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product, line and a reason are required'; end if;
  perform 1 from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: no working composition for this product'; end if;
  perform regulatory.eaushadhi_composition_edit_guard_v1(p_product_id);
  select lr.* into v_review from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = p_line_id and lr.product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: composition line not found for this product'; end if;
  if v_review.row_version is distinct from p_expected_row_version then
    raise exception using errcode = '40001', message = format('STALE_ROW_VERSION: line changed; expected version %s, current version %s', p_expected_row_version, v_review.row_version); end if;
  if v_review.review_status = 'VERIFIED' then
    raise exception using errcode = '55000', message = 'Verified ingredient line is locked. Reopen it for correction before removing it.'; end if;
  select s.raw_ingredient_name into v_name from regulatory.source_composition_line s where s.id = p_line_id;
  v_evidenced := exists (select 1 from regulatory.formulation_line_evidence e where e.source_line_id = p_line_id);
  delete from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = p_line_id;
  -- a removed line is recorded as rejected so that a later backfill never re-adds it; evidence lines keep their status untouched
  update regulatory.source_composition_line s set match_status = 'REJECTED' where s.id = p_line_id;
  v_wf_rv := regulatory.eaushadhi_composition_touch_workflow_v1(p_product_id, v_actor, '[LINE REMOVED] ' || coalesce(v_name, '') || ': ' || btrim(p_reason));
  return jsonb_build_object('ok', true, 'product_id', p_product_id, 'line_id', p_line_id, 'workflow_row_version', v_wf_rv, 'kept_as_history', v_evidenced);
end $f$;

create or replace function public.rpc_eaushadhi_line_identity_set_v1(p_product_id integer, p_line_id bigint, p_expected_row_version bigint, p_ingredient_identity_id bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid; v_review regulatory.eaushadhi_line_review%rowtype; v_latest regulatory.source_line_resolution%rowtype; v_id bigint; v_wf_rv bigint; v_rv bigint;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'COMPOSITION_EDITOR');
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  if p_product_id is null or p_line_id is null or p_ingredient_identity_id is null or length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product, line, an existing ingredient identity and a reason are required'; end if;
  if not exists (select 1 from regulatory.ingredient_identity i where i.id = p_ingredient_identity_id and i.is_active) then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: ingredient identity not found or inactive'; end if;
  perform 1 from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: no working composition for this product'; end if;
  perform regulatory.eaushadhi_composition_edit_guard_v1(p_product_id);
  select lr.* into v_review from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = p_line_id and lr.product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: composition line not found for this product'; end if;
  if v_review.row_version is distinct from p_expected_row_version then
    raise exception using errcode = '40001', message = format('STALE_ROW_VERSION: line changed; expected version %s, current version %s', p_expected_row_version, v_review.row_version); end if;
  if v_review.review_status = 'VERIFIED' then
    raise exception using errcode = '55000', message = 'Verified ingredient line is locked. Reopen it for correction before editing.'; end if;
  if regulatory.eaushadhi_line_is_evidenced_v1(p_line_id) then
    raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: this line is evidence of an approved formulation; replace the line instead of changing its identity'; end if;
  select slr.* into v_latest from regulatory.latest_source_line_resolution l join regulatory.source_line_resolution slr on slr.id = l.id where l.source_composition_line_id = p_line_id;
  -- selecting an existing identity is a proposal that still has to be verified and approved; it is never VERIFIED automatically
  insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, ingredient_type_term_id, ingredient_form_term_id,
      part_used_term_id, reference_publication_id, resolution_status, match_method, rationale, supersedes_id, resolved_by, measurement_unit_term_id)
  values (p_line_id, p_product_id, p_ingredient_identity_id, v_latest.ingredient_type_term_id, v_latest.ingredient_form_term_id, v_latest.part_used_term_id,
      v_latest.reference_publication_id, 'REVIEW_REQUIRED', 'MANUAL_IDENTITY_SELECTION', 'Existing identity selected. Reason: ' || btrim(p_reason), v_latest.id, v_actor,
      v_latest.measurement_unit_term_id)
  returning id into v_id;
  update regulatory.eaushadhi_line_review lr set review_status = 'PENDING', reviewed_by = null, reviewed_at = null, row_version = lr.row_version + 1, updated_by = v_actor
   where lr.source_composition_line_id = p_line_id returning lr.row_version into v_rv;
  v_wf_rv := regulatory.eaushadhi_composition_touch_workflow_v1(p_product_id, v_actor, '[IDENTITY SELECTED] line ' || p_line_id);
  return jsonb_build_object('ok', true, 'product_id', p_product_id, 'line_id', p_line_id, 'resolution_id', v_id, 'row_version', v_rv, 'workflow_row_version', v_wf_rv);
end $f$;

-- Creating a shared identity changes shared terminology: TERMINOLOGY_EDITOR, duplicate-safe, never silently merges.
create or replace function public.rpc_eaushadhi_ingredient_identity_create_v1(p_canonical_name text, p_scientific_name text, p_ingredient_kind text, p_notes text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid; v_name text; v_sci text; v_kind text; v_existing record; v_id bigint;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'TERMINOLOGY_EDITOR');
  v_name := nullif(btrim(coalesce(p_canonical_name, '')), '');
  v_sci := nullif(btrim(coalesce(p_scientific_name, '')), '');
  v_kind := upper(coalesce(nullif(btrim(p_ingredient_kind), ''), 'UNKNOWN'));
  if v_name is null or length(v_name) > 300 or length(coalesce(v_sci, '')) > 300 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a canonical name (up to 300 characters) is required'; end if;
  if v_kind not in ('PLANT','MINERAL','ANIMAL','CHEMICAL','TRADE_MATERIAL','MIXED','OTHER','UNKNOWN') then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: unknown ingredient kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended('eaushadhi:ingredient_identity:' || lower(v_name), 0));
  select i.id, i.canonical_name, i.scientific_name into v_existing from regulatory.ingredient_identity i
   where lower(btrim(i.canonical_name)) = lower(v_name) and coalesce(lower(btrim(i.scientific_name)), '') = coalesce(lower(v_sci), '') order by i.id limit 1;
  if found then
    return jsonb_build_object('ok', true, 'created', false, 'ingredient_identity_id', v_existing.id, 'canonical_name', v_existing.canonical_name, 'scientific_name', v_existing.scientific_name);
  end if;
  if v_sci is null and exists (select 1 from regulatory.ingredient_identity i where lower(btrim(i.canonical_name)) = lower(v_name)) then
    raise exception using errcode = '23505', message = 'DUPLICATE_NAME_NEEDS_REVIEW: an identity with this name already exists; select it, or give a scientific name that distinguishes the new one'; end if;
  insert into regulatory.ingredient_identity(canonical_name, scientific_name, ingredient_kind, identity_notes, created_by, updated_by)
  values (v_name, v_sci, v_kind, nullif(btrim(coalesce(p_notes, '')), ''), v_actor, v_actor) returning id into v_id;
  return jsonb_build_object('ok', true, 'created', true, 'ingredient_identity_id', v_id, 'canonical_name', v_name, 'scientific_name', v_sci);
end $f$;

-- Read-only identity search for the selection control (never creates anything)
create or replace function public.rpc_eaushadhi_ingredient_identity_search_v1(p_query text, p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_q text := lower(btrim(coalesce(p_query, '')));
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.rank, x.canonical_name) from (
    select i.id as ingredient_identity_id, i.canonical_name, i.scientific_name, i.ingredient_kind,
           case when lower(btrim(i.canonical_name)) = v_q then 0 when lower(btrim(i.canonical_name)) like v_q || '%' then 1 else 2 end as rank
      from regulatory.ingredient_identity i
     where i.is_active and (lower(i.canonical_name) like '%' || v_q || '%' or lower(coalesce(i.scientific_name, '')) like '%' || v_q || '%'
        or lower(coalesce(i.sanskrit_name, '')) like '%' || v_q || '%' or lower(coalesce(i.malayalam_name, '')) like '%' || v_q || '%')
     order by 4, i.canonical_name limit least(greatest(coalesce(p_limit, 25), 1), 100)) x), '[]'::jsonb);
end $f$;

-- THE canonical approval-relevant content of a working composition. Promotion writes the approved formulation lines from this projection, and a
-- revision cancellation compares the approved lines with it, so "what would be approved" and "what was approved" can never be computed two ways.
create or replace function regulatory.eaushadhi_working_composition_lines_v1(p_product_id integer)
returns table(source_line_id bigint, ingredient_identity_id bigint, ingredient_type_term_id bigint, ingredient_form_term_id bigint, part_used_term_id bigint,
              measurement_term_id bigint, reference_publication_id bigint, reference_text text, quantity_mode text, quantity_value numeric, declared_quantity_text text,
              line_origin text, source_row_no integer)
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select s.id, res.ingredient_identity_id,
         regulatory.eaushadhi_term_from_portal_option(r.selected_ingredient_type_option_id, 'INGREDIENT_ROLE'),
         regulatory.eaushadhi_term_from_portal_option(r.selected_ingredient_form_option_id, 'INGREDIENT_FORM'),
         regulatory.eaushadhi_term_from_portal_option(r.selected_part_used_option_id, 'PART_USED'),
         regulatory.eaushadhi_term_from_portal_option(r.selected_measurement_option_id, 'MEASUREMENT_UNIT'),
         res.reference_publication_id, nullif(btrim(s.raw_reference_text), ''),
         case when lower(coalesce(s.raw_quantity_text, '')) in ('q.s.', 'qs', 'q.s') then 'QS' when s.raw_quantity_value is not null then 'EXACT' end,
         case when lower(coalesce(s.raw_quantity_text, '')) in ('q.s.', 'qs', 'q.s') then null else s.raw_quantity_value end,
         s.raw_quantity_text, s.line_origin, s.source_row_no
    from regulatory.eaushadhi_line_review r
    join regulatory.source_composition_line s on s.id = r.source_composition_line_id
    join regulatory.latest_source_line_resolution res on res.source_composition_line_id = s.id
   where r.product_id = p_product_id
$f$;
revoke all on function regulatory.eaushadhi_working_composition_lines_v1(integer) from public, anon, authenticated;

-- 6. CONTROLLED FORMULATION REVISION -------------------------------------------------------------------------------------------------
create or replace function public.rpc_eaushadhi_formulation_revision_open_v1(p_product_id integer, p_expected_workflow_row_version bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare
  v_actor uuid; v_wf regulatory.eaushadhi_product_workflow%rowtype; v_app regulatory.formulation_version%rowtype; v_title text; v_new_id bigint; v_audit bigint; v_gate boolean;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  if not regulatory.eaushadhi_has_role_v1(v_actor, 'APPROVER') then
    raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED', hint = 'Only an Approver can open a controlled revision.'; end if;
  if p_product_id is null or p_expected_workflow_row_version is null or length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product, expected workflow version and a reason of at least 10 characters are required'; end if;
  select * into v_wf from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: product workflow not found'; end if;
  if v_wf.row_version <> p_expected_workflow_row_version then
    raise exception using errcode = '40001', message = format('STALE_ROW_VERSION: workflow changed; expected version %s, current version %s', p_expected_workflow_row_version, v_wf.row_version); end if;
  select * into v_app from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null;
  if not found then raise exception using errcode = '55000', message = 'INVALID_TRANSITION: the product has no approved formulation to revise'; end if;
  if exists (select 1 from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT') then
    raise exception using errcode = '55000', message = 'INVALID_TRANSITION: a revision is already open for this product'; end if;
  if v_wf.entry_status <> 'NOT_STARTED' then
    raise exception using errcode = '55000', message = 'INVALID_TRANSITION: portal entry has already started for this product; a revision cannot be opened'; end if;
  if exists (select 1 from regulatory.eaushadhi_worker_run r where r.product_id = p_product_id and r.run_status in ('RUNNING', 'ENTERED'))
     or exists (select 1 from regulatory.eaushadhi_composition_run r where r.product_id = p_product_id and r.run_status in ('SAVE_ARMED', 'SAVE_AMBIGUOUS')) then
    raise exception using errcode = '55000', message = 'ACTIVE_RUN: finish or recover the active portal run before opening a revision'; end if;
  select coalesce(nullif(btrim(d.composition_title), ''), v_app.composition_title) into v_title from regulatory.product_dossier d where d.product_id = p_product_id;
  insert into regulatory.formulation_version(product_id, version_no, composition_title, authority_type, status, approval_notes, created_by, updated_by)
  values (p_product_id, (select max(f.version_no) + 1 from regulatory.formulation_version f where f.product_id = p_product_id), coalesce(v_title, v_app.composition_title),
          'WORKING_DRAFT', 'DRAFT', 'Controlled revision of version ' || v_app.version_no || ': ' || btrim(p_reason), v_actor, v_actor)
  returning id into v_new_id;
  -- invalidate execution readiness at once: workflow review leaves VERIFIED and portal entry is switched off for the product
  update regulatory.eaushadhi_product_workflow w
     set review_status = 'IN_REVIEW', verified_by = null, verified_at = null, row_version = w.row_version + 1,
         workflow_notes = concat_ws(E'\n', nullif(btrim(w.workflow_notes), ''), '[REVISION OPENED] ' || btrim(p_reason)), updated_by = v_actor
   where w.product_id = p_product_id;
  update regulatory.eaushadhi_portal_entry_gate g
     set enabled = false, notes = 'Portal entry disabled while a controlled revision is open: ' || btrim(p_reason), updated_by = v_actor, updated_at = now()
   where g.product_id = p_product_id and g.enabled;
  get diagnostics v_audit = row_count;
  v_gate := v_audit > 0;
  insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id, application_name)
  values ('public', 'eaushadhi_formulation_revision', p_product_id::text || ':' || v_new_id::text, 'INSERT',
          jsonb_build_object('event', 'REVISION_OPENED', 'product_id', p_product_id, 'previous_approved_version_id', v_app.id, 'previous_version_no', v_app.version_no,
                             'draft_version_id', v_new_id, 'reason', btrim(p_reason), 'portal_entry_disabled', v_gate), v_actor, current_setting('application_name', true))
  returning id into v_audit;
  return jsonb_build_object('ok', true, 'product_id', p_product_id, 'draft_version_id', v_new_id, 'previous_approved_version_id', v_app.id,
    'workflow_row_version', p_expected_workflow_row_version + 1, 'portal_entry_disabled', v_gate, 'audit_event_id', v_audit);
end $f$;

-- Promotion: a first approval, or the atomic replacement of the previous approved version inside an open revision.
-- Cancelling an accidentally opened revision. Safe only while NOTHING approval-relevant has changed since the approved version was written: the same
-- working members, and for every one of them the same identity, terminology selections, reference, quantity and unit as the approved formulation line
-- (compared through the canonical projection that promotion itself uses), and the same composition title. The draft is removed, the approved version
-- and its evidence are untouched, and the product is put back into the re-verification state EXPLICITLY (never assumed from earlier workflow state):
-- review status IN_REVIEW, verifier cleared, portal entry switched off. It must be re-verified (four-eyes) before execution.
create or replace function public.rpc_eaushadhi_formulation_revision_cancel_v1(p_product_id integer, p_expected_workflow_row_version bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare
  v_actor uuid; v_wf regulatory.eaushadhi_product_workflow%rowtype; v_draft regulatory.formulation_version%rowtype; v_app regulatory.formulation_version%rowtype;
  v_audit bigint; v_extra integer; v_missing integer; v_changed integer; v_title_changed boolean; v_gate boolean;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  if not regulatory.eaushadhi_has_role_v1(v_actor, 'APPROVER') then
    raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED', hint = 'Only an Approver can cancel a controlled revision.'; end if;
  if p_product_id is null or p_expected_workflow_row_version is null or length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product, expected workflow version and a reason of at least 10 characters are required'; end if;
  select * into v_wf from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: product workflow not found'; end if;
  if v_wf.row_version <> p_expected_workflow_row_version then
    raise exception using errcode = '40001', message = format('STALE_ROW_VERSION: workflow changed; expected version %s, current version %s', p_expected_workflow_row_version, v_wf.row_version); end if;
  select * into v_draft from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT' and f.authority_type = 'WORKING_DRAFT' for update;
  if not found then raise exception using errcode = '55000', message = 'INVALID_TRANSITION: there is no open revision to cancel'; end if;
  select f.* into v_app from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null;
  if v_app.id is null or exists (select 1 from regulatory.formulation_line l where l.formulation_version_id = v_draft.id) then
    raise exception using errcode = '55000', message = 'INVALID_TRANSITION: the revision cannot be cancelled in its current state'; end if;
  if v_wf.entry_status <> 'NOT_STARTED' then
    raise exception using errcode = '55000', message = 'INVALID_TRANSITION: portal entry has started for this product; the revision cannot be cancelled'; end if;
  if exists (select 1 from regulatory.eaushadhi_worker_run r where r.product_id = p_product_id and r.run_status in ('RUNNING', 'ENTERED'))
     or exists (select 1 from regulatory.eaushadhi_composition_run r where r.product_id = p_product_id and r.run_status in ('SAVE_ARMED', 'SAVE_AMBIGUOUS')) then
    raise exception using errcode = '55000', message = 'ACTIVE_RUN: finish or recover the active portal run before cancelling the revision'; end if;
  -- membership: working members that are not evidence of the approved version / approved evidence that is no longer a working member
  select count(*) into v_extra from regulatory.eaushadhi_line_review r
   where r.product_id = p_product_id and not exists (select 1 from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id
                                                       where l.formulation_version_id = v_app.id and e.source_line_id = r.source_composition_line_id);
  select count(*) into v_missing from regulatory.formulation_line_evidence e join regulatory.formulation_line l on l.id = e.formulation_line_id
   where l.formulation_version_id = v_app.id and not exists (select 1 from regulatory.eaushadhi_line_review r where r.product_id = p_product_id and r.source_composition_line_id = e.source_line_id);
  -- content: the same members can still carry different identities, terminology, references or quantities
  select count(*) into v_changed from regulatory.formulation_line l
    join regulatory.formulation_line_evidence e on e.formulation_line_id = l.id
    left join regulatory.eaushadhi_working_composition_lines_v1(p_product_id) w on w.source_line_id = e.source_line_id
   where l.formulation_version_id = v_app.id
     and (w.source_line_id is null
          or l.ingredient_id is distinct from w.ingredient_identity_id or l.ingredient_type_term_id is distinct from w.ingredient_type_term_id
          or l.ingredient_form_term_id is distinct from w.ingredient_form_term_id or l.part_used_term_id is distinct from w.part_used_term_id
          or l.measurement_term_id is distinct from w.measurement_term_id or l.reference_publication_id is distinct from w.reference_publication_id
          or l.reference_text is distinct from w.reference_text or l.quantity_mode is distinct from w.quantity_mode
          or l.quantity_value is distinct from w.quantity_value or l.declared_quantity_text is distinct from w.declared_quantity_text);
  select coalesce(nullif(btrim(d.composition_title), ''), '') is distinct from coalesce(nullif(btrim(v_app.composition_title), ''), '') into v_title_changed
    from regulatory.product_dossier d where d.product_id = p_product_id;
  if v_extra > 0 or v_missing > 0 or v_changed > 0 or coalesce(v_title_changed, true) then
    raise exception using errcode = '55000', message = format('REVISION_HAS_WORKING_CHANGES: %s line(s) added or replaced, %s approved line(s) removed, %s line(s) with changed content%s since the revision was opened',
        v_extra, v_missing, v_changed, case when coalesce(v_title_changed, true) then ' and a changed composition title' else '' end),
      hint = 'Complete the revision through re-verification and promotion, or have the changes reconciled; a revision with working changes cannot be cancelled.'; end if;
  delete from regulatory.formulation_version where id = v_draft.id;
  -- re-verification state, established explicitly
  update regulatory.eaushadhi_product_workflow w
     set review_status = 'IN_REVIEW', verified_by = null, verified_at = null, row_version = w.row_version + 1,
         workflow_notes = concat_ws(E'\n', nullif(btrim(w.workflow_notes), ''), '[REVISION CANCELLED] ' || btrim(p_reason)), updated_by = v_actor
   where w.product_id = p_product_id;
  update regulatory.eaushadhi_portal_entry_gate g
     set enabled = false, notes = 'Portal entry disabled: a controlled revision was cancelled and the product must be re-verified: ' || btrim(p_reason), updated_by = v_actor, updated_at = now()
   where g.product_id = p_product_id and g.enabled;
  v_gate := found;
  insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id, application_name)
  values ('public', 'eaushadhi_formulation_revision', p_product_id::text || ':' || v_draft.id::text, 'DELETE',
          jsonb_build_object('event', 'REVISION_CANCELLED', 'product_id', p_product_id, 'cancelled_draft_version_id', v_draft.id, 'approved_version_id', v_app.id, 'reason', btrim(p_reason),
                             'previous_review_status', v_wf.review_status, 'review_status_now', 'IN_REVIEW', 'portal_entry_disabled', v_gate),
          v_actor, current_setting('application_name', true)) returning id into v_audit;
  return jsonb_build_object('ok', true, 'product_id', p_product_id, 'approved_version_id', v_app.id, 'workflow_row_version', p_expected_workflow_row_version + 1,
    'requires_reverification', true, 'review_status', 'IN_REVIEW', 'portal_entry_disabled', v_gate, 'audit_event_id', v_audit);
end $f$;

create or replace function public.rpc_eaushadhi_promote_verified_formulation(p_product_id integer, p_expected_workflow_row_version bigint, p_approval_notes text default null::text) returns bigint
language plpgsql security definer set search_path to 'public', 'regulatory', 'auth', 'pg_temp' as $f$
declare
  v_user uuid; v_wf regulatory.eaushadhi_product_workflow%rowtype; v_d regulatory.product_dossier%rowtype; v_version_id bigint; v_version_no integer;
  v_authority text; v_expected integer; v_verified integer; v_line record; v_fl_id bigint; v_type_term bigint; v_form_term bigint; v_part_term bigint;
  v_measure_term bigint; v_qmode text; v_qvalue numeric; v_approval_notes text; v_draft regulatory.formulation_version%rowtype; v_old_id bigint; v_line_no integer := 0;
begin
  v_user := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'APPROVER');
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  select * into v_wf from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  if not found then raise exception 'e-Aushadhi workflow not found for product %', p_product_id; end if;
  if v_wf.row_version <> p_expected_workflow_row_version then
    raise exception 'Stale workflow version: expected %, current %', p_expected_workflow_row_version, v_wf.row_version; end if;
  select * into v_d from regulatory.product_dossier d where d.product_id = p_product_id;
  if v_d.scope_decision <> 'IN_SCOPE' then raise exception 'Product is not in scope'; end if;
  if nullif(btrim(coalesce(v_d.composition_title, '')), '') is null then raise exception 'Verified composition title is required'; end if;
  if not exists (select 1 from regulatory.eaushadhi_product_review r where r.product_id = p_product_id and r.review_status = 'VERIFIED') then
    raise exception 'Product-level review must be VERIFIED'; end if;
  if exists (select 1 from regulatory.reconciliation_issue ri where ri.product_id = p_product_id and ri.status in ('OPEN','IN_REVIEW') and ri.severity in ('ERROR','BLOCKER')) then
    raise exception 'Open ERROR/BLOCKER reconciliation issue prevents formulation promotion'; end if;
  select count(*)::integer, count(*) filter (where r.review_status = 'VERIFIED')::integer into v_expected, v_verified
    from regulatory.eaushadhi_line_review r where r.product_id = p_product_id;
  if v_expected = 0 or v_verified <> v_expected then
    raise exception 'All composition lines must be VERIFIED (%/% verified)', v_verified, v_expected; end if;
  if exists (select 1 from regulatory.eaushadhi_line_review r join regulatory.source_composition_line s on s.id = r.source_composition_line_id
              where r.product_id = p_product_id and (r.selected_ingredient_type_option_id is null or r.selected_ingredient_form_option_id is null
                or r.selected_part_used_option_id is null or r.selected_measurement_option_id is null
                or (s.raw_quantity_value is null and lower(coalesce(s.raw_quantity_text, '')) not in ('q.s.', 'qs', 'q.s')))) then
    raise exception 'Verified review contains incomplete portal selections or unusable quantity'; end if;
  -- every working member must have an ingredient identity; a member without one is refused, never silently dropped
  if exists (select 1 from regulatory.eaushadhi_line_review r left join regulatory.latest_source_line_resolution lr on lr.source_composition_line_id = r.source_composition_line_id
              where r.product_id = p_product_id and lr.ingredient_identity_id is null) then
    raise exception 'Ingredient identity missing for a composition line'; end if;

  select f.* into v_draft from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT' and f.authority_type = 'WORKING_DRAFT' for update;
  select f.id into v_old_id from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null;
  if v_old_id is not null and v_draft.id is null then
    raise exception 'An active APPROVED formulation already exists for product %; open a controlled revision to replace it', p_product_id; end if;

  select case when ct.code = 'PROPRIETARY' then 'PROPRIETARY_APPROVED_14_COLUMN' when ct.code = 'CLASSICAL' then 'CLASSICAL_ACCEPTED_REFERENCE' else 'OTHER_APPROVED_AUTHORITY' end
    into v_authority from regulatory.controlled_term ct where ct.id = v_d.medicine_class_term_id;
  v_approval_notes := coalesce(nullif(btrim(p_approval_notes), ''), 'Promoted from fully verified e-Aushadhi review with immutable source-line evidence.');

  if v_draft.id is not null then
    v_version_id := v_draft.id;
    update regulatory.formulation_version f set composition_title = v_d.composition_title, authority_type = v_authority, effective_from = current_date,
           approval_notes = v_approval_notes || ' (' || coalesce(v_draft.approval_notes, '') || ')', updated_by = v_user
     where f.id = v_version_id;
  else
    select coalesce(max(f.version_no), 0) + 1 into v_version_no from regulatory.formulation_version f where f.product_id = p_product_id;
    insert into regulatory.formulation_version(product_id, version_no, composition_title, authority_type, status, effective_from, approved_by, approved_at, approval_notes, created_by, updated_by)
    values (p_product_id, v_version_no, v_d.composition_title, v_authority, 'DRAFT', current_date, null, null, v_approval_notes, v_user, v_user)
    returning id into v_version_id;
  end if;

  for v_line in select * from regulatory.eaushadhi_working_composition_lines_v1(p_product_id) order by coalesce(source_row_no, 2147483647), source_line_id
  loop
    if v_line.ingredient_identity_id is null then raise exception 'Ingredient identity missing for source line %', v_line.source_line_id; end if;
    if v_line.quantity_mode is null then raise exception 'Quantity unavailable for source line %', v_line.source_line_id; end if;
    v_qmode := v_line.quantity_mode; v_qvalue := v_line.quantity_value;
    v_line_no := v_line_no + 1;
    insert into regulatory.formulation_line(formulation_version_id, line_no, ingredient_id, ingredient_type_term_id, ingredient_form_term_id, part_used_term_id,
        reference_publication_id, reference_text, quantity_mode, quantity_value, measurement_term_id, declared_quantity_text, line_notes, created_by, updated_by)
    values (v_version_id, v_line_no, v_line.ingredient_identity_id, v_line.ingredient_type_term_id, v_line.ingredient_form_term_id, v_line.part_used_term_id, v_line.reference_publication_id,
        v_line.reference_text, v_qmode, v_qvalue, v_line.measurement_term_id, v_line.declared_quantity_text, 'Promoted from verified e-Aushadhi composition review.', v_user, v_user)
    returning id into v_fl_id;
    insert into regulatory.formulation_line_evidence(formulation_line_id, source_line_id, evidence_role, comparison_result, is_authoritative, comparison_notes, created_by)
    values (v_fl_id, v_line.source_line_id,
        case v_line.line_origin when 'MANUAL' then 'MANUAL_ENTRY' when 'BACKFILL' then 'BACKFILL_SOURCE' else 'STRUCTURED_SOURCE' end,
        case when v_line.line_origin = 'IMPORT' then 'NORMALIZED_MATCH' else 'NOT_COMPARED' end,
        v_line.line_origin = 'IMPORT',
        case v_line.line_origin when 'IMPORT' then 'Verified source line promoted through controlled e-Aushadhi review.'
                                else 'Line entered in e-Aushadhi, verified and approved through controlled review (origin ' || v_line.line_origin || ').' end,
        v_user);
  end loop;

  -- replacement is atomic: the previous approved version is retired before the replacement is approved (one current approved version per product)
  if v_old_id is not null then
    update regulatory.formulation_version f set status = 'RETIRED', effective_to = current_date, updated_by = v_user where f.id = v_old_id;
  end if;
  update regulatory.formulation_version f set status = 'APPROVED', approved_by = v_user, approved_at = now(), approval_notes = v_approval_notes, updated_by = v_user where f.id = v_version_id;
  update regulatory.eaushadhi_product_workflow w set row_version = w.row_version + 1, updated_at = now(), updated_by = v_user where w.product_id = p_product_id;
  return v_version_id;
end $f$;

-- Execution snapshot: an open revision makes the composition not ready (the readiness view carries the same blocker)
do $$
declare v_def text; v_new text;
  v_old constant text := E'    v_reasons := array_append(v_reasons,''OPEN_BLOCKER_ISSUE'');\n  end if;\n';
  v_add constant text := E'  if exists (select 1 from regulatory.formulation_version rv where rv.product_id=p_product_id and rv.status=''DRAFT'' and rv.authority_type=''WORKING_DRAFT'') then\n    v_reasons := array_append(v_reasons,''COMPOSITION_REVISION_OPEN'');\n  end if;\n';
begin
  if to_regprocedure('regulatory.eaushadhi_composition_snapshot_v1(integer,bigint)') is null then return; end if;
  v_def := pg_get_functiondef('regulatory.eaushadhi_composition_snapshot_v1(integer,bigint)'::regprocedure);
  if position('COMPOSITION_REVISION_OPEN' in v_def) > 0 then return; end if;
  v_new := pg_temp.ea_rep(v_def, v_old, v_old || v_add, 'composition_snapshot');
  execute v_new;
end $$;

-- 6b. PRODUCT DETAILS: governed native path for the classification terms the dossier needs ----------------------------------------------------
-- One definition of "the value that counts": an incoming value, else the employee's draft, else the dossier value, else (system and medicine class
-- only) the confirmed master mapping of the licensed classification. Dosage form and subtype have no derivation: they must be selected.
create or replace function regulatory.eaushadhi_effective_dossier_terms_v1(p_product_id integer, p_system bigint default null, p_class bigint default null, p_form bigint default null, p_subtype bigint default null,
  out system_term_id bigint, out medicine_class_term_id bigint, out dosage_form_term_id bigint, out subtype_term_id bigint) returns record
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_d regulatory.product_dossier%rowtype; v_r regulatory.eaushadhi_product_review%rowtype; v_dv record;
begin
  select * into v_d from regulatory.product_dossier d where d.product_id = p_product_id;
  select * into v_r from regulatory.eaushadhi_product_review r where r.product_id = p_product_id;
  select * into v_dv from regulatory.eaushadhi_derive_dossier_terms_v1(p_product_id);
  system_term_id := coalesce(p_system, v_r.selected_system_term_id, v_d.system_term_id, v_dv.system_term_id);
  medicine_class_term_id := coalesce(p_class, v_r.selected_medicine_class_term_id, v_d.medicine_class_term_id, v_dv.medicine_class_term_id);
  dosage_form_term_id := coalesce(p_form, v_r.selected_dosage_form_term_id, v_d.dosage_form_term_id);
  subtype_term_id := coalesce(p_subtype, v_r.selected_subtype_term_id, v_d.subtype_term_id);
end $f$;
revoke all on function regulatory.eaushadhi_effective_dossier_terms_v1(integer, bigint, bigint, bigint, bigint) from public, anon, authenticated;

-- The old 12-argument signature is replaced (never kept beside the new one): the new arguments are optional and NULL means "leave the draft as it is", so
-- deployed clients that do not send them keep working unchanged.
drop function if exists public.rpc_eaushadhi_product_review_save(integer, bigint, bigint, text, text, boolean, boolean, boolean, boolean, boolean, text, boolean);
create or replace function public.rpc_eaushadhi_product_review_save(
  p_product_id integer, p_expected_row_version bigint, p_permission_purpose_term_id bigint, p_composition_title text, p_diseases_conditions_text text,
  p_contains_bhang boolean, p_contains_opium boolean, p_contains_other_narcotic boolean, p_contains_schedule_e1 boolean, p_contains_self_generated_alcohol boolean,
  p_review_notes text default null::text, p_verify boolean default false,
  p_system_term_id bigint default null, p_medicine_class_term_id bigint default null, p_dosage_form_term_id bigint default null, p_subtype_term_id bigint default null)
returns regulatory.eaushadhi_product_review
language plpgsql security definer set search_path to 'public', 'regulatory', 'auth', 'pg_temp' as $f$
declare
  v_user uuid; v_row regulatory.eaushadhi_product_review%rowtype; v_expected bigint := p_expected_row_version; v_t record; v_missing text[];
begin
  v_user := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'PRODUCT_DETAILS_EDITOR');
  if regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, v_user, 'product_review') and v_expected = 0 then v_expected := 1; end if;

  select * into v_row from regulatory.eaushadhi_product_review where product_id = p_product_id for update;
  if not found then raise exception 'Product review row not found: %', p_product_id; end if;
  if v_row.row_version <> v_expected then
    raise exception using errcode='40001', message=format('Product review row changed; expected version %s, current version %s', p_expected_row_version, v_row.row_version);
  end if;
  if v_row.review_status = 'VERIFIED' then
    raise exception using errcode='55000', message='Verified Product Details are locked. Reopen Product Details for correction before editing.';
  end if;

  perform regulatory.assert_term_domain(p_permission_purpose_term_id, 'PERMISSION_PURPOSE');
  perform regulatory.assert_term_domain(p_system_term_id, 'SYSTEM');
  perform regulatory.assert_term_domain(p_medicine_class_term_id, 'MEDICINE_CLASS');
  perform regulatory.assert_term_domain(p_dosage_form_term_id, 'DOSAGE_FORM');
  perform regulatory.assert_term_domain(p_subtype_term_id, 'PRODUCT_SUBTYPE');

  if p_verify and (
    p_permission_purpose_term_id is null or
    nullif(btrim(p_composition_title),'') is null or
    nullif(btrim(p_diseases_conditions_text),'') is null or
    p_contains_bhang is null or p_contains_opium is null or
    p_contains_other_narcotic is null or p_contains_schedule_e1 is null or
    p_contains_self_generated_alcohol is null
  ) then
    raise exception 'All product review fields are required before verification';
  end if;
  select * into v_t from regulatory.eaushadhi_effective_dossier_terms_v1(p_product_id, p_system_term_id, p_medicine_class_term_id, p_dosage_form_term_id, p_subtype_term_id);
  if p_verify then
    select array_remove(array[case when v_t.system_term_id is null then 'system of medicine' end, case when v_t.medicine_class_term_id is null then 'medicine class' end,
                              case when v_t.dosage_form_term_id is null then 'dosage form' end, case when v_t.subtype_term_id is null then 'dosage subtype' end], null) into v_missing;
    if cardinality(v_missing) > 0 then
      raise exception using errcode='22023', message='DOSSIER_TERMS_REQUIRED: select ' || array_to_string(v_missing, ', ') || ' before verification',
        hint='These are the product classification terms the portal preparation needs. They are never filled with placeholders.';
    end if;
  end if;

  update regulatory.eaushadhi_product_review
  set selected_permission_purpose_term_id=p_permission_purpose_term_id,
      selected_composition_title=nullif(btrim(p_composition_title),''),
      selected_diseases_conditions_text=nullif(btrim(p_diseases_conditions_text),''),
      selected_contains_bhang=p_contains_bhang,
      selected_contains_opium=p_contains_opium,
      selected_contains_other_narcotic=p_contains_other_narcotic,
      selected_contains_schedule_e1=p_contains_schedule_e1,
      selected_contains_self_generated_alcohol=p_contains_self_generated_alcohol,
      selected_system_term_id=coalesce(p_system_term_id, selected_system_term_id),
      selected_medicine_class_term_id=coalesce(p_medicine_class_term_id, selected_medicine_class_term_id),
      selected_dosage_form_term_id=coalesce(p_dosage_form_term_id, selected_dosage_form_term_id),
      selected_subtype_term_id=coalesce(p_subtype_term_id, selected_subtype_term_id),
      review_status=case when p_verify then 'VERIFIED' else 'IN_REVIEW' end,
      review_notes=nullif(btrim(p_review_notes),''),
      row_version=row_version+1,
      reviewed_by=case when p_verify then v_user else reviewed_by end,
      reviewed_at=case when p_verify then now() else reviewed_at end,
      updated_at=now(),updated_by=v_user
  where product_id=p_product_id
  returning * into v_row;

  if p_verify then
    update regulatory.product_dossier
    set permission_purpose_term_id=p_permission_purpose_term_id,
        composition_title=nullif(btrim(p_composition_title),''),
        diseases_conditions_text=nullif(btrim(p_diseases_conditions_text),''),
        system_term_id=v_t.system_term_id, medicine_class_term_id=v_t.medicine_class_term_id,
        dosage_form_term_id=v_t.dosage_form_term_id, subtype_term_id=v_t.subtype_term_id,
        reviewed_by=v_user,reviewed_at=now(),row_version=row_version+1,updated_at=now(),updated_by=v_user
    where product_id=p_product_id;

    insert into regulatory.product_controlled_declaration(
      product_id,contains_bhang,contains_opium,contains_other_narcotic,contains_schedule_e1,contains_self_generated_alcohol,
      verification_status,evidence_notes,verified_by,verified_at,created_by,updated_by
    ) values(
      p_product_id,p_contains_bhang,p_contains_opium,p_contains_other_narcotic,p_contains_schedule_e1,p_contains_self_generated_alcohol,
      'VERIFIED',nullif(btrim(p_review_notes),''),v_user,now(),v_user,v_user
    )
    on conflict (product_id) do update set
      contains_bhang=excluded.contains_bhang,
      contains_opium=excluded.contains_opium,
      contains_other_narcotic=excluded.contains_other_narcotic,
      contains_schedule_e1=excluded.contains_schedule_e1,
      contains_self_generated_alcohol=excluded.contains_self_generated_alcohol,
      verification_status='VERIFIED',evidence_notes=excluded.evidence_notes,
      verified_by=v_user,verified_at=now(),updated_at=now(),updated_by=v_user;
  end if;
  return v_row;
end $f$;
revoke all on function public.rpc_eaushadhi_product_review_save(integer, bigint, bigint, text, text, boolean, boolean, boolean, boolean, boolean, text, boolean, bigint, bigint, bigint, bigint) from public, anon;
grant execute on function public.rpc_eaushadhi_product_review_save(integer, bigint, bigint, text, text, boolean, boolean, boolean, boolean, boolean, text, boolean, bigint, bigint, bigint, bigint) to authenticated, service_role;

-- 7. PREPARATION STATE (read-only: a view of a product never creates a record)
-- (7a) The classification terms Product Details needs, with where each value comes from (the employee's draft, the dossier, or a confirmed master mapping).
create or replace function regulatory.eaushadhi_dossier_terms_state_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_t record; v_d regulatory.product_dossier%rowtype; v_r regulatory.eaushadhi_product_review%rowtype; v_dv record; v_out jsonb := '{}'::jsonb; k text; v_id bigint; v_src text; v_lbl text;
begin
  select * into v_d from regulatory.product_dossier d where d.product_id = p_product_id;
  select * into v_r from regulatory.eaushadhi_product_review r where r.product_id = p_product_id;
  select * into v_dv from regulatory.eaushadhi_derive_dossier_terms_v1(p_product_id);
  select * into v_t from regulatory.eaushadhi_effective_dossier_terms_v1(p_product_id);
  foreach k in array array['system','medicine_class','dosage_form','subtype'] loop
    v_id := case k when 'system' then v_t.system_term_id when 'medicine_class' then v_t.medicine_class_term_id when 'dosage_form' then v_t.dosage_form_term_id else v_t.subtype_term_id end;
    v_src := case when v_id is null then null
      when v_id = case k when 'system' then v_r.selected_system_term_id when 'medicine_class' then v_r.selected_medicine_class_term_id when 'dosage_form' then v_r.selected_dosage_form_term_id else v_r.selected_subtype_term_id end then 'SELECTED'
      when v_id = case k when 'system' then v_d.system_term_id when 'medicine_class' then v_d.medicine_class_term_id when 'dosage_form' then v_d.dosage_form_term_id else v_d.subtype_term_id end then 'DOSSIER'
      else 'DERIVED' end;
    select t.label into v_lbl from regulatory.controlled_term t where t.id = v_id;
    v_out := v_out || jsonb_build_object(k, jsonb_build_object('term_id', v_id, 'label', v_lbl, 'source', v_src, 'required', true));
  end loop;
  return jsonb_build_object('terms', v_out,
    'complete', (v_t.system_term_id is not null and v_t.medicine_class_term_id is not null and v_t.dosage_form_term_id is not null and v_t.subtype_term_id is not null),
    'options', jsonb_build_object(
      'system', (select coalesce(jsonb_agg(jsonb_build_object('term_id', t.id, 'code', t.code, 'label', t.label) order by t.label), '[]'::jsonb) from regulatory.controlled_term t where t.domain_code = 'SYSTEM' and t.is_active),
      'medicine_class', (select coalesce(jsonb_agg(jsonb_build_object('term_id', t.id, 'code', t.code, 'label', t.label) order by t.label), '[]'::jsonb) from regulatory.controlled_term t where t.domain_code = 'MEDICINE_CLASS' and t.is_active),
      'dosage_form', (select coalesce(jsonb_agg(jsonb_build_object('term_id', t.id, 'code', t.code, 'label', t.label) order by t.label), '[]'::jsonb) from regulatory.controlled_term t where t.domain_code = 'DOSAGE_FORM' and t.is_active),
      'subtype', (select coalesce(jsonb_agg(jsonb_build_object('term_id', t.id, 'code', t.code, 'label', t.label) order by t.label), '[]'::jsonb) from regulatory.controlled_term t where t.domain_code = 'PRODUCT_SUBTYPE' and t.is_active)));
end $f$;
revoke all on function regulatory.eaushadhi_dossier_terms_state_v1(integer) from public, anon, authenticated;

 ----------------------------------------------------------
create or replace function public.rpc_eaushadhi_preparation_state_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare
  v_user uuid; v_dossier regulatory.product_dossier%rowtype; v_wf regulatory.eaushadhi_product_workflow%rowtype; v_pr bigint; v_cr bigint; v_licensed boolean;
  v_lines jsonb; v_app regulatory.formulation_version%rowtype; v_draft bigint; v_name text; v_conflict boolean; v_edit_state text; v_mod boolean;
begin
  v_user := public.rpc_eaushadhi_require_permission(false);
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product id must be a positive integer'; end if;
  select d.* into v_dossier from regulatory.product_dossier d where d.product_id = p_product_id;
  select w.* into v_wf from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id;
  select r.row_version into v_pr from regulatory.eaushadhi_product_review r where r.product_id = p_product_id;
  select c.row_version into v_cr from regulatory.eaushadhi_product_classification_review c where c.product_id = p_product_id;
  select s.licensed, s.identity_conflict into v_licensed, v_conflict from regulatory.eaushadhi_licensed_scope_state_v1(p_product_id) s;
  select v.product_name into v_name from public.v_product_details v where v.product_id = p_product_id limit 1;
  select coalesce(jsonb_agg(jsonb_build_object(
      'line_id', s.id, 'origin', s.line_origin, 'name', s.raw_ingredient_name, 'scientific_name', s.raw_scientific_name, 'part_used', s.raw_part_used,
      'quantity_text', s.raw_quantity_text, 'quantity_value', s.raw_quantity_value, 'unit', s.raw_unit_text, 'reference', s.raw_reference_text,
      'review_status', lr.review_status, 'row_version', lr.row_version,
      'ingredient_identity_id', res.ingredient_identity_id, 'ingredient_name', ii.canonical_name, 'resolution_status', res.resolution_status,
      'options_complete', (lr.selected_ingredient_type_option_id is not null and lr.selected_ingredient_form_option_id is not null
                           and lr.selected_part_used_option_id is not null and lr.selected_measurement_option_id is not null))
      order by coalesce(s.source_row_no, 2147483647), s.id), '[]'::jsonb)
    into v_lines
    from regulatory.eaushadhi_line_review lr
    join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
    left join regulatory.latest_source_line_resolution res on res.source_composition_line_id = s.id
    left join regulatory.ingredient_identity ii on ii.id = res.ingredient_identity_id
   where lr.product_id = p_product_id;
  v_edit_state := regulatory.eaushadhi_composition_edit_state_v1(p_product_id);
  v_mod := regulatory.eaushadhi_module_can_edit_v1(v_user);
  select f.* into v_app from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null;
  select f.id into v_draft from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT' and f.authority_type = 'WORKING_DRAFT';
  return jsonb_build_object(
    'product_id', p_product_id, 'product_name', v_name, 'licensed', v_licensed, 'identity_conflict', coalesce(v_conflict, false),
    'scope_decision', v_dossier.scope_decision, 'dossier_exists', v_dossier.product_id is not null, 'dossier_row_version', coalesce(v_dossier.row_version, 0),
    'working_rows_exist', v_wf.product_id is not null,
    'workflow', jsonb_build_object('row_version', coalesce(v_wf.row_version, 0), 'review_status', coalesce(v_wf.review_status, 'PENDING'), 'entry_status', coalesce(v_wf.entry_status, 'NOT_STARTED')),
    'product_review_row_version', coalesce(v_pr, 0), 'classification_review_row_version', coalesce(v_cr, 0),
    'details', regulatory.eaushadhi_dossier_terms_state_v1(p_product_id),
    'composition', jsonb_build_object('line_count', jsonb_array_length(v_lines), 'lines', v_lines),
    'revision', jsonb_build_object('approved_version_id', v_app.id, 'approved_version_no', v_app.version_no, 'open', v_draft is not null, 'draft_version_id', v_draft,
                                   'edit_allowed', v_edit_state is null, 'edit_blocked_reason', v_edit_state),
    'responsibility_enforced', regulatory.eaushadhi_responsibility_enforced_v1(),
    'can', jsonb_build_object(
      'edit_product_details', v_mod and regulatory.eaushadhi_responsibility_allows_v1(v_user, 'PRODUCT_DETAILS_EDITOR'),
      'edit_composition', v_mod and regulatory.eaushadhi_responsibility_allows_v1(v_user, 'COMPOSITION_EDITOR'),
      'edit_documents', v_mod and regulatory.eaushadhi_responsibility_allows_v1(v_user, 'DOCUMENT_EDITOR'),
      'edit_qc', v_mod and regulatory.eaushadhi_responsibility_allows_v1(v_user, 'QC_EDITOR'),
      'edit_terminology', v_mod and regulatory.eaushadhi_responsibility_allows_v1(v_user, 'TERMINOLOGY_EDITOR'),
      'approve', regulatory.eaushadhi_has_role_v1(v_user, 'APPROVER')));
end $f$;

-- 8. SERVER-SIDE BACKFILL (service role only; no employee-facing workflow, no scheduler) --------------------------------------------------
create or replace function regulatory.eaushadhi_backfill_composition_v1(p_product_id integer, p_lines jsonb, p_provenance jsonb, p_reason text, p_dry_run boolean, p_actor uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare
  v_wf regulatory.eaushadhi_product_workflow%rowtype; v_has_wf boolean := false; v_item jsonb; v_idx integer := 0; v_key text; v_name text; v_sci text; v_part text;
  v_qtext text; v_qval numeric; v_unit text; v_ref text; v_rowno integer; v_report jsonb := '[]'::jsonb; v_seen text[] := array[]::text[];
  v_inserted integer := 0; v_identical integer := 0; v_conflict integer := 0; v_ambiguous integer := 0; v_protected integer := 0; v_removed integer := 0;
  v_import_id bigint; v_hash text; v_m regulatory.source_composition_line%rowtype; v_cnt integer; v_outcome text; v_detail jsonb; v_prot text; v_new_id bigint;
  v_system text; v_file text; v_sig text; v_seen_full text[] := array[]::text[]; v_dup integer; v_sheet text; v_ext text; v_sha text; v_type text; v_prepared boolean := false; v_approved boolean; v_revision boolean; v_audit bigint;
begin
  if p_actor is null or p_product_id is null or p_product_id <= 0 or p_dry_run is null then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: actor, product and dry-run flag are required'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 500 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: p_lines must be an array of 1 to 500 lines'; end if;
  if p_provenance is null or jsonb_typeof(p_provenance) <> 'object' or nullif(btrim(p_provenance->>'source_system'), '') is null or nullif(btrim(p_provenance->>'file_name'), '') is null then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: provenance needs source_system and file_name'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a reason of at least 10 characters is required'; end if;
  v_system := btrim(p_provenance->>'source_system'); v_file := btrim(p_provenance->>'file_name');
  v_sheet := nullif(btrim(coalesce(p_provenance->>'sheet_name', '')), ''); v_ext := nullif(btrim(coalesce(p_provenance->>'external_file_id', '')), '');
  v_sha := nullif(btrim(coalesce(p_provenance->>'content_sha256', '')), '');
  v_type := coalesce(nullif(btrim(p_provenance->>'source_type'), ''), 'OTHER');
  if v_type not in ('PROD_ING_INDIVIDUAL','MEDICINE_14_COLUMN','CLASSICAL_REFERENCE','PORTAL_CAPTURE','OPERATIONAL_BOM','OTHER') then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: unknown source_type'; end if;
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  v_hash := md5(p_product_id::text || ':' || p_lines::text);
  perform pg_advisory_xact_lock(hashtextextended('eaushadhi:backfill:' || p_product_id::text, 0));
  select * into v_wf from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  v_has_wf := found;
  v_approved := exists (select 1 from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null);
  v_revision := exists (select 1 from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT' and f.authority_type = 'WORKING_DRAFT');
  v_prot := case when v_has_wf and v_wf.review_status = 'VERIFIED' then 'PRODUCT_VERIFIED'
                 when v_has_wf and v_wf.entry_status <> 'NOT_STARTED' then 'PORTAL_ENTRY_STARTED'
                 when v_approved and not v_revision then 'FORMULATION_APPROVED' end;

  for v_item in select value from jsonb_array_elements(p_lines) loop
    v_idx := v_idx + 1; v_outcome := null; v_detail := '{}'::jsonb;
    v_name := nullif(btrim(coalesce(v_item->>'ingredient_name', '')), ''); v_sci := nullif(btrim(coalesce(v_item->>'scientific_name', '')), '');
    v_part := nullif(btrim(coalesce(v_item->>'part_used', '')), ''); v_qtext := nullif(btrim(coalesce(v_item->>'quantity_text', '')), '');
    v_unit := nullif(btrim(coalesce(v_item->>'unit_text', '')), ''); v_ref := nullif(btrim(coalesce(v_item->>'reference_text', '')), '');
    begin v_qval := nullif(btrim(coalesce(v_item->>'quantity_value', '')), '')::numeric; exception when others then v_qval := null; v_outcome := 'AMBIGUOUS'; v_detail := jsonb_build_object('why', 'INVALID_QUANTITY'); end;
    begin v_rowno := nullif(btrim(coalesce(v_item->>'source_row_no', '')), '')::integer; exception when others then v_rowno := null; end;
    v_key := regulatory.eaushadhi_line_key_v1(v_name, v_sci, v_part);
    v_sig := regulatory.eaushadhi_line_signature_v1(v_qtext, v_qval, v_unit, v_ref);
    if v_outcome is null and v_name is null then v_outcome := 'AMBIGUOUS'; v_detail := jsonb_build_object('why', 'MISSING_NAME'); end if;
    if v_outcome is null and v_qval is not null and v_qval < 0 then v_outcome := 'AMBIGUOUS'; v_detail := jsonb_build_object('why', 'NEGATIVE_QUANTITY'); end if;
    if v_outcome is null and v_key = any (v_seen) then
      v_outcome := 'AMBIGUOUS';
      v_detail := jsonb_build_object('why', case when (v_key || '#' || v_sig) = any (v_seen_full) then 'DUPLICATE_IN_INPUT' else 'SAME_INGREDIENT_DIFFERENT_DETAILS_IN_INPUT' end);
    end if;
    v_seen := array_append(v_seen, v_key); v_seen_full := array_append(v_seen_full, v_key || '#' || v_sig);
    if v_outcome is null and v_prot is not null then v_outcome := 'PROTECTED'; v_detail := jsonb_build_object('why', v_prot); end if;
    if v_outcome is null then
      select count(*), count(*) filter (where regulatory.eaushadhi_line_signature_v1(s.raw_quantity_text, s.raw_quantity_value, s.raw_unit_text, s.raw_reference_text) = v_sig)
        into v_cnt, v_dup
        from regulatory.eaushadhi_line_review lr join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
       where lr.product_id = p_product_id and regulatory.eaushadhi_line_key_v1(s.raw_ingredient_name, s.raw_scientific_name, s.raw_part_used) = v_key;
      if v_dup > 0 then
        select s.* into v_m from regulatory.eaushadhi_line_review lr join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
         where lr.product_id = p_product_id and regulatory.eaushadhi_line_key_v1(s.raw_ingredient_name, s.raw_scientific_name, s.raw_part_used) = v_key
           and regulatory.eaushadhi_line_signature_v1(s.raw_quantity_text, s.raw_quantity_value, s.raw_unit_text, s.raw_reference_text) = v_sig order by s.id limit 1;
        v_outcome := 'IDENTICAL'; v_detail := jsonb_build_object('line_id', v_m.id, 'origin', v_m.line_origin);
      elsif v_cnt > 1 then v_outcome := 'AMBIGUOUS'; v_detail := jsonb_build_object('why', 'MULTIPLE_EXISTING_MATCHES');
      elsif v_cnt = 1 then
        select s.* into v_m from regulatory.eaushadhi_line_review lr join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
         where lr.product_id = p_product_id and regulatory.eaushadhi_line_key_v1(s.raw_ingredient_name, s.raw_scientific_name, s.raw_part_used) = v_key;
        v_outcome := 'CONFLICT';
        v_detail := jsonb_build_object('line_id', v_m.id, 'origin', v_m.line_origin,
          'existing', jsonb_build_object('quantity_text', v_m.raw_quantity_text, 'quantity_value', v_m.raw_quantity_value, 'unit', v_m.raw_unit_text, 'reference', v_m.raw_reference_text),
          'incoming', jsonb_build_object('quantity_text', v_qtext, 'quantity_value', v_qval, 'unit', v_unit, 'reference', v_ref));
      elsif exists (select 1 from regulatory.source_composition_line s where s.matched_product_id = p_product_id and s.match_status = 'REJECTED'
                     and regulatory.eaushadhi_line_key_v1(s.raw_ingredient_name, s.raw_scientific_name, s.raw_part_used) = v_key
                     and not exists (select 1 from regulatory.eaushadhi_line_review lr where lr.source_composition_line_id = s.id)) then
        v_outcome := 'SKIPPED_REMOVED'; v_detail := jsonb_build_object('why', 'A line with this identity was deliberately removed from the working composition');
      elsif exists (select 1 from regulatory.eaushadhi_line_review lr join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
                     where lr.product_id = p_product_id and lower(btrim(s.raw_ingredient_name)) = lower(v_name)) then
        v_outcome := 'AMBIGUOUS'; v_detail := jsonb_build_object('why', 'SAME_NAME_DIFFERENT_SCIENTIFIC_NAME_OR_PART');
      else
        v_outcome := 'INSERTED';
        if not p_dry_run then
          if not v_prepared then
            perform regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, p_actor);
            select * into v_wf from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update; v_has_wf := true;
            if v_ext is not null and v_sha is not null then
              select i.id into v_import_id from regulatory.source_import i where i.source_system = v_system and i.external_file_id = v_ext and coalesce(i.sheet_name, '') = coalesce(v_sheet, '') and i.content_sha256 = v_sha;
            else
              select i.id into v_import_id from regulatory.source_import i where i.source_system = v_system and i.file_name = v_file and coalesce(i.sheet_name, '') = coalesce(v_sheet, '') and i.metadata_json->>'backfill_payload_md5' = v_hash;
            end if;
            if v_import_id is null then
              insert into regulatory.source_import(source_type, source_system, external_file_id, file_name, sheet_name, content_sha256, imported_by, import_status, metadata_json, notes)
              values (v_type, v_system, v_ext, v_file, v_sheet, v_sha, p_actor, 'VALIDATED',
                      jsonb_build_object('backfill', true, 'backfill_payload_md5', v_hash, 'backfill_product_id', p_product_id), 'Backend backfill: ' || btrim(p_reason))
              returning id into v_import_id;
            end if;
            v_prepared := true;
          end if;
          -- a line without an explicit sheet row number gets the next free number in this product's range of the import
          if v_rowno is null then
            select coalesce(max(x.source_row_no), p_product_id * 10000) + 1 into v_rowno from regulatory.source_composition_line x
             where x.source_import_id = v_import_id and x.source_row_no between p_product_id * 10000 and p_product_id * 10000 + 9999;
          end if;
          if exists (select 1 from regulatory.source_composition_line x where x.source_import_id = v_import_id and x.source_row_no = v_rowno) then
            v_outcome := 'AMBIGUOUS'; v_detail := jsonb_build_object('why', 'SOURCE_ROW_ALREADY_USED_BY_ANOTHER_LINE');
          else
          insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, line_origin,
              raw_ingredient_name, raw_scientific_name, raw_part_used, raw_reference_text, raw_quantity_text, raw_quantity_value, raw_unit_text, created_by)
          values (v_import_id, v_rowno, coalesce((select nullif(btrim(v.product_name), '') from public.v_product_details v where v.product_id = p_product_id limit 1), 'Product ' || p_product_id),
              p_product_id, 'AUTO_MATCHED', 'BACKFILL', v_name, v_sci, v_part, v_ref, v_qtext, v_qval, v_unit, p_actor) returning id into v_new_id;
          insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, created_by, suggestion_basis)
          values (v_new_id, p_product_id, p_actor, jsonb_build_object('origin', 'BACKFILL', 'source_import_id', v_import_id));
          v_detail := jsonb_build_object('line_id', v_new_id);
          end if;
        end if;
      end if;
    end if;
    if v_outcome = 'INSERTED' then v_inserted := v_inserted + 1; elsif v_outcome = 'IDENTICAL' then v_identical := v_identical + 1;
    elsif v_outcome = 'CONFLICT' then v_conflict := v_conflict + 1; elsif v_outcome = 'AMBIGUOUS' then v_ambiguous := v_ambiguous + 1;
    elsif v_outcome = 'PROTECTED' then v_protected := v_protected + 1; elsif v_outcome = 'SKIPPED_REMOVED' then v_removed := v_removed + 1; end if;
    v_report := v_report || jsonb_build_array(jsonb_build_object('index', v_idx, 'ingredient_name', v_name, 'outcome', v_outcome) || v_detail);
  end loop;

  if not p_dry_run and v_inserted > 0 then
    perform regulatory.eaushadhi_composition_touch_workflow_v1(p_product_id, p_actor, '[BACKFILL] ' || v_inserted || ' line(s) added, pending verification: ' || btrim(p_reason));
  end if;
  if not p_dry_run then
    insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id, application_name)
    values ('public', 'eaushadhi_backfill_composition', p_product_id::text || ':' || v_hash, 'INSERT',
            jsonb_build_object('event', 'BACKFILL_COMPOSITION', 'product_id', p_product_id, 'provenance', p_provenance, 'reason', btrim(p_reason), 'import_id', v_import_id,
              'inserted', v_inserted, 'identical', v_identical, 'conflicts', v_conflict, 'ambiguous', v_ambiguous, 'protected', v_protected, 'skipped_removed', v_removed),
            p_actor, current_setting('application_name', true)) returning id into v_audit;
  end if;
  return jsonb_build_object('product_id', p_product_id, 'dry_run', p_dry_run, 'protected_reason', v_prot, 'import_id', v_import_id, 'audit_event_id', v_audit,
    'counts', jsonb_build_object('inserted', v_inserted, 'identical', v_identical, 'conflicts', v_conflict, 'ambiguous', v_ambiguous, 'protected', v_protected, 'skipped_removed', v_removed),
    'lines', v_report);
end $f$;

-- Product Details backfill: the value that counts is the employee's working draft (eaushadhi_product_review), else the dossier value. It fills only fields that are
-- empty in BOTH, writes composition title / diseases text into the DRAFT (the dossier is committed only by the Product Details verification, exactly like a manual
-- save), bumps the draft's row version so a form opened before the backfill is refused as stale, and reports a different non-empty value as a CONFLICT.
create or replace function regulatory.eaushadhi_backfill_product_details_v1(p_product_id integer, p_details jsonb, p_provenance jsonb, p_reason text, p_dry_run boolean, p_actor uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare
  v_d regulatory.product_dossier%rowtype; v_pr regulatory.eaushadhi_product_review%rowtype; v_f text; v_in text; v_cur text; v_src text; v_report jsonb := '[]'::jsonb; v_outcome text;
  v_filled integer := 0; v_identical integer := 0; v_conflict integer := 0; v_protected integer := 0; v_prot text; v_sets text[] := array[]::text[]; v_audit bigint;
begin
  if p_actor is null or p_product_id is null or p_product_id <= 0 or p_dry_run is null or p_details is null or jsonb_typeof(p_details) <> 'object' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: actor, product, details object and dry-run flag are required'; end if;
  if p_provenance is null or jsonb_typeof(p_provenance) <> 'object' or nullif(btrim(p_provenance->>'source_system'), '') is null or length(btrim(coalesce(p_reason, ''))) < 10 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: provenance (source_system) and a reason of at least 10 characters are required'; end if;
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  select * into v_pr from regulatory.eaushadhi_product_review r where r.product_id = p_product_id for update;
  v_prot := case when found and v_pr.review_status = 'VERIFIED' then 'PRODUCT_DETAILS_VERIFIED'
                 when exists (select 1 from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id and w.entry_status <> 'NOT_STARTED') then 'PORTAL_ENTRY_STARTED' end;
  select * into v_d from regulatory.product_dossier d where d.product_id = p_product_id for update;   -- same row locks the manual saves take; the decision below is made on locked data
  foreach v_f in array array['composition_title', 'diseases_conditions_text', 'remarks'] loop
    if not (p_details ? v_f) then continue; end if;
    v_in := nullif(btrim(coalesce(p_details->>v_f, '')), '');
    if v_in is null then continue; end if;
    -- the working value: the employee's draft first, then the dossier (remarks has no draft: the manual save writes it straight to the dossier)
    v_cur := case v_f when 'composition_title' then nullif(btrim(coalesce(v_pr.selected_composition_title, '')), '')
                      when 'diseases_conditions_text' then nullif(btrim(coalesce(v_pr.selected_diseases_conditions_text, '')), '') end;
    v_src := case when v_cur is not null then 'DRAFT' end;
    if v_cur is null then
      v_cur := nullif(btrim(coalesce(case v_f when 'composition_title' then v_d.composition_title when 'diseases_conditions_text' then v_d.diseases_conditions_text else v_d.remarks end, '')), '');
      v_src := case when v_cur is not null then 'DOSSIER' end;
    end if;
    if v_prot is not null then v_outcome := 'PROTECTED'; v_protected := v_protected + 1;
    elsif v_cur is null then v_outcome := 'FILLED'; v_filled := v_filled + 1; v_sets := array_append(v_sets, v_f);
    elsif lower(v_cur) = lower(v_in) then v_outcome := 'IDENTICAL'; v_identical := v_identical + 1;
    else v_outcome := 'CONFLICT'; v_conflict := v_conflict + 1; end if;
    v_report := v_report || jsonb_build_array(jsonb_build_object('field', v_f, 'outcome', v_outcome, 'why', case when v_outcome = 'PROTECTED' then v_prot end,
                  'existing_source', v_src, 'existing', case when v_outcome = 'CONFLICT' then v_cur end, 'incoming', case when v_outcome = 'CONFLICT' then v_in end));
  end loop;
  if not p_dry_run and cardinality(v_sets) > 0 then
    perform regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, p_actor);
    if 'composition_title' = any (v_sets) or 'diseases_conditions_text' = any (v_sets) then
      update regulatory.eaushadhi_product_review r set
        selected_composition_title = case when 'composition_title' = any (v_sets) and nullif(btrim(coalesce(r.selected_composition_title, '')), '') is null then btrim(p_details->>'composition_title') else r.selected_composition_title end,
        selected_diseases_conditions_text = case when 'diseases_conditions_text' = any (v_sets) and nullif(btrim(coalesce(r.selected_diseases_conditions_text, '')), '') is null then btrim(p_details->>'diseases_conditions_text') else r.selected_diseases_conditions_text end,
        review_status = case when r.review_status = 'PENDING' then 'IN_REVIEW' else r.review_status end,
        row_version = r.row_version + 1, updated_at = now(), updated_by = p_actor
       where r.product_id = p_product_id;
    end if;
    if 'remarks' = any (v_sets) then
      update regulatory.product_dossier d set
        remarks = case when nullif(btrim(coalesce(d.remarks, '')), '') is null then btrim(p_details->>'remarks') else d.remarks end,
        row_version = d.row_version + 1, updated_by = p_actor
       where d.product_id = p_product_id;
    end if;
  end if;
  if not p_dry_run then
    insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id, application_name)
    values ('public', 'eaushadhi_backfill_product_details', p_product_id::text, 'INSERT',
            jsonb_build_object('event', 'BACKFILL_PRODUCT_DETAILS', 'product_id', p_product_id, 'provenance', p_provenance, 'reason', btrim(p_reason),
              'filled', v_filled, 'identical', v_identical, 'conflicts', v_conflict, 'protected', v_protected), p_actor, current_setting('application_name', true)) returning id into v_audit;
  end if;
  return jsonb_build_object('product_id', p_product_id, 'dry_run', p_dry_run, 'audit_event_id', v_audit,
    'counts', jsonb_build_object('filled', v_filled, 'identical', v_identical, 'conflicts', v_conflict, 'protected', v_protected), 'fields', v_report);
end $f$;
revoke all on function regulatory.eaushadhi_backfill_composition_v1(integer, jsonb, jsonb, text, boolean, uuid) from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_backfill_product_details_v1(integer, jsonb, jsonb, text, boolean, uuid) from public, anon, authenticated;
grant execute on function regulatory.eaushadhi_backfill_composition_v1(integer, jsonb, jsonb, text, boolean, uuid) to service_role;
grant execute on function regulatory.eaushadhi_backfill_product_details_v1(integer, jsonb, jsonb, text, boolean, uuid) to service_role;

-- 9. LEGACY BULK PREPARE (kept for deployed clients; no longer source-gated, no longer seeds lines from imports) ------------------------
create or replace function public.rpc_eaushadhi_prepare_stage_rows_v1(p_product_ids integer[], p_reason text, p_idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare
  v_actor uuid; v_ids integer[]; v_replay jsonb; v_eligible integer[] := array[]::integer[]; v_skipped jsonb := '[]'::jsonb; v_id integer; v_msg text;
  v_wf int := 0; v_pr int := 0; v_cr int := 0; v_d jsonb; v_preserved int; v_resp jsonb; v_audit bigint;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'ADMINISTRATOR');
  if p_product_ids is null or cardinality(p_product_ids) = 0 or cardinality(p_product_ids) > 500 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: p_product_ids must hold 1 to 500 product ids'; end if;
  if exists (select 1 from unnest(p_product_ids) x where x is null or x <= 0) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product ids must be positive integers'; end if;
  if p_reason is null or length(btrim(p_reason)) < 10 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a reason of at least 10 characters is required'; end if;
  if p_idempotency_key is null then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: p_idempotency_key is required'; end if;
  v_ids := array(select distinct x from unnest(p_product_ids) x order by x);
  perform pg_advisory_xact_lock(hashtextextended('eaushadhi:prepare_stage_rows:' || p_idempotency_key::text, 0));
  select a.new_data into v_replay from regulatory.audit_event a
   where a.entity_schema = 'public' and a.entity_table = 'eaushadhi_prepare_stage_rows' and a.entity_key = p_idempotency_key::text order by a.id limit 1;
  if v_replay is not null then
    if (v_replay->>'actor_user_id')::uuid is distinct from v_actor or v_replay->'requested_product_ids' is distinct from to_jsonb(v_ids) then
      raise exception using errcode = '22023', message = 'INVALID_INPUT: idempotency key was already used with a different request'; end if;
    return v_replay || jsonb_build_object('replayed', true);
  end if;
  select count(*) into v_preserved from (
    select 1 from regulatory.eaushadhi_product_review where product_id = any (v_ids) and review_status = 'VERIFIED'
    union all select 1 from regulatory.eaushadhi_product_classification_review where product_id = any (v_ids) and review_status = 'VERIFIED'
    union all select 1 from regulatory.eaushadhi_line_review where product_id = any (v_ids) and review_status = 'VERIFIED') q;
  foreach v_id in array v_ids loop
    begin
      v_d := regulatory.eaushadhi_ensure_working_rows_detail_v1(v_id, v_actor);
      v_wf := v_wf + (v_d->>'workflow')::int; v_pr := v_pr + (v_d->>'product_review')::int; v_cr := v_cr + (v_d->>'classification_review')::int;
      v_eligible := array_append(v_eligible, v_id);
    exception when sqlstate '55000' or sqlstate 'P0002' or sqlstate '22023' then
      get stacked diagnostics v_msg = message_text;
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('product_id', v_id, 'reason',
        case when not exists (select 1 from public.products p where p.id = v_id) then 'PRODUCT_NOT_FOUND'
             when v_msg like '%identity conflict%' then 'IDENTITY_CONFLICT' else 'NOT_IN_SCOPE' end));
    end;
  end loop;
  v_resp := jsonb_build_object(
    'success', true, 'product_id', null, 'stage', 'PREPARATION', 'resulting_row_version', null,
    'validation_result', jsonb_build_object('valid', true), 'blockers', '[]'::jsonb,
    'resulting_status', case when cardinality(v_eligible) = 0 then 'NOTHING_TO_PREPARE' else 'PREPARED' end,
    'actor_user_id', v_actor, 'reason', btrim(p_reason), 'idempotency_key', p_idempotency_key,
    'requested_product_ids', to_jsonb(v_ids), 'eligible_product_ids', to_jsonb(v_eligible), 'skipped', v_skipped,
    'created', jsonb_build_object('workflow', v_wf, 'product_review', v_pr, 'classification_review', v_cr, 'line_review', 0),
    'preserved_verified_rows', v_preserved, 'replayed', false, 'deprecated', true);
  insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id, application_name)
  values ('public', 'eaushadhi_prepare_stage_rows', p_idempotency_key::text, 'INSERT', v_resp || jsonb_build_object('event', 'PREPARE_STAGE_ROWS'), v_actor, current_setting('application_name', true))
  returning id into v_audit;
  return v_resp || jsonb_build_object('audit_event_id', v_audit);
end $f$;

-- Legacy worklist compatibility: a product prepared natively (working rows or manual lines, no sheet link) must not be shown as "No sheet data".
-- Only the has_src expression changes; the function stays in place for the deployed review client until it is retired.
do $$
declare v_def text; v_new text;
begin
  if to_regprocedure('public.rpc_eaushadhi_worklist_v1()') is null then return; end if;
  v_def := pg_get_functiondef('public.rpc_eaushadhi_worklist_v1()'::regprocedure);
  if position('has_src' in v_def) = 0 or position('or w.product_id is not null' in v_def) > 0 then return; end if;
  v_new := pg_temp.ea_rep(v_def, 'coalesce(src.matched,false) or coalesce(scl.n,0)>0 has_src', 'coalesce(src.matched,false) or coalesce(scl.n,0)>0 or w.product_id is not null or coalesce(lr.n,0)>0 has_src', 'worklist_has_src');
  execute v_new;
end $$;

-- 10. READINESS: no import or verified source resolution is needed (same columns, same order) ---------------------------------------------
do $$
declare v_def text;
begin
  v_def := pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass, true);
  if position('COMPOSITION_REVISION_OPEN' in v_def) > 0 then return; end if;
  v_def := pg_temp.ea_rep(v_def, $a$ WITH univ AS (
         SELECT product_dossier.product_id
           FROM regulatory.product_dossier
          WHERE product_dossier.scope_decision = 'IN_SCOPE'::text
        UNION
         SELECT licensed_product_scope.product_id
           FROM regulatory.licensed_product_scope
        ), lic AS (
         SELECT l.product_id,
            count(DISTINCT COALESCE(lower(btrim(l.subcategory_name)), ''::text)) > 1 AS class_conflict,
            count(DISTINCT COALESCE(lower(btrim(l.category_name)), ''::text)) > 1 AS system_conflict,
            min(l.subcategory_name) AS classification,
            min(l.category_name) AS system_of_medicine
           FROM regulatory.licensed_product_scope l
          GROUP BY l.product_id$a$, $a$ WITH univ AS (
         SELECT i.product_id
           FROM regulatory.v_eaushadhi_product_identity_v1 i
        ), lic AS (
         SELECT i.product_id,
            i.class_conflict,
            i.system_conflict,
            i.classification,
            i.system_of_medicine
           FROM regulatory.v_eaushadhi_product_identity_v1 i
          WHERE i.in_licensed_scope$a$, 'identity_univ_lic');
  v_def := pg_temp.ea_rep(v_def, $a$count(*) FILTER (WHERE p.id IS NOT NULL) OVER (PARTITION BY (lower(btrim(p.item)))) AS name_count$a$, $a$idv.name_count AS name_count$a$, 'identity_name_count');
  v_def := pg_temp.ea_rep(v_def, $a$             LEFT JOIN products p ON p.id = u.product_id
        ), dr AS ($a$, $a$             LEFT JOIN products p ON p.id = u.product_id
             LEFT JOIN regulatory.v_eaushadhi_product_identity_v1 idv ON idv.product_id = u.product_id
        ), dr AS ($a$, 'identity_join');
  v_def := pg_temp.ea_rep(v_def, $a$d.product_id IS NOT NULL AND d.scope_decision = 'IN_SCOPE'::text AS in_dossier_scope,$a$, $a$(d.product_id IS NULL OR d.scope_decision = 'IN_SCOPE'::text) AS in_dossier_scope,$a$, 'in_dossier_scope');
  v_def := pg_temp.ea_rep(v_def, $a$        ), srcres AS (
         SELECT DISTINCT source_product_resolution.product_id
           FROM regulatory.source_product_resolution
          WHERE source_product_resolution.resolution_status = 'VERIFIED'::text AND source_product_resolution.product_id IS NOT NULL
        ), scl AS (
         SELECT source_composition_line.matched_product_id AS product_id,
            count(*)::integer AS n
           FROM regulatory.source_composition_line
          WHERE source_composition_line.match_status = 'AUTO_MATCHED'::text AND source_composition_line.matched_product_id IS NOT NULL
          GROUP BY source_composition_line.matched_product_id
$a$, '', 'srcres_scl_cte');
  v_def := pg_temp.ea_rep(v_def, $a$srcres.product_id IS NOT NULL AS has_resolution,$a$, $a$true AS has_resolution,$a$, 'has_resolution');
  v_def := pg_temp.ea_rep(v_def, $a$COALESCE(scl.n, 0) AS src_lines,$a$, $a$0 AS src_lines,$a$, 'src_lines');
  v_def := pg_temp.ea_rep(v_def, $a$             LEFT JOIN srcres ON srcres.product_id = b.product_id
             LEFT JOIN scl ON scl.product_id = b.product_id
$a$, '', 'join_srcres_scl');
  v_def := pg_temp.ea_rep(v_def, $a$GREATEST(s.src_lines, s.l_n) AS cp_required$a$, $a$s.l_n AS cp_required$a$, 'cp_required');
  v_def := pg_temp.ea_rep(v_def, $a$x.l_n > 0 AND x.l_complete = x.l_n AND x.src_lines <= x.l_n AS cp_prepared,$a$, $a$x.l_n > 0 AND x.l_complete = x.l_n AND NOT (EXISTS ( SELECT 1
                   FROM regulatory.formulation_version rv
                  WHERE rv.product_id = x.product_id AND rv.status = 'DRAFT'::text AND rv.authority_type = 'WORKING_DRAFT'::text)) AS cp_prepared,$a$, 'cp_prepared');
  v_def := pg_temp.ea_rep(v_def, $a$WHEN x.l_n = 0 THEN 'NO_SOURCE'::text$a$, $a$WHEN x.l_n = 0 THEN 'NOT_STARTED'::text$a$, 'terminology_no_source');
  v_def := pg_temp.ea_rep(v_def, $a$                    WHEN NOT y.has_resolution AND NOT y.has_review_row THEN 'NO_SOURCE'::text
$a$, '', 'pd_prep_no_source');
  v_def := pg_temp.ea_rep(v_def, $a$                    WHEN y.l_n = 0 AND y.src_lines = 0 THEN 'NO_SOURCE'::text
$a$, '', 'cp_prep_no_source');
  v_def := pg_temp.ea_rep(v_def, $a$WHEN y.q_n = 0 THEN 'NO_SOURCE'::text$a$, $a$WHEN y.q_n = 0 THEN 'NOT_STARTED'::text$a$, 'qc_prep_no_source');
  v_def := pg_temp.ea_rep(v_def, $a$                        UNION ALL
                         SELECT 'MISSING_DATA:SOURCE_RESOLUTION_MISSING'::text
                          WHERE NOT y2.has_resolution AND NOT y2.has_review_row
$a$, '', 'blocker_source_resolution');
  v_def := pg_temp.ea_rep(v_def, $a$                   FROM ( SELECT 'MISSING_DATA:COMPOSITION_SOURCE_MISSING'::text AS b
                          WHERE y2.l_n = 0 AND y2.src_lines = 0
                        UNION ALL
                         SELECT 'MISSING_DATA:COMPOSITION_REVIEW_NOT_SEEDED'::text
                          WHERE y2.l_n = 0 AND y2.src_lines > 0
                        UNION ALL
                         SELECT 'MISSING_DATA:COMPOSITION_LINES_NOT_SEEDED'::text
                          WHERE y2.l_n > 0 AND y2.src_lines > y2.l_n$a$, $a$                    FROM ( SELECT 'MISSING_DATA:COMPOSITION_NOT_ENTERED'::text AS b
                           WHERE y2.l_n = 0
                        UNION ALL
                         SELECT 'PENDING_VERIFICATION:COMPOSITION_REVISION_OPEN'::text
                          WHERE (EXISTS ( SELECT 1
                                   FROM regulatory.formulation_version rv
                                  WHERE rv.product_id = y2.product_id AND rv.status = 'DRAFT'::text AND rv.authority_type = 'WORKING_DRAFT'::text))$a$, 'cp_blockers');
  v_def := pg_temp.ea_rep(v_def, $a$WHEN pd_prep = 'NO_SOURCE'::text AND cp_prep = 'NO_SOURCE'::text AND qc_prep = 'NO_SOURCE'::text AND att_complete = 0 THEN 'NO_SOURCE'::text$a$, $a$WHEN pd_prep = 'NOT_STARTED'::text AND cp_prep = 'NOT_STARTED'::text AND qc_prep = 'NOT_STARTED'::text AND att_complete = 0 THEN 'NOT_STARTED'::text$a$, 'source_status');
  v_def := pg_temp.ea_rep(v_def, $a$'PREPARE_SOURCE_DATA'::text$a$, $a$'ENTER_PRODUCT_INFORMATION'::text$a$, 'next_action');
  execute 'create or replace view regulatory.v_eaushadhi_server_readiness_v1 as ' || rtrim(v_def, E'; \n');
end $$;

-- 11. EXECUTE GRANTS FOR THE NEW CLIENT RPCs (authenticated + service_role only; never anon / PUBLIC) ------------------------------------
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('rpc_eaushadhi_composition_line_save_v1','rpc_eaushadhi_composition_line_remove_v1','rpc_eaushadhi_line_identity_set_v1',
              'rpc_eaushadhi_ingredient_identity_create_v1','rpc_eaushadhi_ingredient_identity_search_v1','rpc_eaushadhi_formulation_revision_open_v1','rpc_eaushadhi_formulation_revision_cancel_v1','rpc_eaushadhi_preparation_state_v1')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
