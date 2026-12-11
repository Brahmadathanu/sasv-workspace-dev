-- Isolated projection of the installed supply-plan catalog.
-- Auth claims and permission fixtures stand in for the shared app identity subsystem.
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema lab;
create schema app_private;
grant usage on schema auth, app_private to authenticated, service_role;
create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.external_reviewer_access_subject (user_id uuid primary key);
insert into public.external_reviewer_access_subject values ('00000000-0000-0000-0000-000000000002');
create function public.require_permission(text, boolean) returns void language plpgsql
as $$
begin
  if auth.uid() is distinct from '00000000-0000-0000-0000-000000000003'::uuid then
    raise insufficient_privilege using message = 'Permission denied';
  end if;
end;
$$;
create function public.app_external_reviewer_read_allowed(text) returns boolean language sql stable
as $$ select false $$;
create table public.categories (id integer primary key, category_name text);
create table public.sub_categories (id integer primary key, category_id integer, subcategory_name text);
create table public.product_groups (id integer primary key, sub_category_id integer, group_name text);
create table public.sub_groups (id integer primary key, product_group_id integer, sub_group_name text);
insert into public.categories values (1, 'Category');
insert into public.sub_categories values (1, 1, 'Subcategory');
insert into public.product_groups values (1, 1, 'Group');
insert into public.sub_groups values (1, 1, 'Subgroup');
grant select on public.categories, public.sub_categories, public.product_groups, public.sub_groups to authenticated;

create table public.products (
  id integer primary key, item text not null unique, sub_group_id integer not null default 1
);
create table public.bmr_details (
  id integer primary key, item text not null, bn text not null, batch_size numeric, uom text,
  created_at timestamp not null, product_id bigint not null references public.products,
  lifecycle_status text not null default 'ACTIVE',
  unique (product_id, bn, batch_size, uom)
);
create unique index uq_bmr_item_bn_ci on public.bmr_details(lower(item), lower(bn));
create table public.batch_plan_headers (
  id bigint primary key, plan_title text not null default 'Fixture', window_from date not null,
  window_to date not null, status text not null default 'draft', created_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  plan_month date, check (status in ('draft','submitted','applied','archived'))
);
create table public.batch_plan_lines (
  id bigint primary key, header_id bigint not null references public.batch_plan_headers on delete cascade,
  product_id bigint, month_start date, final_make_qty numeric, residual_qty numeric, batch_count integer
);
create table public.batch_plan_batches (
  id bigint primary key, header_id bigint not null references public.batch_plan_headers on delete cascade,
  line_id bigint not null references public.batch_plan_lines on delete cascade, product_id bigint not null,
  month_start date not null, batch_no_seq integer not null default 1, batch_size numeric not null,
  source_rule text, notes text, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), bmr_id bigint unique references public.bmr_details on delete restrict,
  bmr_linked_at timestamptz, bmr_linked_by uuid, unique (line_id, batch_no_seq)
);
create index ix_bpb_hdr on public.batch_plan_batches(header_id);
create table public.daily_work_log (
  id integer primary key, item text, batch_number text, batch_size numeric, batch_uom text,
  activity text, status text, started_on date, due_date date, log_date date, completed_on date
);
create index idx_daily_work_log_item_bn on public.daily_work_log(item, batch_number);
create table public.product_master_audit (
  id bigint generated always as identity primary key, product_id integer,
  old_snapshot jsonb, new_snapshot jsonb
);
create sequence public.bmr_admin_correction_no_seq;
create table public.bmr_administrative_corrections (
  id bigint generated always as identity primary key, correction_no text,
  client_request_id uuid unique, operation_type text, operation_result text,
  status text not null default 'COMPLETED', batch_plan_batch_id bigint,
  batch_plan_header_id bigint, product_id bigint, old_bmr_id integer, new_bmr_id integer,
  old_bn text, new_bn text, old_bmr_batch_size numeric, new_bmr_batch_size numeric,
  planned_batch_size numeric, uom text, reason text, supporting_reference text,
  impact_acknowledged boolean, before_snapshot jsonb, after_snapshot jsonb, validation_snapshot jsonb,
  requested_by uuid, executed_by uuid, executed_at timestamptz not null default now()
);
create table lab.analysis_record (
  bmr_id integer, batch_size_snapshot numeric, updated_at timestamptz, updated_by uuid
);
create table lab.control_sample (bmr_id integer);

CREATE OR REPLACE FUNCTION public.app_is_external_reviewer()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.external_reviewer_access_subject e WHERE e.user_id = auth.uid());
$function$
;

CREATE OR REPLACE FUNCTION public.app_external_reviewer_reject_dml()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND public.app_is_external_reviewer() THEN
    RAISE EXCEPTION 'External reviewer accounts are not permitted to modify SASV records'
      USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.fn_bmr_is_operational(p_bmr_id integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$ select exists(select 1 from public.bmr_details where id=p_bmr_id and lifecycle_status='ACTIVE') $function$
;

CREATE OR REPLACE FUNCTION public.trg_reject_nonactive_bmr_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_id integer;
begin
 if tg_op='UPDATE' and new.bmr_id is not distinct from old.bmr_id then return new;end if;
 v_id:=new.bmr_id;
 if v_id is not null and not public.fn_bmr_is_operational(v_id) then
 raise exception using errcode='23514',message=format('BMR %s is not ACTIVE and cannot be assigned to new operational records',v_id);
 end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_guard_bmr_historical_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
 if tg_op='DELETE' then
  if old.lifecycle_status<>'ACTIVE' then raise exception using errcode='23514',message='Historical BMR cannot be deleted';end if;
  return old;
 end if;
 if old.lifecycle_status in ('SUPERSEDED','CANCELLED') then
  if (new.item,new.bn,new.product_id,new.batch_size,new.uom,new.lifecycle_status)
     is distinct from (old.item,old.bn,old.product_id,old.batch_size,old.uom,old.lifecycle_status) then
    raise exception using errcode='23514',message='Historical BMR identity and lifecycle are immutable';
  end if;
 end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.trg_touch_updated()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
begin
  new.updated_at := now();
  return new;
end$function$
;

CREATE OR REPLACE FUNCTION public.trg_bph_snap_month()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_month date;
begin
  -- pick a month anchor: prefer incoming window_from, else window_to, else today
  v_month := date_trunc('month',
              coalesce(new.window_from, new.window_to, current_date)
            )::date;

  new.window_from := v_month;
  new.window_to   := (v_month + interval '1 month' - interval '1 day')::date;
  return new;
end
$function$
;

CREATE OR REPLACE FUNCTION public.trg_bph_sync_from_plan_month()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
begin
  if new.plan_month is not null then
    new.window_from := date_trunc('month', new.plan_month)::date;
    new.window_to   := (new.window_from + interval '1 month' - interval '1 day')::date;
  end if;
  return new;
end$function$
;

CREATE OR REPLACE FUNCTION public.bmr_block_changes_if_mapped()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_mapped boolean;
  v_admin_size_gate boolean := false;
begin
  v_admin_size_gate :=
    current_user in ('postgres','service_role')
    and nullif(current_setting('app.bmr_admin_correction_request', true), '') is not null
    and upper(coalesce(current_setting('app.bmr_admin_correction_operation', true),'')) = 'CORRECT_BMR_SIZE';

  select exists (
    select 1 from public.batch_plan_batches b where b.bmr_id = old.id
  ) into v_mapped;

  if tg_op = 'DELETE' then
    if v_mapped then
      raise exception using
        errcode='23503',
        message=format('BMR id=%s cannot be deleted: it is linked to batch_plan_batches', old.id);
    end if;
    return old;
  end if;

  if v_mapped and new.bn is distinct from old.bn then
    raise exception using
      errcode='23514',
      message=format('BMR % is mapped to a plan; its batch number is immutable. Create the correct BMR and remap instead.', old.id);
  end if;

  if v_mapped
     and new.batch_size is distinct from old.batch_size
     and not v_admin_size_gate then
    raise exception using
      errcode='23514',
      message=format('BMR % is mapped to a plan; size cannot be changed directly', old.id);
  end if;

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.bmr_admin_assert_not_operational(p_bmr_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'lab', 'pg_temp'
AS $function$
declare
  v_bmr public.bmr_details%rowtype;
  v_work_log_count integer;
  v_analysis_count integer;
  v_control_sample_count integer;
  v_op text := upper(coalesce(current_setting('app.bmr_admin_correction_operation', true), ''));
begin
  select * into v_bmr
  from public.bmr_details
  where id = p_bmr_id;

  if not found then
    raise exception using errcode='23514', message=format('BMR %s not found', p_bmr_id);
  end if;

  select count(*)::integer into v_work_log_count
  from public.daily_work_log d
  where lower(btrim(d.item)) = lower(btrim(v_bmr.item))
    and btrim(d.batch_number) = btrim(v_bmr.bn);

  select count(*)::integer into v_analysis_count
  from lab.analysis_record ar
  where ar.bmr_id = p_bmr_id;

  select count(*)::integer into v_control_sample_count
  from lab.control_sample cs
  where cs.bmr_id = p_bmr_id;

  if (v_work_log_count > 0 or v_analysis_count > 0 or v_control_sample_count > 0)
     and v_op not in ('CORRECT_BMR_NUMBER','CORRECT_BMR_SIZE') then
    raise exception using
      errcode = '23514',
      message = format(
        'BMR %s is operationally used; remap/unlink is blocked (work_logs=%s, lab_analyses=%s, control_samples=%s)',
        p_bmr_id, v_work_log_count, v_analysis_count, v_control_sample_count
      );
  end if;

  return jsonb_build_object(
    'work_log_count', v_work_log_count,
    'lab_analysis_count', v_analysis_count,
    'control_sample_count', v_control_sample_count,
    'operationally_used', (v_work_log_count > 0 or v_analysis_count > 0 or v_control_sample_count > 0),
    'snapshot_sync_required', (
      v_op in ('CORRECT_BMR_NUMBER','CORRECT_BMR_SIZE')
      and (v_work_log_count > 0 or v_analysis_count > 0 or v_control_sample_count > 0)
    )
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rpc_admin_correct_bmr_plan_mapping_internal_v1(p_operation_type text, p_batch_plan_batch_id bigint, p_target_bmr_id integer DEFAULT NULL::integer, p_new_bn text DEFAULT NULL::text, p_new_batch_size numeric DEFAULT NULL::numeric, p_reason text DEFAULT NULL::text, p_supporting_reference text DEFAULT NULL::text, p_impact_acknowledged boolean DEFAULT false, p_client_request_id uuid DEFAULT gen_random_uuid())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'lab', 'auth', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_op text := upper(btrim(coalesce(p_operation_type,'')));
  v_reason text := btrim(coalesce(p_reason,''));
  v_batch record;
  v_old_bmr public.bmr_details%rowtype;
  v_target_bmr public.bmr_details%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_validation jsonb := '{}'::jsonb;
  v_result text;
  v_new_bmr_id integer;
  v_new_bn text;
  v_new_size numeric;
  v_correction_no text;
  v_existing public.bmr_administrative_corrections%rowtype;
  v_epsilon numeric := 0.000001;
  v_work_logs_updated integer := 0;
  v_lab_rows_updated integer := 0;
  v_control_samples_updated integer := 0;
begin
  if v_uid is null then
    raise exception using errcode='42501', message='Not authenticated';
  end if;

  perform public.require_permission('role:manager-bmr-admin-correction', true);

  if p_client_request_id is null then
    raise exception using errcode='23514', message='client_request_id is required';
  end if;

  select * into v_existing
  from public.bmr_administrative_corrections
  where client_request_id = p_client_request_id;

  if found then
    if v_existing.requested_by <> v_uid then
      raise exception using errcode='42501', message='client_request_id belongs to another user';
    end if;
    return jsonb_build_object(
      'correction_id', v_existing.id,
      'correction_no', v_existing.correction_no,
      'operation_type', v_existing.operation_type,
      'operation_result', v_existing.operation_result,
      'status', v_existing.status,
      'batch_plan_batch_id', v_existing.batch_plan_batch_id,
      'old_bmr_id', v_existing.old_bmr_id,
      'new_bmr_id', v_existing.new_bmr_id,
      'old_bn', v_existing.old_bn,
      'new_bn', v_existing.new_bn,
      'old_batch_size', v_existing.old_bmr_batch_size,
      'new_batch_size', v_existing.new_bmr_batch_size,
      'planned_batch_size', v_existing.planned_batch_size,
      'executed_at', v_existing.executed_at,
      'validation', v_existing.validation_snapshot,
      'idempotent_replay', true
    );
  end if;

  if v_op not in ('REMAP_BMR','UNLINK_BMR','CORRECT_BMR_NUMBER','CORRECT_BMR_SIZE') then
    raise exception using errcode='23514', message='Invalid administrative correction operation';
  end if;
  if length(v_reason) < 10 then
    raise exception using errcode='23514', message='A clear correction reason of at least 10 characters is required';
  end if;
  if coalesce(p_impact_acknowledged,false) is not true then
    raise exception using errcode='23514', message='Operational impact acknowledgement is required';
  end if;

  select b.*, h.status as header_status, h.plan_title,
         l.final_make_qty, l.residual_qty, l.batch_count
  into v_batch
  from public.batch_plan_batches b
  join public.batch_plan_headers h on h.id=b.header_id
  join public.batch_plan_lines l on l.id=b.line_id
  where b.id=p_batch_plan_batch_id
  for update of b;

  if not found then
    raise exception using errcode='23514', message='Planned batch not found';
  end if;

  if v_batch.header_status not in ('draft','submitted','applied') then
    raise exception using
      errcode='23514',
      message=format('Administrative correction is only for active draft/submitted/applied plans (current=%s)', v_batch.header_status);
  end if;

  if v_batch.bmr_id is not null then
    select * into v_old_bmr
    from public.bmr_details
    where id=v_batch.bmr_id
    for update;
  end if;

  v_before := jsonb_build_object(
    'plan_batch', jsonb_build_object(
      'id', v_batch.id, 'header_id', v_batch.header_id,
      'header_status', v_batch.header_status, 'line_id', v_batch.line_id,
      'product_id', v_batch.product_id, 'month_start', v_batch.month_start,
      'batch_no_seq', v_batch.batch_no_seq, 'planned_batch_size', v_batch.batch_size,
      'bmr_id', v_batch.bmr_id, 'bmr_linked_at', v_batch.bmr_linked_at,
      'bmr_linked_by', v_batch.bmr_linked_by
    ),
    'bmr', case when v_batch.bmr_id is null then null else to_jsonb(v_old_bmr) end
  );

  perform set_config('app.bmr_admin_correction_request', p_client_request_id::text, true);
  perform set_config('app.bmr_admin_correction_operation', v_op, true);

  if v_op = 'UNLINK_BMR' then
    if v_batch.bmr_id is null then
      raise exception using errcode='23514', message='Planned batch is already unmapped';
    end if;
    v_validation := public.bmr_admin_assert_not_operational(v_batch.bmr_id);
    update public.batch_plan_batches
    set bmr_id=null, bmr_linked_at=null, bmr_linked_by=null, updated_at=now()
    where id=v_batch.id;
    v_result := 'UNLINKED';
    v_new_bmr_id := null; v_new_bn := null; v_new_size := null;

  elsif v_op = 'REMAP_BMR' then
    if p_target_bmr_id is null then
      raise exception using errcode='23514', message='target_bmr_id is required for REMAP_BMR';
    end if;
    if v_batch.bmr_id = p_target_bmr_id then
      raise exception using errcode='23514', message='Target BMR is already mapped to this planned batch';
    end if;
    if v_batch.bmr_id is not null then
      v_validation := jsonb_set(v_validation, '{old_bmr}', public.bmr_admin_assert_not_operational(v_batch.bmr_id), true);
    end if;
    select * into v_target_bmr from public.bmr_details where id=p_target_bmr_id for update;
    if not found then raise exception using errcode='23514', message='Target BMR not found'; end if;
    if v_target_bmr.product_id <> v_batch.product_id then
      raise exception using errcode='23514', message='Target BMR product does not match planned batch product';
    end if;
    if abs(v_target_bmr.batch_size - v_batch.batch_size) > v_epsilon then
      raise exception using errcode='23514', message='Target BMR batch size does not match the planned batch size';
    end if;
    if exists (select 1 from public.batch_plan_batches x where x.bmr_id=p_target_bmr_id and x.id<>v_batch.id) then
      raise exception using errcode='23514', message='Target BMR is already mapped to another planned batch';
    end if;
    v_validation := jsonb_set(v_validation, '{target_bmr}', public.bmr_admin_assert_not_operational(p_target_bmr_id), true);
    update public.batch_plan_batches
    set bmr_id=p_target_bmr_id, bmr_linked_at=now(), bmr_linked_by=v_uid, updated_at=now()
    where id=v_batch.id;
    v_result := 'REMAPPED';
    v_new_bmr_id := p_target_bmr_id; v_new_bn := v_target_bmr.bn; v_new_size := v_target_bmr.batch_size;

  elsif v_op = 'CORRECT_BMR_NUMBER' then
    if v_batch.bmr_id is null then raise exception using errcode='23514', message='A mapped BMR is required for number correction'; end if;
    if nullif(btrim(coalesce(p_new_bn,'')),'') is null then raise exception using errcode='23514', message='new_bn is required'; end if;
    if btrim(p_new_bn) = v_old_bmr.bn then raise exception using errcode='23514', message='New BMR number is unchanged'; end if;

    v_validation := public.bmr_admin_assert_not_operational(v_batch.bmr_id);

    update public.bmr_details set bn=btrim(p_new_bn) where id=v_batch.bmr_id;

    update public.daily_work_log
    set batch_number=btrim(p_new_bn)
    where lower(btrim(item))=lower(btrim(v_old_bmr.item))
      and btrim(batch_number)=btrim(v_old_bmr.bn);
    get diagnostics v_work_logs_updated = row_count;

    update lab.analysis_record
    set batch_no_snapshot=btrim(p_new_bn), updated_at=now(), updated_by=v_uid
    where bmr_id=v_batch.bmr_id;
    get diagnostics v_lab_rows_updated = row_count;

    update lab.control_sample
    set batch_no_snapshot=btrim(p_new_bn), updated_at=now(), updated_by=v_uid
    where bmr_id=v_batch.bmr_id;
    get diagnostics v_control_samples_updated = row_count;

    v_validation := v_validation || jsonb_build_object(
      'snapshot_sync', jsonb_build_object(
        'work_logs_updated', v_work_logs_updated,
        'lab_analyses_updated', v_lab_rows_updated,
        'control_samples_updated', v_control_samples_updated
      )
    );

    v_result := 'BMR_NUMBER_CORRECTED_MAPPING_RETAINED';
    v_new_bmr_id := v_batch.bmr_id; v_new_bn := btrim(p_new_bn); v_new_size := v_old_bmr.batch_size;

  elsif v_op = 'CORRECT_BMR_SIZE' then
    if v_batch.bmr_id is null then raise exception using errcode='23514', message='A mapped BMR is required for size correction'; end if;
    if p_new_batch_size is null or p_new_batch_size <= 0 then raise exception using errcode='23514', message='new_batch_size must be greater than zero'; end if;
    if p_new_batch_size is not distinct from v_old_bmr.batch_size then raise exception using errcode='23514', message='New BMR batch size is unchanged'; end if;

    v_validation := public.bmr_admin_assert_not_operational(v_batch.bmr_id);

    update public.bmr_details set batch_size=p_new_batch_size where id=v_batch.bmr_id;

    update public.daily_work_log
    set batch_size=p_new_batch_size
    where lower(btrim(item))=lower(btrim(v_old_bmr.item))
      and btrim(batch_number)=btrim(v_old_bmr.bn);
    get diagnostics v_work_logs_updated = row_count;

    update lab.analysis_record
    set batch_size_snapshot=p_new_batch_size, updated_at=now(), updated_by=v_uid
    where bmr_id=v_batch.bmr_id;
    get diagnostics v_lab_rows_updated = row_count;

    v_validation := v_validation || jsonb_build_object(
      'snapshot_sync', jsonb_build_object(
        'work_logs_updated', v_work_logs_updated,
        'lab_analyses_updated', v_lab_rows_updated,
        'process_output_quantities_changed', false
      )
    );

    v_new_bmr_id := v_batch.bmr_id; v_new_bn := v_old_bmr.bn; v_new_size := p_new_batch_size;
    if abs(p_new_batch_size - v_batch.batch_size) > v_epsilon then
      update public.batch_plan_batches
      set bmr_id=null, bmr_linked_at=null, bmr_linked_by=null, updated_at=now()
      where id=v_batch.id;
      v_result := 'BMR_SIZE_CORRECTED_AUTO_UNLINKED_SIZE_MISMATCH';
      v_new_bmr_id := null;
    else
      v_result := 'BMR_SIZE_CORRECTED_MAPPING_RETAINED';
    end if;
  end if;

  select jsonb_build_object(
    'plan_batch', jsonb_build_object(
      'id', b.id, 'header_id', b.header_id, 'line_id', b.line_id,
      'product_id', b.product_id, 'month_start', b.month_start,
      'batch_no_seq', b.batch_no_seq, 'planned_batch_size', b.batch_size,
      'bmr_id', b.bmr_id, 'bmr_linked_at', b.bmr_linked_at,
      'bmr_linked_by', b.bmr_linked_by
    ),
    'bmr', case when coalesce(b.bmr_id, v_batch.bmr_id) is null then null
                else (select to_jsonb(d) from public.bmr_details d where d.id=coalesce(b.bmr_id, v_batch.bmr_id)) end
  ) into v_after
  from public.batch_plan_batches b where b.id=v_batch.id;

  v_correction_no := 'BMR-AC-' || to_char(current_date,'YYYY') || '-' || lpad(nextval('public.bmr_admin_correction_no_seq')::text, 6, '0');

  insert into public.bmr_administrative_corrections(
    correction_no, client_request_id, operation_type, operation_result,
    batch_plan_batch_id, batch_plan_header_id, product_id,
    old_bmr_id, new_bmr_id, old_bn, new_bn,
    old_bmr_batch_size, new_bmr_batch_size, planned_batch_size, uom,
    reason, supporting_reference, impact_acknowledged,
    before_snapshot, after_snapshot, validation_snapshot,
    requested_by, executed_by
  ) values (
    v_correction_no, p_client_request_id, v_op, v_result,
    v_batch.id, v_batch.header_id, v_batch.product_id,
    v_batch.bmr_id, v_new_bmr_id,
    case when v_batch.bmr_id is null then null else v_old_bmr.bn end,
    v_new_bn,
    case when v_batch.bmr_id is null then null else v_old_bmr.batch_size end,
    v_new_size, v_batch.batch_size,
    case when v_batch.bmr_id is null then v_target_bmr.uom else v_old_bmr.uom end,
    v_reason, nullif(btrim(coalesce(p_supporting_reference,'')),''), true,
    v_before, v_after, v_validation,
    v_uid, v_uid
  );

  return jsonb_build_object(
    'correction_no', v_correction_no, 'operation_type', v_op,
    'operation_result', v_result, 'status', 'COMPLETED',
    'batch_plan_batch_id', v_batch.id, 'header_id', v_batch.header_id,
    'header_status', v_batch.header_status, 'old_bmr_id', v_batch.bmr_id,
    'new_bmr_id', v_new_bmr_id,
    'old_bn', case when v_batch.bmr_id is null then null else v_old_bmr.bn end,
    'new_bn', v_new_bn,
    'old_batch_size', case when v_batch.bmr_id is null then null else v_old_bmr.batch_size end,
    'new_batch_size', v_new_size, 'planned_batch_size', v_batch.batch_size,
    'plan_batch_size_changed', false,
    'snapshot_sync', coalesce(v_validation->'snapshot_sync','{}'::jsonb),
    'executed_at', now(), 'idempotent_replay', false
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rpc_admin_correct_bmr_plan_mapping_internal_v1(p_operation_type text, p_batch_plan_batch_id bigint, p_target_bmr_id integer DEFAULT NULL::integer, p_new_bn text DEFAULT NULL::text, p_new_batch_size numeric DEFAULT NULL::numeric, p_reason text DEFAULT NULL::text, p_supporting_reference text DEFAULT NULL::text, p_impact_acknowledged boolean DEFAULT false, p_client_request_id uuid DEFAULT gen_random_uuid())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'lab', 'auth', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_op text := upper(btrim(coalesce(p_operation_type,'')));
  v_reason text := btrim(coalesce(p_reason,''));
  v_batch record;
  v_old_bmr public.bmr_details%rowtype;
  v_target_bmr public.bmr_details%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_validation jsonb := '{}'::jsonb;
  v_result text;
  v_new_bmr_id integer;
  v_new_bn text;
  v_new_size numeric;
  v_correction_no text;
  v_existing public.bmr_administrative_corrections%rowtype;
  v_epsilon numeric := 0.000001;
  v_work_logs_updated integer := 0;
  v_lab_rows_updated integer := 0;
  v_control_samples_updated integer := 0;
begin
  if v_uid is null then
    raise exception using errcode='42501', message='Not authenticated';
  end if;

  perform public.require_permission('role:manager-bmr-admin-correction', true);

  if p_client_request_id is null then
    raise exception using errcode='23514', message='client_request_id is required';
  end if;

  select * into v_existing
  from public.bmr_administrative_corrections
  where client_request_id = p_client_request_id;

  if found then
    if v_existing.requested_by <> v_uid then
      raise exception using errcode='42501', message='client_request_id belongs to another user';
    end if;
    return jsonb_build_object(
      'correction_id', v_existing.id,
      'correction_no', v_existing.correction_no,
      'operation_type', v_existing.operation_type,
      'operation_result', v_existing.operation_result,
      'status', v_existing.status,
      'batch_plan_batch_id', v_existing.batch_plan_batch_id,
      'old_bmr_id', v_existing.old_bmr_id,
      'new_bmr_id', v_existing.new_bmr_id,
      'old_bn', v_existing.old_bn,
      'new_bn', v_existing.new_bn,
      'old_batch_size', v_existing.old_bmr_batch_size,
      'new_batch_size', v_existing.new_bmr_batch_size,
      'planned_batch_size', v_existing.planned_batch_size,
      'executed_at', v_existing.executed_at,
      'validation', v_existing.validation_snapshot,
      'idempotent_replay', true
    );
  end if;

  if v_op not in ('REMAP_BMR','UNLINK_BMR','CORRECT_BMR_NUMBER','CORRECT_BMR_SIZE') then
    raise exception using errcode='23514', message='Invalid administrative correction operation';
  end if;
  if length(v_reason) < 10 then
    raise exception using errcode='23514', message='A clear correction reason of at least 10 characters is required';
  end if;
  if coalesce(p_impact_acknowledged,false) is not true then
    raise exception using errcode='23514', message='Operational impact acknowledgement is required';
  end if;

  select b.*, h.status as header_status, h.plan_title,
         l.final_make_qty, l.residual_qty, l.batch_count
  into v_batch
  from public.batch_plan_batches b
  join public.batch_plan_headers h on h.id=b.header_id
  join public.batch_plan_lines l on l.id=b.line_id
  where b.id=p_batch_plan_batch_id
  for update of b;

  if not found then
    raise exception using errcode='23514', message='Planned batch not found';
  end if;

  if v_batch.header_status not in ('draft','submitted','applied') then
    raise exception using
      errcode='23514',
      message=format('Administrative correction is only for active draft/submitted/applied plans (current=%s)', v_batch.header_status);
  end if;

  if v_batch.bmr_id is not null then
    select * into v_old_bmr
    from public.bmr_details
    where id=v_batch.bmr_id
    for update;
  end if;

  v_before := jsonb_build_object(
    'plan_batch', jsonb_build_object(
      'id', v_batch.id, 'header_id', v_batch.header_id,
      'header_status', v_batch.header_status, 'line_id', v_batch.line_id,
      'product_id', v_batch.product_id, 'month_start', v_batch.month_start,
      'batch_no_seq', v_batch.batch_no_seq, 'planned_batch_size', v_batch.batch_size,
      'bmr_id', v_batch.bmr_id, 'bmr_linked_at', v_batch.bmr_linked_at,
      'bmr_linked_by', v_batch.bmr_linked_by
    ),
    'bmr', case when v_batch.bmr_id is null then null else to_jsonb(v_old_bmr) end
  );

  perform set_config('app.bmr_admin_correction_request', p_client_request_id::text, true);
  perform set_config('app.bmr_admin_correction_operation', v_op, true);

  if v_op = 'UNLINK_BMR' then
    if v_batch.bmr_id is null then
      raise exception using errcode='23514', message='Planned batch is already unmapped';
    end if;
    v_validation := public.bmr_admin_assert_not_operational(v_batch.bmr_id);
    update public.batch_plan_batches
    set bmr_id=null, bmr_linked_at=null, bmr_linked_by=null, updated_at=now()
    where id=v_batch.id;
    v_result := 'UNLINKED';
    v_new_bmr_id := null; v_new_bn := null; v_new_size := null;

  elsif v_op = 'REMAP_BMR' then
    if p_target_bmr_id is null then
      raise exception using errcode='23514', message='target_bmr_id is required for REMAP_BMR';
    end if;
    if v_batch.bmr_id = p_target_bmr_id then
      raise exception using errcode='23514', message='Target BMR is already mapped to this planned batch';
    end if;
    if v_batch.bmr_id is not null then
      v_validation := jsonb_set(v_validation, '{old_bmr}', public.bmr_admin_assert_not_operational(v_batch.bmr_id), true);
    end if;
    select * into v_target_bmr from public.bmr_details where id=p_target_bmr_id for update;
    if not found then raise exception using errcode='23514', message='Target BMR not found'; end if;
    if v_target_bmr.product_id <> v_batch.product_id then
      raise exception using errcode='23514', message='Target BMR product does not match planned batch product';
    end if;
    if abs(v_target_bmr.batch_size - v_batch.batch_size) > v_epsilon then
      raise exception using errcode='23514', message='Target BMR batch size does not match the planned batch size';
    end if;
    if exists (select 1 from public.batch_plan_batches x where x.bmr_id=p_target_bmr_id and x.id<>v_batch.id) then
      raise exception using errcode='23514', message='Target BMR is already mapped to another planned batch';
    end if;
    v_validation := jsonb_set(v_validation, '{target_bmr}', public.bmr_admin_assert_not_operational(p_target_bmr_id), true);
    update public.batch_plan_batches
    set bmr_id=p_target_bmr_id, bmr_linked_at=now(), bmr_linked_by=v_uid, updated_at=now()
    where id=v_batch.id;
    v_result := 'REMAPPED';
    v_new_bmr_id := p_target_bmr_id; v_new_bn := v_target_bmr.bn; v_new_size := v_target_bmr.batch_size;

  elsif v_op = 'CORRECT_BMR_NUMBER' then
    if v_batch.bmr_id is null then raise exception using errcode='23514', message='A mapped BMR is required for number correction'; end if;
    if nullif(btrim(coalesce(p_new_bn,'')),'') is null then raise exception using errcode='23514', message='new_bn is required'; end if;
    if btrim(p_new_bn) = v_old_bmr.bn then raise exception using errcode='23514', message='New BMR number is unchanged'; end if;

    v_validation := public.bmr_admin_assert_not_operational(v_batch.bmr_id);

    update public.bmr_details set bn=btrim(p_new_bn) where id=v_batch.bmr_id;

    update public.daily_work_log
    set batch_number=btrim(p_new_bn)
    where lower(btrim(item))=lower(btrim(v_old_bmr.item))
      and btrim(batch_number)=btrim(v_old_bmr.bn);
    get diagnostics v_work_logs_updated = row_count;

    update lab.analysis_record
    set batch_no_snapshot=btrim(p_new_bn), updated_at=now(), updated_by=v_uid
    where bmr_id=v_batch.bmr_id;
    get diagnostics v_lab_rows_updated = row_count;

    update lab.control_sample
    set batch_no_snapshot=btrim(p_new_bn), updated_at=now(), updated_by=v_uid
    where bmr_id=v_batch.bmr_id;
    get diagnostics v_control_samples_updated = row_count;

    v_validation := v_validation || jsonb_build_object(
      'snapshot_sync', jsonb_build_object(
        'work_logs_updated', v_work_logs_updated,
        'lab_analyses_updated', v_lab_rows_updated,
        'control_samples_updated', v_control_samples_updated
      )
    );

    v_result := 'BMR_NUMBER_CORRECTED_MAPPING_RETAINED';
    v_new_bmr_id := v_batch.bmr_id; v_new_bn := btrim(p_new_bn); v_new_size := v_old_bmr.batch_size;

  elsif v_op = 'CORRECT_BMR_SIZE' then
    if v_batch.bmr_id is null then raise exception using errcode='23514', message='A mapped BMR is required for size correction'; end if;
    if p_new_batch_size is null or p_new_batch_size <= 0 then raise exception using errcode='23514', message='new_batch_size must be greater than zero'; end if;
    if p_new_batch_size is not distinct from v_old_bmr.batch_size then raise exception using errcode='23514', message='New BMR batch size is unchanged'; end if;

    v_validation := public.bmr_admin_assert_not_operational(v_batch.bmr_id);

    update public.bmr_details set batch_size=p_new_batch_size where id=v_batch.bmr_id;

    update public.daily_work_log
    set batch_size=p_new_batch_size
    where lower(btrim(item))=lower(btrim(v_old_bmr.item))
      and btrim(batch_number)=btrim(v_old_bmr.bn);
    get diagnostics v_work_logs_updated = row_count;

    update lab.analysis_record
    set batch_size_snapshot=p_new_batch_size, updated_at=now(), updated_by=v_uid
    where bmr_id=v_batch.bmr_id;
    get diagnostics v_lab_rows_updated = row_count;

    v_validation := v_validation || jsonb_build_object(
      'snapshot_sync', jsonb_build_object(
        'work_logs_updated', v_work_logs_updated,
        'lab_analyses_updated', v_lab_rows_updated,
        'process_output_quantities_changed', false
      )
    );

    v_new_bmr_id := v_batch.bmr_id; v_new_bn := v_old_bmr.bn; v_new_size := p_new_batch_size;
    if abs(p_new_batch_size - v_batch.batch_size) > v_epsilon then
      update public.batch_plan_batches
      set bmr_id=null, bmr_linked_at=null, bmr_linked_by=null, updated_at=now()
      where id=v_batch.id;
      v_result := 'BMR_SIZE_CORRECTED_AUTO_UNLINKED_SIZE_MISMATCH';
      v_new_bmr_id := null;
    else
      v_result := 'BMR_SIZE_CORRECTED_MAPPING_RETAINED';
    end if;
  end if;

  select jsonb_build_object(
    'plan_batch', jsonb_build_object(
      'id', b.id, 'header_id', b.header_id, 'line_id', b.line_id,
      'product_id', b.product_id, 'month_start', b.month_start,
      'batch_no_seq', b.batch_no_seq, 'planned_batch_size', b.batch_size,
      'bmr_id', b.bmr_id, 'bmr_linked_at', b.bmr_linked_at,
      'bmr_linked_by', b.bmr_linked_by
    ),
    'bmr', case when coalesce(b.bmr_id, v_batch.bmr_id) is null then null
                else (select to_jsonb(d) from public.bmr_details d where d.id=coalesce(b.bmr_id, v_batch.bmr_id)) end
  ) into v_after
  from public.batch_plan_batches b where b.id=v_batch.id;

  v_correction_no := 'BMR-AC-' || to_char(current_date,'YYYY') || '-' || lpad(nextval('public.bmr_admin_correction_no_seq')::text, 6, '0');

  insert into public.bmr_administrative_corrections(
    correction_no, client_request_id, operation_type, operation_result,
    batch_plan_batch_id, batch_plan_header_id, product_id,
    old_bmr_id, new_bmr_id, old_bn, new_bn,
    old_bmr_batch_size, new_bmr_batch_size, planned_batch_size, uom,
    reason, supporting_reference, impact_acknowledged,
    before_snapshot, after_snapshot, validation_snapshot,
    requested_by, executed_by
  ) values (
    v_correction_no, p_client_request_id, v_op, v_result,
    v_batch.id, v_batch.header_id, v_batch.product_id,
    v_batch.bmr_id, v_new_bmr_id,
    case when v_batch.bmr_id is null then null else v_old_bmr.bn end,
    v_new_bn,
    case when v_batch.bmr_id is null then null else v_old_bmr.batch_size end,
    v_new_size, v_batch.batch_size,
    case when v_batch.bmr_id is null then v_target_bmr.uom else v_old_bmr.uom end,
    v_reason, nullif(btrim(coalesce(p_supporting_reference,'')),''), true,
    v_before, v_after, v_validation,
    v_uid, v_uid
  );

  return jsonb_build_object(
    'correction_no', v_correction_no, 'operation_type', v_op,
    'operation_result', v_result, 'status', 'COMPLETED',
    'batch_plan_batch_id', v_batch.id, 'header_id', v_batch.header_id,
    'header_status', v_batch.header_status, 'old_bmr_id', v_batch.bmr_id,
    'new_bmr_id', v_new_bmr_id,
    'old_bn', case when v_batch.bmr_id is null then null else v_old_bmr.bn end,
    'new_bn', v_new_bn,
    'old_batch_size', case when v_batch.bmr_id is null then null else v_old_bmr.batch_size end,
    'new_batch_size', v_new_size, 'planned_batch_size', v_batch.batch_size,
    'plan_batch_size_changed', false,
    'snapshot_sync', coalesce(v_validation->'snapshot_sync','{}'::jsonb),
    'executed_at', now(), 'idempotent_replay', false
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rpc_admin_correct_bmr_plan_mapping(p_operation_type text, p_batch_plan_batch_id bigint, p_target_bmr_id integer DEFAULT NULL::integer, p_new_bn text DEFAULT NULL::text, p_new_batch_size numeric DEFAULT NULL::numeric, p_reason text DEFAULT NULL::text, p_supporting_reference text DEFAULT NULL::text, p_impact_acknowledged boolean DEFAULT false, p_client_request_id uuid DEFAULT gen_random_uuid())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'lab', 'auth', 'pg_temp'
AS $function$
declare
  v_op text := upper(btrim(coalesce(p_operation_type,'')));
begin
  if auth.uid() is null then
    raise exception using errcode='42501', message='Not authenticated';
  end if;

  perform public.require_permission('role:manager-bmr-admin-correction', true);

  if v_op = 'CORRECT_BMR_NUMBER' then
    raise exception using
      errcode='23514',
      message='BMR number correction is retired. Create the BMR with the required batch number and use governed REMAP_BMR when eligible.';
  end if;

  if v_op not in ('REMAP_BMR','UNLINK_BMR','CORRECT_BMR_SIZE') then
    raise exception using errcode='23514', message='Invalid administrative correction operation';
  end if;

  return public.rpc_admin_correct_bmr_plan_mapping_internal_v1(
    p_operation_type,
    p_batch_plan_batch_id,
    p_target_bmr_id,
    null,
    p_new_batch_size,
    p_reason,
    p_supporting_reference,
    p_impact_acknowledged,
    p_client_request_id
  );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.trg_bmr_admin_completed_remap_supersede()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare old_product bigint; new_product bigint;
begin
 if new.status <> 'COMPLETED' or new.operation_type <> 'REMAP_BMR' or new.old_bmr_id is null or new.new_bmr_id is null or new.old_bmr_id=new.new_bmr_id then return new;end if;
 select product_id into old_product from public.bmr_details where id=new.old_bmr_id for update;
 select product_id into new_product from public.bmr_details where id=new.new_bmr_id;
 if old_product is null or new_product is null or old_product <> new_product or new.product_id is distinct from old_product then
 raise exception 'Cannot supersede BMR with mismatched product identities (old %, new %)',new.old_bmr_id,new.new_bmr_id;
 end if;
 if exists(select 1 from public.batch_plan_batches where bmr_id=new.old_bmr_id) then raise exception 'Cannot supersede BMR still assigned to a production batch plan';end if;
 if not exists(select 1 from public.bmr_details where id=new.new_bmr_id and lifecycle_status='ACTIVE') then raise exception 'Replacement BMR must be ACTIVE';end if;
 update public.bmr_details set lifecycle_status='SUPERSEDED' where id=new.old_bmr_id and lifecycle_status='ACTIVE';
 return new;
end $function$
;
-- Preserve original CRLF within the stored bodies without relying on SQL file line endings.
do $restore$
begin
  execute E'CREATE OR REPLACE FUNCTION public.batch_plan_apply_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''pg_catalog'', ''public'', ''public'', ''pg_temp''
AS $function$\r
declare\r
  v_unmapped int;\r
begin\r
  if NEW.status = ''applied'' and OLD.status is distinct from ''applied'' then\r
    select count(*) into v_unmapped\r
    from public.batch_plan_batches b\r
    where b.header_id = NEW.id\r
      and b.bmr_id is null;\r
\r
    if v_unmapped > 0 then\r
      raise exception\r
        ''Cannot apply header %: % unmapped batches remain'',\r
        NEW.id, v_unmapped;\r
    end if;\r
  end if;\r
\r
  NEW.updated_at := now();\r
  return NEW;\r
end;\r
$function$
';
  execute E'CREATE OR REPLACE FUNCTION public.map_batch_to_bmr_by_bn(p_batch_id bigint, p_bn text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''pg_catalog'', ''public'', ''public'', ''pg_temp''
AS $function$\r
DECLARE\r
  v_prod_id   bigint;\r
  v_size      numeric;\r
  v_from      date;\r
  v_to        date;\r
  v_pick_id   bigint;\r
  v_eps       numeric := 1e-6;\r
  v_wip_cnt   int;\r
  v_uid       uuid;\r
BEGIN\r
  SELECT b.product_id, b.batch_size, h.window_from, h.window_to\r
    INTO v_prod_id, v_size, v_from, v_to\r
  FROM public.batch_plan_batches b\r
  JOIN public.batch_plan_headers h ON h.id = b.header_id\r
  WHERE b.id = p_batch_id;\r
\r
  IF v_prod_id IS NULL THEN\r
    RAISE check_violation USING MESSAGE = ''Batch not found'';\r
  END IF;\r
\r
  SELECT x.bmr_id\r
    INTO v_pick_id\r
  FROM public.bmr_card_not_initiated x\r
  WHERE x.product_id = v_prod_id\r
    AND x.bn = p_bn\r
\r
    -- allow 7 day margin on both ends\r
    AND x.created_at::date BETWEEN (v_from - INTERVAL ''7 days'')::date\r
                              AND (v_to   + INTERVAL ''7 days'')::date\r
\r
    AND ABS(COALESCE(x.batch_size,0) - COALESCE(v_size,0)) <= v_eps\r
  ORDER BY x.created_at\r
  LIMIT 1;\r
\r
  IF v_pick_id IS NULL THEN\r
    RAISE check_violation USING MESSAGE = ''BN not eligible for this batch in the plan window'';\r
  END IF;\r
\r
  SELECT COUNT(*) INTO v_wip_cnt\r
    FROM public.v_wip_batches w\r
   WHERE w.product_id = v_prod_id\r
     AND w.batch_number = p_bn;\r
\r
  IF v_wip_cnt > 0 THEN\r
    RAISE check_violation USING MESSAGE = ''BN is already in WIP; mapping blocked'';\r
  END IF;\r
\r
  IF EXISTS (\r
    SELECT 1\r
    FROM public.batch_plan_batches\r
    WHERE bmr_id = v_pick_id\r
      AND id <> p_batch_id\r
  ) THEN\r
    RAISE check_violation USING MESSAGE = ''This BMR is already mapped to another batch'';\r
  END IF;\r
\r
  BEGIN\r
    v_uid := auth.uid();\r
  EXCEPTION WHEN OTHERS THEN\r
    v_uid := NULL;\r
  END;\r
\r
  UPDATE public.batch_plan_batches\r
     SET bmr_id = v_pick_id,\r
         bmr_linked_at = NOW(),\r
         bmr_linked_by = COALESCE(v_uid, bmr_linked_by),\r
         updated_at = NOW()\r
   WHERE id = p_batch_id;\r
END;\r
$function$
';
  execute E'CREATE OR REPLACE FUNCTION public.map_batch_to_bmr(p_batch_id bigint, p_bmr_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''pg_catalog'', ''public'', ''public'', ''pg_temp''
AS $function$\r
declare\r
  v_hdr_id bigint;\r
  v_prod   bigint;\r
  v_bn     text;\r
  v_size   numeric;\r
  v_uom    text;\r
  v_wip    boolean;\r
begin\r
  -- batch exists?\r
  select header_id, product_id into v_hdr_id, v_prod\r
  from public.batch_plan_batches\r
  where id = p_batch_id;\r
  if v_hdr_id is null then\r
    raise exception ''Batch % not found'', p_batch_id;\r
  end if;\r
\r
  -- bmr exists and matches product?\r
  select bd.product_id, bd.bn, bd.batch_size, bd.uom\r
    into v_prod, v_bn, v_size, v_uom\r
  from public.bmr_details bd\r
  where bd.id = p_bmr_id;\r
\r
  if v_bn is null then\r
    raise exception ''BMR % not found'', p_bmr_id;\r
  end if;\r
\r
  -- product match\r
  perform 1\r
  from public.bmr_details bd\r
  where bd.id = p_bmr_id\r
    and bd.product_id = (select product_id from public.batch_plan_batches where id = p_batch_id);\r
  if not found then\r
    raise exception ''Product mismatch between batch % and BMR %'', p_batch_id, p_bmr_id;\r
  end if;\r
\r
  -- guard: BMR in WIP? (don’t allow mapping)\r
  select exists (\r
    select 1\r
    from public.v_wip_batches w\r
    where w.product_id = (select product_id from public.batch_plan_batches where id = p_batch_id)\r
      and w.batch_number = v_bn\r
  ) into v_wip;\r
\r
  if v_wip then\r
    raise exception ''BMR % (BN=%) is currently WIP; mapping blocked'', p_bmr_id, v_bn;\r
  end if;\r
\r
  -- unique guardrail is enforced by uq_bpb_bmr (already present). Just set.\r
  update public.batch_plan_batches\r
  set bmr_id = p_bmr_id,\r
      updated_at = now()\r
  where id = p_batch_id;\r
end;\r
$function$
';
  execute E'CREATE OR REPLACE FUNCTION public.map_plan_batch_to_bmr(p_batch_id bigint, p_bmr_id bigint, p_user uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''pg_catalog'', ''public'', ''public'', ''pg_temp''
AS $function$\r
declare\r
  v_prod     bigint;\r
  v_size     numeric;\r
  v_bmr      record;\r
  v_wip_cnt  int;\r
begin\r
  -- fetch planned batch\r
  select b.product_id, b.batch_size\r
    into v_prod, v_size\r
  from public.batch_plan_batches b\r
  where b.id = p_batch_id\r
  for update;\r
\r
  if not found then\r
    raise exception ''Planned batch % not found'', p_batch_id;\r
  end if;\r
\r
  -- fetch target BMR\r
  select d.id, d.product_id, d.batch_size, d.uom, d.bn\r
    into v_bmr\r
  from public.bmr_details d\r
  where d.id = p_bmr_id\r
  for update;\r
\r
  if not found then\r
    raise exception ''BMR % not found'', p_bmr_id;\r
  end if;\r
\r
  -- product must match\r
  if v_bmr.product_id <> v_prod then\r
    raise exception ''Product mismatch: plan % vs BMR %'', v_prod, v_bmr.product_id;\r
  end if;\r
\r
  -- batch size must match (tiny tolerance)\r
  if abs(coalesce(v_bmr.batch_size,0) - coalesce(v_size,0)) > 1e-6 then\r
    raise exception ''Batch size mismatch: plan % vs BMR %'', v_size, v_bmr.batch_size;\r
  end if;\r
\r
  -- WIP guard: BN already in WIP?\r
  select count(*) into v_wip_cnt\r
  from public.v_wip_batches w\r
  where w.product_id = v_bmr.product_id\r
    and w.batch_number = v_bmr.bn;\r
\r
  if v_wip_cnt > 0 then\r
    raise exception ''BMR % (% % % ) is already WIP; cannot map.'',\r
      v_bmr.bn, v_bmr.batch_size, v_bmr.uom, v_bmr.id;\r
  end if;\r
\r
  -- ensure this BMR isn''t taken by another planned batch\r
  if exists (select 1 from public.batch_plan_batches where bmr_id = p_bmr_id and id <> p_batch_id) then\r
    raise exception ''BMR % is already mapped to a different planned batch'', p_bmr_id;\r
  end if;\r
\r
  -- link\r
  update public.batch_plan_batches\r
     set bmr_id        = p_bmr_id,\r
         bmr_linked_at = now(),\r
         bmr_linked_by = p_user\r
   where id = p_batch_id;\r
end$function$
';
  execute E'CREATE OR REPLACE FUNCTION public.map_plan_batch_to_bnr_by_bn(p_batch_id bigint, p_bn text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''pg_catalog'', ''public'', ''public'', ''pg_temp''
AS $function$\r
declare\r
  v_prod_id   bigint;\r
  v_size      numeric;\r
  v_from      date;\r
  v_to        date;\r
  v_pick_id   bigint;\r
  v_eps       numeric := 1e-6;\r
begin\r
  -- read batch + plan window\r
  select b.product_id, b.batch_size, h.window_from, h.window_to\r
    into v_prod_id, v_size, v_from, v_to\r
  from public.batch_plan_batches b\r
  join public.batch_plan_headers h on h.id = b.header_id\r
  where b.id = p_batch_id;\r
\r
  if v_prod_id is null then\r
    raise exception ''Batch % not found'', p_batch_id;\r
  end if;\r
\r
  -- choose an eligible BMR from your single view\r
  select x.bmr_id\r
    into v_pick_id\r
  from public.bmr_card_not_initiated x\r
  where x.product_id = v_prod_id\r
    and x.bn = p_bn\r
    and x.created_at::date between v_from and v_to\r
    and abs(coalesce(x.batch_size,0) - coalesce(v_size,0)) <= v_eps\r
  order by x.created_at\r
  limit 1;\r
\r
  if v_pick_id is null then\r
    raise exception ''BN % is not eligible for this batch in the plan window'', p_bn;\r
  end if;\r
\r
  -- write mapping; uq_bpb_bmr (unique on bmr_id) prevents reuse elsewhere\r
  update public.batch_plan_batches\r
     set bmr_id = v_pick_id, updated_at = now()\r
   where id = p_batch_id;\r
end;\r
$function$
';
  execute E'CREATE OR REPLACE FUNCTION public.trg_bpb_edit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''public'', ''pg_temp''
AS $function$
declare
  v_status text;
  v_force_unlink boolean := false;
  v_admin_gate boolean := false;
begin
  v_force_unlink := current_setting(''app.allow_force_unlink'', true) = ''1'';
  v_admin_gate :=
    current_user in (''postgres'',''service_role'')
    and nullif(current_setting(''app.bmr_admin_correction_request'', true), '''') is not null;

  select status into v_status
  from public.batch_plan_headers
  where id = case when tg_op=''DELETE'' then old.header_id else new.header_id end;

  if tg_op = ''UPDATE'' and v_admin_gate then
    if new.header_id is not distinct from old.header_id
       and new.line_id is not distinct from old.line_id
       and new.product_id is not distinct from old.product_id
       and new.month_start is not distinct from old.month_start
       and new.batch_no_seq is not distinct from old.batch_no_seq
       and new.batch_size is not distinct from old.batch_size
       and new.source_rule is not distinct from old.source_rule
       and new.notes is not distinct from old.notes
    then
      return new;
    end if;

    raise exception using
      errcode=''23514'',
      message=format(''Administrative correction may change only the BMR mapping of planned batch %s'', old.id);
  end if;

  if v_force_unlink
     and tg_op = ''UPDATE''
     and old.bmr_id is not null
     and new.bmr_id is null
     and new.batch_size is not distinct from old.batch_size
     and new.product_id is not distinct from old.product_id
     and new.month_start is not distinct from old.month_start
  then
    return new;
  end if;

  if v_status = ''applied'' then
    raise exception using
      errcode=''23514'',
      message=format(''Batch plan header %s is applied (read-only)'', case when tg_op=''DELETE'' then old.header_id else new.header_id end);
  end if;

  if tg_op = ''DELETE'' and old.bmr_id is not null then
    raise exception using
      errcode=''23514'',
      message=format(''Planned batch %s is already mapped to a BMR (read-only)'', old.id);
  end if;

  if tg_op = ''UPDATE'' and old.bmr_id is not null then
    if new.bmr_id is not null and new.bmr_id <> old.bmr_id then
      raise exception using
        errcode=''23514'',
        message=format(''Planned batch %s is already mapped to BMR %s (cannot remap directly)'', new.id, old.bmr_id);
    end if;

    if new.batch_size is distinct from old.batch_size
       or new.product_id is distinct from old.product_id
       or new.month_start is distinct from old.month_start then
      raise exception using
        errcode=''23514'',
        message=format(''Mapped batch %s cannot be structurally edited'', new.id);
    end if;
  end if;

  return case when tg_op=''DELETE'' then old else new end;
end;
$function$
';
end;
$restore$;

create view public.v_wip_batches with (security_invoker = true) as
 WITH base AS (
         SELECT lower(dwl.item) AS item_lc,
            dwl.item,
            dwl.batch_number,
            dwl.batch_size,
            dwl.batch_uom,
            dwl.activity,
            dwl.started_on,
            dwl.due_date,
            dwl.log_date
           FROM daily_work_log dwl
          WHERE dwl.status = 'Doing'::text OR dwl.status = 'In Storage'::text AND dwl.activity = 'Intermediate storage'::text
        ), dedup AS (
         SELECT base.item_lc,
            base.item,
            base.batch_number,
            base.batch_size,
            base.batch_uom,
            base.activity,
            min(base.started_on) AS started_on,
            min(base.due_date) AS due_date,
            min(base.log_date) AS log_date
           FROM base
          GROUP BY base.item_lc, base.item, base.batch_number, base.batch_size, base.batch_uom, base.activity
        ), enriched AS (
         SELECT d.item_lc,
            d.item,
            d.batch_number,
            d.batch_size,
            d.batch_uom,
            d.activity,
            d.started_on,
            d.due_date,
            d.log_date,
            p.id AS product_id
           FROM dedup d
             LEFT JOIN products p ON lower(p.item) = d.item_lc
        )
 SELECT product_id,
    item,
    batch_number,
    batch_size,
    batch_uom,
    activity,
    started_on,
    due_date,
    log_date,
    product_id IS NULL AS no_product_match
   FROM enriched;
create view public.bmr_card_not_initiated with (security_invoker = true) as
 SELECT bd.id AS bmr_id,
    bd.item,
    bd.product_id,
    bd.bn,
    bd.batch_size,
    bd.uom,
    bd.created_at,
    c.category_name AS category,
    sc.subcategory_name AS subcategory,
    pg.group_name AS product_group,
    sg.sub_group_name AS subgroup
   FROM bmr_details bd
     LEFT JOIN daily_work_log dw ON dw.item = bd.item AND dw.batch_number = bd.bn
     JOIN products p ON p.item = bd.item
     JOIN sub_groups sg ON sg.id = p.sub_group_id
     JOIN product_groups pg ON pg.id = sg.product_group_id
     JOIN sub_categories sc ON sc.id = pg.sub_category_id
     JOIN categories c ON c.id = sc.category_id
  WHERE dw.id IS NULL AND bd.lifecycle_status = 'ACTIVE'::text AND (NOT app_is_external_reviewer() OR app_external_reviewer_read_allowed('module:bmr-card-not-initiated'::text));
create view public.v_batch_plan_batches_status with (security_invoker = true) as
 SELECT bpb.id AS batch_id,
    bpb.header_id,
    bpb.product_id,
    p.item AS product_name,
    bpb.month_start,
    bpb.batch_no_seq,
    bpb.batch_size,
    bpb.source_rule,
    bpb.bmr_id,
    bd.bn AS mapped_bn,
    bd.batch_size AS mapped_size,
    bd.uom AS mapped_uom,
    w.batch_number IS NOT NULL AS is_wip,
        CASE
            WHEN bpb.bmr_id IS NULL THEN 'UNMAPPED'::text
            WHEN w.batch_number IS NOT NULL THEN 'WIP'::text
            ELSE 'MAPPED'::text
        END AS map_status,
    bpb.created_at,
    bpb.updated_at,
    COALESCE(bd.batch_size, 0::numeric) - bpb.batch_size AS size_delta,
        CASE
            WHEN bpb.bmr_id IS NOT NULL AND abs(COALESCE(bd.batch_size, 0::numeric) - bpb.batch_size) > 0.000001 THEN format('BMR ≠ plan by %+s'::text, (COALESCE(bd.batch_size, 0::numeric) - bpb.batch_size)::numeric(18,0))
            ELSE NULL::text
        END AS size_mismatch_label,
    p.item,
    bd.bn,
    bd.batch_size AS bmr_size,
    bd.uom AS bmr_uom
   FROM batch_plan_batches bpb
     JOIN products p ON p.id = bpb.product_id
     LEFT JOIN bmr_details bd ON bd.id = bpb.bmr_id
     LEFT JOIN v_wip_batches w ON w.batch_number = bd.bn;
alter view public.v_batch_plan_batches_status owner to postgres;
revoke all on public.v_batch_plan_batches_status from public, anon, authenticated, service_role;
do $acl$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'grant maintain on public.v_batch_plan_batches_status to anon, authenticated';
  end if;
end;
$acl$;
grant select on public.v_batch_plan_batches_status to authenticated;
grant all on public.v_batch_plan_batches_status to service_role;

do $acl$
declare
  name text;
  fn regprocedure;
begin
  foreach name in array array['batch_plan_headers','batch_plan_batches','batch_plan_lines','bmr_details','products','daily_work_log'] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('create policy reviewer_quarantine on public.%I as restrictive to authenticated using (not public.app_is_external_reviewer()) with check (not public.app_is_external_reviewer())', name);
    execute format('create policy signed_in on public.%I to authenticated using (auth.uid() is not null) with check (auth.uid() is not null)', name);
    if name <> 'products' and name <> 'daily_work_log' then
      execute format('grant select, insert, update, delete on public.%I to authenticated', name);
    else
      execute format('grant select on public.%I to authenticated', name);
    end if;
    execute format('grant select, update on public.%I to service_role', name);
    execute format('create trigger external_reviewer_reject_dml before insert or update or delete or truncate on public.%I for each statement execute function public.app_external_reviewer_reject_dml()', name);
  end loop;
  foreach fn in array array[
    'public.batch_plan_apply_guard()'::regprocedure, 'public.trg_bpb_edit_guard()'::regprocedure,
    'public.map_batch_to_bmr(bigint,bigint)'::regprocedure, 'public.map_plan_batch_to_bmr(bigint,bigint,uuid)'::regprocedure,
    'public.map_batch_to_bmr_by_bn(bigint,text)'::regprocedure, 'public.map_plan_batch_to_bnr_by_bn(bigint,text)'::regprocedure,
    'public.rpc_admin_correct_bmr_plan_mapping(text,bigint,integer,text,numeric,text,text,boolean,uuid)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end;
$acl$;
revoke execute on function public.trg_bpb_edit_guard() from authenticated;
revoke all on function public.rpc_admin_correct_bmr_plan_mapping_internal_v1(text,bigint,integer,text,numeric,text,text,boolean,uuid) from public, anon, authenticated;
grant select on public.bmr_card_not_initiated, public.v_wip_batches to authenticated;
create trigger trg_batch_plan_apply_guard before update on public.batch_plan_headers
for each row execute function public.batch_plan_apply_guard();
create trigger trg_bph_snap_month before insert or update on public.batch_plan_headers
for each row execute function public.trg_bph_snap_month();
create trigger trg_bph_sync_from_plan_month before insert or update on public.batch_plan_headers
for each row execute function public.trg_bph_sync_from_plan_month();
create trigger trg_touch_bph before update on public.batch_plan_headers
for each row execute function public.trg_touch_updated();
create trigger trg_active_bmr_batch_plan before insert or update on public.batch_plan_batches
for each row execute function public.trg_reject_nonactive_bmr_reference();
create trigger trg_bpb_edit_guard before insert or update or delete on public.batch_plan_batches
for each row execute function public.trg_bpb_edit_guard();
create trigger trg_touch_bpb before update on public.batch_plan_batches
for each row execute function public.trg_touch_updated();
create trigger trg_bmr_block_changes_if_mapped before delete or update on public.bmr_details
for each row execute function public.bmr_block_changes_if_mapped();
create trigger trg_bmr_historical_identity before delete or update on public.bmr_details
for each row execute function public.trg_guard_bmr_historical_identity();
create trigger trg_bmr_admin_completed_remap_supersede after insert on public.bmr_administrative_corrections
for each row execute function public.trg_bmr_admin_completed_remap_supersede();
