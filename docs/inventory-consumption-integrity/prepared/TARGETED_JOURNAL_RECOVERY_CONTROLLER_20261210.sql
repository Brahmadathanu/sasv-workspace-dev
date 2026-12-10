-- Owner-approved finite Journal recovery controller, 10 Dec 2026.
-- Only six evidence-backed dates are registered; 28 unknown dates must not be guessed.
-- The existing single ETL worker remains the only Tally executor.
CREATE TABLE app_private.inv_journal_recovery_manifest_20261210 (
  seq integer PRIMARY KEY,
  company text NOT NULL,
  vreg_date date NOT NULL,
  run_key text NOT NULL,
  evidence text NOT NULL,
  UNIQUE(company,vreg_date)
);
CREATE TABLE app_private.inv_journal_recovery_control_20261210 (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  enabled boolean NOT NULL DEFAULT false,
  state text NOT NULL DEFAULT 'DISABLED',
  expected_count integer NOT NULL DEFAULT 34 CHECK(expected_count=34),
  deadline timestamptz NOT NULL DEFAULT '2026-12-11 01:30:00+00',
  last_tick timestamptz,
  detail text,
  retry_released_at timestamptz
);
ALTER TABLE app_private.inv_journal_recovery_manifest_20261210 ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.inv_journal_recovery_control_20261210 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.inv_journal_recovery_manifest_20261210, app_private.inv_journal_recovery_control_20261210 FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO app_private.inv_journal_recovery_control_20261210(singleton) VALUES(true);
INSERT INTO app_private.inv_journal_recovery_manifest_20261210(seq,company,vreg_date,run_key,evidence) VALUES
(1,'SASV 2026-2027','2026-06-08','redo-journal-20261209-pilot','Receipt 36/38 and successful live pilot receipt 1279'),
(2,'SASV 2025-2026','2026-03-21','redo-journal-20261210-j2603','Receipt 38 section 3; initial attempt receipt 1292; one timeout-corrected retry'),
(3,'SASV 2025-2026','2026-01-15','redo-journal-20261209-hist','Receipt 36 section 2; sole FY25-26 Fire Wood Journal date'),
(4,'SASV 2024-2025','2024-04-04','redo-journal-20261209-hist','Receipt 36 section 2; earliest of 31 Fire Wood Journal dates'),
(5,'SASV 2024-2025','2024-04-06','redo-journal-20261209-hist','Receipt 36 section 2; voucher 246 paired outward/inward'),
(6,'SASV 2024-2025','2025-01-14','redo-journal-20261209-hist','Receipt 36 section 2; latest of 31 Fire Wood Journal dates');

CREATE VIEW app_private.v_inv_journal_recovery_20261210_status WITH (security_invoker=true) AS
SELECT m.*, j.id AS job_id, j.status::text AS job_status, j.attempts, j.not_before, j.finished_at, j.error_text,
       r.id AS receipt_id, r.outcome AS receipt_outcome, r.parser_version,
       r.failure_code, r.failure_reason, r.lines_parsed, r.lines_stored,
       s.unsupported_allocations, s.unsupported_vouchers,
       coalesce(j.status::text='done' AND r.outcome='SUCCESS' AND r.parser_version='inv-movement-v1.2'
         AND s.parser_version='inv-movement-v1.2' AND s.unsupported_allocations=0 AND s.unsupported_vouchers=0,false) AS verified
FROM app_private.inv_journal_recovery_manifest_20261210 m
LEFT JOIN public.etl_jobs j ON j.idempotency_key='inv_mov:'||regexp_replace(m.company,'[^A-Za-z0-9]+','_','g')||':'||m.vreg_date::text||'|run='||m.run_key
LEFT JOIN LATERAL (
  SELECT x.id,x.outcome,x.parser_version,x.failure_code,x.failure_reason,x.lines_parsed,x.lines_stored
  FROM public.inv_movement_receipt x
  WHERE x.company=m.company AND x.vreg_date=m.vreg_date AND x.run_key=m.run_key AND x.action='upsert'
  ORDER BY x.id DESC LIMIT 1
) r ON true
LEFT JOIN LATERAL (
  SELECT x.parser_version,x.unsupported_allocations,x.unsupported_vouchers
  FROM public.inv_movement_structure_day x
  WHERE x.company=m.company AND x.extract_date=m.vreg_date AND x.run_key=m.run_key
  ORDER BY x.recorded_at DESC LIMIT 1
) s ON true;
REVOKE ALL ON app_private.v_inv_journal_recovery_20261210_status FROM PUBLIC, anon, authenticated, service_role;

-- Existing worker retries are delayed; hold only this finite recovery's failed requeues.
-- Do not change normal retry handling or other job classes.
CREATE FUNCTION app_private.hold_targeted_journal_retry_20261210() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
  IF OLD.status::text='in_progress' AND NEW.status::text='queued'
    AND NEW.job_type='FETCH_XML'
    AND NEW.params->>'request_path'='inv_movement_upsert.xml'
    AND NEW.params#>>'{tokens,run_key}' IN ('redo-journal-20261210-j2603','redo-journal-20261209-hist') THEN
    NEW.not_before := '2099-01-01 00:00:00+00'::timestamptz;
  END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION app_private.hold_targeted_journal_retry_20261210() FROM PUBLIC, anon, authenticated, service_role;
-- Transaction-local trigger fixture: targeted requeue held; routine requeue untouched.
CREATE TEMP TABLE _journal_retry_guard_fixture(id integer,status text,job_type text,params jsonb,not_before timestamptz) ON COMMIT DROP;
CREATE TRIGGER journal_retry_guard_fixture BEFORE UPDATE OF status ON _journal_retry_guard_fixture
FOR EACH ROW EXECUTE FUNCTION app_private.hold_targeted_journal_retry_20261210();
INSERT INTO _journal_retry_guard_fixture VALUES
(1,'in_progress','FETCH_XML','{"request_path":"inv_movement_upsert.xml","tokens":{"run_key":"redo-journal-20261210-j2603"}}','2026-12-10 18:00:00+00'),
(2,'in_progress','FETCH_XML','{"request_path":"inv_movement_upsert.xml","tokens":{"run_key":"redo-daily-20261210"}}','2026-12-10 18:00:00+00');
UPDATE _journal_retry_guard_fixture SET status='queued';
DO $fixture$
BEGIN
  IF (SELECT not_before FROM _journal_retry_guard_fixture WHERE id=1) <> '2099-01-01 00:00:00+00'::timestamptz
     OR (SELECT not_before FROM _journal_retry_guard_fixture WHERE id=2) <> '2026-12-10 18:00:00+00'::timestamptz THEN
    RAISE EXCEPTION 'Targeted retry guard fixture failed';
  END IF;
END $fixture$;
DROP TABLE _journal_retry_guard_fixture;
CREATE TRIGGER trg_inv_journal_recovery_hold_retry_20261210 BEFORE UPDATE OF status ON public.etl_jobs
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION app_private.hold_targeted_journal_retry_20261210();

CREATE FUNCTION app_private.tick_inv_journal_recovery_20261210(p_dry_run boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public,app_private AS $tick$
DECLARE
  ctl app_private.inv_journal_recovery_control_20261210%ROWTYPE;
  nxt app_private.v_inv_journal_recovery_20261210_status%ROWTYPE;
  admission record;
  n_known integer;
  n_done integer;
  n_changed integer;
  v_state text;
  v_detail text;
  v_retry boolean := false;
  v_now timestamptz := clock_timestamp();
BEGIN
  -- Use the existing inventory admission lock; do not bypass routine work.
  IF NOT pg_try_advisory_xact_lock(60120261205::bigint) THEN
    RETURN jsonb_build_object('state','WAIT_LOCK');
  END IF;
  SELECT * INTO STRICT ctl FROM app_private.inv_journal_recovery_control_20261210 WHERE singleton FOR UPDATE;
  SELECT count(*),count(*) FILTER (WHERE verified) INTO n_known,n_done FROM app_private.v_inv_journal_recovery_20261210_status;
  IF NOT p_dry_run AND NOT ctl.enabled THEN
    RETURN jsonb_build_object('state',ctl.state,'detail',ctl.detail,'known',n_known,'completed',n_done,'expected',ctl.expected_count);
  END IF;
  <<decision>>
  BEGIN
    IF n_known>ctl.expected_count THEN
      v_state:='PAUSED_MANIFEST'; v_detail:='Manifest exceeds approved population'; EXIT decision;
    END IF;
    SELECT * INTO nxt FROM app_private.v_inv_journal_recovery_20261210_status WHERE NOT verified ORDER BY seq LIMIT 1;
    IF NOT FOUND THEN
      v_state:=CASE WHEN n_known=ctl.expected_count THEN 'READY_FOR_RECONCILIATION' ELSE 'AWAITING_MANIFEST' END;
      v_detail:=format('%s of %s approved dates verified; %s missing from manifest',n_done,ctl.expected_count,ctl.expected_count-n_known);
      EXIT decision;
    END IF;
    IF v_now>=ctl.deadline THEN v_state:='EXPIRED'; v_detail:='Overnight admission window closed'; EXIT decision; END IF;
    IF nxt.job_status IN ('in_progress','running') THEN
      v_state:='RUNNING'; v_detail:=format('%s %s',nxt.company,nxt.vreg_date); EXIT decision;
    END IF;
    IF nxt.job_status='queued' AND coalesce(nxt.attempts,0)=0 THEN
      v_state:='WAIT_WORKER'; v_detail:=format('%s %s queued',nxt.company,nxt.vreg_date); EXIT decision;
    END IF;
    -- Exactly one already-authorized retry, of the already-admitted March 21 job.
    IF nxt.job_status='queued' AND nxt.job_id='c10e9c77-7cd1-43a2-8073-8c60c54c4a9f'::uuid AND nxt.attempts=1
       AND ctl.retry_released_at IS NULL AND nxt.not_before='2026-12-11 12:00:00+00'::timestamptz
       AND nxt.receipt_id=1292 AND nxt.failure_code='APIError' AND nxt.failure_reason LIKE '%statement timeout%'
       AND EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid='public.ingest_inv_movement_day(text,date,text,jsonb,jsonb,boolean)'::regprocedure
                  AND 'statement_timeout=45s'=ANY(p.proconfig)) THEN
      v_retry:=true;
    ELSIF nxt.job_status='queued' AND nxt.job_id='c10e9c77-7cd1-43a2-8073-8c60c54c4a9f'::uuid
       AND nxt.attempts=1 AND ctl.retry_released_at IS NOT NULL
       AND nxt.not_before<'2099-01-01 00:00:00+00'::timestamptz THEN
      v_state:='WAIT_WORKER'; v_detail:='March 21 authorized retry released'; EXIT decision;
    ELSIF nxt.job_status IS NOT NULL THEN
      v_state:=CASE WHEN nxt.job_status='done' THEN 'PAUSED_RECEIPT' ELSE 'PAUSED_FAILURE' END;
      v_detail:=format('%s %s job=%s status=%s receipt=%s: %s',nxt.company,nxt.vreg_date,nxt.job_id,nxt.job_status,nxt.receipt_outcome,coalesce(nxt.failure_reason,nxt.error_text,'Missing or unsupported structural evidence'));
      EXIT decision;
    END IF;
    -- Do not contend with any existing queue job, including non-inventory ETL.
    IF EXISTS(SELECT 1 FROM public.etl_jobs j WHERE j.status::text IN ('queued','in_progress','running') AND (NOT v_retry OR j.id<>nxt.job_id)) THEN
      v_state:='WAIT_ROUTINE'; v_detail:='Another ETL job is queued or active'; EXIT decision;
    END IF;
    IF (SELECT count(*) FROM public.agent_heartbeats h WHERE h.last_seen_at>v_now-interval '3 minutes')<>1
       OR NOT EXISTS(SELECT 1 FROM public.agent_heartbeats h WHERE h.hostname='ASUS-PN41' AND h.last_seen_at>v_now-interval '3 minutes' AND h.last_error IS NULL) THEN
      v_state:='PAUSED_WORKER'; v_detail:='Exactly one fresh healthy ASUS-PN41 heartbeat required'; EXIT decision;
    END IF;
    IF EXISTS(SELECT 1 FROM public.etl_jobs j WHERE j.finished_at>v_now-interval '60 seconds') THEN
      v_state:='WAIT_COOLDOWN'; v_detail:='60-second completion-based cooldown'; EXIT decision;
    END IF;
    IF NOT public.inv_company_probe_ok(nxt.company) THEN
      v_state:='PAUSED_PROBE'; v_detail:=format('No recent successful company probe: %s',nxt.company); EXIT decision;
    END IF;
    IF NOT v_retry AND EXISTS(
      SELECT 1 FROM public.v_inv_movement_job_diagnostics j
      WHERE j.company=nxt.company AND j.vreg_date=nxt.vreg_date::text AND j.run_key LIKE 'redo-journal-%' AND j.run_key<>nxt.run_key
    ) THEN
      v_state:='PAUSED_OTHER_REPLAY'; v_detail:='Another recovery identity exists for the same company/date'; EXIT decision;
    END IF;
    IF p_dry_run THEN
      v_state:=CASE WHEN v_retry THEN 'WOULD_RELEASE_RETRY' ELSE 'WOULD_ENQUEUE' END;
      v_detail:=format('%s %s',nxt.company,nxt.vreg_date); EXIT decision;
    END IF;
    IF v_retry THEN
      UPDATE public.etl_jobs SET not_before=v_now
      WHERE id=nxt.job_id AND status::text='queued' AND attempts=1 AND not_before='2026-12-11 12:00:00+00'::timestamptz;
      GET DIAGNOSTICS n_changed=ROW_COUNT;
      IF n_changed<>1 THEN RAISE EXCEPTION 'March 21 retry state changed; no release'; END IF;
      UPDATE app_private.inv_journal_recovery_control_20261210 SET retry_released_at=v_now WHERE singleton;
      v_state:='RETRY_RELEASED'; v_detail:='Released existing March 21 job once after scoped timeout correction';
    ELSE
      SELECT * INTO STRICT admission FROM public.enqueue_inv_movement_range(nxt.company,nxt.vreg_date,nxt.vreg_date,nxt.run_key,9,0,1,false,false);
      IF admission.action<>'ENQUEUED' THEN
        v_state:='PAUSED_ADMISSION'; v_detail:=format('Unexpected admission decision: %s',admission.action); EXIT decision;
      END IF;
      v_state:='ADMITTED'; v_detail:=format('%s %s',nxt.company,nxt.vreg_date);
    END IF;
  END decision;
  IF NOT p_dry_run THEN
    UPDATE app_private.inv_journal_recovery_control_20261210
    SET state=v_state,detail=v_detail,last_tick=v_now,
        enabled=CASE WHEN v_state LIKE 'PAUSED_%' OR v_state IN ('AWAITING_MANIFEST','READY_FOR_RECONCILIATION','EXPIRED') THEN false ELSE enabled END
    WHERE singleton;
  END IF;
  RETURN jsonb_build_object('state',v_state,'detail',v_detail,'known',n_known,'completed',n_done,'expected',ctl.expected_count,'dry_run',p_dry_run);
END $tick$;
REVOKE ALL ON FUNCTION app_private.tick_inv_journal_recovery_20261210(boolean) FROM PUBLIC, anon, authenticated, service_role;
