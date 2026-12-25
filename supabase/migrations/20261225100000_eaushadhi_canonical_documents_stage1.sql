-- E-Aushadhi canonical documents, STAGE 1 (server; additive plus new enforcement). 2026-12-25.
--
-- Authority: owner approval of the canonical-document specification revision 6 (commit b4d8a622,
-- docs/eaushadhi/SERVER_PLAN_CANONICAL_DOCUMENTS_20261224.md) "as the authoritative specification for implementation".
-- This migration implements Stage 1 only (spec section 9). Stage 2 (client switch) and Stage 3 (retirement of the study-keyed
-- stability tables and of the requirement change) are separate releases.
--
-- WHAT THIS CHANGES
--   1  One governed-document mechanism for two canonical document types (APPROVED_PRODUCT_COPY, STABILITY_REPORT):
--      reservation -> upload -> byte verification by the one Edge verifier -> asset registration -> (reports only) binding.
--      The reservation table is generalised by document_kind; table, function and Edge names are not renamed.
--   2  One server constant for the evidence limit (eaushadhi_document_max_bytes_v1 = 2 MiB, PDF only) and one name generator.
--   3  Study identity (immutable, per-product monotonic) and ONE designated portal-entry preparation per product
--      (head + append-only designation log), with database-level product/preparation identity consistency and deletion protection.
--   4  Protocol matrix: the portal N/A protocol is allowed for Classical products only and carries no study fields, no report and no
--      binding; every genuine study protocol (any class) needs a verified report bound to the verified row version.
--   5  Compatibility: the legacy approved-copy registration contract (rpc_eaushadhi_register_approved_product_copy and
--      rpc_eaushadhi_document_upload_contract) is FROZEN with an explicit error until the Stage 2 client ships; no duplicate mechanism is kept.
--      New-pattern report names are refused by deployed clients, which fails closed (the temporary write freeze for new report versions).
--   6  document_asset: registered evidence is immutable except for the one-shot byte verification performed by the verifier.
--
-- WHAT THIS DOES NOT CHANGE
--   No historical migration is edited. No existing row is deleted. Product 262's stability evidence (asset 2, reservation v1, events 1-3,
--   bindings, object) is byte-identical except the one authorised relabel of document_type QC_TEST_REPORT -> STABILITY_REPORT and the new
--   reservation columns' defaults. The approved copy (asset 1) is not rewritten: it receives one reservation row and awaits its first byte
--   verification (the authorised approved-copy verification change). Responsibility enforcement stays as it is. The readiness view, the
--   requirement set and the 132 SHELF_LIFE_SUPPORT_DOCUMENT_MISSING blockers are unchanged (Stage 3). The storage bucket is NOT changed here:
--   its PDF-only / 2 MiB configuration is the separate file docs/eaushadhi/evidence/STORAGE_BUCKET_LIMITS_STAGE1_20261225.sql.
--
-- ROLLBACK BOUNDARY: see docs/eaushadhi/CANONICAL_DOCUMENTS_STAGE1_RECEIPT_20261225.md (pre-data rollback and roll-forward recovery).
-- (no explicit transaction statements: the migration runner applies the file as one transaction, like the earlier e-Aushadhi migrations)

-- 0. PRE-FLIGHT ----------------------------------------------------------------------------------------------------------------
-- Production drift guard: the live bodies about to be replaced must be exactly those audited on 2026-12-25. Skipped in disposable
-- databases (no supabase_migrations schema); strict where the ledger schema exists.
do $pre$
declare
  r record; v_oid oid; v_md5 text; v_n integer;
begin
  if to_regclass('regulatory.eaushadhi_qc_entry_head') is not null then
    raise exception using errcode = '55000', message = 'ALREADY_APPLIED: the canonical-documents Stage 1 migration is already in place';
  end if;
  if exists (select 1 from pg_namespace where nspname = 'supabase_migrations') then
    for r in select * from (values
      ('regulatory','eaushadhi_qc_report_reserve_v1','f602c0ba8ba437f44eec087745597747'),
      ('regulatory','eaushadhi_qc_report_register_v1','2860cb6278d29090e909eae4cf51eac0'),
      ('regulatory','eaushadhi_qc_preparation_verify_v2','516629d2fb4c31187d3e72d671c37f5e'),
      ('regulatory','eaushadhi_qc_evidence_recheck_v1','c7d42e1e405c39c6053d1b5d9c1abdf7'),
      ('regulatory','eaushadhi_qc_readiness_v1','007278e660b437958e5ec3ba5a4b880e'),
      ('regulatory','eaushadhi_qc_preparation_reopen_v1','1e768b2c1f1057af9cf6530919fbe061'),
      ('regulatory','eaushadhi_qc_preparation_save_v1','9f189656ed938d2eedb46e4c309a6f22'),
      ('regulatory','eaushadhi_qc_report_record_byte_check_v1','0fc43a18a16a65fda8da14b005605e6b'),
      ('regulatory','eaushadhi_qc_prep_projection_v1','8766d1950b9b3a3d2362a4805ec962cc'),
      ('regulatory','eaushadhi_qc_preparation_review_v1','e2b575a4f68f6ca82fd09d22fbeb859d'),
      ('regulatory','eaushadhi_storage_write_allowed_v1','a8aa9024fa012d72558e9b97854b1eff'),
      ('public','eaushadhi_qc_report_path_locked','3cc6ccdd365fb8a3a562cb6e61f5c9eb'),
      ('public','rpc_eaushadhi_document_upload_contract','5bb91bb60e9d344183e725bf6f20d0f0'),
      ('public','rpc_eaushadhi_register_approved_product_copy','6e688d67b0d329e28047734f680a8d4d'),
      ('public','rpc_eaushadhi_qc_report_byte_check_target_v1','b08e613eb22372ca8b7523fe217b5e66'),
      ('public','rpc_eaushadhi_qc_report_reserve_v1','79fbdb2652ce6d80ac44dff2ec0616d2'),
      ('public','rpc_eaushadhi_qc_prep_run_arm_v1','18e9db0abf89fb97bd4a61bde86b291a'),
      ('public','rpc_eaushadhi_worklist_v1','b103621ac673cf65e985190fea021baa')
    ) as t(sch, fn, expected) loop
      select count(*), min(p.oid::text)::oid into v_n, v_oid from pg_proc p where p.proname = r.fn and p.pronamespace = r.sch::regnamespace;
      if v_n <> 1 then raise exception 'canonical-documents drift guard: % function(s) named %.%', v_n, r.sch, r.fn; end if;
      v_md5 := md5(pg_get_functiondef(v_oid));
      if v_md5 <> r.expected then
        raise exception 'canonical-documents drift guard: %.% md5 % differs from the audited production body %', r.sch, r.fn, v_md5, r.expected;
      end if;
    end loop;
    -- the readiness view is guarded by its production definition (the schema qualification of digest depends on the session search_path)
    if md5(replace(pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass), 'extensions.digest(', 'digest(')) <> '32b5b709be580feb9397ade7ceb450fd' then
      raise exception 'canonical-documents drift guard: regulatory.v_eaushadhi_server_readiness_v1 differs from the audited production definition';
    end if;
  end if;
  -- data-shape guards (apply everywhere)
  if exists (select 1 from regulatory.document_asset where document_type not in ('CONSOLIDATED_LICENSE_SCAN','APPROVED_PRODUCT_COPY','QC_TEST_REPORT','PORTAL_UPLOAD_ARTIFACT','OTHER')) then
    raise exception 'canonical-documents pre-flight: unexpected document_type values';
  end if;
  if exists (select 1 from regulatory.eaushadhi_qc_report_reservation where status = 'RESERVED') then
    raise exception 'canonical-documents pre-flight: an outstanding report reservation exists (a flow is mid-way); wait for it to finish';
  end if;
  if exists (select 1 from regulatory.eaushadhi_qc_report_reservation where preparation_id is null) then
    raise exception 'canonical-documents pre-flight: reservation without a preparation already exists';
  end if;
  if exists (select 1 from regulatory.eaushadhi_qc_report_reservation where expected_file_name !~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_QC_TEST_REPORT_V[0-9]+[.]pdf$') then
    raise exception 'canonical-documents pre-flight: reservation name outside the legacy pattern';
  end if;
end $pre$;

-- 1. THE ONE LIMIT AND THE ONE NAME GENERATOR -----------------------------------------------------------------------------------
create or replace function regulatory.eaushadhi_document_max_bytes_v1() returns bigint
language sql immutable parallel safe set search_path to 'pg_temp' as $f$ select 2097152::bigint $f$;
comment on function regulatory.eaushadhi_document_max_bytes_v1() is
  'The single server constant for governed e-Aushadhi evidence: PDF only, at most 2 MiB (2097152 bytes). The bucket configuration mirrors it (separately approved).';

create or replace function regulatory.eaushadhi_document_name_v1(p_kind text, p_product_id integer, p_study_no integer, p_version_no integer)
returns text language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_name text; v_slug text;
begin
  if p_kind is null or p_kind not in ('APPROVED_PRODUCT_COPY','STABILITY_REPORT') or p_product_id is null or p_product_id <= 0
     or p_version_no is null or p_version_no <= 0 or (p_kind = 'STABILITY_REPORT' and (p_study_no is null or p_study_no <= 0)) then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: governed document name needs a kind, product, version and (for a report) a study number';
  end if;
  select coalesce(nullif(btrim(d.portal_product_name), ''), p.item) into v_name
    from regulatory.product_dossier d join public.products p on p.id = d.product_id where d.product_id = p_product_id;
  v_slug := regulatory.eaushadhi_document_filename_slug(v_name);
  if nullif(v_slug, '') is null then v_slug := 'PRODUCT'; end if;
  if v_slug !~ '^[A-Z0-9_]+$' then raise exception using errcode = '23514', message = 'Invalid governed document filename slug'; end if;
  return case p_kind
    when 'APPROVED_PRODUCT_COPY' then format('EAUSHADHI_P%s_%s_APPROVED_PRODUCT_COPY_V%s.pdf', lpad(p_product_id::text, 4, '0'), v_slug, lpad(p_version_no::text, 2, '0'))
    else format('EAUSHADHI_P%s_%s_STABILITY_REPORT_S%s_V%s.pdf', lpad(p_product_id::text, 4, '0'), v_slug, lpad(p_study_no::text, 2, '0'), lpad(p_version_no::text, 2, '0')) end;
end $f$;

create or replace function regulatory.eaushadhi_document_path_v1(p_kind text, p_product_id integer, p_preparation_id uuid, p_file_name text)
returns text language sql immutable set search_path to 'pg_temp' as $f$
  select case p_kind
    when 'APPROVED_PRODUCT_COPY' then format('approved-product-copy/%s/%s', p_product_id, p_file_name)
    when 'STABILITY_REPORT' then format('stability-report/%s/%s/%s', p_product_id, p_preparation_id, p_file_name) end
$f$;

-- 2. DOCUMENT TYPE VOCABULARY (keyed relabel, atomic with the CHECK replacement) ---------------------------------------------------
alter table regulatory.document_asset drop constraint document_asset_type_check;
update regulatory.document_asset set document_type = 'STABILITY_REPORT' where document_type = 'QC_TEST_REPORT';
alter table regulatory.document_asset add constraint document_asset_type_check
  check (document_type = any (array['CONSOLIDATED_LICENSE_SCAN','APPROVED_PRODUCT_COPY','STABILITY_REPORT','PORTAL_UPLOAD_ARTIFACT','OTHER']));

alter table regulatory.eaushadhi_qc_evidence_binding drop constraint eaushadhi_qc_evidence_binding_verified_size_bytes_check;
alter table regulatory.eaushadhi_qc_evidence_binding add constraint eaushadhi_qc_evidence_binding_verified_size_bytes_check
  check (verified_size_bytes > 0 and verified_size_bytes <= regulatory.eaushadhi_document_max_bytes_v1());

-- 3. RESERVATION GENERALISATION ------------------------------------------------------------------------------------------------------
alter table regulatory.eaushadhi_qc_report_reservation
  add column document_kind text not null default 'STABILITY_REPORT',
  add column naming_epoch smallint not null default 1;
alter table regulatory.eaushadhi_qc_report_reservation alter column naming_epoch set default 2;
alter table regulatory.eaushadhi_qc_report_reservation alter column preparation_id drop not null;
alter table regulatory.eaushadhi_qc_report_reservation alter column preparation_row_version drop not null;
alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_qc_report_reservation_document_kind_check
  check (document_kind in ('APPROVED_PRODUCT_COPY','STABILITY_REPORT'));
alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_qc_report_reservation_naming_epoch_check
  check (naming_epoch in (1, 2));
alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_qc_report_reservation_kind_shape_check check (
  (document_kind = 'STABILITY_REPORT' and preparation_id is not null and preparation_row_version is not null)
  or (document_kind = 'APPROVED_PRODUCT_COPY' and preparation_id is null and preparation_row_version is null));
alter table regulatory.eaushadhi_qc_report_reservation drop constraint eaushadhi_qc_report_reservation_expected_file_name_check;
alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_qc_report_reservation_expected_file_name_check check (
  (naming_epoch = 1 and document_kind = 'STABILITY_REPORT' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_QC_TEST_REPORT_V[0-9]+[.]pdf$')
  or (naming_epoch = 2 and document_kind = 'STABILITY_REPORT' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_STABILITY_REPORT_S[0-9]{2,}_V[0-9]{2,}[.]pdf$')
  or (naming_epoch = 2 and document_kind = 'APPROVED_PRODUCT_COPY' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_APPROVED_PRODUCT_COPY_V[0-9]{2,}[.]pdf$'));
create unique index qc_doc_approved_copy_version_uk on regulatory.eaushadhi_qc_report_reservation (product_id, version_no) where document_kind = 'APPROVED_PRODUCT_COPY';

create or replace function regulatory.eaushadhi_qc_report_reservation_epoch_guard() returns trigger
language plpgsql set search_path to 'pg_temp' as $f$
begin
  if new.naming_epoch is distinct from 2 then
    raise exception using errcode = '23514', message = 'NAMING_EPOCH_RETIRED: only the current (epoch 2) governed naming may be reserved';
  end if;
  return new;
end $f$;
create trigger eaushadhi_qc_report_reservation_epoch_guard before insert on regulatory.eaushadhi_qc_report_reservation
  for each row execute function regulatory.eaushadhi_qc_report_reservation_epoch_guard();

-- 4. PREPARATION IDENTITY, STUDY IDENTITY, DESIGNATION ---------------------------------------------------------------------------------
alter table regulatory.eaushadhi_qc_preparation add constraint eaushadhi_qc_preparation_id_product_uk unique (preparation_id, product_id);

create table regulatory.eaushadhi_product_study_counter (
  product_id integer primary key,
  last_study_no integer not null check (last_study_no >= 0),
  updated_at timestamptz not null default now());

create table regulatory.eaushadhi_qc_study_identity (
  preparation_id uuid primary key,
  product_id integer not null,
  study_no integer not null check (study_no > 0),
  allocated_at timestamptz not null default now(),
  allocated_by uuid,
  constraint eaushadhi_qc_study_identity_product_study_uk unique (product_id, study_no),
  constraint eaushadhi_qc_study_identity_prep_product_fk foreign key (preparation_id, product_id)
    references regulatory.eaushadhi_qc_preparation (preparation_id, product_id) on delete restrict);

create table regulatory.eaushadhi_qc_entry_designation_log (
  log_id bigint generated always as identity primary key,
  product_id integer not null,
  designation_seq integer not null check (designation_seq > 0),
  preparation_id uuid not null,
  supersedes_preparation_id uuid,
  reason text not null check (length(btrim(reason)) >= 10 and length(btrim(reason)) <= 2000),
  designated_at timestamptz not null default now(),
  designated_by uuid not null,
  constraint eaushadhi_qc_entry_designation_log_seq_uk unique (product_id, designation_seq),
  constraint eaushadhi_qc_entry_designation_log_prep_product_fk foreign key (preparation_id, product_id)
    references regulatory.eaushadhi_qc_preparation (preparation_id, product_id) on delete restrict,
  constraint eaushadhi_qc_entry_designation_log_supersedes_fk foreign key (supersedes_preparation_id, product_id)
    references regulatory.eaushadhi_qc_preparation (preparation_id, product_id) on delete restrict,
  constraint eaushadhi_qc_entry_designation_log_chain_ck check ((designation_seq = 1) = (supersedes_preparation_id is null)));

create table regulatory.eaushadhi_qc_entry_head (
  product_id integer primary key,
  preparation_id uuid not null unique,
  designation_seq integer not null check (designation_seq > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  constraint eaushadhi_qc_entry_head_prep_product_fk foreign key (preparation_id, product_id)
    references regulatory.eaushadhi_qc_preparation (preparation_id, product_id) on delete restrict,
  constraint eaushadhi_qc_entry_head_log_fk foreign key (product_id, designation_seq)
    references regulatory.eaushadhi_qc_entry_designation_log (product_id, designation_seq) on delete restrict);

-- guards ---------------------------------------------------------------------------------------------------------------------------
create or replace function regulatory.eaushadhi_qc_append_only_guard() returns trigger
language plpgsql set search_path to 'pg_temp' as $f$
begin
  raise exception using errcode = '55000', message = format('APPEND_ONLY: %s is immutable (%s refused)', tg_table_name, tg_op);
end $f$;

create or replace function regulatory.eaushadhi_qc_study_identity_guard() returns trigger
language plpgsql set search_path to 'regulatory', 'pg_temp' as $f$
begin
  if not exists (select 1 from regulatory.eaushadhi_product_study_counter c where c.product_id = new.product_id and c.last_study_no >= new.study_no) then
    raise exception using errcode = '23514', message = 'STUDY_NO_NOT_ALLOCATED: a study number must be allocated from the product counter first';
  end if;
  return new;
end $f$;

create or replace function regulatory.eaushadhi_product_study_counter_guard() returns trigger
language plpgsql set search_path to 'pg_temp' as $f$
begin
  if tg_op = 'DELETE' then raise exception using errcode = '55000', message = 'APPEND_ONLY: the study counter cannot be deleted'; end if;
  if tg_op = 'UPDATE' and (new.product_id <> old.product_id or new.last_study_no < old.last_study_no) then
    raise exception using errcode = '55000', message = 'APPEND_ONLY: the study counter is monotonic'; end if;
  return new;
end $f$;

create or replace function regulatory.eaushadhi_qc_designation_log_guard() returns trigger
language plpgsql set search_path to 'regulatory', 'pg_temp' as $f$
declare v_max integer; v_prev uuid;
begin
  select max(l.designation_seq) into v_max from regulatory.eaushadhi_qc_entry_designation_log l where l.product_id = new.product_id;
  if new.designation_seq <> coalesce(v_max, 0) + 1 then
    raise exception using errcode = '23514', message = 'DESIGNATION_SEQ_CONFLICT: designation numbers are contiguous per product'; end if;
  if v_max is not null then
    select l.preparation_id into v_prev from regulatory.eaushadhi_qc_entry_designation_log l where l.product_id = new.product_id and l.designation_seq = v_max;
    if new.supersedes_preparation_id is distinct from v_prev then
      raise exception using errcode = '23514', message = 'DESIGNATION_CHAIN_BROKEN: a designation supersedes exactly the previous one'; end if;
  end if;
  return new;
end $f$;

create or replace function regulatory.eaushadhi_qc_entry_head_guard() returns trigger
language plpgsql set search_path to 'regulatory', 'pg_temp' as $f$
begin
  if tg_op = 'DELETE' then raise exception using errcode = '55000', message = 'APPEND_ONLY: a designated head cannot be deleted'; end if;
  if tg_op = 'UPDATE' then
    if new.product_id <> old.product_id or new.designation_seq <> old.designation_seq + 1 then
      raise exception using errcode = '23514', message = 'DESIGNATION_SEQ_CONFLICT: the head advances by exactly one designation'; end if;
  end if;
  if not exists (select 1 from regulatory.eaushadhi_qc_entry_designation_log l
                  where l.product_id = new.product_id and l.designation_seq = new.designation_seq and l.preparation_id = new.preparation_id) then
    raise exception using errcode = '23514', message = 'DESIGNATION_NOT_LOGGED: the head must equal the latest designation log entry'; end if;
  return new;
end $f$;

create trigger eaushadhi_qc_study_identity_guard before insert on regulatory.eaushadhi_qc_study_identity
  for each row execute function regulatory.eaushadhi_qc_study_identity_guard();
create trigger eaushadhi_qc_study_identity_append_only before update or delete on regulatory.eaushadhi_qc_study_identity
  for each row execute function regulatory.eaushadhi_qc_append_only_guard();
create trigger eaushadhi_qc_study_identity_no_truncate before truncate on regulatory.eaushadhi_qc_study_identity
  for each statement execute function regulatory.eaushadhi_qc_append_only_guard();
create trigger eaushadhi_product_study_counter_guard before update or delete on regulatory.eaushadhi_product_study_counter
  for each row execute function regulatory.eaushadhi_product_study_counter_guard();
create trigger eaushadhi_product_study_counter_no_truncate before truncate on regulatory.eaushadhi_product_study_counter
  for each statement execute function regulatory.eaushadhi_qc_append_only_guard();
create trigger eaushadhi_qc_designation_log_guard before insert on regulatory.eaushadhi_qc_entry_designation_log
  for each row execute function regulatory.eaushadhi_qc_designation_log_guard();
create trigger eaushadhi_qc_designation_log_append_only before update or delete on regulatory.eaushadhi_qc_entry_designation_log
  for each row execute function regulatory.eaushadhi_qc_append_only_guard();
create trigger eaushadhi_qc_designation_log_no_truncate before truncate on regulatory.eaushadhi_qc_entry_designation_log
  for each statement execute function regulatory.eaushadhi_qc_append_only_guard();
create trigger eaushadhi_qc_entry_head_guard before insert or update or delete on regulatory.eaushadhi_qc_entry_head
  for each row execute function regulatory.eaushadhi_qc_entry_head_guard();
create trigger eaushadhi_qc_entry_head_no_truncate before truncate on regulatory.eaushadhi_qc_entry_head
  for each statement execute function regulatory.eaushadhi_qc_append_only_guard();

-- 4b. THE CONTROLLED TEMPORARY WRITE FREEZE ---------------------------------------------------------------------------------------------------
-- Purpose: from the instant this migration commits until the owner-supervised byte verification of the existing approved copy (the commit point of the
-- rollback boundary), every mutation that could cross the pre-data rollback boundary (a new preparation, a changed designation, a new reservation, a portal run)
-- is refused by the database itself, whatever client sends it. The byte verification (recorder) is the one operation the freeze exists to protect, so it is NOT closed
-- but narrowed: while frozen it records only the migration-backfilled approved copy of Product 262, and only for an approver (see the recorder). Removal condition: lifted once by eaushadhi_canonical_freeze_lift_v1 (one-way, and refused unless the exact Product 262 acceptance asset is positively verified);
-- the table, its three functions and their gate calls are removed in Stage 3. It carries no business truth.
create table regulatory.eaushadhi_canonical_freeze (
  singleton boolean primary key default true check (singleton),
  frozen boolean not null,
  reason text not null,
  frozen_at timestamptz not null default now(),
  lifted_at timestamptz,
  lifted_note text,
  check ((frozen and lifted_at is null and lifted_note is null) or (not frozen and lifted_at is not null and length(btrim(lifted_note)) >= 10))
);
insert into regulatory.eaushadhi_canonical_freeze(frozen, reason)
values (true, 'Stage 1 cutover: new preparations, designation changes, new reservations and portal runs are paused until the existing approved copy is byte-verified');
create or replace function regulatory.eaushadhi_canonical_freeze_guard() returns trigger language plpgsql set search_path to 'pg_temp' as $f$
begin
  if tg_op <> 'UPDATE' or old.frozen is not true or new.frozen is not false then
    raise exception using errcode = '55000', message = 'FREEZE_IMMUTABLE: the freeze can only be lifted once, through eaushadhi_canonical_freeze_lift_v1'; end if;
  return new;
end $f$;
create trigger eaushadhi_canonical_freeze_guard before update or delete on regulatory.eaushadhi_canonical_freeze
  for each row execute function regulatory.eaushadhi_canonical_freeze_guard();
create trigger eaushadhi_canonical_freeze_no_truncate before truncate on regulatory.eaushadhi_canonical_freeze
  for each statement execute function regulatory.eaushadhi_canonical_freeze_guard();

-- the same external-reviewer quarantine, RLS and owner-only privilege profile as every other QC table
do $q$
declare t text;
begin
  foreach t in array array['eaushadhi_product_study_counter','eaushadhi_qc_study_identity','eaushadhi_qc_entry_designation_log','eaushadhi_qc_entry_head','eaushadhi_canonical_freeze'] loop
    execute format('alter table regulatory.%I enable row level security', t);
    execute format('create policy external_reviewer_private_quarantine on regulatory.%I as restrictive to authenticated using (not (select public.app_is_external_reviewer())) with check (not (select public.app_is_external_reviewer()))', t);
    execute format('create trigger external_reviewer_reject_dml before insert or update or delete or truncate on regulatory.%I for each statement execute function public.app_external_reviewer_reject_dml()', t);
    execute format('revoke all on regulatory.%I from public, anon, authenticated, service_role', t);
  end loop;
end $q$;

-- 5. BACKFILL: study identity, designation of every existing preparation (Product 262 -> study 1, designation 1) -------------------------------
insert into regulatory.eaushadhi_product_study_counter (product_id, last_study_no)
select p.product_id, count(*)::integer from regulatory.eaushadhi_qc_preparation p group by p.product_id;

insert into regulatory.eaushadhi_qc_study_identity (preparation_id, product_id, study_no, allocated_by)
select p.preparation_id, p.product_id, (row_number() over (partition by p.product_id order by p.created_at, p.preparation_id))::integer, p.created_by
  from regulatory.eaushadhi_qc_preparation p;

insert into regulatory.eaushadhi_qc_entry_designation_log (product_id, designation_seq, preparation_id, supersedes_preparation_id, reason, designated_by)
select distinct on (p.product_id) p.product_id, 1, p.preparation_id, null,
       'Initial designation of the existing preparation by the canonical-documents migration', p.created_by
  from regulatory.eaushadhi_qc_preparation p
 order by p.product_id, (p.preparation_status = 'VERIFIED') desc, p.verified_at desc nulls last, p.created_at, p.preparation_id;

insert into regulatory.eaushadhi_qc_entry_head (product_id, preparation_id, designation_seq, updated_by)
select l.product_id, l.preparation_id, l.designation_seq, l.designated_by from regulatory.eaushadhi_qc_entry_designation_log l;

-- 6. THE EXISTING APPROVED COPY GETS ITS RESERVATION (it is verified later by the Edge verifier, never rewritten) ----------------------------
insert into regulatory.eaushadhi_qc_report_reservation (document_kind, naming_epoch, preparation_id, preparation_row_version, product_id, version_no,
       expected_bucket, expected_storage_path, expected_file_name, status, document_asset_id, storage_object_id, storage_object_version,
       original_upload_file_name, claimed_sha256, integrity_status, reserved_by, reserved_at, registered_by, registered_at)
select 'APPROVED_PRODUCT_COPY', 2, null, null, pd.product_id,
       (substring(da.original_file_name from '_V([0-9]+)[.]pdf$'))::integer,
       da.storage_bucket, da.storage_path, da.original_file_name, 'REGISTERED', da.id, so.id, so.version,
       da.original_file_name, lower(da.content_sha256), 'UNVERIFIED_BYTES', da.created_by, da.created_at, da.created_by, da.created_at
  from regulatory.document_asset da
  join regulatory.product_document pd on pd.document_asset_id = da.id and pd.document_purpose = 'APPROVED_PRODUCT_COPY'
  join storage.objects so on so.bucket_id = da.storage_bucket and so.name = da.storage_path and so.archived_at is null and coalesce(so.is_delete_marker, false) = false
 where da.document_type = 'APPROVED_PRODUCT_COPY' and da.is_active and da.created_by is not null and da.content_sha256 is not null
   and da.mime_type = 'application/pdf'
   and da.storage_bucket = 'eaushadhi-evidence'
   and da.original_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_APPROVED_PRODUCT_COPY_V[0-9]{2,}[.]pdf$'
   and da.storage_path = 'approved-product-copy/' || pd.product_id || '/' || da.original_file_name
   and not exists (select 1 from regulatory.eaushadhi_qc_report_reservation x where x.document_asset_id = da.id);

insert into regulatory.eaushadhi_qc_report_event (reservation_id, event_type, event_payload, actor)
select r.reservation_id, 'REGISTERED', jsonb_build_object('document_asset_id', r.document_asset_id, 'storage_object_id', r.storage_object_id,
       'storage_object_version', r.storage_object_version, 'integrity_status', 'UNVERIFIED_BYTES', 'source', 'canonical-documents-stage1-backfill'), r.registered_by
  from regulatory.eaushadhi_qc_report_reservation r
 where r.document_kind = 'APPROVED_PRODUCT_COPY'
   and not exists (select 1 from regulatory.eaushadhi_qc_report_event e where e.reservation_id = r.reservation_id);

-- 7. CLASS, PROTOCOL MATRIX, DESIGNATION HELPERS ---------------------------------------------------------------------------------------
-- Lock order used by every writer below (designation, reservation, registration, verification, run arming):
--   product advisory lock (eaushadhi_product_lock_v1)  ->  head row (FOR SHARE; FOR UPDATE for supersession)  ->  preparation  ->  reservation.
-- ONE class derivation. The readiness view derives its classification column from licensed_product_scope by the same rule (a conflicting
-- licensed classification is NULL); this function reads that table directly so the readiness view itself can call the N/A helpers without
-- recursion. Acceptance asserts equality with the view column for every product.
create or replace function regulatory.eaushadhi_class_code_v1(p_classification text) returns text
language sql immutable set search_path to 'pg_temp' as $f$
  select case lower(btrim(coalesce(p_classification, ''))) when 'proprietary' then 'PROPRIETARY' when 'classical' then 'CLASSICAL' end
$f$;

create or replace function regulatory.eaushadhi_product_class_v1(p_product_id integer) returns text
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select case when count(distinct lower(btrim(coalesce(l.subcategory_name, '')))) > 1 then null
              else regulatory.eaushadhi_class_code_v1(min(l.subcategory_name)) end
    from regulatory.licensed_product_scope l where l.product_id = p_product_id
$f$;

create or replace function regulatory.eaushadhi_qc_protocol_code_v1(p_payload jsonb) returns text
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select t.code from regulatory.controlled_term t
   where jsonb_typeof(p_payload) = 'object' and t.domain_code = 'QC_PROTOCOL' and t.is_active
     and t.id = case when (p_payload->>'testing_protocol_term_id') ~ '^[0-9]{1,18}$' then (p_payload->>'testing_protocol_term_id')::bigint end
$f$;

-- the protocol matrix: N/A is a Classical-only protocol with no study fields, no report and no binding; every genuine study protocol
-- (any class) needs a verified report bound to the verified row version.
create or replace function regulatory.eaushadhi_qc_protocol_requirements_v1(p_class text, p_protocol_code text) returns jsonb
language sql immutable set search_path to 'pg_temp' as $f$
  select jsonb_build_object(
    'protocol', p_protocol_code,
    'not_applicable', p_protocol_code = 'NOT_APPLICABLE',
    'report_required', p_protocol_code is not null and p_protocol_code <> 'NOT_APPLICABLE',
    'study_fields_required', p_protocol_code is not null and p_protocol_code <> 'NOT_APPLICABLE',
    'valid', not (p_protocol_code = 'NOT_APPLICABLE' and p_class is distinct from 'CLASSICAL'),
    'reasons', case when p_protocol_code is distinct from 'NOT_APPLICABLE' or p_class = 'CLASSICAL' then '[]'::jsonb
                    when p_class = 'PROPRIETARY' then '["QC_PROTOCOL_NA_NOT_ALLOWED_FOR_PROPRIETARY"]'::jsonb
                    else '["QC_PROTOCOL_CLASS_INVALID"]'::jsonb end)
$f$;

-- the freeze gate, state and one-way lift (section 4b)
create or replace function regulatory.eaushadhi_canonical_freeze_assert_v1(p_what text) returns void
language plpgsql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
begin
  if exists (select 1 from regulatory.eaushadhi_canonical_freeze where frozen) then
    raise exception using errcode = '55000', message = format('CANONICAL_FREEZE_ACTIVE: %s is paused while the document system is being switched over; please try again shortly', p_what); end if;
end $f$;

-- Portal automation does not change any rollback-relevant row, but a new Product Details or Composition run must not START during the switch-over
-- (an unattended or old-client portal workflow would act on a document whose bytes are not yet checked). The freeze therefore also refuses the creation of
-- a worker run row. Running or finished runs are untouched; the deployment checkpoint requires that none is active before the migration. Leaves with the freeze.
create or replace function regulatory.eaushadhi_canonical_freeze_run_guard_v1() returns trigger
language plpgsql security definer set search_path to 'regulatory', 'pg_temp' as $f$
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('starting a portal entry run');
  return new;
end $f$;
revoke all on function regulatory.eaushadhi_canonical_freeze_run_guard_v1() from public, anon, authenticated;
create trigger eaushadhi_canonical_freeze_worker_run_guard before insert on regulatory.eaushadhi_worker_run
  for each row execute function regulatory.eaushadhi_canonical_freeze_run_guard_v1();
create trigger eaushadhi_canonical_freeze_composition_run_guard before insert on regulatory.eaushadhi_composition_run
  for each row execute function regulatory.eaushadhi_canonical_freeze_run_guard_v1();

create or replace function regulatory.eaushadhi_canonical_freeze_state_v1() returns jsonb
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select coalesce((select jsonb_build_object('frozen', f.frozen, 'frozen_at', f.frozen_at, 'lifted_at', f.lifted_at) from regulatory.eaushadhi_canonical_freeze f),
                  jsonb_build_object('frozen', false, 'frozen_at', null, 'lifted_at', null))
$f$;

-- Who may byte-check which reservation RIGHT NOW. The one rule shared by the recorder (enforcement) and the document state (what the client shows), so a screen can never
-- invent its own permission logic. Not frozen: any reservation. Frozen: only the migration-backfilled approved copy of Product 262, and only by an approver.
create or replace function regulatory.eaushadhi_canonical_check_allowed_v1(p_reservation_id uuid, p_actor uuid) returns boolean
language plpgsql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
begin
  if not coalesce((select f.frozen from regulatory.eaushadhi_canonical_freeze f), false) then return true; end if;
  return exists (select 1 from regulatory.eaushadhi_qc_report_reservation r
                  where r.reservation_id = p_reservation_id and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.product_id = 262 and r.preparation_id is null
                    and exists (select 1 from regulatory.eaushadhi_qc_report_event e where e.reservation_id = r.reservation_id and e.event_type = 'REGISTERED'
                                   and e.event_payload->>'source' = 'canonical-documents-stage1-backfill'))
         and coalesce(regulatory.eaushadhi_has_role_v1(p_actor, 'APPROVER'), false);
end $f$;
revoke all on function regulatory.eaushadhi_canonical_check_allowed_v1(uuid, uuid) from public, anon, authenticated;

-- The ONE positive acceptance predicate for the lift: the exact approved copy of Product 262 that this migration backfilled has been byte-verified successfully,
-- and its asset, digest, storage identity and verification evidence all agree. Missing, unchecked, failed (BYTES_MISMATCH), changed or inconsistent => false.
create or replace function regulatory.eaushadhi_canonical_acceptance_verified_v1() returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select (select count(*) from regulatory.eaushadhi_qc_report_reservation r0
           where r0.document_kind = 'APPROVED_PRODUCT_COPY' and r0.product_id = 262 and r0.preparation_id is null
             and exists (select 1 from regulatory.eaushadhi_qc_report_event e0 where e0.reservation_id = r0.reservation_id and e0.event_type = 'REGISTERED'
                            and e0.event_payload->>'source' = 'canonical-documents-stage1-backfill')) = 1
     and exists (
       select 1
         from regulatory.eaushadhi_qc_report_reservation r
         join regulatory.document_asset a on a.id = r.document_asset_id
         join regulatory.product_document pd on pd.document_asset_id = a.id and pd.document_purpose = 'APPROVED_PRODUCT_COPY'
         join storage.objects o on o.id = r.storage_object_id
        where r.document_kind = 'APPROVED_PRODUCT_COPY' and r.product_id = 262 and r.preparation_id is null
          and r.status = 'REGISTERED' and r.integrity_status = 'VERIFIED_BYTES'
          and exists (select 1 from regulatory.eaushadhi_qc_report_event e where e.reservation_id = r.reservation_id and e.event_type = 'REGISTERED'
                         and e.event_payload->>'source' = 'canonical-documents-stage1-backfill')
          and exists (select 1 from regulatory.eaushadhi_qc_report_event e where e.reservation_id = r.reservation_id and e.event_type = 'BYTES_VERIFIED'
                         and e.event_payload->>'computed_sha256' = r.verified_sha256)
          and not exists (select 1 from regulatory.eaushadhi_qc_report_event e where e.reservation_id = r.reservation_id and e.event_type = 'BYTES_MISMATCH')
          and r.verified_sha256 is not null and r.verified_sha256 = r.claimed_sha256 and r.verified_size_bytes is not null
          and a.document_type = 'APPROVED_PRODUCT_COPY' and a.generation_status = 'VERIFIED' and a.is_active
          and a.storage_bucket = r.expected_bucket and a.storage_path = r.expected_storage_path
          and lower(a.content_sha256) = r.verified_sha256
          and (a.file_size_bytes is null or a.file_size_bytes = r.verified_size_bytes)
          and a.metadata_json->>'integrity_status' = 'VERIFIED_BYTES' and a.metadata_json->>'verified_sha256' = r.verified_sha256
          and pd.product_id = 262 and pd.is_current
          and o.bucket_id = r.expected_bucket and o.name = r.expected_storage_path and o.version = r.storage_object_version
          and (o.metadata->>'size')::bigint = r.verified_size_bytes)
$f$;
revoke all on function regulatory.eaushadhi_canonical_acceptance_verified_v1() from public, anon, authenticated;

create or replace function regulatory.eaushadhi_canonical_freeze_lift_v1(p_note text) returns jsonb
language plpgsql security definer set search_path to 'regulatory', 'pg_temp' as $f$
declare f regulatory.eaushadhi_canonical_freeze%rowtype;
begin
  if length(btrim(coalesce(p_note, ''))) < 10 then raise exception using errcode = '22023', message = 'INVALID_INPUT: a lift note of at least 10 characters (the acceptance evidence) is required'; end if;
  select * into f from regulatory.eaushadhi_canonical_freeze where singleton for update;
  if not found or not f.frozen then raise exception using errcode = '55000', message = 'FREEZE_NOT_ACTIVE: there is no active freeze to lift'; end if;
  -- positive acceptance (revision 4): a failed or missing check must never satisfy the lift, so "nothing is waiting" is not enough
  if not regulatory.eaushadhi_canonical_acceptance_verified_v1() then
    raise exception using errcode = '55000', message = 'FREEZE_LIFT_REFUSED: the approved copy of Product 262 has not been successfully verified (missing, unchecked, failed or changed); the owner-supervised acceptance is not complete'; end if;
  if exists (select 1 from regulatory.eaushadhi_qc_report_reservation r where r.document_kind = 'APPROVED_PRODUCT_COPY' and r.status = 'REGISTERED' and r.integrity_status = 'UNVERIFIED_BYTES') then
    raise exception using errcode = '55000', message = 'FREEZE_LIFT_REFUSED: an approved copy still awaits byte verification (the owner-supervised acceptance is not complete)'; end if;
  update regulatory.eaushadhi_canonical_freeze set frozen = false, lifted_at = now(), lifted_note = btrim(p_note) where singleton;
  return regulatory.eaushadhi_canonical_freeze_state_v1();
end $f$;

-- the one N/A determination: a valid N/A is a Classical product whose payload carries the N/A protocol. Used by the preparation RPCs, the
-- readiness view, the worklist and the document state, so no consumer reconstructs it.
create or replace function regulatory.eaushadhi_qc_is_na_v1(p_class_code text, p_payload jsonb) returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select coalesce((r->>'not_applicable')::boolean and (r->>'valid')::boolean, false)
    from (select regulatory.eaushadhi_qc_protocol_requirements_v1(p_class_code, regulatory.eaushadhi_qc_protocol_code_v1(p_payload)) r) x
$f$;

create or replace function regulatory.eaushadhi_qc_na_payload_valid_v1(p_payload jsonb) returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select coalesce((regulatory.eaushadhi_qc_preparation_review_v1(p_payload)->>'source_verified_eligible')::boolean, false)
$f$;

create or replace function regulatory.eaushadhi_qc_protocol_assert_v1(p_product_id integer, p_payload jsonb) returns void
language plpgsql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
declare v_code text; v_req jsonb;
begin
  v_code := regulatory.eaushadhi_qc_protocol_code_v1(p_payload);
  if v_code is distinct from 'NOT_APPLICABLE' then return; end if;
  v_req := regulatory.eaushadhi_qc_protocol_requirements_v1(regulatory.eaushadhi_product_class_v1(p_product_id), v_code);
  if (v_req->>'valid')::boolean is distinct from true then
    raise exception using errcode = '23514', message = (v_req->'reasons'->>0) || ': the portal N/A protocol is allowed for Classical products only';
  end if;
end $f$;

create or replace function regulatory.eaushadhi_qc_allocate_study_no_v1(p_product_id integer) returns integer
language plpgsql security definer set search_path to 'regulatory', 'pg_temp' as $f$
declare v_no integer;   -- the caller holds the product lock
begin
  insert into regulatory.eaushadhi_product_study_counter as c (product_id, last_study_no) values (p_product_id, 1)
  on conflict (product_id) do update set last_study_no = c.last_study_no + 1, updated_at = now()
  returning last_study_no into v_no;
  return v_no;
end $f$;

create or replace function regulatory.eaushadhi_qc_assert_designated_v1(p_product_id integer, p_preparation_id uuid) returns void
language plpgsql security definer set search_path to 'regulatory', 'pg_temp' as $f$
declare h regulatory.eaushadhi_qc_entry_head%rowtype;
begin
  select * into h from regulatory.eaushadhi_qc_entry_head where product_id = p_product_id for share;
  if not found or h.preparation_id is distinct from p_preparation_id then
    raise exception using errcode = '23514', message = 'PREPARATION_NOT_DESIGNATED: only the designated portal-entry preparation of the product may be reserved, registered, verified or armed',
      hint = 'Designate this preparation first (while no portal entry has started).';
  end if;
end $f$;

create or replace function regulatory.eaushadhi_qc_portal_entry_started_v1(p_product_id integer, p_preparation_id uuid) returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select exists (select 1 from regulatory.eaushadhi_qc_prep_run r where r.product_id = p_product_id and r.preparation_id = p_preparation_id
                  and r.run_status not in ('PRE_SAVE_ABORTED', 'SAVE_REJECTED', 'SAVE_NOT_SAVED'))
      or exists (select 1 from regulatory.eaushadhi_qc_stage s where s.product_id = p_product_id and s.stage_status = 'PORTAL_VERIFIED')
$f$;

create or replace function regulatory.eaushadhi_qc_designate_entry_preparation_v1(p_product_id integer, p_preparation_id uuid, p_expected_seq integer, p_reason text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path to 'regulatory', 'pg_temp' as $f$
declare h regulatory.eaushadhi_qc_entry_head%rowtype; v_new integer;
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('changing the designated preparation');
  if p_actor is null or p_product_id is null or p_preparation_id is null or p_expected_seq is null or p_expected_seq < 1
     or length(btrim(coalesce(p_reason, ''))) < 10 or length(btrim(p_reason)) > 2000 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product, preparation, expected designation number and a reason of at least 10 characters are required';
  end if;
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  select * into h from regulatory.eaushadhi_qc_entry_head where product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: the product has no designated preparation'; end if;
  if h.designation_seq <> p_expected_seq then
    raise exception using errcode = '40001', message = format('DESIGNATION_SEQ_CONFLICT: designation is at %s, not %s', h.designation_seq, p_expected_seq); end if;
  perform 1 from regulatory.eaushadhi_qc_preparation p where p.preparation_id = p_preparation_id and p.product_id = p_product_id for share;
  if not found then raise exception using errcode = 'P0002', message = 'QC preparation not found for product'; end if;
  if h.preparation_id = p_preparation_id then raise exception using errcode = '23505', message = 'ALREADY_DESIGNATED: this preparation is already the designated one'; end if;
  if regulatory.eaushadhi_qc_portal_entry_started_v1(p_product_id, h.preparation_id) then
    raise exception using errcode = '55000', message = 'DESIGNATION_LOCKED_BY_PORTAL_ENTRY: a portal entry has started or is verified for the designated preparation'; end if;
  v_new := h.designation_seq + 1;
  insert into regulatory.eaushadhi_qc_entry_designation_log (product_id, designation_seq, preparation_id, supersedes_preparation_id, reason, designated_by)
  values (p_product_id, v_new, p_preparation_id, h.preparation_id, btrim(p_reason), p_actor);
  update regulatory.eaushadhi_qc_entry_head set preparation_id = p_preparation_id, designation_seq = v_new, updated_at = now(), updated_by = p_actor
   where product_id = p_product_id;
  return jsonb_build_object('product_id', p_product_id, 'preparation_id', p_preparation_id, 'supersedes_preparation_id', h.preparation_id, 'designation_seq', v_new);
end $f$;

create or replace function public.rpc_eaushadhi_qc_designate_entry_preparation_v1(p_product_id integer, p_preparation_id uuid, p_expected_designation_seq integer, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'QC_EDITOR');
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  return regulatory.eaushadhi_qc_designate_entry_preparation_v1(p_product_id, p_preparation_id, p_expected_designation_seq, p_reason, v_actor);
end $f$;

-- 8. PREPARATION SAVE (first designation, study identity, N/A class rule, portal-entry lock) ------------------------------------------------
create or replace function regulatory.eaushadhi_qc_preparation_save_v1(p_preparation_id uuid, p_product_id integer, p_source_key text, p_expected_row_version bigint, p_payload jsonb, p_actor uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare v_row regulatory.eaushadhi_qc_preparation%rowtype; v_review jsonb; h regulatory.eaushadhi_qc_entry_head%rowtype; v_study integer;
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('saving a QC preparation');
  if p_actor is null or p_product_id is null or p_product_id<=0 or
     nullif(btrim(p_source_key),'') is null or length(p_source_key)>160 or
     p_payload is null or jsonb_typeof(p_payload)<>'object' then
    raise exception using errcode='22023',message='Invalid QC draft identity, actor or payload';
  end if;
  v_review:=regulatory.eaushadhi_qc_preparation_review_v1(p_payload);
  if exists (select 1 from jsonb_array_elements_text(v_review->'reasons') reason where reason like 'UNSUPPORTED_KEY_%') then
    raise exception using errcode='22023',message='Unsupported QC draft field';
  end if;
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_qc_protocol_assert_v1(p_product_id, p_payload);
  if p_preparation_id is null then
    if p_expected_row_version is distinct from 0 then raise exception using errcode='40001',message='Draft create requires expected version zero'; end if;
    insert into regulatory.eaushadhi_qc_preparation(product_id,source_key,draft_payload,created_by,updated_by)
    values(p_product_id,btrim(p_source_key),p_payload,p_actor,p_actor)
    returning * into v_row;
    v_study := regulatory.eaushadhi_qc_allocate_study_no_v1(p_product_id);
    insert into regulatory.eaushadhi_qc_study_identity(preparation_id, product_id, study_no, allocated_by) values (v_row.preparation_id, p_product_id, v_study, p_actor);
    if not exists (select 1 from regulatory.eaushadhi_qc_entry_head where product_id = p_product_id) then
      insert into regulatory.eaushadhi_qc_entry_designation_log (product_id, designation_seq, preparation_id, supersedes_preparation_id, reason, designated_by)
      values (p_product_id, 1, v_row.preparation_id, null, 'First preparation of the product is designated automatically', p_actor);
      insert into regulatory.eaushadhi_qc_entry_head (product_id, preparation_id, designation_seq, updated_by) values (p_product_id, v_row.preparation_id, 1, p_actor);
    end if;
    insert into regulatory.eaushadhi_qc_preparation_event(preparation_id,event_type,to_row_version,next_payload,actor)
      values(v_row.preparation_id,'DRAFT_CREATED',v_row.row_version,v_row.draft_payload,p_actor);
  else
    select * into h from regulatory.eaushadhi_qc_entry_head where product_id = p_product_id for share;
    select * into v_row from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id for update;
    if not found or v_row.product_id<>p_product_id or v_row.source_key<>btrim(p_source_key) then
      raise exception using errcode='P0002',message='QC draft identity not found';
    end if;
    if v_row.row_version is distinct from p_expected_row_version then
      raise exception using errcode='40001',message='Stale QC draft version';
    end if;
    if h.preparation_id is not distinct from v_row.preparation_id and regulatory.eaushadhi_qc_portal_entry_started_v1(p_product_id, v_row.preparation_id) then
      raise exception using errcode='55000',message='PREPARATION_LOCKED_BY_PORTAL_ENTRY: a portal entry has started or is verified for this preparation';
    end if;
    insert into regulatory.eaushadhi_qc_preparation_event(preparation_id,event_type,from_row_version,to_row_version,previous_payload,next_payload,actor)
      values(v_row.preparation_id,'DRAFT_SAVED',v_row.row_version,v_row.row_version+1,v_row.draft_payload,p_payload,p_actor);
    update regulatory.eaushadhi_qc_preparation
      set draft_payload=p_payload,preparation_status='REVIEW_REQUIRED',row_version=row_version+1,
          verified_payload_hash=null,verified_at=null,verified_by=null,
          updated_at=now(),updated_by=p_actor where preparation_id=p_preparation_id
    returning * into v_row;
  end if;
  return jsonb_build_object('preparation_id',v_row.preparation_id,'row_version',v_row.row_version,
    'preparation_status',v_row.preparation_status,'review',v_review);
end $f$;

-- 9. REVIEW / READINESS / PROJECTION: N/A branches layered over the unchanged study logic ------------------------------------------------
-- The audited production bodies are kept verbatim under *_study_v1; the original names become thin dispatchers.
alter function regulatory.eaushadhi_qc_preparation_review_v1(jsonb) rename to eaushadhi_qc_preparation_review_study_v1;
create or replace function regulatory.eaushadhi_qc_preparation_review_v1(p_payload jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare v_code text; v_reasons text[] := '{}'; v_key text;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then return regulatory.eaushadhi_qc_preparation_review_study_v1(p_payload); end if;
  v_code := regulatory.eaushadhi_qc_protocol_code_v1(p_payload);
  if v_code is distinct from 'NOT_APPLICABLE' then return regulatory.eaushadhi_qc_preparation_review_study_v1(p_payload); end if;
  for v_key in select jsonb_object_keys(p_payload) loop
    if v_key <> 'testing_protocol_term_id' then
      v_reasons := array_append(v_reasons, case when v_key = any(array['other_testing_protocol_text','study_start_date','study_end_date','date_basis','date_evidence_note','shelf_life_months','batches','report_date','report_date_evidence_note','quality_control_mode','source_report_issuer','source_report_approval_no','portal_laboratory_candidate','report_filename','report_sha256','report_evidence_note'])
                                            then 'NA_UNEXPECTED_FIELD_' || v_key else 'UNSUPPORTED_KEY_' || v_key end);
    end if;
  end loop;
  return jsonb_build_object('source_verified_eligible', cardinality(v_reasons) = 0, 'reasons', to_jsonb(v_reasons), 'protocol', 'NOT_APPLICABLE');
end $f$;

alter function regulatory.eaushadhi_qc_readiness_v1(uuid) rename to eaushadhi_qc_readiness_study_v1;
create or replace function regulatory.eaushadhi_qc_readiness_v1(p_preparation_id uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare p regulatory.eaushadhi_qc_preparation%rowtype; v_code text; v_req jsonb; v_reasons text[] := '{}';
begin
  select * into p from regulatory.eaushadhi_qc_preparation where preparation_id = p_preparation_id;
  if not found then return regulatory.eaushadhi_qc_readiness_study_v1(p_preparation_id); end if;
  v_code := regulatory.eaushadhi_qc_protocol_code_v1(p.draft_payload);
  if v_code is distinct from 'NOT_APPLICABLE' then return regulatory.eaushadhi_qc_readiness_study_v1(p_preparation_id); end if;
  -- N/A: maker-checker lifecycle, verified payload hash and row versioning; no report, no binding.
  v_req := regulatory.eaushadhi_qc_protocol_requirements_v1(regulatory.eaushadhi_product_class_v1(p.product_id), v_code);
  select coalesce(array_agg(x), '{}') into v_reasons from jsonb_array_elements_text(v_req->'reasons') x;
  if p.preparation_status <> 'VERIFIED' then v_reasons := array_append(v_reasons, 'NOT_SOURCE_VERIFIED');
  elsif encode(extensions.digest(convert_to(p.draft_payload::text, 'UTF8'), 'sha256'), 'hex') is distinct from p.verified_payload_hash then
    v_reasons := array_append(v_reasons, 'PAYLOAD_DRIFT_SINCE_VERIFY'); end if;
  if not regulatory.eaushadhi_qc_na_payload_valid_v1(p.draft_payload) then
    v_reasons := array_append(v_reasons, 'NA_PAYLOAD_INVALID'); end if;
  return jsonb_build_object('status', case when cardinality(v_reasons) > 0 then 'NOT_READY' else 'READY' end,
    'reasons', to_jsonb(v_reasons), 'flags', '[]'::jsonb, 'preparation_id', p.preparation_id, 'preparation_row_version', p.row_version,
    'protocol', 'NOT_APPLICABLE', 'report_required', false, 'binding_id', null, 'verified_by', p.verified_by, 'verified_at', p.verified_at,
    'evidence_valid', null, 'report_supported_facts', '[]'::jsonb, 'operator_asserted_facts', '[]'::jsonb, 'lab_basis', null,
    'readiness_tuple', encode(extensions.digest(convert_to(jsonb_build_object('p', p.preparation_id, 'rv', p.row_version, 'proto', 'NOT_APPLICABLE', 'vh', p.verified_payload_hash)::text, 'UTF8'), 'sha256'), 'hex'),
    'canonical_promotion', 'BLOCKED_OUT_OF_SCOPE_B4', 'portal_submission', 'NOT_PART_OF_READINESS', 'checked_at', now());
end $f$;

alter function regulatory.eaushadhi_qc_prep_projection_v1(uuid) rename to eaushadhi_qc_prep_projection_study_v1;
create or replace function regulatory.eaushadhi_qc_prep_projection_v1(p_preparation_id uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare p regulatory.eaushadhi_qc_preparation%rowtype; v jsonb;
begin
  v := regulatory.eaushadhi_qc_prep_projection_study_v1(p_preparation_id);
  select * into p from regulatory.eaushadhi_qc_preparation where preparation_id = p_preparation_id;
  if found and regulatory.eaushadhi_qc_protocol_code_v1(p.draft_payload) = 'NOT_APPLICABLE' then
    -- the portal N/A fill carries only the protocol selection: no dates, batches, duration, laboratory or report
    v := jsonb_set(v, '{fill_fields}', jsonb_build_object('typeOfStudy', v->'fill_fields'->>'typeOfStudy'));
  end if;
  return v;
end $f$;

-- 10. REPORT RESERVATION / REGISTRATION (stability reports) ---------------------------------------------------------------------------------
create or replace function regulatory.eaushadhi_qc_report_reserve_v1(p_product_id integer, p_preparation_id uuid, p_expected_row_version bigint, p_actor uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare v_prep regulatory.eaushadhi_qc_preparation%rowtype; v_version integer; v_file text; v_path text; v_study integer; v_new regulatory.eaushadhi_qc_report_reservation%rowtype;
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('reserving a report');
 if p_actor is null or p_preparation_id is null or p_expected_row_version is null then
   raise exception using errcode='22023',message='QC reservation identity required';
 end if;
 if not exists (select 1 from regulatory.eaushadhi_qc_preparation q where q.preparation_id=p_preparation_id and q.product_id is not distinct from p_product_id) then
   raise exception using errcode='P0002',message='QC preparation not found for product';
 end if;
 perform regulatory.eaushadhi_product_lock_v1(p_product_id);
 perform regulatory.eaushadhi_qc_assert_designated_v1(p_product_id, p_preparation_id);
 select * into v_prep from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id for update;
 if v_prep.row_version is distinct from p_expected_row_version then
   raise exception using errcode='40001',message='Stale QC preparation version';
 end if;
 if not exists(select 1 from regulatory.product_dossier where product_id=p_product_id and scope_decision='IN_SCOPE') then
   raise exception using errcode='23514',message='Product is not in scope';
 end if;
 if regulatory.eaushadhi_qc_protocol_code_v1(v_prep.draft_payload) = 'NOT_APPLICABLE' then
   raise exception using errcode='23514',message='QC_REPORT_NOT_APPLICABLE: the N/A protocol takes no report';
 end if;
 select study_no into v_study from regulatory.eaushadhi_qc_study_identity where preparation_id=p_preparation_id;
 if v_study is null then raise exception using errcode='23514',message='STUDY_IDENTITY_MISSING'; end if;
 perform pg_advisory_xact_lock(hashtextextended('eaushadhi:qc-report:'||p_preparation_id::text,0));
 select coalesce(max(version_no),0)+1 into v_version from regulatory.eaushadhi_qc_report_reservation where preparation_id=p_preparation_id;
 v_file := regulatory.eaushadhi_document_name_v1('STABILITY_REPORT', p_product_id, v_study, v_version);
 v_path := regulatory.eaushadhi_document_path_v1('STABILITY_REPORT', p_product_id, p_preparation_id, v_file);
 insert into regulatory.eaushadhi_qc_report_reservation(document_kind,preparation_id,product_id,version_no,preparation_row_version,expected_storage_path,expected_file_name,reserved_by)
 values('STABILITY_REPORT',p_preparation_id,p_product_id,v_version,p_expected_row_version,v_path,v_file,p_actor)
 returning * into v_new;
 insert into regulatory.eaushadhi_qc_report_event(reservation_id,event_type,event_payload,actor)
 values(v_new.reservation_id,'RESERVED',jsonb_build_object('product_id',p_product_id,'version_no',v_version,'path',v_path,'document_kind','STABILITY_REPORT','study_no',v_study),p_actor);
 return jsonb_build_object('reservation_id',v_new.reservation_id,'document_kind','STABILITY_REPORT','product_id',p_product_id,
  'preparation_id',p_preparation_id,'study_no',v_study,'version_no',v_version,'bucket','eaushadhi-evidence',
  'expected_file_name',v_file,'expected_storage_path',v_path,'extension','pdf',
  'integrity_status','UNVERIFIED_BYTES','preparation_row_version',p_expected_row_version,'max_bytes',regulatory.eaushadhi_document_max_bytes_v1());
end $f$;

create or replace function regulatory.eaushadhi_qc_report_register_v1(p_reservation_id uuid, p_expected_row_version bigint, p_object_id uuid, p_original_upload_file_name text, p_claimed_sha256 text, p_actor uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'storage', 'extensions', 'pg_temp' as $f$
declare v_res regulatory.eaushadhi_qc_report_reservation%rowtype; v_prep regulatory.eaushadhi_qc_preparation%rowtype;
 v_object storage.objects%rowtype; v_asset_id bigint; v_size bigint; v_mime text; v_prep_id uuid; v_product integer; v_kind text;
begin
 if p_actor is null or p_reservation_id is null or p_object_id is null
   or p_expected_row_version is null or nullif(btrim(p_original_upload_file_name),'') is null
   or p_claimed_sha256 !~ '^[0-9a-f]{64}$' or p_claimed_sha256 is null then
   raise exception using errcode='22023',message='Invalid QC report registration arguments';
 end if;
 -- lock order: product -> head -> preparation -> reservation
 select r.preparation_id, r.product_id, r.document_kind into v_prep_id, v_product, v_kind from regulatory.eaushadhi_qc_report_reservation r where r.reservation_id=p_reservation_id;
 if not found then raise exception using errcode='P0002',message='QC report reservation missing'; end if;
 if v_kind <> 'STABILITY_REPORT' then raise exception using errcode='23514',message='Reservation is not a stability report'; end if;
 perform regulatory.eaushadhi_product_lock_v1(v_product);
 perform regulatory.eaushadhi_qc_assert_designated_v1(v_product, v_prep_id);
 select * into v_prep from regulatory.eaushadhi_qc_preparation where preparation_id=v_prep_id for update;
 select * into v_res from regulatory.eaushadhi_qc_report_reservation where reservation_id=p_reservation_id for update;
 if not found then raise exception using errcode='P0002',message='QC report reservation missing'; end if;
 if v_res.preparation_id is distinct from v_prep_id or v_prep.product_id<>v_res.product_id or
   v_prep.row_version is distinct from p_expected_row_version or
   v_res.preparation_row_version is distinct from p_expected_row_version then
   raise exception using errcode='40001',message='Stale or mismatched QC preparation';
 end if;
 select * into v_object from storage.objects
 where id=p_object_id and bucket_id=v_res.expected_bucket and name=v_res.expected_storage_path and archived_at is null and coalesce(is_delete_marker,false)=false;
 if not found then raise exception using errcode='23514',message='Reserved QC storage object missing'; end if;
 v_mime:=lower(coalesce(v_object.metadata->>'mimetype',''));
 if v_mime<>'application/pdf' then raise exception using errcode='23514',message='QC report must be PDF'; end if;
 if coalesce(v_object.metadata->>'size','') !~ '^[0-9]+$' then raise exception using errcode='23514',message='QC report object size is unavailable'; end if;
 v_size:=(v_object.metadata->>'size')::bigint;
 if v_size<=0 or v_size>regulatory.eaushadhi_document_max_bytes_v1() then raise exception using errcode='23514',message='QC PDF must be 2 MB or smaller'; end if;
 if v_res.status='REGISTERED' then
   if v_res.storage_object_id=p_object_id and v_res.claimed_sha256=p_claimed_sha256
     and v_res.original_upload_file_name=p_original_upload_file_name
     and v_res.storage_object_version is not distinct from v_object.version
     and exists(select 1 from regulatory.document_asset da
       where da.id=v_res.document_asset_id and da.is_active
       and da.document_type='STABILITY_REPORT' and da.file_size_bytes=v_size
       and da.mime_type='application/pdf' and da.storage_bucket=v_res.expected_bucket
       and da.storage_path=v_res.expected_storage_path and da.content_sha256=p_claimed_sha256) then
     return jsonb_build_object('reservation_id',v_res.reservation_id,'document_asset_id',v_res.document_asset_id,'integrity_status',v_res.integrity_status,'idempotent',true);
   end if;
   raise exception using errcode='23505',message='Conflicting QC report registration';
 end if;
 if v_res.status<>'RESERVED' then raise exception using errcode='23514',message='QC reservation is not active'; end if;
 -- the digest below is caller-supplied and UNVERIFIED: the Edge verifier computes it from the stored bytes; it is never trusted.
 insert into regulatory.document_asset(document_type,storage_bucket,storage_path,original_file_name,mime_type,file_size_bytes,content_sha256,generation_status,is_active,metadata_json,created_by)
 values('STABILITY_REPORT',v_res.expected_bucket,v_res.expected_storage_path,v_res.expected_file_name,'application/pdf',v_size,p_claimed_sha256,'PENDING',true,
   jsonb_build_object('qc_preparation_id',v_res.preparation_id,'qc_reservation_id',v_res.reservation_id,'original_upload_file_name',p_original_upload_file_name,
   'storage_object_id',v_object.id,'storage_object_version',v_object.version,'integrity_status','UNVERIFIED_BYTES'),p_actor)
 returning id into v_asset_id;
 update regulatory.eaushadhi_qc_report_reservation set status='REGISTERED',document_asset_id=v_asset_id,storage_object_id=v_object.id,
   storage_object_version=v_object.version,original_upload_file_name=p_original_upload_file_name,claimed_sha256=p_claimed_sha256,
   registered_by=p_actor,registered_at=now() where reservation_id=p_reservation_id;
 insert into regulatory.eaushadhi_qc_report_event(reservation_id,event_type,event_payload,actor)
 values(p_reservation_id,'REGISTERED',jsonb_build_object('document_asset_id',v_asset_id,'storage_object_id',v_object.id,'storage_object_version',v_object.version,'integrity_status','UNVERIFIED_BYTES'),p_actor);
 return jsonb_build_object('reservation_id',p_reservation_id,'document_asset_id',v_asset_id,'integrity_status','UNVERIFIED_BYTES','idempotent',false);
end $f$;

-- 11. APPROVED PRODUCT COPY through the same mechanism --------------------------------------------------------------------------------------
create or replace function regulatory.eaushadhi_approved_copy_reserve_v1(p_product_id integer, p_expected_latest_version integer, p_actor uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare v_latest integer; v_open regulatory.eaushadhi_qc_report_reservation%rowtype; v_version integer; v_file text; v_path text; v_new regulatory.eaushadhi_qc_report_reservation%rowtype;
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('reserving an approved copy');
 if p_actor is null or p_product_id is null or p_product_id <= 0 or p_expected_latest_version is null or p_expected_latest_version < 0 then
   raise exception using errcode='22023',message='Approved-copy reservation needs a product and the latest registered version the caller saw';
 end if;
 perform regulatory.eaushadhi_product_lock_v1(p_product_id);
 if not exists(select 1 from regulatory.product_dossier where product_id=p_product_id and scope_decision='IN_SCOPE') then
   raise exception using errcode='23514',message='Product is not in scope';
 end if;
 select coalesce(max(version_no),0) into v_latest from regulatory.eaushadhi_qc_report_reservation
  where product_id=p_product_id and document_kind='APPROVED_PRODUCT_COPY' and status='REGISTERED';
 if v_latest <> p_expected_latest_version then
   raise exception using errcode='40001',message=format('STALE_APPROVED_COPY_VERSION: latest registered version is %s, not %s', v_latest, p_expected_latest_version);
 end if;
 select * into v_open from regulatory.eaushadhi_qc_report_reservation
  where product_id=p_product_id and document_kind='APPROVED_PRODUCT_COPY' and status='RESERVED' order by version_no desc limit 1 for update;
 if found then   -- idempotent: one open approved-copy reservation per product
   return jsonb_build_object('reservation_id',v_open.reservation_id,'document_kind','APPROVED_PRODUCT_COPY','product_id',p_product_id,'version_no',v_open.version_no,
     'bucket',v_open.expected_bucket,'expected_file_name',v_open.expected_file_name,'expected_storage_path',v_open.expected_storage_path,'extension','pdf',
     'integrity_status',v_open.integrity_status,'max_bytes',regulatory.eaushadhi_document_max_bytes_v1(),'idempotent',true);
 end if;
 select coalesce(max(version_no),0)+1 into v_version from regulatory.eaushadhi_qc_report_reservation where product_id=p_product_id and document_kind='APPROVED_PRODUCT_COPY';
 v_file := regulatory.eaushadhi_document_name_v1('APPROVED_PRODUCT_COPY', p_product_id, null, v_version);
 v_path := regulatory.eaushadhi_document_path_v1('APPROVED_PRODUCT_COPY', p_product_id, null, v_file);
 insert into regulatory.eaushadhi_qc_report_reservation(document_kind,preparation_id,product_id,version_no,preparation_row_version,expected_storage_path,expected_file_name,reserved_by)
 values('APPROVED_PRODUCT_COPY',null,p_product_id,v_version,null,v_path,v_file,p_actor) returning * into v_new;
 insert into regulatory.eaushadhi_qc_report_event(reservation_id,event_type,event_payload,actor)
 values(v_new.reservation_id,'RESERVED',jsonb_build_object('product_id',p_product_id,'version_no',v_version,'path',v_path,'document_kind','APPROVED_PRODUCT_COPY'),p_actor);
 return jsonb_build_object('reservation_id',v_new.reservation_id,'document_kind','APPROVED_PRODUCT_COPY','product_id',p_product_id,'version_no',v_version,
   'bucket','eaushadhi-evidence','expected_file_name',v_file,'expected_storage_path',v_path,'extension','pdf','integrity_status','UNVERIFIED_BYTES',
   'max_bytes',regulatory.eaushadhi_document_max_bytes_v1(),'idempotent',false);
end $f$;

create or replace function regulatory.eaushadhi_approved_copy_register_v1(p_reservation_id uuid, p_object_id uuid, p_original_upload_file_name text, p_claimed_sha256 text, p_actor uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'storage', 'extensions', 'pg_temp' as $f$
declare v_res regulatory.eaushadhi_qc_report_reservation%rowtype; v_object storage.objects%rowtype; v_asset_id bigint; v_size bigint; v_product integer; v_kind text;
begin
 if p_actor is null or p_reservation_id is null or p_object_id is null or nullif(btrim(p_original_upload_file_name),'') is null
   or p_claimed_sha256 is null or p_claimed_sha256 !~ '^[0-9a-f]{64}$' then
   raise exception using errcode='22023',message='Invalid approved-copy registration arguments';
 end if;
 select r.product_id, r.document_kind into v_product, v_kind from regulatory.eaushadhi_qc_report_reservation r where r.reservation_id=p_reservation_id;
 if not found then raise exception using errcode='P0002',message='Approved-copy reservation missing'; end if;
 if v_kind <> 'APPROVED_PRODUCT_COPY' then raise exception using errcode='23514',message='Reservation is not an approved product copy'; end if;
 perform regulatory.eaushadhi_product_lock_v1(v_product);
 select * into v_res from regulatory.eaushadhi_qc_report_reservation where reservation_id=p_reservation_id for update;
 select * into v_object from storage.objects
  where id=p_object_id and bucket_id=v_res.expected_bucket and name=v_res.expected_storage_path and archived_at is null and coalesce(is_delete_marker,false)=false;
 if not found then raise exception using errcode='23514',message='Reserved approved-copy storage object missing'; end if;
 if lower(coalesce(v_object.metadata->>'mimetype',''))<>'application/pdf' then raise exception using errcode='23514',message='Approved copy must be PDF'; end if;
 if coalesce(v_object.metadata->>'size','') !~ '^[0-9]+$' then raise exception using errcode='23514',message='Approved-copy object size is unavailable'; end if;
 v_size:=(v_object.metadata->>'size')::bigint;
 if v_size<=0 or v_size>regulatory.eaushadhi_document_max_bytes_v1() then raise exception using errcode='23514',message='Approved-copy PDF must be 2 MB or smaller'; end if;
 if v_res.status='REGISTERED' then
   if v_res.storage_object_id=p_object_id and v_res.claimed_sha256=p_claimed_sha256 and v_res.original_upload_file_name=p_original_upload_file_name
     and v_res.storage_object_version is not distinct from v_object.version then
     return jsonb_build_object('reservation_id',v_res.reservation_id,'document_asset_id',v_res.document_asset_id,'integrity_status',v_res.integrity_status,'idempotent',true);
   end if;
   raise exception using errcode='23505',message='Conflicting approved-copy registration';
 end if;
 if v_res.status<>'RESERVED' then raise exception using errcode='23514',message='Approved-copy reservation is not active'; end if;
 if exists(select 1 from regulatory.eaushadhi_qc_report_reservation x where x.product_id=v_res.product_id and x.document_kind='APPROVED_PRODUCT_COPY'
           and x.status='REGISTERED' and x.version_no > v_res.version_no) then
   raise exception using errcode='40001',message='STALE_APPROVED_COPY_RESERVATION: a newer approved-copy version is already registered';
 end if;
 insert into regulatory.document_asset(document_type,storage_bucket,storage_path,original_file_name,mime_type,file_size_bytes,content_sha256,generation_status,is_active,metadata_json,created_by)
 values('APPROVED_PRODUCT_COPY',v_res.expected_bucket,v_res.expected_storage_path,v_res.expected_file_name,'application/pdf',v_size,p_claimed_sha256,'SOURCE',true,
   jsonb_build_object('registered_via','rpc_eaushadhi_approved_copy_register_v1','qc_reservation_id',v_res.reservation_id,'original_upload_file_name',p_original_upload_file_name,
   'storage_object_id',v_object.id,'storage_object_version',v_object.version,'integrity_status','UNVERIFIED_BYTES'),p_actor)
 returning id into v_asset_id;
 update regulatory.eaushadhi_qc_report_reservation set status='REGISTERED',document_asset_id=v_asset_id,storage_object_id=v_object.id,
   storage_object_version=v_object.version,original_upload_file_name=p_original_upload_file_name,claimed_sha256=p_claimed_sha256,
   registered_by=p_actor,registered_at=now() where reservation_id=p_reservation_id;
 update regulatory.product_document set is_current=false where product_id=v_res.product_id and document_purpose='APPROVED_PRODUCT_COPY' and is_current and document_asset_id<>v_asset_id;
 insert into regulatory.product_document(product_id,document_asset_id,document_purpose,is_current,created_by) values(v_res.product_id,v_asset_id,'APPROVED_PRODUCT_COPY',true,p_actor);
 insert into regulatory.eaushadhi_qc_report_event(reservation_id,event_type,event_payload,actor)
 values(p_reservation_id,'REGISTERED',jsonb_build_object('document_asset_id',v_asset_id,'storage_object_id',v_object.id,'storage_object_version',v_object.version,'integrity_status','UNVERIFIED_BYTES'),p_actor);
 return jsonb_build_object('reservation_id',p_reservation_id,'document_asset_id',v_asset_id,'integrity_status','UNVERIFIED_BYTES','idempotent',false);
end $f$;

create or replace function public.rpc_eaushadhi_approved_copy_reserve_v1(p_product_id integer, p_expected_latest_version integer default 0)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'DOCUMENT_EDITOR');
  perform regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, v_actor);
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  return regulatory.eaushadhi_approved_copy_reserve_v1(p_product_id, p_expected_latest_version, v_actor);
end $f$;

create or replace function public.rpc_eaushadhi_approved_copy_register_v1(p_reservation_id uuid, p_object_id uuid, p_original_upload_file_name text, p_claimed_sha256 text)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'DOCUMENT_EDITOR');
  perform regulatory.eaushadhi_working_scope_check_for_qc_reservation_v1(p_reservation_id);
  return regulatory.eaushadhi_approved_copy_register_v1(p_reservation_id, p_object_id, p_original_upload_file_name, p_claimed_sha256, v_actor);
end $f$;

-- 12. VERIFICATION (stability reports; N/A needs no report) ---------------------------------------------------------------------------------
create or replace function regulatory.eaushadhi_qc_preparation_verify_v2(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_fact_evidence jsonb, p_actor uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare v_row regulatory.eaushadhi_qc_preparation%rowtype; r regulatory.eaushadhi_qc_report_reservation%rowtype;
  v_review jsonb; v_hash text; v_evt bigint; v_binding bigint; v_fact text[]; v_obj_ok boolean; v_product integer; v_code text; v_req jsonb;
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('verifying a QC preparation');
  if p_actor is null or p_preparation_id is null or p_expected_row_version is null then
    raise exception using errcode='22023', message='Actor, draft ID and version required'; end if;
  select product_id into v_product from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id;
  if not found then raise exception using errcode='P0002', message='QC draft missing'; end if;
  -- lock order: product -> head -> preparation -> reservation
  perform regulatory.eaushadhi_product_lock_v1(v_product);
  perform regulatory.eaushadhi_qc_assert_designated_v1(v_product, p_preparation_id);
  select * into v_row from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id for update;
  if v_row.row_version is distinct from p_expected_row_version then
    raise exception using errcode='40001', message='Stale QC draft version'; end if;
  if v_row.preparation_status='VERIFIED' then
    raise exception using errcode='23514', message='QC draft already source verified'; end if;
  v_review := regulatory.eaushadhi_qc_preparation_review_v1(v_row.draft_payload);
  if (v_review->>'source_verified_eligible')::boolean is distinct from true then
    raise exception using errcode='23514', message='QC draft source verification requires complete human-entered fields'; end if;
  if p_attest is distinct from true then
    raise exception using errcode='23514', message='ATTESTATION_REQUIRED'; end if;
  v_code := regulatory.eaushadhi_qc_protocol_code_v1(v_row.draft_payload);
  if v_code = 'NOT_APPLICABLE' then
    v_req := regulatory.eaushadhi_qc_protocol_requirements_v1(regulatory.eaushadhi_product_class_v1(v_product), v_code);
    if (v_req->>'valid')::boolean is distinct from true then
      raise exception using errcode='23514', message=(v_req->'reasons'->>0)||': the portal N/A protocol is allowed for Classical products only'; end if;
    v_hash := encode(extensions.digest(convert_to(v_row.draft_payload::text,'UTF8'),'sha256'),'hex');
    update regulatory.eaushadhi_qc_preparation
       set preparation_status='VERIFIED', verified_payload_hash=v_hash, verified_by=p_actor,
           verified_at=now(), row_version=row_version+1, updated_at=now(), updated_by=p_actor
     where preparation_id=p_preparation_id returning * into v_row;
    insert into regulatory.eaushadhi_qc_preparation_event(preparation_id, event_type, from_row_version, to_row_version, previous_payload, next_payload, actor, binding_id)
    values (v_row.preparation_id, 'SOURCE_VERIFIED', v_row.row_version-1, v_row.row_version, v_row.draft_payload, v_row.draft_payload, p_actor, null);
    return jsonb_build_object('preparation_id', v_row.preparation_id, 'row_version', v_row.row_version, 'preparation_status', v_row.preparation_status,
       'verified_payload_hash', v_hash, 'binding_id', null, 'protocol', 'NOT_APPLICABLE', 'report_required', false);
  end if;
  v_fact := regulatory.eaushadhi_qc_fact_evidence_reasons_v1(p_fact_evidence);
  if cardinality(v_fact) > 0 then
    raise exception using errcode='23514', message='FACT_EVIDENCE_INCOMPLETE: '||array_to_string(v_fact, ','); end if;
  select * into r from regulatory.eaushadhi_qc_report_reservation
   where preparation_id=v_row.preparation_id and status='REGISTERED' and document_kind='STABILITY_REPORT'
   order by version_no desc limit 1 for share;
  if not found then raise exception using errcode='23514', message='REPORT_NOT_REGISTERED'; end if;
  if r.product_id <> v_row.product_id then raise exception using errcode='23514', message='REPORT_PRODUCT_MISMATCH'; end if;
  if r.integrity_status <> 'VERIFIED_BYTES' then
    raise exception using errcode='23514', message='REPORT_BYTES_NOT_VERIFIED'; end if;
  if (v_row.draft_payload->>'report_sha256') is distinct from r.verified_sha256 then
    raise exception using errcode='23514', message='PAYLOAD_SHA_NOT_VERIFIED_BYTES'; end if;
  if (v_row.draft_payload->>'report_filename') is distinct from r.expected_file_name then
    raise exception using errcode='23514', message='PAYLOAD_FILENAME_MISMATCH'; end if;
  select exists(select 1 from storage.objects o
     where o.id=r.storage_object_id and o.bucket_id=r.expected_bucket and o.name=r.expected_storage_path
       and o.version=r.storage_object_version and o.archived_at is null
       and coalesce(o.is_delete_marker,false)=false
       and (o.metadata->>'size') = r.verified_size_bytes::text) into v_obj_ok;
  if not v_obj_ok then raise exception using errcode='40001', message='OBJECT_CHANGED_OR_MISSING'; end if;
  if not exists(select 1 from regulatory.document_asset da where da.id=r.document_asset_id and da.is_active
       and da.generation_status='VERIFIED' and da.metadata_json->>'verified_sha256'=r.verified_sha256) then
    raise exception using errcode='23514', message='ASSET_NOT_VERIFIED'; end if;
  select event_id into v_evt from regulatory.eaushadhi_qc_report_event
   where reservation_id=r.reservation_id and event_type='BYTES_VERIFIED' order by event_id desc limit 1;
  if v_evt is null then raise exception using errcode='23514', message='BYTE_EVENT_MISSING'; end if;

  v_hash := encode(extensions.digest(convert_to(v_row.draft_payload::text,'UTF8'),'sha256'),'hex');
  update regulatory.eaushadhi_qc_preparation
     set preparation_status='VERIFIED', verified_payload_hash=v_hash, verified_by=p_actor,
         verified_at=now(), row_version=row_version+1, updated_at=now(), updated_by=p_actor
   where preparation_id=p_preparation_id returning * into v_row;
  insert into regulatory.eaushadhi_qc_evidence_binding(preparation_id, preparation_row_version, verified_payload_hash,
     reservation_id, report_version_no, document_asset_id, storage_bucket, storage_path, storage_object_id,
     storage_object_version, verified_sha256, verified_size_bytes, bytes_checked_at, byte_event_id,
     attested_reviewed_against_report, fact_evidence, bound_by)
  values (v_row.preparation_id, v_row.row_version, v_hash, r.reservation_id, r.version_no, r.document_asset_id,
     r.expected_bucket, r.expected_storage_path, r.storage_object_id, r.storage_object_version, r.verified_sha256,
     r.verified_size_bytes, r.bytes_checked_at, v_evt, true, p_fact_evidence, p_actor)
  returning binding_id into v_binding;
  insert into regulatory.eaushadhi_qc_preparation_event(preparation_id, event_type, from_row_version, to_row_version,
     previous_payload, next_payload, actor, binding_id)
  values (v_row.preparation_id, 'SOURCE_VERIFIED', v_row.row_version-1, v_row.row_version,
     v_row.draft_payload, v_row.draft_payload, p_actor, v_binding);
  return jsonb_build_object('preparation_id', v_row.preparation_id, 'row_version', v_row.row_version,
     'preparation_status', v_row.preparation_status, 'verified_payload_hash', v_hash, 'binding_id', v_binding,
     'reservation_id', r.reservation_id, 'verified_sha256', r.verified_sha256);
end $f$;

-- 13. BYTE-CHECK TARGET AND ROLE BY KIND ---------------------------------------------------------------------------------------------------
create or replace function public.rpc_eaushadhi_qc_report_byte_check_target_v1(p_reservation_id uuid) returns jsonb
language sql stable security definer set search_path to 'regulatory', 'public', 'pg_temp' as $f$
  select jsonb_build_object('reservation_id',r.reservation_id,'document_kind',r.document_kind,'product_id',r.product_id,
    'preparation_id',r.preparation_id,'version_no',r.version_no,'status',r.status,
    'integrity_status',r.integrity_status,'bucket',r.expected_bucket,'path',r.expected_storage_path,
    'storage_object_id',r.storage_object_id,'storage_object_version',r.storage_object_version,
    'document_asset_id',r.document_asset_id,'verified_sha256',r.verified_sha256,
    'verified_size_bytes',r.verified_size_bytes,'max_bytes',regulatory.eaushadhi_document_max_bytes_v1())
  from regulatory.eaushadhi_qc_report_reservation r where r.reservation_id = p_reservation_id $f$;

create or replace function public.rpc_eaushadhi_qc_report_record_byte_check_v1(p_reservation_id uuid, p_actor uuid, p_object_id uuid, p_object_version text, p_computed_sha256 text, p_computed_size bigint, p_pdf_header_ok boolean)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare v_kind text;
begin
  if p_actor is not null then
    select r.document_kind into v_kind from regulatory.eaushadhi_qc_report_reservation r where r.reservation_id = p_reservation_id;
    perform regulatory.eaushadhi_require_responsibility_v1(p_actor, case v_kind when 'APPROVED_PRODUCT_COPY' then 'DOCUMENT_EDITOR' else 'QC_EDITOR' end);
  end if;
  return regulatory.eaushadhi_qc_report_record_byte_check_v1(p_reservation_id, p_actor, p_object_id, p_object_version, p_computed_sha256, p_computed_size, p_pdf_header_ok);
end $f$;

-- 14. STORAGE PATH LOCK AND WRITE POLICY, DERIVED FROM THE RESERVATION RECORD (not from a path prefix) --------------------------------------
create or replace function public.eaushadhi_qc_report_path_locked(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path to '' as $f$
  select p_bucket = 'eaushadhi-evidence' and exists(
    select 1 from regulatory.eaushadhi_qc_report_reservation r
     where r.expected_bucket = p_bucket and r.expected_storage_path = p_name and r.status = 'REGISTERED')
$f$;

create or replace function regulatory.eaushadhi_storage_write_allowed_v1(p_name text) returns boolean
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select not regulatory.eaushadhi_responsibility_enforced_v1()
      or regulatory.eaushadhi_has_role_v1(auth.uid(), coalesce(
           (select case r.document_kind when 'APPROVED_PRODUCT_COPY' then 'DOCUMENT_EDITOR' else 'QC_EDITOR' end
              from regulatory.eaushadhi_qc_report_reservation r where r.expected_bucket = 'eaushadhi-evidence' and r.expected_storage_path = p_name),
           case when p_name like 'qc-test-report/%' or p_name like 'stability-report/%' then 'QC_EDITOR' else 'DOCUMENT_EDITOR' end))
$f$;

-- 15. THE LEGACY APPROVED-COPY CONTRACT IS FROZEN (controlled temporary write freeze; no duplicate registration mechanism) ---------------------
create or replace function public.rpc_eaushadhi_document_upload_contract(p_product_id integer, p_document_purpose text, p_extension text default 'pdf')
returns table(product_id integer, document_purpose text, version_no integer, expected_file_name text, expected_storage_path text, extension text)
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  raise exception using errcode = '55000', message = 'APPROVED_COPY_CONTRACT_FROZEN: approved-copy upload now uses the reservation flow (rpc_eaushadhi_approved_copy_reserve_v1); update the client',
    hint = 'The legacy upload contract is frozen until the Stage 2 client is released. Nothing was uploaded or recorded.';
end $f$;

create or replace function public.rpc_eaushadhi_register_approved_product_copy(p_product_id integer, p_storage_bucket text, p_storage_path text, p_original_file_name text,
  p_mime_type text default null, p_file_size_bytes bigint default null, p_content_sha256 text default null, p_mapping_notes text default null)
returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'auth', 'pg_temp' as $f$
begin
  raise exception using errcode = '55000', message = 'APPROVED_COPY_REGISTRATION_FROZEN: approved-copy registration now uses reserve, upload, byte verification and register (rpc_eaushadhi_approved_copy_register_v1); update the client',
    hint = 'The legacy registration (which trusted a client-supplied digest and could overwrite an existing record) is frozen. Nothing was recorded.';
end $f$;

-- 16. EVIDENCE IMMUTABILITY ON document_asset -----------------------------------------------------------------------------------------------
create or replace function regulatory.eaushadhi_document_asset_evidence_guard() returns trigger
language plpgsql set search_path to 'regulatory', 'pg_temp' as $f$
begin
  if not exists (select 1 from regulatory.eaushadhi_qc_report_reservation r where r.document_asset_id = old.id) then
    return case tg_op when 'DELETE' then old else new end;   -- not governed evidence
  end if;
  if tg_op = 'DELETE' then
    raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: a governed evidence asset cannot be deleted'; end if;
  if (to_jsonb(new) - 'generation_status' - 'metadata_json') is distinct from (to_jsonb(old) - 'generation_status' - 'metadata_json') then
    raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: the identity, name, path, type, size and digest of governed evidence cannot change'; end if;
  if new.generation_status is distinct from old.generation_status or new.metadata_json is distinct from old.metadata_json then
    if coalesce(current_setting('eaushadhi.asset_byte_check', true), 'off') <> 'on' then
      raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: only the byte verifier may record verification'; end if;
    if old.generation_status not in ('PENDING', 'SOURCE') or new.generation_status not in ('VERIFIED', 'FAILED') then
      raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: byte verification is recorded once'; end if;
    if not ((new.metadata_json - 'integrity_status') @> (old.metadata_json - 'integrity_status')) then
      raise exception using errcode = '55000', message = 'EVIDENCE_IMMUTABLE: metadata may only be extended'; end if;
  end if;
  return new;
end $f$;

-- 17. PATCHED PRODUCTION BODIES (audited text with asserted, single-occurrence edits) --------------------------------------------------------
-- 17a. evidence recheck: document type vocabulary
CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_evidence_recheck_v1(p_preparation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'pg_temp'
AS $function$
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
         and da.document_type='STABILITY_REPORT' and da.storage_bucket=b.storage_bucket and da.storage_path=b.storage_path) then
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

-- 17b. byte-check recorder: single size constant, verification window for the evidence guard, approved-copy handling
CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_report_record_byte_check_v1(p_reservation_id uuid, p_actor uuid, p_object_id uuid, p_object_version text, p_computed_sha256 text, p_computed_size bigint, p_pdf_header_ok boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'regulatory', 'public', 'pg_temp'
AS $function$
declare r regulatory.eaushadhi_qc_report_reservation%rowtype;
        v_obj_size bigint; v_obj_version text; v_reasons text[] := '{}'; v_ok boolean; v_status text;
begin
  if p_actor is null or p_computed_sha256 !~ '^[0-9a-f]{64}$' or p_computed_size is null then
    raise exception 'invalid byte-check input' using errcode='22023'; end if;
  select * into r from regulatory.eaushadhi_qc_report_reservation
   where reservation_id = p_reservation_id for update;
  if not found then raise exception 'reservation not found' using errcode='P0002'; end if;
  if r.status <> 'REGISTERED' then raise exception 'reservation not REGISTERED' using errcode='55000'; end if;
  if r.integrity_status <> 'UNVERIFIED_BYTES' then  -- single-shot: idempotent return, no new event
    return jsonb_build_object('reservation_id',r.reservation_id,'integrity_status',r.integrity_status,
      'document_asset_id',r.document_asset_id,'already_checked',true,'verified_sha256',r.verified_sha256,
      'verified_size_bytes',r.verified_size_bytes); end if;
  -- Cutover freeze: while it is active the byte check is possible for exactly one thing, the owner-supervised acceptance operation:
  -- the approved copy of Product 262 that THIS migration backfilled (document kind approved copy, no preparation, and its only REGISTERED event
  -- carries the backfill source marker), checked by an approver. Any other reservation, any other product, a report, or a non-approver is refused
  -- and nothing changes, so no accidental early crossing of the rollback boundary is possible. The exception leaves with the freeze.
  if not regulatory.eaushadhi_canonical_check_allowed_v1(r.reservation_id, p_actor) then
    raise exception using errcode='55000', message='CANONICAL_FREEZE_ACTIVE: during the switch-over only an approver may check the approved copy that the migration carried over; please try again shortly'; end if;
  if p_object_id is distinct from r.storage_object_id then
    raise exception 'object id differs from registered object' using errcode='40001'; end if;
  select (o.metadata->>'size')::bigint, o.version into v_obj_size, v_obj_version
    from storage.objects o
   where o.id = r.storage_object_id and o.bucket_id = r.expected_bucket and o.name = r.expected_storage_path;
  if not found then raise exception 'registered object missing' using errcode='P0002'; end if;
  if v_obj_version is distinct from r.storage_object_version or p_object_version is distinct from r.storage_object_version then
    raise exception 'object version changed since registration' using errcode='40001'; end if;

  if p_computed_sha256 <> r.claimed_sha256 then v_reasons := array_append(v_reasons, 'SHA256_MISMATCH'::text); end if;
  if p_computed_size <> v_obj_size then v_reasons := array_append(v_reasons, 'SIZE_MISMATCH_STORAGE_METADATA'::text); end if;
  if p_computed_size = 0 or p_computed_size > regulatory.eaushadhi_document_max_bytes_v1() then v_reasons := array_append(v_reasons, 'SIZE_OUT_OF_RANGE_2MB'::text); end if;
  if not coalesce(p_pdf_header_ok,false) then v_reasons := array_append(v_reasons, 'NOT_PDF_HEADER'::text); end if;
  v_ok := cardinality(v_reasons) = 0;
  v_status := case when v_ok then 'VERIFIED_BYTES' else 'BYTES_MISMATCH' end;

  update regulatory.eaushadhi_qc_report_reservation set integrity_status = v_status,
     bytes_checked_at = now(), bytes_checked_by = p_actor,
     verified_sha256 = p_computed_sha256, verified_size_bytes = p_computed_size
   where reservation_id = r.reservation_id;
  perform set_config('eaushadhi.asset_byte_check', 'on', true);   -- the only window in which the evidence guard admits the one-shot verification
  update regulatory.document_asset set
     generation_status = case when v_ok then 'VERIFIED' else 'FAILED' end,
     metadata_json = metadata_json || jsonb_build_object('integrity_status', v_status,
        'bytes_checked_at', now(), 'verified_sha256', p_computed_sha256,
        'verified_size_bytes', p_computed_size, 'byte_check_reasons', to_jsonb(v_reasons))
   where id = r.document_asset_id;
  perform set_config('eaushadhi.asset_byte_check', 'off', true);
  if r.document_kind = 'APPROVED_PRODUCT_COPY' and not v_ok then   -- evidence that failed byte verification is never the current approved copy
    update regulatory.product_document set is_current = false where document_asset_id = r.document_asset_id and document_purpose = 'APPROVED_PRODUCT_COPY';
  end if;
  insert into regulatory.eaushadhi_qc_report_event(reservation_id, event_type, event_payload, actor)
  values (r.reservation_id, case when v_ok then 'BYTES_VERIFIED' else 'BYTES_MISMATCH' end,
     jsonb_build_object('computed_sha256',p_computed_sha256,'claimed_sha256',r.claimed_sha256,
       'computed_size',p_computed_size,'storage_size',v_obj_size,'object_version',v_obj_version,
       'reasons',to_jsonb(v_reasons),'method','edge:eaushadhi-qc-report-verify'), p_actor);
  return jsonb_build_object('reservation_id',r.reservation_id,'integrity_status',v_status,
     'document_asset_id',r.document_asset_id,'reasons',to_jsonb(v_reasons),'already_checked',false,
     'verified_sha256',p_computed_sha256,'verified_size_bytes',p_computed_size);
end $function$;

-- 17c. live V1 portal run arm: designation, lock order and N/A guard
CREATE OR REPLACE FUNCTION public.rpc_eaushadhi_qc_prep_run_arm_v1(p_product_id integer, p_preparation_id uuid, p_expected_readiness_tuple text, p_provisional_lab_ack boolean, p_provisional_ack_note text, p_page_identity_evidence jsonb, p_before_list_evidence jsonb, p_derived_fact_ack boolean, p_derived_fact_ack_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'extensions', 'pg_temp'
AS $function$
declare v_actor uuid; p regulatory.eaushadhi_qc_preparation%rowtype; pj jsonb; r jsonb; v_run uuid; v_prov boolean; v_hash text; v_derived jsonb; v_qual jsonb;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  if p_product_id <> 262 then raise exception using errcode='42501', message='QC prep run V1 is restricted to Product 262'; end if;
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('arming a portal run');
  -- lock order: product -> head -> preparation (shared with designation, reservation, registration and verification)
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_qc_assert_designated_v1(p_product_id, p_preparation_id);
  select * into p from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id and product_id=p_product_id for share;
  if not found then raise exception using errcode='P0002', message='QC draft not found for product'; end if;
  if regulatory.eaushadhi_qc_protocol_code_v1(p.draft_payload) = 'NOT_APPLICABLE' then
    raise exception using errcode='55000', message='NA_PORTAL_RUN_NOT_SUPPORTED_V1: the portal run for an N/A preparation is not part of this release'; end if;
  perform pg_advisory_xact_lock(hashtext('eaushadhi_qc_prep_run'), p_product_id);
  pj := regulatory.eaushadhi_qc_prep_projection_v1(p_preparation_id);
  if jsonb_array_length(pj->'blockers') > 0 then
    raise exception using errcode='55000', message='ARM_BLOCKED: '||(pj->>'blockers'); end if;
  r := pj->'readiness';
  if r->>'readiness_tuple' is distinct from p_expected_readiness_tuple then
    raise exception using errcode='40001', message='READINESS_CHANGED'; end if;
  v_prov := (r->>'status') = 'READY_PROVISIONAL';
  if v_prov and (p_provisional_lab_ack is distinct from true or length(btrim(coalesce(p_provisional_ack_note,''))) not between 10 and 2000) then
    raise exception using errcode='23514', message='PROVISIONAL_LAB_ACK_REQUIRED'; end if;
  -- R2.2: every derived fact (e.g. study start = earliest batch manufacturing date) needs an explicit acknowledgement
  --       that the derived value is suitable for the portal field.
  v_derived := coalesce(pj->'context'->'derived_facts','[]'::jsonb);
  if jsonb_array_length(v_derived) > 0 and (p_derived_fact_ack is distinct from true
     or length(btrim(coalesce(p_derived_fact_ack_note,''))) not between 10 and 2000) then
    raise exception using errcode='23514', message='DERIVED_FACT_ACK_REQUIRED'; end if;
  if jsonb_typeof(p_page_identity_evidence)<>'object'
     or coalesce(p_page_identity_evidence->>'actualRoute','')<>'/admin/addQCRegister'
     or coalesce(p_page_identity_evidence->>'expectedRoute','')<>'/admin/addQCRegister'
     or coalesce(p_page_identity_evidence->>'actualProductId','')<>p_product_id::text
     or coalesce(p_page_identity_evidence->>'expectedProductId','')<>p_product_id::text then
    raise exception using errcode='22023', message='PAGE_IDENTITY_INVALID'; end if;
  if jsonb_typeof(p_before_list_evidence)<>'object'
     or coalesce((p_before_list_evidence->>'settled')::boolean,false) is not true
     or coalesce((p_before_list_evidence->>'success')::boolean,false) is not true
     or coalesce((p_before_list_evidence->>'coverageComplete')::boolean,false) is not true
     or jsonb_typeof(p_before_list_evidence->'rows')<>'array' then
    raise exception using errcode='22023', message='BEFORE_LIST_EVIDENCE_REQUIRED'; end if;
  if exists(select 1 from regulatory.eaushadhi_qc_prep_run where product_id=p_product_id
            and run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS','SAVE_UNAUTHORIZED','SAVE_FOUND_UNAUTHORIZED','ROW_MISMATCH','DOCUMENT_MISMATCH'))
     or exists(select 1 from regulatory.eaushadhi_qc_run where product_id=p_product_id and run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS')) then
    raise exception using errcode='23505', message='ACTIVE_RUN_EXISTS'; end if;
  if exists(select 1 from regulatory.eaushadhi_qc_prep_run where product_id=p_product_id and run_status in ('ROW_VERIFIED_DOCUMENT_NOT_VERIFIED','FULLY_VERIFIED')) then
    raise exception using errcode='55000', message='ALREADY_ROW_VERIFIED'; end if;
  v_qual := jsonb_build_object('readiness_status', r->>'status', 'provisional', v_prov,
    'lab_basis_id', (r->'lab_basis'->>'lab_basis_id')::bigint, 'report_issuer', r->'lab_basis'->>'report_issuer',
    'portal_laboratory', r->'lab_basis'->>'portal_laboratory', 'internal_selection', r->'lab_basis'->>'internal_selection',
    'legal_lab_identity_verified', false, 'portal_eligibility_verified', false,
    'statement', case when r->'lab_basis' is null then 'No laboratory decision applies.'
      else 'Portal laboratory is an internal provisional selection. It is not the report issuer, and legal laboratory identity and portal eligibility are not verified.' end);
  v_hash := encode(extensions.digest(convert_to((pj->'fill_fields')::text,'UTF8'),'sha256'),'hex');
  insert into regulatory.eaushadhi_qc_prep_run(product_id, preparation_id, preparation_row_version, binding_id, readiness_status,
    readiness_tuple, readiness_snapshot, lab_basis_id, provisional_lab, provisional_ack_note, derived_facts, derived_fact_ack_note, qualification, protocol_mapping_id, projection,
    projection_sha256, run_status, page_identity_evidence, before_list_evidence, armed_by, updated_by)
  values (p_product_id, p.preparation_id, p.row_version, (r->>'binding_id')::bigint, r->>'status', r->>'readiness_tuple', r,
    (r->'lab_basis'->>'lab_basis_id')::bigint, v_prov, case when v_prov then btrim(p_provisional_ack_note) end,
    v_derived, case when jsonb_array_length(v_derived) > 0 then btrim(p_derived_fact_ack_note) end, v_qual,
    (pj->'protocol_mapping'->>'mapping_id')::bigint, pj - 'readiness', v_hash, 'SAVE_ARMED',
    p_page_identity_evidence, p_before_list_evidence, v_actor, v_actor)
  returning run_id into v_run;
  perform regulatory.eaushadhi_qc_prep_log_v1(v_run,'ARMED','SAVE_ARMED',jsonb_build_object('readiness_tuple',r->>'readiness_tuple',
    'readiness_status',r->>'status','binding_id',r->>'binding_id','lab_basis_id',r->'lab_basis'->>'lab_basis_id',
    'provisional_lab',v_prov,'provisional_ack_note',p_provisional_ack_note,'derived_facts',v_derived,'derived_fact_ack_note',p_derived_fact_ack_note,'projection_sha256',v_hash,'fill_fields',pj->'fill_fields'),v_actor);
  return jsonb_build_object('run_id',v_run,'run_status','SAVE_ARMED','fill_fields',pj->'fill_fields','projection_sha256',v_hash,
    'provisional_lab',v_prov,'qualification',v_qual,'portal_action','SAVE_ONLY_SUBMIT_OUT_OF_SCOPE');
end $function$;

-- 17d. reopen: a verified N/A preparation has no binding to supersede
CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_preparation_reopen_v1(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_reason_note text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'pg_temp'
AS $function$
declare v_row regulatory.eaushadhi_qc_preparation%rowtype; b regulatory.eaushadhi_qc_evidence_binding%rowtype;
  v_sup bigint; v_note text := btrim(coalesce(p_reason_note,'')); v_na boolean;
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('reopening a QC preparation');
  if p_actor is null or p_preparation_id is null or p_expected_row_version is null then
    raise exception using errcode='22023', message='Actor, draft ID and version required'; end if;
  select * into v_row from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id for update;
  if not found then raise exception using errcode='P0002', message='QC draft missing'; end if;
  if v_row.row_version is distinct from p_expected_row_version then
    raise exception using errcode='40001', message='Stale QC draft version'; end if;
  if v_row.preparation_status <> 'VERIFIED' then
    raise exception using errcode='23514', message='REOPEN_NOT_VERIFIED'; end if;
  if p_attest is distinct from true then
    raise exception using errcode='23514', message='ATTESTATION_REQUIRED'; end if;
  if length(v_note) < 10 or length(v_note) > 2000 then
    raise exception using errcode='23514', message='REOPEN_REASON_REQUIRED'; end if;
  v_na := regulatory.eaushadhi_qc_protocol_code_v1(v_row.draft_payload) = 'NOT_APPLICABLE';   -- an N/A preparation has no report and therefore no binding
  if not v_na then
  select * into b from regulatory.eaushadhi_qc_evidence_binding
   where preparation_id=v_row.preparation_id order by preparation_row_version desc limit 1;
  if not found or b.preparation_row_version <> v_row.row_version then
    raise exception using errcode='23514', message='REOPEN_BINDING_MISSING'; end if;
  if exists(select 1 from regulatory.eaushadhi_qc_evidence_supersession s where s.binding_id=b.binding_id) then
    raise exception using errcode='23514', message='REOPEN_ALREADY_SUPERSEDED'; end if;
  end if;

  update regulatory.eaushadhi_qc_preparation
     set preparation_status='REVIEW_REQUIRED', verified_payload_hash=null, verified_by=null, verified_at=null,
         row_version=row_version+1, updated_at=now(), updated_by=p_actor
   where preparation_id=p_preparation_id returning * into v_row;
  if not v_na then
  insert into regulatory.eaushadhi_qc_evidence_supersession(binding_id, preparation_id, from_row_version,
     to_row_version, reason_note, attested, superseded_by)
  values (b.binding_id, v_row.preparation_id, v_row.row_version-1, v_row.row_version, v_note, true, p_actor)
  returning supersession_id into v_sup;
  end if;
  insert into regulatory.eaushadhi_qc_preparation_event(preparation_id, event_type, from_row_version, to_row_version,
     previous_payload, next_payload, actor, binding_id)
  values (v_row.preparation_id, 'SOURCE_REOPENED', v_row.row_version-1, v_row.row_version,
     v_row.draft_payload, v_row.draft_payload, p_actor, b.binding_id);
  return jsonb_build_object('preparation_id', v_row.preparation_id, 'row_version', v_row.row_version,
     'preparation_status', v_row.preparation_status, 'superseded_binding_id', b.binding_id,
     'supersession_id', v_sup);
end $function$;

-- 17e. the programme readiness view and the worklist read the one canonical N/A determination (a verified Classical N/A satisfies the QC requirement without a report or binding)
-- RETIREMENT OF THE SHELF-LIFE SUPPORTING DOCUMENT (evidence-backed; see the consolidated receipt, section "Requirements"). The portal has no such upload (the only files it takes
-- for a product are the Approved Product Copy and the QC Test Report); the owner's determination of 2026-12-24 supersedes the earlier A1 rule (a separate support document for Proprietary
-- products): the stability report IS the shelf-life evidence. Nothing is lost: the guard below refuses to continue if any support-document row or stored object exists.
do $retire_guard$
begin
  if exists (select 1 from regulatory.product_document where document_purpose = 'SUPPORTING_DOCUMENT')
     or exists (select 1 from storage.objects where bucket_id = 'eaushadhi-evidence' and name like 'supporting-document/%') then
    raise exception using errcode = '55000', message = 'RETIREMENT_REFUSED: support-document evidence exists; it must be reviewed and preserved before the support-document requirement is retired';
  end if;
end $retire_guard$;
-- the readiness view loses its three support columns; the one function typed on the view row is dropped first and recreated below
drop function regulatory.eaushadhi_readiness_json_v1(regulatory.v_eaushadhi_server_readiness_v1);
drop view regulatory.v_eaushadhi_server_readiness_v1;
create view regulatory.v_eaushadhi_server_readiness_v1 as
 WITH univ AS (
         SELECT product_dossier.product_id
           FROM regulatory.product_dossier
          WHERE (product_dossier.scope_decision = 'IN_SCOPE'::text)
        UNION
         SELECT licensed_product_scope.product_id
           FROM regulatory.licensed_product_scope
        ), lic AS (
         SELECT l.product_id,
            (count(DISTINCT COALESCE(lower(btrim(l.subcategory_name)), ''::text)) > 1) AS class_conflict,
            (count(DISTINCT COALESCE(lower(btrim(l.category_name)), ''::text)) > 1) AS system_conflict,
            min(l.subcategory_name) AS classification,
            min(l.category_name) AS system_of_medicine
           FROM regulatory.licensed_product_scope l
          GROUP BY l.product_id
        ), base AS (
         SELECT u.product_id,
            ((d.product_id IS NULL) OR (d.scope_decision = 'IN_SCOPE'::text)) AS in_dossier_scope,
            (l.product_id IS NOT NULL) AS in_licensed_scope,
            COALESCE(l.class_conflict, false) AS lic_class_conflict,
            COALESCE(l.system_conflict, false) AS lic_system_conflict,
            (p.id IS NOT NULL) AS product_exists,
            p.item AS product_item,
            d.portal_product_name,
            d.dossier_status,
            d.row_version AS dossier_row_version,
                CASE
                    WHEN l.system_conflict THEN NULL::text
                    ELSE l.system_of_medicine
                END AS system_of_medicine,
                CASE
                    WHEN l.class_conflict THEN NULL::text
                    ELSE l.classification
                END AS classification,
            count(*) FILTER (WHERE (p.id IS NOT NULL)) OVER (PARTITION BY (lower(btrim(p.item)))) AS name_count
           FROM (((univ u
             LEFT JOIN regulatory.product_dossier d ON ((d.product_id = u.product_id)))
             LEFT JOIN lic l ON ((l.product_id = u.product_id)))
             LEFT JOIN products p ON ((p.id = u.product_id)))
        ), dr AS (
         SELECT v_product_dossier_readiness.product_id,
            v_product_dossier_readiness.blocking_reasons
           FROM regulatory.v_product_dossier_readiness
        ), wf AS (
         SELECT eaushadhi_product_workflow.product_id,
            eaushadhi_product_workflow.review_status,
            eaushadhi_product_workflow.entry_status,
            eaushadhi_product_workflow.row_version,
            eaushadhi_product_workflow.verified_by,
            eaushadhi_product_workflow.verified_at,
            eaushadhi_product_workflow.entry_started_by,
            eaushadhi_product_workflow.entry_started_at,
            eaushadhi_product_workflow.entered_by,
            eaushadhi_product_workflow.entered_at,
            eaushadhi_product_workflow.portal_verified_by,
            eaushadhi_product_workflow.portal_verified_at,
            eaushadhi_product_workflow.submitted_by,
            eaushadhi_product_workflow.submitted_at,
            eaushadhi_product_workflow.portal_product_ref,
            eaushadhi_product_workflow.workflow_notes,
            eaushadhi_product_workflow.created_at,
            eaushadhi_product_workflow.created_by,
            eaushadhi_product_workflow.updated_at,
            eaushadhi_product_workflow.updated_by
           FROM regulatory.eaushadhi_product_workflow
        ), gate AS (
         SELECT eaushadhi_portal_entry_gate.product_id,
            eaushadhi_portal_entry_gate.enabled
           FROM regulatory.eaushadhi_portal_entry_gate
        ), doc AS (
         SELECT pd.product_id,
            bool_or((pd.document_purpose = 'APPROVED_PRODUCT_COPY'::text)) AS copy_present,
            bool_or(((pd.document_purpose = 'APPROVED_PRODUCT_COPY'::text) AND a.is_active AND (a.content_sha256 IS NOT NULL))) AS copy_ok
           FROM (regulatory.product_document pd
             JOIN regulatory.document_asset a ON ((a.id = pd.document_asset_id)))
          WHERE pd.is_current
          GROUP BY pd.product_id
        ), ar AS (
         SELECT eaushadhi_product_action_review.product_id,
            (count(*))::integer AS n,
            (count(*) FILTER (WHERE (eaushadhi_product_action_review.review_status = 'VERIFIED'::text)))::integer AS v,
            (count(*) FILTER (WHERE (eaushadhi_product_action_review.review_status = 'IN_REVIEW'::text)))::integer AS ir,
            max(eaushadhi_product_action_review.updated_at) AS ts
           FROM regulatory.eaushadhi_product_action_review
          GROUP BY eaushadhi_product_action_review.product_id
        ), pdc AS (
         SELECT b.product_id AS pdc_pid,
            ((pr.product_id IS NOT NULL) AND (NULLIF(btrim(COALESCE(pr.selected_composition_title, ''::text)), ''::text) IS NOT NULL) AND (NULLIF(btrim(COALESCE(pr.selected_diseases_conditions_text, ''::text)), ''::text) IS NOT NULL) AND (pr.selected_permission_purpose_term_id IS NOT NULL)) AS details_prepared,
            ((cr.product_id IS NOT NULL) AND (cr.selected_product_type_option_id IS NOT NULL) AND (cr.selected_product_category_option_id IS NOT NULL) AND (((cr.selected_subtype_mode = 'OPTION'::text) AND (cr.selected_product_subtype_option_id IS NOT NULL)) OR ((cr.selected_subtype_mode = 'BLANK'::text) AND (cr.selected_product_subtype_option_id IS NULL)))) AS class_prepared,
            (COALESCE(ar.n, 0) > 0) AS actions_prepared,
            ((pr.review_status = 'VERIFIED'::text) AND (pr.diseases_conditions_portal_review_status = 'VERIFIED'::text) AND (NULLIF(btrim(COALESCE(pr.selected_diseases_conditions_portal_text, ''::text)), ''::text) IS NOT NULL)) AS details_verified,
            (cr.review_status = 'VERIFIED'::text) AS class_verified,
            ((COALESCE(ar.n, 0) > 0) AND (ar.v = ar.n)) AS actions_verified,
            ((pr.review_status = 'IN_REVIEW'::text) OR (pr.diseases_conditions_portal_review_status = 'IN_REVIEW'::text)) AS details_in_review,
            (cr.review_status = 'IN_REVIEW'::text) AS class_in_review,
            (COALESCE(ar.ir, 0) > 0) AS actions_in_review,
            ((COALESCE(pr.updated_at, '-infinity'::timestamp with time zone) > COALESCE(w_1.portal_verified_at, w_1.verified_at, 'infinity'::timestamp with time zone)) OR (COALESCE(cr.updated_at, '-infinity'::timestamp with time zone) > COALESCE(w_1.portal_verified_at, w_1.verified_at, 'infinity'::timestamp with time zone)) OR (COALESCE(ar.ts, '-infinity'::timestamp with time zone) > COALESCE(w_1.portal_verified_at, w_1.verified_at, 'infinity'::timestamp with time zone))) AS changed_after_anchor,
            (pr.product_id IS NOT NULL) AS has_review_row
           FROM ((((base b
             LEFT JOIN regulatory.eaushadhi_product_review pr ON ((pr.product_id = b.product_id)))
             LEFT JOIN regulatory.eaushadhi_product_classification_review cr ON ((cr.product_id = b.product_id)))
             LEFT JOIN ar ON ((ar.product_id = b.product_id)))
             LEFT JOIN wf w_1 ON ((w_1.product_id = b.product_id)))
        ), wr AS (
         SELECT DISTINCT ON (eaushadhi_worker_run.product_id) eaushadhi_worker_run.product_id,
            eaushadhi_worker_run.run_id,
            eaushadhi_worker_run.run_status,
            eaushadhi_worker_run.last_save_outcome,
            eaushadhi_worker_run.started_at
           FROM regulatory.eaushadhi_worker_run
          ORDER BY eaushadhi_worker_run.product_id, eaushadhi_worker_run.started_at DESC
        ), cs AS (
         SELECT eaushadhi_composition_stage.product_id,
            eaushadhi_composition_stage.stage_status,
            eaushadhi_composition_stage.row_version,
            eaushadhi_composition_stage.content_hash,
            eaushadhi_composition_stage.workflow_row_version,
            eaushadhi_composition_stage.governed_line_count,
            eaushadhi_composition_stage.portal_match_count,
            eaushadhi_composition_stage.latest_evidence,
            eaushadhi_composition_stage.portal_verified_by,
            eaushadhi_composition_stage.portal_verified_at,
            eaushadhi_composition_stage.created_by,
            eaushadhi_composition_stage.created_at,
            eaushadhi_composition_stage.updated_by,
            eaushadhi_composition_stage.updated_at
           FROM regulatory.eaushadhi_composition_stage
        ), lt AS (
         SELECT l.product_id,
            l.source_composition_line_id,
            l.review_status,
            l.updated_at,
            l.reviewed_at,
            ((l.selected_ingredient_type_option_id IS NOT NULL) AND (l.selected_ingredient_form_option_id IS NOT NULL) AND (l.selected_part_used_option_id IS NOT NULL) AND (l.selected_measurement_option_id IS NOT NULL)) AS opts_ok,
                CASE
                    WHEN (l.selected_reference_work_term_id IS NOT NULL) THEN regulatory.eaushadhi_ref_mapping_state_v1(l.selected_reference_work_term_id)
                    WHEN (NULLIF(btrim(COALESCE(s.raw_reference_text, ''::text)), ''::text) IS NOT NULL) THEN
                    CASE
                        WHEN (a.id IS NULL) THEN 'MISSING'::text
                        WHEN (a.mapping_status <> 'VERIFIED'::text) THEN 'CANDIDATE'::text
                        ELSE regulatory.eaushadhi_ref_mapping_state_v1(a.controlled_term_id)
                    END
                    ELSE 'MISSING'::text
                END AS term_state,
            c.portal_verified_at AS stage_portal_verified_at
           FROM (((regulatory.eaushadhi_line_review l
             LEFT JOIN regulatory.source_composition_line s ON ((s.id = l.source_composition_line_id)))
             LEFT JOIN LATERAL ( SELECT ca.id,
                    ca.mapping_status,
                    ca.controlled_term_id
                   FROM regulatory.controlled_term_alias ca
                  WHERE ((ca.domain_code = 'REFERENCE_WORK'::text) AND (ca.alias_key = regulatory.normalize_controlled_term_alias(s.raw_reference_text)) AND (ca.mapping_status = ANY (ARRAY['DRAFT'::text, 'VERIFIED'::text])) AND ((ca.effective_from IS NULL) OR (ca.effective_from <= now())) AND ((ca.effective_to IS NULL) OR (ca.effective_to > now())))
                  ORDER BY (ca.mapping_status = 'VERIFIED'::text) DESC, ca.id DESC
                 LIMIT 1) a ON ((NULLIF(btrim(COALESCE(s.raw_reference_text, ''::text)), ''::text) IS NOT NULL)))
             LEFT JOIN cs c ON ((c.product_id = l.product_id)))
        ), lagg AS (
         SELECT lt.product_id,
            (count(*))::integer AS n,
            (count(*) FILTER (WHERE (lt.review_status = 'VERIFIED'::text)))::integer AS v,
            (count(*) FILTER (WHERE (lt.review_status = 'IN_REVIEW'::text)))::integer AS ir,
            (count(*) FILTER (WHERE (lt.opts_ok AND (lt.term_state = 'VERIFIED'::text))))::integer AS complete_n,
            (count(*) FILTER (WHERE (NOT lt.opts_ok)))::integer AS opts_missing,
            (count(*) FILTER (WHERE (lt.term_state = 'VERIFIED'::text)))::integer AS tv,
            (count(*) FILTER (WHERE (lt.term_state = 'CANDIDATE'::text)))::integer AS tc,
            (count(*) FILTER (WHERE (lt.term_state = 'MISSING'::text)))::integer AS tm,
            (count(*) FILTER (WHERE ((lt.review_status = 'VERIFIED'::text) AND (lt.updated_at > COALESCE(lt.stage_portal_verified_at, lt.reviewed_at, 'infinity'::timestamp with time zone)))))::integer AS changed_n
           FROM lt
          GROUP BY lt.product_id
        ), cr_run AS (
         SELECT DISTINCT ON (eaushadhi_composition_run.product_id) eaushadhi_composition_run.product_id,
            eaushadhi_composition_run.run_id,
            eaushadhi_composition_run.run_status,
            eaushadhi_composition_run.armed_at
           FROM regulatory.eaushadhi_composition_run
          ORDER BY eaushadhi_composition_run.product_id, eaushadhi_composition_run.armed_at DESC
        ), cr_active AS (
         SELECT eaushadhi_composition_run.product_id,
            eaushadhi_composition_run.run_id
           FROM regulatory.eaushadhi_composition_run
          WHERE (eaushadhi_composition_run.run_status = ANY (ARRAY['SAVE_ARMED'::text, 'SAVE_CONFIRMED'::text, 'SAVE_AMBIGUOUS'::text]))
        ), qcp AS (
         SELECT q.product_id,
            q.preparation_id,
            q.preparation_status,
            q.row_version,
            q.verified_payload_hash,
            q.draft_payload,
            q.updated_at,
            regulatory.eaushadhi_try_date_v1((q.draft_payload ->> 'study_start_date'::text)) AS d_start,
            regulatory.eaushadhi_try_date_v1((q.draft_payload ->> 'study_end_date'::text)) AS d_end,
            regulatory.eaushadhi_try_date_v1((q.draft_payload ->> 'report_date'::text)) AS d_report,
            COALESCE(NULLIF(btrim((q.draft_payload ->> 'date_basis'::text)), ''::text), ''::text) AS date_basis,
            COALESCE((q.draft_payload ->> 'quality_control_mode'::text), ''::text) AS qc_mode,
            ((q.draft_payload ? 'testing_protocol_term_id'::text) AND (NULLIF((q.draft_payload ->> 'testing_protocol_term_id'::text), ''::text) IS NOT NULL) AND (q.draft_payload ? 'shelf_life_months'::text) AND (NULLIF((q.draft_payload ->> 'shelf_life_months'::text), ''::text) IS NOT NULL) AND (jsonb_typeof((q.draft_payload -> 'batches'::text)) = 'array'::text) AND (jsonb_array_length((q.draft_payload -> 'batches'::text)) > 0)) AS fields_ok,
            (EXISTS ( SELECT 1
                   FROM regulatory.eaushadhi_qc_lab_basis lb
                  WHERE ((lb.preparation_id = q.preparation_id) AND (lb.basis_status = 'PROVISIONALLY_APPROVED'::text)))) AS lab_basis_present,
            ( SELECT bd.binding_id
                   FROM regulatory.eaushadhi_qc_evidence_binding bd
                  WHERE ((bd.preparation_id = q.preparation_id) AND (q.verified_payload_hash IS NOT NULL) AND (bd.verified_payload_hash = q.verified_payload_hash))
                  ORDER BY bd.binding_id DESC
                 LIMIT 1) AS binding_id,
            regulatory.eaushadhi_qc_is_na_v1(regulatory.eaushadhi_class_code_v1(( SELECT b.classification FROM base b WHERE b.product_id = q.product_id)), q.draft_payload) AS is_na,
            ((q.verified_payload_hash IS NOT NULL) AND (encode(extensions.digest(convert_to((q.draft_payload)::text, 'UTF8'::name), 'sha256'::text), 'hex'::text) <> q.verified_payload_hash)) AS payload_drift
           FROM regulatory.eaushadhi_qc_preparation q
        ), qcp2 AS (
         SELECT p.product_id,
            p.preparation_id,
            p.preparation_status,
            p.row_version,
            p.verified_payload_hash,
            p.draft_payload,
            p.updated_at,
            p.d_start,
            p.d_end,
            p.d_report,
            p.date_basis,
            p.qc_mode,
            (CASE WHEN p.is_na THEN regulatory.eaushadhi_qc_na_payload_valid_v1(p.draft_payload) ELSE p.fields_ok END) AS fields_ok,
            p.lab_basis_present,
            p.binding_id,
            p.is_na,
            p.payload_drift,
            (p.is_na OR ((p.d_start IS NOT NULL) AND (p.d_end IS NOT NULL) AND (p.d_report IS NOT NULL) AND (p.d_start <= p.d_end) AND (p.d_end <= p.d_report) AND (p.d_report <= CURRENT_DATE))) AS dates_ok,
            (p.is_na OR ((p.date_basis <> ''::text) AND (upper(p.date_basis) !~ 'ANALYSIS'::text))) AS basis_ok,
                CASE
                    WHEN ((p.preparation_status = 'VERIFIED'::text) AND (p.is_na OR (p.binding_id IS NOT NULL)) AND (NOT p.payload_drift)) THEN (regulatory.eaushadhi_qc_readiness_v1(p.preparation_id) ->> 'status'::text)
                    ELSE NULL::text
                END AS readiness_status
           FROM qcp p
        ), qagg AS (
         SELECT qcp2.product_id,
            (count(*))::integer AS n,
            (count(*) FILTER (WHERE (qcp2.preparation_status = 'VERIFIED'::text)))::integer AS v,
            (count(*) FILTER (WHERE (qcp2.preparation_status = 'REVIEW_REQUIRED'::text)))::integer AS ir,
            (count(*) FILTER (WHERE (qcp2.fields_ok AND qcp2.dates_ok AND qcp2.basis_ok AND ((qcp2.qc_mode <> 'OUT'::text) OR qcp2.lab_basis_present))))::integer AS complete_n,
            (count(*) FILTER (WHERE (NOT qcp2.dates_ok)))::integer AS dates_bad,
            (count(*) FILTER (WHERE (NOT qcp2.basis_ok)))::integer AS basis_bad,
            (count(*) FILTER (WHERE ((qcp2.qc_mode = 'OUT'::text) AND (NOT qcp2.lab_basis_present))))::integer AS out_lab_missing,
            (count(*) FILTER (WHERE ((qcp2.preparation_status = 'VERIFIED'::text) AND (qcp2.binding_id IS NULL) AND (NOT qcp2.is_na))))::integer AS unbound,
            (count(*) FILTER (WHERE qcp2.payload_drift))::integer AS drift,
            (count(*) FILTER (WHERE (qcp2.readiness_status = ANY (ARRAY['READY'::text, 'READY_PROVISIONAL'::text]))))::integer AS ready_n,
            (count(*) FILTER (WHERE (qcp2.readiness_status = 'READY_PROVISIONAL'::text)))::integer AS provisional_n,
            (array_agg(qcp2.readiness_status ORDER BY qcp2.readiness_status) FILTER (WHERE (qcp2.readiness_status IS NOT NULL)))[1] AS readiness_status,
            max(qcp2.verified_payload_hash) AS hash,
            max(qcp2.row_version) AS max_row_version
           FROM qcp2
          GROUP BY qcp2.product_id
        ), qs AS (
         SELECT eaushadhi_qc_stage.product_id,
            eaushadhi_qc_stage.stage_status,
            eaushadhi_qc_stage.row_version,
            eaushadhi_qc_stage.content_hash,
            eaushadhi_qc_stage.workflow_row_version,
            eaushadhi_qc_stage.composition_stage_row_version,
            eaushadhi_qc_stage.governed_record_count,
            eaushadhi_qc_stage.portal_match_count,
            eaushadhi_qc_stage.latest_evidence,
            eaushadhi_qc_stage.portal_verified_by,
            eaushadhi_qc_stage.portal_verified_at,
            eaushadhi_qc_stage.created_by,
            eaushadhi_qc_stage.created_at,
            eaushadhi_qc_stage.updated_by,
            eaushadhi_qc_stage.updated_at
           FROM regulatory.eaushadhi_qc_stage
        ), qr AS (
         SELECT DISTINCT ON (eaushadhi_qc_prep_run.product_id) eaushadhi_qc_prep_run.product_id,
            eaushadhi_qc_prep_run.run_id,
            eaushadhi_qc_prep_run.run_status,
            eaushadhi_qc_prep_run.save_outcome,
            eaushadhi_qc_prep_run.armed_at
           FROM regulatory.eaushadhi_qc_prep_run
          ORDER BY eaushadhi_qc_prep_run.product_id, eaushadhi_qc_prep_run.armed_at DESC
        ), qr_active AS (
         SELECT eaushadhi_qc_prep_run.product_id,
            eaushadhi_qc_prep_run.run_id
           FROM regulatory.eaushadhi_qc_prep_run
          WHERE (eaushadhi_qc_prep_run.run_status = ANY (ARRAY['SAVE_ARMED'::text, 'SAVE_CONFIRMED'::text, 'SAVE_AMBIGUOUS'::text, 'SAVE_UNAUTHORIZED'::text, 'SAVE_FOUND_UNAUTHORIZED'::text, 'ROW_MISMATCH'::text, 'DOCUMENT_MISMATCH'::text]))
        ), qr_full AS (
         SELECT DISTINCT eaushadhi_qc_prep_run.product_id
           FROM regulatory.eaushadhi_qc_prep_run
          WHERE (eaushadhi_qc_prep_run.run_status = 'FULLY_VERIFIED'::text)
        ), s AS (
         SELECT b.product_id,
            b.in_dossier_scope,
            b.in_licensed_scope,
            b.lic_class_conflict,
            b.lic_system_conflict,
            b.product_exists,
            b.product_item,
            b.portal_product_name,
            b.dossier_status,
            b.dossier_row_version,
            b.system_of_medicine,
            b.classification,
            b.name_count,
            COALESCE(dr.blocking_reasons, '{}'::text[]) AS dossier_reasons,
            true AS has_resolution,
            0 AS src_lines,
            w_1.review_status AS wf_review,
            w_1.entry_status AS wf_entry,
            w_1.row_version AS wf_rv,
            w_1.verified_at AS wf_verified_at,
            w_1.portal_verified_at AS wf_portal_verified_at,
            COALESCE(g.enabled, false) AS gate_enabled,
            COALESCE(doc.copy_present, false) AS copy_present,
            COALESCE(doc.copy_ok, false) AS copy_ok,
            (lower(btrim(COALESCE(b.classification, ''::text))) = 'proprietary'::text) AS is_proprietary,
            pdc.details_prepared,
            pdc.class_prepared,
            pdc.actions_prepared,
            pdc.details_verified,
            pdc.class_verified,
            pdc.actions_verified,
            pdc.details_in_review,
            pdc.class_in_review,
            pdc.actions_in_review,
            pdc.changed_after_anchor,
            pdc.has_review_row,
            wr.run_id AS wr_run_id,
            wr.run_status AS wr_status,
            wr.last_save_outcome AS wr_last_outcome,
            COALESCE(lagg.n, 0) AS l_n,
            COALESCE(lagg.v, 0) AS l_v,
            COALESCE(lagg.ir, 0) AS l_ir,
            COALESCE(lagg.complete_n, 0) AS l_complete,
            COALESCE(lagg.opts_missing, 0) AS l_opts_missing,
            COALESCE(lagg.tv, 0) AS l_tv,
            COALESCE(lagg.tc, 0) AS l_tc,
            COALESCE(lagg.tm, 0) AS l_tm,
            COALESCE(lagg.changed_n, 0) AS l_changed,
            cs.stage_status AS cs_status,
            cs.row_version AS cs_rv,
            cs.content_hash AS cs_hash,
            cs.portal_verified_at AS cs_pv_at,
            cs.governed_line_count AS cs_governed,
            cs.portal_match_count AS cs_matched,
            COALESCE(jsonb_array_length(
                CASE
                    WHEN (jsonb_typeof(((cs.latest_evidence -> 'planner'::text) -> 'duplicates'::text)) = 'array'::text) THEN ((cs.latest_evidence -> 'planner'::text) -> 'duplicates'::text)
                    ELSE NULL::jsonb
                END), 0) AS cs_dupes,
            COALESCE(jsonb_array_length(
                CASE
                    WHEN (jsonb_typeof(((cs.latest_evidence -> 'planner'::text) -> 'conflicts'::text)) = 'array'::text) THEN ((cs.latest_evidence -> 'planner'::text) -> 'conflicts'::text)
                    ELSE NULL::jsonb
                END), 0) AS cs_conflicts,
            cr_run.run_id AS cr_last_run_id,
            cr_run.run_status AS cr_last_status,
            cr_active.run_id AS cr_active_run_id,
            COALESCE(qagg.n, 0) AS q_n,
            COALESCE(qagg.v, 0) AS q_v,
            COALESCE(qagg.ir, 0) AS q_ir,
            COALESCE(qagg.complete_n, 0) AS q_complete,
            COALESCE(qagg.dates_bad, 0) AS q_dates_bad,
            COALESCE(qagg.basis_bad, 0) AS q_basis_bad,
            COALESCE(qagg.out_lab_missing, 0) AS q_out_lab_missing,
            COALESCE(qagg.unbound, 0) AS q_unbound,
            COALESCE(qagg.drift, 0) AS q_drift,
            COALESCE(qagg.ready_n, 0) AS q_ready,
            COALESCE(qagg.provisional_n, 0) AS q_provisional,
            qagg.readiness_status AS q_readiness_status,
            qagg.hash AS q_hash,
            qagg.max_row_version AS q_rv,
            qs.stage_status AS qs_status,
            qs.row_version AS qs_rv,
            qs.portal_verified_at AS qs_pv_at,
            qr.run_id AS qr_last_run_id,
            qr.run_status AS qr_last_status,
            qr.save_outcome AS qr_last_save_outcome,
            qr_active.run_id AS qr_active_run_id,
            (qr_full.product_id IS NOT NULL) AS qr_fully_verified
           FROM (((((((((((((((base b
             LEFT JOIN dr ON ((dr.product_id = b.product_id)))
             LEFT JOIN wf w_1 ON ((w_1.product_id = b.product_id)))
             LEFT JOIN gate g ON ((g.product_id = b.product_id)))
             LEFT JOIN doc ON ((doc.product_id = b.product_id)))
             LEFT JOIN pdc ON ((pdc.pdc_pid = b.product_id)))
             LEFT JOIN wr ON ((wr.product_id = b.product_id)))
             LEFT JOIN lagg ON ((lagg.product_id = b.product_id)))
             LEFT JOIN cs ON ((cs.product_id = b.product_id)))
             LEFT JOIN cr_run ON ((cr_run.product_id = b.product_id)))
             LEFT JOIN cr_active ON ((cr_active.product_id = b.product_id)))
             LEFT JOIN qagg ON ((qagg.product_id = b.product_id)))
             LEFT JOIN qs ON ((qs.product_id = b.product_id)))
             LEFT JOIN qr ON ((qr.product_id = b.product_id)))
             LEFT JOIN qr_active ON ((qr_active.product_id = b.product_id)))
             LEFT JOIN qr_full ON ((qr_full.product_id = b.product_id)))
        ), x AS (
         SELECT s.product_id,
            s.in_dossier_scope,
            s.in_licensed_scope,
            s.lic_class_conflict,
            s.lic_system_conflict,
            s.product_exists,
            s.product_item,
            s.portal_product_name,
            s.dossier_status,
            s.dossier_row_version,
            s.system_of_medicine,
            s.classification,
            s.name_count,
            s.dossier_reasons,
            s.has_resolution,
            s.src_lines,
            s.wf_review,
            s.wf_entry,
            s.wf_rv,
            s.wf_verified_at,
            s.wf_portal_verified_at,
            s.gate_enabled,
            s.copy_present,
            s.copy_ok,
            s.is_proprietary,
            s.details_prepared,
            s.class_prepared,
            s.actions_prepared,
            s.details_verified,
            s.class_verified,
            s.actions_verified,
            s.details_in_review,
            s.class_in_review,
            s.actions_in_review,
            s.changed_after_anchor,
            s.has_review_row,
            s.wr_run_id,
            s.wr_status,
            s.wr_last_outcome,
            s.l_n,
            s.l_v,
            s.l_ir,
            s.l_complete,
            s.l_opts_missing,
            s.l_tv,
            s.l_tc,
            s.l_tm,
            s.l_changed,
            s.cs_status,
            s.cs_rv,
            s.cs_hash,
            s.cs_pv_at,
            s.cs_governed,
            s.cs_matched,
            s.cs_dupes,
            s.cs_conflicts,
            s.cr_last_run_id,
            s.cr_last_status,
            s.cr_active_run_id,
            s.q_n,
            s.q_v,
            s.q_ir,
            s.q_complete,
            s.q_dates_bad,
            s.q_basis_bad,
            s.q_out_lab_missing,
            s.q_unbound,
            s.q_drift,
            s.q_ready,
            s.q_provisional,
            s.q_readiness_status,
            s.q_hash,
            s.q_rv,
            s.qs_status,
            s.qs_rv,
            s.qs_pv_at,
            s.qr_last_run_id,
            s.qr_last_status,
            s.qr_last_save_outcome,
            s.qr_active_run_id,
            s.qr_fully_verified,
            ((
                CASE
                    WHEN s.details_prepared THEN 1
                    ELSE 0
                END +
                CASE
                    WHEN s.class_prepared THEN 1
                    ELSE 0
                END) +
                CASE
                    WHEN s.actions_prepared THEN 1
                    ELSE 0
                END) AS pd_complete,
            ((
                CASE
                    WHEN s.details_verified THEN 1
                    ELSE 0
                END +
                CASE
                    WHEN s.class_verified THEN 1
                    ELSE 0
                END) +
                CASE
                    WHEN s.actions_verified THEN 1
                    ELSE 0
                END) AS pd_verified,
            ((
                CASE
                    WHEN s.details_in_review THEN 1
                    ELSE 0
                END +
                CASE
                    WHEN s.class_in_review THEN 1
                    ELSE 0
                END) +
                CASE
                    WHEN s.actions_in_review THEN 1
                    ELSE 0
                END) AS pd_in_review,
            (NOT (EXISTS ( SELECT 1
                   FROM unnest(s.dossier_reasons) r(r)
                  WHERE (r.r <> 'APPROVED_PRODUCT_COPY_MISSING'::text)))) AS pd_dossier_ok,
            (COALESCE(s.cs_status, ''::text) = 'PORTAL_VERIFIED'::text) AS cp_pv,
            ((COALESCE(s.qs_status, ''::text) = 'PORTAL_VERIFIED'::text) OR s.qr_fully_verified) AS qc_pv,
            (COALESCE(s.wf_entry, ''::text) = ANY (ARRAY['PORTAL_VERIFIED'::text, 'SUBMITTED'::text])) AS pd_pv,
            (s.product_exists AND s.in_dossier_scope AND s.in_licensed_scope AND (s.name_count <= 1) AND (NOT s.lic_class_conflict) AND (NOT s.lic_system_conflict)) AS id_ok,
            CASE
                WHEN s.copy_ok THEN 1
                ELSE 0
            END AS att_complete,
            1 AS att_required,
            s.l_n AS cp_required
           FROM s
        ), y AS (
         SELECT x.product_id,
            x.in_dossier_scope,
            x.in_licensed_scope,
            x.lic_class_conflict,
            x.lic_system_conflict,
            x.product_exists,
            x.product_item,
            x.portal_product_name,
            x.dossier_status,
            x.dossier_row_version,
            x.system_of_medicine,
            x.classification,
            x.name_count,
            x.dossier_reasons,
            x.has_resolution,
            x.src_lines,
            x.wf_review,
            x.wf_entry,
            x.wf_rv,
            x.wf_verified_at,
            x.wf_portal_verified_at,
            x.gate_enabled,
            x.copy_present,
            x.copy_ok,
            x.is_proprietary,
            x.details_prepared,
            x.class_prepared,
            x.actions_prepared,
            x.details_verified,
            x.class_verified,
            x.actions_verified,
            x.details_in_review,
            x.class_in_review,
            x.actions_in_review,
            x.changed_after_anchor,
            x.has_review_row,
            x.wr_run_id,
            x.wr_status,
            x.wr_last_outcome,
            x.l_n,
            x.l_v,
            x.l_ir,
            x.l_complete,
            x.l_opts_missing,
            x.l_tv,
            x.l_tc,
            x.l_tm,
            x.l_changed,
            x.cs_status,
            x.cs_rv,
            x.cs_hash,
            x.cs_pv_at,
            x.cs_governed,
            x.cs_matched,
            x.cs_dupes,
            x.cs_conflicts,
            x.cr_last_run_id,
            x.cr_last_status,
            x.cr_active_run_id,
            x.q_n,
            x.q_v,
            x.q_ir,
            x.q_complete,
            x.q_dates_bad,
            x.q_basis_bad,
            x.q_out_lab_missing,
            x.q_unbound,
            x.q_drift,
            x.q_ready,
            x.q_provisional,
            x.q_readiness_status,
            x.q_hash,
            x.q_rv,
            x.qs_status,
            x.qs_rv,
            x.qs_pv_at,
            x.qr_last_run_id,
            x.qr_last_status,
            x.qr_last_save_outcome,
            x.qr_active_run_id,
            x.qr_fully_verified,
            x.pd_complete,
            x.pd_verified,
            x.pd_in_review,
            x.pd_dossier_ok,
            x.cp_pv,
            x.qc_pv,
            x.pd_pv,
            x.id_ok,
            x.att_complete,
            x.att_required,
            x.cp_required,
            ((x.pd_complete = 3) AND x.pd_dossier_ok) AS pd_prepared,
            ((x.l_n > 0) AND (x.l_complete = x.l_n) AND (NOT (EXISTS ( SELECT 1
                   FROM regulatory.formulation_version rv
                  WHERE ((rv.product_id = x.product_id) AND (rv.status = 'DRAFT'::text) AND (rv.authority_type = 'WORKING_DRAFT'::text)))))) AS cp_prepared,
            ((x.q_n > 0) AND (x.q_complete = x.q_n)) AS qc_prepared,
            ((COALESCE(x.wf_review, ''::text) = 'VERIFIED'::text) AND ((NOT (x.details_verified AND x.class_verified AND x.actions_verified)) OR x.changed_after_anchor)) AS pd_stale,
            (x.cp_pv AND (x.l_changed > 0)) AS cp_changed_after_pv,
            ((NOT x.cp_pv) AND (x.l_v > 0) AND (x.l_changed > 0)) AS cp_stale_pre_pv,
            (x.q_drift > 0) AS qc_stale,
                CASE
                    WHEN (x.l_n = 0) THEN 'NOT_STARTED'::text
                    WHEN (x.l_tm > 0) THEN 'MISSING_MAPPING'::text
                    WHEN (x.l_tc > 0) THEN 'CANDIDATE_ONLY'::text
                    ELSE 'VERIFIED'::text
                END AS terminology_status
           FROM x
        ), y2 AS (
         SELECT y.product_id,
            y.in_dossier_scope,
            y.in_licensed_scope,
            y.lic_class_conflict,
            y.lic_system_conflict,
            y.product_exists,
            y.product_item,
            y.portal_product_name,
            y.dossier_status,
            y.dossier_row_version,
            y.system_of_medicine,
            y.classification,
            y.name_count,
            y.dossier_reasons,
            y.has_resolution,
            y.src_lines,
            y.wf_review,
            y.wf_entry,
            y.wf_rv,
            y.wf_verified_at,
            y.wf_portal_verified_at,
            y.gate_enabled,
            y.copy_present,
            y.copy_ok,
            y.is_proprietary,
            y.details_prepared,
            y.class_prepared,
            y.actions_prepared,
            y.details_verified,
            y.class_verified,
            y.actions_verified,
            y.details_in_review,
            y.class_in_review,
            y.actions_in_review,
            y.changed_after_anchor,
            y.has_review_row,
            y.wr_run_id,
            y.wr_status,
            y.wr_last_outcome,
            y.l_n,
            y.l_v,
            y.l_ir,
            y.l_complete,
            y.l_opts_missing,
            y.l_tv,
            y.l_tc,
            y.l_tm,
            y.l_changed,
            y.cs_status,
            y.cs_rv,
            y.cs_hash,
            y.cs_pv_at,
            y.cs_governed,
            y.cs_matched,
            y.cs_dupes,
            y.cs_conflicts,
            y.cr_last_run_id,
            y.cr_last_status,
            y.cr_active_run_id,
            y.q_n,
            y.q_v,
            y.q_ir,
            y.q_complete,
            y.q_dates_bad,
            y.q_basis_bad,
            y.q_out_lab_missing,
            y.q_unbound,
            y.q_drift,
            y.q_ready,
            y.q_provisional,
            y.q_readiness_status,
            y.q_hash,
            y.q_rv,
            y.qs_status,
            y.qs_rv,
            y.qs_pv_at,
            y.qr_last_run_id,
            y.qr_last_status,
            y.qr_last_save_outcome,
            y.qr_active_run_id,
            y.qr_fully_verified,
            y.pd_complete,
            y.pd_verified,
            y.pd_in_review,
            y.pd_dossier_ok,
            y.cp_pv,
            y.qc_pv,
            y.pd_pv,
            y.id_ok,
            y.att_complete,
            y.att_required,
            y.cp_required,
            y.pd_prepared,
            y.cp_prepared,
            y.qc_prepared,
            y.pd_stale,
            y.cp_changed_after_pv,
            y.cp_stale_pre_pv,
            y.qc_stale,
            y.terminology_status,
                CASE
                    WHEN y.pd_prepared THEN 'PREPARED'::text
                    WHEN (NOT y.has_review_row) THEN 'NOT_STARTED'::text
                    ELSE 'IN_PREPARATION'::text
                END AS pd_prep,
                CASE
                    WHEN (y.l_n = 0) THEN 'NOT_STARTED'::text
                    WHEN y.cp_prepared THEN 'PREPARED'::text
                    ELSE 'IN_PREPARATION'::text
                END AS cp_prep,
                CASE
                    WHEN (y.q_n = 0) THEN 'NOT_STARTED'::text
                    WHEN y.qc_prepared THEN 'PREPARED'::text
                    ELSE 'IN_PREPARATION'::text
                END AS qc_prep,
                CASE
                    WHEN y.pd_stale THEN 'STALE'::text
                    WHEN ((y.pd_verified = 3) AND (COALESCE(y.wf_review, ''::text) = 'VERIFIED'::text)) THEN 'APPROVED'::text
                    WHEN ((y.pd_in_review > 0) OR (y.pd_verified = 3)) THEN 'PENDING_APPROVAL'::text
                    WHEN (y.pd_verified > 0) THEN 'PARTIALLY_APPROVED'::text
                    ELSE 'NOT_VERIFIED'::text
                END AS pd_approval,
                CASE
                    WHEN (y.cp_changed_after_pv OR y.cp_stale_pre_pv) THEN 'STALE'::text
                    WHEN ((y.l_n > 0) AND (y.l_v = y.l_n)) THEN 'APPROVED'::text
                    WHEN (y.l_ir > 0) THEN 'PENDING_APPROVAL'::text
                    WHEN (y.l_v > 0) THEN 'PARTIALLY_APPROVED'::text
                    ELSE 'NOT_VERIFIED'::text
                END AS cp_approval,
                CASE
                    WHEN y.qc_stale THEN 'STALE'::text
                    WHEN ((y.q_n > 0) AND (y.q_v = y.q_n)) THEN 'APPROVED'::text
                    WHEN (y.q_ir > 0) THEN 'PENDING_APPROVAL'::text
                    WHEN (y.q_v > 0) THEN 'PARTIALLY_APPROVED'::text
                    ELSE 'NOT_VERIFIED'::text
                END AS qc_approval,
            COALESCE(y.wf_entry, 'NOT_STARTED'::text) AS pd_portal_status,
            COALESCE(y.cs_status, 'NOT_STARTED'::text) AS cp_portal_status,
                CASE
                    WHEN y.qc_pv THEN 'PORTAL_VERIFIED'::text
                    WHEN (y.qr_last_status = 'ROW_VERIFIED_DOCUMENT_NOT_VERIFIED'::text) THEN 'ROW_VERIFIED_DOCUMENT_PENDING'::text
                    WHEN (y.qr_last_status = 'SAVE_CONFIRMED'::text) THEN 'SAVE_CONFIRMED_PENDING_VERIFICATION'::text
                    WHEN (y.qr_last_status = 'SAVE_ARMED'::text) THEN 'IN_PROGRESS'::text
                    WHEN (y.qr_last_status IS NOT NULL) THEN y.qr_last_status
                    ELSE COALESCE(y.qs_status, 'NOT_STARTED'::text)
                END AS qc_portal_status
           FROM y
        ), z AS (
         SELECT y2.product_id,
            y2.in_dossier_scope,
            y2.in_licensed_scope,
            y2.lic_class_conflict,
            y2.lic_system_conflict,
            y2.product_exists,
            y2.product_item,
            y2.portal_product_name,
            y2.dossier_status,
            y2.dossier_row_version,
            y2.system_of_medicine,
            y2.classification,
            y2.name_count,
            y2.dossier_reasons,
            y2.has_resolution,
            y2.src_lines,
            y2.wf_review,
            y2.wf_entry,
            y2.wf_rv,
            y2.wf_verified_at,
            y2.wf_portal_verified_at,
            y2.gate_enabled,
            y2.copy_present,
            y2.copy_ok,
            y2.is_proprietary,
            y2.details_prepared,
            y2.class_prepared,
            y2.actions_prepared,
            y2.details_verified,
            y2.class_verified,
            y2.actions_verified,
            y2.details_in_review,
            y2.class_in_review,
            y2.actions_in_review,
            y2.changed_after_anchor,
            y2.has_review_row,
            y2.wr_run_id,
            y2.wr_status,
            y2.wr_last_outcome,
            y2.l_n,
            y2.l_v,
            y2.l_ir,
            y2.l_complete,
            y2.l_opts_missing,
            y2.l_tv,
            y2.l_tc,
            y2.l_tm,
            y2.l_changed,
            y2.cs_status,
            y2.cs_rv,
            y2.cs_hash,
            y2.cs_pv_at,
            y2.cs_governed,
            y2.cs_matched,
            y2.cs_dupes,
            y2.cs_conflicts,
            y2.cr_last_run_id,
            y2.cr_last_status,
            y2.cr_active_run_id,
            y2.q_n,
            y2.q_v,
            y2.q_ir,
            y2.q_complete,
            y2.q_dates_bad,
            y2.q_basis_bad,
            y2.q_out_lab_missing,
            y2.q_unbound,
            y2.q_drift,
            y2.q_ready,
            y2.q_provisional,
            y2.q_readiness_status,
            y2.q_hash,
            y2.q_rv,
            y2.qs_status,
            y2.qs_rv,
            y2.qs_pv_at,
            y2.qr_last_run_id,
            y2.qr_last_status,
            y2.qr_last_save_outcome,
            y2.qr_active_run_id,
            y2.qr_fully_verified,
            y2.pd_complete,
            y2.pd_verified,
            y2.pd_in_review,
            y2.pd_dossier_ok,
            y2.cp_pv,
            y2.qc_pv,
            y2.pd_pv,
            y2.id_ok,
            y2.att_complete,
            y2.att_required,
            y2.cp_required,
            y2.pd_prepared,
            y2.cp_prepared,
            y2.qc_prepared,
            y2.pd_stale,
            y2.cp_changed_after_pv,
            y2.cp_stale_pre_pv,
            y2.qc_stale,
            y2.terminology_status,
            y2.pd_prep,
            y2.cp_prep,
            y2.qc_prep,
            y2.pd_approval,
            y2.cp_approval,
            y2.qc_approval,
            y2.pd_portal_status,
            y2.cp_portal_status,
            y2.qc_portal_status,
            ARRAY( SELECT ('IDENTITY:'::text || c.c)
                   FROM unnest(ARRAY[
                        CASE
                            WHEN (NOT y2.product_exists) THEN 'PRODUCT_RECORD_MISSING'::text
                            ELSE NULL::text
                        END,
                        CASE
                            WHEN (NOT y2.in_dossier_scope) THEN 'NOT_IN_DOSSIER_SCOPE'::text
                            ELSE NULL::text
                        END,
                        CASE
                            WHEN (NOT y2.in_licensed_scope) THEN 'NOT_LICENSED_CLASSIFICATION'::text
                            ELSE NULL::text
                        END,
                        CASE
                            WHEN (y2.name_count > 1) THEN 'AMBIGUOUS_PRODUCT_NAME'::text
                            ELSE NULL::text
                        END,
                        CASE
                            WHEN y2.lic_class_conflict THEN 'LICENSED_CLASSIFICATION_CONFLICT'::text
                            ELSE NULL::text
                        END,
                        CASE
                            WHEN y2.lic_system_conflict THEN 'LICENSED_SYSTEM_OF_MEDICINE_CONFLICT'::text
                            ELSE NULL::text
                        END]) c(c)
                  WHERE (c.c IS NOT NULL)) AS id_blockers,
            ARRAY( SELECT c.c
                   FROM unnest(ARRAY[
                        CASE
                            WHEN (NOT y2.copy_present) THEN 'MISSING_DATA:APPROVED_PRODUCT_COPY_MISSING'::text
                            ELSE NULL::text
                        END,
                        CASE
                            WHEN (y2.copy_present AND (NOT y2.copy_ok)) THEN 'MISSING_DATA:ATTACHMENT_INTEGRITY_UNVERIFIED'::text
                            ELSE NULL::text
                        END]) c(c)
                  WHERE (c.c IS NOT NULL)
                  GROUP BY c.c) AS att_blockers,
            ARRAY( SELECT q.b
                   FROM ( SELECT ('MISSING_DATA:'::text || r.r) AS b
                           FROM unnest(y2.dossier_reasons) r(r)
                          WHERE (r.r <> 'APPROVED_PRODUCT_COPY_MISSING'::text)
                        UNION ALL
                         SELECT 'MISSING_DATA:DETAILS_REVIEW_INCOMPLETE'::text AS text
                          WHERE (NOT y2.details_prepared)
                        UNION ALL
                         SELECT 'MISSING_DATA:CLASSIFICATION_REVIEW_INCOMPLETE'::text AS text
                          WHERE (NOT y2.class_prepared)
                        UNION ALL
                         SELECT 'MISSING_DATA:ACTIONS_MISSING'::text AS text
                          WHERE (NOT y2.actions_prepared)
                        UNION ALL
                         SELECT 'PENDING_VERIFICATION:PRODUCT_DETAILS_AWAITING_REVIEW'::text AS text
                          WHERE (y2.pd_prepared AND (y2.pd_approval = ANY (ARRAY['NOT_VERIFIED'::text, 'PARTIALLY_APPROVED'::text])))
                        UNION ALL
                         SELECT 'PENDING_APPROVAL:PRODUCT_DETAILS_AWAITING_APPROVER'::text AS text
                          WHERE (y2.pd_prepared AND (y2.pd_approval = 'PENDING_APPROVAL'::text))
                        UNION ALL
                         SELECT 'STALE:PRODUCT_DETAILS_APPROVAL_STALE'::text AS text
                          WHERE (y2.pd_approval = 'STALE'::text)
                        UNION ALL
                         SELECT 'EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED'::text AS text
                          WHERE ((y2.wr_status = 'RUNNING'::text) AND (upper(COALESCE(y2.wr_last_outcome, ''::text)) = 'AMBIGUOUS'::text))
                        UNION ALL
                         SELECT 'IN_FLIGHT:ACTIVE_RUN'::text AS text
                          WHERE ((y2.wr_status = ANY (ARRAY['RUNNING'::text, 'ENTERED'::text])) AND (upper(COALESCE(y2.wr_last_outcome, ''::text)) <> 'AMBIGUOUS'::text))
                        UNION ALL
                         SELECT 'EXECUTION:FINAL_SUBMIT_NOT_AUTHORIZED'::text AS text
                          WHERE (y2.wf_entry = 'SUBMITTED'::text)) q
                  GROUP BY q.b) AS pd_blockers,
            ARRAY( SELECT q.b
                   FROM ( SELECT 'MISSING_DATA:COMPOSITION_NOT_ENTERED'::text AS b
                          WHERE (y2.l_n = 0)
                        UNION ALL
                         SELECT 'PENDING_VERIFICATION:COMPOSITION_REVISION_OPEN'::text AS text
                          WHERE (EXISTS ( SELECT 1
                                   FROM regulatory.formulation_version rv
                                  WHERE ((rv.product_id = y2.product_id) AND (rv.status = 'DRAFT'::text) AND (rv.authority_type = 'WORKING_DRAFT'::text))))
                        UNION ALL
                         SELECT 'MISSING_DATA:COMPOSITION_LINE_OPTIONS_INCOMPLETE'::text AS text
                          WHERE (y2.l_opts_missing > 0)
                        UNION ALL
                         SELECT 'MISSING_DATA:TERMINOLOGY_MAPPING_MISSING'::text AS text
                          WHERE ((y2.l_n > 0) AND (y2.l_tm > 0))
                        UNION ALL
                         SELECT 'PENDING_VERIFICATION:TERMINOLOGY_MAPPING_CANDIDATE_ONLY'::text AS text
                          WHERE ((y2.l_n > 0) AND (y2.l_tc > 0))
                        UNION ALL
                         SELECT 'PENDING_VERIFICATION:COMPOSITION_AWAITING_REVIEW'::text AS text
                          WHERE (y2.cp_prepared AND (y2.cp_approval = ANY (ARRAY['NOT_VERIFIED'::text, 'PARTIALLY_APPROVED'::text])))
                        UNION ALL
                         SELECT 'PENDING_APPROVAL:COMPOSITION_AWAITING_APPROVER'::text AS text
                          WHERE (y2.cp_prepared AND (y2.cp_approval = 'PENDING_APPROVAL'::text))
                        UNION ALL
                         SELECT 'STALE:COMPOSITION_APPROVAL_STALE'::text AS text
                          WHERE y2.cp_stale_pre_pv
                        UNION ALL
                         SELECT 'STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION'::text AS text
                          WHERE y2.cp_changed_after_pv
                        UNION ALL
                         SELECT 'EXECUTION:DUPLICATE_PORTAL_ROW'::text AS text
                          WHERE (y2.cs_dupes > 0)
                        UNION ALL
                         SELECT 'EXECUTION:PORTAL_ROW_CONFLICT'::text AS text
                          WHERE (y2.cs_conflicts > 0)
                        UNION ALL
                         SELECT 'EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED'::text AS text
                          WHERE (y2.cr_last_status = 'SAVE_AMBIGUOUS'::text)
                        UNION ALL
                         SELECT 'IN_FLIGHT:ACTIVE_RUN'::text AS text
                          WHERE ((y2.cr_active_run_id IS NOT NULL) AND (y2.cr_last_status <> 'SAVE_AMBIGUOUS'::text))) q
                  GROUP BY q.b) AS cp_blockers,
            ARRAY( SELECT q.b
                   FROM ( SELECT 'MISSING_DATA:QC_PREPARATION_MISSING'::text AS b
                          WHERE (y2.q_n = 0)
                        UNION ALL
                         SELECT 'MISSING_DATA:QC_DATES_INVALID_OR_MISSING'::text AS text
                          WHERE (y2.q_dates_bad > 0)
                        UNION ALL
                         SELECT 'MISSING_DATA:QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED'::text AS text
                          WHERE (y2.q_basis_bad > 0)
                        UNION ALL
                         SELECT 'MISSING_DATA:QC_OUT_LAB_EVIDENCE_MISSING'::text AS text
                          WHERE (y2.q_out_lab_missing > 0)
                        UNION ALL
                         SELECT 'MISSING_DATA:QC_FIELDS_INCOMPLETE'::text AS text
                          WHERE ((y2.q_n > 0) AND (y2.q_complete < y2.q_n) AND (y2.q_dates_bad = 0) AND (y2.q_basis_bad = 0) AND (y2.q_out_lab_missing = 0))
                        UNION ALL
                         SELECT 'MISSING_DATA:QC_REPORT_EVIDENCE_NOT_BOUND'::text AS text
                          WHERE (y2.q_unbound > 0)
                        UNION ALL
                         SELECT 'STALE:QC_PAYLOAD_CHANGED_AFTER_VERIFICATION'::text AS text
                          WHERE (y2.q_drift > 0)
                        UNION ALL
                         SELECT 'PENDING_VERIFICATION:QC_AWAITING_REVIEW'::text AS text
                          WHERE (y2.qc_prepared AND (y2.qc_approval = ANY (ARRAY['NOT_VERIFIED'::text, 'PARTIALLY_APPROVED'::text])))
                        UNION ALL
                         SELECT 'PENDING_APPROVAL:QC_AWAITING_APPROVER'::text AS text
                          WHERE (y2.qc_prepared AND (y2.qc_approval = 'PENDING_APPROVAL'::text))
                        UNION ALL
                         SELECT 'PENDING_VERIFICATION:QC_READINESS_NOT_MET'::text AS text
                          WHERE (y2.qc_prepared AND (y2.qc_approval = 'APPROVED'::text) AND (y2.q_ready < y2.q_n) AND (y2.q_unbound = 0))
                        UNION ALL
                         SELECT 'EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED'::text AS text
                          WHERE ((y2.qr_last_status = 'SAVE_AMBIGUOUS'::text) OR ((upper(COALESCE(y2.qr_last_save_outcome, ''::text)) = 'AMBIGUOUS'::text) AND (y2.qr_last_status <> 'FULLY_VERIFIED'::text) AND (NOT y2.qc_pv)))
                        UNION ALL
                         SELECT ('EXECUTION:'::text || y2.qr_last_status)
                          WHERE (y2.qr_last_status = ANY (ARRAY['SAVE_UNAUTHORIZED'::text, 'SAVE_FOUND_UNAUTHORIZED'::text, 'ROW_MISMATCH'::text, 'DOCUMENT_MISMATCH'::text]))
                        UNION ALL
                         SELECT 'IN_FLIGHT:ACTIVE_RUN'::text AS text
                          WHERE (y2.qr_last_status = 'SAVE_ARMED'::text)
                        UNION ALL
                         SELECT 'IN_FLIGHT:QC_PORTAL_VERIFICATION_PENDING'::text AS text
                          WHERE ((NOT y2.qc_pv) AND (y2.qr_last_status = ANY (ARRAY['SAVE_CONFIRMED'::text, 'ROW_VERIFIED_DOCUMENT_NOT_VERIFIED'::text])) AND (upper(COALESCE(y2.qr_last_save_outcome, ''::text)) <> 'AMBIGUOUS'::text))) q
                  GROUP BY q.b) AS qc_blockers
           FROM y2
        ), w0 AS (
         SELECT z.product_id,
            z.in_dossier_scope,
            z.in_licensed_scope,
            z.lic_class_conflict,
            z.lic_system_conflict,
            z.product_exists,
            z.product_item,
            z.portal_product_name,
            z.dossier_status,
            z.dossier_row_version,
            z.system_of_medicine,
            z.classification,
            z.name_count,
            z.dossier_reasons,
            z.has_resolution,
            z.src_lines,
            z.wf_review,
            z.wf_entry,
            z.wf_rv,
            z.wf_verified_at,
            z.wf_portal_verified_at,
            z.gate_enabled,
            z.copy_present,
            z.copy_ok,
            z.is_proprietary,
            z.details_prepared,
            z.class_prepared,
            z.actions_prepared,
            z.details_verified,
            z.class_verified,
            z.actions_verified,
            z.details_in_review,
            z.class_in_review,
            z.actions_in_review,
            z.changed_after_anchor,
            z.has_review_row,
            z.wr_run_id,
            z.wr_status,
            z.wr_last_outcome,
            z.l_n,
            z.l_v,
            z.l_ir,
            z.l_complete,
            z.l_opts_missing,
            z.l_tv,
            z.l_tc,
            z.l_tm,
            z.l_changed,
            z.cs_status,
            z.cs_rv,
            z.cs_hash,
            z.cs_pv_at,
            z.cs_governed,
            z.cs_matched,
            z.cs_dupes,
            z.cs_conflicts,
            z.cr_last_run_id,
            z.cr_last_status,
            z.cr_active_run_id,
            z.q_n,
            z.q_v,
            z.q_ir,
            z.q_complete,
            z.q_dates_bad,
            z.q_basis_bad,
            z.q_out_lab_missing,
            z.q_unbound,
            z.q_drift,
            z.q_ready,
            z.q_provisional,
            z.q_readiness_status,
            z.q_hash,
            z.q_rv,
            z.qs_status,
            z.qs_rv,
            z.qs_pv_at,
            z.qr_last_run_id,
            z.qr_last_status,
            z.qr_last_save_outcome,
            z.qr_active_run_id,
            z.qr_fully_verified,
            z.pd_complete,
            z.pd_verified,
            z.pd_in_review,
            z.pd_dossier_ok,
            z.cp_pv,
            z.qc_pv,
            z.pd_pv,
            z.id_ok,
            z.att_complete,
            z.att_required,
            z.cp_required,
            z.pd_prepared,
            z.cp_prepared,
            z.qc_prepared,
            z.pd_stale,
            z.cp_changed_after_pv,
            z.cp_stale_pre_pv,
            z.qc_stale,
            z.terminology_status,
            z.pd_prep,
            z.cp_prep,
            z.qc_prep,
            z.pd_approval,
            z.cp_approval,
            z.qc_approval,
            z.pd_portal_status,
            z.cp_portal_status,
            z.qc_portal_status,
            z.id_blockers,
            z.att_blockers,
            z.pd_blockers,
            z.cp_blockers,
            z.qc_blockers,
            ARRAY( SELECT q.b
                   FROM ( SELECT unnest(((((z.id_blockers || z.att_blockers) || z.pd_blockers) || z.cp_blockers) || z.qc_blockers)) AS b) q
                  GROUP BY q.b
                  ORDER BY q.b) AS all_blockers,
            (z.id_ok AND (z.att_complete = z.att_required) AND z.pd_pv AND z.cp_pv AND z.qc_pv AND (z.pd_approval = 'APPROVED'::text) AND (z.cp_approval = 'APPROVED'::text) AND (z.qc_approval = 'APPROVED'::text)) AS complete_base
           FROM z
        ), w AS (
         SELECT w0.product_id,
            w0.in_dossier_scope,
            w0.in_licensed_scope,
            w0.lic_class_conflict,
            w0.lic_system_conflict,
            w0.product_exists,
            w0.product_item,
            w0.portal_product_name,
            w0.dossier_status,
            w0.dossier_row_version,
            w0.system_of_medicine,
            w0.classification,
            w0.name_count,
            w0.dossier_reasons,
            w0.has_resolution,
            w0.src_lines,
            w0.wf_review,
            w0.wf_entry,
            w0.wf_rv,
            w0.wf_verified_at,
            w0.wf_portal_verified_at,
            w0.gate_enabled,
            w0.copy_present,
            w0.copy_ok,
            w0.is_proprietary,
            w0.details_prepared,
            w0.class_prepared,
            w0.actions_prepared,
            w0.details_verified,
            w0.class_verified,
            w0.actions_verified,
            w0.details_in_review,
            w0.class_in_review,
            w0.actions_in_review,
            w0.changed_after_anchor,
            w0.has_review_row,
            w0.wr_run_id,
            w0.wr_status,
            w0.wr_last_outcome,
            w0.l_n,
            w0.l_v,
            w0.l_ir,
            w0.l_complete,
            w0.l_opts_missing,
            w0.l_tv,
            w0.l_tc,
            w0.l_tm,
            w0.l_changed,
            w0.cs_status,
            w0.cs_rv,
            w0.cs_hash,
            w0.cs_pv_at,
            w0.cs_governed,
            w0.cs_matched,
            w0.cs_dupes,
            w0.cs_conflicts,
            w0.cr_last_run_id,
            w0.cr_last_status,
            w0.cr_active_run_id,
            w0.q_n,
            w0.q_v,
            w0.q_ir,
            w0.q_complete,
            w0.q_dates_bad,
            w0.q_basis_bad,
            w0.q_out_lab_missing,
            w0.q_unbound,
            w0.q_drift,
            w0.q_ready,
            w0.q_provisional,
            w0.q_readiness_status,
            w0.q_hash,
            w0.q_rv,
            w0.qs_status,
            w0.qs_rv,
            w0.qs_pv_at,
            w0.qr_last_run_id,
            w0.qr_last_status,
            w0.qr_last_save_outcome,
            w0.qr_active_run_id,
            w0.qr_fully_verified,
            w0.pd_complete,
            w0.pd_verified,
            w0.pd_in_review,
            w0.pd_dossier_ok,
            w0.cp_pv,
            w0.qc_pv,
            w0.pd_pv,
            w0.id_ok,
            w0.att_complete,
            w0.att_required,
            w0.cp_required,
            w0.pd_prepared,
            w0.cp_prepared,
            w0.qc_prepared,
            w0.pd_stale,
            w0.cp_changed_after_pv,
            w0.cp_stale_pre_pv,
            w0.qc_stale,
            w0.terminology_status,
            w0.pd_prep,
            w0.cp_prep,
            w0.qc_prep,
            w0.pd_approval,
            w0.cp_approval,
            w0.qc_approval,
            w0.pd_portal_status,
            w0.cp_portal_status,
            w0.qc_portal_status,
            w0.id_blockers,
            w0.att_blockers,
            w0.pd_blockers,
            w0.cp_blockers,
            w0.qc_blockers,
            w0.all_blockers,
            w0.complete_base,
            (w0.complete_base AND (cardinality(w0.all_blockers) = 0)) AS is_complete
           FROM w0
        )
 SELECT product_id,
    COALESCE(NULLIF(btrim(product_item), ''::text), ('product '::text || (product_id)::text)) AS canonical_product_name,
    portal_product_name,
    system_of_medicine,
    classification,
    dossier_status,
    dossier_row_version,
    in_dossier_scope,
    in_licensed_scope,
    product_exists,
    name_count,
    id_ok,
    has_resolution,
    src_lines,
    att_required,
    att_complete,
    copy_present,
    copy_ok,
    is_proprietary,
    terminology_status,
    l_n AS line_count,
    l_tv AS terminology_verified_lines,
    l_tc AS terminology_candidate_lines,
    l_tm AS terminology_missing_lines,
    wf_review,
    wf_entry,
    wf_rv,
    gate_enabled,
    pd_prep,
        CASE
            WHEN pd_prepared THEN 'VALID'::text
            ELSE 'INVALID'::text
        END AS pd_validation,
    pd_approval,
    (pd_prepared AND (pd_approval = 'APPROVED'::text) AND id_ok AND copy_ok AND (NOT pd_pv) AND (pd_portal_status = 'NOT_STARTED'::text)) AS pd_portal_ready,
    pd_portal_status,
    3 AS pd_required,
    pd_complete,
    pd_verified,
    pd_in_review,
    pd_blockers,
        CASE
            WHEN (wr_status = ANY (ARRAY['RUNNING'::text, 'ENTERED'::text])) THEN wr_run_id
            ELSE NULL::uuid
        END AS pd_active_run_id,
    COALESCE(wr_last_outcome, wr_status) AS pd_last_outcome,
    wf_portal_verified_at AS pd_portal_verified_at,
        CASE
            WHEN (wr_run_id IS NOT NULL) THEN ('worker_run:'::text || (wr_run_id)::text)
            ELSE NULL::text
        END AS pd_evidence_reference,
    wf_rv AS pd_row_version,
    pd_pv,
    cp_prep,
        CASE
            WHEN cp_prepared THEN 'VALID'::text
            ELSE 'INVALID'::text
        END AS cp_validation,
    cp_approval,
    (cp_prepared AND (cp_approval = 'APPROVED'::text) AND id_ok AND (NOT cp_pv) AND (cr_active_run_id IS NULL) AND (cs_dupes = 0) AND (cs_conflicts = 0) AND (COALESCE(cr_last_status, ''::text) <> 'SAVE_AMBIGUOUS'::text)) AS cp_portal_ready,
    cp_portal_status,
    cp_required,
    l_complete AS cp_complete,
    l_v AS cp_verified,
    l_ir AS cp_in_review,
    cp_blockers,
    cr_active_run_id AS cp_active_run_id,
    cr_last_status AS cp_last_outcome,
    cs_pv_at AS cp_portal_verified_at,
        CASE
            WHEN (cr_last_run_id IS NOT NULL) THEN ('composition_run:'::text || (cr_last_run_id)::text)
            WHEN (cs_status IS NOT NULL) THEN ('composition_stage:'::text || (product_id)::text)
            ELSE NULL::text
        END AS cp_evidence_reference,
    cs_rv AS cp_row_version,
    cs_hash AS cp_content_hash,
    cp_pv,
    cs_governed AS cp_governed_line_count,
    cs_matched AS cp_portal_match_count,
    qc_prep,
        CASE
            WHEN (qc_prepared AND (q_unbound = 0) AND (q_drift = 0)) THEN 'VALID'::text
            ELSE 'INVALID'::text
        END AS qc_validation,
    qc_approval,
    (qc_prepared AND (qc_approval = 'APPROVED'::text) AND id_ok AND (q_unbound = 0) AND (q_drift = 0) AND (q_ready = q_n) AND (NOT qc_pv) AND (qr_active_run_id IS NULL) AND (COALESCE(qr_last_status, ''::text) <> 'SAVE_AMBIGUOUS'::text) AND (NOT ((upper(COALESCE(qr_last_save_outcome, ''::text)) = 'AMBIGUOUS'::text) AND (qr_last_status <> 'FULLY_VERIFIED'::text)))) AS qc_portal_ready,
    qc_portal_status,
    GREATEST(q_n, 1) AS qc_required,
    q_complete AS qc_complete,
    q_v AS qc_verified,
    q_ir AS qc_in_review,
    qc_blockers,
    qr_active_run_id AS qc_active_run_id,
    COALESCE(qr_last_save_outcome, qr_last_status) AS qc_last_outcome,
    qs_pv_at AS qc_portal_verified_at,
        CASE
            WHEN (qr_last_run_id IS NOT NULL) THEN ('qc_prep_run:'::text || (qr_last_run_id)::text)
            ELSE NULL::text
        END AS qc_evidence_reference,
    q_rv AS qc_row_version,
    q_hash AS qc_content_hash,
    qc_pv,
    (q_provisional > 0) AS qc_provisional_lab,
    q_readiness_status AS qc_readiness_status,
    all_blockers AS blockers,
    id_blockers,
    att_blockers,
    is_complete,
        CASE
            WHEN (NOT id_ok) THEN 'IDENTITY_CONFLICT'::text
            WHEN is_complete THEN 'COMPLETE'::text
            WHEN (EXISTS ( SELECT 1
               FROM unnest(w.all_blockers) b(b)
              WHERE ((b.b ~~ 'EXECUTION:%'::text) OR (b.b = 'STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION'::text)))) THEN 'EXECUTION_BLOCKED'::text
            WHEN (EXISTS ( SELECT 1
               FROM unnest(w.all_blockers) b(b)
              WHERE (b.b ~~ 'MISSING_DATA:%'::text))) THEN 'MISSING_DATA'::text
            WHEN (EXISTS ( SELECT 1
               FROM unnest(w.all_blockers) b(b)
              WHERE ((b.b ~~ 'PENDING_VERIFICATION:%'::text) OR (b.b ~~ 'STALE:%'::text)))) THEN 'PENDING_VERIFICATION'::text
            WHEN (EXISTS ( SELECT 1
               FROM unnest(w.all_blockers) b(b)
              WHERE (b.b ~~ 'PENDING_APPROVAL:%'::text))) THEN 'PENDING_APPROVAL'::text
            ELSE 'PORTAL_ENTRY_PENDING'::text
        END AS overall_status,
        CASE
            WHEN ((pd_prep = 'PREPARED'::text) AND (cp_prep = 'PREPARED'::text) AND (qc_prep = 'PREPARED'::text) AND id_ok AND (att_complete = att_required) AND (terminology_status = 'VERIFIED'::text)) THEN 'COMPLETE'::text
            WHEN ((pd_prep = 'NOT_STARTED'::text) AND (cp_prep = 'NOT_STARTED'::text) AND (qc_prep = 'NOT_STARTED'::text) AND (att_complete = 0)) THEN 'NOT_STARTED'::text
            ELSE 'PARTIAL'::text
        END AS source_status,
        CASE
            WHEN (((pd_verified + pd_in_review) = 3) AND (cp_required > 0) AND ((l_v + l_ir) = cp_required) AND (q_n > 0) AND ((q_v + q_ir) = q_n)) THEN 'COMPLETE'::text
            WHEN ((((((pd_verified + pd_in_review) + l_v) + l_ir) + q_v) + q_ir) = 0) THEN 'NOT_STARTED'::text
            ELSE 'PARTIAL'::text
        END AS verification_status,
        CASE
            WHEN (('STALE'::text = pd_approval) OR ('STALE'::text = cp_approval) OR ('STALE'::text = qc_approval)) THEN 'STALE'::text
            WHEN ((pd_approval = 'APPROVED'::text) AND (cp_approval = 'APPROVED'::text) AND (qc_approval = 'APPROVED'::text)) THEN 'COMPLETE'::text
            WHEN ((pd_approval = 'NOT_VERIFIED'::text) AND (cp_approval = 'NOT_VERIFIED'::text) AND (qc_approval = 'NOT_VERIFIED'::text)) THEN 'NOT_STARTED'::text
            ELSE 'PARTIAL'::text
        END AS approval_status,
    (id_ok AND (att_complete = att_required) AND (NOT is_complete) AND pd_prepared AND cp_prepared AND qc_prepared AND (pd_approval = 'APPROVED'::text) AND (cp_approval = 'APPROVED'::text) AND (qc_approval = 'APPROVED'::text) AND (cardinality(all_blockers) = 0)) AS portal_ready,
        CASE
            WHEN (NOT id_ok) THEN 'RESOLVE_PRODUCT_IDENTITY'::text
            WHEN is_complete THEN 'NONE'::text
            WHEN (EXISTS ( SELECT 1
               FROM unnest(w.all_blockers) b(b)
              WHERE ((b.b ~~ 'EXECUTION:%'::text) OR (b.b = 'STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION'::text)))) THEN 'RECONCILE_PORTAL_OUTCOME'::text
            WHEN ((pd_prep <> 'PREPARED'::text) OR (cp_prep <> 'PREPARED'::text) OR (qc_prep <> 'PREPARED'::text)) THEN 'ENTER_PRODUCT_INFORMATION'::text
            WHEN (att_complete < att_required) THEN 'REGISTER_REQUIRED_DOCUMENT'::text
            WHEN (terminology_status = ANY (ARRAY['MISSING_MAPPING'::text, 'CANDIDATE_ONLY'::text])) THEN 'VERIFY_TERMINOLOGY_MAPPING'::text
            WHEN (('STALE'::text = pd_approval) OR ('STALE'::text = cp_approval) OR ('STALE'::text = qc_approval)) THEN 'REVERIFY_CHANGED_CONTENT'::text
            WHEN (('NOT_VERIFIED'::text = pd_approval) OR ('NOT_VERIFIED'::text = cp_approval) OR ('NOT_VERIFIED'::text = qc_approval) OR ('PARTIALLY_APPROVED'::text = pd_approval) OR ('PARTIALLY_APPROVED'::text = cp_approval) OR ('PARTIALLY_APPROVED'::text = qc_approval)) THEN 'SAVE_FOR_REVIEW'::text
            WHEN (('PENDING_APPROVAL'::text = pd_approval) OR ('PENDING_APPROVAL'::text = cp_approval) OR ('PENDING_APPROVAL'::text = qc_approval)) THEN 'APPROVE_BY_DIFFERENT_APPROVER'::text
            WHEN (NOT pd_pv) THEN
            CASE
                WHEN (pd_portal_status = 'NOT_STARTED'::text) THEN 'ENTER_PORTAL_PRODUCT_DETAILS'::text
                ELSE 'VERIFY_PORTAL_PRODUCT_DETAILS'::text
            END
            WHEN (NOT cp_pv) THEN
            CASE
                WHEN (cp_portal_status = 'PARTIAL'::text) THEN 'VERIFY_PORTAL_COMPOSITION'::text
                ELSE 'ENTER_PORTAL_COMPOSITION'::text
            END
            ELSE
            CASE
                WHEN (qc_portal_status = 'NOT_STARTED'::text) THEN 'ENTER_PORTAL_QC_REGISTER'::text
                ELSE 'VERIFY_PORTAL_QC_REGISTER'::text
            END
        END AS next_required_action
   FROM w;
revoke all on regulatory.v_eaushadhi_server_readiness_v1 from public, anon, authenticated;
grant all on regulatory.v_eaushadhi_server_readiness_v1 to postgres;
grant select, insert, update, delete on regulatory.v_eaushadhi_server_readiness_v1 to service_role;

create function regulatory.eaushadhi_readiness_json_v1(r regulatory.v_eaushadhi_server_readiness_v1) returns jsonb
language sql stable set search_path to 'regulatory', 'public', 'pg_temp' as $f$
  select jsonb_build_object(
    'product_id', r.product_id,
    'canonical_product_name', r.canonical_product_name,
    'licence_identity', jsonb_build_object(
        'product_id', r.product_id, 'portal_product_name', r.portal_product_name,
        'in_dossier_scope', r.in_dossier_scope, 'in_licensed_scope', r.in_licensed_scope,
        'product_record_exists', r.product_exists, 'duplicate_name_count', r.name_count,
        'identity_ok', r.id_ok, 'dossier_status', r.dossier_status,
        'approved_product_copy_current', r.copy_present, 'licence_number_source', 'NOT_MODELLED_IN_SCHEMA'),
    'system_of_medicine', r.system_of_medicine,
    'classification', r.classification,
    'source_status', r.source_status,
    'attachment_status', jsonb_build_object(
        'required_count', r.att_required, 'complete_count', r.att_complete,
        'approved_product_copy', case when r.copy_ok then 'REGISTERED' when r.copy_present then 'INTEGRITY_UNVERIFIED' else 'MISSING' end,
        'approved_product_copy_integrity', case when r.copy_ok then 'CLAIMED_DIGEST_ONLY_NOT_BYTE_VERIFIED' else null end,
        'blockers', regulatory.eaushadhi_blockers_json_v1(r.att_blockers)),
    'terminology_status', r.terminology_status,
    'terminology_detail', jsonb_build_object('lines', r.line_count, 'verified', r.terminology_verified_lines,
        'candidate_only', r.terminology_candidate_lines, 'missing', r.terminology_missing_lines),
    'verification_status', r.verification_status,
    'approval_status', r.approval_status,
    'product_details', jsonb_build_object(
        'stage', 'PRODUCT_DETAILS', 'applicable', true, 'preparation_status', r.pd_prep,
        'validation_status', r.pd_validation, 'approval_status', r.pd_approval, 'portal_ready', r.pd_portal_ready,
        'portal_status', r.pd_portal_status, 'required_count', r.pd_required, 'complete_count', r.pd_complete,
        'verified_count', r.pd_verified, 'in_review_count', r.pd_in_review,
        'blockers', regulatory.eaushadhi_blockers_json_v1(r.pd_blockers),
        'active_run_id', r.pd_active_run_id, 'last_outcome', r.pd_last_outcome,
        'portal_verified_at', r.pd_portal_verified_at, 'evidence_reference', r.pd_evidence_reference,
        'row_version', r.pd_row_version, 'content_hash', null,
        'data_ready', r.pd_portal_ready, 'execution_authorized', r.gate_enabled, 'executable', (r.pd_portal_ready and r.gate_enabled)),
    'composition', jsonb_build_object(
        'stage', 'COMPOSITION', 'applicable', true, 'preparation_status', r.cp_prep,
        'validation_status', r.cp_validation, 'approval_status', r.cp_approval, 'portal_ready', r.cp_portal_ready,
        'portal_status', r.cp_portal_status, 'required_count', r.cp_required, 'complete_count', r.cp_complete,
        'verified_count', r.cp_verified, 'in_review_count', r.cp_in_review,
        'blockers', regulatory.eaushadhi_blockers_json_v1(r.cp_blockers),
        'active_run_id', r.cp_active_run_id, 'last_outcome', r.cp_last_outcome,
        'portal_verified_at', r.cp_portal_verified_at, 'evidence_reference', r.cp_evidence_reference,
        'row_version', r.cp_row_version, 'content_hash', r.cp_content_hash,
        'governed_line_count', r.cp_governed_line_count, 'portal_match_count', r.cp_portal_match_count,
        'data_ready', r.cp_portal_ready, 'execution_authorized', r.gate_enabled, 'executable', (r.cp_portal_ready and r.gate_enabled)),
    'qc_register', jsonb_build_object(
        'stage', 'QC_REGISTER', 'applicable', true, 'preparation_status', r.qc_prep,
        'validation_status', r.qc_validation, 'approval_status', r.qc_approval, 'portal_ready', r.qc_portal_ready,
        'portal_status', r.qc_portal_status, 'required_count', r.qc_required, 'complete_count', r.qc_complete,
        'verified_count', r.qc_verified, 'in_review_count', r.qc_in_review,
        'blockers', regulatory.eaushadhi_blockers_json_v1(r.qc_blockers),
        'active_run_id', r.qc_active_run_id, 'last_outcome', r.qc_last_outcome,
        'portal_verified_at', r.qc_portal_verified_at, 'evidence_reference', r.qc_evidence_reference,
        'row_version', r.qc_row_version, 'content_hash', r.qc_content_hash,
        'readiness_status', r.qc_readiness_status, 'provisional_laboratory', r.qc_provisional_lab,
        'data_ready', r.qc_portal_ready, 'execution_authorized', r.gate_enabled, 'executable', (r.qc_portal_ready and r.gate_enabled)),
    'overall_status', r.overall_status,
    'portal_ready', r.portal_ready,
    'blockers', regulatory.eaushadhi_blockers_json_v1(r.blockers),
    'next_required_action', r.next_required_action,
    'row_version', r.wf_rv,
    'content_hash', jsonb_build_object('product_details', null, 'composition', r.cp_content_hash, 'qc_register', r.qc_content_hash),
    'evidence_timestamps', jsonb_build_object('product_details_portal_verified_at', r.pd_portal_verified_at,
        'composition_portal_verified_at', r.cp_portal_verified_at, 'qc_register_portal_verified_at', r.qc_portal_verified_at)
  )
$f$;

-- the product readiness read is now a thin projection of the one readiness view (the document-detail block belonged to the retired support document)
create or replace function public.rpc_eaushadhi_product_readiness_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare v jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: p_product_id must be a positive integer'; end if;
  select regulatory.eaushadhi_readiness_json_v1(r0) || jsonb_build_object('as_of', now()) into v
    from regulatory.v_eaushadhi_server_readiness_v1 r0 where r0.product_id = p_product_id;
  if v is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: product is not part of the licensed product population'; end if;
  return v;
end $f$;

-- the retired support-document functions (production holds them from the 20261221 server release; no data was ever registered through them)
drop function public.rpc_eaushadhi_register_supporting_document_v1(integer, text, text, text, bigint, text, bigint, text, uuid);
drop function public.rpc_eaushadhi_support_doc_byte_check_target_v1(integer, bigint);
drop function public.rpc_eaushadhi_support_doc_record_byte_check_v1(integer, bigint, uuid, uuid, text, text, bigint);
drop function regulatory.eaushadhi_support_doc_record_byte_check_v1(bigint, uuid, text, text, bigint, integer, uuid);
drop function regulatory.eaushadhi_support_doc_state_v1(bigint);
-- and the category: a document purpose that no requirement uses is not kept (the guard above proved there is no row of it)
alter table regulatory.product_document drop constraint product_document_purpose_check;
alter table regulatory.product_document add constraint product_document_purpose_check check (document_purpose = any (array['APPROVED_PRODUCT_COPY'::text, 'LICENSE_SOURCE'::text]));

CREATE OR REPLACE FUNCTION public.rpc_eaushadhi_worklist_v1()
 RETURNS TABLE(product_id integer, product_name text, family text, medicine_class text, queue text, stage_overview text, stage_details text, stage_composition text, stage_actions text, stage_qc text, stage_evidence text, stage_readiness text, stage_portal text, stages_done integer, next_action text, next_stage text, blocking_reason text, composition_lines integer, composition_verified integer, open_issues integer, therapeutic_links integer, last_changed_at timestamp with time zone, last_changed_by uuid, category_name text, subcategory_name text, group_name text, sub_group_name text, source_sheet text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'pg_temp'
AS $function$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  with d as (
    select pd.product_id, coalesce(nullif(btrim(pd.portal_product_name),''), p.item) as pname, p.item,
           df.label as dosage_label, mc.label as mclass, pd.dossier_status, pd.updated_at, pd.updated_by,
           c.category_name as h_cat, sc.subcategory_name as h_subcat, pg.group_name as h_group, sg.sub_group_name as h_subgroup
      from regulatory.product_dossier pd
      join public.products p on p.id=pd.product_id
      left join public.sub_groups sg on sg.id=p.sub_group_id
      left join public.product_groups pg on pg.id=sg.product_group_id
      left join public.sub_categories sc on sc.id=pg.sub_category_id
      left join public.categories c on c.id=sc.category_id
      left join regulatory.controlled_term df on df.id=pd.dosage_form_term_id
      left join regulatory.controlled_term mc on mc.id=pd.medicine_class_term_id
     where pd.scope_decision='IN_SCOPE'),
  src as (select r.product_id, true as matched from regulatory.source_product_resolution r
           where r.resolution_status='VERIFIED' group by r.product_id),
  scl as (select s.matched_product_id as product_id, count(*)::int n,
                 min(regexp_replace(si.file_name,'^PROD ING - ','')) filter (where si.file_name like 'PROD ING - %') fam
            from regulatory.source_composition_line s join regulatory.source_import si on si.id=s.source_import_id
           where s.match_status='AUTO_MATCHED' and s.matched_product_id is not null group by 1),
  lr as (select l.product_id, count(*)::int n, count(*) filter (where l.review_status='VERIFIED')::int v,
                count(*) filter (where l.review_status='IN_REVIEW')::int ir, max(l.updated_at) ts
           from regulatory.eaushadhi_line_review l group by 1),
  ri as (select i.product_id, count(*)::int n from regulatory.reconciliation_issue i where i.status='OPEN' group by 1),
  tg as (select t.product_id, count(*)::int n from public.product_therapeutic_indication t group by 1),
  ar as (select a.product_id, count(*)::int n, count(*) filter (where a.review_status='VERIFIED')::int v,
                count(*) filter (where a.review_status='IN_REVIEW')::int ir from regulatory.eaushadhi_product_action_review a group by 1),
  qp as (select q.product_id, max(q.preparation_status) st, bool_or(exists(select 1 from regulatory.eaushadhi_qc_evidence_binding b
                where b.preparation_id=q.preparation_id)
                or (q.preparation_status='VERIFIED' and regulatory.eaushadhi_qc_is_na_v1(regulatory.eaushadhi_product_class_v1(q.product_id), q.draft_payload))) has_ev from regulatory.eaushadhi_qc_preparation q group by 1),
  qr as (select r.product_id, bool_or(r.run_status='SAVE_CONFIRMED') confirmed from regulatory.eaushadhi_qc_prep_run r group by 1),
  s as (
    select d.*, w.review_status wf_rs, w.entry_status wf_es, w.updated_at wf_ts, w.updated_by wf_by,
           pr.review_status pr_rs, pc.review_status pc_rs, cs.stage_status cs_st,
           coalesce(scl.n,0) scl_n, scl.fam, coalesce(lr.n,0) lr_n, coalesce(lr.v,0) lr_v, coalesce(lr.ir,0) lr_ir,
           coalesce(ri.n,0) ri_n, coalesce(tg.n,0) tg_n, coalesce(ar.n,0) ar_n, coalesce(ar.v,0) ar_v, coalesce(ar.ir,0) ar_ir,
           qp.st qp_st, coalesce(qp.has_ev,false) has_ev, coalesce(qr.confirmed,false) qc_saved,
           coalesce(src.matched,false) or coalesce(scl.n,0)>0 or w.product_id is not null or coalesce(lr.n,0)>0 has_src
      from d
      left join regulatory.eaushadhi_product_workflow w on w.product_id=d.product_id
      left join regulatory.eaushadhi_product_review pr on pr.product_id=d.product_id
      left join regulatory.eaushadhi_product_classification_review pc on pc.product_id=d.product_id
      left join regulatory.eaushadhi_composition_stage cs on cs.product_id=d.product_id
      left join src on src.product_id=d.product_id left join scl on scl.product_id=d.product_id
      left join lr on lr.product_id=d.product_id left join ri on ri.product_id=d.product_id
      left join tg on tg.product_id=d.product_id left join ar on ar.product_id=d.product_id
      left join qp on qp.product_id=d.product_id left join qr on qr.product_id=d.product_id),
  st as (
    select s.*,
      case when s.dossier_status='BLOCKED' then 'NEEDS_FIX' when not s.has_src then 'NO_DATA'
           when s.wf_rs is null then 'TODO' else 'DONE' end ov,
      case when s.pr_rs is null then 'NOT_STARTED' when s.pr_rs='VERIFIED' and s.pc_rs='VERIFIED' then 'DONE'
           when s.pr_rs='IN_REVIEW' or s.pc_rs='IN_REVIEW' then 'IN_REVIEW' else 'TODO' end dt,
      case when s.cs_st='PORTAL_VERIFIED' or (s.lr_n>0 and s.lr_v=s.lr_n) then 'DONE' when s.ri_n>0 then 'NEEDS_FIX'
           when s.lr_n=0 and s.scl_n=0 then 'NO_DATA' when s.lr_n=0 then 'NOT_STARTED'
           when s.lr_ir>0 then 'IN_REVIEW' else 'TODO' end cp,
      case when s.ar_n>0 and s.ar_v=s.ar_n then 'DONE' when s.ar_ir>0 then 'IN_REVIEW' when s.ar_n>0 then 'TODO'
           when s.tg_n>0 then 'NOT_STARTED' else 'NO_DATA' end ac,
      case when s.qp_st='VERIFIED' then 'DONE' when s.qp_st is null then 'NO_DATA' else 'TODO' end qc,
      case when s.has_ev then 'DONE' when s.qp_st is null then 'NO_DATA' else 'TODO' end ev
    from s),
  st2 as (
    select st.*,
      case when st.dt='DONE' and st.cp='DONE' and st.ac='DONE' and st.qc='DONE' and st.ev='DONE' then 'DONE' else 'NOT_STARTED' end rd,
      case when st.wf_es='PORTAL_VERIFIED' and st.cs_st='PORTAL_VERIFIED' and st.qc_saved then 'DONE'
           when st.wf_es='PORTAL_VERIFIED' or st.cs_st='PORTAL_VERIFIED' or st.qc_saved then 'IN_REVIEW' else 'NOT_STARTED' end pt
    from st)
  select x.product_id, x.pname, coalesce(x.h_group, initcap(x.fam), x.dosage_label, 'Unassigned'), coalesce(x.mclass, x.h_subcat),
    case when x.pt='DONE' then 'DONE'
         when x.ov='NEEDS_FIX' or x.cp='NEEDS_FIX' then 'NEEDS_FIX'
         when x.ov='NO_DATA' then 'NEEDS_DATA'
         when x.rd='DONE' then 'READY_FOR_PORTAL'
         when 'IN_REVIEW' in (x.dt,x.cp,x.ac) then 'AWAITING_APPROVAL'
         else 'TO_VERIFY' end,
    x.ov, x.dt, x.cp, x.ac, x.qc, x.ev, x.rd, x.pt,
    ((x.ov='DONE')::int+(x.dt='DONE')::int+(x.cp='DONE')::int+(x.ac='DONE')::int+(x.qc='DONE')::int
      +(x.ev='DONE')::int+(x.rd='DONE')::int+(x.pt='DONE')::int),
    case when x.pt='DONE' then 'View'
         when x.ov='NEEDS_FIX' then 'Fix product record'
         when x.ov='NO_DATA' then 'Add sheet data'
         when x.ov='TODO' then 'Start verification'
         when x.dt<>'DONE' then case when x.dt='IN_REVIEW' then 'Approve details' else 'Verify details' end
         when x.cp='NEEDS_FIX' then 'Fix composition issues'
         when x.cp<>'DONE' then case when x.cp='IN_REVIEW' then 'Approve composition' else 'Verify composition' end
         when x.ac<>'DONE' then case when x.ac='IN_REVIEW' then 'Approve actions' else 'Verify actions' end
         when x.qc='NO_DATA' then 'Wait for QC report'
         when x.qc<>'DONE' then 'Verify QC values'
         when x.ev<>'DONE' then 'Upload report'
         else 'Fill portal' end,
    case when x.pt='DONE' then 'overview' when x.ov<>'DONE' then 'overview' when x.dt<>'DONE' then 'details'
         when x.cp<>'DONE' then 'composition' when x.ac<>'DONE' then 'actions' when x.qc<>'DONE' then 'qc'
         when x.ev<>'DONE' then 'evidence' else 'portal' end,
    case when x.pt='DONE' then null
         when x.dossier_status='BLOCKED' then 'This product is blocked in the product register. Ask the approver.'
         when x.ov='NO_DATA' then 'No sheet data is linked to this product yet.'
         when x.ov='TODO' then 'Sheet data is linked, but verification has not been started.'
         when x.cp='NEEDS_FIX' then x.ri_n||' composition issue(s) need fixing (for example a missing part used or quantity).'
         when x.cp='NO_DATA' then 'No ingredient lines are linked to this product yet.'
         when x.ac='NO_DATA' then 'No therapeutic data is linked to this product yet.'
         when x.qc='NO_DATA' then 'The QC test report has not been added yet.'
         else null end,
    x.scl_n, x.lr_v, x.ri_n, x.tg_n,
    greatest(x.updated_at, x.wf_ts), coalesce(x.wf_by, x.updated_by),
    x.h_cat, x.h_subcat, x.h_group, x.h_subgroup, initcap(x.fam)
  from st2 x
  order by x.pname;
end
$function$;


-- 18. READ-ONLY DOCUMENT STATE (additive: the readiness view keeps its columns and its 132 blockers; only the N/A reading of the QC requirement changes, section 17e) ------------------------------------
create or replace function public.rpc_eaushadhi_document_state_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_class text; h regulatory.eaushadhi_qc_entry_head%rowtype; v_ac jsonb; v_studies jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product id must be a positive integer'; end if;
  v_class := regulatory.eaushadhi_product_class_v1(p_product_id);
  select * into h from regulatory.eaushadhi_qc_entry_head where product_id = p_product_id;
  select jsonb_build_object(
      'state', coalesce((select case when r.status = 'RESERVED' then 'RESERVED'
                                     when r.integrity_status = 'VERIFIED_BYTES' then 'VERIFIED_BYTES'
                                     when r.integrity_status = 'BYTES_MISMATCH' then 'BYTES_MISMATCH' else 'REGISTERED_UNVERIFIED' end
                          from regulatory.eaushadhi_qc_report_reservation r
                         where r.product_id = p_product_id and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.status in ('RESERVED', 'REGISTERED')
                         order by r.version_no desc limit 1), 'MISSING'),
      'latest', (select jsonb_build_object('reservation_id', r.reservation_id, 'version_no', r.version_no, 'status', r.status, 'integrity_status', r.integrity_status,
                         'expected_file_name', r.expected_file_name, 'expected_storage_path', r.expected_storage_path, 'document_asset_id', r.document_asset_id,
                         'verified_sha256', r.verified_sha256, 'verified_size_bytes', r.verified_size_bytes,
                         'can_check', (r.status = 'REGISTERED' and r.integrity_status = 'UNVERIFIED_BYTES' and regulatory.eaushadhi_canonical_check_allowed_v1(r.reservation_id, auth.uid())))
                   from regulatory.eaushadhi_qc_report_reservation r
                  where r.product_id = p_product_id and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.status in ('RESERVED', 'REGISTERED')
                  order by r.version_no desc limit 1),
      'latest_registered_version', coalesce((select max(r.version_no) from regulatory.eaushadhi_qc_report_reservation r
                  where r.product_id = p_product_id and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.status = 'REGISTERED'), 0))
    into v_ac;
  select coalesce(jsonb_agg(jsonb_build_object(
      'preparation_id', p.preparation_id, 'study_no', i.study_no, 'designated', (h.preparation_id = p.preparation_id),
      'preparation_status', p.preparation_status, 'row_version', p.row_version,
      'protocol', regulatory.eaushadhi_qc_protocol_code_v1(p.draft_payload),
      'requirements', regulatory.eaushadhi_qc_protocol_requirements_v1(v_class, regulatory.eaushadhi_qc_protocol_code_v1(p.draft_payload)),
      'report_state', case when regulatory.eaushadhi_qc_protocol_code_v1(p.draft_payload) = 'NOT_APPLICABLE' then 'NOT_REQUIRED'
                           else coalesce((select case when r.status = 'RESERVED' then 'RESERVED' when r.integrity_status = 'VERIFIED_BYTES' then 'VERIFIED_BYTES'
                                                      when r.integrity_status = 'BYTES_MISMATCH' then 'BYTES_MISMATCH' else 'REGISTERED_UNVERIFIED' end
                                            from regulatory.eaushadhi_qc_report_reservation r
                                           where r.preparation_id = p.preparation_id and r.status in ('RESERVED', 'REGISTERED') order by r.version_no desc limit 1), 'MISSING') end,
      'latest_report', (select jsonb_build_object('reservation_id', r.reservation_id, 'version_no', r.version_no, 'status', r.status, 'integrity_status', r.integrity_status,
                               'expected_file_name', r.expected_file_name, 'document_asset_id', r.document_asset_id, 'verified_sha256', r.verified_sha256,
                               'can_check', (r.status = 'REGISTERED' and r.integrity_status = 'UNVERIFIED_BYTES' and regulatory.eaushadhi_canonical_check_allowed_v1(r.reservation_id, auth.uid())))
                          from regulatory.eaushadhi_qc_report_reservation r
                         where r.preparation_id = p.preparation_id and r.status in ('RESERVED', 'REGISTERED') order by r.version_no desc limit 1)
    ) order by i.study_no), '[]'::jsonb)
    into v_studies
    from regulatory.eaushadhi_qc_preparation p join regulatory.eaushadhi_qc_study_identity i on i.preparation_id = p.preparation_id
   where p.product_id = p_product_id;
  return jsonb_build_object('product_id', p_product_id, 'product_class', v_class,
    'limits', jsonb_build_object('max_bytes', regulatory.eaushadhi_document_max_bytes_v1(), 'mime_type', 'application/pdf'),
    'designation', case when h.product_id is null then null else jsonb_build_object('preparation_id', h.preparation_id, 'designation_seq', h.designation_seq,
        'locked_by_portal_entry', regulatory.eaushadhi_qc_portal_entry_started_v1(p_product_id, h.preparation_id)) end,
    'approved_copy', v_ac, 'studies', v_studies, 'canonical_freeze', regulatory.eaushadhi_canonical_freeze_state_v1());
end $f$;

-- 19. TRIGGER, PRIVILEGES, POST-CONDITIONS --------------------------------------------------------------------------------------------------
create trigger eaushadhi_document_asset_evidence_guard before update or delete on regulatory.document_asset
  for each row execute function regulatory.eaushadhi_document_asset_evidence_guard();

do $g$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'regulatory'::regnamespace and p.proname in (
              'eaushadhi_document_max_bytes_v1','eaushadhi_document_name_v1','eaushadhi_document_path_v1','eaushadhi_qc_report_reservation_epoch_guard',
              'eaushadhi_qc_append_only_guard','eaushadhi_qc_study_identity_guard','eaushadhi_product_study_counter_guard','eaushadhi_qc_designation_log_guard',
              'eaushadhi_qc_entry_head_guard','eaushadhi_product_class_v1','eaushadhi_class_code_v1','eaushadhi_qc_is_na_v1','eaushadhi_canonical_freeze_guard','eaushadhi_canonical_freeze_assert_v1','eaushadhi_canonical_freeze_state_v1','eaushadhi_canonical_freeze_lift_v1','eaushadhi_qc_na_payload_valid_v1','eaushadhi_qc_protocol_code_v1','eaushadhi_qc_protocol_requirements_v1',
              'eaushadhi_qc_protocol_assert_v1','eaushadhi_qc_allocate_study_no_v1','eaushadhi_qc_assert_designated_v1','eaushadhi_qc_portal_entry_started_v1',
              'eaushadhi_qc_designate_entry_preparation_v1','eaushadhi_approved_copy_reserve_v1','eaushadhi_approved_copy_register_v1',
              'eaushadhi_document_asset_evidence_guard','eaushadhi_qc_preparation_review_v1','eaushadhi_qc_readiness_v1','eaushadhi_qc_prep_projection_v1','eaushadhi_qc_readiness_study_v1','eaushadhi_qc_prep_projection_study_v1','eaushadhi_qc_preparation_review_study_v1') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
  for r in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in (
              'rpc_eaushadhi_qc_designate_entry_preparation_v1','rpc_eaushadhi_approved_copy_reserve_v1','rpc_eaushadhi_approved_copy_register_v1','rpc_eaushadhi_document_state_v1') loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $g$;

do $post$
declare v_n integer;
begin
  if exists (select 1 from regulatory.document_asset where document_type = 'QC_TEST_REPORT') then raise exception 'post-condition: a QC_TEST_REPORT asset remains'; end if;
  if exists (select 1 from regulatory.eaushadhi_qc_preparation p where not exists (select 1 from regulatory.eaushadhi_qc_study_identity i where i.preparation_id = p.preparation_id)) then
    raise exception 'post-condition: a preparation has no study identity'; end if;
  if exists (select 1 from regulatory.eaushadhi_qc_preparation p where not exists (select 1 from regulatory.eaushadhi_qc_entry_head h where h.product_id = p.product_id)) then
    raise exception 'post-condition: a product with preparations has no designated preparation'; end if;
  if exists (select 1 from regulatory.eaushadhi_qc_report_reservation where document_kind = 'STABILITY_REPORT' and naming_epoch <> 1) then
    raise exception 'post-condition: a pre-existing report reservation changed epoch'; end if;
  select count(*) into v_n from pg_trigger where tgname = 'eaushadhi_document_asset_evidence_guard' and not tgisinternal;
  if v_n <> 1 then raise exception 'post-condition: evidence guard missing'; end if;
end $post$;
