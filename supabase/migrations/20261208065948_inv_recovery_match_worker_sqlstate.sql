create or replace function app_private.recover_inv_extraction()
returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
  pending integer;
  admitted integer := 0;
  probed integer := 0;
  blocked integer := 0;
  r record;
  choice text;
  recovery_key text;
  summary jsonb;
begin
  if not pg_try_advisory_xact_lock(60120261205) then
    summary := jsonb_build_object('decision', 'ADMISSION_LOCK_BUSY');
    insert into app_private.inv_recovery_run(result) values(summary);
    return summary;
  end if;

  -- Start after the comprehensive morning ETL. Share its worker and
  -- the existing canonical coordinator's admission lock and queue cap.
  select count(*) into pending
  from public.etl_jobs j
  where j.params->>'request_path'='inv_movement_upsert.xml'
    and j.status in ('queued','in_progress');

  for r in
    with registered as (
      select d.reporting_at::date reporting_date,min(c.company) company
      from public.inv_movement_company c
      cross join lateral generate_series(c.fy_from,least(c.fy_to,today-1),interval '1 day') d(reporting_at)
      where c.active
      group by 1 having count(*)=1
    ), targets as (
      select a.company,a.reporting_date,
        case when a.reporting_date between today-48 and today-46
             then a.reporting_date+45 else today end cycle
      from registered a
      where a.reporting_date >= today-48
         or not exists(select 1 from public.v_inv_movement_covered_day b
                       where b.company=a.company and b.day=a.reporting_date)
    )
    select t.*, j.job_status, j.finished_at, j.failure_code, j.failure_reason,
           exists(select 1 from public.v_inv_movement_job_diagnostics a
                  where a.template='inv_movement_upsert' and a.company=t.company
                    and a.vreg_date=t.reporting_date::text
                    and a.run_key='redo-recovery-'||to_char(t.cycle,'YYYYMMDD')) recovery_exists
    from targets t
    left join lateral (
      select j.job_status,j.finished_at,j.failure_code,j.failure_reason
      from public.v_inv_movement_job_diagnostics j
      where j.template='inv_movement_upsert' and j.company=t.company
        and j.vreg_date=t.reporting_date::text
        and j.created_at >= t.cycle::timestamp at time zone 'Asia/Kolkata'
      order by j.created_at desc,j.job_id desc limit 1
    ) j on true
    where not exists (
      select 1 from public.inv_movement_receipt a
      where a.action='upsert' and a.company=t.company and a.vreg_date=t.reporting_date
        and a.outcome='SUCCESS' and a.source_hash is not null
        and a.started_at >= t.cycle::timestamp at time zone 'Asia/Kolkata'
    )
    and not exists (
      select 1 from public.v_inv_movement_job_diagnostics a
      where a.template='inv_movement_upsert' and a.company=t.company
        and a.vreg_date=t.reporting_date::text and a.job_status in ('queued','in_progress')
    )
    and not exists (
      select 1 from public.inv_movement_extract_batch b
      where b.company=t.company and b.extract_date=t.reporting_date
        and b.last_attempt_status='FAILED'
        and b.last_attempt_error_code in
          ('PARSE_ERROR','SOURCE_INVALID','SOURCE_PERIOD_MISMATCH','SOURCE_COMPANY_MISMATCH')
    )
    order by (t.reporting_date >= today-8) desc,t.reporting_date
  loop
    exit when admitted >= 8 or pending >= 60;
    if not public.inv_company_probe_ok(r.company) then
      if probed < 2 and not exists (
        select 1 from public.v_inv_movement_job_diagnostics j
        where j.template='inv_company_probe' and j.company=r.company
          and (j.run_key='recovery-probe-'||to_char(today,'YYYYMMDD')
               or j.job_status in ('queued','in_progress')
               or j.finished_at > now()-interval '60 minutes')
      ) then
        perform public.enqueue_inv_company_probe(r.company,'recovery-probe-'||to_char(today,'YYYYMMDD'));
        probed := probed+1;
      end if;
      blocked := blocked+1;
    elsif not r.recovery_exists and (r.job_status is null or (
         r.job_status='error' and r.finished_at <= now()-interval '60 minutes'
         and (r.failure_code in ('ConnectTimeout','ReadTimeout','ConnectionError','Timeout')
           or (r.failure_code='APIError' and r.failure_reason ~ '(^|[^0-9])57014([^0-9]|$)')))) then
      recovery_key := 'redo-recovery-'||to_char(r.cycle,'YYYYMMDD');
      select e.action into choice from public.enqueue_inv_movement_range(
        r.company,r.reporting_date,r.reporting_date,recovery_key,
        case when r.reporting_date >= today-8 then 8 else 9 end,0,60,false,false
      ) e;
      if choice='ENQUEUED' then
        admitted := admitted+1;
        pending := pending+1;
      end if;
    else
      blocked := blocked+1;
    end if;
  end loop;

  summary := jsonb_build_object('admitted',admitted,'probed',probed,
      'blocked_review_or_probe',blocked,'pending_after_admission',pending);
  insert into app_private.inv_recovery_run(result) values(summary);
  delete from app_private.inv_recovery_run where checked_at < now()-interval '90 days';
  return summary;
end;
$$;
