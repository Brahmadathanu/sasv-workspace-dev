-- Rolled-back PRODUCTION REHEARSAL of P5 then P4 (#641).  Run with psql from any folder:
--   psql "<session connection>" -X -v ON_ERROR_STOP=1 -f p5p4-rehearse.sql -o <private result file>
-- Everything happens inside ONE transaction that ends in ROLLBACK; an error also ends it without committing.  Nothing is left behind.
-- It takes about three minutes, mostly the first full material refresh.  Send the result privately; it is not for the repository.
\set ON_ERROR_STOP 1
\encoding UTF8
\timing on
BEGIN;
SET LOCAL lock_timeout='15s';
\echo === P5
\ir ../../supabase/migrations/20261228100000_material_refresh_sequence_641.sql
\echo === first refresh (publishes a generation)
SET LOCAL statement_timeout='5min';
SELECT app_private.run_material_refresh_v1('SCHEDULED') AS refresh;
SELECT step_ms, gates_outcome FROM app_private.material_refresh_generation ORDER BY generation_id DESC LIMIT 1;
\echo === P4
\ir ../../supabase/migrations/20261228110000_material_supply_position_641.sql
\echo === checks
\ir p5p4-rehearsal-checks.sql
ROLLBACK;
\echo === rolled back; nothing was committed
SELECT to_regprocedure('app_private.run_material_refresh_v1(text)') IS NULL AS p5_absent_after,
       to_regprocedure('periodic_private.material_shortage_population_v1()') IS NULL AS p4_absent_after;
