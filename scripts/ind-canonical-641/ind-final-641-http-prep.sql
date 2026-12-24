\set ON_ERROR_STOP on
-- Signed-HTTP preparation (disposable fixture only): runs INSIDE the periodic chain's open transaction, at the same point as the acceptance, after the
-- real candidate (20261222190036) and the real canonical IND migration (20261223120000).  It seeds the production-shaped data, applies the REAL forward
-- migration with its preimage guard intact, installs the deployed S5 writer verbatim, COMMITS and stops the run.  The HTTP harness then serves that database.
SET search_path TO public;
SET LOCAL app.ind_publication_run='migration-641';
\ir ind-final-641-seed.sql
ALTER VIEW public.v_stock_current_by_item SET (security_invoker='t');
\ir ../../supabase/migrations/20261224100000_ind_final_planning_correction_641.sql
SET search_path TO public;
\ir pr-writer-fixture.sql
\ir ind-final-641-http-setup.sql
COMMIT;
-- ends the whole psql run (a nested \q only ends this file): the harness expects exactly this marker
DO $$ BEGIN RAISE EXCEPTION 'IND_HTTP_PREP_DONE'; END $$;
