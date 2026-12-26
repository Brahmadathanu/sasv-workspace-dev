\set ON_ERROR_STOP on
-- R3 part 1 acceptance (#641): content-aware material-readiness fingerprint, refresh progress, bounded event history, honest manual request.
-- Disposable local database only.  The fixture reproduces the production SHAPE (snapshot tables with run metadata and several as_of dates, a materialised
-- latest-transfer view, master tables, a view chain feeding the evidence view); the PRODUCTION definitions of the five replaced functions are loaded and
-- their md5 must equal the pins the migration enforces, so a transcription or version drift fails here before it can fail in production.
DO $r$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
END $r$;
CREATE SCHEMA IF NOT EXISTS app_private; CREATE SCHEMA IF NOT EXISTS periodic_private; CREATE SCHEMA IF NOT EXISTS auth; CREATE SCHEMA IF NOT EXISTS cron;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE TABLE public.test_perms(perm text, lvl text);
CREATE FUNCTION public.app_has_permission(p text, l text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.test_perms WHERE perm=p AND lvl=l) $$;
CREATE TABLE cron.job_run_details(runid bigserial,jobid bigint,status text,start_time timestamptz,end_time timestamptz);
CREATE FUNCTION app_private.periodic_operational_health() RETURNS jsonb LANGUAGE sql STABLE AS
 $$ SELECT jsonb_build_object('tick_ok',coalesce(current_setting('test.health',true),'ok')='ok','refresh_result_ok',true) $$;
-- production-shaped control and result tables
CREATE TABLE app_private.material_readiness_control(singleton boolean PRIMARY KEY DEFAULT true,contract text NOT NULL DEFAULT 'MATERIAL_READINESS_SERVING_V1',
 run_id bigint NOT NULL DEFAULT 0,last_attempt_at timestamptz,last_attempt_outcome text,last_attempt_reason text,last_error text,last_duration_ms integer,
 consecutive_failures integer NOT NULL DEFAULT 0,last_success_at timestamptz,last_success_reason text,last_success_duration_ms integer,calculated_at timestamptz,
 assessment_date date,rm_book_as_of date,pm_book_as_of date,active_batches integer,evidence_rows integer,reconciled boolean,source_fingerprint jsonb,
 source_changed_at timestamptz,source_changed_fingerprint jsonb,upstream jsonb,refresh_requested_at timestamptz,refresh_requested_by uuid,refresh_request_reason text);
INSERT INTO app_private.material_readiness_control(singleton) VALUES(true);
CREATE TABLE app_private.material_readiness_current(product_id int,batch_number text,primary_state text,rm_planning_status text,pm_planning_status text,
 rm_evidence_status text,pm_evidence_status text,mandatory_bom_lines int,recorded_bom_outstanding_lines int,rm_issue_review_lines int,outstanding_book_deficit_lines int,
 unresolved_outstanding_lines int,pm_mandatory_lines int,pm_book_evidence_gaps int,pm_gross_book_deficit_lines int,pm_gross_population_contention_lines int,
 pm_approx_groups int,pm_issue_unit_gaps int,intermediate_storage boolean,packing_observed boolean,rm_book_as_of date,pm_book_as_of date,
 confirmed_physical_shortage boolean,confirmed_work_stoppage boolean,run_id bigint);
-- source tables (metadata columns as in production)
CREATE TABLE public.fx_batch(product_id int,batch_number text,primary_state text);
CREATE TABLE public.tally_rm_stock_snapshot(id bigserial PRIMARY KEY,as_of_date date,item_id int,qty numeric,inserted_at timestamptz DEFAULT now(),source_key text);
CREATE TABLE public.tally_plm_stock_snapshot(id bigserial PRIMARY KEY,as_of_date date,item_id int,qty numeric,inserted_at timestamptz DEFAULT now(),source_key text);
CREATE TABLE public.tally_ind_stock_snapshot(id bigserial PRIMARY KEY,as_of_date date,item_id int,qty numeric,inserted_at timestamptz DEFAULT now(),source_key text,
 run_id bigint,source_hash text,legacy_origin text,legacy_id text);
CREATE TABLE public.sku_stock_snapshot(as_of_date date,sku_id int,qty numeric);
CREATE TABLE public.tally_rm_pm_issues_snapshot(id bigserial PRIMARY KEY,item_id int,batch text,qty numeric,inserted_at timestamptz DEFAULT now(),source_key text);
CREATE TABLE public.tally_fg_transfer_snapshot(id bigserial PRIMARY KEY,as_of_date date,batch text,qty numeric,inserted_at timestamptz DEFAULT now(),source_key text);
CREATE MATERIALIZED VIEW app_private.mv_tally_fg_transfer_snapshot_latest AS SELECT id,as_of_date,batch,qty,inserted_at,source_key FROM public.tally_fg_transfer_snapshot
 WHERE as_of_date=(SELECT max(as_of_date) FROM public.tally_fg_transfer_snapshot);
CREATE TABLE public.rm_bom_line(id serial PRIMARY KEY,product_id int,item_id int,qty numeric);
CREATE TABLE public.inv_stock_item(id int PRIMARY KEY,code text,name text);
CREATE TABLE public.user_permissions_canonical(u int);
-- views feeding the assessment (the real chain is deeper; two levels are enough to exercise the recursive catalogue)
CREATE VIEW public.v_batch_canonical_in_process_keyed AS SELECT product_id,batch_number,primary_state FROM public.fx_batch;
CREATE VIEW public.v_stock_current_by_item AS
 SELECT 'RM'::text source_kind,i.id inv_stock_item_id,i.code,s.qty qty_value,1::numeric avg_rate_value FROM public.inv_stock_item i
  JOIN public.tally_rm_stock_snapshot s ON s.item_id=i.id AND s.as_of_date=(SELECT max(as_of_date) FROM public.tally_rm_stock_snapshot)
 UNION ALL SELECT 'PM',i.id,i.code,s.qty,1 FROM public.inv_stock_item i
  JOIN public.tally_plm_stock_snapshot s ON s.item_id=i.id AND s.as_of_date=(SELECT max(as_of_date) FROM public.tally_plm_stock_snapshot)
 UNION ALL SELECT 'IND',i.id,i.code,s.qty,1 FROM public.inv_stock_item i
  JOIN public.tally_ind_stock_snapshot s ON s.item_id=i.id AND s.as_of_date=(SELECT max(as_of_date) FROM public.tally_ind_stock_snapshot);
CREATE VIEW public.v_sku_stock_current AS SELECT sku_id,qty FROM public.sku_stock_snapshot
 WHERE as_of_date=(SELECT max(as_of_date) FROM public.sku_stock_snapshot WHERE as_of_date<=current_date);
CREATE FUNCTION public.fx_status_text(s text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'OK'||s $$;
CREATE VIEW public.v_stock_current_by_item2 AS SELECT as_of_date FROM public.tally_rm_stock_snapshot;
CREATE VIEW periodic_private.v_independent_stage_material_evidence AS
 SELECT b.product_id,b.batch_number,b.primary_state,public.fx_status_text('R') rm_planning_status,'OK'::text pm_planning_status,'E'::text rm_evidence_status,'E'::text pm_evidence_status,
  (SELECT count(*)::int FROM public.rm_bom_line l WHERE l.product_id=b.product_id) mandatory_bom_lines,0 recorded_bom_outstanding_lines,0 rm_issue_review_lines,
  (SELECT count(*)::int FROM public.tally_rm_pm_issues_snapshot i WHERE i.batch=b.batch_number) outstanding_book_deficit_lines,0 unresolved_outstanding_lines,0 pm_mandatory_lines,0 pm_book_evidence_gaps,
  0 pm_gross_book_deficit_lines,0 pm_gross_population_contention_lines,0 pm_approx_groups,0 pm_issue_unit_gaps,false intermediate_storage,
  (SELECT count(*)>0 FROM app_private.mv_tally_fg_transfer_snapshot_latest m WHERE m.batch=b.batch_number) packing_observed,
  (SELECT max(as_of_date) FROM public.v_stock_current_by_item2) rm_book_as_of,(SELECT max(as_of_date) FROM public.tally_plm_stock_snapshot) pm_book_as_of,
  NULL::boolean confirmed_physical_shortage,NULL::boolean confirmed_work_stoppage
 FROM public.v_batch_canonical_in_process_keyed b
 WHERE EXISTS(SELECT 1 FROM public.v_stock_current_by_item) OR EXISTS(SELECT 1 FROM public.v_sku_stock_current) OR true;

-- seed: two stock dates, 3 batches, 40 items
INSERT INTO public.inv_stock_item SELECT g,'C'||g,'Item '||g FROM generate_series(1,40) g;
INSERT INTO public.fx_batch VALUES(1,'B1','WIP'),(1,'B2','FG_BULK'),(2,'B3','WIP');
INSERT INTO public.tally_rm_stock_snapshot(as_of_date,item_id,qty,source_key) SELECT d,g,g*10+extract(day FROM d),'k'||d||g FROM generate_series(1,40) g,unnest(ARRAY[current_date-1,current_date]) d;
INSERT INTO public.tally_plm_stock_snapshot(as_of_date,item_id,qty,source_key) SELECT d,g,g*3,'k'||d||g FROM generate_series(1,40) g,unnest(ARRAY[current_date-1,current_date]) d;
INSERT INTO public.tally_ind_stock_snapshot(as_of_date,item_id,qty,source_key,run_id,source_hash,legacy_origin,legacy_id) SELECT current_date,g,g,'k'||g,1,'h','o','l' FROM generate_series(1,40) g;
INSERT INTO public.sku_stock_snapshot SELECT d,g,g FROM generate_series(1,10) g,unnest(ARRAY[current_date-1,current_date]) d;
INSERT INTO public.tally_rm_pm_issues_snapshot(item_id,batch,qty,source_key) VALUES(1,'B1',5,'a'),(2,'B1',6,'b'),(3,'B3',7,'c');
INSERT INTO public.tally_fg_transfer_snapshot(as_of_date,batch,qty,source_key) VALUES(current_date,'B2',50,'a'),(current_date-1,'B2',40,'z');
INSERT INTO public.rm_bom_line(product_id,item_id,qty) VALUES(1,1,1),(1,2,1),(2,3,1);
REFRESH MATERIALIZED VIEW app_private.mv_tally_fg_transfer_snapshot_latest;
-- production pre-image
\ir r3-readiness-preimage.sql
DO $pin$ DECLARE r record; BEGIN
 FOR r IN SELECT * FROM (VALUES('app_private.material_readiness_source_fingerprint()','6dff5743872c1dfb6dcf5aaab946f035'),('app_private.material_readiness_tick(boolean)','585c5e9d72d21109e3ca30baa9f139a9'),
  ('app_private.refresh_material_readiness_current(text)','5447bda630edf92bb7c53cceee31ec65'),('app_private.material_readiness_status_v1()','9e612ea1e20752b56b08e5fd577d951f'),
  ('public.ei_material_readiness_request_refresh_v1(text)','d99ce8bac821a5d2b46c8f525c31d775'),('app_private.material_readiness_dependency_catalog()','e01ee52db2f5f18e507966425747f106'),
  ('app_private.material_readiness_dependency_revision()','7e6b57b8f27d7dda4af2f5308231d738')) v(s,m) LOOP
  ASSERT md5(pg_get_functiondef(r.s::regprocedure))=r.m, format('fixture pre-image %s is not the production definition (%s)',r.s,md5(pg_get_functiondef(r.s::regprocedure)));
 END LOOP;
 RAISE NOTICE 'OK PRE-IMAGE-PINS (all seven production definitions reproduce byte-for-byte)';
END $pin$;
GRANT SELECT ON public.test_perms TO authenticated; GRANT USAGE ON SCHEMA auth,app_private TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
-- pre-migration: the old fingerprint at its production shape, one successful old-style assessment
SELECT app_private.refresh_material_readiness_current('OLD_BASELINE');
UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '2 hours',last_success_at=now()-interval '2 hours',calculated_at=now()-interval '2 hours';
-- ---- apply the migration under test ------------------------------------------------------------------------------------------------------------------------
BEGIN;
\ir ../../supabase/migrations/20261225100000_material_readiness_content_aware_641.sql
COMMIT;
-- idempotent re-apply
BEGIN;
\ir ../../supabase/migrations/20261225100000_material_readiness_content_aware_641.sql
COMMIT;

DO $t$
DECLARE r jsonb; st jsonb; n0 int; n1 int; fp0 jsonb; ctl app_private.material_readiness_control; t0 timestamptz; i int; d jsonb;
BEGIN
 -- A. first tick after deployment: exactly one baseline refresh, content-aware fingerprint stored
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='SUCCESS', r::text;
 SELECT * INTO ctl FROM app_private.material_readiness_control;
 ASSERT ctl.last_attempt_reason='FINGERPRINT_V2_BASELINE' AND ctl.source_fingerprint->>'version'='2' AND ctl.dependency_set IS NOT NULL, 'baseline';
 ASSERT jsonb_array_length(ctl.dependency_set->'tables')>=9, 'dependency tables '||jsonb_array_length(ctl.dependency_set->'tables');
 ASSERT NOT (ctl.dependency_set::text LIKE '%user_permissions_canonical%'), 'permission table excluded';
 ASSERT (ctl.source_fingerprint->'snapshots') ? 'public.tally_rm_stock_snapshot' AND (ctl.source_fingerprint->'snapshots') ? 'app_private.mv_tally_fg_transfer_snapshot_latest', 'slice digests present';
 ASSERT NOT ((ctl.source_fingerprint->'snapshots') ? 'public.tally_fg_transfer_snapshot'), 'base FG table not digested (the MV is what the views read)';
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', 'second tick '||r::text;
 RAISE NOTICE 'OK A baseline once, then no change';

 -- B. identical content rewritten (ETL delete/reinsert, new ids, new inserted_at, re-imported metadata): no invalidation, no counter sensitivity
 FOR i IN 1..3 LOOP
  DELETE FROM public.tally_rm_stock_snapshot WHERE as_of_date=current_date;
  INSERT INTO public.tally_rm_stock_snapshot(as_of_date,item_id,qty,source_key) SELECT current_date,g,g*10+extract(day FROM current_date),'new'||i||g FROM generate_series(1,40) g;
  DELETE FROM public.tally_ind_stock_snapshot;
  INSERT INTO public.tally_ind_stock_snapshot(as_of_date,item_id,qty,source_key,run_id,source_hash,legacy_origin,legacy_id) SELECT current_date,g,g,'n'||g||i,100+i,'h'||i,'o2','l2' FROM generate_series(1,40) g;
  DELETE FROM public.tally_rm_pm_issues_snapshot; INSERT INTO public.tally_rm_pm_issues_snapshot(item_id,batch,qty,source_key) VALUES(3,'B3',7,'c'||i),(1,'B1',5,'a'||i),(2,'B1',6,'b'||i);
  DELETE FROM public.tally_fg_transfer_snapshot; INSERT INTO public.tally_fg_transfer_snapshot(as_of_date,batch,qty,source_key) VALUES(current_date,'B2',50,'a'||i),(current_date-1,'B2',40,'z'||i);
  REFRESH MATERIALIZED VIEW app_private.mv_tally_fg_transfer_snapshot_latest;
  UPDATE public.inv_stock_item SET name=name; UPDATE public.rm_bom_line SET qty=qty;
  r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', 'identical rewrite '||i||' '||r::text;
 END LOOP;
 -- the old fingerprint WOULD have changed (counter-based): prove the problem existed
 ASSERT app_private.material_readiness_dependency_revision() IS DISTINCT FROM (SELECT source_fingerprint->>'dependencies' FROM app_private.material_readiness_control), 'old counters differ (the defect this removes)';
 -- non-latest history and unrelated future-dated data do not invalidate
 INSERT INTO public.tally_rm_stock_snapshot(as_of_date,item_id,qty,source_key) VALUES(current_date-30,1,999,'old');
 UPDATE public.tally_rm_stock_snapshot SET qty=qty+1 WHERE as_of_date=current_date-1;
 INSERT INTO public.sku_stock_snapshot VALUES(current_date+5,1,99);
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', 'history/future '||r::text;
 RAISE NOTICE 'OK B identical content and historical data never invalidate';

 -- C. stuck / failed / running ETL job records are irrelevant to readiness
 INSERT INTO cron.job_run_details(jobid,status,start_time) VALUES(900,'running',now()-interval '20 hours'),(901,'failed',now()-interval '3 hours'),(902,'starting',now()-interval '2 days');
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', 'stuck etl '||r::text;
 RAISE NOTICE 'OK C stuck or failed ETL job history cannot block or trigger assessment';
END $t$;

-- D. each meaningful class of change is detected, attributed, throttled by the 600 s window and refreshed when eligible
DO $t$
DECLARE r jsonb; ctl app_private.material_readiness_control; c record; chg text[];
BEGIN
 FOR c IN SELECT * FROM (VALUES
  ('stock quantity (latest RM slice)',$q$UPDATE public.tally_rm_stock_snapshot SET qty=qty+5 WHERE as_of_date=current_date AND item_id=7$q$,'snapshots.public.tally_rm_stock_snapshot'),
  ('new stock date (latest slice moves)',$q$INSERT INTO public.tally_plm_stock_snapshot(as_of_date,item_id,qty,source_key) SELECT current_date+1,g,g,'nd'||g FROM generate_series(1,40) g$q$,'snapshots.public.tally_plm_stock_snapshot'),
  ('IND stock quantity',$q$UPDATE public.tally_ind_stock_snapshot SET qty=qty+1 WHERE item_id=3$q$,'snapshots.public.tally_ind_stock_snapshot'),
  ('SKU stock quantity',$q$UPDATE public.sku_stock_snapshot SET qty=qty+1 WHERE as_of_date=current_date AND sku_id=2$q$,'snapshots.public.sku_stock_snapshot'),
  ('issue quantity (whole table)',$q$UPDATE public.tally_rm_pm_issues_snapshot SET qty=qty+1 WHERE item_id=2$q$,'snapshots.public.tally_rm_pm_issues_snapshot'),
  ('FG transfer content (MV)',$q$UPDATE public.tally_fg_transfer_snapshot SET qty=qty+1 WHERE as_of_date=current_date; REFRESH MATERIALIZED VIEW app_private.mv_tally_fg_transfer_snapshot_latest$q$,'snapshots.app_private.mv_tally_fg_transfer_snapshot_latest'),
  ('production stage (pipeline)',$q$UPDATE public.fx_batch SET primary_state='BOTTLED' WHERE batch_number='B3'$q$,'pipeline'),
  ('mapping / requirement (BOM line)',$q$UPDATE public.rm_bom_line SET qty=qty+1 WHERE id=1$q$,'master'),
  ('new mapping row',$q$INSERT INTO public.rm_bom_line(product_id,item_id,qty) VALUES(2,9,1)$q$,'master'),
  ('definition (function body)',$q$CREATE OR REPLACE FUNCTION public.fx_status_text(s text) RETURNS text LANGUAGE sql IMMUTABLE AS 'SELECT ''OK2''||s'$q$,'definitions'),
  ('definition (view)',$q$CREATE OR REPLACE VIEW public.v_sku_stock_current AS SELECT sku_id,qty+0 qty FROM public.sku_stock_snapshot WHERE as_of_date=(SELECT max(as_of_date) FROM public.sku_stock_snapshot WHERE as_of_date<=current_date)$q$,'definitions')
 ) v(label,sql,expect) LOOP
  EXECUTE c.sql;
  UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '2 minutes'; -- inside the 600 s window
  r:=app_private.material_readiness_tick(true);
  ASSERT r->>'outcome'='SOURCE_CHANGED_THROTTLED', c.label||' not throttled: '||r::text;
  SELECT * INTO ctl FROM app_private.material_readiness_control;
  ASSERT ctl.source_changed_at IS NOT NULL AND ctl.source_changed_detail->'changed_inputs' ? c.expect, c.label||' attributed to '||c.expect||' got '||(ctl.source_changed_detail)::text;
  ASSERT app_private.material_readiness_status_v1()->>'freshness_state'='STALE_SOURCE_CHANGED', c.label||' state';
  ASSERT app_private.material_readiness_status_v1()->>'refresh_phase'='WAITING_FOR_ELIGIBILITY' AND (app_private.material_readiness_status_v1()->>'next_eligible_attempt_at')::timestamptz>now(), c.label||' next eligible';
  UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '11 minutes'; -- outside the window
  r:=app_private.material_readiness_tick(true);
  ASSERT r->>'outcome'='SUCCESS', c.label||' not refreshed: '||r::text;
  ASSERT app_private.material_readiness_status_v1()->>'freshness_state'='CURRENT', c.label||' not current after refresh';
  r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', c.label||' still changing '||r::text;
  RAISE NOTICE 'OK D % -> %',c.label,c.expect;
  COMMIT; -- the refresh holds a transaction-scoped advisory lock: one transaction per case, as in production (one tick per transaction)
 END LOOP;
END $t$;

DO $t$
DECLARE r jsonb; st jsonb; n int; before_n int; ctl app_private.material_readiness_control; pre jsonb;
BEGIN
 -- E. event history: meaningful transitions only, never per tick, bounded retention
 SELECT count(*) INTO before_n FROM app_private.material_readiness_event;
 FOR n IN 1..60 LOOP PERFORM app_private.material_readiness_tick(true); PERFORM app_private.material_readiness_tick(false); END LOOP;
 ASSERT (SELECT count(*) FROM app_private.material_readiness_event)=before_n, 'idle ticks wrote events';
 ASSERT (SELECT count(*) FROM app_private.material_readiness_event WHERE event='SOURCE_CHANGED_DETECTED')=11 AND (SELECT count(*) FROM app_private.material_readiness_event WHERE event='REFRESH' AND outcome='SUCCESS')>=12, 'event counts';
 INSERT INTO app_private.material_readiness_event(at,event,reason) VALUES(now()-interval '100 days','REFRESH','OLD'),(now()-interval '91 days','REFRESH','OLD2'),(now()-interval '89 days','REFRESH','KEEP');
 PERFORM app_private.material_readiness_tick(true);
 ASSERT (SELECT count(*) FROM app_private.material_readiness_event WHERE reason IN ('OLD','OLD2'))=0 AND (SELECT count(*) FROM app_private.material_readiness_event WHERE reason='KEEP')=1, 'retention window';
 RAISE NOTICE 'OK E events only on meaningful transitions; 90-day retention (% rows kept)',(SELECT count(*) FROM app_private.material_readiness_event);

 -- F. progress probe: an advisory lock holder is reported as a running refresh, with its start time
 st:=app_private.material_readiness_status_v1(); ASSERT (st->>'refresh_in_progress')='false' AND st->>'refresh_phase'='IDLE' AND st->>'refresh_running_since' IS NULL, 'idle '||st::text;
 PERFORM pg_advisory_xact_lock(hashtext('ei_material_readiness_refresh'));
 st:=app_private.material_readiness_status_v1();
 ASSERT (st->>'refresh_in_progress')='true' AND st->>'refresh_phase'='RUNNING' AND st->>'refresh_running_since' IS NOT NULL, 'running '||st::text;
 RAISE NOTICE 'OK F refresh progress is authoritative (RUNNING with since)';
END $t$;

-- G. manual request: permission, honest state, rate limit, concurrency
DO $t$
DECLARE r jsonb; st jsonb; ok boolean;
BEGIN
 SET LOCAL ROLE authenticated; PERFORM set_config('test.uid','11111111-1111-1111-1111-111111111111',true);
 ok:=false; BEGIN PERFORM public.ei_material_readiness_request_refresh_v1('x'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; ASSERT ok,'unauthorised';
 RESET ROLE;
 INSERT INTO public.test_perms VALUES('module:production-execution-queue','view'); SET LOCAL ROLE authenticated;
 ok:=false; BEGIN PERFORM public.ei_material_readiness_request_refresh_v1('x'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END; ASSERT ok,'view-only is not enough';
 RESET ROLE; INSERT INTO public.test_perms VALUES('module:mrp-material-board','edit'); SET LOCAL ROLE authenticated;
 RESET ROLE;
END $t$;
DO $t$
DECLARE r jsonb; ctl app_private.material_readiness_control;
BEGIN
 PERFORM set_config('test.uid','11111111-1111-1111-1111-111111111111',true);
 SET LOCAL ROLE authenticated;
 -- current and fresh: nothing to do
 r:=public.ei_material_readiness_request_refresh_v1('r'); ASSERT r->>'request_state'='ALREADY_CURRENT', r::text;
 RESET ROLE;
 -- make evidence stale (meaningful change) but inside the manual interval
 UPDATE public.rm_bom_line SET qty=qty+1 WHERE id=1; UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '2 minutes';
 PERFORM app_private.material_readiness_tick(true);
 SET LOCAL ROLE authenticated;
 r:=public.ei_material_readiness_request_refresh_v1('r'); ASSERT r->>'request_state'='TOO_SOON' AND r->>'request_next_eligible_at' IS NOT NULL, r::text;
 RESET ROLE; UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '6 minutes';
 SET LOCAL ROLE authenticated;
 r:=public.ei_material_readiness_request_refresh_v1('please'); ASSERT r->>'request_state'='QUEUED_FOR_NEXT_MINUTE_TICK' AND r->>'refresh_phase'='QUEUED', r::text;
 r:=public.ei_material_readiness_request_refresh_v1('again'); ASSERT r->>'request_state'='ALREADY_QUEUED', r::text;
 RESET ROLE;
 SELECT * INTO ctl FROM app_private.material_readiness_control; ASSERT ctl.refresh_request_reason='please' AND ctl.refresh_requested_by='11111111-1111-1111-1111-111111111111', 'request recorded once';
 r:=app_private.material_readiness_tick(false); ASSERT r->>'outcome'='SUCCESS' AND (SELECT last_attempt_reason FROM app_private.material_readiness_control)='MANUAL_REQUEST', r::text;
 ASSERT (SELECT count(*) FROM app_private.material_readiness_event WHERE event='MANUAL_REQUEST')=1, 'one manual event';
 RAISE NOTICE 'OK G manual request is permission-gated, honest and rate-limited';
END $t$;

-- H. failed refresh preserves the last assessment, reports the failure, retries after 15 minutes
DO $t$
DECLARE r jsonb; rows_before int; st jsonb;
BEGIN
 SELECT count(*) INTO rows_before FROM app_private.material_readiness_current;
 UPDATE public.rm_bom_line SET qty=qty+1 WHERE id=2; UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '11 minutes';
 ALTER TABLE public.fx_batch ADD COLUMN IF NOT EXISTS z int; INSERT INTO public.fx_batch VALUES(9,NULL,'WIP');  -- evidence with a NULL batch fails reconciliation
 SELECT count(*) INTO rows_before FROM app_private.material_readiness_current;
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='FAILED', r::text;
 ASSERT (SELECT count(*) FROM app_private.material_readiness_current)=rows_before, 'previous assessment preserved';
 st:=app_private.material_readiness_status_v1(); ASSERT st->>'freshness_state'='STALE_REFRESH_FAILED' AND (st->>'consecutive_failures')::int=1 AND st->>'next_eligible_attempt_at' IS NOT NULL, st::text;
 ASSERT (SELECT count(*) FROM app_private.material_readiness_event WHERE event='REFRESH' AND outcome='FAILED')=1, 'failure event';
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '16 minutes';
 r:=app_private.material_readiness_tick(false); ASSERT r->>'outcome'='FAILED', 'retry still failing';
 DELETE FROM public.fx_batch WHERE batch_number IS NULL;
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '16 minutes';
 r:=app_private.material_readiness_tick(false); ASSERT r->>'outcome'='SUCCESS', r::text;
 ASSERT app_private.material_readiness_status_v1()->>'freshness_state'='CURRENT', 'recovered';
 RAISE NOTICE 'OK H failed refresh preserves evidence, reports, retries and recovers';
END $t$;

-- I. an undeclared large table falls back to counters (never ignored)
DO $t$
DECLARE h text; oid_ oid;
BEGIN
 oid_:='public.rm_bom_line'::regclass; UPDATE pg_class SET reltuples=300000 WHERE oid=oid_;
 h:=app_private.material_readiness_table_digest_v2(oid_,'public.rm_bom_line'); ASSERT h LIKE 'COUNTERS:%', h;
 UPDATE pg_class SET reltuples=9 WHERE oid=oid_;
 h:=app_private.material_readiness_table_digest_v2(oid_,'public.rm_bom_line'); ASSERT h ~ '^[0-9a-f]{32}$', h;
 RAISE NOTICE 'OK I large undeclared tables fall back to counters';
END $t$;
-- I2. a NEW dependency (a definition now reading a new table) is picked up by the refresh that the definition change triggers, and then watched; a dependency that
--     no longer exists is a detected change, never an error that stops the check
DO $t$
DECLARE r jsonb; v text; ctl app_private.material_readiness_control;
BEGIN
 UPDATE app_private.material_readiness_control SET refresh_requested_at=NULL;
 CREATE TABLE public.fx_new_dep(id int, v int); INSERT INTO public.fx_new_dep VALUES(1,1);
 v:=pg_get_viewdef('periodic_private.v_independent_stage_material_evidence'::regclass);
 ASSERT position('OR true' IN v)>0, 'view text '||v;
 EXECUTE 'CREATE OR REPLACE VIEW periodic_private.v_independent_stage_material_evidence AS '||replace(rtrim(v,';'),'OR true','OR (EXISTS (SELECT 1 FROM public.fx_new_dep)) OR true');
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '11 minutes';
 r:=app_private.material_readiness_tick(true);
 ASSERT r->>'outcome'='SUCCESS', 'definition change not refreshed '||r::text;
 SELECT * INTO ctl FROM app_private.material_readiness_control;
 ASSERT ctl.dependency_set->'tables' @> '[{"name":"public.fx_new_dep"}]'::jsonb, 'new dependency not in the stored set '||left(ctl.dependency_set::text,300);
 COMMIT;
 UPDATE public.fx_new_dep SET v=2;
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '2 minutes';
 r:=app_private.material_readiness_tick(true);
 ASSERT r->>'outcome'='SOURCE_CHANGED_THROTTLED', 'new dependency not watched '||r::text;
 ASSERT (SELECT source_changed_detail->'changed_inputs' FROM app_private.material_readiness_control) ? 'master', 'attribution';
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '11 minutes';
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='SUCCESS', 'not refreshed '||r::text;
 COMMIT;
 -- a stored dependency whose table has gone
 ASSERT app_private.material_readiness_table_digest_v2(4294967000::oid,'public.ghost')='MISSING', 'missing table digest';
 UPDATE app_private.material_readiness_control SET dependency_set=jsonb_set(dependency_set,'{tables}',(dependency_set->'tables')||'[{"oid":4294967000,"name":"public.ghost"}]'::jsonb);
 UPDATE app_private.material_readiness_control SET last_attempt_at=now()-interval '11 minutes';
 r:=app_private.material_readiness_tick(true);
 ASSERT r->>'outcome'='SUCCESS', 'missing dependency not handled '||r::text;
 ASSERT NOT (SELECT dependency_set->'tables' @> '[{"name":"public.ghost"}]'::jsonb FROM app_private.material_readiness_control), 'ghost still in the set';
 COMMIT;
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', 'settled '||r::text;
 RAISE NOTICE 'OK I2 new dependencies are discovered and watched; a vanished dependency is a detected change, not a failure';
END $t$;
-- K. access controls: the rollback definitions and the event history are reachable by no API role
DO $t$ DECLARE r text; t text; n int:=0; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF to_regrole(r) IS NULL THEN CONTINUE; END IF;
  FOREACH t IN ARRAY ARRAY['app_private.r3_rollback_defs','app_private.material_readiness_event','app_private.material_readiness_control'] LOOP
   ASSERT NOT has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE'), r||' can reach '||t; n:=n+1;
  END LOOP;
 END LOOP;
 ASSERT NOT has_table_privilege('public','app_private.r3_rollback_defs','SELECT,INSERT,UPDATE,DELETE') AND NOT has_table_privilege('public','app_private.material_readiness_event','SELECT,INSERT,UPDATE,DELETE'), 'PUBLIC reaches the R3 tables';
 RAISE NOTICE 'OK K rollback definitions and event history are closed to API roles (% role/table pairs checked)',n;
END $t$;
SELECT 'R3_P1_READINESS_PASS' AS result;

-- J. rollback restores the production pre-image exactly, removes everything added, and the restored tick works
CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,name text,statements text[]);
INSERT INTO supabase_migrations.schema_migrations(version,name) VALUES('20261225100000','material_readiness_content_aware_641');
-- The restored (counter-based) fingerprint reads pg_stat insert/update/delete counters, which a session publishes late: at most once a second.  Publish the writes made
-- by the sections above NOW, so they cannot surface between the rollback's re-baseline and the tick below and look like a new source change.
SELECT pg_stat_force_next_flush();
BEGIN;
\ir r3-readiness-641-rollback.sql
COMMIT;
DO $t$
DECLARE r jsonb;
BEGIN
 ASSERT md5(pg_get_functiondef('app_private.material_readiness_source_fingerprint()'::regprocedure))='6dff5743872c1dfb6dcf5aaab946f035'
  AND md5(pg_get_functiondef('app_private.material_readiness_tick(boolean)'::regprocedure))='585c5e9d72d21109e3ca30baa9f139a9'
  AND md5(pg_get_functiondef('app_private.refresh_material_readiness_current(text)'::regprocedure))='5447bda630edf92bb7c53cceee31ec65'
  AND md5(pg_get_functiondef('app_private.material_readiness_status_v1()'::regprocedure))='9e612ea1e20752b56b08e5fd577d951f'
  AND md5(pg_get_functiondef('public.ei_material_readiness_request_refresh_v1(text)'::regprocedure))='d99ce8bac821a5d2b46c8f525c31d775', 'pre-image restored';
 ASSERT to_regclass('app_private.material_readiness_event') IS NULL AND to_regclass('app_private.r3_rollback_defs') IS NULL
  AND to_regprocedure('app_private.material_readiness_table_digest_v2(oid,text)') IS NULL AND to_regprocedure('app_private.material_readiness_source_fingerprint_v2(jsonb)') IS NULL, 'objects removed';
 ASSERT NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='app_private' AND table_name='material_readiness_control' AND column_name IN ('dependency_set','source_changed_detail','min_refresh_interval_s','manual_min_interval_s')), 'columns removed';
 ASSERT NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='20261225100000'), 'ledger row removed';
 r:=app_private.material_readiness_tick(true); ASSERT r->>'outcome'='NO_CHANGE', 'restored tick sees no change after re-baseline: '||r::text;
 RAISE NOTICE 'OK J rollback restores the pinned pre-image and leaves a working old-shape tick';
END $t$;
SELECT 'R3_P1_ROLLBACK_PASS' AS result;
