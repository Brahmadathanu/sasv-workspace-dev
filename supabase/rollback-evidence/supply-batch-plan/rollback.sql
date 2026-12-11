begin;

drop trigger trg_bph_validate_application on public.batch_plan_headers;
drop trigger trg_bpl_editable_header on public.batch_plan_lines;
drop function public.trg_bpl_editable_header();
alter table public.batch_plan_headers drop constraint batch_plan_applied_window_no_overlap;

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

create trigger trg_batch_plan_apply_guard before update on public.batch_plan_headers
for each row execute function public.batch_plan_apply_guard();

drop view public.v_batch_plan_batches_status;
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

drop function app_private.batch_plan_commencement(bigint);
drop index public.ix_dwl_plan_chronology_identity;
drop index public.ix_bmr_plan_chronology_number;
drop index public.ix_products_plan_chronology_name;

commit;
