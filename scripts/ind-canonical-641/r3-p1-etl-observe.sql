-- #641 R3 P1 operational acceptance: READ-ONLY observation of the ETL window (about 05:50 to 09:20 IST on 2026-12-26).
-- Run once after about 09:30 IST (and optionally once at 06:30 IST). Changes nothing: no INSERT, UPDATE, DELETE, no function that writes.
-- Any ordinary SQL API or psql session can run it. The window is fixed: from 05:00 IST on 2026-12-26 up to the time of the run, so a late run still covers it.
-- Interpretation (all must hold):
--   A. every SOURCE_CHANGED_DETECTED row names its inputs (detail.changed_inputs not empty);
--   B. refreshes are at most one per 10 minutes (min_gap_s >= 600 for automatic refreshes);
--   C. no refresh without a preceding SOURCE_CHANGED_DETECTED (refresh_without_change = 0), except INITIAL, RETRY_AFTER_FAILURE, SCHEDULED (04:55 and 22:55 UTC) and MANUAL runs;
--   D. no failures (failed_refreshes = 0, consecutive_failures < 3); every refresh under 60 s (max_refresh_ms < 60000);
--   E. the control row is current: run_id equals the latest successful refresh, freshness_state is not stale.
-- If the ETL rewrote identical data, A and C simply show zero rows: that is the "identical rewrite caused no refresh" proof.
WITH w AS (SELECT timestamptz '2026-12-26 05:00+05:30' AS t0, now() AS t1),
ev AS (SELECT e.* FROM app_private.material_readiness_event e, w WHERE e.at >= w.t0 AND e.at <= w.t1),
ref AS (SELECT *, at - lag(at) OVER (ORDER BY at) AS gap FROM ev WHERE event = 'REFRESH'),
chg AS (SELECT * FROM ev WHERE event = 'SOURCE_CHANGED_DETECTED')
SELECT
  (SELECT count(*) FROM chg)                                                         AS source_changes_detected,
  (SELECT count(*) FROM chg WHERE coalesce(jsonb_array_length(detail->'changed_inputs'),0) = 0)            AS changes_without_named_inputs,
  (SELECT count(*) FROM ref)                                                         AS refreshes,
  (SELECT count(*) FROM ref WHERE outcome <> 'SUCCESS')                              AS failed_refreshes,
  (SELECT max(duration_ms) FROM ref)                                                 AS max_refresh_ms,
  (SELECT min(extract(epoch FROM gap))::int FROM ref WHERE reason NOT IN ('MANUAL','SCHEDULED')) AS min_gap_s,
  (SELECT count(*) FROM ref r WHERE r.reason = 'SOURCE_CHANGED'
      AND NOT EXISTS (SELECT 1 FROM chg c WHERE c.at <= r.at AND c.at > r.at - interval '30 minutes')) AS refresh_without_change,
  (SELECT consecutive_failures FROM app_private.material_readiness_control WHERE singleton)          AS consecutive_failures,
  (SELECT run_id FROM app_private.material_readiness_control WHERE singleton)                        AS control_run_id,
  (SELECT (app_private.material_readiness_status_v1())->>'freshness_state')                          AS freshness_state,
  (SELECT count(*) FROM cron.job_run_details WHERE jobid IN (81,82) AND status = 'failed' AND start_time >= (SELECT t0 FROM w)) AS cron_failures;
-- Detail rows (what changed, when, and the refresh that followed):
SELECT at, event, reason, outcome, duration_ms, left(detail::text, 300) AS detail
FROM app_private.material_readiness_event
WHERE at >= timestamptz '2026-12-26 05:00+05:30' ORDER BY at;
