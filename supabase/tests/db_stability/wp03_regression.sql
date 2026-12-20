-- WP03 / S1 regression (R01-R11 logic, fixture evaluation counts for R12).
-- Runs against the fixture built by run_wp03_local.sh. Everything executes in one transaction and rolls back.
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
BEGIN;
CREATE SCHEMA t;
GRANT USAGE ON SCHEMA t TO PUBLIC;

-- ---------- helpers ----------
CREATE FUNCTION t.tbls() RETURNS text[] LANGUAGE sql AS $$ SELECT ARRAY['pm_blockers_snapshot_current_month','rm_blockers_snapshot_current_month','pm_issue_priority_snapshot_current_month','rm_issue_priority_snapshot_current_month','rm_unassigned_issues_snapshot_current_month'] $$;
CREATE FUNCTION t.state_hash() RETURNS text LANGUAGE plpgsql AS $$
DECLARE x text; r text := '';
BEGIN FOREACH x IN ARRAY t.tbls() LOOP
  EXECUTE format('SELECT md5(coalesce(string_agg(q::text, E''\n'' ORDER BY q::text),'''')) FROM public.%I q', x) INTO x; r := r || x; END LOOP;
  RETURN md5(r); END $$;
CREATE FUNCTION t.evals() RETURNS int[] LANGUAGE sql AS $$
  SELECT ARRAY[(SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM public.fx_pm_evals),(SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM public.fx_rm_evals)] $$;
CREATE FUNCTION t.reset_evals() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM setval('public.fx_pm_evals',1,false); PERFORM setval('public.fx_rm_evals',1,false); END $$;
CREATE FUNCTION t.try(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE p_sql; RETURN 'OK'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;

-- deterministic generator; p_kind selects the edge-case dataset
CREATE FUNCTION t.seed(p_seed float8, p_n int, p_kind text DEFAULT 'random') RETURNS void LANGUAGE plpgsql AS $$
DECLARE cm date := date_trunc('month',current_date)::date; pmo date := (date_trunc('month',current_date)-interval '1 month')::date; nxt date := (date_trunc('month',current_date)+interval '1 month')::date;
  i int; m date; rem numeric; rk numeric; cls text; x text; pid int; rid int;
BEGIN
  PERFORM setseed(p_seed);
  FOREACH x IN ARRAY t.tbls() LOOP EXECUTE format('TRUNCATE public.%I',x); END LOOP;
  DELETE FROM public.fx_pm_raw; DELETE FROM public.fx_rm_raw;
  FOR i IN 1..p_n LOOP
    pid := 1+floor(random()*10)::int; rid := 1+floor(random()*10)::int;
    m := CASE WHEN p_kind='nextmonth' THEN nxt WHEN random()<0.1 THEN pmo ELSE cm END;
    rem := CASE p_kind WHEN 'nonpositive' THEN (ARRAY[NULL,0,-1.5,-0.0000001])[1+floor(random()*4)::int]
                       ELSE (ARRAY[NULL,0,-2,round((random()*100)::numeric,6),round((random()*1000)::numeric,3),0.3333333333,12345.678901234])[1+floor(random()*7)::int] END;
    rk := CASE WHEN p_kind='precision' THEN (1.0/3.0)::numeric(30,25)*(1+floor(random()*5)) WHEN random()<0.1 THEN NULL WHEN random()<0.15 THEN 0 ELSE round((random()*500)::numeric,4) END;
    INSERT INTO public.fx_pm_raw VALUES (m, 1+floor(random()*20)::int, floor(random()*3)::int, 1+floor(random()*6), 'B'||(1+floor(random()*5)), 'S','G',1,rk,'R',1+floor(random()*5),rk/2,
      pid, 'PM'||pid,'NOS', 10,5,rem,0, random()<0.1, random()<0.1,'PM_SHORTAGE',false, cm+floor(random()*10)::int, cm+floor(random()*10)::int + floor(random()*3)::int, ARRAY['V'||i], ARRAY['K'||i], 7);
    cls := CASE p_kind WHEN 'unassigned' THEN 'RM_UNASSIGNED_ISSUE' ELSE (ARRAY['RM_SHORTAGE','RM_SHORTAGE','RM_STOCK_EVIDENCE_REVIEW','RM_UNASSIGNED_ISSUE'])[1+floor(random()*4)::int] END;
    INSERT INTO public.fx_rm_raw VALUES (m, 1+floor(random()*20)::int, floor(random()*3)::int, 1+floor(random()*6), 'B'||(1+floor(random()*5)), 'S',1,'G',2,'G',rk, 100+floor(random()*3), rid,
      'RM'||rid,'KG',10,5,rem,0,false, cls='RM_UNASSIGNED_ISSUE', cm+floor(random()*28)::int, ARRAY['V'||i], '{"p":1}'::jsonb, cls, random()<0.1, 'BUY');
  END LOOP;
  IF p_kind='duplicates' THEN  -- exact raw duplicates (legitimate raw multiplicity) + same-key rows with different dates
    INSERT INTO public.fx_pm_raw SELECT * FROM public.fx_pm_raw; INSERT INTO public.fx_rm_raw SELECT * FROM public.fx_rm_raw;
  END IF;
  -- stale rows: current-month keys absent from source, and untouched other-month rows
  INSERT INTO public.pm_blockers_snapshot_current_month (month_start,product_id,batch_number,pm_stock_item_id,pm_name) VALUES (cm,999,'STALE',999,'stale'),(pmo,998,'OLD',998,'prior');
  INSERT INTO public.rm_blockers_snapshot_current_month (month_start,product_id,batch_number,rm_stock_item_id,rm_blocker_class) VALUES (cm,999,'STALE',999,'RM_SHORTAGE'),(pmo,998,'OLD',998,'RM_SHORTAGE');
  INSERT INTO public.pm_issue_priority_snapshot_current_month VALUES (cm,999,'stale','x',1,1,1,1,'2001-01-01+00'),(pmo,998,'prior','x',1,1,1,1,'2001-01-01+00');
  INSERT INTO public.rm_issue_priority_snapshot_current_month VALUES (cm,999,'stale','x',1,1,1,1,'2001-01-01+00'),(pmo,998,'prior','x',1,1,1,1,'2001-01-01+00');
  INSERT INTO public.rm_unassigned_issues_snapshot_current_month VALUES (cm,999,'stale','x',1,1,NULL,'2001-01-01+00'),(pmo,998,'prior','x',1,1,NULL,'2001-01-01+00');
END $$;

CREATE FUNCTION t.save_state() RETURNS void LANGUAGE plpgsql AS $$
DECLARE x text; BEGIN FOREACH x IN ARRAY t.tbls() LOOP
  EXECUTE format('DROP TABLE IF EXISTS pg_temp.s_%1$s; CREATE TEMP TABLE s_%1$s AS SELECT * FROM public.%1$I',x); END LOOP; END $$;
CREATE FUNCTION t.restore_state() RETURNS void LANGUAGE plpgsql AS $$
DECLARE x text; BEGIN FOREACH x IN ARRAY t.tbls() LOOP
  EXECUTE format('TRUNCATE public.%1$I; INSERT INTO public.%1$I SELECT * FROM pg_temp.s_%1$s',x); END LOOP; END $$;
CREATE FUNCTION t.freeze(p_prefix text, p_tbls text[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE x text; BEGIN FOREACH x IN ARRAY p_tbls LOOP
  EXECUTE format('DROP TABLE IF EXISTS pg_temp.%1$s_%2$s; CREATE TEMP TABLE %1$s_%2$s AS SELECT * FROM public.%2$I',p_prefix,x); END LOOP; END $$;
-- symmetric EXCEPT ALL over ALL columns (including refreshed_at; both runs share one transaction timestamp)
CREATE FUNCTION t.diff(p_prefix text, p_tbls text[]) RETURNS int LANGUAGE plpgsql AS $$
DECLARE x text; n int; tot int := 0; BEGIN FOREACH x IN ARRAY p_tbls LOOP
  EXECUTE format('SELECT count(*) FROM ((SELECT * FROM public.%2$I EXCEPT ALL SELECT * FROM pg_temp.%1$s_%2$s) UNION ALL (SELECT * FROM pg_temp.%1$s_%2$s EXCEPT ALL SELECT * FROM public.%2$I)) d',p_prefix,x) INTO n;
  IF n<>0 THEN RAISE WARNING 'DIFF % rows in %',n,x; END IF; tot := tot+n; END LOOP; RETURN tot; END $$;
CREATE FUNCTION t.assert(p_ok boolean, p_msg text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF NOT coalesce(p_ok,false) THEN RAISE EXCEPTION 'FAIL: %',p_msg; END IF; RAISE NOTICE 'PASS: %',p_msg; END $$;

-- parity driver: original vs replacement on identical input (job 40: all 5 tables; job 41: 3 aggregates)
CREATE FUNCTION t.parity40(p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d int; ev_o int[]; ev_n int[]; nrows bigint;
BEGIN
  PERFORM t.save_state();
  PERFORM t.reset_evals(); PERFORM orig.refresh_blocker_snapshots_current_month(); ev_o := t.evals();
  PERFORM t.freeze('b',t.tbls()); PERFORM t.restore_state();
  PERFORM t.reset_evals(); PERFORM public.refresh_blocker_snapshots_current_month(); ev_n := t.evals();
  d := t.diff('b',t.tbls());
  SELECT count(*) INTO nrows FROM public.pm_blockers_snapshot_current_month;
  PERFORM t.assert(d=0, format('job40 parity [%s]: zero differences on all 5 outputs (detail rows=%s; evals orig PM/RM=%s/%s new=%s/%s)',p_label,nrows,ev_o[1],ev_o[2],ev_n[1],ev_n[2]));
  IF p_label NOT LIKE '%fallback%' THEN PERFORM t.assert(ev_n[1]<=1 AND ev_n[2]<=1, format('job40 [%s] evaluates PM<=1 and RM<=1 source',p_label));
  ELSE PERFORM t.assert(ev_n[2]>=2, format('job40 [%s] uses original view for the changed aggregate (RM evaluated again, evals=%s)',p_label,ev_n[2])); END IF;
END $$;
CREATE FUNCTION t.parity41(p_label text, p_month date DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d int; ev_o int[]; ev_n int[]; a text[] := ARRAY['pm_issue_priority_snapshot_current_month','rm_issue_priority_snapshot_current_month','rm_unassigned_issues_snapshot_current_month'];
BEGIN
  PERFORM t.save_state();
  PERFORM t.reset_evals(); IF p_month IS NULL THEN PERFORM orig.refresh_execution_gate_snapshots_current_month(); ELSE PERFORM orig.refresh_execution_gate_snapshots_current_month(p_month); END IF; ev_o := t.evals();
  PERFORM t.freeze('b',t.tbls()); PERFORM t.restore_state();
  PERFORM t.reset_evals(); IF p_month IS NULL THEN PERFORM public.refresh_execution_gate_snapshots_current_month(); ELSE PERFORM public.refresh_execution_gate_snapshots_current_month(p_month); END IF; ev_n := t.evals();
  d := t.diff('b',t.tbls());   -- all five tables: job 41 must not touch detail tables
  PERFORM t.assert(d=0, format('job41 parity [%s]: zero differences (evals orig PM/RM=%s/%s new=%s/%s)',p_label,ev_o[1],ev_o[2],ev_n[1],ev_n[2]));
  IF p_month IS NULL AND p_label NOT LIKE '%fallback%' THEN PERFORM t.assert(ev_n[1]<=1 AND ev_n[2]<=1, format('job41 [%s] evaluates PM<=1 and RM<=1 source',p_label));
  ELSIF p_label LIKE '%fallback%' THEN PERFORM t.assert(ev_n[2]>=2, format('job41 [%s] falls back to original views (RM evals=%s)',p_label,ev_n[2])); END IF;
END $$;

-- ================= R01 contract parity =================
DO $$ DECLARE r record; n int; BEGIN
  FOR r IN SELECT o.proname, o.oid AS oo, n.oid AS no FROM pg_proc o JOIN pg_proc n ON n.proname=o.proname AND n.pronamespace='public'::regnamespace WHERE o.pronamespace='orig'::regnamespace LOOP
    PERFORM t.assert((SELECT (a.pronargs,a.pronargdefaults,a.prorettype,a.proowner,a.prosecdef,a.proconfig,a.provolatile,a.proparallel,a.proleakproof,a.proisstrict,a.prolang,pg_get_function_arguments(a.oid))
                      IS NOT DISTINCT FROM (b.pronargs,b.pronargdefaults,b.prorettype,b.proowner,b.prosecdef,b.proconfig,b.provolatile,b.proparallel,b.proleakproof,b.proisstrict,b.prolang,pg_get_function_arguments(b.oid))
                      FROM pg_proc a, pg_proc b WHERE a.oid=r.oo AND b.oid=r.no), 'R01 '||r.proname||': args/defaults/return/owner/secdef/search_path/volatility/lang identical to original');
  END LOOP;
  PERFORM t.assert((SELECT proacl::text FROM pg_proc WHERE oid='public.refresh_blocker_snapshots_current_month()'::regprocedure)='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
     AND (SELECT proacl::text FROM pg_proc WHERE oid='public.refresh_execution_gate_snapshots_current_month(date)'::regprocedure)='{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}','R01 ACLs unchanged (postgres, authenticated, service_role only; no anon/PUBLIC)');
  PERFORM t.assert(NOT has_function_privilege('anon','public.refresh_blocker_snapshots_current_month()','EXECUTE') AND NOT has_function_privilege('anon','public.refresh_execution_gate_snapshots_current_month(date)','EXECUTE'),'R01 anon has no EXECUTE');
  PERFORM t.assert(pg_get_function_arguments('public.refresh_execution_gate_snapshots_current_month(date)'::regprocedure)=pg_get_function_arguments('orig.refresh_execution_gate_snapshots_current_month(date)'::regprocedure),'R01 job41 default argument text identical');
END $$;

-- ================= R02-R06 parity, R07 grain, R08 lifecycle =================
SELECT t.seed(0.11, 400, 'random');       SELECT t.parity40('random-A');
SELECT t.seed(0.22, 400, 'random');       SELECT t.parity41('random-A');
SELECT t.seed(0.33, 300, 'duplicates');   SELECT t.parity40('exact raw duplicates'); SELECT t.parity41('exact raw duplicates');
SELECT t.seed(0.44, 300, 'nonpositive');  SELECT t.parity40('null/zero/negative remaining'); SELECT t.parity41('null/zero/negative remaining');
SELECT t.seed(0.55, 300, 'precision');    SELECT t.parity40('high-precision numerics'); SELECT t.parity41('high-precision numerics');
SELECT t.seed(0.66, 300, 'unassigned');   SELECT t.parity40('unassigned issues only'); SELECT t.parity41('unassigned issues only');
SELECT t.seed(0.77, 0, 'random');         SELECT t.parity40('empty sources + stale rows'); SELECT t.parity41('empty sources + stale rows');
SELECT t.seed(0.88, 200, 'nextmonth');    SELECT t.parity40('rows only for next month (rollover isolation)'); SELECT t.parity41('rows only for next month');
SELECT t.seed(0.99, 300, 'random');
SELECT t.parity41('non-current month = previous', (date_trunc('month',current_date)-interval '1 month')::date);
SELECT t.seed(0.12, 300, 'random');
SELECT t.parity41('non-current month = next', (date_trunc('month',current_date)+interval '1 month')::date);
-- many seeds (R02-R06 breadth)
DO $$ DECLARE s int; BEGIN FOR s IN 1..12 LOOP PERFORM t.seed(s/100.0, 150+s*20, 'random'); PERFORM t.parity40('seed '||s); PERFORM t.parity41('seed '||s); END LOOP; END $$;

-- R07 grain / multiplicity: unique keys; raw multiplicity preserved in aggregates (count over raw, not over deduped detail)
SELECT t.seed(0.31, 300, 'duplicates'); SELECT public.refresh_blocker_snapshots_current_month();
SELECT t.assert((SELECT count(*) FROM (SELECT month_start,product_id,batch_number,pm_stock_item_id FROM public.pm_blockers_snapshot_current_month GROUP BY 1,2,3,4 HAVING count(*)>1) d)=0
  AND (SELECT count(*) FROM (SELECT month_start,product_id,batch_number,rm_stock_item_id,rm_blocker_class FROM public.rm_blockers_snapshot_current_month GROUP BY 1,2,3,4,5 HAVING count(*)>1) d)=0
  AND (SELECT count(*) FROM (SELECT month_start,pm_stock_item_id FROM public.pm_issue_priority_snapshot_current_month GROUP BY 1,2 HAVING count(*)>1) d)=0
  AND (SELECT count(*) FROM (SELECT month_start,rm_stock_item_id FROM public.rm_issue_priority_snapshot_current_month GROUP BY 1,2 HAVING count(*)>1) d)=0
  AND (SELECT count(*) FROM (SELECT month_start,rm_stock_item_id FROM public.rm_unassigned_issues_snapshot_current_month GROUP BY 1,2 HAVING count(*)>1) d)=0,'R07 zero duplicate output keys on all five outputs');
SELECT t.assert((SELECT COALESCE(sum(total_remaining_pm_qty),0) FROM public.pm_issue_priority_snapshot_current_month WHERE month_start=date_trunc('month',current_date)::date)
   = (SELECT COALESCE(sum(remaining_pm_qty),0) FROM public.v_pm_blockers_priority_batches_current_month WHERE month_start=date_trunc('month',current_date)::date AND remaining_pm_qty>0)
   AND (SELECT COALESCE(sum(remaining_pm_qty),0) FROM public.pm_blockers_snapshot_current_month WHERE month_start=date_trunc('month',current_date)::date AND remaining_pm_qty>0)
       < (SELECT COALESCE(sum(remaining_pm_qty),0) FROM public.v_pm_blockers_priority_batches_current_month WHERE month_start=date_trunc('month',current_date)::date AND remaining_pm_qty>0),
  'R07 aggregate uses RAW multiplicity (equals raw sum) while deduplicated detail sum is smaller - aggregates not derived from deduped detail');

-- R08 lifecycle on the replacement alone
SELECT t.seed(0.41, 200, 'random');
SELECT public.refresh_blocker_snapshots_current_month(); SELECT public.refresh_execution_gate_snapshots_current_month();
SELECT t.assert(NOT EXISTS (SELECT 1 FROM public.pm_blockers_snapshot_current_month WHERE batch_number='STALE') AND NOT EXISTS (SELECT 1 FROM public.rm_blockers_snapshot_current_month WHERE batch_number='STALE')
  AND NOT EXISTS (SELECT 1 FROM public.pm_issue_priority_snapshot_current_month WHERE pm_name='stale') AND NOT EXISTS (SELECT 1 FROM public.rm_issue_priority_snapshot_current_month WHERE rm_name='stale')
  AND NOT EXISTS (SELECT 1 FROM public.rm_unassigned_issues_snapshot_current_month WHERE rm_name='stale'),'R08 stale current-month rows removed from all five outputs');
SELECT t.assert((SELECT count(*) FROM public.pm_blockers_snapshot_current_month WHERE month_start<date_trunc('month',current_date))=1
  AND (SELECT count(*) FROM public.rm_blockers_snapshot_current_month WHERE month_start<date_trunc('month',current_date))=1
  AND (SELECT count(*) FROM public.pm_issue_priority_snapshot_current_month WHERE month_start<date_trunc('month',current_date) AND refreshed_at='2001-01-01+00')=1
  AND (SELECT count(*) FROM public.rm_issue_priority_snapshot_current_month WHERE month_start<date_trunc('month',current_date) AND refreshed_at='2001-01-01+00')=1
  AND (SELECT count(*) FROM public.rm_unassigned_issues_snapshot_current_month WHERE month_start<date_trunc('month',current_date) AND refreshed_at='2001-01-01+00')=1,'R08 other-month rows untouched (including their old refreshed_at)');
SELECT t.assert((SELECT bool_and(refreshed_at=now()) FROM public.pm_issue_priority_snapshot_current_month WHERE month_start=date_trunc('month',current_date)::date)
  AND (SELECT bool_and(refreshed_at=now()) FROM public.rm_issue_priority_snapshot_current_month WHERE month_start=date_trunc('month',current_date)::date)
  AND (SELECT bool_and(refreshed_at=now()) FROM public.rm_unassigned_issues_snapshot_current_month WHERE month_start=date_trunc('month',current_date)::date),'R08 refreshed_at = statement-transaction timestamp for rewritten current-month aggregates');
-- repeated calls in one transaction: idempotent
SELECT t.state_hash() AS h1 \gset
SELECT public.refresh_blocker_snapshots_current_month(); SELECT public.refresh_blocker_snapshots_current_month(); SELECT public.refresh_execution_gate_snapshots_current_month(); SELECT public.refresh_execution_gate_snapshots_current_month();
SELECT t.assert(t.state_hash()=:'h1','R09 repeated calls (2x40, 2x41, same transaction) leave identical state');
-- no leaked locks, no leftover temp tables outside commit
SELECT t.assert((SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid() AND NOT granted)=0,'R09 no ungranted advisory locks');

-- ================= fallback when aggregate definitions change =================
SELECT t.seed(0.51, 250, 'random');
CREATE OR REPLACE VIEW public.v_rm_unassigned_issues_current_month AS SELECT * FROM (SELECT * FROM (WITH params AS (SELECT date_trunc('month'::text, CURRENT_DATE::timestamp with time zone)::date AS month_start)
  SELECT month_start, rm_stock_item_id, max(rm_name) AS rm_name, max(rm_uom) AS rm_uom, count(DISTINCT ROW(product_id,batch_number)) AS affected_batches,
  sum(COALESCE(total_risk_reduction_units,0::numeric))+1 AS total_risk_locked_units, max(last_issue_voucher_date) AS last_issue_voucher_date
  FROM public.v_rm_blockers_priority_batches_current_month b WHERE month_start=(SELECT month_start FROM params) AND rm_blocker_class='RM_UNASSIGNED_ISSUE' GROUP BY month_start, rm_stock_item_id) z) y;
SELECT t.parity41('changed unassigned definition -> original-view fallback');
SELECT t.parity40('changed unassigned definition -> original-view fallback');
SELECT t.assert((SELECT count(*) FROM public.rm_unassigned_issues_snapshot_current_month WHERE month_start=date_trunc('month',current_date)::date)>0,'fallback publishes the CHANGED view definition (not the staged formula)');

-- ================= R10 transactional failure =================
SELECT t.seed(0.61, 200, 'random'); SELECT public.refresh_blocker_snapshots_current_month(); SELECT public.refresh_execution_gate_snapshots_current_month();
SELECT t.state_hash() AS good \gset
SELECT count(*) AS locks_before FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid() \gset
UPDATE public.fx_rm_raw SET remaining_rm_qty = remaining_rm_qty+7;    -- source moves so a successful run WOULD change the snapshot
CREATE FUNCTION t.boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure' USING ERRCODE='P0001'; END $$;
CREATE TRIGGER inj BEFORE INSERT ON public.rm_unassigned_issues_snapshot_current_month FOR EACH ROW EXECUTE FUNCTION t.boom();
SELECT t.assert(t.try('SELECT public.refresh_blocker_snapshots_current_month()')='P0001','R10 job40 fails with injected error at the LAST publication step');
SELECT t.assert(t.state_hash()=:'good','R10 job40 failure: no partial publication, previous valid snapshot intact (all 5 tables)');
SELECT t.assert(t.try('SELECT public.refresh_execution_gate_snapshots_current_month()')='P0001','R10 job41 fails with injected error');
SELECT t.assert(t.state_hash()=:'good','R10 job41 failure: no partial publication, previous valid snapshot intact');
SELECT t.assert((SELECT count(*) FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid())=:locks_before,'R10 failed calls acquire no lasting advisory lock (count unchanged vs before the failures)');
DROP TRIGGER inj ON public.rm_unassigned_issues_snapshot_current_month;
-- NOT NULL violation (null product_id) fails identically in original and replacement, state preserved
INSERT INTO public.fx_pm_raw (month_start,product_id,batch_number,pm_stock_item_id,remaining_pm_qty) VALUES (date_trunc('month',current_date)::date,NULL,'BX',1,1);
SELECT t.assert(t.try('SELECT orig.refresh_blocker_snapshots_current_month()')='23502' AND t.try('SELECT public.refresh_blocker_snapshots_current_month()')='23502','R10 null product_id: original and replacement both raise 23502');
SELECT t.assert(t.state_hash()=:'good','R10 null identifier failure leaves previous snapshot intact');
DELETE FROM public.fx_pm_raw WHERE product_id IS NULL;
-- recovery after failure
SELECT t.assert(t.try('SELECT public.refresh_blocker_snapshots_current_month()')='OK' AND t.try('SELECT public.refresh_execution_gate_snapshots_current_month()')='OK','R10 jobs recover on next call after failure');

-- ================= R11 security =================
-- static: every reference to a staging relation (other than its CREATE TEMP TABLE target) is pg_temp-qualified
DO $$ DECLARE r record; s text; bad int := 0; m text[]; BEGIN
  FOR r IN SELECT proname, prosrc FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('refresh_blocker_snapshots_current_month','refresh_execution_gate_snapshots_current_month') LOOP
    s := regexp_replace(r.prosrc,'CREATE TEMP TABLE (sasv_|tmp_)\w+','CREATE TEMP TABLE <t>','g');
    FOR m IN SELECT regexp_matches(s,'(.{12})\m((?:sasv_[a-z_]+|tmp_[a-z_]+))\M','g') LOOP
      IF m[1] NOT LIKE '%pg_temp.' THEN bad := bad+1; RAISE WARNING 'unqualified % in %',m[2],r.proname; END IF; END LOOP;
  END LOOP; PERFORM t.assert(bad=0,'R11 static: no unqualified staging-relation references (all pg_temp.-qualified)'); END $$;
-- dynamic spoof test as an unprivileged role that can create objects in public
GRANT CREATE ON SCHEMA public TO authenticated; GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
SELECT t.seed(0.71, 200, 'random');
SELECT public.refresh_execution_gate_snapshots_current_month(); SELECT t.state_hash() AS clean \gset
SELECT t.seed(0.71, 200, 'random');
DROP TABLE IF EXISTS pg_temp.sasv_gate_rm_raw_stage, pg_temp.tmp_rm_unassigned_issues_snapshot_current_month, pg_temp.tmp_rm_issue_priority_snapshot_current_month, pg_temp.tmp_pm_issue_priority_snapshot_current_month;  -- leftovers of earlier calls in this test transaction
SET LOCAL ROLE authenticated;
CREATE TABLE public.sasv_gate_rm_raw_stage AS SELECT * FROM public.fx_rm_raw WHERE false;             -- public-schema decoys
CREATE TABLE public.tmp_rm_issue_priority_snapshot_current_month AS SELECT 1 AS month_start;
CREATE TABLE public.tmp_pm_issue_priority_snapshot_current_month AS SELECT 1 AS month_start;
CREATE TABLE public.sasv_pm_raw_stage AS SELECT 1 AS month_start;
CREATE TEMP TABLE sasv_gate_rm_raw_stage AS SELECT * FROM public.fx_rm_raw WHERE false;               -- same-name caller temp decoys
CREATE TEMP TABLE tmp_rm_unassigned_issues_snapshot_current_month AS SELECT 1 AS month_start;
CREATE FUNCTION public.hashtext(text) RETURNS int LANGUAGE sql AS 'SELECT 1'; CREATE FUNCTION public.md5(text) RETURNS text LANGUAGE sql AS $f$SELECT 'x'$f$;  -- function decoys
SELECT public.refresh_execution_gate_snapshots_current_month();
RESET ROLE;
SELECT t.assert(t.state_hash()=:'clean','R11 job41 (SECURITY DEFINER) ignores public/temp decoy relations and decoy hashtext/md5 functions: output identical to clean run');
SELECT t.state_hash() AS pre40 \gset
SET LOCAL ROLE authenticated; SELECT t.try('SELECT public.refresh_blocker_snapshots_current_month()') AS auth40 \gset
RESET ROLE;
SELECT t.assert(:'auth40'='42501' AND t.state_hash()=:'pre40','R11 job40 is SECURITY INVOKER: an unprivileged caller gets permission denied and changes nothing (no privilege escalation)');
SELECT t.assert(t.try('SELECT public.refresh_blocker_snapshots_current_month()')='OK','R11 job40 still runs for the owner with decoys present');
-- authenticated cannot gain extra access: staging objects are not left behind in public
SELECT t.assert((SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('sasv_pm_raw_stage','sasv_rm_raw_stage','sasv_gate_rm_raw_stage') AND relkind='r')=2,'R11 only the 2 caller-made decoys exist in public; function created none');
ROLLBACK;
\echo ALL SERVER ASSERTIONS PASSED
