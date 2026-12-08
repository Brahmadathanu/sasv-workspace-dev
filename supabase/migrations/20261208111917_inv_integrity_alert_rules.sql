-- Integrity exceptions on existing ETL monitoring. No notifier: exceptions are readable (service role) from
-- public.v_inv_integrity_exceptions and each hourly recovery pass appends any active exception set to the existing
-- app_private.inv_recovery_run log. External delivery is deliberately out of scope.
alter table app_private.inv_month_projection_dirty add column if not exists marked_at timestamptz not null default now();

create or replace function app_private.inv_integrity_exceptions()
returns table(rule text, severity text, detail jsonb)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  -- 1 unrecovered extraction failures: a FAILED receipt in the last 7 days with no later SUCCESS for the same company/day
  return query
    select 'UNRECOVERED_EXTRACTION_FAILURE', 'high',
           jsonb_build_object('company',r.company,'date',r.vreg_date,'failed_at',max(r.created_at),'attempts',count(*))
    from public.inv_movement_receipt r
    where r.outcome='FAILED' and r.created_at>now()-interval '7 days'
      and not exists (select 1 from public.inv_movement_receipt s where s.company=r.company and s.vreg_date=r.vreg_date
                      and s.outcome='SUCCESS' and s.created_at>r.created_at)
    group by r.company,r.vreg_date having max(r.created_at)<now()-interval '24 hours';
  -- 2 missing reporting coverage in any company, and lag in the company whose FY contains today
  return query
    select 'MISSING_REPORTING_COVERAGE', case when h.failed_days>0 or h.unavailable_days>0 then 'high' else 'medium' end,
           jsonb_build_object('company',h.company,'failed_days',h.failed_days,'unavailable_days',h.unavailable_days,
                              'complete_days',h.complete_days,'expected_days',h.expected_days,'days_behind',h.days_behind)
    from public.v_inv_movement_etl_health h
    where h.failed_days>0 or h.unavailable_days>0
       or (h.complete_days<h.expected_days and h.last_complete_day is distinct from least(h.fy_to,today-1))
       or (today between h.fy_from and h.fy_to and h.days_behind>2);
  -- 3 stale dispositions (fingerprint no longer matches its dependencies, the line is unchanged)
  return query
    select 'STALE_DEMAND_DISPOSITIONS', 'high', jsonb_build_object('rows',count(*),'sample',(array_agg(s.line_key order by s.line_key))[1:5])
    from public.inv_movement_demand_scope s
    join public.inv_movement_line l using(company,voucher_guid,line_key,voucher_date,line_hash)
    where s.master_hash <> public.inv_movement_scope_master_hash(l.tally_item_name,s.affected_items||s.evidence_item_ids,s.category_code,s.group_code)
    having count(*)>0;
  -- 4 overdue projection publication
  return query
    select 'OVERDUE_PROJECTION_PUBLICATION', 'high', jsonb_build_object('dirty_months',count(*),'oldest',min(d.marked_at))
    from app_private.inv_month_projection_dirty d having count(*)>0 and min(d.marked_at)<now()-interval '15 minutes';
  return query
    select 'OVERDUE_PROJECTION_PUBLICATION', 'high', jsonb_build_object('calendar_month',c.calendar_month,'rebuild_all',c.rebuild_all,'published_at',c.published_at)
    from app_private.inv_month_projection_control c
    where (c.rebuild_all or c.calendar_month is distinct from date_trunc('month',now() at time zone 'Asia/Kolkata')::date)
      and c.published_at<now()-interval '15 minutes';
  -- 5 failed projection refresh (latest cron run for the refresh job failed, or no run in 20 minutes)
  return query
    select 'PROJECTION_REFRESH_FAILED', 'high', jsonb_build_object('status',d.status,'started',d.start_time,'message',left(d.return_message,200))
    from (select d.* from cron.job j join cron.job_run_details d on d.jobid=j.jobid
          where j.jobname='inv_preview_material_month_refresh' order by d.start_time desc limit 1) d
    where d.status='failed' or d.start_time<now()-interval '20 minutes';
  -- 6 reporting freshness: any of the last 8 reporting days without a successful receipt for the active company
  return query
    select 'REPORTING_FRESHNESS_FAILURE', 'high', jsonb_build_object('missing_days',count(*),'dates',array_agg(e.reporting_date order by e.reporting_date))
    from (select today-o reporting_date from generate_series(1,8) o) e
    join public.inv_movement_company c on c.active and e.reporting_date between c.fy_from and c.fy_to
    where not exists (select 1 from public.v_inv_movement_receipted_day b where b.company=c.company and b.extract_date=e.reporting_date and b.last_attempt_status='SUCCESS')
    having count(*)>0;
end $$;
revoke all on function app_private.inv_integrity_exceptions() from public, anon, authenticated;
grant execute on function app_private.inv_integrity_exceptions() to service_role;

create or replace view public.v_inv_integrity_exceptions with (security_invoker=true) as
  select * from app_private.inv_integrity_exceptions();
revoke all on public.v_inv_integrity_exceptions from public, anon, authenticated;
grant select on public.v_inv_integrity_exceptions to service_role;

create or replace function app_private.record_inv_integrity_exceptions()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare e jsonb; last_e jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('rule',rule,'severity',severity,'detail',detail) order by rule),'[]'::jsonb)
    into e from app_private.inv_integrity_exceptions();
  select r.result->'integrity_exceptions' into last_e from app_private.inv_recovery_run r
   where r.result ? 'integrity_exceptions' order by r.checked_at desc limit 1;
  if jsonb_array_length(e)>0 or (last_e is not null and jsonb_array_length(last_e)>0) then
    insert into app_private.inv_recovery_run(result) values (jsonb_build_object('integrity_exceptions',e,'cleared',jsonb_array_length(e)=0));
  end if;
  return e;
end $$;
revoke all on function app_private.record_inv_integrity_exceptions() from public, anon, authenticated;
-- hourly recovery pass also records exceptions (cron job 75, existing schedule)
select cron.alter_job(75, command := 'select app_private.recover_inv_extraction(), app_private.record_inv_integrity_exceptions()');
