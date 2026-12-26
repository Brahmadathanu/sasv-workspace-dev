\set ON_ERROR_STOP on
-- ATOMIC production deployment of the two coupled migrations (#641): the evidence-correction candidate 20261222190036, then the IND canonical cutover
-- 20261223120000, and their ledger rows, in ONE transaction.  Any failure (a preimage guard, a post-condition, a lock timeout) rolls back all of it.
--
-- Not run by this package.  Run only after owner approval, with the agent stopped and the queue drained, from this directory, with a DIRECT (non-pooled) connection:
--   PGCLIENTENCODING=UTF8 psql "$DIRECT_DB_URL" -X -f deploy-atomic-641.sql
-- (UTF8 matters: the pinned function hashes are computed over the text as the server prints it.)  Do NOT also run `supabase db push` for these two versions.
-- A single `supabase db push` is not proof of one transaction: the CLI applies and records each file separately.
BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '15min';
-- pre-state planner ACL, asserted unchanged after the migrations (production carries service_role=X/postgres; the fixture does not)
CREATE TEMP TABLE _c641_pre_acl ON COMMIT DROP AS SELECT proacl::text AS acl FROM pg_proc WHERE oid='public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure;
DO $pre$
BEGIN
 IF EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version IN ('20261222190036','20261223120000')) THEN
  RAISE EXCEPTION 'one of the two versions is already recorded as applied' USING ERRCODE='object_not_in_prerequisite_state';
 END IF;
 IF EXISTS (SELECT 1 FROM public.etl_jobs WHERE status IN ('queued','in_progress')) THEN
  RAISE EXCEPTION 'the queue is not drained: stop the agent and let the active jobs finish first' USING ERRCODE='object_not_in_prerequisite_state';
 END IF;
END $pre$;

\ir ../../supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql
\ir ../../supabase/migrations/20261223120000_ind_canonical_stock_consumption_641.sql

INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES
 ('20261222190036','ei_final_closure_evidence_correction_641'),
 ('20261223120000','ind_canonical_stock_consumption_641');

-- post-conditions, still inside the transaction
SET LOCAL search_path TO public, pg_catalog;
DO $post$
BEGIN
 IF md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8' THEN
  RAISE EXCEPTION 'planner definition is not the one the candidate installs';
 END IF;
 IF (SELECT proacl::text FROM pg_proc WHERE oid='public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure) IS DISTINCT FROM (SELECT acl FROM _c641_pre_acl) THEN
  RAISE EXCEPTION 'planner ACL changed';
 END IF;
 IF (SELECT count(*) FROM (VALUES ('anon'),('authenticated'),('service_role')) r(x), (VALUES ('public.tally_ind_stock_snapshot'),('public.tally_ind_monthly_consumption')) t(y),
       (VALUES ('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) o(z) WHERE has_table_privilege(x,y,z))<>0 THEN
  RAISE EXCEPTION 'an API role holds direct write privilege on a canonical table';
 END IF;
 IF NOT has_function_privilege('service_role','public.ind_publish_stock_snapshot_v1(jsonb,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public.ind_publish_stock_snapshot_v1(jsonb,jsonb)','EXECUTE')
    OR has_function_privilege('anon','public.ind_publish_monthly_consumption_v1(jsonb,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'publisher grants are not service_role only';
 END IF;
 IF (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN ('20261222190036','20261223120000'))<>2 THEN
  RAISE EXCEPTION 'ledger rows missing';
 END IF;
END $post$;
COMMIT;
\echo IND_CANONICAL_641_ATOMIC_DEPLOY_COMMITTED
