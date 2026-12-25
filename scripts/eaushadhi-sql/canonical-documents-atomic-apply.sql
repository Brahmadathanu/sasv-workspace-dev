-- E-Aushadhi canonical documents Stage 1: ATOMIC apply of migration 20261226100000 plus its supabase_migrations.schema_migrations registration.
-- Same route as the native-preparation cutover (the Supabase CLI cannot dry-run against this project's ledger, which carries remote-only historical versions).
-- ONE transaction: preconditions -> the unmodified approved migration file -> ledger row -> postconditions. Any error (ON_ERROR_STOP) aborts psql with the
-- transaction uncommitted, so the migration and its ledger row either both exist or neither does. The migration's own drift guard (18 audited function
-- bodies, the readiness view, data-shape and retirement guards) runs inside the same transaction and is not duplicated here.
-- Usage (run from the workspace root; the owner types the database password into psql only):
--   psql "<authenticated session-pooler connection>" -X -v ON_ERROR_STOP=1 -f scripts/eaushadhi-sql/canonical-documents-atomic-apply.sql
-- Variables (optional; defaults are the reviewed PRODUCTION values; the rehearsal overrides them for a disposable database): mig_file, expected_tip
\set ON_ERROR_STOP on
\if :{?mig_file} \else \set mig_file supabase/migrations/20261226100000_eaushadhi_canonical_documents_stage1.sql \endif
\if :{?expected_tip} \else \set expected_tip 20261225120000 \endif
\set mig_version 20261226100000
\set mig_name eaushadhi_canonical_documents_stage1

begin;
set local lock_timeout = '15s';
set local statement_timeout = '15min';
-- serialise against any other ledger writer for the whole transaction
lock table supabase_migrations.schema_migrations in share row exclusive mode;
select set_config('ea.mig_version', :'mig_version', true), set_config('ea.expected_tip', :'expected_tip', true);

do $pre$
declare v_tip text;
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = current_setting('ea.mig_version')) then
    raise exception 'ATOMIC_APPLY_REFUSED: migration % is already registered in the ledger', current_setting('ea.mig_version');
  end if;
  select max(version) into v_tip from supabase_migrations.schema_migrations;
  if v_tip is distinct from current_setting('ea.expected_tip') then
    raise exception 'ATOMIC_APPLY_REFUSED: ledger tip is %, expected % (another migration landed: stop and re-verify)', v_tip, current_setting('ea.expected_tip');
  end if;
  if v_tip >= current_setting('ea.mig_version') then
    raise exception 'ATOMIC_APPLY_REFUSED: ledger tip % is not older than %', v_tip, current_setting('ea.mig_version');
  end if;
  -- the complete historical ledger, fingerprinted inside the lock, must be exactly the same after the single new row is added
  perform set_config('ea.ledger_n', (select count(*) from supabase_migrations.schema_migrations)::text, true);
  perform set_config('ea.ledger_digest', (select coalesce(md5(string_agg(version || '|' || coalesce(name, '') || '|' || coalesce(statements::text, '') || '|' || coalesce(created_by, '') || '|' || coalesce(idempotency_key, ''), E'\n' order by version)), '') from supabase_migrations.schema_migrations), true);
  -- the evidence the migration and the acceptance rest on: digest, size and path must be untouched (the only intended change is the QC_TEST_REPORT -> STABILITY_REPORT relabel)
  perform set_config('ea.evidence', (select coalesce(string_agg(id || ':' || case document_type when 'QC_TEST_REPORT' then 'STABILITY_REPORT' else document_type end || ':' || content_sha256 || ':' || file_size_bytes || ':' || storage_path, '|' order by id), '') from regulatory.document_asset), true);
  if to_regclass('regulatory.eaushadhi_canonical_freeze') is not null then
    raise exception 'ATOMIC_APPLY_REFUSED: the migration is already (partly) present';
  end if;
end
$pre$;

\echo -- preconditions passed; applying the approved migration file unchanged
\i :mig_file

insert into supabase_migrations.schema_migrations (version, name) values (:'mig_version', :'mig_name');

do $post$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = current_setting('ea.mig_version')) <> 1 then
    raise exception 'ATOMIC_APPLY_POST: ledger row missing';
  end if;
  if (select count(*) from supabase_migrations.schema_migrations) <> current_setting('ea.ledger_n')::integer + 1
     or (select coalesce(md5(string_agg(version || '|' || coalesce(name, '') || '|' || coalesce(statements::text, '') || '|' || coalesce(created_by, '') || '|' || coalesce(idempotency_key, ''), E'\n' order by version)), '')
           from supabase_migrations.schema_migrations where version <> current_setting('ea.mig_version')) is distinct from current_setting('ea.ledger_digest') then
    raise exception 'ATOMIC_APPLY_POST: the historical ledger changed';
  end if;
  if (select max(version) from supabase_migrations.schema_migrations) is distinct from current_setting('ea.mig_version') then
    raise exception 'ATOMIC_APPLY_POST: ledger tip is not the new migration';
  end if;
  if coalesce((regulatory.eaushadhi_canonical_freeze_state_v1()->>'frozen')::boolean, false) is not true then
    raise exception 'ATOMIC_APPLY_POST: the cutover freeze is not in effect';
  end if;
  if regulatory.eaushadhi_canonical_acceptance_verified_v1() is not false then
    raise exception 'ATOMIC_APPLY_POST: the acceptance predicate must be false before the Product 262 byte check';
  end if;
  if to_regprocedure('public.rpc_eaushadhi_document_state_v1(integer)') is null then
    raise exception 'ATOMIC_APPLY_POST: the document-state read is missing';
  end if;
  if exists (select 1 from pg_proc p where p.proname ilike '%supporting_document%' and p.pronamespace in ('public'::regnamespace, 'regulatory'::regnamespace)) then
    raise exception 'ATOMIC_APPLY_POST: a support-document function survived the retirement';
  end if;
  if coalesce((select string_agg(id || ':' || case document_type when 'QC_TEST_REPORT' then 'STABILITY_REPORT' else document_type end || ':' || content_sha256 || ':' || file_size_bytes || ':' || storage_path, '|' order by id) from regulatory.document_asset), '') is distinct from current_setting('ea.evidence') then
    raise exception 'ATOMIC_APPLY_POST: document assets changed (Product 262 evidence must be untouched)';
  end if;
  if regulatory.eaushadhi_responsibility_enforced_v1() is distinct from false then
    raise exception 'ATOMIC_APPLY_POST: responsibility enforcement is not OFF';
  end if;
end
$post$;
commit;
\echo -- COMMITTED: migration 20261226100000 applied and registered atomically; the cutover freeze is ON. Next: deploy the Edge verifier (separate approval).
