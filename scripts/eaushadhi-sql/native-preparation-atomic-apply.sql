-- E-Aushadhi native preparation: ATOMIC apply of migration 20261223210000 plus its supabase_migrations.schema_migrations registration.
-- Replaces `supabase db push` only because the CLI cannot dry-run against this project's ledger (143 historical remote-only versions); it never edits,
-- repairs or reapplies any historical ledger row. ONE transaction: preconditions -> the unmodified approved migration file -> ledger row -> postconditions.
-- Any error (ON_ERROR_STOP) aborts psql with the transaction uncommitted, so the migration and its ledger row either both exist or neither does.
-- Usage (see docs/eaushadhi/NATIVE_PREPARATION_ATOMIC_CUTOVER_PROCEDURE_20261224.md):
--   psql "<authenticated connection>" -X -v ON_ERROR_STOP=1 -f scripts/eaushadhi-sql/native-preparation-atomic-apply.sql      (run from the workspace root)
-- Variables (all optional; the defaults are the reviewed PRODUCTION values; the rehearsal overrides them for a disposable database):
--   mig_file, expected_tip, exp_function, exp_policy, exp_table, exp_trigger, exp_view
\set ON_ERROR_STOP on
\if :{?mig_file} \else \set mig_file supabase/migrations/20261223210000_eaushadhi_native_manual_preparation.sql \endif
\if :{?expected_tip} \else \set expected_tip 20261223193000 \endif
\if :{?exp_function} \else \set exp_function 8a79fed43fc7466eff4cddaac93c3495 \endif
\if :{?exp_policy} \else \set exp_policy 90fb2554af1b7a5b18b32067ca5273cc \endif
\if :{?exp_table} \else \set exp_table c8ff97d72f7cb31da3f9ce0bbbfdf0f2 \endif
\if :{?exp_trigger} \else \set exp_trigger e20301e93aeaf7e614ec3a350cc02792 \endif
\if :{?exp_view} \else \set exp_view d65da775c38495b91c6acff035305574 \endif
\set mig_version 20261223210000
\set mig_name eaushadhi_native_manual_preparation

begin;
set local lock_timeout = '15s';
set local statement_timeout = '15min';
-- serialise against any other ledger writer for the whole transaction
lock table supabase_migrations.schema_migrations in share row exclusive mode;
select set_config('ea.mig_version', :'mig_version', true), set_config('ea.expected_tip', :'expected_tip', true),
       set_config('ea.exp_function', :'exp_function', true), set_config('ea.exp_policy', :'exp_policy', true), set_config('ea.exp_table', :'exp_table', true),
       set_config('ea.exp_trigger', :'exp_trigger', true), set_config('ea.exp_view', :'exp_view', true);

do $pre$
declare r record; v_tip text; v_n integer;
begin
  -- migration eligibility: not already registered, and nothing at or after its version exists in the ledger
  if exists (select 1 from supabase_migrations.schema_migrations where version = current_setting('ea.mig_version')) then
    raise exception 'ATOMIC_APPLY_REFUSED: migration % is already registered in the ledger', current_setting('ea.mig_version');
  end if;
  select max(version) into v_tip from supabase_migrations.schema_migrations;
  if v_tip is distinct from current_setting('ea.expected_tip') then
    raise exception 'ATOMIC_APPLY_REFUSED: ledger tip is %, expected %', v_tip, current_setting('ea.expected_tip');
  end if;
  if v_tip >= current_setting('ea.mig_version') then
    raise exception 'ATOMIC_APPLY_REFUSED: ledger tip % is not older than %', v_tip, current_setting('ea.mig_version');
  end if;
  -- the complete historical ledger, fingerprinted inside the lock, must be exactly the same after the single new row is added
  perform set_config('ea.ledger_n', (select count(*) from supabase_migrations.schema_migrations)::text, true);
  perform set_config('ea.ledger_digest', (select coalesce(md5(string_agg(version || '|' || coalesce(name, '') || '|' || coalesce(statements::text, '') || '|' || coalesce(created_by, '') || '|' || coalesce(idempotency_key, '') || '|' || coalesce(rollback::text, ''), E'\n' order by version)), '') from supabase_migrations.schema_migrations), true);
  -- exact pre-image: per-kind digests over every in-scope object equal the reviewed production capture
  v_n := 0;
  for r in
    select kind, md5(string_agg(obj || '|' || fp, E'\n' order by obj)) as h
    from (
select 'function' as kind, p.pronamespace::regnamespace::text || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as obj,
         md5(p.prosrc || '|' || coalesce(p.proconfig::text, '') || '|' || p.prosecdef::text || '|' || p.provolatile::text || '|' || pg_get_function_arguments(p.oid) || '|' ||
             pg_get_function_result(p.oid) || '|' || coalesce((select string_agg(x, ',' order by x) from unnest(p.proacl::text[]) x), '')) as fp
    from pg_proc p
   where p.pronamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and p.proname ilike '%eaushadhi%' and p.prokind = 'f'
  union all
  select 'view', c.oid::regclass::text,
         md5(pg_get_viewdef(c.oid) || '|' || coalesce(c.reloptions::text, '') || '|' || coalesce((select string_agg(x, ',' order by x) from unnest(c.relacl::text[]) x), ''))
    from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and c.relkind in ('v', 'm') and c.relname ilike '%eaushadhi%'
  union all
  select 'table', c.oid::regclass::text,
         md5(coalesce((select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' order by a.attnum)
                         from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '') || '|' ||
             coalesce((select string_agg(pg_get_constraintdef(k.oid), ',' order by k.conname) from pg_constraint k where k.conrelid = c.oid and k.contype <> 'n'), '') || '|' ||
             coalesce((select string_agg(regexp_replace(pg_get_indexdef(i.indexrelid), '^CREATE (UNIQUE )?INDEX \S+ ', 'CREATE \1INDEX '), ',' order by pg_get_indexdef(i.indexrelid)) from pg_index i where i.indrelid = c.oid), '') || '|' ||
             coalesce((select string_agg(x, ',' order by x) from unnest(c.relacl::text[]) x), ''))
    from pg_class c
   where c.relnamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and c.relkind in ('r', 'p') and (c.relname ilike '%eaushadhi%' or c.relname in ('source_composition_line', 'formulation_version'))
  union all
  select 'trigger', t.tgrelid::regclass::text || '.' || t.tgname, md5(pg_get_triggerdef(t.oid))
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where not t.tgisinternal and c.relnamespace in ('public'::regnamespace, 'regulatory'::regnamespace) and (c.relname ilike '%eaushadhi%' or c.relname in ('source_composition_line', 'formulation_version'))
  union all
  select 'policy', pol.schemaname || '.' || pol.tablename || '.' || pol.policyname, md5(pol.cmd || '|' || coalesce(pol.qual, '') || '|' || coalesce(pol.with_check, '') || '|' || pol.roles::text)
    from pg_policies pol where pol.schemaname in ('public', 'regulatory') and pol.tablename ilike '%eaushadhi%'
    ) y group by kind
  loop
    v_n := v_n + 1;
    if r.h is distinct from current_setting('ea.exp_' || r.kind) then
      raise exception 'ATOMIC_APPLY_REFUSED: pre-image drift in kind % (live %, reviewed %)', r.kind, r.h, current_setting('ea.exp_' || r.kind);
    end if;
  end loop;
  if v_n <> 5 then raise exception 'ATOMIC_APPLY_REFUSED: expected 5 object kinds, found %', v_n; end if;
  if to_regclass('regulatory.eaushadhi_responsibility_setting') is not null then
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
     or (select coalesce(md5(string_agg(version || '|' || coalesce(name, '') || '|' || coalesce(statements::text, '') || '|' || coalesce(created_by, '') || '|' || coalesce(idempotency_key, '') || '|' || coalesce(rollback::text, ''), E'\n' order by version)), '')
           from supabase_migrations.schema_migrations where version <> current_setting('ea.mig_version')) is distinct from current_setting('ea.ledger_digest') then
    raise exception 'ATOMIC_APPLY_POST: the historical ledger changed';
  end if;
  if (select max(version) from supabase_migrations.schema_migrations) is distinct from current_setting('ea.mig_version') then
    raise exception 'ATOMIC_APPLY_POST: ledger tip is not the new migration';
  end if;
  if to_regclass('regulatory.eaushadhi_responsibility_setting') is null
     or to_regprocedure('regulatory.eaushadhi_responsibility_enforced_v1()') is null
     or to_regprocedure('public.rpc_eaushadhi_require_responsibility_v1(text)') is null then
    raise exception 'ATOMIC_APPLY_POST: native-preparation objects missing';
  end if;
  if regulatory.eaushadhi_responsibility_enforced_v1() is distinct from false then
    raise exception 'ATOMIC_APPLY_POST: responsibility enforcement is not OFF';
  end if;
  if exists (select 1 from regulatory.eaushadhi_role_grant where role not in ('VERIFIER','APPROVER')) then
    raise exception 'ATOMIC_APPLY_POST: unexpected role grants exist';
  end if;
end
$post$;
commit;
\echo -- COMMITTED: migration 20261223210000 applied and registered atomically
