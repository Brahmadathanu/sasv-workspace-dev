-- PREPARED (NOT APPLIED) — Package C4: historical/daily scheduling helpers + health + parity views.
-- Depends on PREPARED_C2 (inv_movement_extract_batch, inv_movement_line). Gate 3 governs *calling* the enqueue
-- function with p_dry_run => false; creating the function is part of the C2/C4 schema approval.
begin;

create or replace function public.inv_company_fy_bounds(p_company text)
returns table(fy_from date, fy_to date)
language plpgsql immutable set search_path = pg_catalog, public as $$
declare m text[];
begin
  m := regexp_match(p_company, '^SASV (\d{4})-(\d{4})$');
  if m is null or m[2]::int <> m[1]::int + 1 then
    raise exception 'COMPANY_NAME_NOT_FY_SCOPED: %', p_company; end if;
  return query select make_date(m[1]::int, 4, 1), make_date(m[2]::int, 3, 31);
end $$;

-- Enqueue UPSERT_INV_MOVEMENTS jobs for a company/date range.
--   * dry-run by default (returns the plan, writes nothing)
--   * dates outside the company's financial year are refused (company/FY isolation)
--   * days already COMPLETE, or already queued/in progress for the same run, are skipped (idempotent, restart-safe)
--   * jobs are staggered (not_before) and run at low priority (daily ETL uses priority 1-5)
--   * refuses unless a PROBE_TALLY_COMPANY job for the company succeeded in the last 6 h (override: p_skip_probe)
--   * refuses if too many inventory jobs are already queued (throttle)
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
  if p_to >= current_date then
    raise exception 'RANGE_INCLUDES_INCOMPLETE_DAY: p_to must be before today (%)', current_date; end if;
  if p_run_key is null or btrim(p_run_key) = '' then raise exception 'run key required'; end if;
  if not p_skip_probe and not exists (
      select 1 from public.etl_jobs j where j.job_type = 'PROBE_TALLY_COMPANY' and j.status = 'done'
        and j.params->>'company' = p_company and (j.params->>'available')::boolean
        and j.finished_at > now() - interval '6 hours') then
    raise exception 'COMPANY_NOT_PROBED: run a successful PROBE_TALLY_COMPANY for % first', p_company; end if;
  select count(*) into v_queued from public.etl_jobs j
   where j.job_type = 'UPSERT_INV_MOVEMENTS' and j.status in ('queued','in_progress');
  if v_queued >= p_max_queue then raise exception 'QUEUE_THROTTLE: % inventory jobs already pending', v_queued; end if;
  v_ck := regexp_replace(p_company, '[^A-Za-z0-9]+', '_', 'g');

  for d in select g::date from generate_series(p_from, p_to, interval '1 day') g loop
    k := 'inv_mov:' || v_ck || ':' || d::text || '|run=' || p_run_key;
    vreg_date := d; idempotency_key := k; not_before := null;
    if exists (select 1 from public.inv_movement_extract_batch x
                where x.company = p_company and x.extract_date = d and x.status = 'COMPLETE') then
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
        values ('UPSERT_INV_MOVEMENTS',
                jsonb_build_object('company', p_company, 'vreg_date', d::text, 'run_key', p_run_key),
                p_priority, k, not_before);
      end if;
    end if;
    return next;
  end loop;
end $$;

revoke all on function public.enqueue_inv_movement_range(text,date,date,text,int,int,int,boolean,boolean) from public, anon, authenticated;
grant execute on function public.enqueue_inv_movement_range(text,date,date,text,int,int,int,boolean,boolean) to service_role;

-- Operational health: per company coverage and failures.
create or replace view public.v_inv_movement_etl_health as
select b.company,
       min(b.extract_date) filter (where b.status = 'COMPLETE') as first_complete_day,
       max(b.extract_date) filter (where b.status = 'COMPLETE') as last_complete_day,
       count(*) filter (where b.status = 'COMPLETE') as complete_days,
       count(*) filter (where b.status = 'FAILED') as failed_days,
       count(*) filter (where b.status = 'UNAVAILABLE') as unavailable_days,
       (current_date - 1) - max(b.extract_date) filter (where b.status = 'COMPLETE') as days_behind,
       sum(b.lines_stored) filter (where b.status = 'COMPLETE') as lines_stored,
       (select count(*) from public.etl_jobs j where j.job_type = 'UPSERT_INV_MOVEMENTS' and j.status in ('queued','in_progress')
          and j.params->>'company' = b.company) as pending_jobs,
       (select count(*) from public.inv_movement_line l where l.company = b.company and l.classification_status = 'UNCLASSIFIED') as unclassified_lines
from public.inv_movement_extract_batch b group by b.company;

-- Missing days per company FY (days with no COMPLETE batch up to yesterday).
create or replace function public.inv_movement_missing_days(p_company text)
returns table(missing_day date)
language sql stable set search_path = pg_catalog, public as $$
  select g::date from public.inv_company_fy_bounds(p_company) b,
         generate_series(b.fy_from, least(b.fy_to, current_date - 1), interval '1 day') g
  where not exists (select 1 from public.inv_movement_extract_batch x
                    where x.company = p_company and x.extract_date = g::date and x.status = 'COMPLETE')
$$;
grant execute on function public.inv_movement_missing_days(text) to service_role, authenticated;

-- Parity of movement-derived RM/PM issues against the legacy tally_rm_pm_issues_snapshot (original UOM units).
create or replace view public.v_inv_rm_pm_issue_parity as
with legacy as (
  select date_trunc('month', voucher_date)::date as month_start, material_item_name as item, material_uom as uom,
         sum(material_qty_value) as legacy_qty
  from public.tally_rm_pm_issues_snapshot group by 1,2,3),
canon as (
  select date_trunc('month', voucher_date)::date as month_start, tally_item_name as item, uom_orig as uom,
         sum(case movement_class when 'consumption_production' then qty_orig when 'consumption_nonproduction' then qty_orig
                                 when 'issue_return' then -qty_orig end) as canon_qty
  from public.inv_movement_line
  where item_category_code in ('RM','PM') and movement_class in ('consumption_production','consumption_nonproduction','issue_return')
  group by 1,2,3)
select coalesce(l.month_start, c.month_start) as month_start, coalesce(l.item, c.item) as item,
       coalesce(l.uom, c.uom) as uom, l.legacy_qty, c.canon_qty,
       coalesce(c.canon_qty,0) - coalesce(l.legacy_qty,0) as diff
from legacy l full join canon c on c.month_start = l.month_start and c.item = l.item and c.uom is not distinct from l.uom;

grant select on public.v_inv_movement_etl_health, public.v_inv_rm_pm_issue_parity to authenticated, service_role;
commit;
