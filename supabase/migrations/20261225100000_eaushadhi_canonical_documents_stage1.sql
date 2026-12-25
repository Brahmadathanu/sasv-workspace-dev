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
      ('public','rpc_eaushadhi_qc_prep_run_arm_v1','18e9db0abf89fb97bd4a61bde86b291a')
    ) as t(sch, fn, expected) loop
      select count(*), min(p.oid::text)::oid into v_n, v_oid from pg_proc p where p.proname = r.fn and p.pronamespace = r.sch::regnamespace;
      if v_n <> 1 then raise exception 'canonical-documents drift guard: % function(s) named %.%', v_n, r.sch, r.fn; end if;
      v_md5 := md5(pg_get_functiondef(v_oid));
      if v_md5 <> r.expected then
        raise exception 'canonical-documents drift guard: %.% md5 % differs from the audited production body %', r.sch, r.fn, v_md5, r.expected;
      end if;
    end loop;
  end if;
  -- data-shape guards (apply everywhere)
  if exists (select 1 from regulatory.document_asset where document_type not in ('CONSOLIDATED_LICENSE_SCAN','APPROVED_PRODUCT_COPY','QC_TEST_REPORT','PORTAL_UPLOAD_ARTIFACT','OTHER')) then
    raise exception 'canonical-documents pre-flight: unexpected document_type values';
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

-- the same external-reviewer quarantine, RLS and owner-only privilege profile as every other QC table
do $q$
declare t text;
begin
  foreach t in array array['eaushadhi_product_study_counter','eaushadhi_qc_study_identity','eaushadhi_qc_entry_designation_log','eaushadhi_qc_entry_head'] loop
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
create or replace function regulatory.eaushadhi_product_class_v1(p_product_id integer) returns text
language sql stable security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select case lower(btrim(coalesce(r.classification, ''))) when 'proprietary' then 'PROPRIETARY' when 'classical' then 'CLASSICAL' end
    from regulatory.v_eaushadhi_server_readiness_v1 r where r.product_id = p_product_id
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
  if (regulatory.eaushadhi_qc_preparation_review_v1(p.draft_payload)->>'source_verified_eligible')::boolean is distinct from true then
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


-- 18. READ-ONLY DOCUMENT STATE (additive: the readiness view and its 132 blockers are unchanged in Stage 1) ------------------------------------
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
                         'verified_sha256', r.verified_sha256, 'verified_size_bytes', r.verified_size_bytes)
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
                               'expected_file_name', r.expected_file_name, 'document_asset_id', r.document_asset_id, 'verified_sha256', r.verified_sha256)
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
    'approved_copy', v_ac, 'studies', v_studies);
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
              'eaushadhi_qc_entry_head_guard','eaushadhi_product_class_v1','eaushadhi_qc_protocol_code_v1','eaushadhi_qc_protocol_requirements_v1',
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
