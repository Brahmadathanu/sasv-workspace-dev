-- Stage under Approval B. Call in dry-run mode before scheduling writes.
-- Existing cron 72 owns the newest 8 reporting dates; this coordinator covers dates 9 to 45.
-- Use a fixed cutoff for dry-run April boundary verification.
create function public.inv_movement_enqueue_retrospective(
  p_cutoff date default (now() at time zone 'Asia/Kolkata')::date-1,
  p_dry_run boolean default true
) returns table(reporting_date date,expected_company text,decision text)
language plpgsql set search_path = pg_catalog, public as $$
declare
  target record;
  v_pending integer;
  v_run_key text := 'redo-retro45-' || to_char(p_cutoff,'YYYYMMDD');
  probe_key text := 'retro45-probe-' || to_char(p_cutoff,'YYYYMMDD');
begin
  if p_cutoff is null or p_dry_run is null or p_cutoff >= (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Retrospective scheduling requires a completed IST reporting date';
  end if;
  if not p_dry_run and p_cutoff <> (now() at time zone 'Asia/Kolkata')::date-1 then
    raise exception 'Live retrospective admission requires yesterday as cutoff';
  end if;
  if not p_dry_run and not pg_try_advisory_xact_lock(60120261205) then
    raise exception 'Inventory queue admission lock busy';
  end if;

  select count(*) into v_pending from public.etl_jobs j
  where j.job_type='FETCH_XML' and j.params->>'request_path'='inv_movement_upsert.xml'
    and j.status in ('queued','in_progress');

  for target in
    select p_cutoff-o as candidate_date, count(c.company) matches,min(c.company) company
    from generate_series(8,44) o
    left join public.inv_movement_company c on c.active and p_cutoff-o between c.fy_from and c.fy_to
    group by o order by o desc
  loop
    reporting_date := target.candidate_date;
    expected_company := target.company;
    if target.matches <> 1 then
      decision := 'COMPANY_REGISTRATION_REQUIRED';
    elsif exists (
      select 1 from public.v_inv_movement_job_diagnostics j
      where j.template='inv_movement_upsert' and j.company=target.company
        and j.vreg_date=target.candidate_date::text and j.job_status in ('queued','in_progress')
    ) then
      decision := 'PENDING';
    elsif exists (
      select 1 from public.inv_movement_receipt r
      where r.action='upsert' and r.company=target.company and r.vreg_date=target.candidate_date
        and r.run_key=v_run_key and r.outcome='SUCCESS'
    ) then
      decision := 'ALREADY_SUCCEEDED';
    elsif exists (
      select 1 from public.v_inv_movement_job_diagnostics j
      where j.template='inv_movement_upsert' and j.company=target.company
        and j.vreg_date=target.candidate_date::text and j.run_key=v_run_key
    ) then
      decision := 'ATTEMPT_EXISTS_REVIEW';
    elsif exists (
      select 1 from public.inv_movement_extract_batch b
      where b.company=target.company and b.extract_date=target.candidate_date
        and b.last_attempt_status='FAILED'
        and b.last_attempt_error_code in ('PARSE_ERROR','SOURCE_INVALID','SOURCE_PERIOD_MISMATCH','SOURCE_COMPANY_MISMATCH')
    ) then
      decision := 'DETERMINISTIC_FAILURE_REVIEW';
    elsif not public.inv_company_probe_ok(target.company) then
      if not p_dry_run and not exists (
        select 1 from public.v_inv_movement_job_diagnostics j
        where j.template='inv_company_probe' and j.company=target.company
          and (j.run_key=probe_key or j.job_status in ('queued','in_progress'))
      ) then
        perform public.enqueue_inv_company_probe(target.company,probe_key);
      end if;
      decision := 'WAIT_FOR_PROBE';
    elsif v_pending >= 60 then
      decision := 'QUEUE_THROTTLED';
    else
      select e.action into decision
      from public.enqueue_inv_movement_range(
        target.company,target.candidate_date,target.candidate_date,v_run_key,9,0,60,p_dry_run,false
      ) e;
      if decision in ('WOULD_ENQUEUE','ENQUEUED') then v_pending := v_pending+1; end if;
    end if;
    return next;
  end loop;
end
$$;
revoke all on function public.inv_movement_enqueue_retrospective(date,boolean) from public, anon, authenticated;
grant execute on function public.inv_movement_enqueue_retrospective(date,boolean) to service_role;

-- Candidate activation after worker-load and failure-path acceptance.
-- 06:05, 06:25, 07:05 and 07:25 IST.
-- SELECT cron.schedule('inv_movement_retrospective_45d', '35,55 0,1 * * *',
--   $job$SELECT * FROM public.inv_movement_enqueue_retrospective(p_dry_run=>false)$job$);
-- Configure additional minutes explicitly if operations selects a different admission window.
-- Keep cron 51, 70, 71 and 72 and their definitions intact.
