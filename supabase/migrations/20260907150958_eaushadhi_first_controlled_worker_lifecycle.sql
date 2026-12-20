create table if not exists regulatory.eaushadhi_worker_run (
  run_id uuid primary key default gen_random_uuid(),
  product_id integer not null references regulatory.eaushadhi_product_workflow(product_id) on delete cascade,
  run_status text not null default 'RUNNING' check (run_status in ('RUNNING','ENTERED','PORTAL_VERIFIED')),
  start_workflow_row_version bigint not null check (start_workflow_row_version > 0),
  current_workflow_row_version bigint not null check (current_workflow_row_version > 0),
  start_content_hash text not null check (start_content_hash ~ '^[0-9a-f]{64}$'),
  start_payload_hash text null check (start_payload_hash is null or start_payload_hash ~ '^[0-9a-f]{64}$'),
  portal_product_ref text null,
  start_context jsonb not null default '{}'::jsonb,
  entered_audit jsonb null,
  compare_report jsonb null,
  started_by uuid not null,
  started_at timestamptz not null default now(),
  entered_by uuid null,
  entered_at timestamptz null,
  portal_verified_by uuid null,
  portal_verified_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists eaushadhi_worker_run_active_product_uidx
  on regulatory.eaushadhi_worker_run(product_id)
  where run_status in ('RUNNING','ENTERED');

create index if not exists eaushadhi_worker_run_product_started_idx
  on regulatory.eaushadhi_worker_run(product_id, started_at desc);

alter table regulatory.eaushadhi_worker_run enable row level security;
revoke all on regulatory.eaushadhi_worker_run from anon, authenticated;

create or replace function regulatory.eaushadhi_worker_content_hash(p_payload jsonb)
returns text
language sql
immutable
set search_path = public, regulatory, extensions, pg_temp
as $$
with action_items as (
  select coalesce(
    jsonb_agg((e.value - array['review_status','is_verified','row_version']::text[]) order by e.ord),
    '[]'::jsonb
  ) as value
  from jsonb_array_elements(coalesce(p_payload->'actions','[]'::jsonb)) with ordinality as e(value, ord)
), composition_items as (
  select coalesce(
    jsonb_agg((e.value - array['review_status','is_verified','row_version','source_composition_line_id']::text[]) order by e.ord),
    '[]'::jsonb
  ) as value
  from jsonb_array_elements(coalesce(p_payload->'composition','[]'::jsonb)) with ordinality as e(value, ord)
), canonical as (
  select jsonb_build_object(
    'product', coalesce(p_payload->'product','{}'::jsonb),
    'details', coalesce(p_payload->'details','{}'::jsonb) - array['review_status','is_verified','row_version']::text[],
    'actions', action_items.value,
    'composition', composition_items.value,
    'evidence', coalesce(p_payload->'evidence','{}'::jsonb)
  ) as value
  from action_items, composition_items
)
select encode(digest(convert_to(canonical.value::text,'UTF8'),'sha256'),'hex')
from canonical;
$$;

revoke all on function regulatory.eaushadhi_worker_content_hash(jsonb) from public, anon, authenticated;

create or replace function public.rpc_eaushadhi_worker_content_get(
  p_product_id integer,
  p_expected_workflow_row_version bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public, regulatory, extensions, pg_temp
as $$
declare
  v_payload jsonb;
  v_content_hash text;
begin
  perform public.rpc_eaushadhi_require_permission(true);
  v_payload := public.rpc_eaushadhi_worker_payload_get(p_product_id, p_expected_workflow_row_version);
  v_content_hash := regulatory.eaushadhi_worker_content_hash(v_payload);
  return v_payload || jsonb_build_object('content_hash', v_content_hash);
end;
$$;

revoke all on function public.rpc_eaushadhi_worker_content_get(integer,bigint) from public, anon;
grant execute on function public.rpc_eaushadhi_worker_content_get(integer,bigint) to authenticated;

create or replace function public.rpc_eaushadhi_worker_run_begin(
  p_product_id integer,
  p_expected_workflow_row_version bigint,
  p_expected_content_hash text,
  p_expected_payload_hash text default null,
  p_start_context jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, regulatory, extensions, pg_temp
as $$
declare
  v_actor uuid;
  v_workflow regulatory.eaushadhi_product_workflow%rowtype;
  v_ready regulatory.v_eaushadhi_product_readiness%rowtype;
  v_payload jsonb;
  v_content_hash text;
  v_payload_hash text;
  v_run_id uuid;
  v_now timestamptz := now();
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  if p_product_id <> 262 then
    raise exception using errcode='42501', message='First controlled worker run is restricted to product_id 262';
  end if;
  if p_expected_content_hash is null or p_expected_content_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode='22023', message='Expected content hash is required';
  end if;

  select * into v_workflow
  from regulatory.eaushadhi_product_workflow w
  where w.product_id = p_product_id
  for update;
  if not found then
    raise exception using errcode='P0002', message='e-Aushadhi product workflow not found';
  end if;
  if v_workflow.row_version is distinct from p_expected_workflow_row_version then
    raise exception using errcode='40001', message='Stale workflow row version';
  end if;
  if v_workflow.review_status <> 'VERIFIED' then
    raise exception using errcode='P0001', message='Product must be internally VERIFIED before worker entry';
  end if;
  if v_workflow.entry_status <> 'NOT_STARTED' then
    raise exception using errcode='P0001', message='Worker run can begin only from NOT_STARTED';
  end if;

  select * into v_ready
  from regulatory.v_eaushadhi_product_readiness r
  where r.product_id = p_product_id;
  if not found or coalesce(v_ready.is_ready_for_entry,false) is not true then
    raise exception using errcode='P0001', message='Product is not ready for portal entry';
  end if;

  if exists (
    select 1 from regulatory.eaushadhi_worker_run wr
    where wr.product_id = p_product_id and wr.run_status in ('RUNNING','ENTERED')
  ) then
    raise exception using errcode='23505', message='An active e-Aushadhi worker run already exists for this product';
  end if;

  v_payload := public.rpc_eaushadhi_worker_content_get(p_product_id, p_expected_workflow_row_version);
  v_content_hash := v_payload->>'content_hash';
  v_payload_hash := v_payload->>'payload_hash';
  if v_content_hash is distinct from p_expected_content_hash then
    raise exception using errcode='40001', message='Worker content hash changed before run start';
  end if;
  if p_expected_payload_hash is not null and v_payload_hash is distinct from p_expected_payload_hash then
    raise exception using errcode='40001', message='Worker payload hash changed before run start';
  end if;

  insert into regulatory.eaushadhi_worker_run(
    product_id, run_status, start_workflow_row_version, current_workflow_row_version,
    start_content_hash, start_payload_hash, start_context, started_by, started_at, created_at, updated_at
  ) values (
    p_product_id, 'RUNNING', v_workflow.row_version, v_workflow.row_version,
    v_content_hash, v_payload_hash, coalesce(p_start_context,'{}'::jsonb), v_actor, v_now, v_now, v_now
  ) returning run_id into v_run_id;

  update regulatory.eaushadhi_product_workflow w
  set entry_status='IN_PROGRESS',
      entry_started_by=v_actor,
      entry_started_at=v_now,
      row_version=w.row_version+1,
      updated_by=v_actor,
      updated_at=v_now
  where w.product_id=p_product_id;

  update regulatory.eaushadhi_worker_run wr
  set current_workflow_row_version=v_workflow.row_version+1,
      updated_at=v_now
  where wr.run_id=v_run_id;

  return jsonb_build_object(
    'run_id',v_run_id,
    'product_id',p_product_id,
    'run_status','RUNNING',
    'entry_status','IN_PROGRESS',
    'workflow_row_version',v_workflow.row_version+1,
    'content_hash',v_content_hash,
    'payload_hash',v_payload_hash,
    'started_at',v_now
  );
end;
$$;

create or replace function public.rpc_eaushadhi_worker_run_resume(
  p_run_id uuid,
  p_expected_workflow_row_version bigint,
  p_expected_content_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, regulatory, extensions, pg_temp
as $$
declare
  v_actor uuid;
  v_run regulatory.eaushadhi_worker_run%rowtype;
  v_workflow regulatory.eaushadhi_product_workflow%rowtype;
  v_payload jsonb;
  v_content_hash text;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select * into v_run from regulatory.eaushadhi_worker_run wr where wr.run_id=p_run_id for update;
  if not found then raise exception using errcode='P0002', message='Worker run not found'; end if;
  if v_run.product_id <> 262 then raise exception using errcode='42501', message='First controlled worker run is restricted to product_id 262'; end if;
  if v_run.run_status not in ('RUNNING','ENTERED') then raise exception using errcode='P0001', message='Worker run is not resumable'; end if;

  select * into v_workflow from regulatory.eaushadhi_product_workflow w where w.product_id=v_run.product_id for update;
  if v_workflow.row_version is distinct from p_expected_workflow_row_version then raise exception using errcode='40001', message='Stale workflow row version'; end if;
  if (v_run.run_status='RUNNING' and v_workflow.entry_status<>'IN_PROGRESS') or
     (v_run.run_status='ENTERED' and v_workflow.entry_status<>'ENTERED') then
    raise exception using errcode='P0001', message='Worker run state does not match workflow state';
  end if;

  v_payload := public.rpc_eaushadhi_worker_content_get(v_run.product_id, v_workflow.row_version);
  v_content_hash := v_payload->>'content_hash';
  if v_content_hash is distinct from v_run.start_content_hash or v_content_hash is distinct from p_expected_content_hash then
    raise exception using errcode='40001', message='Worker content changed; resume is blocked';
  end if;

  update regulatory.eaushadhi_worker_run wr set updated_at=now() where wr.run_id=p_run_id;
  return jsonb_build_object(
    'run_id',v_run.run_id,
    'product_id',v_run.product_id,
    'run_status',v_run.run_status,
    'entry_status',v_workflow.entry_status,
    'workflow_row_version',v_workflow.row_version,
    'content_hash',v_content_hash,
    'portal_product_ref',coalesce(v_workflow.portal_product_ref,v_run.portal_product_ref)
  );
end;
$$;

create or replace function public.rpc_eaushadhi_worker_mark_entered(
  p_run_id uuid,
  p_expected_workflow_row_version bigint,
  p_expected_content_hash text,
  p_portal_product_ref text default null,
  p_entered_audit jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, regulatory, extensions, pg_temp
as $$
declare
  v_actor uuid;
  v_run regulatory.eaushadhi_worker_run%rowtype;
  v_workflow regulatory.eaushadhi_product_workflow%rowtype;
  v_payload jsonb;
  v_content_hash text;
  v_ref text;
  v_now timestamptz := now();
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select * into v_run from regulatory.eaushadhi_worker_run wr where wr.run_id=p_run_id for update;
  if not found then raise exception using errcode='P0002', message='Worker run not found'; end if;
  if v_run.product_id <> 262 then raise exception using errcode='42501', message='First controlled worker run is restricted to product_id 262'; end if;
  if v_run.run_status <> 'RUNNING' then raise exception using errcode='P0001', message='Worker run must be RUNNING before marking ENTERED'; end if;

  select * into v_workflow from regulatory.eaushadhi_product_workflow w where w.product_id=v_run.product_id for update;
  if v_workflow.entry_status <> 'IN_PROGRESS' then raise exception using errcode='P0001', message='Workflow must be IN_PROGRESS before marking ENTERED'; end if;
  if v_workflow.row_version is distinct from p_expected_workflow_row_version then raise exception using errcode='40001', message='Stale workflow row version'; end if;

  v_payload := public.rpc_eaushadhi_worker_content_get(v_run.product_id, v_workflow.row_version);
  v_content_hash := v_payload->>'content_hash';
  if v_content_hash is distinct from v_run.start_content_hash or v_content_hash is distinct from p_expected_content_hash then
    raise exception using errcode='40001', message='Worker content changed before ENTERED';
  end if;

  v_ref := nullif(btrim(p_portal_product_ref),'');
  if v_workflow.portal_product_ref is not null and v_ref is not null and v_workflow.portal_product_ref <> v_ref then
    raise exception using errcode='P0001', message='Portal product reference conflicts with existing workflow reference';
  end if;
  v_ref := coalesce(v_ref, v_workflow.portal_product_ref, v_run.portal_product_ref);

  update regulatory.eaushadhi_product_workflow w
  set entry_status='ENTERED',
      entered_by=v_actor,
      entered_at=v_now,
      portal_product_ref=v_ref,
      row_version=w.row_version+1,
      updated_by=v_actor,
      updated_at=v_now
  where w.product_id=v_run.product_id;

  update regulatory.eaushadhi_worker_run wr
  set run_status='ENTERED',
      current_workflow_row_version=v_workflow.row_version+1,
      portal_product_ref=v_ref,
      entered_audit=coalesce(p_entered_audit,'{}'::jsonb),
      entered_by=v_actor,
      entered_at=v_now,
      updated_at=v_now
  where wr.run_id=p_run_id;

  return jsonb_build_object(
    'run_id',p_run_id,
    'product_id',v_run.product_id,
    'run_status','ENTERED',
    'entry_status','ENTERED',
    'workflow_row_version',v_workflow.row_version+1,
    'content_hash',v_content_hash,
    'portal_product_ref',v_ref,
    'entered_at',v_now
  );
end;
$$;

create or replace function public.rpc_eaushadhi_worker_mark_portal_verified(
  p_run_id uuid,
  p_expected_workflow_row_version bigint,
  p_expected_content_hash text,
  p_compare_report jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, regulatory, extensions, pg_temp
as $$
declare
  v_actor uuid;
  v_run regulatory.eaushadhi_worker_run%rowtype;
  v_workflow regulatory.eaushadhi_product_workflow%rowtype;
  v_payload jsonb;
  v_content_hash text;
  v_now timestamptz := now();
  v_items jsonb;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select * into v_run from regulatory.eaushadhi_worker_run wr where wr.run_id=p_run_id for update;
  if not found then raise exception using errcode='P0002', message='Worker run not found'; end if;
  if v_run.product_id <> 262 then raise exception using errcode='42501', message='First controlled worker run is restricted to product_id 262'; end if;
  if v_run.run_status <> 'ENTERED' then raise exception using errcode='P0001', message='Worker run must be ENTERED before portal verification'; end if;

  select * into v_workflow from regulatory.eaushadhi_product_workflow w where w.product_id=v_run.product_id for update;
  if v_workflow.entry_status <> 'ENTERED' then raise exception using errcode='P0001', message='Workflow must be ENTERED before portal verification'; end if;
  if v_workflow.row_version is distinct from p_expected_workflow_row_version then raise exception using errcode='40001', message='Stale workflow row version'; end if;

  v_payload := public.rpc_eaushadhi_worker_content_get(v_run.product_id, v_workflow.row_version);
  v_content_hash := v_payload->>'content_hash';
  if v_content_hash is distinct from v_run.start_content_hash or v_content_hash is distinct from p_expected_content_hash then
    raise exception using errcode='40001', message='Worker content changed before portal verification';
  end if;

  if jsonb_typeof(p_compare_report) <> 'object' or coalesce((p_compare_report->>'equal')::boolean,false) is not true then
    raise exception using errcode='22023', message='Compare report must declare equal=true';
  end if;
  v_items := p_compare_report->'items';
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items)=0 then
    raise exception using errcode='22023', message='Compare report items are required';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_items) e
    where coalesce(e->>'result','') <> 'MATCH'
  ) then
    raise exception using errcode='22023', message='Compare report contains MISMATCH or UNAVAILABLE results';
  end if;

  update regulatory.eaushadhi_product_workflow w
  set entry_status='PORTAL_VERIFIED',
      portal_verified_by=v_actor,
      portal_verified_at=v_now,
      row_version=w.row_version+1,
      updated_by=v_actor,
      updated_at=v_now
  where w.product_id=v_run.product_id;

  update regulatory.eaushadhi_worker_run wr
  set run_status='PORTAL_VERIFIED',
      current_workflow_row_version=v_workflow.row_version+1,
      compare_report=p_compare_report,
      portal_verified_by=v_actor,
      portal_verified_at=v_now,
      updated_at=v_now
  where wr.run_id=p_run_id;

  return jsonb_build_object(
    'run_id',p_run_id,
    'product_id',v_run.product_id,
    'run_status','PORTAL_VERIFIED',
    'entry_status','PORTAL_VERIFIED',
    'workflow_row_version',v_workflow.row_version+1,
    'content_hash',v_content_hash,
    'portal_product_ref',coalesce(v_workflow.portal_product_ref,v_run.portal_product_ref),
    'portal_verified_at',v_now
  );
end;
$$;

revoke all on function public.rpc_eaushadhi_worker_run_begin(integer,bigint,text,text,jsonb) from public, anon;
revoke all on function public.rpc_eaushadhi_worker_run_resume(uuid,bigint,text) from public, anon;
revoke all on function public.rpc_eaushadhi_worker_mark_entered(uuid,bigint,text,text,jsonb) from public, anon;
revoke all on function public.rpc_eaushadhi_worker_mark_portal_verified(uuid,bigint,text,jsonb) from public, anon;
grant execute on function public.rpc_eaushadhi_worker_run_begin(integer,bigint,text,text,jsonb) to authenticated;
grant execute on function public.rpc_eaushadhi_worker_run_resume(uuid,bigint,text) to authenticated;
grant execute on function public.rpc_eaushadhi_worker_mark_entered(uuid,bigint,text,text,jsonb) to authenticated;
grant execute on function public.rpc_eaushadhi_worker_mark_portal_verified(uuid,bigint,text,jsonb) to authenticated;