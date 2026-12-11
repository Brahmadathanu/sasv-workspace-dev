-- Install after the reviewed performance recovery migration. The new job starts paused.
CREATE TABLE app_private.ei_alerts_dispatch_receipt (
 tick_started_at timestamptz PRIMARY KEY,
 elapsed_ms numeric NOT NULL,
 attempts jsonb NOT NULL
);
ALTER TABLE app_private.ei_alerts_dispatch_receipt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.ei_alerts_dispatch_receipt FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION app_private.ei_alerts_reporting_signals(p_closed_bucket timestamptz)
RETURNS TABLE(area text, source_transition_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog,pg_temp
AS $source$
 WITH accepted AS MATERIALIZED (
   SELECT job_type,params,finished_at
   FROM public.etl_jobs
   WHERE status='done' AND finished_at>p_closed_bucket-interval '2 days'
     AND finished_at<=p_closed_bucket AND params->>'validation_status'='ACCEPTED'
     AND job_type IN ('UPSERT_VREG_SALES','PARSE_GROUP_OUTSTANDING','PARSE_STOCK',
       'FINALIZE_FG_TRANSFER_SNAPSHOT','PARSE_RM_STOCK_SNAPSHOT','PARSE_RM_RMS_STOCK_SNAPSHOT',
       'PARSE_PLM_STOCK_SNAPSHOT','PARSE_CONSUMABLES_STOCK_SNAPSHOT','PARSE_FUEL_STOCK_SNAPSHOT')
 ), reports AS MATERIALIZED (
   SELECT j.jobname,max(r.end_time) AS end_time
   FROM (SELECT jobid,status,end_time FROM cron.job_run_details ORDER BY runid DESC LIMIT 8192) r
   JOIN cron.job j USING (jobid)
   WHERE r.status='succeeded' AND r.end_time>p_closed_bucket-interval '2 days'
     AND r.end_time<=p_closed_bucket AND j.jobname IN ('refresh_sales_monthly_0315_IST','maybe_push_stock_HALF_HOURLY_IST',
     'maybe_push_stock_CATCHUP_IST_2355','refresh_mv_tally_fg_transfer_snapshot_latest',
     'refresh_mv_production_priority_queue_current_month_every_4h')
   GROUP BY j.jobname
 ), current_snapshot AS (
   SELECT (SELECT max(as_of_date) FROM public.sku_stock_snapshot) stock_date,
          (SELECT max(as_of_date) FROM public.tally_group_outstanding_snapshot
            WHERE group_name='Sundry Debtors') finance_date
 ), domain_events(area, event_at) AS (
   SELECT 'SALES',max(finished_at) FROM accepted WHERE job_type='UPSERT_VREG_SALES'
   UNION ALL SELECT 'SALES',end_time FROM reports WHERE jobname='refresh_sales_monthly_0315_IST'
   UNION ALL SELECT 'FINANCE',max(a.finished_at) FROM accepted a CROSS JOIN current_snapshot s
     WHERE a.job_type='PARSE_GROUP_OUTSTANDING' AND a.params->>'group_name'='Sundry Debtors'
       AND a.params->>'as_of_date'=s.finance_date::text
   UNION ALL SELECT 'FINISHED_GOODS',max(r.end_time)
     FROM reports r CROSS JOIN current_snapshot s
     WHERE r.jobname IN ('maybe_push_stock_HALF_HOURLY_IST','maybe_push_stock_CATCHUP_IST_2355')
       AND EXISTS (SELECT FROM accepted a WHERE a.job_type='PARSE_STOCK'
         AND a.params->>'as_of_date'=s.stock_date::text AND a.finished_at<=r.end_time)
   UNION ALL SELECT 'FINISHED_GOODS',max(r.end_time) FROM reports r
     WHERE r.jobname='refresh_mv_tally_fg_transfer_snapshot_latest'
       AND EXISTS (SELECT FROM accepted a WHERE a.job_type='FINALIZE_FG_TRANSFER_SNAPSHOT'
         AND a.finished_at<=r.end_time)
   UNION ALL SELECT 'FINISHED_GOODS',max(closed_at) FROM public.forecast_run
     WHERE module_slot='baseline' AND status='OK' AND closed_at>p_closed_bucket-interval '2 days'
       AND closed_at<=p_closed_bucket
   UNION ALL SELECT 'MATERIALS',max(finished_at) FROM accepted
     WHERE job_type IN ('PARSE_RM_STOCK_SNAPSHOT','PARSE_RM_RMS_STOCK_SNAPSHOT',
       'PARSE_PLM_STOCK_SNAPSHOT','PARSE_CONSUMABLES_STOCK_SNAPSHOT','PARSE_FUEL_STOCK_SNAPSHOT')
   UNION ALL SELECT 'PRODUCTION',end_time FROM reports
     WHERE jobname='refresh_mv_production_priority_queue_current_month_every_4h'
 )
 SELECT domain_events.area,max(event_at) FROM domain_events GROUP BY domain_events.area;
$source$;
REVOKE ALL ON FUNCTION app_private.ei_alerts_reporting_signals(timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION app_private.ei_alerts_dispatch(p_limit integer DEFAULT 6)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog,pg_temp
AS $dispatch$
DECLARE
 started timestamptz := clock_timestamp();
 minute_slot timestamptz := date_trunc('minute',started);
 closed_bucket timestamptz := date_bin(interval '15 minutes',started,timestamptz '2000-01-01 UTC');
 ist_midnight timestamptz := date_trunc('day',started AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
 x record;
 attempted_at timestamptz;
 result_status text;
 receipt jsonb := '[]'::jsonb;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN
   RAISE EXCEPTION 'Reporting dispatcher denied' USING ERRCODE='42501';
 END IF;
 IF p_limit IS NULL OR p_limit<1 OR p_limit>6 THEN
   RAISE EXCEPTION 'Dispatcher limit must be 1 to 6' USING ERRCODE='22023';
 END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended('ei_alerts_dispatch',0)) THEN
   RETURN jsonb_build_object('status','BUSY','attempts',receipt);
 END IF;
 FOR x IN
   WITH domains(area,target,lease) AS (VALUES
     ('SALES','role:ei-lens-sales',interval '2 hours'),
     ('FINANCE','role:ei-lens-finance',interval '8 hours'),
     ('FINISHED_GOODS','role:ei-lens-finished-goods',interval '4 hours'),
     ('MATERIALS','role:ei-lens-materials',interval '8 hours'),
     ('PRODUCTION','role:ei-lens-production',interval '45 minutes')
   ), access AS MATERIALIZED (
     SELECT user_id,array_agg(target) AS rights FROM public.user_permissions_canonical
     WHERE (can_view OR can_edit) AND target IN ('module:executive-mis-dashboard','role:ei-lens-alerts',
       'role:ei-lens-sales','role:ei-lens-finance','role:ei-lens-finished-goods','role:ei-lens-materials','role:ei-lens-production')
     GROUP BY user_id
   ), eligible AS MATERIALIZED (
     SELECT u.id,a.rights,concat('v1:',
       (EXISTS(SELECT FROM public.external_reviewer_access_subject e WHERE e.user_id=u.id))::text,':',
       encode(sha256(convert_to(public.app_get_permissions_core(u.id)::text,'UTF8')),'hex')) AS scope_token
     FROM access a JOIN auth.users u ON u.id=a.user_id
     WHERE a.rights @> ARRAY['module:executive-mis-dashboard','role:ei-lens-alerts']::text[]
       AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous,false)
       AND coalesce(u.banned_until,'-infinity'::timestamptz)<=started
   ), source_signals AS MATERIALIZED (
     SELECT * FROM app_private.ei_alerts_reporting_signals(closed_bucket)
   ), due AS (
     SELECT e.id,d.area,d.lease,s.published_at,s.last_attempt_at,
       CASE WHEN s.actor IS NULL OR s.scope_token IS DISTINCT FROM e.scope_token THEN 0
            WHEN s.valid_until<=started OR s.last_status='FAILED' THEN 1 ELSE 2 END AS priority
     FROM eligible e JOIN domains d ON d.target=ANY(e.rights)
     LEFT JOIN app_private.ei_alerts_status s ON s.actor=e.id AND s.area=d.area
     LEFT JOIN source_signals w ON w.area=d.area
     WHERE (s.last_slot IS NULL OR s.last_slot<minute_slot)
       AND (s.last_status IS DISTINCT FROM 'FAILED' OR s.last_attempt_at<=started-interval '3 minutes')
       AND (s.actor IS NULL OR s.scope_token IS DISTINCT FROM e.scope_token OR s.last_status='FAILED'
         OR s.computed_at<ist_midnight OR w.source_transition_at>s.computed_at OR s.valid_until<=started
         OR (s.valid_until<ist_midnight+interval '1 day' AND s.valid_until<=started+interval '6 minutes'))
   )
   SELECT * FROM due ORDER BY priority,published_at NULLS FIRST,last_attempt_at NULLS FIRST,area,id LIMIT p_limit
 LOOP
   EXIT WHEN clock_timestamp()>=started+interval '22 seconds';
   attempted_at := clock_timestamp();
   result_status := app_private.ei_alerts_refresh(x.id,x.area,minute_slot,started+x.lease);
   receipt := receipt||jsonb_build_array(jsonb_build_object('actor',x.id,'area',x.area,'status',result_status,
     'ms',round(extract(epoch FROM clock_timestamp()-attempted_at)*1000,2)));
 END LOOP;
 IF jsonb_array_length(receipt)>0 THEN
   INSERT INTO app_private.ei_alerts_dispatch_receipt
     VALUES (started,round(extract(epoch FROM clock_timestamp()-started)*1000,2),receipt);
   DELETE FROM app_private.ei_alerts_dispatch_receipt WHERE tick_started_at IN (
     SELECT tick_started_at FROM app_private.ei_alerts_dispatch_receipt ORDER BY tick_started_at DESC OFFSET 128
   );
 END IF;
 RETURN jsonb_build_object('status','COMPLETE','attempts',receipt);
END;
$dispatch$;
REVOKE ALL ON FUNCTION app_private.ei_alerts_dispatch(integer) FROM PUBLIC,anon,authenticated,service_role;

DO $install_job$
DECLARE job_id bigint;
BEGIN
 IF EXISTS(SELECT FROM cron.job WHERE jobname='ei_r8_management_alerts_dispatch') THEN
   RAISE EXCEPTION 'Management Alerts dispatcher already registered';
 END IF;
 job_id := cron.schedule('ei_r8_management_alerts_dispatch','* * * * *','SELECT app_private.ei_alerts_dispatch(6);');
 PERFORM cron.alter_job(job_id,active=>false);
END;
$install_job$;
