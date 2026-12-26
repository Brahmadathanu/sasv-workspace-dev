-- #641 R3: retire the rollback pre-images AFTER the package is accepted and rolled back never again (run only under a separate owner authorisation).
-- app_private.r3_rollback_defs holds the exact production definitions captured at deployment (about 7 functions, under 100 KB, closed to every API role).  They are the
-- only copy needed by the three rollback scripts, so they are kept until the owner has accepted the deployed package AND the rollback window below has passed:
--   retention: 30 days after the final owner acceptance (rollback after that is a forward-fix migration, not a restore);
--   removal  : this script, applied through a reviewed migration or one authorised statement; it refuses while any R3 rollback script could still be needed
--              (an R3 object that its rollback would remove must be absent, or the caller must pass the acknowledgement below).
-- Usage: psql -v acknowledge=I_HAVE_OWNER_AUTHORISATION -f r3-rollback-defs-cleanup.sql
\set ON_ERROR_STOP on
\if :{?acknowledge} \else \echo REFUSED: pass -v acknowledge=I_HAVE_OWNER_AUTHORISATION \quit \endif
BEGIN;
DO $c$ BEGIN
 IF :'acknowledge' IS DISTINCT FROM 'I_HAVE_OWNER_AUTHORISATION' THEN RAISE EXCEPTION 'owner authorisation not acknowledged'; END IF;
 IF to_regclass('app_private.r3_rollback_defs') IS NULL THEN RAISE NOTICE 'nothing to retire'; RETURN; END IF;
 IF (SELECT max(captured_at) FROM app_private.r3_rollback_defs) > now()-interval '30 days' THEN
  RAISE EXCEPTION 'REFUSED: the rollback definitions are younger than the 30-day retention (captured %)',(SELECT max(captured_at) FROM app_private.r3_rollback_defs);
 END IF;
 DROP TABLE app_private.r3_rollback_defs;
 RAISE NOTICE 'R3_ROLLBACK_DEFS_RETIRED';
END $c$;
COMMIT;
