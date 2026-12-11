begin;

-- Narrow the history lookup per mapped identity, including governed aliases.
create index ix_dwl_plan_chronology_identity
  on public.daily_work_log (lower(btrim(item)), lower(btrim(batch_number)));
create index ix_bmr_plan_chronology_number
  on public.bmr_details (lower(btrim(bn)));
create index ix_products_plan_chronology_name
  on public.products (lower(btrim(item)));

create function app_private.batch_plan_commencement(p_batch_id bigint)
returns table (
  is_wip boolean,
  commenced_on date,
  commencement_log_id integer,
  commencement_activity text,
  evidence_quality text
)
language sql stable security definer rows 1
set search_path = pg_catalog, pg_temp
as $function$
  with target as (
    select b.product_id, b.bmr_id, d.item as bmr_item, p.item as product_name,
           d.bn, d.created_at, d.batch_size, d.uom
    from public.batch_plan_batches b
    join public.bmr_details d on d.id = b.bmr_id and d.product_id = b.product_id
    join public.products p on p.id = b.product_id
    where b.id = p_batch_id
      and (
        (auth.uid() is not null and not public.app_is_external_reviewer())
        or (current_setting('role') = 'service_role' and auth.uid() is null)
        or (current_setting('role') = 'none' and session_user = 'postgres')
      )
  ), names as (
    select lower(btrim(n.name)) as item_key
    from target t cross join lateral (values (t.product_name), (t.bmr_item)) n(name)
    union
    select lower(btrim(n.name))
    from target t join public.product_master_audit a on a.product_id = t.product_id
    cross join lateral (values (a.old_snapshot->>'item'), (a.new_snapshot->>'item')) n(name)
    where nullif(btrim(n.name), '') is not null
  ), numbers as (
    select lower(btrim(t.bn)) as bn_key from target t
    union
    -- An in-place number correction retained the same physical BMR. A remap did not.
    select lower(btrim(n.bn))
    from target t join public.bmr_administrative_corrections a
      on a.old_bmr_id = t.bmr_id and a.new_bmr_id = t.bmr_id
      and a.product_id = t.product_id
    cross join lateral (values (a.old_bn), (a.new_bn)) n(bn)
    where a.status = 'COMPLETED' and a.operation_type = 'CORRECT_BMR_NUMBER'
      and nullif(btrim(n.bn), '') is not null
  ), observed as (
    select w.id, w.activity, w.status, w.started_on,
           (w.status = 'Doing' or
            (w.status = 'In Storage' and w.activity = 'Intermediate storage')) as current_wip,
           (
             exists (
               select 1 from public.products p
               where p.id <> t.product_id and lower(btrim(p.item)) = n.item_key
             ) or exists (
               select 1 from public.product_master_audit a
               where a.product_id <> t.product_id
                 and n.item_key in (lower(btrim(a.old_snapshot->>'item')),
                                    lower(btrim(a.new_snapshot->>'item')))
             ) or exists (
               select 1 from public.bmr_details d
               where d.id <> t.bmr_id and lower(btrim(d.bn)) = k.bn_key
                 and (d.product_id = t.product_id or lower(btrim(d.item)) = n.item_key)
             ) or exists (
               select 1 from public.bmr_administrative_corrections a
               where a.product_id = t.product_id and a.status = 'COMPLETED'
                 and ((a.old_bmr_id <> t.bmr_id and lower(btrim(a.old_bn)) = k.bn_key)
                   or (a.new_bmr_id <> t.bmr_id and lower(btrim(a.new_bn)) = k.bn_key))
             )
             or (w.batch_size is not null and abs(w.batch_size - t.batch_size) > 0.000001)
             or (nullif(btrim(w.batch_uom), '') is not null
                 and lower(btrim(w.batch_uom)) is distinct from lower(btrim(t.uom)))
             or (w.started_on < t.created_at::date)
           ) as ambiguous,
           w.started_on > w.completed_on as contradictory,
           (w.status in ('Doing', 'Done', 'In Storage') and
             nullif(btrim(w.activity), '') is not null and
             lower(btrim(w.activity)) not in ('material inward', 'stock transfer', 'product insert folding'))
             as operational
    from target t cross join names n cross join numbers k
    join public.daily_work_log w
      on lower(btrim(w.item)) = n.item_key and lower(btrim(w.batch_number)) = k.bn_key
  ), earliest as (
    select o.id, o.started_on, o.activity
    from observed o
    where o.operational and o.ambiguous is not true and o.contradictory is not true
      and isfinite(o.started_on)
    order by o.started_on, o.id
    limit 1
  )
  select exists (select 1 from observed where current_wip and ambiguous is not true),
         e.started_on, e.id, e.activity,
         case
           when exists (select 1 from observed o where o.operational and o.ambiguous
             and (e.id is null or o.started_on is null or o.started_on <= e.started_on))
             then 'AMBIGUOUS_IDENTITY'
           when exists (select 1 from observed o where o.operational
             and (o.started_on is null or not isfinite(o.started_on) or o.contradictory)
             and (e.id is null or o.started_on is null or not isfinite(o.started_on)
                  or o.started_on <= e.started_on))
             then 'INCOMPLETE_DATE'
           when e.id is not null then 'QUALIFIED_DATE'
           else 'NO_EVIDENCE'
         end
  from target t left join earliest e on true;
$function$;

revoke all on function app_private.batch_plan_commencement(bigint) from public, anon, authenticated, service_role;
grant execute on function app_private.batch_plan_commencement(bigint) to authenticated, service_role;

create or replace view public.v_batch_plan_batches_status with (security_invoker = true) as
select b.id as batch_id, b.header_id, b.product_id, p.item as product_name,
       b.month_start, b.batch_no_seq, b.batch_size, b.source_rule, b.bmr_id,
       d.bn as mapped_bn, d.batch_size as mapped_size, d.uom as mapped_uom,
       coalesce(e.is_wip, false) as is_wip,
       case when b.bmr_id is null then 'UNMAPPED' when e.is_wip then 'WIP' else 'MAPPED' end as map_status,
       b.created_at, b.updated_at, coalesce(d.batch_size, 0) - b.batch_size as size_delta,
       case when b.bmr_id is not null and abs(coalesce(d.batch_size, 0) - b.batch_size) > 0.000001
            then 'BMR ≠ plan by '
                 || case when coalesce(d.batch_size, 0) > b.batch_size then '+' else '' end
                 || trim_scale(coalesce(d.batch_size, 0) - b.batch_size)::text
       end as size_mismatch_label,
       p.item, d.bn, d.batch_size as bmr_size, d.uom as bmr_uom,
       b.bmr_linked_at, e.commenced_on, e.commencement_log_id, e.commencement_activity,
       e.evidence_quality as commencement_evidence_quality,
       c.status as chronology_status,
       c.status = 'CONFLICT' as chronology_conflict,
       c.status in ('REVIEW_SAME_DAY', 'REVIEW_MISSING_MAPPING', 'REVIEW_MISSING_COMMENCEMENT', 'REVIEW_IDENTITY')
         as chronology_review_required
from public.batch_plan_batches b
left join public.products p on p.id = b.product_id
left join public.bmr_details d on d.id = b.bmr_id
left join lateral app_private.batch_plan_commencement(b.id) e on b.bmr_id is not null
cross join lateral (
  select case
    when b.bmr_id is null then 'UNMAPPED'
    when e.evidence_quality is null then 'REVIEW_IDENTITY'
    when b.bmr_linked_at is null or not isfinite(b.bmr_linked_at) then 'REVIEW_MISSING_MAPPING'
    -- A qualified earlier event independently establishes a conflict.
    when e.commenced_on < (b.bmr_linked_at at time zone 'Asia/Kolkata')::date then 'CONFLICT'
    when e.evidence_quality = 'AMBIGUOUS_IDENTITY' then 'REVIEW_IDENTITY'
    when e.evidence_quality = 'INCOMPLETE_DATE' then 'REVIEW_MISSING_COMMENCEMENT'
    when e.commenced_on = (b.bmr_linked_at at time zone 'Asia/Kolkata')::date then 'REVIEW_SAME_DAY'
    when e.commenced_on is not null then 'VALID'
    else 'NO_COMMENCEMENT_EVIDENCE'
  end as status
) c;

-- The native exclusion constraint serializes overlapping application attempts
-- across different headers, including at the same time.
alter table public.batch_plan_headers
  add constraint batch_plan_applied_window_no_overlap
  exclude using gist (daterange(window_from, window_to, '[]') with &&)
  where (status = 'applied');

create or replace function public.batch_plan_apply_guard()
returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  problem record;
begin
  if tg_op = 'DELETE' then
    if old.status in ('applied', 'archived') then
      raise check_violation using message = 'Applied or archived batch plan header cannot be deleted';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'applied' then
      raise check_violation using message = 'Create a draft batch plan before applying it';
    end if;
  elsif old.status in ('applied', 'archived') then
    if (new.status is distinct from old.status and
          (old.status <> 'applied' or new.status is distinct from 'archived'))
        or new.id is distinct from old.id
        or new.plan_title is distinct from old.plan_title
        or new.created_at is distinct from old.created_at
        or new.created_by is distinct from old.created_by
        or new.window_from is distinct from old.window_from
        or new.window_to is distinct from old.window_to
        or new.plan_month is distinct from old.plan_month then
      raise check_violation using message = 'Applied batch plan header is read-only (archive only)';
    end if;
  elsif new.status = 'applied' then
    -- The header update owns the same row lock acquired by every child write.
    -- Use a fresh statement snapshot after any wait for an in-flight child write.
    if current_setting('transaction_isolation') <> 'read committed' then
      raise serialization_failure using message = 'Apply batch plans in a READ COMMITTED transaction';
    end if;

    select count(*) as total,
           count(*) filter (where s.bmr_id is null) as unmapped,
           count(*) filter (where s.bmr_id is not null and
             (d.product_id is distinct from s.product_id or d.lifecycle_status is distinct from 'ACTIVE'
              or d.batch_size is null or s.size_mismatch_label is not null)) as invalid_bmr,
           count(*) filter (where s.chronology_conflict) as conflicts,
           count(*) filter (where s.chronology_review_required) as reviews
    into problem
    from public.v_batch_plan_batches_status s
    left join public.bmr_details d on d.id = s.bmr_id
    where s.header_id = new.id;

    if problem.total = 0 or problem.unmapped > 0 then
      raise check_violation using message = format(
        'Cannot apply header %s: %s batches, %s unmapped', new.id, problem.total, problem.unmapped);
    elsif problem.invalid_bmr > 0 then
      raise check_violation using message = format(
        'Cannot apply header %s: %s invalid BMR mappings (product, size or lifecycle)', new.id, problem.invalid_bmr);
    elsif problem.conflicts > 0 or problem.reviews > 0 then
      raise check_violation using message = format(
        'Cannot apply header %s: %s chronology conflicts, %s require evidence review',
        new.id, problem.conflicts, problem.reviews);
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

drop trigger trg_batch_plan_apply_guard on public.batch_plan_headers;
-- Run after the existing window/month normalization triggers.
create trigger trg_bph_validate_application
before insert or update or delete on public.batch_plan_headers
for each row execute function public.batch_plan_apply_guard();

-- Centralize evidence at the write boundary, including direct and governed writes.
CREATE OR REPLACE FUNCTION public.trg_bpb_edit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_status text;
  v_force_unlink boolean := false;
  v_admin_gate boolean := false;
begin
  v_force_unlink := current_user in ('postgres','service_role') and current_setting('app.allow_force_unlink', true) = '1';
  v_admin_gate :=
    current_user in ('postgres','service_role')
    and nullif(current_setting('app.bmr_admin_correction_request', true), '') is not null;

  if tg_op = 'UPDATE' and new.header_id is distinct from old.header_id then
    raise check_violation using message = 'A planned batch cannot be moved to a different header';
  end if;

  select status into v_status
  from public.batch_plan_headers
  where id = case when tg_op='DELETE' then old.header_id else new.header_id end
  for no key update;

  if tg_op = 'UPDATE' and v_admin_gate then
    if not (new.header_id is not distinct from old.header_id
       and new.line_id is not distinct from old.line_id
       and new.product_id is not distinct from old.product_id
       and new.month_start is not distinct from old.month_start
       and new.batch_no_seq is not distinct from old.batch_no_seq
       and new.batch_size is not distinct from old.batch_size
       and new.source_rule is not distinct from old.source_rule
       and new.notes is not distinct from old.notes)
    then
      raise check_violation using message = format(
        'Administrative correction may change only the BMR mapping of planned batch %s', old.id);
    end if;
  end if;

  if v_force_unlink
     and tg_op = 'UPDATE'
     and old.bmr_id is not null
     and new.bmr_id is null
     and new.batch_size is not distinct from old.batch_size
     and new.product_id is not distinct from old.product_id
     and new.month_start is not distinct from old.month_start
  then
    new.bmr_linked_at := null;
    new.bmr_linked_by := null;
    return new;
  end if;

  if v_status in ('applied', 'archived') and v_admin_gate is not true then
    raise exception using
      errcode='23514',
      message=format('Batch plan header %s is %s (read-only)',
                     case when tg_op='DELETE' then old.header_id else new.header_id end, v_status);
  end if;

  if tg_op = 'DELETE' and old.bmr_id is not null then
    raise exception using
      errcode='23514',
      message=format('Planned batch %s is already mapped to a BMR (read-only)', old.id);
  end if;

  if tg_op = 'UPDATE' and old.bmr_id is not null and v_admin_gate is not true then
    if new.bmr_id is not null and new.bmr_id <> old.bmr_id then
      raise exception using
        errcode='23514',
        message=format('Planned batch %s is already mapped to BMR %s (cannot remap directly)', new.id, old.bmr_id);
    end if;

    if new.batch_size is distinct from old.batch_size
       or new.product_id is distinct from old.product_id
       or new.month_start is distinct from old.month_start then
      raise exception using
        errcode='23514',
        message=format('Mapped batch %s cannot be structurally edited', new.id);
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if new.bmr_id is null then
    new.bmr_linked_at := null;
    new.bmr_linked_by := null;
  elsif tg_op = 'INSERT' or new.bmr_id is distinct from old.bmr_id then
    if not exists (
      select 1 from public.bmr_details d
      where d.id = new.bmr_id and d.product_id = new.product_id
        and d.batch_size is not null and new.batch_size is not null
        and abs(d.batch_size - new.batch_size) <= 0.000001
    ) then
      raise check_violation using message = 'BMR product and size must match the planned batch';
    end if;
    new.bmr_linked_at := clock_timestamp();
    new.bmr_linked_by := auth.uid();
  else
    new.bmr_linked_at := old.bmr_linked_at;
    new.bmr_linked_by := old.bmr_linked_by;
  end if;
  return new;
end;
$function$
;

-- Protect plan quantities on the direct line surface as well.
create function public.trg_bpl_editable_header()
returns trigger language plpgsql
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  v_status text;
begin
  if tg_op = 'UPDATE' and new.header_id is distinct from old.header_id then
    raise check_violation using message = 'A plan line cannot be moved to a different header';
  end if;
  select h.status into v_status
  from public.batch_plan_headers h
  where h.id = case when tg_op = 'DELETE' then old.header_id else new.header_id end
  for no key update;
  if v_status in ('applied', 'archived') then
    raise check_violation using message = format('Batch plan lines are %s (read-only)', v_status);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$function$;
revoke all on function public.trg_bpl_editable_header() from public, anon, authenticated, service_role;
create trigger trg_bpl_editable_header before insert or update or delete on public.batch_plan_lines
for each row execute function public.trg_bpl_editable_header();

-- Keep each RPC's eligibility checks for new mappings. Successful retries are read-only.
CREATE OR REPLACE FUNCTION public.map_batch_to_bmr_by_bn(p_batch_id bigint, p_bn text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
DECLARE
  v_prod_id   bigint;
  v_size      numeric;
  v_from      date;
  v_to        date;
  v_pick_id   bigint;
  v_current bigint;
  v_eps       numeric := 1e-6;
  v_wip_cnt   int;
BEGIN
  SELECT b.product_id, b.batch_size, h.window_from, h.window_to, b.bmr_id
    INTO v_prod_id, v_size, v_from, v_to, v_current
  FROM public.batch_plan_batches b
  JOIN public.batch_plan_headers h ON h.id = b.header_id
  where b.id = p_batch_id for update of b;

  IF v_prod_id IS NULL THEN
    RAISE check_violation USING MESSAGE = 'Batch not found';
  END IF;

  if exists (select 1 from public.bmr_details d
             where d.id = v_current and d.bn = p_bn) then
    return;
  end if;

  SELECT x.bmr_id
    INTO v_pick_id
  FROM public.bmr_card_not_initiated x
  WHERE x.product_id = v_prod_id
    AND x.bn = p_bn

    -- allow 7 day margin on both ends
    AND x.created_at::date BETWEEN (v_from - INTERVAL '7 days')::date
                              AND (v_to   + INTERVAL '7 days')::date

    AND ABS(COALESCE(x.batch_size,0) - COALESCE(v_size,0)) <= v_eps
  ORDER BY x.created_at
  LIMIT 1;

  IF v_pick_id IS NULL THEN
    RAISE check_violation USING MESSAGE = 'BN not eligible for this batch in the plan window';
  END IF;

  SELECT COUNT(*) INTO v_wip_cnt
    FROM public.v_wip_batches w
   WHERE w.product_id = v_prod_id
     AND w.batch_number = p_bn;

  IF v_wip_cnt > 0 THEN
    RAISE check_violation USING MESSAGE = 'BN is already in WIP; mapping blocked';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.batch_plan_batches
    WHERE bmr_id = v_pick_id
      AND id <> p_batch_id
  ) THEN
    RAISE check_violation USING MESSAGE = 'This BMR is already mapped to another batch';
  END IF;

  UPDATE public.batch_plan_batches
     SET bmr_id = v_pick_id,
         updated_at = NOW()
   WHERE id = p_batch_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.map_batch_to_bmr(p_batch_id bigint, p_bmr_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_hdr_id bigint;
  v_prod   bigint;
  v_bn     text;
  v_size   numeric;
  v_uom    text;
  v_wip    boolean;
  v_current bigint;
begin
  -- batch exists?
  select header_id, product_id, bmr_id into v_hdr_id, v_prod, v_current
  from public.batch_plan_batches
  where id = p_batch_id for update;
  if v_hdr_id is null then
    raise exception 'Batch % not found', p_batch_id;
  end if;

  if v_current = p_bmr_id then return; end if;

  -- bmr exists and matches product?
  select bd.product_id, bd.bn, bd.batch_size, bd.uom
    into v_prod, v_bn, v_size, v_uom
  from public.bmr_details bd
  where bd.id = p_bmr_id;

  if v_bn is null then
    raise exception 'BMR % not found', p_bmr_id;
  end if;

  -- product match
  perform 1
  from public.bmr_details bd
  where bd.id = p_bmr_id
    and bd.product_id = (select product_id from public.batch_plan_batches where id = p_batch_id);
  if not found then
    raise exception 'Product mismatch between batch % and BMR %', p_batch_id, p_bmr_id;
  end if;

  -- guard: BMR in WIP? (don’t allow mapping)
  select exists (
    select 1
    from public.v_wip_batches w
    where w.product_id = (select product_id from public.batch_plan_batches where id = p_batch_id)
      and w.batch_number = v_bn
  ) into v_wip;

  if v_wip then
    raise exception 'BMR % (BN=%) is currently WIP; mapping blocked', p_bmr_id, v_bn;
  end if;

  -- unique guardrail is enforced by uq_bpb_bmr (already present). Just set.
  update public.batch_plan_batches
  set bmr_id = p_bmr_id,
      updated_at = now()
  where id = p_batch_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.map_plan_batch_to_bmr(p_batch_id bigint, p_bmr_id bigint, p_user uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_prod     bigint;
  v_size     numeric;
  v_bmr      record;
  v_wip_cnt  int;
  v_current bigint;
begin
  -- fetch planned batch
  select b.product_id, b.batch_size, b.bmr_id
    into v_prod, v_size, v_current
  from public.batch_plan_batches b
  where b.id = p_batch_id
  for update;

  if not found then
    raise exception 'Planned batch % not found', p_batch_id;
  end if;

  if v_current = p_bmr_id then return; end if;

  -- fetch target BMR
  select d.id, d.product_id, d.batch_size, d.uom, d.bn
    into v_bmr
  from public.bmr_details d
  where d.id = p_bmr_id
  for update;

  if not found then
    raise exception 'BMR % not found', p_bmr_id;
  end if;

  -- product must match
  if v_bmr.product_id <> v_prod then
    raise exception 'Product mismatch: plan % vs BMR %', v_prod, v_bmr.product_id;
  end if;

  -- batch size must match (tiny tolerance)
  if abs(coalesce(v_bmr.batch_size,0) - coalesce(v_size,0)) > 1e-6 then
    raise exception 'Batch size mismatch: plan % vs BMR %', v_size, v_bmr.batch_size;
  end if;

  -- WIP guard: BN already in WIP?
  select count(*) into v_wip_cnt
  from public.v_wip_batches w
  where w.product_id = v_bmr.product_id
    and w.batch_number = v_bmr.bn;

  if v_wip_cnt > 0 then
    raise exception 'BMR % (% % % ) is already WIP; cannot map.',
      v_bmr.bn, v_bmr.batch_size, v_bmr.uom, v_bmr.id;
  end if;

  -- ensure this BMR isn't taken by another planned batch
  if exists (select 1 from public.batch_plan_batches where bmr_id = p_bmr_id and id <> p_batch_id) then
    raise exception 'BMR % is already mapped to a different planned batch', p_bmr_id;
  end if;

  -- link
  update public.batch_plan_batches
     set bmr_id = p_bmr_id
   where id = p_batch_id;
end$function$
;

CREATE OR REPLACE FUNCTION public.map_plan_batch_to_bnr_by_bn(p_batch_id bigint, p_bn text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_prod_id   bigint;
  v_size      numeric;
  v_from      date;
  v_to        date;
  v_pick_id   bigint;
  v_current bigint;
  v_eps       numeric := 1e-6;
begin
  -- read batch + plan window
  select b.product_id, b.batch_size, h.window_from, h.window_to, b.bmr_id
    into v_prod_id, v_size, v_from, v_to, v_current
  from public.batch_plan_batches b
  join public.batch_plan_headers h on h.id = b.header_id
  where b.id = p_batch_id for update of b;

  if v_prod_id is null then
    raise exception 'Batch % not found', p_batch_id;
  end if;

  if exists (select 1 from public.bmr_details d
             where d.id = v_current and d.bn = p_bn) then
    return;
  end if;

  -- choose an eligible BMR from your single view
  select x.bmr_id
    into v_pick_id
  from public.bmr_card_not_initiated x
  where x.product_id = v_prod_id
    and x.bn = p_bn
    and x.created_at::date between v_from and v_to
    and abs(coalesce(x.batch_size,0) - coalesce(v_size,0)) <= v_eps
  order by x.created_at
  limit 1;

  if v_pick_id is null then
    raise exception 'BN % is not eligible for this batch in the plan window', p_bn;
  end if;

  -- write mapping; uq_bpb_bmr (unique on bmr_id) prevents reuse elsewhere
  update public.batch_plan_batches
     set bmr_id = v_pick_id, updated_at = now()
   where id = p_batch_id;
end;
$function$
;

commit;
