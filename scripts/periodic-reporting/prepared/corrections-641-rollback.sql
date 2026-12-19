-- Rollback of the #641 corrections (run with psql from this directory).
BEGIN;
SET LOCAL lock_timeout='5s';
\ir corrections-641-rollback-body.sql
NOTIFY pgrst,'reload schema';
COMMIT;
