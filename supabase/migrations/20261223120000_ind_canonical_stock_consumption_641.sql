-- Canonical IND stock and consumption model, governed atomic publication and ETL identifier cutover (#641).
-- Forward-only; applied migrations are not edited.  Package: docs/executive-intelligence-r2/IND_CANONICAL_CUTOVER_PACKAGE_20261223.md
--
-- One category (IND = Indirect Materials and Utilities + Fuel), one stock position table, one monthly consumption table:
--   public.tally_consumables_stock_snapshot   -> RENAMED in place to public.tally_ind_stock_snapshot (+ provenance columns)
--   public.tally_fuel_stock_snapshot          -> rows MOVED into it (source_group='FUEL'); the table is kept as a frozen, write-refused archive
--   public.tally_consumables_monthly_snapshot -> RENAMED in place to public.tally_ind_monthly_consumption (+ observation evidence)
-- Existing rows are preserved with their original inserted_at, source_key and legacy origin/id.  Source group is provenance only.
-- All writes go through the governed RPCs public.ind_publish_stock_snapshot_v1 / ind_publish_monthly_consumption_v1 (one transaction,
-- scoped to one source group and date / one item and period; a failure leaves the previous snapshot untouched).  A write guard refuses
-- any other writer (dual-writer protection).  Dependent views, functions and ETL identifiers are re-pointed in this same migration.
-- Requires the evidence-correction candidate (20261222190036) to be applied first/in the same push: its IND functions are re-pointed here.
-- Rollback: scripts/ind-canonical-641/ind-canonical-641-rollback.sql (data and history preserved, definitions and ACLs restored, or fail closed).

-- pg_get_viewdef / pg_get_functiondef print names relative to the search path: the pinned hashes and the captured definitions assume the default one
SET search_path TO public, pg_catalog;

-- BEGIN PREIMAGE GUARD
DO $guard$
DECLARE r record; n integer;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('public.build_preset_jobs(text,jsonb)','5b71116c5a24e4f36570fff796cb540e'),
  ('public.compute_idempotency_key(text,jsonb)','4f41614bead408242f7404d57b25f356'),
  ('public.rpc_enqueue_job(text,jsonb,integer)','982832042215cc173bacd431e3cbe362'),
  ('public.enqueue_all_daily_heavy(date,text)','1b3d18ba8658fbccfee912af972232e8'),
  ('public.enqueue_all_daily_light(date,text)','c6f38c8924276f9a1568b18515720ef3'),
  ('public.rpc_run_master_aggregator(date,text)','1c615ed4ed4be2ff28fea3e52ae2c5bb'),
  ('public.enqueue_consumables_monthly_jobs(date,text)','eecd26e6eaa2a840c42e94fcf63be673'),
  ('public.enqueue_daily_consumables_snapshot_jobs(date,text)','011a1fa88e488de3ba139cabd5c2c601'),
  ('public.enqueue_daily_fuel_snapshot_jobs(date,text)','5ec4215ff5cad73841fd861bf752f008'),
  ('public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint)','696cb685cc36640e33a759c32fb44941'),
  ('app_private.ei_alerts_reporting_signals(timestamp with time zone)','75929733275cbb768b4ddb0357dbb714'),
  -- the planner AS REWRITTEN BY the evidence candidate 20261222190036 (production pre-image was ad06a1eb9790a84101a4a53752bea7f4; this migration never changes it)
  ('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)','16eee2702ba4eb246e5284d58bad7ef8'),
  ('app_private.ind_history_months_v1(date,date)','e0a3c96776ac315430367832c8fb5ee6'),
  ('app_private.ind_requirement_core_v1(date,date,text,boolean)','e1c78e3eec8a9ea492dbdb9f36485808'),
  ('periodic_private.exception_diagnostics_v1(boolean)','8727d4b91f10502fb1c5a7c338fd49f3')
 ) v(fn,hash) LOOP
  IF to_regprocedure(r.fn) IS NULL THEN
   RAISE EXCEPTION 'preimage missing: % (the evidence-correction candidate 20261222190036 must be applied first)', r.fn USING ERRCODE='object_not_in_prerequisite_state';
  END IF;
  IF md5(pg_get_functiondef(r.fn::regprocedure))<>r.hash THEN
   RAISE EXCEPTION 'preimage mismatch for %', r.fn USING ERRCODE='object_not_in_prerequisite_state';
  END IF;
 END LOOP;
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_current_by_item','76b9dcc588cbe04094d79b883b8440fd'),
  ('public.v_inv_snapshot_union','74eb3b9232f7b2efce246569cd75393e'),
  ('public.v_tally_stock_items_distinct','5f9da8a3e22ff23d21c2a9c7f7acff17'),
  ('public.v_item_consumption_consumables_monthly','8dba408d31af95e08259eaff82c05c91'),
  ('public.v_item_consumption_monthly_by_item','c09e0b2ebc714ca29c99a21621c4aa48')
 ) v(vw,hash) LOOP
  IF to_regclass(r.vw) IS NULL OR md5(pg_get_viewdef(r.vw::regclass))<>r.hash THEN
   RAISE EXCEPTION 'preimage mismatch for view %', r.vw USING ERRCODE='object_not_in_prerequisite_state';
  END IF;
 END LOOP;
 IF to_regclass('public.tally_ind_stock_snapshot') IS NOT NULL OR to_regclass('public.tally_ind_monthly_consumption') IS NOT NULL THEN
  RAISE EXCEPTION 'canonical IND tables already exist' USING ERRCODE='object_not_in_prerequisite_state';
 END IF;
 -- the two stock tables must be disjoint on (date,item), otherwise merging would silently lose a source
 SELECT count(*) INTO n FROM public.tally_fuel_stock_snapshot f JOIN public.tally_consumables_stock_snapshot c USING (as_of_date,tally_item_name);
 IF n<>0 THEN RAISE EXCEPTION 'fuel and consumables snapshots overlap on % (date,item) pairs', n USING ERRCODE='unique_violation'; END IF;
 -- quiesced: no queued/active job of a retiring type and no active fetch of a template this cutover renames
 SELECT count(*) INTO n FROM public.etl_jobs
  WHERE status IN ('queued','in_progress')
    AND (job_type IN ('PARSE_CONSUMABLES_STOCK_SNAPSHOT','PARSE_FUEL_STOCK_SNAPSHOT','PARSE_CONSUMABLES_MONTHLY')
         OR (job_type='FETCH_XML' AND params->>'request_path' ~* '(consumables_stock_and_rate|fuel_items_stock_and_rate|ind_stock_and_rate|item_monthly_summary)_?(request)?\.xml'));
 IF n<>0 THEN RAISE EXCEPTION 'cutover refused: % queued/in-progress IND/consumables/fuel jobs; drain the queue and stop the agent first', n USING ERRCODE='object_not_in_prerequisite_state'; END IF;
END $guard$;
-- END PREIMAGE GUARD

SELECT set_config('app.ind_publication_run','migration-641',true);

-- ---- helpers (session-local) ------------------------------------------------------------------------------------------------------------
CREATE FUNCTION pg_temp.ind_rx(txt text, pat text, rep text, expect integer DEFAULT 1) RETURNS text LANGUAGE plpgsql AS $h$
DECLARE c integer;
BEGIN
 SELECT count(*) INTO c FROM regexp_matches(txt, pat, 'g');
 IF c<>expect THEN RAISE EXCEPTION 'anchor %: expected % occurrence(s), found %', left(pat,70), expect, c; END IF;
 RETURN regexp_replace(txt, pat, rep, 'g');
END $h$;

-- ---- 0. rollback store and publication evidence ------------------------------------------------------------------------------------------
CREATE TABLE app_private.ind_canonical_rollback_defs(
 name text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('function','view','table','sequence')), definition text NOT NULL, definition_md5 text NOT NULL,
 reloptions text[], acl text[], captured_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON app_private.ind_canonical_rollback_defs FROM PUBLIC, anon, authenticated;

INSERT INTO app_private.ind_canonical_rollback_defs(name,kind,definition,definition_md5,acl)
SELECT v.fn,'function',pg_get_functiondef(v.fn::regprocedure),md5(pg_get_functiondef(v.fn::regprocedure)),
       (SELECT p.proacl::text[] FROM pg_proc p WHERE p.oid=v.fn::regprocedure)
FROM (VALUES
 ('public.build_preset_jobs(text,jsonb)'),('public.compute_idempotency_key(text,jsonb)'),('public.rpc_enqueue_job(text,jsonb,integer)'),
 ('public.enqueue_all_daily_heavy(date,text)'),('public.enqueue_all_daily_light(date,text)'),('public.rpc_run_master_aggregator(date,text)'),
 ('public.enqueue_consumables_monthly_jobs(date,text)'),('public.enqueue_daily_consumables_snapshot_jobs(date,text)'),
 ('public.enqueue_daily_fuel_snapshot_jobs(date,text)'),('public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint)'),
 ('app_private.ei_alerts_reporting_signals(timestamp with time zone)'),
 ('app_private.ind_history_months_v1(date,date)'),('app_private.ind_requirement_core_v1(date,date,text,boolean)'),('periodic_private.exception_diagnostics_v1(boolean)')) v(fn);
INSERT INTO app_private.ind_canonical_rollback_defs(name,kind,definition,definition_md5,reloptions,acl)
SELECT v.vw,'view',pg_get_viewdef(v.vw::regclass),md5(pg_get_viewdef(v.vw::regclass)),
       (SELECT c.reloptions FROM pg_class c WHERE c.oid=v.vw::regclass),(SELECT c.relacl::text[] FROM pg_class c WHERE c.oid=v.vw::regclass)
FROM (VALUES ('public.v_stock_current_by_item'),('public.v_inv_snapshot_union'),('public.v_tally_stock_items_distinct'),
             ('public.v_item_consumption_consumables_monthly')) v(vw);

INSERT INTO app_private.ind_canonical_rollback_defs(name,kind,definition,definition_md5,reloptions,acl)
SELECT v.t,'table','',md5(''),(SELECT c.reloptions FROM pg_class c WHERE c.oid=v.t::regclass),(SELECT c.relacl::text[] FROM pg_class c WHERE c.oid=v.t::regclass)
FROM (VALUES ('public.tally_consumables_stock_snapshot'),('public.tally_fuel_stock_snapshot'),('public.tally_consumables_monthly_snapshot')) v(t);
INSERT INTO app_private.ind_canonical_rollback_defs(name,kind,definition,definition_md5,acl)
SELECT v.t,'sequence','',md5(''),(SELECT c.relacl::text[] FROM pg_class c WHERE c.oid=v.t::regclass)
FROM (VALUES ('public.tally_consumables_stock_snapshot_id_seq'),('public.tally_fuel_stock_snapshot_id_seq'),('public.tally_consumables_monthly_snapshot_id_seq')) v(t);

CREATE TABLE app_private.ind_publication_run(
 run_id uuid PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('STOCK','MONTHLY')),
 source_group text NOT NULL CHECK (source_group IN ('INDIRECT MATERIALS AND UTILITIES','FUEL')),
 as_of_date date, item_name text, period_from date, period_to date,
 company text NOT NULL, source_key text NOT NULL, source_hash text NOT NULL CHECK (source_hash ~ '^[0-9a-f]{64}$'),
 source_bytes bigint, request_template text, row_count integer NOT NULL CHECK (row_count>0),
 summary jsonb NOT NULL DEFAULT '{}'::jsonb, previous_row_count integer, fetched_at timestamptz, agent_version text,
 published_at timestamptz NOT NULL DEFAULT now(),
 txid bigint NOT NULL DEFAULT txid_current(),   -- the publishing transaction: the write guard accepts a row only inside the transaction that registered its run
 CHECK ((kind='STOCK' AND as_of_date IS NOT NULL AND item_name IS NULL AND period_from IS NULL)
     OR (kind='MONTHLY' AND as_of_date IS NULL AND item_name IS NOT NULL AND period_from IS NOT NULL AND period_to IS NOT NULL)));
CREATE INDEX ind_publication_run_stock_idx ON app_private.ind_publication_run(source_group,as_of_date DESC) WHERE kind='STOCK';
CREATE INDEX ind_publication_run_monthly_idx ON app_private.ind_publication_run(item_name,period_from) WHERE kind='MONTHLY';
CREATE TABLE app_private.ind_publication_replaced_row(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, replaced_by_run uuid NOT NULL, kind text NOT NULL,
 source_group text, as_of_date date, month_start_date date, item_name text, payload jsonb NOT NULL, replaced_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ind_publication_replaced_row_run_idx ON app_private.ind_publication_replaced_row(replaced_by_run);
ALTER TABLE app_private.ind_publication_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.ind_publication_replaced_row ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.ind_publication_run, app_private.ind_publication_replaced_row FROM PUBLIC, anon, authenticated;
GRANT SELECT ON app_private.ind_publication_run, app_private.ind_publication_replaced_row TO service_role;

-- ---- 1. canonical stock table (in-place rename of the consumables table) ---------------------------------------------------------------
ALTER TABLE public.tally_consumables_stock_snapshot RENAME TO tally_ind_stock_snapshot;
ALTER SEQUENCE public.tally_consumables_stock_snapshot_id_seq RENAME TO tally_ind_stock_snapshot_id_seq;
ALTER TABLE public.tally_ind_stock_snapshot RENAME CONSTRAINT tally_consumables_stock_snapshot_pkey TO tally_ind_stock_snapshot_pkey;
ALTER TABLE public.tally_ind_stock_snapshot RENAME CONSTRAINT tally_consumables_stock_snapshot_uniq TO tally_ind_stock_snapshot_uniq;
ALTER INDEX public.idx_consumables_snapshot_date RENAME TO idx_ind_stock_snapshot_date;
ALTER INDEX public.idx_consumables_snapshot_item RENAME TO idx_ind_stock_snapshot_item;
ALTER POLICY tally_consumables_stock_snapshot_authenticated_read ON public.tally_ind_stock_snapshot RENAME TO tally_ind_stock_snapshot_authenticated_read;
ALTER POLICY tally_consumables_stock_snapshot_etl_admin_write ON public.tally_ind_stock_snapshot RENAME TO tally_ind_stock_snapshot_etl_admin_write;
ALTER TABLE public.tally_ind_stock_snapshot
 ADD COLUMN source_group text, ADD COLUMN qty_state text, ADD COLUMN uom_text text, ADD COLUMN company text,
 ADD COLUMN run_id uuid, ADD COLUMN source_hash text, ADD COLUMN legacy_origin text, ADD COLUMN legacy_id bigint;
UPDATE public.tally_ind_stock_snapshot SET source_group='INDIRECT MATERIALS AND UTILITIES', qty_state='REPORTED',
 legacy_origin='tally_consumables_stock_snapshot', legacy_id=id;
INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at,source_group,qty_state,legacy_origin,legacy_id)
SELECT as_of_date,tally_item_name,qty_value,rate_value,source_key,inserted_at,'FUEL','REPORTED','tally_fuel_stock_snapshot',id
FROM public.tally_fuel_stock_snapshot;
ALTER TABLE public.tally_ind_stock_snapshot
 ALTER COLUMN source_group SET NOT NULL, ALTER COLUMN qty_state SET NOT NULL, ALTER COLUMN qty_state SET DEFAULT 'REPORTED',
 ALTER COLUMN qty_value DROP NOT NULL,
 ADD CONSTRAINT tally_ind_stock_snapshot_group_chk CHECK (source_group IN ('INDIRECT MATERIALS AND UTILITIES','FUEL')),
 ADD CONSTRAINT tally_ind_stock_snapshot_qty_state_chk CHECK ((qty_state='REPORTED' AND qty_value IS NOT NULL) OR (qty_state='NOT_REPORTED' AND qty_value IS NULL)),
 ADD CONSTRAINT tally_ind_stock_snapshot_run_fk FOREIGN KEY (run_id) REFERENCES app_private.ind_publication_run(run_id);
CREATE INDEX tally_ind_stock_snapshot_group_date_idx ON public.tally_ind_stock_snapshot(source_group,as_of_date);
COMMENT ON TABLE public.tally_ind_stock_snapshot IS 'Canonical IND closing-stock position (#641). One row per Tally item and date; source_group (INDIRECT MATERIALS AND UTILITIES | FUEL) is provenance only. Written ONLY by public.ind_publish_stock_snapshot_v1. qty_state NOT_REPORTED = Tally printed no closing quantity (unknown, never zero). Rows with legacy_origin were moved/renamed from tally_consumables_stock_snapshot / tally_fuel_stock_snapshot unchanged.';

-- ---- 2. canonical monthly consumption (in-place rename of the consumables monthly table) -----------------------------------------------
ALTER TABLE public.tally_consumables_monthly_snapshot RENAME TO tally_ind_monthly_consumption;
ALTER SEQUENCE public.tally_consumables_monthly_snapshot_id_seq RENAME TO tally_ind_monthly_consumption_id_seq;
ALTER TABLE public.tally_ind_monthly_consumption RENAME CONSTRAINT tally_consumables_monthly_snapshot_pkey TO tally_ind_monthly_consumption_pkey;
ALTER INDEX public.uq_consumables_monthly_item_month RENAME TO uq_ind_monthly_item_month;
ALTER POLICY tally_consumables_monthly_snapshot_authenticated_read ON public.tally_ind_monthly_consumption RENAME TO tally_ind_monthly_consumption_authenticated_read;
ALTER POLICY tally_consumables_monthly_snapshot_etl_admin_write ON public.tally_ind_monthly_consumption RENAME TO tally_ind_monthly_consumption_etl_admin_write;
ALTER TABLE public.tally_ind_monthly_consumption RENAME COLUMN group_name TO legacy_group_name;
ALTER TABLE public.tally_ind_monthly_consumption
 ADD COLUMN source_group text, ADD COLUMN observation_state text, ADD COLUMN observed_at timestamptz, ADD COLUMN qty_state text,
 ADD COLUMN uom_text text, ADD COLUMN company text, ADD COLUMN run_id uuid, ADD COLUMN source_hash text, ADD COLUMN provenance text;
-- Legacy rows: the previous importer wrote twelve rows per FY, including zero placeholders for months that had not ended.  A row is an
-- observation only if it was written after its month ended (same rule the evidence candidate used); the rest are kept as history but
-- are excluded from consumption evidence.  Nothing is deleted and no inserted_at is changed.
UPDATE public.tally_ind_monthly_consumption SET
 source_group=CASE legacy_group_name WHEN 'RM Consumable' THEN 'FUEL' ELSE 'INDIRECT MATERIALS AND UTILITIES' END,
 observation_state=CASE WHEN inserted_at>=((month_start_date+interval '1 month')::timestamp AT TIME ZONE 'Asia/Kolkata') THEN 'OBSERVED' ELSE 'PLACEHOLDER' END,
 observed_at=CASE WHEN inserted_at>=((month_start_date+interval '1 month')::timestamp AT TIME ZONE 'Asia/Kolkata') THEN inserted_at END,
 qty_state='REPORTED', provenance='LEGACY_FY_IMPORT';
ALTER TABLE public.tally_ind_monthly_consumption
 ALTER COLUMN source_group SET NOT NULL, ALTER COLUMN observation_state SET NOT NULL, ALTER COLUMN qty_state SET NOT NULL, ALTER COLUMN qty_state SET DEFAULT 'REPORTED',
 ADD CONSTRAINT tally_ind_monthly_group_chk CHECK (source_group IN ('INDIRECT MATERIALS AND UTILITIES','FUEL')),
 ADD CONSTRAINT tally_ind_monthly_obs_chk CHECK (observation_state IN ('OBSERVED','PLACEHOLDER','NOT_REPORTED')
   AND (observation_state<>'OBSERVED' OR observed_at IS NOT NULL)),
 ADD CONSTRAINT tally_ind_monthly_qty_state_chk CHECK (qty_state IN ('REPORTED','NO_MOVEMENT_LISTED','NOT_REPORTED')),
 ADD CONSTRAINT tally_ind_monthly_run_fk FOREIGN KEY (run_id) REFERENCES app_private.ind_publication_run(run_id);
CREATE INDEX tally_ind_monthly_item_month_idx ON public.tally_ind_monthly_consumption(tally_item_name,month_start_date) WHERE observation_state='OBSERVED';
COMMENT ON TABLE public.tally_ind_monthly_consumption IS 'Canonical IND monthly consumption (#641). A row exists only for a month the source report listed; observation_state OBSERVED = written after the month closed, PLACEHOLDER = legacy zero row for a month not yet ended (history only, never evidence). Written ONLY by public.ind_publish_monthly_consumption_v1. group_name was renamed legacy_group_name (the RM/PLM Consumable labels were false categories).';

-- ---- 3. dependents (definitions captured by the preimage guard above; rewritten from them) -------------------------------------------------
DO $views$
DECLARE d text; ro text[]; o text;
BEGIN
 -- v_stock_current_by_item: consumable branch = canonical rows that are not FUEL, fuel branch = canonical FUEL rows (latest date per branch, as before)
 d:=(SELECT definition FROM app_private.ind_canonical_rollback_defs WHERE name='public.v_stock_current_by_item');
 d:=pg_temp.ind_rx(d,'max\(tally_consumables_stock_snapshot\.as_of_date\) AS as_of_date\s+FROM tally_consumables_stock_snapshot\s+\)',
   'max(i.as_of_date) AS as_of_date FROM tally_ind_stock_snapshot i WHERE i.source_group <> ''FUEL'')');
 d:=pg_temp.ind_rx(d,'FROM \(tally_consumables_stock_snapshot s\s+JOIN latest_cons d USING \(as_of_date\)\)',
   'FROM (tally_ind_stock_snapshot s JOIN latest_cons d USING (as_of_date)) WHERE s.source_group <> ''FUEL''');
 d:=pg_temp.ind_rx(d,'max\(tally_fuel_stock_snapshot\.as_of_date\) AS as_of_date\s+FROM tally_fuel_stock_snapshot\s+\)',
   'max(i.as_of_date) AS as_of_date FROM tally_ind_stock_snapshot i WHERE i.source_group = ''FUEL'')');
 d:=pg_temp.ind_rx(d,'FROM \(tally_fuel_stock_snapshot s\s+JOIN latest_fuel d USING \(as_of_date\)\)',
   'FROM (tally_ind_stock_snapshot s JOIN latest_fuel d USING (as_of_date)) WHERE s.source_group = ''FUEL''');
 -- stock evidence is all-or-nothing per item: an unreported quantity (NULL) or a mapped Tally name that the report does not list makes the item's stock UNKNOWN
 -- (NULL, so the planning core sends it to STOCK_MAPPING_REVIEW); a partial sum is never presented as the item's stock, and a zero is only ever a reported zero
 d:=pg_temp.ind_rx(d,'sum\(c\.qty_value\) AS qty_value',
   'CASE WHEN bool_or(c.qty_value IS NULL) OR count(*) < (SELECT count(*) FROM inv_stock_item_alias x WHERE x.inv_stock_item_id = sic.stock_item_id AND x.source_system = ''tally''::text AND x.source_kind = ''consumable''::text AND x.status = ''mapped''::text) THEN NULL::numeric ELSE sum(c.qty_value) END AS qty_value');
 d:=pg_temp.ind_rx(d,'sum\(f\.qty_value\) AS qty_value',
   'CASE WHEN bool_or(f.qty_value IS NULL) OR count(*) < (SELECT count(*) FROM inv_stock_item_alias x WHERE x.inv_stock_item_id = sic.stock_item_id AND x.source_system = ''tally''::text AND x.source_kind = ''fuel''::text AND x.status = ''mapped''::text) THEN NULL::numeric ELSE sum(f.qty_value) END AS qty_value');
 IF d ~ 'tally_consumables_stock_snapshot|tally_fuel_stock_snapshot' THEN RAISE EXCEPTION 'v_stock_current_by_item still names a legacy table'; END IF;
 EXECUTE 'CREATE OR REPLACE VIEW public.v_stock_current_by_item AS '||rtrim(d,E'; \n\r');
END $views$;

CREATE OR REPLACE VIEW public.v_inv_snapshot_union AS
 SELECT 'rm_ready'::text AS source, tally_rm_stock_snapshot.as_of_date, tally_rm_stock_snapshot.tally_item_name, tally_rm_stock_snapshot.qty_value FROM public.tally_rm_stock_snapshot
UNION ALL
 SELECT 'rm_rms'::text AS source, tally_rm_rms_stock_snapshot.as_of_date, tally_rm_rms_stock_snapshot.tally_item_name, tally_rm_rms_stock_snapshot.qty_value FROM public.tally_rm_rms_stock_snapshot
UNION ALL
 SELECT 'plm'::text AS source, tally_plm_stock_snapshot.as_of_date, tally_plm_stock_snapshot.tally_item_name, tally_plm_stock_snapshot.qty_value FROM public.tally_plm_stock_snapshot
UNION ALL
 SELECT 'fuel'::text AS source, i.as_of_date, i.tally_item_name, i.qty_value FROM public.tally_ind_stock_snapshot i WHERE i.source_group = 'FUEL'
UNION ALL
 SELECT 'consumables'::text AS source, i.as_of_date, i.tally_item_name, i.qty_value FROM public.tally_ind_stock_snapshot i WHERE i.source_group <> 'FUEL';

CREATE OR REPLACE VIEW public.v_tally_stock_items_distinct AS
 SELECT 'rm'::text AS source_kind, tally_rm_stock_snapshot.tally_item_name, min(tally_rm_stock_snapshot.as_of_date) AS first_seen, max(tally_rm_stock_snapshot.as_of_date) AS last_seen
   FROM public.tally_rm_stock_snapshot GROUP BY tally_rm_stock_snapshot.tally_item_name
UNION ALL
 SELECT 'plm'::text AS source_kind, tally_plm_stock_snapshot.tally_item_name, min(tally_plm_stock_snapshot.as_of_date) AS first_seen, max(tally_plm_stock_snapshot.as_of_date) AS last_seen
   FROM public.tally_plm_stock_snapshot GROUP BY tally_plm_stock_snapshot.tally_item_name
UNION ALL
 SELECT 'consumable'::text AS source_kind, i.tally_item_name, min(i.as_of_date) AS first_seen, max(i.as_of_date) AS last_seen
   FROM public.tally_ind_stock_snapshot i WHERE i.source_group <> 'FUEL' GROUP BY i.tally_item_name
UNION ALL
 SELECT 'fuel'::text AS source_kind, i.tally_item_name, min(i.as_of_date) AS first_seen, max(i.as_of_date) AS last_seen
   FROM public.tally_ind_stock_snapshot i WHERE i.source_group = 'FUEL' GROUP BY i.tally_item_name;

-- consumption view: renamed (dependents are bound by OID) and restricted to months that were actually observed
ALTER VIEW public.v_item_consumption_consumables_monthly RENAME TO v_item_consumption_ind_monthly;
CREATE OR REPLACE VIEW public.v_item_consumption_ind_monthly AS
 WITH base AS (
   SELECT t.month_start_date, t.fy_start_date, t.month_label, t.tally_item_name, t.out_qty_value, a.inv_stock_item_id
   FROM (public.tally_ind_monthly_consumption t
     JOIN public.inv_stock_item_alias a ON (((a.tally_item_name = t.tally_item_name) AND (a.source_system = 'tally'::text) AND (a.inv_stock_item_id IS NOT NULL) AND (COALESCE(a.status, 'unmapped'::text) <> 'ignored'::text))))
   WHERE t.observation_state = 'OBSERVED')
 SELECT s.id AS inv_stock_item_id, s.code, s.name, cm.category_id, cat.code AS category_code, cat.label AS category_label,
    cm.subcategory_id, subcat.code AS subcategory_code, subcat.label AS subcategory_label,
    cm.group_id, grp.code AS group_code, grp.label AS group_label, cm.subgroup_id, sgr.code AS subgroup_code, sgr.label AS subgroup_label,
    CASE WHEN (grp.id = 40) THEN 'fuel'::text ELSE 'consumable'::text END AS source_kind,
    b.fy_start_date, b.month_start_date, b.month_label, (0)::numeric AS rm_pm_issue_qty, sum(b.out_qty_value) AS consumable_out_qty
   FROM ((((((base b
     JOIN public.inv_stock_item s ON ((s.id = b.inv_stock_item_id)))
     LEFT JOIN public.inv_stock_item_class_map cm ON ((cm.stock_item_id = s.id)))
     LEFT JOIN public.inv_class_category cat ON ((cat.id = cm.category_id)))
     LEFT JOIN public.inv_class_subcategory subcat ON ((subcat.id = cm.subcategory_id)))
     LEFT JOIN public.inv_class_group grp ON ((grp.id = cm.group_id)))
     LEFT JOIN public.inv_class_subgroup sgr ON ((sgr.id = cm.subgroup_id)))
  GROUP BY s.id, s.code, s.name, cm.category_id, cat.code, cat.label, cm.subcategory_id, subcat.code, subcat.label, cm.group_id, grp.code, grp.label, cm.subgroup_id, sgr.code, sgr.label,
        CASE WHEN (grp.id = 40) THEN 'fuel'::text ELSE 'consumable'::text END, b.fy_start_date, b.month_start_date, b.month_label;

DO $reopts$
DECLARE r record; o text;
BEGIN
 FOR r IN SELECT name,reloptions FROM app_private.ind_canonical_rollback_defs WHERE kind='view' LOOP
  CONTINUE WHEN r.reloptions IS NULL;
  FOREACH o IN ARRAY r.reloptions LOOP
   EXECUTE format('ALTER VIEW %s SET (%s)', CASE WHEN r.name='public.v_item_consumption_consumables_monthly' THEN 'public.v_item_consumption_ind_monthly' ELSE r.name END, o);
  END LOOP;
 END LOOP;
END $reopts$;

-- ---- 4. governed publication RPCs -------------------------------------------------------------------------------------------------------
CREATE FUNCTION app_private.ind_company_matches_fy_v1(p_company text, p_period_start date) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $f$
 SELECT coalesce((regexp_match(p_company,'(\d{4})\s*[-/]\s*\d{2,4}'))[1]::int
        = CASE WHEN extract(month FROM p_period_start)>=4 THEN extract(year FROM p_period_start)::int ELSE extract(year FROM p_period_start)::int-1 END,
        true)
$f$;

CREATE FUNCTION app_private.ind_fy_start_v1(p_d date) RETURNS date LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $f$
 SELECT make_date(CASE WHEN extract(month FROM p_d)>=4 THEN extract(year FROM p_d)::int ELSE extract(year FROM p_d)::int-1 END,4,1)
$f$;

CREATE FUNCTION public.ind_publish_stock_snapshot_v1(p_run jsonb, p_rows jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
 v_run uuid; v_group text; v_date date; v_hash text; v_n integer; v_prev app_private.ind_publication_run; v_old integer; v_names text[];
 v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_bad text;
BEGIN
 IF jsonb_typeof(p_run)<>'object' THEN RAISE EXCEPTION 'IND_PUBLISH_BAD_RUN' USING ERRCODE='invalid_parameter_value'; END IF;
 v_run:=(p_run->>'run_id')::uuid; v_group:=p_run->>'source_group'; v_date:=(p_run->>'as_of_date')::date; v_hash:=lower(coalesce(p_run->>'source_hash',''));
 IF v_group NOT IN ('INDIRECT MATERIALS AND UTILITIES','FUEL') THEN RAISE EXCEPTION 'IND_PUBLISH_SOURCE_GROUP: %',v_group USING ERRCODE='invalid_parameter_value'; END IF;
 IF v_date IS NULL OR v_date>v_today THEN RAISE EXCEPTION 'IND_PUBLISH_DATE: % is missing or in the future (IST today %)',v_date,v_today USING ERRCODE='invalid_parameter_value'; END IF;
 IF v_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'IND_PUBLISH_HASH' USING ERRCODE='invalid_parameter_value'; END IF;
 IF coalesce(btrim(p_run->>'company'),'')='' OR coalesce(btrim(p_run->>'source_key'),'')='' THEN RAISE EXCEPTION 'IND_PUBLISH_PROVENANCE' USING ERRCODE='invalid_parameter_value'; END IF;
 IF NOT app_private.ind_company_matches_fy_v1(p_run->>'company',v_date) THEN RAISE EXCEPTION 'IND_PUBLISH_COMPANY_FY: % does not belong to the financial year of %',p_run->>'company',v_date USING ERRCODE='invalid_parameter_value'; END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)=0 THEN RAISE EXCEPTION 'IND_PUBLISH_EMPTY: an empty report is never published' USING ERRCODE='invalid_parameter_value'; END IF;
 v_n:=jsonb_array_length(p_rows);
 IF v_n<>(p_run->>'row_count')::int THEN RAISE EXCEPTION 'IND_PUBLISH_COUNT_MISMATCH: run says %, payload has %',p_run->>'row_count',v_n USING ERRCODE='data_exception'; END IF;

 PERFORM pg_advisory_xact_lock(hashtextextended('ind-stock:'||v_date::text,641));   -- one stock publication per date at a time (both groups)
 SELECT * INTO v_prev FROM app_private.ind_publication_run WHERE run_id=v_run;
 IF FOUND THEN
  IF v_prev.kind='STOCK' AND v_prev.source_hash=v_hash AND v_prev.source_group=v_group AND v_prev.as_of_date=v_date THEN
   RETURN jsonb_build_object('status','ALREADY_PUBLISHED','run_id',v_run,'rows',v_prev.row_count);
  END IF;
  RAISE EXCEPTION 'IND_PUBLISH_RUN_CONFLICT: run % was published with different content',v_run USING ERRCODE='unique_violation';
 END IF;

 IF to_regclass('pg_temp._ind_in') IS NOT NULL THEN DROP TABLE pg_temp._ind_in; END IF;
 CREATE TEMP TABLE pg_temp._ind_in ON COMMIT DROP AS
  SELECT btrim(r.tally_item_name) AS tally_item_name, r.qty_value, r.qty_state, nullif(btrim(r.rate_value::text),'')::numeric(18,2) AS rate_value, nullif(btrim(r.uom_text),'') AS uom_text
  FROM jsonb_to_recordset(p_rows) AS r(tally_item_name text, qty_value numeric, qty_state text, rate_value numeric, uom_text text);
 IF EXISTS (SELECT 1 FROM pg_temp._ind_in WHERE tally_item_name IS NULL OR tally_item_name='') THEN RAISE EXCEPTION 'IND_PUBLISH_ITEM_NAME' USING ERRCODE='invalid_parameter_value'; END IF;
 IF EXISTS (SELECT 1 FROM pg_temp._ind_in WHERE qty_state NOT IN ('REPORTED','NOT_REPORTED') OR (qty_state='REPORTED')<>(qty_value IS NOT NULL)) THEN
  RAISE EXCEPTION 'IND_PUBLISH_QTY_STATE: quantity and state disagree (absent quantity must be NOT_REPORTED, never zero)' USING ERRCODE='data_exception'; END IF;
 SELECT string_agg(k,', ') INTO v_bad FROM (SELECT lower(regexp_replace(tally_item_name,'\s+',' ','g')) k FROM pg_temp._ind_in GROUP BY 1 HAVING count(*)>1 LIMIT 5) d;
 IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'IND_PUBLISH_DUPLICATE_ITEM: %',v_bad USING ERRCODE='unique_violation'; END IF;
 SELECT string_agg(i.tally_item_name,', ') INTO v_bad FROM (SELECT x.tally_item_name FROM pg_temp._ind_in x JOIN public.tally_ind_stock_snapshot s ON s.as_of_date=v_date AND s.source_group<>v_group
   AND lower(regexp_replace(s.tally_item_name,'\s+',' ','g'))=lower(regexp_replace(x.tally_item_name,'\s+',' ','g')) LIMIT 5) i;
 IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'IND_PUBLISH_CROSS_SOURCE_DUPLICATE: item(s) % already published for % by the other source group',v_bad,v_date USING ERRCODE='unique_violation'; END IF;
 SELECT string_agg(x.tally_item_name,', ') INTO v_bad FROM (SELECT n.tally_item_name FROM pg_temp._ind_in n
   JOIN LATERAL (SELECT s.uom_text FROM public.tally_ind_stock_snapshot s WHERE s.tally_item_name=n.tally_item_name AND s.uom_text IS NOT NULL ORDER BY s.as_of_date DESC LIMIT 1) p ON true
   WHERE n.uom_text IS NOT NULL AND lower(rtrim(btrim(n.uom_text),'.'))<>lower(rtrim(btrim(p.uom_text),'.')) LIMIT 5) x;
 IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'IND_PUBLISH_UOM_MISMATCH: unit changed for %',v_bad USING ERRCODE='data_exception'; END IF;

 PERFORM set_config('app.ind_publication_run',v_run::text,true);
 SELECT count(*) INTO v_old FROM public.tally_ind_stock_snapshot WHERE as_of_date=v_date AND source_group=v_group;
 INSERT INTO app_private.ind_publication_run(run_id,kind,source_group,as_of_date,company,source_key,source_hash,source_bytes,request_template,row_count,summary,previous_row_count,fetched_at,agent_version)
  VALUES(v_run,'STOCK',v_group,v_date,p_run->>'company',p_run->>'source_key',v_hash,(p_run->>'source_bytes')::bigint,p_run->>'request_template',v_n,coalesce(p_run->'summary','{}'::jsonb),v_old,
         (p_run->>'fetched_at')::timestamptz,p_run->>'agent_version');
 INSERT INTO app_private.ind_publication_replaced_row(replaced_by_run,kind,source_group,as_of_date,item_name,payload)
  SELECT v_run,'STOCK',s.source_group,s.as_of_date,s.tally_item_name,to_jsonb(s) FROM public.tally_ind_stock_snapshot s WHERE s.as_of_date=v_date AND s.source_group=v_group;
 DELETE FROM public.tally_ind_stock_snapshot WHERE as_of_date=v_date AND source_group=v_group;      -- scoped to this group and date only
 INSERT INTO public.tally_ind_stock_snapshot(as_of_date,tally_item_name,qty_value,qty_state,rate_value,uom_text,source_key,source_group,company,run_id,source_hash)
  SELECT v_date,tally_item_name,qty_value,qty_state,rate_value,uom_text,p_run->>'source_key',v_group,p_run->>'company',v_run,v_hash FROM pg_temp._ind_in;
 RETURN jsonb_build_object('status','PUBLISHED','run_id',v_run,'rows',v_n,'replaced_rows',v_old,'source_group',v_group,'as_of_date',v_date);
END $f$;

CREATE FUNCTION public.ind_publish_monthly_consumption_v1(p_run jsonb, p_rows jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
 v_run uuid; v_group text; v_item text; v_from date; v_to date; v_hash text; v_n integer; v_prev app_private.ind_publication_run; v_expect integer; v_bad text;
 v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_fy date; v_replaced integer;
BEGIN
 IF jsonb_typeof(p_run)<>'object' THEN RAISE EXCEPTION 'IND_PUBLISH_BAD_RUN' USING ERRCODE='invalid_parameter_value'; END IF;
 v_run:=(p_run->>'run_id')::uuid; v_group:=p_run->>'source_group'; v_item:=btrim(coalesce(p_run->>'item_name',''));
 v_from:=(p_run->>'period_from')::date; v_to:=(p_run->>'period_to')::date; v_hash:=lower(coalesce(p_run->>'source_hash',''));
 IF v_group NOT IN ('INDIRECT MATERIALS AND UTILITIES','FUEL') THEN RAISE EXCEPTION 'IND_PUBLISH_SOURCE_GROUP: %',v_group USING ERRCODE='invalid_parameter_value'; END IF;
 IF v_item='' THEN RAISE EXCEPTION 'IND_PUBLISH_ITEM_NAME' USING ERRCODE='invalid_parameter_value'; END IF;
 IF v_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'IND_PUBLISH_HASH' USING ERRCODE='invalid_parameter_value'; END IF;
 IF coalesce(btrim(p_run->>'company'),'')='' OR coalesce(btrim(p_run->>'source_key'),'')='' THEN RAISE EXCEPTION 'IND_PUBLISH_PROVENANCE' USING ERRCODE='invalid_parameter_value'; END IF;
 IF v_from IS NULL OR v_to IS NULL OR v_from<>date_trunc('month',v_from)::date OR v_to<>(date_trunc('month',v_to)+interval '1 month - 1 day')::date OR v_to<v_from THEN
  RAISE EXCEPTION 'IND_PUBLISH_PERIOD: % .. % is not a run of whole months',v_from,v_to USING ERRCODE='invalid_parameter_value'; END IF;
 IF (v_to+1)>v_today THEN RAISE EXCEPTION 'IND_PUBLISH_PERIOD_NOT_CLOSED: month ending % is not complete on % (IST); no future or partial months',v_to,v_today USING ERRCODE='invalid_parameter_value'; END IF;
 v_fy:=make_date(CASE WHEN extract(month FROM v_from)>=4 THEN extract(year FROM v_from)::int ELSE extract(year FROM v_from)::int-1 END,4,1);
 IF v_to>=(v_fy+interval '1 year')::date THEN RAISE EXCEPTION 'IND_PUBLISH_PERIOD_CROSSES_FY: % .. % spans two financial years',v_from,v_to USING ERRCODE='invalid_parameter_value'; END IF;
 IF NOT app_private.ind_company_matches_fy_v1(p_run->>'company',v_from) THEN RAISE EXCEPTION 'IND_PUBLISH_COMPANY_FY: % does not belong to the financial year of %',p_run->>'company',v_from USING ERRCODE='invalid_parameter_value'; END IF;
 v_expect:=(extract(year FROM age(v_to+1,v_from))*12+extract(month FROM age(v_to+1,v_from)))::int;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)<>v_expect OR (p_run->>'row_count')::int<>v_expect THEN
  RAISE EXCEPTION 'IND_PUBLISH_COVERAGE: expected exactly % month rows, got %',v_expect,coalesce(jsonb_array_length(p_rows),0) USING ERRCODE='data_exception'; END IF;
 v_n:=v_expect;

 PERFORM pg_advisory_xact_lock(hashtextextended('ind-monthly:'||lower(v_item),641));
 SELECT * INTO v_prev FROM app_private.ind_publication_run WHERE run_id=v_run;
 IF FOUND THEN
  IF v_prev.kind='MONTHLY' AND v_prev.source_hash=v_hash AND v_prev.item_name=v_item AND v_prev.period_from=v_from AND v_prev.period_to=v_to THEN
   RETURN jsonb_build_object('status','ALREADY_PUBLISHED','run_id',v_run,'rows',v_prev.row_count);
  END IF;
  RAISE EXCEPTION 'IND_PUBLISH_RUN_CONFLICT: run % was published with different content',v_run USING ERRCODE='unique_violation';
 END IF;

 IF to_regclass('pg_temp._ind_in') IS NOT NULL THEN DROP TABLE pg_temp._ind_in; END IF;
 CREATE TEMP TABLE pg_temp._ind_in ON COMMIT DROP AS
  SELECT r.month_start_date, r.in_qty_value, r.out_qty_value, r.qty_state, nullif(btrim(r.uom_text),'') AS uom_text
  FROM jsonb_to_recordset(p_rows) AS r(month_start_date date, in_qty_value numeric, out_qty_value numeric, qty_state text, uom_text text);
 IF (SELECT count(DISTINCT month_start_date) FROM pg_temp._ind_in)<>v_n
    OR EXISTS (SELECT 1 FROM pg_temp._ind_in WHERE month_start_date IS NULL OR month_start_date<>date_trunc('month',month_start_date)::date OR month_start_date<v_from OR month_start_date>v_to) THEN
  RAISE EXCEPTION 'IND_PUBLISH_COVERAGE: month rows must be exactly the whole months of the period, once each' USING ERRCODE='data_exception'; END IF;
 -- zero is only ever an explicit reported figure; a month without an outward figure is NOT_REPORTED (unknown), never consumption of zero
 IF EXISTS (SELECT 1 FROM pg_temp._ind_in WHERE qty_state IS NULL OR qty_state NOT IN ('REPORTED','NO_MOVEMENT_LISTED','NOT_REPORTED')
                 OR (qty_state='NOT_REPORTED' AND out_qty_value IS NOT NULL) OR (qty_state<>'NOT_REPORTED' AND out_qty_value IS NULL)) THEN
  RAISE EXCEPTION 'IND_PUBLISH_QTY_STATE: an outward quantity must be present exactly when the month is REPORTED (absent = NOT_REPORTED, never zero)' USING ERRCODE='data_exception'; END IF;
 IF EXISTS (SELECT 1 FROM public.tally_ind_monthly_consumption m JOIN pg_temp._ind_in u ON u.month_start_date=m.month_start_date
            WHERE m.tally_item_name=v_item AND m.observation_state='OBSERVED' AND m.qty_state<>'NOT_REPORTED' AND u.qty_state='NOT_REPORTED') THEN
  RAISE EXCEPTION 'IND_PUBLISH_OBSERVATION_REGRESSION: a month already observed for % cannot be replaced by an unreported month',v_item USING ERRCODE='data_exception'; END IF;
 SELECT string_agg(DISTINCT lower(rtrim(btrim(uom_text),'.')),', ') INTO v_bad FROM pg_temp._ind_in WHERE uom_text IS NOT NULL;
 IF v_bad LIKE '%, %' THEN RAISE EXCEPTION 'IND_PUBLISH_UOM_MISMATCH: mixed units %',v_bad USING ERRCODE='data_exception'; END IF;
 SELECT string_agg(DISTINCT m.uom_text,', ') INTO v_bad FROM public.tally_ind_monthly_consumption m
  WHERE m.tally_item_name=v_item AND m.observation_state='OBSERVED' AND m.uom_text IS NOT NULL
    AND lower(rtrim(btrim(m.uom_text),'.'))<>(SELECT lower(rtrim(btrim(u.uom_text),'.')) FROM pg_temp._ind_in u WHERE u.uom_text IS NOT NULL LIMIT 1)
    AND EXISTS (SELECT 1 FROM pg_temp._ind_in u WHERE u.uom_text IS NOT NULL);
 IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'IND_PUBLISH_UOM_MISMATCH: item % was previously observed in %',v_item,v_bad USING ERRCODE='data_exception'; END IF;

 PERFORM set_config('app.ind_publication_run',v_run::text,true);
 INSERT INTO app_private.ind_publication_run(run_id,kind,source_group,item_name,period_from,period_to,company,source_key,source_hash,source_bytes,request_template,row_count,summary,fetched_at,agent_version)
  VALUES(v_run,'MONTHLY',v_group,v_item,v_from,v_to,p_run->>'company',p_run->>'source_key',v_hash,(p_run->>'source_bytes')::bigint,p_run->>'request_template',v_n,coalesce(p_run->'summary','{}'::jsonb),
         (p_run->>'fetched_at')::timestamptz,p_run->>'agent_version');
 INSERT INTO app_private.ind_publication_replaced_row(replaced_by_run,kind,source_group,month_start_date,item_name,payload)
  SELECT v_run,'MONTHLY',m.source_group,m.month_start_date,m.tally_item_name,to_jsonb(m) FROM public.tally_ind_monthly_consumption m
  WHERE m.fy_start_date=v_fy AND m.tally_item_name=v_item AND m.month_start_date BETWEEN v_from AND v_to;
 GET DIAGNOSTICS v_replaced = ROW_COUNT;
 INSERT INTO public.tally_ind_monthly_consumption(fy_start_date,month_start_date,month_label,tally_item_name,source_key,source_group,out_qty_value,in_qty_value,qty_state,uom_text,company,
   run_id,source_hash,observation_state,observed_at,inserted_at,provenance)
  SELECT v_fy,u.month_start_date,to_char(u.month_start_date,'Mon YYYY'),v_item,p_run->>'source_key',v_group,u.out_qty_value,u.in_qty_value,u.qty_state,u.uom_text,p_run->>'company',
         v_run,v_hash,CASE WHEN u.qty_state='NOT_REPORTED' THEN 'NOT_REPORTED' ELSE 'OBSERVED' END,CASE WHEN u.qty_state<>'NOT_REPORTED' THEN now() END,now(),'PUBLICATION_V1'
  FROM pg_temp._ind_in u
  ON CONFLICT (fy_start_date,tally_item_name,month_start_date) DO UPDATE SET
   month_label=EXCLUDED.month_label, source_key=EXCLUDED.source_key, source_group=EXCLUDED.source_group, out_qty_value=EXCLUDED.out_qty_value, in_qty_value=EXCLUDED.in_qty_value,
   qty_state=EXCLUDED.qty_state, uom_text=EXCLUDED.uom_text, company=EXCLUDED.company, run_id=EXCLUDED.run_id, source_hash=EXCLUDED.source_hash,
   observation_state=EXCLUDED.observation_state, observed_at=EXCLUDED.observed_at, inserted_at=now(), provenance='PUBLICATION_V1';
 RETURN jsonb_build_object('status','PUBLISHED','run_id',v_run,'rows',v_n,'replaced_rows',v_replaced,'item_name',v_item,'period_from',v_from,'period_to',v_to);
END $f$;

-- ---- 5. dual-writer guard and retired archive ---------------------------------------------------------------------------------------------
CREATE FUNCTION app_private.ind_canonical_write_guard_v1() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $f$
DECLARE v_run text := coalesce(current_setting('app.ind_publication_run',true),''); v_owner name;
BEGIN
 SELECT pg_get_userbyid(c.relowner) INTO v_owner FROM pg_class c WHERE c.oid=TG_RELID;
 -- 1. only the table owner may write: the SECURITY DEFINER publishers run as it, and so does this migration.  An API role (anon,
 --    authenticated, service_role) can never pass, whatever custom setting it sets for itself.
 -- 2. and only inside a publication: the owner-only migration/rollback sentinel, or a run row registered by THIS transaction in app_private (no API role can write there).
 IF current_user<>v_owner THEN
  RAISE EXCEPTION 'IND_CANONICAL_WRITE_REFUSED: % on % is only allowed through public.ind_publish_stock_snapshot_v1 / ind_publish_monthly_consumption_v1',TG_OP,TG_TABLE_NAME USING ERRCODE='insufficient_privilege';
 END IF;
 IF v_run NOT IN ('migration-641','rollback-641') AND NOT EXISTS (SELECT 1 FROM app_private.ind_publication_run r WHERE r.run_id::text=v_run AND r.txid=txid_current()) THEN
  RAISE EXCEPTION 'IND_CANONICAL_WRITE_REFUSED: % on % is only allowed through public.ind_publish_stock_snapshot_v1 / ind_publish_monthly_consumption_v1',TG_OP,TG_TABLE_NAME USING ERRCODE='insufficient_privilege';
 END IF;
 IF TG_LEVEL='STATEMENT' THEN RETURN NULL; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER ind_canonical_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.tally_ind_stock_snapshot FOR EACH ROW EXECUTE FUNCTION app_private.ind_canonical_write_guard_v1();
CREATE TRIGGER ind_canonical_truncate_guard BEFORE TRUNCATE ON public.tally_ind_stock_snapshot FOR EACH STATEMENT EXECUTE FUNCTION app_private.ind_canonical_write_guard_v1();
CREATE TRIGGER ind_canonical_write_guard BEFORE INSERT OR UPDATE OR DELETE ON public.tally_ind_monthly_consumption FOR EACH ROW EXECUTE FUNCTION app_private.ind_canonical_write_guard_v1();
CREATE TRIGGER ind_canonical_truncate_guard BEFORE TRUNCATE ON public.tally_ind_monthly_consumption FOR EACH STATEMENT EXECUTE FUNCTION app_private.ind_canonical_write_guard_v1();

-- publication-only ownership: no API role keeps direct write privilege on a canonical table or its id sequence (reads stay; the etl-admin write
-- policies renamed above become inert and are kept only so the rollback restores the exact pre-cutover policy set)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.tally_ind_stock_snapshot, public.tally_ind_monthly_consumption FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.tally_ind_stock_snapshot_id_seq, public.tally_ind_monthly_consumption_id_seq, public.tally_fuel_stock_snapshot_id_seq FROM PUBLIC, anon, authenticated, service_role;

-- the fuel table is now a frozen provenance archive (rows were copied above with legacy_origin/legacy_id); no active reader or writer remains
ALTER TABLE public.tally_fuel_stock_snapshot RENAME TO tally_fuel_stock_snapshot_retired_641;
ALTER POLICY tally_fuel_stock_snapshot_authenticated_read ON public.tally_fuel_stock_snapshot_retired_641 RENAME TO tally_fuel_stock_snapshot_retired_641_authenticated_read;
ALTER POLICY tally_fuel_stock_snapshot_etl_admin_write ON public.tally_fuel_stock_snapshot_retired_641 RENAME TO tally_fuel_stock_snapshot_retired_641_etl_admin_write;
CREATE FUNCTION app_private.ind_retired_table_guard_v1() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $f$
BEGIN
 RAISE EXCEPTION 'IND_RETIRED_TABLE: % is a frozen archive since #641; the canonical table is public.tally_ind_stock_snapshot',TG_TABLE_NAME USING ERRCODE='insufficient_privilege';
END $f$;
CREATE TRIGGER ind_retired_write_guard BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.tally_fuel_stock_snapshot_retired_641 FOR EACH STATEMENT EXECUTE FUNCTION app_private.ind_retired_table_guard_v1();
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.tally_fuel_stock_snapshot_retired_641 FROM authenticated, service_role;
COMMENT ON TABLE public.tally_fuel_stock_snapshot_retired_641 IS 'RETIRED by #641 (frozen provenance archive). Canonical table: public.tally_ind_stock_snapshot (source_group=FUEL; legacy_id = this table''s id). Do not write; drop only in a separately approved migration after the retention window.';

-- ---- 6. ETL identifiers and enqueue functions ------------------------------------------------------------------------------------------
CREATE FUNCTION public.enqueue_daily_ind_stock_snapshot_jobs(p_date date, p_company text) RETURNS void
LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
declare
 g record;
 v_fy date := make_date(case when extract(month from p_date)>=4 then extract(year from p_date)::int else extract(year from p_date)::int-1 end,4,1);
 v_key text;
begin
 -- one run-scoped FETCH + PARSE pair per Tally source group; the run id ties the pair to one immutable object
 for g in select v.grp,v.code,v.tpl,gen_random_uuid() as run_id
          from (values ('INDIRECT MATERIALS AND UTILITIES','IND','ind_stock_and_rate_request.xml'),('FUEL','FUEL','fuel_items_stock_and_rate_request.xml')) v(grp,code,tpl) loop
  v_key := format('raw/%s/ind-stock/%s/%s.xml.gz', to_char(p_date,'YYYY-MM-DD'), g.code, g.run_id);
  insert into etl_jobs(job_type,params,priority) values
   ('FETCH_XML', jsonb_build_object('request_path', 'D:\tally-agent\config\requests\'||g.tpl, 'save_key', v_key,
      'tokens', jsonb_build_object('COMPANY',p_company,'FROM',to_char(v_fy,'YYYYMMDD'),'TO',to_char(p_date,'YYYYMMDD'))), 1),
   ('PARSE_IND_STOCK_SNAPSHOT', jsonb_build_object('source_key',v_key,'as_of_date',to_char(p_date,'YYYY-MM-DD'),'run_id',g.run_id,'source_group',g.grp,'company',p_company), 5);
 end loop;
end $f$;
GRANT EXECUTE ON FUNCTION public.enqueue_daily_ind_stock_snapshot_jobs(date,text) TO authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.enqueue_daily_ind_stock_snapshot_jobs(date,text) FROM PUBLIC, anon;

-- Bounded, closed-month, single-company consumption acquisition.  Defaults to a dry run; never schedules anything by itself.
CREATE FUNCTION public.enqueue_ind_monthly_jobs(p_from date, p_to date, p_company text, p_items text[] DEFAULT NULL,
  p_max_items integer DEFAULT 1, p_replace boolean DEFAULT false, p_dry_run boolean DEFAULT true)
RETURNS TABLE(item_name text, source_group text, period_from date, period_to date, action text, run_id uuid)
LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $f$
DECLARE
 v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; v_months integer; v_key text; v_run uuid; r record; v_active integer;
BEGIN
 IF p_from<>date_trunc('month',p_from)::date OR p_to<>(date_trunc('month',p_to)+interval '1 month - 1 day')::date OR p_to<p_from THEN RAISE EXCEPTION 'IND_ENQUEUE_PERIOD: % .. % is not a run of whole months',p_from,p_to; END IF;
 IF p_to+1>v_today THEN RAISE EXCEPTION 'IND_ENQUEUE_PERIOD_NOT_CLOSED: month ending % is not complete (IST today %)',p_to,v_today; END IF;
 IF date_part('year',p_from)::int*12+date_part('month',p_from)::int<(date_part('year',p_to)::int*12+date_part('month',p_to)::int)-11 THEN RAISE EXCEPTION 'IND_ENQUEUE_PERIOD_TOO_LONG: at most twelve months'; END IF;
 IF app_private.ind_fy_start_v1(p_from) <> app_private.ind_fy_start_v1(p_to) THEN RAISE EXCEPTION 'IND_ENQUEUE_PERIOD_CROSSES_FY: split the period at 31 March (different Tally company)'; END IF;
 IF coalesce(btrim(p_company),'')='' OR NOT app_private.ind_company_matches_fy_v1(p_company,p_from) THEN RAISE EXCEPTION 'IND_ENQUEUE_COMPANY_FY: company % does not match the financial year of %',p_company,p_from; END IF;
 IF p_max_items IS NULL OR p_max_items<1 OR p_max_items>10 THEN RAISE EXCEPTION 'IND_ENQUEUE_BOUND: p_max_items must be 1..10'; END IF;
 v_months:=(extract(year FROM age(p_to+1,p_from))*12+extract(month FROM age(p_to+1,p_from)))::int;
 SELECT count(*) INTO v_active FROM public.etl_jobs WHERE job_type IN ('PARSE_IND_MONTHLY') AND status IN ('queued','in_progress');
 IF v_active>=2*p_max_items+20 AND NOT p_dry_run THEN RAISE EXCEPTION 'IND_ENQUEUE_BACKLOG: % monthly jobs are already active; wait for them to finish',v_active; END IF;
 IF p_items IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(p_items) i(n) WHERE NOT EXISTS (SELECT 1 FROM public.tally_ind_stock_snapshot s WHERE s.tally_item_name=i.n)) THEN
  RAISE EXCEPTION 'IND_ENQUEUE_UNKNOWN_ITEM: every item must exist in the canonical stock snapshot'; END IF;
 FOR r IN
  WITH latest AS (SELECT s.source_group,max(s.as_of_date) d FROM public.tally_ind_stock_snapshot s GROUP BY 1),
  items AS (SELECT s.tally_item_name n,s.source_group g FROM public.tally_ind_stock_snapshot s JOIN latest l ON l.source_group=s.source_group AND l.d=s.as_of_date
            WHERE p_items IS NULL OR s.tally_item_name=ANY(p_items)),
  todo AS (SELECT i.n,i.g,
            (SELECT count(*) FROM public.tally_ind_monthly_consumption m WHERE m.tally_item_name=i.n AND m.observation_state='OBSERVED' AND m.month_start_date BETWEEN p_from AND p_to) obs,
            EXISTS (SELECT 1 FROM public.etl_jobs j WHERE j.job_type='PARSE_IND_MONTHLY' AND j.status IN ('queued','in_progress') AND j.params->>'item_name'=i.n
                    AND j.params->>'period_from'=p_from::text AND j.params->>'period_to'=p_to::text) queued
           FROM items i)
  SELECT * FROM todo ORDER BY n LIMIT CASE WHEN p_items IS NULL THEN 1000 ELSE 1000 END
 LOOP
  item_name:=r.n; source_group:=r.g; period_from:=p_from; period_to:=p_to; run_id:=NULL;
  IF r.queued THEN action:='SKIP_ALREADY_QUEUED';
  ELSIF r.obs=v_months AND NOT p_replace THEN action:='SKIP_ALREADY_OBSERVED';
  ELSIF p_max_items<=0 THEN action:='DEFERRED_BY_BOUND';
  ELSE
   p_max_items:=p_max_items-1;
   IF p_dry_run THEN action:='WOULD_ENQUEUE';
   ELSE
    v_run:=gen_random_uuid(); v_key:=format('raw/ind-monthly/%s_%s/%s.xml.gz',to_char(p_from,'YYYYMMDD'),to_char(p_to,'YYYYMMDD'),v_run);
    INSERT INTO public.etl_jobs(job_type,params,priority) VALUES
     ('FETCH_XML',jsonb_build_object('request_path','D:\tally-agent\config\requests\item_monthly_summary_request.xml','save_key',v_key,
        'tokens',jsonb_build_object('COMPANY',p_company,'FROM',to_char(p_from,'YYYYMMDD'),'TO',to_char(p_to,'YYYYMMDD'),'ITEM',r.n,'SOURCE_GROUP',r.g)),20),
     ('PARSE_IND_MONTHLY',jsonb_build_object('source_key',v_key,'run_id',v_run,'item_name',r.n,'period_from',p_from::text,'period_to',p_to::text,'source_group',r.g,'company',p_company),25);
    action:='ENQUEUED'; run_id:=v_run;
   END IF;
  END IF;
  RETURN NEXT;
 END LOOP;
END $f$;
REVOKE ALL ON FUNCTION public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean) TO service_role;

-- coverage evidence for the health stop rules (items per closed month)
CREATE FUNCTION public.ind_monthly_coverage_v1(p_from date, p_to date) RETURNS TABLE(month_start date, items_expected integer, items_observed integer, items_missing integer)
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $f$
 WITH latest AS (SELECT s.source_group,max(s.as_of_date) d FROM public.tally_ind_stock_snapshot s GROUP BY 1),
 items AS (SELECT DISTINCT s.tally_item_name n FROM public.tally_ind_stock_snapshot s JOIN latest l ON l.source_group=s.source_group AND l.d=s.as_of_date)
 SELECT g::date, (SELECT count(*) FROM items)::int,
   (SELECT count(*) FROM items i WHERE EXISTS (SELECT 1 FROM public.tally_ind_monthly_consumption m WHERE m.tally_item_name=i.n AND m.month_start_date=g::date AND m.observation_state='OBSERVED'))::int,
   ((SELECT count(*) FROM items)-(SELECT count(*) FROM items i WHERE EXISTS (SELECT 1 FROM public.tally_ind_monthly_consumption m WHERE m.tally_item_name=i.n AND m.month_start_date=g::date AND m.observation_state='OBSERVED')))::int
 FROM generate_series(date_trunc('month',p_from)::timestamp,date_trunc('month',p_to)::timestamp,interval '1 month') g
$f$;
REVOKE ALL ON FUNCTION public.ind_monthly_coverage_v1(date,date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ind_monthly_coverage_v1(date,date) TO service_role;

REVOKE ALL ON FUNCTION public.ind_publish_stock_snapshot_v1(jsonb,jsonb), public.ind_publish_monthly_consumption_v1(jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ind_publish_stock_snapshot_v1(jsonb,jsonb), public.ind_publish_monthly_consumption_v1(jsonb,jsonb) TO service_role;

DO $fns$
DECLARE d text; sig text;
BEGIN
 -- callers: one canonical daily enqueue instead of the fuel + consumables pair
 FOREACH sig IN ARRAY ARRAY['public.enqueue_all_daily_heavy(date,text)','public.enqueue_all_daily_light(date,text)'] LOOP
  d:=pg_get_functiondef(sig::regprocedure);
  d:=pg_temp.ind_rx(d,'PERFORM public\.enqueue_daily_fuel_snapshot_jobs\(p_date, p_company\);','PERFORM public.enqueue_daily_ind_stock_snapshot_jobs(p_date, p_company);');
  d:=pg_temp.ind_rx(d,E'\\s*PERFORM public\\.enqueue_daily_consumables_snapshot_jobs\\(p_date, p_company\\);','');
  EXECUTE d;
 END LOOP;
 d:=pg_get_functiondef('public.rpc_run_master_aggregator(date,text)'::regprocedure);
 d:=pg_temp.ind_rx(d,'perform enqueue_daily_fuel_snapshot_jobs\(p_date, p_company\);','perform enqueue_daily_ind_stock_snapshot_jobs(p_date, p_company);');
 d:=pg_temp.ind_rx(d,E'\\s*perform enqueue_daily_consumables_snapshot_jobs\\(p_date, p_company\\);','');
 EXECUTE d;

 d:=pg_get_functiondef('public.compute_idempotency_key(text,jsonb)'::regprocedure);
 d:=pg_temp.ind_rx(d,$p$WHEN 'PARSE_FUEL_STOCK_SNAPSHOT'\s+THEN 'fuel_stock:'\s+\|\| coalesce\(p_params->>'as_of_date','\?'\)$p$,
   $r$WHEN 'PARSE_IND_STOCK_SNAPSHOT' THEN 'ind_stock:' || coalesce(p_params->>'as_of_date','?') || '|' || coalesce(p_params->>'source_group','?') || '|run=' || coalesce(p_params->>'run_id','?')$r$);
 d:=pg_temp.ind_rx(d,$p$\s*WHEN 'PARSE_CONSUMABLES_STOCK_SNAPSHOT'\s+THEN 'cons_stock:'\s+\|\| coalesce\(p_params->>'as_of_date','\?'\)$p$,'');
 d:=pg_temp.ind_rx(d,$p$WHEN 'PARSE_CONSUMABLES_MONTHLY'\s+THEN 'cons_monthly:'\s+\|\| coalesce\(p_params->>'fy_start_date','\?'\)\s+\|\| '\|' \|\| coalesce\(p_params->>'item_name','\?'\)$p$,
   $r$WHEN 'PARSE_IND_MONTHLY' THEN 'ind_monthly:' || coalesce(p_params->>'period_from','?') || '|' || coalesce(p_params->>'period_to','?') || '|' || md5(coalesce(p_params->>'item_name','?')) || '|run=' || coalesce(p_params->>'run_id','?')$r$);
 EXECUTE d;

 d:=pg_get_functiondef('public.rpc_enqueue_job(text,jsonb,integer)'::regprocedure);
 d:=pg_temp.ind_rx(d,E'''PARSE_FUEL_STOCK_SNAPSHOT'',''PARSE_CONSUMABLES_STOCK_SNAPSHOT'',',E'''PARSE_IND_STOCK_SNAPSHOT'',');
 d:=pg_temp.ind_rx(d,E'''PARSE_CONSUMABLES_MONTHLY'',''CLEAN_STORAGE''',E'''PARSE_IND_MONTHLY'',''CLEAN_STORAGE''');
 EXECUTE d;

 d:=pg_get_functiondef('public.get_mis_inventory_scope_analytics(text,text,text,bigint,bigint,bigint)'::regprocedure);
 d:=pg_temp.ind_rx(d,'SELECT ''consumable'',max\(as_of_date\) FROM public\.tally_consumables_stock_snapshot UNION ALL SELECT ''fuel'',max\(as_of_date\) FROM public\.tally_fuel_stock_snapshot',
   'SELECT ''consumable'',max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group <> ''FUEL'' UNION ALL SELECT ''fuel'',max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group = ''FUEL''');
 IF d ~ 'tally_consumables_stock_snapshot|tally_fuel_stock_snapshot' THEN RAISE EXCEPTION 'get_mis_inventory_scope_analytics still names a legacy table'; END IF;
 EXECUTE d;

 -- freshness signal: new job type counts; the retired names stay in the IN lists only so the two-day look-back spans the cutover
 d:=pg_get_functiondef('app_private.ei_alerts_reporting_signals(timestamp with time zone)'::regprocedure);
 d:=pg_temp.ind_rx(d,'''PARSE_CONSUMABLES_STOCK_SNAPSHOT'',''PARSE_FUEL_STOCK_SNAPSHOT''','''PARSE_IND_STOCK_SNAPSHOT'',''PARSE_CONSUMABLES_STOCK_SNAPSHOT'',''PARSE_FUEL_STOCK_SNAPSHOT''',2);
 EXECUTE d;

 -- preset picker: presets keep their UI identifiers (the client is unchanged) but now emit the canonical run-scoped jobs
 d:=pg_get_functiondef('public.build_preset_jobs(text,jsonb)'::regprocedure);
 d:=replace(d,(regexp_match(d,$p$(  if p_preset = 'fuel_stock' then.*?)(?=  /\* ---------- Purchase ---------- \*/)$p$))[1],
$blk$  if p_preset in ('ind_stock','fuel_stock','consumables_stock') then
    -- canonical IND acquisition (#641): one run-scoped FETCH + PARSE pair per Tally source group
    for g in
      select v.grp, v.code, v.tpl, gen_random_uuid() as run_id
      from (values ('INDIRECT MATERIALS AND UTILITIES','IND','ind_stock_and_rate_request.xml'),
                   ('FUEL','FUEL','fuel_items_stock_and_rate_request.xml')) v(grp,code,tpl)
      where p_preset = 'ind_stock' or (p_preset = 'fuel_stock' and v.code = 'FUEL') or (p_preset = 'consumables_stock' and v.code = 'IND')
    loop
      save_key := format('raw/%s/ind-stock/%s/%s.xml.gz', ymd_dash, g.code, g.run_id);
      if add_fetch then
        return next ('FETCH_XML', jsonb_build_object(
          'request_path', 'D:\tally-agent\config\requests\' || g.tpl,
          'save_key', save_key,
          'tokens', jsonb_build_object('COMPANY', company,
            'FROM', to_char(make_date(case when extract(month from ymd_dash::date) >= 4 then extract(year from ymd_dash::date)::int else extract(year from ymd_dash::date)::int - 1 end, 4, 1), 'YYYYMMDD'),
            'TO', ymd)
        ))::public.job_spec;
      end if;
      if add_parse then
        return next ('PARSE_IND_STOCK_SNAPSHOT', jsonb_build_object(
          'source_key', save_key, 'as_of_date', ymd_dash, 'run_id', g.run_id, 'source_group', g.grp, 'company', company
        ))::public.job_spec;
      end if;
    end loop;
    return;
  end if;

$blk$);
 IF d !~ 'if p_preset in \(''ind_stock'',''fuel_stock'',''consumables_stock''\)' OR d ~ 'PARSE_FUEL_STOCK_SNAPSHOT|PARSE_CONSUMABLES_STOCK_SNAPSHOT|consumables_stock_and_rate_request' THEN
  RAISE EXCEPTION 'build_preset_jobs rewrite did not apply'; END IF;
 IF array_length(string_to_array(d,E'
declare'),1)<>2 THEN RAISE EXCEPTION 'build_preset_jobs: DECLARE anchor not unique'; END IF;
 d:=replace(d,E'
declare',E'
declare
  g record;');
 EXECUTE d;
END $fns$;

DROP FUNCTION public.enqueue_daily_consumables_snapshot_jobs(date,text);
DROP FUNCTION public.enqueue_daily_fuel_snapshot_jobs(date,text);
DROP FUNCTION public.enqueue_consumables_monthly_jobs(date,text);

-- ---- 7. evidence candidate (20261222190036): re-point its IND functions to the canonical objects ---------------------------------------
DO $ev$
DECLARE d text;
BEGIN
 d:=pg_get_functiondef('app_private.ind_history_months_v1(date,date)'::regprocedure);
 d:=pg_temp.ind_rx(d,'public\.tally_consumables_monthly_snapshot t','public.tally_ind_monthly_consumption t');
 d:=pg_temp.ind_rx(d,'AND t\.inserted_at>=\(\(t\.month_start_date\+interval ''1 month''\)::timestamp AT TIME ZONE ''Asia/Kolkata''\)','AND t.observation_state=''OBSERVED''');
 EXECUTE d;
 d:=pg_get_functiondef('app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure);
 d:=pg_temp.ind_rx(d,'\(SELECT max\(as_of_date\) FROM public\.tally_fuel_stock_snapshot\)','(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group = ''FUEL'')');
 d:=pg_temp.ind_rx(d,'\(SELECT max\(as_of_date\) FROM public\.tally_consumables_stock_snapshot\)','(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group <> ''FUEL'')');
 EXECUTE d;
 -- the candidate's exception diagnostics read the two legacy stock tables for their staleness check
 d:=pg_get_functiondef('periodic_private.exception_diagnostics_v1(boolean)'::regprocedure);
 d:=pg_temp.ind_rx(d,'\(SELECT max\(as_of_date\) FROM public\.tally_consumables_stock_snapshot\) d','(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group <> ''FUEL'') d');
 d:=pg_temp.ind_rx(d,'\(SELECT max\(as_of_date\) FROM public\.tally_fuel_stock_snapshot\)\) s','(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group = ''FUEL'')) s');
 EXECUTE d;
END $ev$;

-- ---- 8. post-conditions (the transaction aborts on any failure) --------------------------------------------------------------------------
DO $post$
DECLARE n bigint; legacy_c bigint; legacy_f bigint; r record;
BEGIN
 SELECT count(*) INTO legacy_c FROM public.tally_ind_stock_snapshot WHERE legacy_origin='tally_consumables_stock_snapshot';
 SELECT count(*) INTO legacy_f FROM public.tally_ind_stock_snapshot WHERE legacy_origin='tally_fuel_stock_snapshot';
 IF legacy_f<>(SELECT count(*) FROM public.tally_fuel_stock_snapshot_retired_641) THEN RAISE EXCEPTION 'fuel rows lost in the move'; END IF;
 IF legacy_c+legacy_f<>(SELECT count(*) FROM public.tally_ind_stock_snapshot) THEN RAISE EXCEPTION 'unexpected canonical stock rows'; END IF;
 IF EXISTS (SELECT 1 FROM public.tally_ind_stock_snapshot WHERE legacy_origin IS NOT NULL AND source_group<>CASE legacy_origin WHEN 'tally_fuel_stock_snapshot' THEN 'FUEL' ELSE 'INDIRECT MATERIALS AND UTILITIES' END) THEN RAISE EXCEPTION 'source group mismatch'; END IF;
 IF EXISTS (SELECT 1 FROM public.tally_ind_stock_snapshot s JOIN public.tally_fuel_stock_snapshot_retired_641 f ON s.legacy_origin='tally_fuel_stock_snapshot' AND s.legacy_id=f.id
            WHERE s.as_of_date<>f.as_of_date OR s.tally_item_name<>f.tally_item_name OR s.qty_value IS DISTINCT FROM f.qty_value OR s.rate_value IS DISTINCT FROM f.rate_value OR s.inserted_at IS DISTINCT FROM f.inserted_at) THEN
  RAISE EXCEPTION 'fuel rows changed in the move'; END IF;
 FOR r IN SELECT p.oid::regprocedure::text fn FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
          WHERE ns.nspname IN ('public','app_private','periodic_private') AND p.prokind='f'
            AND pg_get_functiondef(p.oid) ~ 'tally_consumables_stock_snapshot|tally_fuel_stock_snapshot([^_a-z0-9]|$)|tally_consumables_monthly_snapshot|consumables_stock_and_rate_request|enqueue_daily_(consumables|fuel)_snapshot_jobs|enqueue_consumables_monthly_jobs'
 LOOP RAISE EXCEPTION 'function % still references a retired IND object',r.fn; END LOOP;
 -- views bind by OID: nothing may still read the frozen fuel archive
 FOR r IN SELECT DISTINCT v.oid::regclass::text vw FROM pg_depend d JOIN pg_rewrite w ON w.oid=d.objid AND d.classid='pg_rewrite'::regclass
          JOIN pg_class v ON v.oid=w.ev_class
          WHERE d.refobjid='public.tally_fuel_stock_snapshot_retired_641'::regclass AND v.oid<>d.refobjid
 LOOP RAISE EXCEPTION 'view % still reads the retired fuel archive',r.vw; END LOOP;
END $post$;
