-- Rollback of P4 (20261228110000, material supply position, #641).  P5 stays.  Restores the three replaced functions and the report document's settings from app_private.r3_rollback_defs (part 4)
-- and removes the four new functions.  No table or data was created by P4.  Ledger row removal is a separate step.
SET LOCAL lock_timeout='15s'; SET LOCAL statement_timeout='5min';
DO $restore$
DECLARE r record;
BEGIN
 IF (SELECT count(*) FROM app_private.r3_rollback_defs WHERE part=4)<>4 THEN RAISE EXCEPTION 'P4 rollback: expected 4 captured definitions'; END IF;
 FOR r IN SELECT signature,definition,def_md5,acl FROM app_private.r3_rollback_defs WHERE part=4 LOOP
  EXECUTE r.definition;
  IF md5(pg_get_functiondef(r.signature::regprocedure)) IS DISTINCT FROM r.def_md5 THEN RAISE EXCEPTION 'P4 rollback: % not restored exactly',r.signature; END IF;
  IF (SELECT proacl::text FROM pg_proc WHERE oid=r.signature::regprocedure) IS DISTINCT FROM r.acl THEN RAISE EXCEPTION 'P4 rollback: permissions of % differ',r.signature; END IF;
 END LOOP;
 DELETE FROM app_private.r3_rollback_defs WHERE part=4;
END $restore$;
DROP FUNCTION periodic_private.material_supply_position_v1(jsonb,date);
DROP FUNCTION periodic_private.material_shortage_population_v1(boolean);
DROP FUNCTION periodic_private.material_generation_v1();
DROP FUNCTION periodic_private.ind_item_visible_v1(jsonb);
