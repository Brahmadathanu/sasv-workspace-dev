-- Rollback of 20261223120000_ind_canonical_stock_consumption_641 (#641). One transaction; fails closed; never deletes history.
--   * refuses while any IND job is queued / in progress (drain the queue and stop the agent first)
--   * archives every canonical row (all columns, all provenance) into app_private before reverting
--   * re-creates the pre-cutover table names, views, functions and ACLs from the definitions captured by the migration (hash-checked)
--   * the publication evidence stays in app_private under a timestamped name; nothing is dropped except the cutover's own helper functions
-- After rollback run the OLD agent only (the v5.14-ind641 agent would reject the retired job types).
-- the captured definitions were printed relative to the default search path
SET search_path TO public, pg_catalog;

-- BEGIN PREIMAGE VERIFY
DO $verify$
DECLARE n integer; r record;
BEGIN
 IF to_regclass('public.tally_ind_stock_snapshot') IS NULL OR to_regclass('public.tally_ind_monthly_consumption') IS NULL OR to_regclass('app_private.ind_canonical_rollback_defs') IS NULL THEN
  RAISE EXCEPTION 'nothing to roll back: the IND canonical cutover is not applied' USING ERRCODE='object_not_in_prerequisite_state';
 END IF;
 SELECT count(*) INTO n FROM public.etl_jobs WHERE status IN ('queued','in_progress')
   AND (job_type IN ('PARSE_IND_STOCK_SNAPSHOT','PARSE_IND_MONTHLY')
        OR (job_type='FETCH_XML' AND params->>'request_path' ~* '(ind_stock_and_rate|fuel_items_stock_and_rate|item_monthly_summary)_request\.xml'));
 IF n<>0 THEN RAISE EXCEPTION 'rollback refused: % queued/in-progress IND jobs; stop the agent, let them finish or cancel them deliberately', n USING ERRCODE='object_not_in_prerequisite_state'; END IF;
 -- the captured definitions must be intact (they are the only source of the restored text)
 FOR r IN SELECT name,definition,definition_md5 FROM app_private.ind_canonical_rollback_defs WHERE kind IN ('function','view') LOOP
  IF md5(r.definition)<>r.definition_md5 THEN RAISE EXCEPTION 'captured definition of % is corrupt', r.name; END IF;
 END LOOP;
END $verify$;
-- END PREIMAGE VERIFY

SELECT set_config('app.ind_publication_run','rollback-641',true);
LOCK TABLE public.tally_ind_stock_snapshot, public.tally_ind_monthly_consumption, public.tally_fuel_stock_snapshot_retired_641 IN ACCESS EXCLUSIVE MODE;

-- 1. archive everything (complete canonical history incl. post-cutover provenance, unknown quantities, replaced-row evidence)
DO $arch$
DECLARE ts text := to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYYMMDD"T"HH24MISSUS'); i record;
BEGIN
 EXECUTE format('CREATE TABLE app_private.%I AS TABLE public.tally_ind_stock_snapshot','ind_stock_snapshot_rollback_archive_'||ts);
 EXECUTE format('CREATE TABLE app_private.%I AS TABLE public.tally_ind_monthly_consumption','ind_monthly_consumption_rollback_archive_'||ts);
 EXECUTE format('ALTER TABLE app_private.ind_publication_run RENAME TO %I','ind_publication_run_rolled_back_'||ts);
 EXECUTE format('ALTER TABLE app_private.ind_publication_replaced_row RENAME TO %I','ind_publication_replaced_row_rolled_back_'||ts);
 EXECUTE format('ALTER TABLE app_private.ind_canonical_rollback_defs RENAME TO %I','ind_canonical_rollback_defs_'||ts);
 FOR i IN SELECT indexname FROM pg_indexes WHERE schemaname='app_private' AND tablename IN ('ind_publication_run_rolled_back_'||ts,'ind_publication_replaced_row_rolled_back_'||ts,'ind_canonical_rollback_defs_'||ts) LOOP
  EXECUTE format('ALTER INDEX app_private.%I RENAME TO %I',i.indexname,left(i.indexname,40)||'_'||ts);   -- the names are free for a later re-apply
 END LOOP;
 PERFORM set_config('app.ind_rollback_defs','ind_canonical_rollback_defs_'||ts,true);
END $arch$;

-- 2. FUEL archive becomes the fuel table again; rows published after the cutover are carried back (a replaced date takes the new rows)
DROP TRIGGER ind_retired_write_guard ON public.tally_fuel_stock_snapshot_retired_641;
ALTER TABLE public.tally_fuel_stock_snapshot_retired_641 RENAME TO tally_fuel_stock_snapshot;
ALTER POLICY tally_fuel_stock_snapshot_retired_641_authenticated_read ON public.tally_fuel_stock_snapshot RENAME TO tally_fuel_stock_snapshot_authenticated_read;
ALTER POLICY tally_fuel_stock_snapshot_retired_641_etl_admin_write ON public.tally_fuel_stock_snapshot RENAME TO tally_fuel_stock_snapshot_etl_admin_write;
COMMENT ON TABLE public.tally_fuel_stock_snapshot IS NULL;
DELETE FROM public.tally_fuel_stock_snapshot f
 WHERE f.as_of_date IN (SELECT DISTINCT as_of_date FROM public.tally_ind_stock_snapshot WHERE source_group='FUEL' AND legacy_origin IS NULL);
INSERT INTO public.tally_fuel_stock_snapshot(as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at)
 SELECT as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at FROM public.tally_ind_stock_snapshot
 WHERE source_group='FUEL' AND qty_value IS NOT NULL AND as_of_date IN (SELECT DISTINCT as_of_date FROM public.tally_ind_stock_snapshot WHERE source_group='FUEL' AND legacy_origin IS NULL);

-- 3. canonical stock table returns to its original shape and name (IND rows only; FUEL rows live in the fuel table again)
DROP TRIGGER ind_canonical_write_guard ON public.tally_ind_stock_snapshot;
DROP TRIGGER ind_canonical_truncate_guard ON public.tally_ind_stock_snapshot;
DROP TRIGGER ind_canonical_write_guard ON public.tally_ind_monthly_consumption;
DROP TRIGGER ind_canonical_truncate_guard ON public.tally_ind_monthly_consumption;
DELETE FROM public.tally_ind_stock_snapshot WHERE source_group='FUEL' OR qty_value IS NULL;   -- unknown-quantity rows are kept only in the archive (the old schema cannot hold them)

ALTER TABLE public.tally_ind_stock_snapshot RENAME TO tally_consumables_stock_snapshot;
ALTER SEQUENCE public.tally_ind_stock_snapshot_id_seq RENAME TO tally_consumables_stock_snapshot_id_seq;
ALTER TABLE public.tally_consumables_stock_snapshot RENAME CONSTRAINT tally_ind_stock_snapshot_pkey TO tally_consumables_stock_snapshot_pkey;
ALTER TABLE public.tally_consumables_stock_snapshot RENAME CONSTRAINT tally_ind_stock_snapshot_uniq TO tally_consumables_stock_snapshot_uniq;
ALTER INDEX public.idx_ind_stock_snapshot_date RENAME TO idx_consumables_snapshot_date;
ALTER INDEX public.idx_ind_stock_snapshot_item RENAME TO idx_consumables_snapshot_item;
ALTER POLICY tally_ind_stock_snapshot_authenticated_read ON public.tally_consumables_stock_snapshot RENAME TO tally_consumables_stock_snapshot_authenticated_read;
ALTER POLICY tally_ind_stock_snapshot_etl_admin_write ON public.tally_consumables_stock_snapshot RENAME TO tally_consumables_stock_snapshot_etl_admin_write;

ALTER TABLE public.tally_ind_monthly_consumption RENAME TO tally_consumables_monthly_snapshot;
ALTER SEQUENCE public.tally_ind_monthly_consumption_id_seq RENAME TO tally_consumables_monthly_snapshot_id_seq;
ALTER TABLE public.tally_consumables_monthly_snapshot RENAME CONSTRAINT tally_ind_monthly_consumption_pkey TO tally_consumables_monthly_snapshot_pkey;
ALTER INDEX public.uq_ind_monthly_item_month RENAME TO uq_consumables_monthly_item_month;
ALTER POLICY tally_ind_monthly_consumption_authenticated_read ON public.tally_consumables_monthly_snapshot RENAME TO tally_consumables_monthly_snapshot_authenticated_read;
ALTER POLICY tally_ind_monthly_consumption_etl_admin_write ON public.tally_consumables_monthly_snapshot RENAME TO tally_consumables_monthly_snapshot_etl_admin_write;

-- 4. functions and views back to the captured definitions (enqueuers first: the callers refer to them)
DO $restore$
DECLARE defs text := current_setting('app.ind_rollback_defs'); r record; a text; g text;
BEGIN
 FOR r IN EXECUTE format($q$SELECT name,definition,acl FROM app_private.%I WHERE kind='function' ORDER BY (name ~ '^public\.enqueue_(daily|consumables)') DESC, name$q$,defs) LOOP
  EXECUTE r.definition;
  IF r.acl IS NOT NULL THEN        -- NULL = default privileges, which a re-created function already has
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',r.name);
   FOREACH a IN ARRAY r.acl LOOP
    g:=split_part(split_part(a,'=',1),'/',1);
    CONTINUE WHEN g IN ('postgres','supabase_admin');
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s',r.name,CASE WHEN g='' THEN 'PUBLIC' ELSE quote_ident(g) END);
   END LOOP;
  END IF;
 END LOOP;
 -- views: the consumption view takes its original name back first, then every captured definition is re-applied
 ALTER VIEW public.v_item_consumption_ind_monthly RENAME TO v_item_consumption_consumables_monthly;
 FOR r IN EXECUTE format($q$SELECT name,definition,reloptions FROM app_private.%I WHERE kind='view'$q$,defs) LOOP
  EXECUTE format('CREATE OR REPLACE VIEW %s AS %s',r.name,rtrim(r.definition,E'; \n\r'));
  IF r.reloptions IS NOT NULL THEN
   FOREACH a IN ARRAY r.reloptions LOOP EXECUTE format('ALTER VIEW %s SET (%s)',r.name,a); END LOOP;
  END IF;
 END LOOP;
END $restore$;

-- 5. tables lose the cutover's columns and constraints; their original ACLs return
ALTER TABLE public.tally_consumables_stock_snapshot
 DROP COLUMN source_group, DROP COLUMN qty_state, DROP COLUMN uom_text, DROP COLUMN company, DROP COLUMN run_id, DROP COLUMN source_hash, DROP COLUMN legacy_origin, DROP COLUMN legacy_id;
ALTER TABLE public.tally_consumables_stock_snapshot ALTER COLUMN qty_value SET NOT NULL;
COMMENT ON TABLE public.tally_consumables_stock_snapshot IS NULL;
ALTER TABLE public.tally_consumables_monthly_snapshot RENAME COLUMN legacy_group_name TO group_name;
UPDATE public.tally_consumables_monthly_snapshot SET group_name=CASE source_group WHEN 'FUEL' THEN 'RM Consumable' ELSE 'PLM Consumable' END WHERE group_name IS NULL;
ALTER TABLE public.tally_consumables_monthly_snapshot
 DROP COLUMN source_group, DROP COLUMN observation_state, DROP COLUMN observed_at, DROP COLUMN qty_state, DROP COLUMN uom_text, DROP COLUMN company, DROP COLUMN run_id, DROP COLUMN source_hash, DROP COLUMN provenance;
COMMENT ON TABLE public.tally_consumables_monthly_snapshot IS NULL;
DO $acl$
DECLARE defs text := current_setting('app.ind_rollback_defs'); r record; a text; g text; privs text; p text; list text;
BEGIN
 FOR r IN EXECUTE format($q$SELECT name,acl FROM app_private.%I WHERE kind='table'$q$,defs) LOOP
  EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, anon, authenticated, service_role',r.name);
  IF r.acl IS NOT NULL THEN
   FOREACH a IN ARRAY r.acl LOOP
    g:=split_part(a,'=',1); privs:=split_part(split_part(a,'=',2),'/',1);
    CONTINUE WHEN g IN ('postgres','supabase_admin');
    list:=NULL;
    FOREACH p IN ARRAY string_to_array(regexp_replace(privs,'(.)','\1,','g'),',') LOOP
     CONTINUE WHEN p='';
     list:=concat_ws(', ',list,CASE p WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' WHEN 'D' THEN 'TRUNCATE' WHEN 'x' THEN 'REFERENCES' WHEN 't' THEN 'TRIGGER' WHEN 'm' THEN 'MAINTAIN' END);
    END LOOP;
    IF list IS NOT NULL THEN EXECUTE format('GRANT %s ON %s TO %s',list,r.name,CASE WHEN g='' THEN 'PUBLIC' ELSE quote_ident(g) END); END IF;
   END LOOP;
  END IF;
 END LOOP;
END $acl$;

DO $seqacl$
DECLARE defs text := current_setting('app.ind_rollback_defs'); r record; a text; g text; privs text; p text; list text;
BEGIN
 FOR r IN EXECUTE format($q$SELECT name,acl FROM app_private.%I WHERE kind='sequence'$q$,defs) LOOP
  EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role',r.name);
  IF r.acl IS NOT NULL THEN
   FOREACH a IN ARRAY r.acl LOOP
    g:=split_part(a,'=',1); privs:=split_part(split_part(a,'=',2),'/',1);
    CONTINUE WHEN g IN ('postgres','supabase_admin');
    list:=NULL;
    FOREACH p IN ARRAY string_to_array(regexp_replace(privs,'(.)','\1,','g'),',') LOOP
     CONTINUE WHEN p='';
     list:=concat_ws(', ',list,CASE p WHEN 'r' THEN 'SELECT' WHEN 'w' THEN 'UPDATE' WHEN 'U' THEN 'USAGE' END);
    END LOOP;
    IF list IS NOT NULL THEN EXECUTE format('GRANT %s ON SEQUENCE %s TO %s',list,r.name,CASE WHEN g='' THEN 'PUBLIC' ELSE quote_ident(g) END); END IF;
   END LOOP;
  END IF;
 END LOOP;
END $seqacl$;

-- 6. the cutover's own helpers go (history and evidence stay in app_private under timestamped names)
DROP FUNCTION public.ind_publish_stock_snapshot_v1(jsonb,jsonb);
DROP FUNCTION public.ind_publish_monthly_consumption_v1(jsonb,jsonb);
DROP FUNCTION public.enqueue_daily_ind_stock_snapshot_jobs(date,text);
DROP FUNCTION public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean);
DROP FUNCTION public.ind_monthly_coverage_v1(date,date);
DROP FUNCTION app_private.ind_company_matches_fy_v1(text,date);
DROP FUNCTION app_private.ind_fy_start_v1(date);
DROP FUNCTION app_private.ind_canonical_write_guard_v1();
DROP FUNCTION app_private.ind_retired_table_guard_v1();

-- 7. post-conditions
DO $post$
BEGIN
 IF to_regclass('public.tally_ind_stock_snapshot') IS NOT NULL OR to_regclass('public.tally_ind_monthly_consumption') IS NOT NULL OR to_regclass('public.tally_fuel_stock_snapshot_retired_641') IS NOT NULL THEN RAISE EXCEPTION 'canonical names still bound'; END IF;
 IF to_regclass('public.tally_consumables_stock_snapshot') IS NULL OR to_regclass('public.tally_fuel_stock_snapshot') IS NULL OR to_regclass('public.tally_consumables_monthly_snapshot') IS NULL THEN RAISE EXCEPTION 'legacy tables not restored'; END IF;
 IF to_regprocedure('public.enqueue_daily_consumables_snapshot_jobs(date,text)') IS NULL OR to_regprocedure('public.enqueue_daily_fuel_snapshot_jobs(date,text)') IS NULL OR to_regprocedure('public.enqueue_consumables_monthly_jobs(date,text)') IS NULL THEN RAISE EXCEPTION 'legacy enqueuers not restored'; END IF;
END $post$;
