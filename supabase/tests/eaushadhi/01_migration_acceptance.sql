-- 01 — migration installation and compatibility
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.ok('new RPCs exist with documented names', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
   and p.proname in ('rpc_eaushadhi_product_inventory_v1','rpc_eaushadhi_product_readiness_v1','rpc_eaushadhi_programme_summary_v1',
                     'rpc_eaushadhi_error_classify_v1','rpc_eaushadhi_prepare_stage_rows_v1','rpc_eaushadhi_register_supporting_document_v1')) = 6);
select test.ok('every new public RPC is SECURITY DEFINER with a pinned search_path', not exists (
  select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('rpc_eaushadhi_product_inventory_v1','rpc_eaushadhi_product_readiness_v1',
   'rpc_eaushadhi_programme_summary_v1','rpc_eaushadhi_error_classify_v1','rpc_eaushadhi_prepare_stage_rows_v1','rpc_eaushadhi_register_supporting_document_v1')
   and (not p.prosecdef or p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))));
select test.ok('no new RPC grants EXECUTE to anon or PUBLIC', not exists (
  select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'rpc_eaushadhi_%_v1'
   and p.proname in ('rpc_eaushadhi_product_inventory_v1','rpc_eaushadhi_product_readiness_v1','rpc_eaushadhi_programme_summary_v1',
     'rpc_eaushadhi_error_classify_v1','rpc_eaushadhi_prepare_stage_rows_v1','rpc_eaushadhi_register_supporting_document_v1')
   and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))));
select test.ok('authenticated can execute every new RPC', not exists (
  select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('rpc_eaushadhi_product_inventory_v1','rpc_eaushadhi_product_readiness_v1',
   'rpc_eaushadhi_programme_summary_v1','rpc_eaushadhi_error_classify_v1','rpc_eaushadhi_prepare_stage_rows_v1','rpc_eaushadhi_register_supporting_document_v1')
   and not has_function_privilege('authenticated', p.oid, 'execute')));
select test.ok('helper functions are not executable by API roles', not exists (
  select 1 from pg_proc p where p.pronamespace = 'regulatory'::regnamespace and p.proname in ('eaushadhi_try_date_v1','eaushadhi_ref_mapping_state_v1',
   'eaushadhi_error_class_v1','eaushadhi_blockers_json_v1','eaushadhi_readiness_json_v1')
   and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
select test.ok('projection view exists and is not readable by API roles',
  to_regclass('regulatory.v_eaushadhi_server_readiness_v1') is not null
  and not has_table_privilege('anon', 'regulatory.v_eaushadhi_server_readiness_v1', 'select')
  and not has_table_privilege('authenticated', 'regulatory.v_eaushadhi_server_readiness_v1', 'select'));
select test.ok('the migration added no table and no persistent snapshot (only the one view)',
  (select count(*) from pg_class c where c.relnamespace = 'regulatory'::regnamespace and c.relname ilike '%server%') = 1);
select test.ok('existing tables are unchanged (workflow keeps its 20 live columns)',
  (select count(*) from information_schema.columns where table_schema='regulatory' and table_name='eaushadhi_product_workflow') = 20);
select test.ok('no function in the migration name contains submit (final Submit is not authorised)',
  not exists (select 1 from pg_proc p where p.proname ilike '%submit%' and p.pronamespace in ('public'::regnamespace,'regulatory'::regnamespace)));

-- re-application: both migrations are re-runnable without error and without changing the function set
create temp table _before as select proname, md5(pg_get_functiondef(oid)) h from pg_proc where proname like '%eaushadhi%';
\ir ../../migrations/20261221120000_eaushadhi_server_final_projection.sql
-- the ordered ledger is replayed: the later additive migration redefines the readiness RPC that the line above restores to its original body
\ir ../../migrations/20261221150000_eaushadhi_extend_product_readiness_document_detail.sql
\ir ../../migrations/20261221160000_eaushadhi_canonical_uniqueness_and_integrity_resilience.sql
-- EA-NATIVE-PREP: the ordered ledger replay ends with the native-preparation migration, which re-patches the definitions the earlier files restore (idempotence proof)
\ir ../../migrations/20261223210000_eaushadhi_native_manual_preparation.sql
-- hardening migration against stand-ins for the 13 live anon-executable functions
-- EA-NATIVE-PREP: when the native-preparation baseline already provides the real production definitions of these two RPCs, the stand-ins are not
-- created; the pre-hardening state (default PUBLIC EXECUTE) is re-established explicitly so the hardening assertions below stay meaningful.
do $$ begin
  if to_regprocedure('public.rpc_eaushadhi_product_review_get(integer)') is null then
    create function public.rpc_eaushadhi_product_review_get(p_product_id integer) returns integer language sql as $f$ select 1 $f$;
  end if;
  if to_regprocedure('public.rpc_eaushadhi_register_approved_product_copy(integer)') is null then
    create function public.rpc_eaushadhi_register_approved_product_copy(p_product_id integer) returns integer language sql as $f$ select 1 $f$;
  end if;
end $$;
grant execute on function public.rpc_eaushadhi_product_review_get(integer) to public;
grant execute on function public.rpc_eaushadhi_register_approved_product_copy(integer) to public;
select test.ok('stand-in live RPCs start with anon EXECUTE (default PUBLIC grant)',
  has_function_privilege('anon', 'public.rpc_eaushadhi_product_review_get(integer)', 'execute'));
\ir ../../migrations/20261221120100_eaushadhi_anon_rpc_execute_hardening.sql
\ir ../../migrations/20261221120100_eaushadhi_anon_rpc_execute_hardening.sql
select test.ok('hardening removed anon/PUBLIC EXECUTE', not has_function_privilege('anon', 'public.rpc_eaushadhi_product_review_get(integer)', 'execute')
   and not has_function_privilege('anon', 'public.rpc_eaushadhi_register_approved_product_copy(integer)', 'execute'));
select test.ok('hardening kept authenticated EXECUTE', has_function_privilege('authenticated', 'public.rpc_eaushadhi_product_review_get(integer)', 'execute'));
select test.ok('re-applying the projection migration changes no function definition',
  not exists (select 1 from _before b join pg_proc p on p.proname = b.proname where md5(pg_get_functiondef(p.oid)) <> b.h and p.proname not like 'rpc_eaushadhi_product_review_get' and p.proname <> 'rpc_eaushadhi_register_approved_product_copy'));
-- empty database compatibility: every read RPC works on an empty population
select test.seed_users();
select test.login(test.u('viewer'));
select test.ok('inventory works on an empty population', (public.rpc_eaushadhi_product_inventory_v1()->>'total')::int = 0);
select test.ok('summary works on an empty population', (public.rpc_eaushadhi_programme_summary_v1()->>'total_licensed_products')::int = 0);
select test.logout();
rollback;
