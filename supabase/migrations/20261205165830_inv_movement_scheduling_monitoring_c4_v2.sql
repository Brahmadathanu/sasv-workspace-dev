-- Applied to production 2026-12-05 (registered version 20261205165830). Source of truth: docs/inventory-consumption-integrity/prepared/PREPARED_C4_historical_enqueue_and_health.sql
-- PREPARED (NOT APPLIED) — Package C4 v2: server-controlled scheduling, monitoring, diagnostics. Requires C2 v2.
-- Jobs are ordinary FETCH_XML rows whose request_path is an inventory dispatch template
-- (inv_movement_upsert.xml | inv_company_probe.xml | inv_movement_census.xml); the already-running agent's
-- FETCH_XML worker subprocess executes them from freshly loaded files, so no agent restart is needed.
-- Creating these functions is part of the schema approval; CALLING enqueue_* with p_dry_run=>false is Gate 3.

create or replace function public.inv_company_probe_ok(p_company text)
returns boolean language sql stable set search_path = pg_catalog, public as $$
  select exists (select 1 from public.inv_movement_receipt r
                 where r.action = 'probe' and r.outcome = 'SUCCESS' and r.company = p_company
                   and r.created_at > now() - interval '6 hours')
$$;

-- Probe = one-day Voucher Register request for the company (first Sunday of its FY: small payload).
create or replace function public.enqueue_inv_company_probe(p_company text, p_run_key text, p_not_before timestamptz default now())
returns uuid language plpgsql set search_path = pg_catalog, public as $$
declare b record; d date; v_id uuid; v_ck text := regexp_replace(p_company, '[^A-Za-z0-9]+', '_', 'g');
begin
  select * into b from public.inv_company_fy_bounds(p_company);
  d := b.fy_from + 7; d := d + ((7 - extract(dow from d)::int) % 7);
  insert into public.etl_jobs(job_type, params, priority, idempotency_key, not_before)
  values ('FETCH_XML', jsonb_build_object('request_path','inv_company_probe.xml','save_key','inv-movement/'||v_ck||'/probe.dispatch',
          'tokens', jsonb_build_object('company', p_company, 'probe_date', d::text, 'vreg_date', d::text, 'run_key', p_run_key)),
          8, 'inv_probe:'||v_ck||'|run='||p_run_key, p_not_before)
  returning id into v_id;
  return v_id;
end $$;

-- Census (aggregate-only, no raw vouchers stored): up to 12 dates per call.
create or replace function public.enqueue_inv_census(p_company text, p_dates date[], p_run_key text, p_local_file boolean default false)
returns int language plpgsql set search_path = pg_catalog, public as $$
declare b record; d date; n int := 0; v_ck text := regexp_replace(p_company, '[^A-Za-z0-9]+', '_', 'g');
begin
  select * into b from public.inv_company_fy_bounds(p_company);
  if coalesce(array_length(p_dates,1),0) > 12 then raise exception 'at most 12 census dates per call'; end if;
  foreach d in array p_dates loop
    if d < b.fy_from or d > b.fy_to or d >= current_date then raise exception 'CENSUS_DATE_INVALID: % for %', d, p_company; end if;
    insert into public.etl_jobs(job_type, params, priority, idempotency_key, not_before)
    values ('FETCH_XML', jsonb_build_object('request_path','inv_movement_census.xml','save_key','inv-movement/'||v_ck||'/'||d||'.census.dispatch',
            'tokens', jsonb_strip_nulls(jsonb_build_object('company', p_company, 'vreg_date', d::text, 'run_key', p_run_key,
                       'local_file', case when p_local_file then 'voucher_register_'||d::text||'.xml' end))),
            9, 'inv_census:'||v_ck||':'||d::text||'|run='||p_run_key, now() + make_interval(secs => 60 * (n + 1)))
    on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Historical/daily range enqueue (dry-run by default).
create or replace function public.enqueue_inv_movement_range(
  p_company text, p_from date, p_to date, p_run_key text,
  p_priority int default 9, p_stagger_seconds int default 90, p_max_queue int default 500,
  p_dry_run boolean default true, p_skip_probe boolean default false)
returns table(vreg_date date, action text, idempotency_key text, not_before timestamptz)
language plpgsql set search_path = pg_catalog, public as $$
declare b record; v_queued int; v_i int := 0; d date; k text; v_ck text;
begin
  select * into b from public.inv_company_fy_bounds(p_company);
  if p_from < b.fy_from or p_to > b.fy_to or p_from > p_to then
    raise exception 'RANGE_OUTSIDE_COMPANY_FY: % [% .. %] not within % .. %', p_company, p_from, p_to, b.fy_from, b.fy_to; end if;
  if p_to >= current_date then raise exception 'RANGE_INCLUDES_INCOMPLETE_DAY: p_to must be before today (%)', current_date; end if;
  if p_run_key is null or btrim(p_run_key) = '' then raise exception 'run key required'; end if;
  if not p_skip_probe and not public.inv_company_probe_ok(p_company) then
    raise exception 'COMPANY_NOT_PROBED: run enqueue_inv_company_probe and wait for a SUCCESS receipt for % first', p_company; end if;
  select count(*) into v_queued from public.etl_jobs j
   where j.job_type = 'FETCH_XML' and j.params->>'request_path' = 'inv_movement_upsert.xml' and j.status in ('queued','in_progress');
  if v_queued >= p_max_queue then raise exception 'QUEUE_THROTTLE: % inventory jobs already pending', v_queued; end if;
  v_ck := regexp_replace(p_company, '[^A-Za-z0-9]+', '_', 'g');
  for d in select g::date from generate_series(p_from, p_to, interval '1 day') g loop
    k := 'inv_mov:' || v_ck || ':' || d::text || '|run=' || p_run_key;
    vreg_date := d; idempotency_key := k; not_before := null;
    if exists (select 1 from public.inv_movement_extract_batch x where x.company = p_company and x.extract_date = d and x.status = 'COMPLETE')
       and p_run_key not like 'redo%' then
      action := 'SKIP_COMPLETE';
    elsif exists (select 1 from public.etl_jobs j where j.idempotency_key = k) then
      action := 'SKIP_ALREADY_ENQUEUED';
    elsif v_queued + v_i >= p_max_queue then
      action := 'SKIP_THROTTLED';
    else
      v_i := v_i + 1;
      not_before := now() + make_interval(secs => v_i * p_stagger_seconds);
      action := case when p_dry_run then 'WOULD_ENQUEUE' else 'ENQUEUED' end;
      if not p_dry_run then
        insert into public.etl_jobs(job_type, params, priority, idempotency_key, not_before)
        values ('FETCH_XML', jsonb_build_object('request_path','inv_movement_upsert.xml','save_key','inv-movement/'||v_ck||'/'||d::text||'.dispatch',
                'tokens', jsonb_build_object('company', p_company, 'vreg_date', d::text, 'run_key', p_run_key)),
                p_priority, k, not_before);
      end if;
    end if;
    return next;
  end loop;
end $$;

create or replace function public.inv_movement_missing_days(p_company text)
returns table(missing_day date) language sql stable set search_path = pg_catalog, public as $$
  select g::date from public.inv_company_fy_bounds(p_company) b,
         generate_series(b.fy_from, least(b.fy_to, current_date - 1), interval '1 day') g
  where not exists (select 1 from public.inv_movement_extract_batch x
                    where x.company = p_company and x.extract_date = g::date and x.status = 'COMPLETE')
$$;

create or replace view public.v_inv_movement_etl_health with (security_invoker = true) as
select c.company, c.fy_from, c.fy_to,
       min(b.extract_date) filter (where b.status = 'COMPLETE') as first_complete_day,
       max(b.extract_date) filter (where b.status = 'COMPLETE') as last_complete_day,
       count(*) filter (where b.status = 'COMPLETE') as complete_days,
       (least(c.fy_to, current_date - 1) - c.fy_from + 1) as expected_days,
       count(*) filter (where b.status = 'FAILED') as failed_days,
       count(*) filter (where b.status = 'UNAVAILABLE') as unavailable_days,
       (current_date - 1) - max(b.extract_date) filter (where b.status = 'COMPLETE') as days_behind,
       max(b.last_success_at) as last_success_at, max(b.last_attempt_at) as last_attempt_at,
       sum(b.lines_stored) filter (where b.status = 'COMPLETE') as lines_stored,
       sum(b.lines_evidence_only) filter (where b.status = 'COMPLETE') as lines_evidence_only,
       sum(b.unclassified_lines) filter (where b.status = 'COMPLETE') as unclassified_lines,
       sum(b.unmapped_relevant_lines) filter (where b.status = 'COMPLETE') as unmapped_relevant_lines,
       sum(b.norm_issue_lines) filter (where b.status = 'COMPLETE') as norm_issue_lines,
       (select count(*) from public.etl_jobs j where j.job_type = 'FETCH_XML' and j.params->>'request_path' like 'inv\_%'
          and j.status in ('queued','in_progress') and j.params->'tokens'->>'company' = c.company) as pending_jobs
from public.inv_movement_company c
left join public.inv_movement_extract_batch b on b.company = c.company
where c.active group by c.company, c.fy_from, c.fy_to;

-- Remote-operator view: every inventory job with its receipt (failure reason, counts, parser version).
create or replace view public.v_inv_movement_job_diagnostics with (security_invoker = true) as
select j.id as job_id, j.status as job_status, j.attempts, j.created_at, j.started_at, j.finished_at, j.priority, j.not_before,
       replace(j.params->>'request_path', '.xml', '') as template, j.params->'tokens'->>'company' as company,
       j.params->'tokens'->>'vreg_date' as vreg_date, j.params->'tokens'->>'run_key' as run_key,
       left(j.error_text, 300) as job_error, r.id as receipt_id, r.outcome as receipt_outcome, r.parser_version,
       r.validation_outcome, r.vouchers_seen, r.lines_parsed, r.lines_stored, r.lines_evidence_only, r.unclassified_lines,
       r.unmapped_relevant_lines, r.norm_issue_lines, r.moved_vouchers, r.failure_code, r.failure_reason, r.host,
       r.started_at as receipt_started_at, r.finished_at as receipt_finished_at
from public.etl_jobs j
left join lateral (select * from public.inv_movement_receipt x
                   where x.company = j.params->'tokens'->>'company' and x.run_key = j.params->'tokens'->>'run_key'
                     and x.vreg_date = (j.params->'tokens'->>'vreg_date')::date
                   order by x.id desc limit 1) r on true
where j.job_type = 'FETCH_XML' and j.params->>'request_path' like 'inv\_%';

create or replace view public.v_inv_movement_queue with (security_invoker = true) as
select replace(params->>'request_path','.xml','') as template, status::text as status, count(*) as jobs,
       min(created_at) as oldest, max(finished_at) as latest_finish
from public.etl_jobs where job_type = 'FETCH_XML' and params->>'request_path' like 'inv\_%' group by 1,2;

-- Parity of movement-derived RM/PM issues vs the legacy tally_rm_pm_issues_snapshot (original UOM units).
create or replace view public.v_inv_rm_pm_issue_parity with (security_invoker = true) as
with legacy as (
  select date_trunc('month', voucher_date)::date as month_start, material_item_name as item, material_uom as uom,
         sum(material_qty_value) as legacy_qty
  from public.tally_rm_pm_issues_snapshot group by 1,2,3),
canon as (
  select date_trunc('month', voucher_date)::date as month_start, tally_item_name as item, uom_orig as uom,
         sum(consumption_sign * qty_orig) as canon_qty
  from public.inv_movement_line
  where item_category_code in ('RM','PM') and consumption_sign <> 0 group by 1,2,3)
select coalesce(l.month_start, c.month_start) as month_start, coalesce(l.item, c.item) as item,
       coalesce(l.uom, c.uom) as uom, l.legacy_qty, c.canon_qty, coalesce(c.canon_qty,0) - coalesce(l.legacy_qty,0) as diff
from legacy l full join canon c on c.month_start = l.month_start and c.item = l.item and c.uom is not distinct from l.uom;

revoke all on function public.inv_company_probe_ok(text), public.enqueue_inv_company_probe(text,text,timestamptz),
  public.enqueue_inv_census(text,date[],text,boolean), public.enqueue_inv_movement_range(text,date,date,text,int,int,int,boolean,boolean),
  public.inv_movement_missing_days(text) from public, anon, authenticated;
grant execute on function public.inv_company_probe_ok(text), public.enqueue_inv_company_probe(text,text,timestamptz),
  public.enqueue_inv_census(text,date[],text,boolean), public.enqueue_inv_movement_range(text,date,date,text,int,int,int,boolean,boolean),
  public.inv_movement_missing_days(text) to service_role;
revoke all on public.v_inv_movement_etl_health, public.v_inv_movement_job_diagnostics, public.v_inv_movement_queue,
  public.v_inv_rm_pm_issue_parity from public, anon, authenticated;
grant select on public.v_inv_movement_etl_health, public.v_inv_movement_job_diagnostics, public.v_inv_movement_queue,
  public.v_inv_rm_pm_issue_parity to service_role;
