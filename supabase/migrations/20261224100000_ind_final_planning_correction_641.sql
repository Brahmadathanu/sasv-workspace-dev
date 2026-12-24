-- IND final server correction (#641): canonical alias lifecycle, normalized evidence, shared consumption-based planning priority, financial-year close.
-- Forward-only; applied migrations are not edited.  Package: docs/executive-intelligence-r2/IND_FINAL_SERVER_CORRECTION_PACKAGE_20261224.md
--
--  A. public.inv_stock_item_alias.is_current_stock_alias (default true).  A retired alias keeps status='mapped' and inv_stock_item_id, so every
--     historical consumer (purchases, movements, costing, projections) still resolves it; only the CURRENT stock position and the current-name
--     checks ignore it.  Exactly eight guarded retirements, one governed A5 mapping.  A retired alias cannot be silently reactivated.
--  B. app_private.v_ind_item_month_evidence is the one item-month aggregation behind public.v_item_consumption_ind_monthly and
--     app_private.ind_history_months_v1 (normalized names, source group, unit check, duplicate/partial/overlap review).
--  C. app_private.ind_requirement_core_v1 adds an explicitly PROVISIONAL consumption forecast (8..11 consecutive most-recent observed closed
--     months, never auto eligible, no recommended quantity); periodic_private.ind_priority_v1 ranks it with an explicit basis.
--  D. app_private.ind_fy_close_readiness_v1 derives FY_CLOSE_PENDING from the existing observation, job and publication evidence.
-- The PEC planner proc_pec_s5_unified_plan, public.enqueue_ind_monthly_jobs and cron job 86 are not changed.
-- Query shape (revision 2, after the first deployment attempt of 2026-12-24 was rolled back for a quadratic plan): nothing is re-evaluated per row.  The one-review-blocks-the-item-month
-- rule is a WINDOW column of the evidence view (month_blocked), the current-alias count is a window over the (small) alias set, the stock view reads its per-item alias facts from
-- two MATERIALIZED per-item CTEs, and the consumption view sums the evidence once and joins the classification 1:1.  Timed acceptance: ind-final-641-scale-run.sh (PG16 and PG17).
-- Rollback: scripts/ind-canonical-641/ind-final-correction-641-rollback.sql (exact definitions restored, or fail closed).

-- pg_get_viewdef / pg_get_functiondef print names relative to the search path: the pinned hashes assume the default one
SET search_path TO public, pg_catalog;

-- BEGIN PREIMAGE GUARD
DO $guard$
DECLARE r record; n integer; v_src date; v_fsrc date;
BEGIN
 -- 1. exact definitions (production hashes, read-only, 2026-12-24)
 FOR r IN SELECT * FROM (VALUES
  ('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)','16eee2702ba4eb246e5284d58bad7ef8'),
  ('public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean)','f6e182185c7e0352b55355637cff2001'),
  ('app_private.ind_history_months_v1(date,date)','9f5098de098a69984465b2f14dc0c64c'),
  ('app_private.ind_requirement_core_v1(date,date,text,boolean)','f35d347390fb6d746435712976f15548'),
  ('periodic_private.ind_priority_v1(boolean)','5ba5bef1598ed6490890eb0b8490aa91'),
  ('periodic_private.exception_diagnostics_v1(boolean)','85f7bfe80767823d1775b8408d269e83'),
  ('app_private.ind_enqueue_closed_months_v1()','672ad87cb92ddbc8dd80f8657d7c6af6')
 ) v(fn,hash) LOOP
  IF to_regprocedure(r.fn) IS NULL THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: % is missing',r.fn; END IF;
  IF md5(pg_get_functiondef(to_regprocedure(r.fn)))<>r.hash THEN
   RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: % drifted (found %, expected %)',r.fn,md5(pg_get_functiondef(to_regprocedure(r.fn))),r.hash; END IF;
 END LOOP;
 FOR r IN SELECT * FROM (VALUES
  ('public.v_stock_current_by_item','3745ce177ff4a24c45ea8da2d5ec35b9','security_barrier=true,security_invoker=true'),
  ('public.v_item_consumption_ind_monthly','281ab2ae6a44263997ed6442d9414982','security_invoker=true'),
  ('public.v_item_consumption_monthly_by_item','c9810a5356f82a296c43312c93cb8c5e','security_invoker=true')
 ) v(vw,hash,opts) LOOP
  IF to_regclass(r.vw) IS NULL THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: % is missing',r.vw; END IF;
  IF md5(pg_get_viewdef(to_regclass(r.vw),true))<>r.hash THEN
   RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: % drifted (found %, expected %)',r.vw,md5(pg_get_viewdef(to_regclass(r.vw),true)),r.hash; END IF;
  -- the live option text is {security_barrier=true,security_invoker=t}: booleans are compared by meaning, the stored text is preserved below
  IF (SELECT coalesce((SELECT string_agg(regexp_replace(regexp_replace(x,'=(t|on|yes|1)$','=true'),'=(f|off|no|0)$','=false'),',' ORDER BY x) FROM unnest(c.reloptions) x),'') FROM pg_class c WHERE c.oid=to_regclass(r.vw))<>r.opts THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: % options changed (found %)',r.vw,(SELECT coalesce(reloptions::text,'') FROM pg_class WHERE oid=to_regclass(r.vw)); END IF;
 END LOOP;
 FOR r IN SELECT x FROM unnest(ARRAY['public.inv_stock_item_alias','public.inv_stock_item','public.inv_uom','public.inv_tally_uom_alias','public.inv_item_tally_uom_map',
    'public.tally_ind_stock_snapshot','public.tally_ind_monthly_consumption','public.etl_jobs','public.v_item_consumption_monthly_by_item','public.v_inv_stock_item_with_class']) x LOOP
  IF to_regclass(r.x) IS NULL THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: required object % is missing',r.x; END IF;
 END LOOP;
 IF to_regprocedure('app_private.ind_fy_start_v1(date)') IS NULL OR to_regprocedure('app_private.ind_company_matches_fy_v1(text,date)') IS NULL
    OR to_regprocedure('app_private.ei_read_material_stock()') IS NULL OR to_regprocedure('public.normalise_alias_key(text)') IS NULL THEN
  RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: a required helper function is missing'; END IF;
 -- 2. nothing of this migration exists yet (a re-apply is a new, guarded, deliberate act)
 IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.inv_stock_item_alias'::regclass AND attname='is_current_stock_alias' AND NOT attisdropped)
    OR to_regclass('app_private.v_ind_item_month_evidence') IS NOT NULL
    OR to_regprocedure('app_private.ind_fy_close_readiness_v1(date)') IS NOT NULL OR to_regprocedure('app_private.ind_source_uom_v1(bigint,text)') IS NOT NULL
    OR to_regprocedure('app_private.inv_alias_lifecycle_guard_v1()') IS NOT NULL THEN
  RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: this migration is already applied (or partly applied)'; END IF;
 -- 3. the eight aliases are exactly as read from production (identity, state, note and audit timestamp)
 SELECT count(*) INTO n FROM public.inv_stock_item_alias a JOIN (VALUES
   (1868,2663,'A5 Paper Bundle',NULL::text,'2026-04-25T10:48:25.774761+00'::timestamptz),
   (1867,2673,'Note Book College Size',NULL,'2026-04-25T10:48:25.774761+00'),
   (1862,2674,'Note Book School Size',NULL,'2026-04-25T10:48:25.774761+00'),
   (1875,2681,'Stapler Pin No. 10',NULL,'2026-04-25T10:48:25.774761+00'),
   (1892,2685,'Surgical Cotton - 300 G (400 G)',NULL,'2026-04-25T10:48:25.774761+00'),
   (2121,2685,'Absorbent Surgical Cotton','Former Tally name renamed to Absorbent Cotton Wool IP; preserve historical snapshot linkage','2026-10-24T05:39:37.403547+00'),
   (2129,2803,'Finger Cap','Prospective exact-name mapping; verify source_kind and UOM when Tally snapshot first arrives.','2026-10-26T09:07:15.651372+00'),
   (1863,2813,'A4 Paper Bundle','Owner confirmed identical A4 paper identity; consolidated 2662 into 2813 on 2026-11-28','2026-11-28T08:56:19.579895+00')
  ) v(id,item,name,note,lua) ON a.id=v.id WHERE a.inv_stock_item_id=v.item AND a.tally_item_name=v.name AND a.source_system='tally' AND a.source_kind='consumable'
    AND a.status='mapped' AND a.note IS NOT DISTINCT FROM v.note AND a.last_updated_at=v.lua AND a.alias_key=public.normalise_alias_key(v.name);
 IF n<>8 THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: only % of the 8 aliases to retire match their production preimage',n; END IF;
 -- 4. the current identities are mapped and present in the latest source; the old names are absent from it (drift fails closed)
 SELECT max(as_of_date) INTO v_src FROM public.tally_ind_stock_snapshot WHERE source_group<>'FUEL';
 IF v_src IS NULL THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: no current consumables source snapshot'; END IF;
 SELECT count(*) INTO n FROM (VALUES
   (2154,2673,'Note Book - School Size (160-180P)'),(2155,2674,'Note Book - College / A4 Size (160-180P)'),
   (2139,2681,'Stapler Pin No. 10 - 1M (Regular Size)'),(2122,2685,'Absorbent Cotton Wool IP'),
   (2237,2803,'Finger Grip'),(2140,2813,'Copier Paper - A4 (80 GSM)')) v(id,item,name)
  JOIN public.inv_stock_item_alias a ON a.id=v.id AND a.inv_stock_item_id=v.item AND a.tally_item_name=v.name AND a.status='mapped' AND a.source_system='tally' AND a.source_kind='consumable'
  WHERE EXISTS (SELECT 1 FROM public.tally_ind_stock_snapshot s WHERE s.as_of_date=v_src AND s.source_group<>'FUEL' AND public.normalise_alias_key(s.tally_item_name)=a.alias_key);
 IF n<>6 THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: % of the 6 current identities are mapped and present in the latest source',n; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.tally_ind_stock_snapshot s WHERE s.as_of_date=v_src AND s.source_group<>'FUEL'
                AND public.normalise_alias_key(s.tally_item_name)=public.normalise_alias_key('Copier Paper - A5 (80 GSM)')) THEN
  RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: Copier Paper - A5 (80 GSM) is not in the latest source'; END IF;
 IF EXISTS (SELECT 1 FROM public.tally_ind_stock_snapshot s JOIN public.inv_stock_item_alias a ON a.alias_key=public.normalise_alias_key(s.tally_item_name)
            WHERE s.as_of_date=v_src AND s.source_group<>'FUEL' AND a.id IN (1868,1867,1862,1875,1892,2121,2129,1863)) THEN
  RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: a name to retire still appears in the latest source'; END IF;
 -- 5. the A5 identity: absent, or already exactly this mapping
 IF EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE alias_key=public.normalise_alias_key('Copier Paper - A5 (80 GSM)') AND source_system='tally' AND source_kind='consumable'
            AND NOT (inv_stock_item_id=2663 AND status='mapped')) THEN
  RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: an A5 alias exists with a different identity'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.inv_stock_item WHERE id=2663) THEN RAISE EXCEPTION 'IND_FINAL_641_PREIMAGE: stock item 2663 is missing'; END IF;
END
$guard$;
-- END PREIMAGE GUARD

-- the replaced objects: ownership, ACL, options and security mode are captured now and compared at the end (nothing may drift)
CREATE TEMP TABLE _ind_final_pre AS
 SELECT 'view' k, c.oid::regclass::text n, pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'') v FROM pg_class c
   WHERE c.oid IN ('public.v_stock_current_by_item'::regclass,'public.v_item_consumption_ind_monthly'::regclass,'public.v_item_consumption_monthly_by_item'::regclass)
 UNION ALL SELECT 'fn', p.oid::regprocedure::text, pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text FROM pg_proc p
   WHERE p.oid IN ('app_private.ind_history_months_v1(date,date)'::regprocedure,'app_private.ind_requirement_core_v1(date,date,text,boolean)'::regprocedure,
                   'periodic_private.ind_priority_v1(boolean)'::regprocedure,'periodic_private.exception_diagnostics_v1(boolean)'::regprocedure,
                   'public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure,'public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean)'::regprocedure)
 UNION ALL SELECT 'relopt', c.oid::regclass::text, c.reloptions::text FROM pg_class c WHERE c.oid IN ('public.v_stock_current_by_item'::regclass,'public.v_item_consumption_ind_monthly'::regclass) AND c.reloptions IS NOT NULL
 UNION ALL SELECT 'viewdef', 'public.v_item_consumption_monthly_by_item', md5(pg_get_viewdef('public.v_item_consumption_monthly_by_item'::regclass,true))
 UNION ALL SELECT 'aliascount', 'all', count(*)::text FROM public.inv_stock_item_alias;

-- =====================================================================================================================================================
-- A. alias lifecycle
-- =====================================================================================================================================================
ALTER TABLE public.inv_stock_item_alias ADD COLUMN is_current_stock_alias boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.inv_stock_item_alias.is_current_stock_alias IS
 'false: a former Tally name kept for history (purchases, movements, costing, projections). It still resolves, but is not a current stock position name and cannot be reactivated without an explicit approval.';

-- a retired identity, its deletion and any change of the lifecycle flag need a real authority AND an approval AND a stated reason; a session setting alone is never enough
CREATE FUNCTION app_private.inv_alias_lifecycle_guard_v1() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog' AS $f$
DECLARE v_ok boolean;
BEGIN
 v_ok:=current_user IN ('postgres','supabase_admin')
   AND coalesce(current_setting('app.ind_alias_reactivation',true),'')='approved'
   AND length(btrim(coalesce(current_setting('app.ind_alias_change_reason',true),'')))>=10;
 IF TG_OP='TRUNCATE' THEN
  IF EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias) AND NOT v_ok THEN
   RAISE EXCEPTION 'IND_ALIAS_RETIRED_DELETE: retired stock-name aliases cannot be truncated' USING ERRCODE='check_violation'; END IF;
  RETURN NULL;
 END IF;
 IF TG_OP='INSERT' THEN
  -- a new alias is an ordinary current name (the default); creating one already retired is a lifecycle decision and needs the same authority, approval and reason
  IF NEW.is_current_stock_alias IS DISTINCT FROM true AND NOT v_ok THEN
   RAISE EXCEPTION 'IND_ALIAS_REACTIVATION: an alias cannot be created as retired without an authorised role, an explicit approval and a reason (%)',NEW.tally_item_name USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='DELETE' THEN
  IF OLD.is_current_stock_alias IS FALSE AND NOT v_ok THEN
   RAISE EXCEPTION 'IND_ALIAS_RETIRED_DELETE: retired alias % (%) cannot be deleted; its history is preserved',OLD.id,OLD.tally_item_name USING ERRCODE='check_violation'; END IF;
  RETURN OLD;
 END IF;
 IF NEW.is_current_stock_alias IS DISTINCT FROM OLD.is_current_stock_alias AND NOT v_ok THEN
  RAISE EXCEPTION 'IND_ALIAS_REACTIVATION: the lifecycle of alias % (%) needs an authorised role, an explicit approval and a reason',OLD.id,OLD.tally_item_name USING ERRCODE='check_violation'; END IF;
 IF OLD.is_current_stock_alias IS FALSE AND NOT v_ok
    AND (NEW.inv_stock_item_id IS DISTINCT FROM OLD.inv_stock_item_id OR NEW.status IS DISTINCT FROM OLD.status OR NEW.alias_key IS DISTINCT FROM OLD.alias_key
         OR NEW.source_kind IS DISTINCT FROM OLD.source_kind OR NEW.source_system IS DISTINCT FROM OLD.source_system OR NEW.tally_item_name IS DISTINCT FROM OLD.tally_item_name) THEN
  RAISE EXCEPTION 'IND_ALIAS_RETIRED_IDENTITY: the historical identity of retired alias % cannot be changed',OLD.id USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION app_private.inv_alias_lifecycle_guard_v1() FROM PUBLIC, anon;

DO $retire$
DECLARE n integer;
BEGIN
 -- one statement: the statement-level inventory projection trigger fires once
 UPDATE public.inv_stock_item_alias a SET is_current_stock_alias=false,
   note=concat_ws(E'\n',a.note,'Retired as a current stock name by the IND final correction (#641, 2026-12-24); replaced by "'||v.cur||'". Historical resolution is preserved.'),
   last_updated_at=now()
 FROM (VALUES (1868,2663,'A5 Paper Bundle','Copier Paper - A5 (80 GSM)'),(1867,2673,'Note Book College Size','Note Book - School Size (160-180P)'),
   (1862,2674,'Note Book School Size','Note Book - College / A4 Size (160-180P)'),(1875,2681,'Stapler Pin No. 10','Stapler Pin No. 10 - 1M (Regular Size)'),
   (1892,2685,'Surgical Cotton - 300 G (400 G)','Absorbent Cotton Wool IP'),(2121,2685,'Absorbent Surgical Cotton','Absorbent Cotton Wool IP'),
   (2129,2803,'Finger Cap','Finger Grip'),(1863,2813,'A4 Paper Bundle','Copier Paper - A4 (80 GSM)')) v(id,item,name,cur)
 WHERE a.id=v.id AND a.inv_stock_item_id=v.item AND a.tally_item_name=v.name AND a.source_system='tally' AND a.source_kind='consumable'
   AND a.status='mapped' AND a.is_current_stock_alias;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>8 THEN RAISE EXCEPTION 'IND_FINAL_641: % aliases retired, expected 8',n; END IF;
END $retire$;

DO $a5$
DECLARE v_key text:=public.normalise_alias_key('Copier Paper - A5 (80 GSM)'); v_d date:=(now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
 IF EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE alias_key=v_key AND source_system='tally' AND source_kind='consumable') THEN
  IF NOT EXISTS (SELECT 1 FROM public.inv_stock_item_alias WHERE alias_key=v_key AND source_system='tally' AND source_kind='consumable' AND inv_stock_item_id=2663 AND status='mapped' AND is_current_stock_alias) THEN
   RAISE EXCEPTION 'IND_FINAL_641: an A5 alias exists with a different identity'; END IF;
  RETURN;
 END IF;
 INSERT INTO public.inv_stock_item_alias(tally_item_name,source_kind,source_system,alias_key,inv_stock_item_id,status,note,first_seen,last_seen,last_updated_at)
 VALUES ('Copier Paper - A5 (80 GSM)','consumable','tally',v_key,2663,'mapped','Current Tally name of the A5 copier paper (#641 final correction, 2026-12-24).',v_d,v_d,now());
END $a5$;

CREATE TRIGGER inv_stock_item_alias_lifecycle_guard_641 BEFORE INSERT OR UPDATE OR DELETE ON public.inv_stock_item_alias
 FOR EACH ROW EXECUTE FUNCTION app_private.inv_alias_lifecycle_guard_v1();
CREATE TRIGGER inv_stock_item_alias_lifecycle_truncate_641 BEFORE TRUNCATE ON public.inv_stock_item_alias
 FOR EACH STATEMENT EXECUTE FUNCTION app_private.inv_alias_lifecycle_guard_v1();

-- the unit maps are reference tables the API roles cannot read: the lookup is a narrow definer function (returns only the canonical unit id)
CREATE FUNCTION app_private.ind_source_uom_v1(p_item bigint, p_uom_text text) RETURNS bigint
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog' AS $f$
 SELECT CASE WHEN p_uom_text IS NULL THEN NULL
   WHEN EXISTS (SELECT 1 FROM public.inv_item_tally_uom_map m WHERE m.inv_stock_item_id=p_item AND m.tally_uom=p_uom_text)
     THEN (SELECT m.inv_uom_id FROM public.inv_item_tally_uom_map m WHERE m.inv_stock_item_id=p_item AND m.tally_uom=p_uom_text LIMIT 1)
   ELSE (SELECT ta.inv_uom_id FROM public.inv_tally_uom_alias ta WHERE ta.tally_uom=p_uom_text LIMIT 1) END
$f$;
REVOKE ALL ON FUNCTION app_private.ind_source_uom_v1(bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.ind_source_uom_v1(bigint,text) TO authenticated, service_role;

-- =====================================================================================================================================================
-- A2. current stock position: only current mapped aliases; conflicts and re-appearing retired names withhold the item
-- =====================================================================================================================================================
CREATE OR REPLACE VIEW public.v_stock_current_by_item WITH (security_barrier=true, security_invoker=true) AS
 SELECT source_kind, inv_stock_item_id, code, name, qty_value, avg_rate_value, category_id, category_code, category_label, subcategory_id, subcategory_code, subcategory_label,
    group_id, group_code, group_label, subgroup_id, subgroup_code, subgroup_label
   FROM ( WITH latest_rm AS (
                 SELECT max(tally_rm_stock_snapshot.as_of_date) AS as_of_date FROM tally_rm_stock_snapshot
                ), rm_rows AS (
                 SELECT s.id, s.as_of_date, s.tally_item_name, s.qty_value, s.rate_value, s.source_key, s.inserted_at
                   FROM tally_rm_stock_snapshot s JOIN latest_rm d USING (as_of_date)
                ), rm_stock AS (
                 SELECT a.source_kind, sic.stock_item_id AS inv_stock_item_id, sic.code, sic.name, sum(r.qty_value) AS qty_value,
                    avg(r.rate_value) FILTER (WHERE r.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label,
                    sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                   FROM rm_rows r
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'rm'::text AND a.status = 'mapped'::text AND a.alias_key = normalise_alias_key(r.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                ), latest_plm AS (
                 SELECT max(tally_plm_stock_snapshot.as_of_date) AS as_of_date FROM tally_plm_stock_snapshot
                ), plm_rows AS (
                 SELECT s.id, s.as_of_date, s.tally_item_name, s.qty_value, s.rate_value, s.source_key, s.inserted_at
                   FROM tally_plm_stock_snapshot s JOIN latest_plm d USING (as_of_date)
                ), plm_stock AS (
                 SELECT a.source_kind, sic.stock_item_id AS inv_stock_item_id, sic.code, sic.name, sum(p.qty_value) AS qty_value,
                    avg(p.rate_value) FILTER (WHERE p.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label,
                    sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                   FROM plm_rows p
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'plm'::text AND a.status = 'mapped'::text AND a.alias_key = normalise_alias_key(p.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                ), latest_cons AS (
                 SELECT max(i.as_of_date) AS as_of_date FROM tally_ind_stock_snapshot i WHERE i.source_group <> 'FUEL'::text
                ), cons_rows AS (
                 SELECT s.id, s.as_of_date, s.tally_item_name, s.qty_value, s.rate_value, s.source_key, s.inserted_at, s.uom_text
                   FROM tally_ind_stock_snapshot s JOIN latest_cons d USING (as_of_date) WHERE s.source_group <> 'FUEL'::text
                ), cons_cur AS MATERIALIZED (   -- per item, computed once: the current mapped names, and whether a retired name carries a non-zero stock row
                 SELECT x.inv_stock_item_id, count(*)::integer AS n FROM inv_stock_item_alias x
                  WHERE x.source_system = 'tally'::text AND x.source_kind = 'consumable'::text AND x.status = 'mapped'::text AND x.is_current_stock_alias GROUP BY x.inv_stock_item_id
                ), cons_ret AS MATERIALIZED (
                 SELECT DISTINCT ra.inv_stock_item_id FROM cons_rows rc JOIN inv_stock_item_alias ra ON ra.alias_key = normalise_alias_key(rc.tally_item_name) AND ra.source_system = 'tally'::text AND ra.source_kind = 'consumable'::text AND ra.status = 'mapped'::text AND NOT ra.is_current_stock_alias
                  WHERE rc.qty_value IS NULL OR rc.qty_value <> 0::numeric
                ), cons_stock AS (
                 SELECT a.source_kind, sic.stock_item_id AS inv_stock_item_id, sic.code, sic.name,
                        CASE
                            WHEN bool_or(c.qty_value IS NULL OR (c.qty_value <> 0::numeric AND (c.uom_text IS NULL OR app_private.ind_source_uom_v1(a.inv_stock_item_id, c.uom_text) IS DISTINCT FROM (SELECT z.default_uom_id FROM inv_stock_item z WHERE z.id = a.inv_stock_item_id)))) OR count(*) <> count(DISTINCT a.alias_key)
                              OR count(DISTINCT a.alias_key) <> coalesce(max(cc.n), 0)
                              OR bool_or(rr.inv_stock_item_id IS NOT NULL) THEN NULL::numeric
                            ELSE sum(c.qty_value)
                        END AS qty_value,
                    avg(c.rate_value) FILTER (WHERE c.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label,
                    sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                   FROM cons_rows c
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'consumable'::text AND a.status = 'mapped'::text AND a.is_current_stock_alias AND a.alias_key = normalise_alias_key(c.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                     LEFT JOIN cons_cur cc ON cc.inv_stock_item_id = sic.stock_item_id
                     LEFT JOIN cons_ret rr ON rr.inv_stock_item_id = sic.stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                ), latest_fuel AS (
                 SELECT max(i.as_of_date) AS as_of_date FROM tally_ind_stock_snapshot i WHERE i.source_group = 'FUEL'::text
                ), fuel_rows AS (
                 SELECT s.id, s.as_of_date, s.tally_item_name, s.qty_value, s.rate_value, s.source_key, s.inserted_at, s.uom_text
                   FROM tally_ind_stock_snapshot s JOIN latest_fuel d USING (as_of_date) WHERE s.source_group = 'FUEL'::text
                ), fuel_cur AS MATERIALIZED (
                 SELECT x.inv_stock_item_id, count(*)::integer AS n FROM inv_stock_item_alias x
                  WHERE x.source_system = 'tally'::text AND x.source_kind = 'fuel'::text AND x.status = 'mapped'::text AND x.is_current_stock_alias GROUP BY x.inv_stock_item_id
                ), fuel_ret AS MATERIALIZED (
                 SELECT DISTINCT ra.inv_stock_item_id FROM fuel_rows rf JOIN inv_stock_item_alias ra ON ra.alias_key = normalise_alias_key(rf.tally_item_name) AND ra.source_system = 'tally'::text AND ra.source_kind = 'fuel'::text AND ra.status = 'mapped'::text AND NOT ra.is_current_stock_alias
                  WHERE rf.qty_value IS NULL OR rf.qty_value <> 0::numeric
                ), fuel_stock AS (
                 SELECT a.source_kind, sic.stock_item_id AS inv_stock_item_id, sic.code, sic.name,
                        CASE
                            WHEN bool_or(f.qty_value IS NULL OR (f.qty_value <> 0::numeric AND (f.uom_text IS NULL OR app_private.ind_source_uom_v1(a.inv_stock_item_id, f.uom_text) IS DISTINCT FROM (SELECT z.default_uom_id FROM inv_stock_item z WHERE z.id = a.inv_stock_item_id)))) OR count(*) <> count(DISTINCT a.alias_key)
                              OR count(DISTINCT a.alias_key) <> coalesce(max(cc.n), 0)
                              OR bool_or(rr.inv_stock_item_id IS NOT NULL) THEN NULL::numeric
                            ELSE sum(f.qty_value)
                        END AS qty_value,
                    avg(f.rate_value) FILTER (WHERE f.rate_value IS NOT NULL) AS avg_rate_value,
                    sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label,
                    sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                   FROM fuel_rows f
                     JOIN inv_stock_item_alias a ON a.source_system = 'tally'::text AND a.source_kind = 'fuel'::text AND a.status = 'mapped'::text AND a.is_current_stock_alias AND a.alias_key = normalise_alias_key(f.tally_item_name)
                     JOIN v_inv_stock_item_with_class sic ON sic.stock_item_id = a.inv_stock_item_id
                     LEFT JOIN fuel_cur cc ON cc.inv_stock_item_id = sic.stock_item_id
                     LEFT JOIN fuel_ret rr ON rr.inv_stock_item_id = sic.stock_item_id
                  GROUP BY a.source_kind, sic.stock_item_id, sic.code, sic.name, sic.category_id, sic.category_code, sic.category_label, sic.subcategory_id, sic.subcategory_code, sic.subcategory_label, sic.group_id, sic.group_code, sic.group_label, sic.subgroup_id, sic.subgroup_code, sic.subgroup_label
                )
         SELECT rm_stock.source_kind, rm_stock.inv_stock_item_id, rm_stock.code, rm_stock.name, rm_stock.qty_value, rm_stock.avg_rate_value, rm_stock.category_id, rm_stock.category_code, rm_stock.category_label,
            rm_stock.subcategory_id, rm_stock.subcategory_code, rm_stock.subcategory_label, rm_stock.group_id, rm_stock.group_code, rm_stock.group_label, rm_stock.subgroup_id, rm_stock.subgroup_code, rm_stock.subgroup_label
           FROM rm_stock
        UNION ALL
         SELECT plm_stock.source_kind, plm_stock.inv_stock_item_id, plm_stock.code, plm_stock.name, plm_stock.qty_value, plm_stock.avg_rate_value, plm_stock.category_id, plm_stock.category_code, plm_stock.category_label,
            plm_stock.subcategory_id, plm_stock.subcategory_code, plm_stock.subcategory_label, plm_stock.group_id, plm_stock.group_code, plm_stock.group_label, plm_stock.subgroup_id, plm_stock.subgroup_code, plm_stock.subgroup_label
           FROM plm_stock
        UNION ALL
         SELECT cons_stock.source_kind, cons_stock.inv_stock_item_id, cons_stock.code, cons_stock.name, cons_stock.qty_value, cons_stock.avg_rate_value, cons_stock.category_id, cons_stock.category_code, cons_stock.category_label,
            cons_stock.subcategory_id, cons_stock.subcategory_code, cons_stock.subcategory_label, cons_stock.group_id, cons_stock.group_code, cons_stock.group_label, cons_stock.subgroup_id, cons_stock.subgroup_code, cons_stock.subgroup_label
           FROM cons_stock
        UNION ALL
         SELECT fuel_stock.source_kind, fuel_stock.inv_stock_item_id, fuel_stock.code, fuel_stock.name, fuel_stock.qty_value, fuel_stock.avg_rate_value, fuel_stock.category_id, fuel_stock.category_code, fuel_stock.category_label,
            fuel_stock.subcategory_id, fuel_stock.subcategory_code, fuel_stock.subcategory_label, fuel_stock.group_id, fuel_stock.group_code, fuel_stock.group_label, fuel_stock.subgroup_id, fuel_stock.subgroup_code, fuel_stock.subgroup_label
           FROM fuel_stock) source
  WHERE ( SELECT app_private.ei_read_material_stock() AS ei_read_material_stock);

-- =====================================================================================================================================================
-- B. one canonical item-month evidence aggregation
-- =====================================================================================================================================================
CREATE VIEW app_private.v_ind_item_month_evidence WITH (security_invoker=true) AS
 WITH al AS MATERIALIZED (   -- the mapped Tally aliases with the number of CURRENT names of their item and kind, counted once by a window over the alias set (never a per-row subquery or join)
  SELECT x.id, x.inv_stock_item_id, x.source_kind, x.alias_key, x.is_current_stock_alias,
         (count(*) FILTER (WHERE x.is_current_stock_alias) OVER (PARTITION BY x.inv_stock_item_id, x.source_kind))::integer n_current
  FROM public.inv_stock_item_alias x WHERE x.source_system='tally' AND x.status='mapped'   -- (an item id that is NULL is excluded by the join below, not here: three correlated filters here made the planner underestimate this set tenfold and pick a nested loop)
 ), j AS (
  SELECT a.inv_stock_item_id item_id, a.id alias_id, a.is_current_stock_alias cur, a.source_kind, t.fy_start_date, t.month_start_date, t.month_label,
         public.normalise_alias_key(t.tally_item_name) nkey, t.tally_item_name, t.out_qty_value, t.uom_text, t.provenance, s.default_uom_id,
         app_private.ind_source_uom_v1(a.inv_stock_item_id,t.uom_text) src_uom, a.n_current
  FROM public.tally_ind_monthly_consumption t
  JOIN al a ON a.alias_key=public.normalise_alias_key(t.tally_item_name)
    AND a.source_kind=CASE WHEN t.source_group='FUEL' THEN 'fuel' ELSE 'consumable' END AND a.inv_stock_item_id IS NOT NULL
  JOIN public.inv_stock_item s ON s.id=a.inv_stock_item_id
  WHERE t.observation_state='OBSERVED'
 ), g AS (
  SELECT item_id, source_kind, fy_start_date, month_start_date, min(month_label) month_label,
    count(*)::integer n_rows, count(DISTINCT nkey)::integer n_names, count(DISTINCT alias_id) FILTER (WHERE cur)::integer n_cur_seen,
    bool_or(cur) has_cur, bool_or(NOT cur) has_ret, max(n_current) n_current,
    bool_or(CASE WHEN uom_text IS NULL THEN (provenance IS NOT DISTINCT FROM 'PUBLICATION_V1' AND coalesce(out_qty_value,0)<>0) ELSE NOT coalesce(src_uom=default_uom_id,false) END) uom_bad,
    bool_or(out_qty_value IS NULL) qty_missing, sum(out_qty_value) qty,
    array_agg(DISTINCT tally_item_name ORDER BY tally_item_name) names
  FROM j GROUP BY item_id, source_kind, fy_start_date, month_start_date
 )
 SELECT item_id, source_kind, fy_start_date, month_start_date, month_label,
   CASE WHEN review IS NULL THEN qty END out_qty, review, names,
   -- one review in ANY source kind of an item-month excludes the whole item-month: decided in one pass (a window), never by re-reading this view per row
   bool_or(review IS NOT NULL) OVER (PARTITION BY item_id, month_start_date) month_blocked
 FROM (SELECT g.*, CASE WHEN n_rows>n_names THEN 'DUPLICATE_IDENTITY'
                        WHEN uom_bad THEN 'UOM_MISMATCH'
                        WHEN has_cur AND has_ret THEN 'ALIAS_OVERLAP'
                        WHEN has_cur AND n_cur_seen<n_current THEN 'PARTIAL_ALIASES'
                        WHEN qty_missing THEN 'QUANTITY_MISSING' END review FROM g) q;
REVOKE ALL ON TABLE app_private.v_ind_item_month_evidence FROM PUBLIC, anon;
GRANT SELECT ON TABLE app_private.v_ind_item_month_evidence TO authenticated, service_role;

CREATE OR REPLACE VIEW public.v_item_consumption_ind_monthly WITH (security_invoker=true) AS
 WITH ev AS (   -- the unreviewed item-months, summed once; the classification is then joined 1:1 (no wide GROUP BY over every classification column)
  SELECT b.item_id, b.fy_start_date, b.month_start_date, b.month_label, sum(b.out_qty) out_qty
  FROM app_private.v_ind_item_month_evidence b WHERE NOT b.month_blocked
  GROUP BY b.item_id, b.fy_start_date, b.month_start_date, b.month_label
 )
 SELECT s.id AS inv_stock_item_id, s.code, s.name, cm.category_id, cat.code AS category_code, cat.label AS category_label, cm.subcategory_id, subcat.code AS subcategory_code,
    subcat.label AS subcategory_label, cm.group_id, grp.code AS group_code, grp.label AS group_label, cm.subgroup_id, sgr.code AS subgroup_code, sgr.label AS subgroup_label,
        CASE
            WHEN grp.id = 40 THEN 'fuel'::text
            ELSE 'consumable'::text
        END AS source_kind,
    ev.fy_start_date, ev.month_start_date, ev.month_label, 0::numeric AS rm_pm_issue_qty, ev.out_qty AS consumable_out_qty
   FROM ev
     JOIN inv_stock_item s ON s.id = ev.item_id
     LEFT JOIN inv_stock_item_class_map cm ON cm.stock_item_id = s.id
     LEFT JOIN inv_class_category cat ON cat.id = cm.category_id
     LEFT JOIN inv_class_subcategory subcat ON subcat.id = cm.subcategory_id
     LEFT JOIN inv_class_group grp ON grp.id = cm.group_id
     LEFT JOIN inv_class_subgroup sgr ON sgr.id = cm.subgroup_id;


-- CREATE OR REPLACE VIEW replaces the option list: the exact stored option text (for example security_invoker=t) is put back unchanged
DO $opt$
DECLARE r record; s text;
BEGIN
 FOR r IN SELECT n,v FROM _ind_final_pre WHERE k='relopt' LOOP
  SELECT string_agg(split_part(x,'=',1)||'='||quote_literal(split_part(x,'=',2)),', ') INTO s FROM unnest(r.v::text[]) x;
  EXECUTE format('ALTER VIEW %s SET (%s)',r.n,s);
 END LOOP;
END $opt$;

CREATE OR REPLACE FUNCTION app_private.ind_history_months_v1(p_from date, p_before date)
 RETURNS TABLE(item_id bigint, month_start date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT DISTINCT e.item_id::bigint,e.month_start_date::date
 FROM app_private.v_ind_item_month_evidence e
 WHERE e.month_start_date>=p_from AND e.month_start_date<p_before AND NOT e.month_blocked
$function$;

-- =====================================================================================================================================================
-- C. shared planning core: COMPLETE / PROVISIONAL / UNAVAILABLE demand evidence
-- =====================================================================================================================================================
CREATE OR REPLACE FUNCTION app_private.ind_requirement_core_v1(p_start date, p_end date, p_method text, p_compare_history boolean)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_month date := date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_h integer := (12*extract(year from age(p_end,p_start))+extract(month from age(p_end,p_start))+1)::integer;
  v_method text := p_method;
  v_cmp boolean := coalesce(p_compare_history,false);
BEGIN
    RETURN QUERY
    WITH candidates AS MATERIALIZED (
      SELECT si.id item_id,si.name item_name,si.default_uom_id uom_id,
        u.code uom_code
      FROM public.inv_stock_item si
      JOIN public.v_inv_stock_item_with_class c ON c.stock_item_id=si.id
      LEFT JOIN public.inv_uom u ON u.id=si.default_uom_id
      WHERE si.active AND c.active AND c.category_id=5
    ), plans AS MATERIALIZED (
      SELECT p.stock_item_id item_id,p.uom_id,
        sum(p.gross_required_qty) planned_gross,count(*)::integer plan_months
      FROM public.v_mrp_material_gross_requirement_ind p
      WHERE p.month_start BETWEEN p_start AND p_end
      GROUP BY 1,2
    ), obs_months AS MATERIALIZED (
      SELECT o.item_id,o.month_start
      FROM app_private.ind_history_months_v1((v_month-interval '12 months')::date,v_month) o
    ), observed AS MATERIALIZED (
      SELECT o.item_id,count(*)::integer observed_months FROM obs_months o GROUP BY 1
    ), mo AS MATERIALIZED (
      SELECT c.item_id,g.k,(om.item_id IS NOT NULL) ok
      FROM candidates c CROSS JOIN generate_series(1,12) g(k)
      LEFT JOIN obs_months om ON om.item_id=c.item_id AND om.month_start=(v_month-make_interval(months=>g.k))::date
    ), run AS MATERIALIZED (
      SELECT m.item_id,coalesce(min(m.k) FILTER (WHERE NOT m.ok)-1,12) run_len FROM mo m GROUP BY 1
    ), history AS MATERIALIZED (
      SELECT u.inv_stock_item_id item_id,sum(u.total_consumed_qty)::numeric used12,
        count(*) FILTER(WHERE u.total_consumed_qty>0)::integer positive_months,
        (sum(u.total_consumed_qty) FILTER (WHERE u.month_start_date>=(v_month-make_interval(months=>r.run_len))::date))::numeric win_sum
      FROM public.v_item_consumption_monthly_by_item u
      JOIN candidates c ON c.item_id=u.inv_stock_item_id
      JOIN run r ON r.item_id=u.inv_stock_item_id
      WHERE u.month_start_date>=(v_month-interval '12 months')::date
        AND u.month_start_date<v_month
        AND u.source_kind IN ('consumable','fuel')
      GROUP BY u.inv_stock_item_id,r.run_len
    ), evrev AS MATERIALIZED (
      SELECT e.item_id,count(*) FILTER (WHERE e.review='UOM_MISMATCH')::integer uom_conflicts
      FROM app_private.v_ind_item_month_evidence e
      WHERE e.month_start_date>=(v_month-interval '12 months')::date AND e.month_start_date<v_month AND e.review IS NOT NULL
      GROUP BY 1
    ), stock AS MATERIALIZED (
      SELECT s.inv_stock_item_id item_id,sum(s.qty_value) stock_qty,
        count(*) source_count,max(s.source_kind) source_kind
      FROM public.v_stock_current_by_item s
      JOIN candidates c ON c.item_id=s.inv_stock_item_id
      GROUP BY 1
    ), indent AS MATERIALIZED (
      SELECT i.stock_item_id item_id,i.uom_id,
        sum(greatest(0,i.remaining_qty)) outstanding,
        count(*) FILTER(WHERE i.remaining_qty>0) open_lines
      FROM public.v_proc_indent_line_balance i
      WHERE i.material_class_id=5 GROUP BY 1,2
    ), moq AS MATERIALIZED (
      SELECT p.stock_item_id item_id,p.uom_id,count(*) policies,max(p.moq_qty) moq_qty
      FROM public.inv_stock_item_moq_policy p
      JOIN candidates c ON c.item_id=p.stock_item_id AND c.uom_id=p.uom_id
      WHERE p.is_active AND (p.effective_from IS NULL OR p.effective_from<=v_today)
        AND (p.effective_to IS NULL OR p.effective_to>=v_today)
      GROUP BY 1,2
    ), x AS (
      SELECT c.*,p.planned_gross,p.plan_months,p.uom_id planned_uom,
        h.used12,h.positive_months,h.win_sum,coalesce(o.observed_months,0) observed_months,coalesce(r.run_len,0) run_len,
        coalesce(ev.uom_conflicts,0) uom_conflicts,
        coalesce(h.used12,0)/12*v_h usage_projected,
        s.stock_qty,s.source_count,s.source_kind,
        CASE WHEN s.source_kind='fuel'
          THEN (SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group = 'FUEL')
          ELSE (SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group <> 'FUEL') END stock_as_of,
        coalesce(i.outstanding,0) outstanding,coalesce(i.open_lines,0) open_lines,
        coalesce(m.policies,0) policies,m.moq_qty
      FROM candidates c
      LEFT JOIN plans p ON p.item_id=c.item_id
      LEFT JOIN history h ON h.item_id=c.item_id
      LEFT JOIN observed o ON o.item_id=c.item_id
      LEFT JOIN run r ON r.item_id=c.item_id
      LEFT JOIN evrev ev ON ev.item_id=c.item_id
      LEFT JOIN stock s ON s.item_id=c.item_id
      LEFT JOIN indent i ON i.item_id=c.item_id AND i.uom_id=c.uom_id
      LEFT JOIN moq m ON m.item_id=c.item_id AND m.uom_id=c.uom_id
      WHERE p.item_id IS NOT NULL OR (v_method='hybrid' AND coalesce(h.used12,0)>0)
    ), y AS (
      SELECT x.*,greatest(0,coalesce(planned_gross,0)-coalesce(stock_qty,0)) plan_stock_net,
        greatest(0,usage_projected-coalesce(stock_qty,0)) history_stock_net,
        CASE
         WHEN stock_qty IS NULL OR source_count<>1
           OR source_kind NOT IN ('consumable','fuel') THEN 'STOCK_MAPPING_REVIEW'
         WHEN stock_as_of IS NULL OR stock_as_of NOT BETWEEN v_today-1 AND v_today
           THEN 'STALE_STOCK_REVIEW'
         WHEN stock_qty<0 THEN 'NEGATIVE_STOCK_REVIEW'
         WHEN uom_code IS NULL OR
           (planned_uom IS NOT NULL AND planned_uom IS DISTINCT FROM uom_id)
           THEN 'UOM_REVIEW'
         WHEN v_method='hybrid' AND coalesce(plan_months,0)<>v_h AND uom_conflicts>0 THEN 'UOM_REVIEW'
         WHEN policies>1 OR (moq_qty IS NOT NULL AND moq_qty<=0)
           OR (uom_code='Nos' AND moq_qty IS NOT NULL AND moq_qty<>ceil(moq_qty))
           THEN 'MOQ_POLICY_REVIEW'
         WHEN v_method='plan' AND coalesce(plan_months,0)<>v_h
           THEN 'IND_PLAN_HORIZON_REVIEW' END pre_gate
      FROM x
    ), y2 AS (
      SELECT y.*,coalesce(pre_gate,
         CASE WHEN v_method='hybrid' AND (coalesce(used12,0)=0 OR observed_months<12)
                   AND coalesce(plan_months,0)<>v_h
              THEN 'IND_DEMAND_SOURCE_REVIEW' ELSE 'AUTO_ELIGIBLE' END) gate,
        CASE WHEN v_method='plan' THEN CASE WHEN coalesce(plan_months,0)=v_h THEN 'COMPLETE' ELSE 'UNAVAILABLE' END
             WHEN coalesce(plan_months,0)=v_h THEN 'COMPLETE'
             WHEN observed_months>=12 AND coalesce(used12,0)>0 THEN 'COMPLETE'
             WHEN pre_gate IS NULL AND run_len BETWEEN 8 AND 11 AND coalesce(win_sum,0)>0 THEN 'PROVISIONAL'
             ELSE 'UNAVAILABLE' END forecast_state
      FROM y
    ), z AS (
      SELECT y2.*,CASE WHEN forecast_state='PROVISIONAL' THEN NULL ELSE greatest(0,
        CASE WHEN v_method='plan' THEN plan_stock_net
             WHEN coalesce(plan_months,0)=v_h AND observed_months<12 THEN plan_stock_net
        ELSE greatest(plan_stock_net,history_stock_net) END - outstanding
      ) END net_after_indent,
      CASE WHEN forecast_state='PROVISIONAL' THEN win_sum/run_len*v_h END prov_forecast
      FROM y2
    )
    SELECT jsonb_build_object(
      'mode','s5_unified','method',v_method,'planning_method',
          CASE WHEN v_method='plan' THEN 'operational_plan' ELSE 'plan_plus_consumption' END,
      'history_comparison',v_cmp,'source','ind_operational_plan_plus_optional_history',
      'material_scope','normal','material_class_id',5,
      'stock_item_id',item_id,'stock_item_name',item_name,
      'uom_id',uom_id,'uom_code',uom_code,
      'mrp_net_qty',plan_stock_net,'planned_gross_qty',planned_gross,
      'plan_months',coalesce(plan_months,0),'coverage_months',v_h,
      'usage_12m',CASE WHEN forecast_state='PROVISIONAL' THEN NULL ELSE used12 END,'positive_months',coalesce(positive_months,0),
      'period_consumption',CASE WHEN forecast_state='PROVISIONAL' THEN NULL WHEN v_method='hybrid' OR v_cmp THEN usage_projected END,
      'stock_qty',stock_qty,'stock_as_of',stock_as_of,
      'stock_netted_consumption',CASE WHEN forecast_state='PROVISIONAL' THEN NULL WHEN v_method='hybrid' OR v_cmp THEN history_stock_net END,
      'outstanding_indent_qty',outstanding,'outstanding_indent_lines',open_lines,
      'net_after_indent',net_after_indent,'moq_qty',moq_qty,
      'gate',gate,'recommended_qty',
        CASE WHEN gate<>'AUTO_ELIGIBLE' THEN NULL
        WHEN moq_qty>0 THEN ceil(net_after_indent/moq_qty)*moq_qty
        WHEN uom_code='Nos' THEN ceil(net_after_indent)
        ELSE net_after_indent END,
      'consumption_only',planned_gross IS NULL,
      'demand_source',CASE WHEN planned_gross IS NULL THEN 'historical_forecast'
          ELSE 'operator_plan' END
    ) || jsonb_build_object('source_kind',source_kind,'history_observed_months',observed_months)
      || jsonb_build_object(
      'forecast_state',forecast_state,
      'forecast_basis',CASE WHEN forecast_state='COMPLETE' AND coalesce(plan_months,0)=v_h THEN 'OPERATOR_PLAN'
                            WHEN forecast_state='COMPLETE' THEN 'CONSUMPTION_12_MONTHS'
                            WHEN forecast_state='PROVISIONAL' THEN 'CONSUMPTION_PROVISIONAL' END,
      'history_basis_months',CASE WHEN forecast_state='PROVISIONAL' THEN run_len
                                  WHEN forecast_state='COMPLETE' AND coalesce(plan_months,0)<>v_h THEN 12 END,
      'history_window_start',CASE WHEN forecast_state='PROVISIONAL' THEN (v_month-make_interval(months=>run_len))::date
                                  WHEN forecast_state='COMPLETE' AND coalesce(plan_months,0)<>v_h THEN (v_month-interval '12 months')::date END,
      'history_window_end',CASE WHEN forecast_state IN ('PROVISIONAL') OR (forecast_state='COMPLETE' AND coalesce(plan_months,0)<>v_h)
                                THEN (v_month-interval '1 month')::date END,
      'provisional_forecast_qty',prov_forecast,
      'provisional_net_requirement_qty',CASE WHEN forecast_state='PROVISIONAL'
          THEN greatest(0,prov_forecast-greatest(coalesce(stock_qty,0),0)-outstanding) END)
    FROM z ORDER BY item_name,item_id;
END $function$;

-- =====================================================================================================================================================
-- C2. EI indirect-material priority: established rows plus explicitly provisional candidates, one ranking
-- =====================================================================================================================================================
CREATE OR REPLACE FUNCTION periodic_private.ind_priority_v1(complete boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 WITH p AS (SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date m),
 r AS MATERIALIZED (
  SELECT x,
   CASE WHEN x->>'gate'='AUTO_ELIGIBLE' THEN 'ESTABLISHED' WHEN x->>'forecast_state'='PROVISIONAL' THEN 'PROVISIONAL' END ev,
   CASE WHEN x->>'forecast_state'='PROVISIONAL' THEN (x->>'provisional_forecast_qty')::numeric
        WHEN (x->>'history_observed_months')::integer<12 THEN coalesce((x->>'planned_gross_qty')::numeric,0)
        ELSE greatest(coalesce((x->>'planned_gross_qty')::numeric,0),coalesce((x->>'period_consumption')::numeric,0)) END demand,
   CASE WHEN x->>'forecast_state'='PROVISIONAL' THEN (x->>'provisional_net_requirement_qty')::numeric ELSE (x->>'net_after_indent')::numeric END net
  FROM p, app_private.ind_requirement_core_v1(p.m,p.m,'hybrid',true) x
 ), a AS (
  SELECT x,ev,demand,net,
   (greatest(coalesce((x->>'stock_qty')::numeric,0),0)+coalesce((x->>'outstanding_indent_qty')::numeric,0))/demand cover
  FROM r WHERE ev IS NOT NULL AND demand>0
 ), k AS (
  SELECT a.*,row_number() OVER(ORDER BY cover,x->>'stock_item_name' COLLATE "C",(x->>'stock_item_id')::bigint) rank
  FROM a WHERE net>0
 ), s AS (SELECT (SELECT count(*) FROM a) assessed,(SELECT count(*) FROM k) ranked,
   (SELECT count(*) FROM a WHERE ev='ESTABLISHED') est_assessed,(SELECT count(*) FROM a WHERE ev='PROVISIONAL') prov_assessed,
   (SELECT count(*) FROM k WHERE ev='PROVISIONAL') prov_ranked,
   EXISTS(SELECT 1 FROM r WHERE ev IS NULL) partial)
 SELECT jsonb_build_object('contract','IND_REQUIREMENT_PRIORITY_V1','category','IND',
  'basis','PEC_S5_PLAN_PLUS_CONSUMPTION_NET_OF_STOCK_AND_OPEN_INDENT_NOT_PHYSICAL_SHORTAGE',
  'planning_month',p.m,'horizon_months',1,'physical_shortage_verified',false,
  'state',CASE WHEN s.assessed=0 THEN 'NOT_ESTABLISHED' WHEN s.prov_assessed=0 THEN 'ESTABLISHED' WHEN s.est_assessed=0 THEN 'PROVISIONAL' ELSE 'MIXED' END,
  'evidence',CASE WHEN s.assessed=0 THEN 'NONE' WHEN s.prov_assessed=0 THEN 'ESTABLISHED' WHEN s.est_assessed=0 THEN 'PROVISIONAL' ELSE 'MIXED' END,
  'reason',CASE WHEN s.assessed=0 THEN 'Indirect-material priority is not available for this month.' END,
  'partial_coverage',s.assessed>0 AND s.partial,
  'assessed_items',CASE WHEN s.assessed>0 THEN s.assessed END,
  'ranked_items',CASE WHEN s.assessed>0 THEN s.ranked END,
  'provisional_items',CASE WHEN s.assessed>0 THEN s.prov_assessed END,
  'provisional_ranked_items',CASE WHEN s.assessed>0 THEN s.prov_ranked END,
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('rank',rank,'stock_item_id',(x->>'stock_item_id')::bigint,'name',x->>'stock_item_name',
     'uom',x->>'uom_code','source_kind',x->>'source_kind','demand_qty',demand,'demand_source',x->>'demand_source',
     'stock_qty',(x->>'stock_qty')::numeric,'stock_as_of',x->>'stock_as_of','outstanding_indent_qty',(x->>'outstanding_indent_qty')::numeric,
     'net_requirement_qty',net,'recommended_qty',(x->>'recommended_qty')::numeric,'cover_ratio',round(cover,4),
     'evidence_state',ev,'basis_months',(x->>'history_basis_months')::integer,
     'basis_text',CASE WHEN ev='PROVISIONAL' THEN 'Based on '||(x->>'history_basis_months')||' months of recorded consumption'
                       WHEN x->>'forecast_basis'='OPERATOR_PLAN' THEN 'Based on the operator plan'
                       ELSE 'Based on 12 months of recorded consumption' END) ORDER BY rank)
    FROM k WHERE complete OR rank<=10),'[]'::jsonb))
 FROM p,s
$function$;

-- =====================================================================================================================================================
-- D. financial-year close readiness (derived from the observations, the queued jobs and the governed publications; no new storage)
-- =====================================================================================================================================================
CREATE FUNCTION app_private.ind_fy_close_readiness_v1(p_today date DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date)) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $f$
DECLARE
 v_fy date:=app_private.ind_fy_start_v1(p_today);              -- first day of the financial year that contains p_today
 v_close date:=(v_fy-interval '1 month')::date;                 -- March of the year that just closed (closed on 1 April IST)
 v_pfy date:=(v_fy-interval '12 months')::date;
 v_company text:=format('SASV %s-%s',extract(year FROM v_pfy)::int,extract(year FROM v_pfy)::int+1);
 v_acquired boolean; v_exp integer; v_obs integer; v_conf integer; v_active integer; v_err integer; v_next date; v_rost jsonb; v_grp integer;
BEGIN
 -- a financial year is only assessable when its consumption was ever acquired: the older, inaccessible year is a historical gap, not a pending close
 SELECT EXISTS (SELECT 1 FROM public.tally_ind_monthly_consumption m WHERE m.fy_start_date=v_pfy AND m.observation_state='OBSERVED' AND m.company=v_company) INTO v_acquired;
 -- the expected roster is the last governed stock snapshot STRICTLY BEFORE the new year (an April 1 snapshot is the new year's roster) and inside the closing year,
 -- per group (consumables and fuel); later additions belong to the new year, and both groups must exist or the close is not assessable
 WITH snap AS (SELECT CASE WHEN s.source_group='FUEL' THEN 'fuel' ELSE 'consumable' END kind,max(s.as_of_date) d FROM public.tally_ind_stock_snapshot s
               WHERE s.as_of_date<v_fy AND s.as_of_date>=v_pfy GROUP BY 1),
 roster AS (SELECT DISTINCT public.normalise_alias_key(s.tally_item_name) nkey,n.kind
            FROM public.tally_ind_stock_snapshot s JOIN snap n ON n.d=s.as_of_date AND n.kind=CASE WHEN s.source_group='FUEL' THEN 'fuel' ELSE 'consumable' END),
 cm AS MATERIALIZED (   -- the observations of the close month, read once
  SELECT public.normalise_alias_key(m.tally_item_name) nkey,CASE WHEN m.source_group='FUEL' THEN 'fuel' ELSE 'consumable' END kind,m.company,m.out_qty_value
  FROM public.tally_ind_monthly_consumption m WHERE m.month_start_date=v_close AND m.observation_state='OBSERVED'),
 blk AS MATERIALIZED (SELECT DISTINCT e.item_id FROM app_private.v_ind_item_month_evidence e WHERE e.month_start_date=v_close AND e.month_blocked),
 chk AS (
  SELECT r.nkey,r.kind,
   coalesce(bool_or(c.kind=r.kind AND c.company=v_company AND c.out_qty_value IS NOT NULL AND al.inv_stock_item_id IS NOT NULL AND b.item_id IS NULL),false) ok,
   count(c.nkey)>0 any_obs
  FROM roster r
  LEFT JOIN cm c ON c.nkey=r.nkey
  LEFT JOIN public.inv_stock_item_alias al ON al.alias_key=r.nkey AND al.source_system='tally' AND al.source_kind=r.kind AND al.status='mapped'
  LEFT JOIN blk b ON b.item_id=al.inv_stock_item_id
  GROUP BY r.nkey,r.kind)
 SELECT count(*)::integer,count(*) FILTER (WHERE ok)::integer,count(*) FILTER (WHERE any_obs AND NOT ok)::integer,
        (SELECT coalesce(jsonb_object_agg(CASE WHEN s2.kind='fuel' THEN 'fuel' ELSE 'consumables' END,s2.d),'{}') FROM snap s2),(SELECT count(*)::integer FROM snap)
   INTO v_exp,v_obs,v_conf,v_rost,v_grp FROM chk;
 SELECT count(*) FILTER (WHERE j.status IN ('queued','in_progress')),count(*) FILTER (WHERE j.status='error' AND j.created_at>now()-interval '14 days')
   INTO v_active,v_err FROM public.etl_jobs j WHERE j.job_type='PARSE_IND_MONTHLY' AND j.params->>'period_from'=v_close::text;
 v_next:=CASE WHEN extract(month FROM p_today)=3 THEN make_date(extract(year FROM p_today)::int,4,1) ELSE make_date(extract(year FROM p_today)::int+(CASE WHEN extract(month FROM p_today)>3 THEN 1 ELSE 0 END),4,1) END;
 RETURN jsonb_build_object('contract','IND_FY_CLOSE_READINESS_V1','evaluated_on',p_today,'close_month',v_close,'closed_on',v_fy,
   'financial_year_closing',format('%s-%s',extract(year FROM v_pfy)::int,extract(year FROM v_pfy)::int+1),'company_required',v_company,
   'company_reachability','UNVERIFIED','owner_confirmation_required',true,'fy_acquired',v_acquired,'roster_snapshot_dates',v_rost,
   'expected_items',v_exp,'observed_items',v_obs,'missing_items',greatest(v_exp-v_obs,0),'conflict_items',v_conf,
   'active_jobs',v_active,'recent_failed_jobs',v_err,'next_close_month',(v_next-interval '1 month')::date,'next_close_due_on',v_next,
   'reason',CASE WHEN NOT v_acquired THEN 'FY_NOT_ACQUIRED: no governed observation of this financial year under its company name exists (historical gap, not a pending close)'
                 WHEN v_grp<2 THEN 'ROSTER_GROUP_MISSING: a closing-year stock snapshot before the new year is required for both consumables and fuel'
                 WHEN v_exp=0 THEN 'NO_ROSTER_SNAPSHOT' END,
   'state',CASE WHEN NOT v_acquired OR v_exp=0 OR v_grp<2 THEN 'NOT_ASSESSABLE' WHEN v_obs>=v_exp THEN 'READY' ELSE 'FY_CLOSE_PENDING' END);
END $f$;
REVOKE ALL ON FUNCTION app_private.ind_fy_close_readiness_v1(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.ind_fy_close_readiness_v1(date) TO authenticated, service_role;

-- =====================================================================================================================================================
-- C3. on-screen diagnostics (never part of a document): item-level months, evidence conflicts, retired-name re-appearance, FY close
-- =====================================================================================================================================================
CREATE OR REPLACE FUNCTION periodic_private.exception_diagnostics_v1(p_batches boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
 ev jsonb; groups jsonb:='[]'; part jsonb; nav jsonb:='{}'; mod text;
 v_month date:=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')::date;
 v_today date:=(now() AT TIME ZONE 'Asia/Kolkata')::date;
 missing jsonb; stale jsonb; fy jsonb;
BEGIN
 -- navigation is offered only for a module the reader may open
 FOREACH mod IN ARRAY ARRAY['manage-rm-bom','manage-products','manage-stock-items','tally-inv-mapping','production-execution-queue','procurement-execution-console'] LOOP
  IF coalesce(public.app_has_permission('module:'||mod,'view') OR public.app_has_permission('module:'||mod,'edit'),false) THEN
   nav:=nav||jsonb_build_object(mod,mod);
  END IF;
 END LOOP;

 IF p_batches THEN
  ev:=app_private.material_readiness_serving_v1(true);
  IF ev->>'state' IN ('PLANNING_EVIDENCE_ONLY','STALE_DATE') AND jsonb_typeof(ev->'rows')='array' THEN
   WITH r AS (SELECT x FROM jsonb_array_elements(ev->'rows') x),
   d AS (
    SELECT 'MISSING_RECIPE' code,x FROM r WHERE x->>'missing_rm_basis'='true' AND x->>'primary_state' IN ('NOT_INITIATED','WIP','MIXED')
    UNION ALL SELECT 'MISSING_PACKING_ROUTE',x FROM r WHERE x->>'pm_evidence_status'='PACKING_ROUTE_NOT_ESTABLISHED'
    UNION ALL SELECT 'MISSING_PACKING_SKU_OR_REQUIREMENT',x FROM r WHERE x->>'pm_evidence_status' IN ('CURRENT_PACKING_SKU_MASTER_GAP','PM_REQUIREMENT_MASTER_GAP')
    UNION ALL SELECT 'PACKAGED_HOLDING_STOCK_RECONCILIATION',x FROM r WHERE x->>'pm_evidence_status'='PACKAGED_HOLDING_STOCK_RECONCILIATION_REQUIRED'
    UNION ALL SELECT 'ISSUE_RECONCILIATION',x FROM r WHERE x->>'rm_evidence_status'='GROSS_ISSUE_RECONCILIATION_REQUIRED'
   ), g AS (
    SELECT code,count(*) n,jsonb_agg(jsonb_build_object('key',(x->>'product_id')||':'||(x->>'batch_number'),
      'product_id',(x->>'product_id')::bigint,'product_name',p.item,'batch_number',x->>'batch_number','stage',x->>'primary_state')
      ORDER BY (x->>'product_id')::bigint,x->>'batch_number') items
    FROM d LEFT JOIN public.products p ON p.id=(d.x->>'product_id')::bigint GROUP BY code
   )
   SELECT coalesce(jsonb_agg(jsonb_build_object('code',g.code,'kind',m.kind,'title',m.title,'remedy',m.remedy,
      'navigation_module',nav->>m.module,'responsibility',NULL,'item_type','BATCH','item_count',g.n,'items',g.items,
      'assessment',jsonb_build_object('run_id',ev#>'{freshness,run_id}','assessment_date',ev#>'{freshness,assessment_date}',
        'observed_at',ev->'observed_at','state',ev->>'state')) ORDER BY g.code),'[]') INTO part
   FROM g JOIN (VALUES
    ('MISSING_RECIPE','DATA_QUALITY','Batches without mandatory recipe lines','Add or approve the mandatory raw-material lines of the product recipe.','manage-rm-bom'),
    ('MISSING_PACKING_ROUTE','DATA_QUALITY','Batches without a packing route','Set up the packing route for the product.','manage-products'),
    ('MISSING_PACKING_SKU_OR_REQUIREMENT','DATA_QUALITY','Batches with a packing SKU or packing requirement master gap','Complete the active SKU and its packing-material requirement.','manage-products'),
    ('PACKAGED_HOLDING_STOCK_RECONCILIATION','INTEGRITY','Packaged holding stock does not reconcile','Reconcile the packaged holding stock record with the batch packing records.','production-execution-queue'),
    ('ISSUE_RECONCILIATION','INTEGRITY','Material issue records need reconciliation','Reconcile the issued quantities with the batch requirement.','production-execution-queue')
   ) m(code,kind,title,remedy,module) ON m.code=g.code;
   groups:=groups||part;
  ELSE
   groups:=groups||jsonb_build_array(jsonb_build_object('code','MATERIAL_EVIDENCE_UNAVAILABLE','kind','INTEGRITY',
    'title','Batch material evidence is not available','remedy','Refresh the material evidence from the production queue.',
    'navigation_module',nav->>'production-execution-queue','responsibility',NULL,'item_type','SOURCE','item_count',1,
    'items',jsonb_build_array(jsonb_build_object('key','material_readiness','state',ev->>'state'))));
  END IF;

  WITH q AS (SELECT * FROM periodic_private.peq_batches_v1() WHERE rm='review' OR pm='review')
  SELECT CASE WHEN count(*)=0 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('code','QUEUE_EVIDENCE_REVIEW','kind','INTEGRITY',
    'title','Queue batches the production queue cannot assess','remedy','Open the batch in the production queue and complete the records behind the gate under review.',
    'navigation_module',nav->>'production-execution-queue','responsibility',NULL,'item_type','BATCH','item_count',count(*),
    'assessment',jsonb_build_object('month_start',min(q.month_start),'newest_queue_refresh',max(q.refreshed)),
    'items',jsonb_agg(jsonb_build_object('key',q.product_id||':'||q.batch_number,'product_id',q.product_id,'product_name',p.item,
      'batch_number',q.batch_number,'stage',q.primary_state,'rm_review',q.rm='review','pm_review',q.pm='review') ORDER BY q.product_id,q.batch_number))) END INTO part
  FROM q LEFT JOIN public.products p ON p.id=q.product_id;
  groups:=groups||part;

  part:=periodic_private.rm_material_priority(true);
  WITH i AS (SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(part->'items')='array' THEN part->'items' ELSE '[]'::jsonb END) x
             WHERE x->>'cause' LIKE 'STOCK_RECORD_EXCEPTION%' OR x->>'cause' LIKE 'ISSUE%')
  SELECT CASE WHEN count(*)=0 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('code','RM_STOCK_RECORD','kind','INTEGRITY',
    'title','Raw-material stock records that cannot be relied on','remedy','Correct the stock or unit record of the material in Tally or the stock mapping.',
    'navigation_module',nav->>'tally-inv-mapping','responsibility',NULL,'item_type','STOCK_ITEM','item_count',count(*),
    'items',jsonb_agg(jsonb_build_object('key','stock:'||(x->>'rm_stock_item_id'),'stock_item_id',(x->>'rm_stock_item_id')::bigint,
      'name',x->>'name','uom',x->>'uom','cause',x->>'cause','batches',(x->>'batches')::int) ORDER BY x->>'name',x->>'rm_stock_item_id'))) END INTO part
  FROM i;
  groups:=groups||part;
 END IF;

 -- Indirect materials: ingestion completeness first, then item-level records
 SELECT coalesce(jsonb_agg(to_char(g.m,'YYYY-MM') ORDER BY g.m),'[]') INTO missing
 FROM generate_series((v_month-interval '12 months')::timestamp,(v_month-interval '1 month')::timestamp,interval '1 month') g(m)
 WHERE NOT EXISTS(SELECT 1 FROM app_private.ind_history_months_v1(g.m::date,(g.m+interval '1 month')::date));
 IF jsonb_array_length(missing)>0 THEN
  groups:=groups||jsonb_build_array(jsonb_build_object('code','IND_CONSUMPTION_MONTHS_MISSING','kind','INGESTION',
   'title','Indirect-material consumption months not imported','remedy','Export each closed month from Tally and import it after the month has ended.',
   'navigation_module',NULL,'responsibility','Tally sync agent operator','item_type','MONTH','item_count',jsonb_array_length(missing),
   'items',(SELECT jsonb_agg(jsonb_build_object('key','month:'||m,'month',m) ORDER BY m) FROM jsonb_array_elements_text(missing) m)));
 END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('key','source:'||s.src,'source',s.src,'latest_as_of',s.d) ORDER BY s.src),'[]') INTO stale
 FROM (SELECT 'consumables' src,(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group <> 'FUEL') d
       UNION ALL SELECT 'fuel',(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot WHERE source_group = 'FUEL')) s
 WHERE s.d IS NULL OR s.d NOT BETWEEN v_today-1 AND v_today;
 IF jsonb_array_length(stale)>0 THEN
  groups:=groups||jsonb_build_array(jsonb_build_object('code','IND_STOCK_STALE','kind','INGESTION',
   'title','Indirect-material stock is out of date','remedy','Check the Tally stock export on the agent machine and import a current snapshot.',
   'navigation_module',NULL,'responsibility','Tally sync agent operator','item_type','SOURCE','item_count',jsonb_array_length(stale),'items',stale));
 END IF;
 -- the financial-year close: March of the year that just closed
 fy:=app_private.ind_fy_close_readiness_v1(v_today);
 IF fy->>'state'='FY_CLOSE_PENDING' THEN
  groups:=groups||jsonb_build_array(jsonb_build_object('code','IND_FY_CLOSE_PENDING','kind','INGESTION',
   'title','Indirect-material consumption of the closed financial year is not complete',
   'remedy','The owner confirms that the '||(fy->>'company_required')||' company is open and reachable in Tally; then, in a controlled close, enqueue '||to_char((fy->>'close_month')::date,'Mon YYYY')||' with exactly that company name, 1 to 10 items per call. Never enqueue an older financial year blindly.',
   'navigation_module',NULL,'responsibility','Tally sync agent operator','item_type','MONTH','item_count',1,
   'items',jsonb_build_array(jsonb_build_object('key','fy-close:'||to_char((fy->>'close_month')::date,'YYYY-MM'),'month',to_char((fy->>'close_month')::date,'YYYY-MM'),
     'company',fy->>'company_required','missing_items',(fy->>'missing_items')::int,'expected_items',(fy->>'expected_items')::int,
     'conflict_items',(fy->>'conflict_items')::int,'active_jobs',(fy->>'active_jobs')::int,'company_reachability',fy->>'company_reachability'))));
 END IF;
 -- item-level consumption evidence that cannot be used (duplicate or partial names, overlap, unit mismatch)
 SELECT CASE WHEN count(*)=0 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('code','IND_CONSUMPTION_EVIDENCE_CONFLICT','kind','DATA_QUALITY',
   'title','Indirect-material consumption records that cannot be used',
   'remedy','Correct the stock-name mapping or the unit of the item in Tally so that each month has one consistent record.',
   'navigation_module',nav->>'tally-inv-mapping','responsibility',NULL,'item_type','STOCK_ITEM','item_count',count(*),
   'items',jsonb_agg(jsonb_build_object('key','stock:'||c.item_id,'stock_item_id',c.item_id,'name',c.name,'conflicts',c.conflicts) ORDER BY c.name,c.item_id))) END INTO part
 FROM (SELECT e.item_id,s.name,jsonb_agg(jsonb_build_object('month',to_char(e.month_start_date,'YYYY-MM'),'review',e.review,'source_names',to_jsonb(e.names)) ORDER BY e.month_start_date) conflicts
       FROM app_private.v_ind_item_month_evidence e JOIN public.inv_stock_item s ON s.id=e.item_id
       WHERE e.review IS NOT NULL AND e.month_start_date>=(v_month-interval '12 months')::date AND e.month_start_date<v_month GROUP BY e.item_id,s.name) c;
 groups:=groups||part;
 -- a retired Tally name that appears again in the latest stock source
 SELECT CASE WHEN count(*)=0 THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('code','IND_RETIRED_NAME_REAPPEARED','kind','INTEGRITY',
   'title','A retired Tally stock name appears in the current stock source',
   'remedy','Rename or remove the stock item in Tally, or reactivate the alias with an explicit approval; the item is withheld until then.',
   'navigation_module',nav->>'tally-inv-mapping','responsibility',NULL,'item_type','STOCK_ITEM','item_count',count(DISTINCT c.item_id),
   'items',jsonb_agg(jsonb_build_object('key','stock:'||c.item_id||':'||c.alias_id,'stock_item_id',c.item_id,'name',c.name,'source_name',c.source_name,'qty',c.qty) ORDER BY c.name,c.alias_id))) END INTO part
 FROM (SELECT a.inv_stock_item_id item_id,i.name,a.id alias_id,a.tally_item_name source_name,s.qty_value qty
       FROM public.tally_ind_stock_snapshot s
       JOIN public.inv_stock_item_alias a ON a.alias_key=public.normalise_alias_key(s.tally_item_name) AND a.source_system='tally' AND a.status='mapped' AND NOT a.is_current_stock_alias
       JOIN public.inv_stock_item i ON i.id=a.inv_stock_item_id
       JOIN (SELECT (z.source_group='FUEL') is_fuel,max(z.as_of_date) d FROM public.tally_ind_stock_snapshot z GROUP BY 1) lt ON lt.is_fuel=(s.source_group='FUEL') AND lt.d=s.as_of_date
       WHERE (s.qty_value IS NULL OR s.qty_value<>0)) c;
 groups:=groups||part;
 WITH r AS (SELECT x FROM app_private.ind_requirement_core_v1(v_month,v_month,'hybrid',true) x
            WHERE x->>'gate' IN ('STOCK_MAPPING_REVIEW','NEGATIVE_STOCK_REVIEW','UOM_REVIEW','MOQ_POLICY_REVIEW','IND_DEMAND_SOURCE_REVIEW')),
 obs AS MATERIALIZED (SELECT o.item_id,array_agg(o.month_start) ms FROM app_private.ind_history_months_v1((v_month-interval '12 months')::date,v_month) o GROUP BY 1),
 g AS (SELECT x->>'gate' code,count(*) n,jsonb_agg(jsonb_build_object('key','stock:'||(x->>'stock_item_id'),'stock_item_id',(x->>'stock_item_id')::bigint,
        'name',x->>'stock_item_name','uom',x->>'uom_code','history_observed_months',(x->>'history_observed_months')::int,'stock_as_of',x->>'stock_as_of',
        'forecast_state',x->>'forecast_state','history_basis_months',(x->>'history_basis_months')::int,
        'missing_months',(SELECT coalesce(jsonb_agg(to_char(gm.m,'YYYY-MM') ORDER BY gm.m),'[]')
            FROM generate_series((v_month-interval '12 months')::timestamp,(v_month-interval '1 month')::timestamp,interval '1 month') gm(m)
            WHERE NOT (gm.m::date=ANY(coalesce(o.ms,'{}'::date[])))))
        ORDER BY x->>'stock_item_name',(x->>'stock_item_id')::bigint) items FROM r LEFT JOIN obs o ON o.item_id=(x->>'stock_item_id')::bigint GROUP BY 1)
 SELECT coalesce(jsonb_agg(jsonb_build_object('code','IND_'||g.code,'kind',m.kind,'title',m.title,'remedy',m.remedy,
    'navigation_module',nav->>m.module,'responsibility',NULL,'item_type','STOCK_ITEM','item_count',g.n,'items',g.items) ORDER BY g.code),'[]') INTO part
 FROM g JOIN (VALUES
  ('STOCK_MAPPING_REVIEW','DATA_QUALITY','Indirect materials without exactly one mapped stock source','Map the Tally stock item to one inventory item.','tally-inv-mapping'),
  ('NEGATIVE_STOCK_REVIEW','INTEGRITY','Indirect materials with negative book stock','Correct the stock record in Tally.','tally-inv-mapping'),
  ('UOM_REVIEW','DATA_QUALITY','Indirect materials with a missing or mismatched unit','Set the item unit and make the plan use the same unit.','manage-stock-items'),
  ('MOQ_POLICY_REVIEW','DATA_QUALITY','Indirect materials with an invalid minimum order quantity','Correct the minimum order quantity policy.','procurement-execution-console'),
  ('IND_DEMAND_SOURCE_REVIEW','DATA_QUALITY','Indirect materials without a complete plan or consumption history','Enter the monthly plan, or complete the consumption import.','procurement-execution-console')
 ) m(code,kind,title,remedy,module) ON m.code=g.code;
 groups:=groups||part;

 RETURN jsonb_build_object('contract','EI_EXCEPTION_DIAGNOSTICS_V1','audience','ON_SCREEN_ONLY','include_in_documents',false,
  'batch_evidence_included',p_batches,'observed_at',statement_timestamp(),'group_count',jsonb_array_length(groups),'groups',groups);
END $function$;

-- =====================================================================================================================================================
-- post-conditions: nothing outside this change moved
-- =====================================================================================================================================================
DO $post$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM _ind_final_pre WHERE k='view' LOOP
  IF (SELECT pg_get_userbyid(c.relowner)||'|'||coalesce(c.relacl::text,'')||'|'||coalesce(c.reloptions::text,'') FROM pg_class c WHERE c.oid=r.n::regclass)<>r.v THEN
   RAISE EXCEPTION 'IND_FINAL_641_POST: owner, ACL or options of % changed',r.n; END IF;
 END LOOP;
 FOR r IN SELECT * FROM _ind_final_pre WHERE k='fn' LOOP
  IF (SELECT pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,'')||'|'||p.prosecdef||'|'||coalesce(p.proconfig::text,'')||'|'||p.provolatile::text FROM pg_proc p WHERE p.oid=r.n::regprocedure)<>r.v THEN
   RAISE EXCEPTION 'IND_FINAL_641_POST: owner, ACL, security mode, configuration or volatility of % changed',r.n; END IF;
 END LOOP;
 IF md5(pg_get_functiondef('public.proc_pec_s5_unified_plan(date,date,integer,text,text,boolean)'::regprocedure))<>'16eee2702ba4eb246e5284d58bad7ef8' THEN RAISE EXCEPTION 'IND_FINAL_641_POST: the PEC planner changed'; END IF;
 IF md5(pg_get_functiondef('public.enqueue_ind_monthly_jobs(date,date,text,text[],integer,boolean,boolean)'::regprocedure))<>'f6e182185c7e0352b55355637cff2001' THEN RAISE EXCEPTION 'IND_FINAL_641_POST: the enqueuer changed'; END IF;
 IF md5(pg_get_viewdef('public.v_item_consumption_monthly_by_item'::regclass,true))<>(SELECT v FROM _ind_final_pre WHERE k='viewdef') THEN RAISE EXCEPTION 'IND_FINAL_641_POST: the monthly consumption view changed'; END IF;
 IF (SELECT count(*) FROM public.inv_stock_item_alias)-(SELECT v::int FROM _ind_final_pre WHERE k='aliascount') NOT IN (0,1) THEN
  RAISE EXCEPTION 'IND_FINAL_641_POST: unexpected alias row count'; END IF;
 IF (SELECT count(*) FROM public.inv_stock_item_alias WHERE NOT is_current_stock_alias)<>8 THEN RAISE EXCEPTION 'IND_FINAL_641_POST: exactly 8 retired aliases expected'; END IF;
END $post$;
DROP TABLE _ind_final_pre;
