\set ON_ERROR_STOP on
-- ATOMIC rollback of the two coupled migrations (#641), in REVERSE order, and their ledger rows, in ONE transaction.
-- Run (agent stopped, queue drained, from this directory):  PGCLIENTENCODING=UTF8 psql "$DIRECT_DB_URL" -X -f rollback-atomic-641.sql
-- 1. this cutover first (canonical tables renamed back, history archived, definitions/ACLs/sequence grants restored exactly), 2. then the candidate.
BEGIN;
SET LOCAL lock_timeout = '15s';
\ir ind-canonical-641-rollback.sql
\ir ../periodic-reporting/ei-final-closure-evidence-641-rollback.sql
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20261223120000','20261222190036');
COMMIT;
\echo IND_CANONICAL_641_ATOMIC_ROLLBACK_COMMITTED
