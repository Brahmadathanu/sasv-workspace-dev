-- One approved product copy per classical heading (system + booklet group).
-- No new table. No file is deleted. Proprietary products and stability reports behave as before.
begin;

-- 1. Remember which heading a reservation was made for (null = a product's own file).
alter table regulatory.eaushadhi_qc_report_reservation add column shared_heading text;
alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_reservation_shared_heading_check
  check (shared_heading is null or document_kind = 'APPROVED_PRODUCT_COPY');
create unique index eaushadhi_reservation_shared_open_uidx on regulatory.eaushadhi_qc_report_reservation (shared_heading)
  where shared_heading is not null and status = 'RESERVED';
create index eaushadhi_reservation_shared_idx on regulatory.eaushadhi_qc_report_reservation (shared_heading, version_no desc)
  where shared_heading is not null;

alter table regulatory.eaushadhi_qc_report_reservation drop constraint eaushadhi_qc_report_reservation_expected_file_name_check;
alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_qc_report_reservation_expected_file_name_check check (
     (naming_epoch = 1 and document_kind = 'STABILITY_REPORT' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_QC_TEST_REPORT_V[0-9]+[.]pdf$')
  or (naming_epoch = 2 and document_kind = 'STABILITY_REPORT' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_STABILITY_REPORT(_S[0-9]{2,}_V[0-9]{2,})?[.]pdf$')
  or (naming_epoch = 2 and document_kind = 'APPROVED_PRODUCT_COPY' and expected_file_name ~ '^EAUSHADHI_(P[0-9]+|CLASSICAL)_[A-Z0-9_]+_APPROVED_PRODUCT_COPY(_V[0-9]{2,})?[.]pdf$'));

-- 2. Which heading a product belongs to. Only unambiguous classical products have one.
create view regulatory.v_eaushadhi_shared_heading with (security_invoker = true) as
  select l.product_id, btrim(min(l.category_name)) || ' / ' || btrim(min(l.group_name)) as heading
    from regulatory.licensed_product_scope l
   group by l.product_id
  having count(distinct lower(btrim(coalesce(l.subcategory_name, '')))) = 1
     and regulatory.eaushadhi_class_code_v1(min(l.subcategory_name)) = 'CLASSICAL'
     and count(distinct (l.category_name, l.group_name)) = 1
     and nullif(btrim(min(l.category_name)), '') is not null and nullif(btrim(min(l.group_name)), '') is not null;
revoke all on regulatory.v_eaushadhi_shared_heading from public, anon, authenticated;

create function regulatory.eaushadhi_shared_heading_v1(p_product_id integer)
returns text language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select heading from regulatory.v_eaushadhi_shared_heading where product_id = p_product_id
$f$;

-- 3. A product keeps the file it has once it is approved, on the portal (not reopened) or submitted. Submitted never gets a file.
create function regulatory.eaushadhi_copy_locked_v1(p_product_id integer)
returns boolean language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select coalesce((
    select w.entry_status = 'SUBMITTED'
        or (exists (select 1 from regulatory.product_document d where d.product_id = p_product_id and d.is_current and d.document_purpose = 'APPROVED_PRODUCT_COPY')
            and (regulatory.eaushadhi_portal_closed_v1(w.entry_status, w.portal_update_required_at)
                 or (w.entry_status = 'NOT_STARTED' and w.review_status = 'VERIFIED')))
      from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id), false)
$f$;

create function regulatory.eaushadhi_heading_open_v1(p_heading text)
returns boolean language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select exists (select 1 from regulatory.v_eaushadhi_shared_heading h
                   join regulatory.product_dossier d on d.product_id = h.product_id and d.scope_decision = 'IN_SCOPE'
                  where h.heading = p_heading and not regulatory.eaushadhi_copy_locked_v1(h.product_id))
$f$;

create function regulatory.eaushadhi_heading_lock_v1(p_heading text)
returns void language sql security definer set search_path to 'regulatory', 'pg_temp' as $f$
  select pg_advisory_xact_lock(hashtextextended('eaushadhi:heading:' || p_heading, 0)) where p_heading is not null
$f$;

-- 4. The one place that gives products their heading's file: the newest copy that passed its check.
create function regulatory.eaushadhi_shared_copy_link_v1(p_heading text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_asset bigint; v_targets integer[]; v_gone integer[]; v_kept integer;
begin
  perform regulatory.eaushadhi_heading_lock_v1(p_heading);
  select r.document_asset_id into v_asset from regulatory.eaushadhi_qc_report_reservation r
   where r.shared_heading = p_heading and r.status = 'REGISTERED' and r.integrity_status = 'VERIFIED_BYTES'
   order by r.version_no desc limit 1;
  if v_asset is null then return jsonb_build_object('linked', 0, 'kept', 0, 'removed', 0); end if;

  -- hold the status rows still, so nobody approves or submits a product while its file is being changed
  perform 1 from regulatory.eaushadhi_product_workflow w
    where w.product_id in (select h.product_id from regulatory.v_eaushadhi_shared_heading h where h.heading = p_heading)
    order by w.product_id for update;

  select array_agg(h.product_id order by h.product_id) into v_targets
    from regulatory.v_eaushadhi_shared_heading h
    join regulatory.product_dossier d on d.product_id = h.product_id and d.scope_decision = 'IN_SCOPE'
   where h.heading = p_heading and not regulatory.eaushadhi_copy_locked_v1(h.product_id)
     and not exists (select 1 from regulatory.product_document c where c.product_id = h.product_id and c.is_current
                       and c.document_purpose = 'APPROVED_PRODUCT_COPY' and c.document_asset_id = v_asset);
  if v_targets is not null then
    update regulatory.product_document set is_current = false
     where product_id = any(v_targets) and document_purpose = 'APPROVED_PRODUCT_COPY' and is_current;
    insert into regulatory.product_document(product_id, document_asset_id, document_purpose, is_current, created_by)
    select t, v_asset, 'APPROVED_PRODUCT_COPY', true, p_actor from unnest(v_targets) t
    on conflict (product_id, document_asset_id, document_purpose) do update set is_current = true;
  end if;

  -- a product that has left this heading (regrouped, or now proprietary) must not keep this heading's file
  select array_agg(c.product_id) into v_gone
    from regulatory.product_document c
    join regulatory.eaushadhi_qc_report_reservation r on r.document_asset_id = c.document_asset_id and r.shared_heading = p_heading
   where c.is_current and c.document_purpose = 'APPROVED_PRODUCT_COPY'
     and regulatory.eaushadhi_shared_heading_v1(c.product_id) is distinct from p_heading
     and not regulatory.eaushadhi_copy_locked_v1(c.product_id);
  if v_gone is not null then
    update regulatory.product_document set is_current = false
     where product_id = any(v_gone) and document_purpose = 'APPROVED_PRODUCT_COPY' and is_current;
  end if;

  select count(*) into v_kept from regulatory.v_eaushadhi_shared_heading h
   where h.heading = p_heading and regulatory.eaushadhi_copy_locked_v1(h.product_id)
     and not exists (select 1 from regulatory.product_document c where c.product_id = h.product_id and c.is_current
                       and c.document_purpose = 'APPROVED_PRODUCT_COPY' and c.document_asset_id = v_asset);
  return jsonb_build_object('linked', coalesce(cardinality(v_targets), 0), 'kept', v_kept, 'removed', coalesce(cardinality(v_gone), 0));
end $f$;

-- "Use the heading copy" button: for a reopened, newly licensed or regrouped product.
create function public.rpc_eaushadhi_shared_copy_apply_v1(p_heading text)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'DOCUMENT_EDITOR');
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('using a heading copy');
  if nullif(btrim(p_heading), '') is null then raise exception using errcode = '22023', message = 'INVALID_INPUT: a heading is required'; end if;
  return regulatory.eaushadhi_shared_copy_link_v1(p_heading, v_actor);
end $f$;

-- 5. What one product should be shown: an upload still waiting or failed (only if the product could take it), else its own current file.
create function regulatory.eaushadhi_copy_shown_v1(p_product_id integer)
returns uuid language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  with h as (select regulatory.eaushadhi_shared_heading_v1(p_product_id) as heading)
  select case when h.heading is null then
      (select r.reservation_id from regulatory.eaushadhi_qc_report_reservation r
        where r.product_id = p_product_id and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.shared_heading is null
          and r.status in ('RESERVED', 'REGISTERED') order by r.version_no desc limit 1)
    else coalesce(
      (select r.reservation_id from regulatory.eaushadhi_qc_report_reservation r
        where r.shared_heading = h.heading and r.status in ('RESERVED', 'REGISTERED') and r.integrity_status <> 'VERIFIED_BYTES'
          and not regulatory.eaushadhi_copy_locked_v1(p_product_id)
          and r.version_no > coalesce((select max(v.version_no) from regulatory.eaushadhi_qc_report_reservation v
                                        where v.shared_heading = h.heading and v.integrity_status = 'VERIFIED_BYTES'), 0)
        order by r.version_no desc limit 1),
      (select r.reservation_id from regulatory.product_document d join regulatory.eaushadhi_qc_report_reservation r on r.document_asset_id = d.document_asset_id
        where d.product_id = p_product_id and d.is_current and d.document_purpose = 'APPROVED_PRODUCT_COPY' limit 1))
    end from h
$f$;

create function regulatory.eaushadhi_shared_copy_state_v1(p_product_id integer)
returns jsonb language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  with h as (select regulatory.eaushadhi_shared_heading_v1(p_product_id) as heading),
  latest as (select r.document_asset_id from regulatory.eaushadhi_qc_report_reservation r, h
              where r.shared_heading = h.heading and r.integrity_status = 'VERIFIED_BYTES' order by r.version_no desc limit 1),
  members as (select m.product_id, c.document_asset_id, regulatory.eaushadhi_copy_locked_v1(m.product_id) as locked
                from h join regulatory.v_eaushadhi_shared_heading m on m.heading = h.heading
                left join regulatory.product_document c on c.product_id = m.product_id and c.is_current and c.document_purpose = 'APPROVED_PRODUCT_COPY')
  select case when h.heading is null then null else jsonb_build_object(
      'heading', h.heading,
      'products', (select count(*) from members),
      'on_latest', (select count(*) from members m, latest l where m.document_asset_id = l.document_asset_id),
      'locked', (select count(*) from members where locked),
      'locked_without_latest', (select count(*) from members m where m.locked
                                  and m.document_asset_id is distinct from (select document_asset_id from latest)),
      'heading_copy_waiting', coalesce((select l.document_asset_id is distinct from
                                  (select m.document_asset_id from members m where m.product_id = p_product_id) from latest l), false),
      'this_product_locked', regulatory.eaushadhi_copy_locked_v1(p_product_id)) end
    from h
$f$;

-- 6. Reserving: one open reservation and one version line per heading, whichever product it is started from.
create or replace function regulatory.eaushadhi_approved_copy_reserve_v1(p_product_id integer, p_expected_latest_version integer, p_actor uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'extensions', 'pg_temp' as $f$
declare v_heading text; v_latest integer; v_open regulatory.eaushadhi_qc_report_reservation%rowtype; v_version integer; v_file text; v_path text;
        v_new regulatory.eaushadhi_qc_report_reservation%rowtype;
begin
  perform regulatory.eaushadhi_canonical_freeze_assert_v1('reserving an approved copy');
  if p_actor is null or p_product_id is null or p_product_id <= 0 or p_expected_latest_version is null or p_expected_latest_version < 0 then
    raise exception using errcode = '22023', message = 'Approved-copy reservation needs a product and the latest registered version the caller saw';
  end if;
  v_heading := regulatory.eaushadhi_shared_heading_v1(p_product_id);
  perform regulatory.eaushadhi_heading_lock_v1(v_heading);
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  if not exists (select 1 from regulatory.product_dossier where product_id = p_product_id and scope_decision = 'IN_SCOPE') then
    raise exception using errcode = '23514', message = 'Product is not in scope';
  end if;
  select coalesce(max(version_no), 0) into v_latest from regulatory.eaushadhi_qc_report_reservation
   where document_kind = 'APPROVED_PRODUCT_COPY' and status = 'REGISTERED'
     and case when v_heading is null then product_id = p_product_id else shared_heading = v_heading end;
  if v_latest <> p_expected_latest_version then
    raise exception using errcode = '40001', message = format('STALE_APPROVED_COPY_VERSION: latest registered version is %s, not %s', v_latest, p_expected_latest_version);
  end if;
  if v_heading is not null and not regulatory.eaushadhi_heading_open_v1(v_heading) then
    raise exception using errcode = '55000', message = 'APPROVED_FILE_LOCKED', hint = 'Every product under this heading is approved. Reopen one before replacing the file.';
  end if;
  select * into v_open from regulatory.eaushadhi_qc_report_reservation
   where document_kind = 'APPROVED_PRODUCT_COPY' and status = 'RESERVED'
     and case when v_heading is null then product_id = p_product_id and shared_heading is null else shared_heading = v_heading end
   order by version_no desc limit 1 for update;
  if found then
    return jsonb_build_object('reservation_id', v_open.reservation_id, 'document_kind', 'APPROVED_PRODUCT_COPY', 'product_id', p_product_id, 'version_no', v_open.version_no,
      'bucket', v_open.expected_bucket, 'expected_file_name', v_open.expected_file_name, 'expected_storage_path', v_open.expected_storage_path, 'extension', 'pdf',
      'integrity_status', v_open.integrity_status, 'max_bytes', regulatory.eaushadhi_document_max_bytes_v1(), 'idempotent', true);
  end if;
  -- above every version of the heading and of this product, so no existing uniqueness rule is disturbed
  select coalesce(max(version_no), 0) + 1 into v_version from regulatory.eaushadhi_qc_report_reservation
   where document_kind = 'APPROVED_PRODUCT_COPY' and (product_id = p_product_id or shared_heading = v_heading);
  v_file := regulatory.eaushadhi_document_name_v1('APPROVED_PRODUCT_COPY', p_product_id, null, v_version);
  v_path := case when v_heading is null
      then regulatory.eaushadhi_document_path_v1('APPROVED_PRODUCT_COPY', p_product_id, null, 'v' || v_version || '/' || v_file)
      else format('approved-product-copy/classical/%s/v%s/%s', regulatory.eaushadhi_document_filename_slug(v_heading), v_version, v_file) end;
  insert into regulatory.eaushadhi_qc_report_reservation(document_kind, preparation_id, product_id, version_no, preparation_row_version, expected_storage_path, expected_file_name, reserved_by, shared_heading)
  values ('APPROVED_PRODUCT_COPY', null, p_product_id, v_version, null, v_path, v_file, p_actor, v_heading) returning * into v_new;
  insert into regulatory.eaushadhi_qc_report_event(reservation_id, event_type, event_payload, actor)
  values (v_new.reservation_id, 'RESERVED', jsonb_build_object('product_id', p_product_id, 'version_no', v_version, 'path', v_path, 'document_kind', 'APPROVED_PRODUCT_COPY', 'shared_heading', v_heading), p_actor);
  return jsonb_build_object('reservation_id', v_new.reservation_id, 'document_kind', 'APPROVED_PRODUCT_COPY', 'product_id', p_product_id, 'version_no', v_version,
    'bucket', 'eaushadhi-evidence', 'expected_file_name', v_file, 'expected_storage_path', v_path, 'extension', 'pdf', 'integrity_status', 'UNVERIFIED_BYTES',
    'max_bytes', regulatory.eaushadhi_document_max_bytes_v1(), 'idempotent', false);
end $f$;

-- 7. Small, exact edits to existing functions. Each stops the whole change if its target is not found exactly the expected number of times.
create function pg_temp.patch(p_fn text, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_fn::regproc);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> p_times then raise exception 'PATCH_TARGET_MISSING in %: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $f$;

-- file name
select pg_temp.patch('regulatory.eaushadhi_document_name_v1',
  $o$select coalesce(nullif(btrim(d.portal_product_name), ''), p.item) into v_name$o$,
  $n$if p_kind = 'APPROVED_PRODUCT_COPY' and regulatory.eaushadhi_shared_heading_v1(p_product_id) is not null then
    return format('EAUSHADHI_CLASSICAL_%s_APPROVED_PRODUCT_COPY.pdf', regulatory.eaushadhi_document_filename_slug(regulatory.eaushadhi_shared_heading_v1(p_product_id)));
  end if;
  select coalesce(nullif(btrim(d.portal_product_name), ''), p.item) into v_name$n$);

-- registering: a shared file does not become current yet; the same file twice is refused in plain words
select pg_temp.patch('regulatory.eaushadhi_approved_copy_register_v1',
  $o$perform regulatory.eaushadhi_product_lock_v1(v_product);$o$,
  $n$perform regulatory.eaushadhi_heading_lock_v1((select shared_heading from regulatory.eaushadhi_qc_report_reservation where reservation_id=p_reservation_id));
 perform regulatory.eaushadhi_product_lock_v1(v_product);$n$);
select pg_temp.patch('regulatory.eaushadhi_approved_copy_register_v1',
  $o$if exists(select 1 from regulatory.eaushadhi_qc_report_reservation x where x.product_id=v_res.product_id and$o$,
  $n$if exists(select 1 from regulatory.eaushadhi_qc_report_reservation x where (x.product_id=v_res.product_id or x.shared_heading=v_res.shared_heading) and$n$);
select pg_temp.patch('regulatory.eaushadhi_approved_copy_register_v1',
  $o$insert into regulatory.document_asset($o$,
  $n$if exists(select 1 from regulatory.document_asset z where z.content_sha256=p_claimed_sha256 and z.generation_status in ('SOURCE','GENERATED','VERIFIED')) then
   raise exception using errcode='23505', message='SAME_FILE_ALREADY_STORED', hint='This exact file is already stored. Choose a different file.';
 end if;
 insert into regulatory.document_asset($n$);
select pg_temp.patch('regulatory.eaushadhi_approved_copy_register_v1',
  $o$update regulatory.product_document set is_current=false where product_id=v_res.product_id$o$,
  $n$update regulatory.product_document set is_current=false where v_res.shared_heading is null and product_id=v_res.product_id$n$);
select pg_temp.patch('regulatory.eaushadhi_approved_copy_register_v1',
  $o$values(v_res.product_id,v_asset_id,'APPROVED_PRODUCT_COPY',true,p_actor);$o$,
  $n$select v_res.product_id,v_asset_id,'APPROVED_PRODUCT_COPY',true,p_actor where v_res.shared_heading is null;$n$);

-- byte check: a passed shared file is handed to its products
select pg_temp.patch('regulatory.eaushadhi_qc_report_record_byte_check_v1',
  $o$select * into r from regulatory.eaushadhi_qc_report_reservation$o$,
  $n$perform regulatory.eaushadhi_heading_lock_v1((select shared_heading from regulatory.eaushadhi_qc_report_reservation where reservation_id = p_reservation_id));
  select * into r from regulatory.eaushadhi_qc_report_reservation$n$);
select pg_temp.patch('regulatory.eaushadhi_qc_report_record_byte_check_v1',
  $o$insert into regulatory.eaushadhi_qc_report_event($o$,
  $n$if v_ok and r.shared_heading is not null then
    perform regulatory.eaushadhi_shared_copy_link_v1(r.shared_heading, p_actor);
  end if;
  insert into regulatory.eaushadhi_qc_report_event($n$);

-- lock guard: a shared upload is refused only when no product under the heading may take it
select pg_temp.patch('regulatory.eaushadhi_document_portal_lock_guard',
  $o$select * into w from regulatory.eaushadhi_product_workflow where product_id = new.product_id;$o$,
  $n$if new.shared_heading is not null then
    if not regulatory.eaushadhi_heading_open_v1(new.shared_heading) then
      raise exception using errcode = '55000', message = 'APPROVED_FILE_LOCKED', hint = 'Every product under this heading is approved. Reopen one before replacing the file.';
    end if;
    return new;
  end if;
  select * into w from regulatory.eaushadhi_product_workflow where product_id = new.product_id;$n$);

-- product window
select pg_temp.patch('public.rpc_eaushadhi_document_state_v1',
  $o$where r.product_id = p_product_id and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.status in ('RESERVED', 'REGISTERED')$o$,
  $n$where r.reservation_id = regulatory.eaushadhi_copy_shown_v1(p_product_id)$n$, 2);
select pg_temp.patch('public.rpc_eaushadhi_document_state_v1',
  $o$where r.product_id = p_product_id and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.status = 'REGISTERED'$o$,
  $n$where case when regulatory.eaushadhi_shared_heading_v1(p_product_id) is null then r.product_id = p_product_id
                       else r.shared_heading = regulatory.eaushadhi_shared_heading_v1(p_product_id) end
                    and r.document_kind = 'APPROVED_PRODUCT_COPY' and r.status = 'REGISTERED'$n$);
select pg_temp.patch('public.rpc_eaushadhi_document_state_v1',
  $o$'approved_copy', v_ac,$o$,
  $n$'approved_copy', v_ac, 'shared_copy', regulatory.eaushadhi_shared_copy_state_v1(p_product_id),$n$);

-- Documents list: which rows share a file, and whether the heading has a copy (checked or not) the product does not have
select pg_temp.patch('public.rpc_eaushadhi_document_register_v1',
  $o$'group_name', p.group_name,$o$,
  $n$'group_name', p.group_name,
           'shared_heading', case when p.class_code = 'CLASSICAL' then btrim(p.system_name) || ' / ' || btrim(p.group_name) end,
           'heading_latest_state', case when p.class_code = 'CLASSICAL' then
              (select case when r.status = 'RESERVED' then null when r.integrity_status = 'VERIFIED_BYTES' then 'VERIFIED_BYTES'
                           when r.integrity_status = 'BYTES_MISMATCH' then 'BYTES_MISMATCH' else 'REGISTERED_UNVERIFIED' end
                 from regulatory.eaushadhi_qc_report_reservation r
                where r.shared_heading = btrim(p.system_name) || ' / ' || btrim(p.group_name) and r.status = 'REGISTERED'
                order by r.version_no desc limit 1) end,
           'copy_locked', case when p.class_code = 'CLASSICAL' then regulatory.eaushadhi_copy_locked_v1(p.product_id) else false end,
           'heading_has_copy', p.class_code = 'CLASSICAL' and exists (select 1 from regulatory.eaushadhi_qc_report_reservation r
              where r.shared_heading = btrim(p.system_name) || ' / ' || btrim(p.group_name) and r.integrity_status = 'VERIFIED_BYTES'),
           'has_heading_latest', case when p.class_code = 'CLASSICAL' then coalesce((
              select exists (select 1 from regulatory.product_document d where d.product_id = p.product_id and d.is_current
                               and d.document_purpose = 'APPROVED_PRODUCT_COPY' and d.document_asset_id = r.document_asset_id)
                from regulatory.eaushadhi_qc_report_reservation r
               where r.shared_heading = btrim(p.system_name) || ' / ' || btrim(p.group_name) and r.integrity_status = 'VERIFIED_BYTES'
               order by r.version_no desc limit 1), false) end,$n$);

-- internal helpers stay closed; only the one button function is callable by signed-in staff
revoke all on function regulatory.eaushadhi_shared_heading_v1(integer), regulatory.eaushadhi_copy_locked_v1(integer),
  regulatory.eaushadhi_heading_open_v1(text), regulatory.eaushadhi_heading_lock_v1(text), regulatory.eaushadhi_shared_copy_link_v1(text, uuid),
  regulatory.eaushadhi_copy_shown_v1(integer), regulatory.eaushadhi_shared_copy_state_v1(integer) from public, anon, authenticated, service_role;
revoke all on function public.rpc_eaushadhi_shared_copy_apply_v1(text) from public, anon;
grant execute on function public.rpc_eaushadhi_shared_copy_apply_v1(text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
