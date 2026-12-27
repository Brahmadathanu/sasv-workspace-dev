-- Applied to production 27 December 2026 with the owner's approval. One reopen for the whole product; unchanged entries get their approval back.

create table if not exists regulatory.eaushadhi_product_reopen (
  reopen_id bigint generated always as identity primary key,
  product_id integer not null,
  opened_by uuid not null,
  opened_at timestamptz not null default now(),
  reason text not null,
  snapshot jsonb not null,
  revision_opened boolean not null default false,
  closed_at timestamptz,
  closed_by uuid,
  closed_note text,
  changed jsonb
);
create unique index if not exists eaushadhi_product_reopen_one_open on regulatory.eaushadhi_product_reopen (product_id) where closed_at is null;
alter table regulatory.eaushadhi_product_reopen enable row level security;
revoke all on table regulatory.eaushadhi_product_reopen from public, anon, authenticated;

-- Everything an approval stands on, as it is now.
create or replace function regulatory.eaushadhi_product_snapshot_v1(p_product_id integer)
returns jsonb language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select jsonb_build_object(
    'workflow', (select to_jsonb(w) from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id),
    'details', (select to_jsonb(r) from regulatory.eaushadhi_product_review r where r.product_id = p_product_id),
    'classification', (select to_jsonb(c) from regulatory.eaushadhi_product_classification_review c where c.product_id = p_product_id),
    'actions', coalesce((select jsonb_agg(to_jsonb(a) order by a.sequence_no) from regulatory.eaushadhi_product_action_review a where a.product_id = p_product_id), '[]'),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.source_composition_line_id) from regulatory.eaushadhi_line_review l where l.product_id = p_product_id), '[]'),
    'studies', coalesce((select jsonb_agg(to_jsonb(q) || jsonb_build_object('binding',
                  (select to_jsonb(b) from regulatory.eaushadhi_qc_evidence_binding b where b.preparation_id = q.preparation_id and b.preparation_row_version = q.row_version))
                  order by q.preparation_id) from regulatory.eaushadhi_qc_preparation q where q.product_id = p_product_id), '[]'),
    'portal_fields', (select jsonb_build_object('remarks', d.remarks, 'route', d.portal_shelfmonth_route) from regulatory.product_dossier d where d.product_id = p_product_id),
    'files', coalesce((select jsonb_agg(jsonb_build_object('purpose', f.document_purpose, 'asset', f.document_asset_id) order by f.document_purpose, f.document_asset_id)
                        from regulatory.product_document f where f.product_id = p_product_id and f.is_current), '[]'))
$f$;
revoke all on function regulatory.eaushadhi_product_snapshot_v1(integer) from public, anon, authenticated, service_role;

-- What differs from the moment of reopening. This is what the Overview marks as Changed.
create or replace function regulatory.eaushadhi_product_changes_v1(p_old jsonb, p_new jsonb)
returns jsonb language sql immutable set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select jsonb_build_object(
    'details', regulatory.eaushadhi_review_content_v1('eaushadhi_product_review', p_old->'details')
               is distinct from regulatory.eaushadhi_review_content_v1('eaushadhi_product_review', p_new->'details'),
    'portal_text', (p_old->'details'->>'selected_diseases_conditions_portal_text') is distinct from (p_new->'details'->>'selected_diseases_conditions_portal_text'),
    'classification', regulatory.eaushadhi_review_content_v1('eaushadhi_product_classification_review', p_old->'classification')
               is distinct from regulatory.eaushadhi_review_content_v1('eaushadhi_product_classification_review', p_new->'classification'),
    'actions', (select coalesce(jsonb_agg(x->>'action_text'), '[]') from jsonb_array_elements(p_old->'actions') x)
               is distinct from (select coalesce(jsonb_agg(x->>'action_text'), '[]') from jsonb_array_elements(p_new->'actions') x),
    'composition', (select coalesce(jsonb_agg(jsonb_build_array(x->'source_composition_line_id', regulatory.eaushadhi_review_content_v1('eaushadhi_line_review', x))), '[]') from jsonb_array_elements(p_old->'lines') x)
               is distinct from (select coalesce(jsonb_agg(jsonb_build_array(x->'source_composition_line_id', regulatory.eaushadhi_review_content_v1('eaushadhi_line_review', x))), '[]') from jsonb_array_elements(p_new->'lines') x),
    'qc', (select coalesce(jsonb_agg(jsonb_build_array(x->'preparation_id', x->'draft_payload')), '[]') from jsonb_array_elements(p_old->'studies') x)
               is distinct from (select coalesce(jsonb_agg(jsonb_build_array(x->'preparation_id', x->'draft_payload')), '[]') from jsonb_array_elements(p_new->'studies') x),
    'purpose', (p_old->'details'->'selected_permission_purpose_term_id') is distinct from (p_new->'details'->'selected_permission_purpose_term_id'),
    'description', jsonb_build_array(p_old->'details'->'selected_composition_title', p_old->'details'->'selected_diseases_conditions_text', p_old->'details'->'selected_diseases_conditions_portal_text')
               is distinct from jsonb_build_array(p_new->'details'->'selected_composition_title', p_new->'details'->'selected_diseases_conditions_text', p_new->'details'->'selected_diseases_conditions_portal_text'),
    'declarations', jsonb_build_array(p_old->'details'->'selected_contains_bhang', p_old->'details'->'selected_contains_opium', p_old->'details'->'selected_contains_other_narcotic', p_old->'details'->'selected_contains_schedule_e1', p_old->'details'->'selected_contains_self_generated_alcohol')
               is distinct from jsonb_build_array(p_new->'details'->'selected_contains_bhang', p_new->'details'->'selected_contains_opium', p_new->'details'->'selected_contains_other_narcotic', p_new->'details'->'selected_contains_schedule_e1', p_new->'details'->'selected_contains_self_generated_alcohol'),
    'portal_fields', p_old->'portal_fields' is distinct from p_new->'portal_fields',
    'files', p_old->'files' is distinct from p_new->'files')
$f$;
revoke all on function regulatory.eaushadhi_product_changes_v1(jsonb, jsonb) from public, anon, authenticated, service_role;

-- 1. Reopen the whole product: every approved entry becomes editable, using the screens as they already work.
create or replace function public.rpc_eaushadhi_product_reopen_v1(p_product_id integer, p_expected_row_version bigint, p_reason text, p_confirm text)
returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := regulatory.eaushadhi_portal_approver_v1(); w regulatory.eaushadhi_product_workflow%rowtype;
  v_snap jsonb; v_revision boolean := false; v_rv bigint;
begin
  w := regulatory.eaushadhi_portal_action_row_v1(p_product_id, p_expected_row_version);
  if w.entry_status = 'SUBMITTED' then
    raise exception using errcode = '55000', message = 'PORTAL_SUBMITTED_LOCKED', hint = 'It can be reopened only after the authority refers it back.'; end if;
  if w.entry_status in ('IN_PROGRESS', 'ENTERED') then
    raise exception using errcode = '55000', message = 'PORTAL_NOT_VERIFIED', hint = 'Finish and verify the portal entry first.'; end if;
  if w.entry_status = 'NOT_STARTED' and w.review_status <> 'VERIFIED' then raise exception using errcode = '55000', message = 'NOT_APPROVED'; end if;
  if exists (select 1 from regulatory.eaushadhi_product_reopen o where o.product_id = p_product_id and o.closed_at is null) then
    raise exception using errcode = '55000', message = 'ALREADY_REOPENED'; end if;
  perform regulatory.eaushadhi_reopen_authorize_v1(v_actor, w.verified_by, p_reason, p_confirm);
  v_snap := regulatory.eaushadhi_product_snapshot_v1(p_product_id);
  perform regulatory.eaushadhi_portal_reopen_mark_v1(p_product_id, v_actor, p_reason);

  -- an approved formulation is changed only inside a controlled revision: open it as part of this reopen
  if exists (select 1 from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null)
     and not exists (select 1 from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT') then
    select row_version into v_rv from regulatory.eaushadhi_product_workflow where product_id = p_product_id;
    perform public.rpc_eaushadhi_formulation_revision_open_v1(p_product_id, v_rv, p_reason);
    v_revision := true;
  end if;

  perform set_config('eaushadhi.unlock', 'on', true);
  update regulatory.eaushadhi_product_review set review_status = 'IN_REVIEW', reviewed_by = null, reviewed_at = null,
         diseases_conditions_portal_review_status = case when diseases_conditions_portal_review_status = 'VERIFIED' then 'REVIEW_REQUIRED' else diseases_conditions_portal_review_status end,
         diseases_conditions_portal_reviewed_by = null, diseases_conditions_portal_reviewed_at = null,
         row_version = row_version + 1, updated_by = v_actor
   where product_id = p_product_id and (review_status = 'VERIFIED' or diseases_conditions_portal_review_status = 'VERIFIED');
  update regulatory.eaushadhi_product_classification_review set review_status = 'IN_REVIEW', reviewed_by = null, reviewed_at = null, row_version = row_version + 1, updated_by = v_actor
   where product_id = p_product_id and review_status = 'VERIFIED';
  update regulatory.eaushadhi_product_action_review set review_status = 'IN_REVIEW', reviewed_by = null, reviewed_at = null, row_version = row_version + 1, updated_by = v_actor
   where product_id = p_product_id and review_status = 'VERIFIED';
  update regulatory.eaushadhi_line_review set review_status = 'IN_REVIEW', reviewed_by = null, reviewed_at = null, row_version = row_version + 1, updated_by = v_actor
   where product_id = p_product_id and review_status = 'VERIFIED';
  -- a study's report evidence is superseded the same way a single study reopen does it
  insert into regulatory.eaushadhi_qc_evidence_supersession (binding_id, preparation_id, from_row_version, to_row_version, reason_note, attested, superseded_by)
  select b.binding_id, q.preparation_id, q.row_version, q.row_version + 1, btrim(p_reason), true, v_actor
    from regulatory.eaushadhi_qc_preparation q
    join regulatory.eaushadhi_qc_evidence_binding b on b.preparation_id = q.preparation_id and b.preparation_row_version = q.row_version
   where q.product_id = p_product_id and q.preparation_status = 'VERIFIED';
  update regulatory.eaushadhi_qc_preparation set preparation_status = 'REVIEW_REQUIRED', verified_payload_hash = null, verified_by = null, verified_at = null,
         row_version = row_version + 1, updated_at = now(), updated_by = v_actor
   where product_id = p_product_id and preparation_status = 'VERIFIED';
  perform set_config('eaushadhi.unlock', '', true);

  update regulatory.eaushadhi_product_workflow set review_status = 'IN_REVIEW', verified_by = null, verified_at = null,
         workflow_notes = concat_ws(E'\n', nullif(btrim(workflow_notes), ''), '[PRODUCT REOPENED] ' || btrim(p_reason)),
         row_version = row_version + 1, updated_by = v_actor
   where product_id = p_product_id;
  insert into regulatory.eaushadhi_product_reopen (product_id, opened_by, reason, snapshot, revision_opened)
  values (p_product_id, v_actor, btrim(p_reason), v_snap, v_revision);
  select row_version into v_rv from regulatory.eaushadhi_product_workflow where product_id = p_product_id;
  return v_rv;
end $f$;

-- Give unchanged entries their original approval back (original approver and date).
create or replace function regulatory.eaushadhi_product_restore_v1(p_product_id integer, s jsonb, c jsonb)
returns void language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_claims text := current_setting('request.jwt.claims', true); v_sub text := current_setting('request.jwt.claim.sub', true);
  x jsonb; b jsonb; v_rv bigint;
begin
  -- restoring is not a new approval, so the two-person check (which reads the signed-in user) does not apply to it
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true), set_config('eaushadhi.unlock', 'on', true);
  if not (c->>'details')::boolean and not (c->>'portal_text')::boolean then
    x := s->'details';
    update regulatory.eaushadhi_product_review set review_status = x->>'review_status', reviewed_by = (x->>'reviewed_by')::uuid, reviewed_at = (x->>'reviewed_at')::timestamptz,
           diseases_conditions_portal_review_status = x->>'diseases_conditions_portal_review_status',
           diseases_conditions_portal_reviewed_by = (x->>'diseases_conditions_portal_reviewed_by')::uuid,
           diseases_conditions_portal_reviewed_at = (x->>'diseases_conditions_portal_reviewed_at')::timestamptz, row_version = row_version + 1
     where product_id = p_product_id and x->>'review_status' = 'VERIFIED' and review_status <> 'VERIFIED';
  end if;
  if not (c->>'classification')::boolean then
    x := s->'classification';
    update regulatory.eaushadhi_product_classification_review set review_status = 'VERIFIED', reviewed_by = (x->>'reviewed_by')::uuid, reviewed_at = (x->>'reviewed_at')::timestamptz, row_version = row_version + 1
     where product_id = p_product_id and x->>'review_status' = 'VERIFIED' and review_status <> 'VERIFIED';
  end if;
  if not (c->>'actions')::boolean then
    for x in select * from jsonb_array_elements(s->'actions') loop
      update regulatory.eaushadhi_product_action_review set review_status = 'VERIFIED', reviewed_by = (x->>'reviewed_by')::uuid, reviewed_at = (x->>'reviewed_at')::timestamptz, row_version = row_version + 1
       where product_id = p_product_id and sequence_no = (x->>'sequence_no')::int and x->>'review_status' = 'VERIFIED' and review_status <> 'VERIFIED';
    end loop;
  end if;
  -- each ingredient line on its own: untouched lines come back even when another line changed
  for x in select * from jsonb_array_elements(s->'lines') loop
    update regulatory.eaushadhi_line_review l set review_status = 'VERIFIED', reviewed_by = (x->>'reviewed_by')::uuid, reviewed_at = (x->>'reviewed_at')::timestamptz, row_version = row_version + 1
     where l.source_composition_line_id = (x->>'source_composition_line_id')::bigint and x->>'review_status' = 'VERIFIED' and l.review_status <> 'VERIFIED'
       and regulatory.eaushadhi_review_content_v1('eaushadhi_line_review', to_jsonb(l)) is not distinct from regulatory.eaushadhi_review_content_v1('eaushadhi_line_review', x);
  end loop;
  -- a study comes back only if its facts and the report files are both untouched
  if not (c->>'files')::boolean then
    for x in select * from jsonb_array_elements(s->'studies') loop
      b := x->'binding';
      update regulatory.eaushadhi_qc_preparation q set preparation_status = 'VERIFIED', verified_payload_hash = x->>'verified_payload_hash',
             verified_by = (x->>'verified_by')::uuid, verified_at = (x->>'verified_at')::timestamptz, row_version = row_version + 1
       where q.preparation_id = (x->>'preparation_id')::uuid and x->>'preparation_status' = 'VERIFIED' and q.preparation_status <> 'VERIFIED'
         and q.draft_payload = x->'draft_payload'
      returning q.row_version into v_rv;
      if found and jsonb_typeof(b) = 'object' then
        insert into regulatory.eaushadhi_qc_evidence_binding (preparation_id, preparation_row_version, verified_payload_hash, reservation_id, report_version_no, document_asset_id,
               storage_bucket, storage_path, storage_object_id, storage_object_version, verified_sha256, verified_size_bytes, bytes_checked_at, byte_event_id,
               attested_reviewed_against_report, fact_evidence, bound_by, bound_at)
        select r.preparation_id, v_rv, r.verified_payload_hash, r.reservation_id, r.report_version_no, r.document_asset_id, r.storage_bucket, r.storage_path, r.storage_object_id,
               r.storage_object_version, r.verified_sha256, r.verified_size_bytes, r.bytes_checked_at, r.byte_event_id, r.attested_reviewed_against_report, r.fact_evidence, r.bound_by, r.bound_at
          from jsonb_populate_record(null::regulatory.eaushadhi_qc_evidence_binding, b) r;
      end if;
    end loop;
  end if;
  perform set_config('eaushadhi.unlock', '', true), set_config('request.jwt.claims', coalesce(v_claims, ''), true), set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
end $f$;
revoke all on function regulatory.eaushadhi_product_restore_v1(integer, jsonb, jsonb) from public, anon, authenticated, service_role;

-- 2. Checked on portal: restore what was not touched, require approval of what was, and lock the product again.
create or replace function public.rpc_eaushadhi_portal_update_confirm_v1(p_product_id integer, p_expected_row_version bigint, p_note text)
returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := regulatory.eaushadhi_portal_approver_v1(); w regulatory.eaushadhi_product_workflow%rowtype;
  o regulatory.eaushadhi_product_reopen%rowtype; c jsonb; s jsonb; v_wait text; v_rv bigint;
begin
  w := regulatory.eaushadhi_portal_action_row_v1(p_product_id, p_expected_row_version);
  select * into o from regulatory.eaushadhi_product_reopen where product_id = p_product_id and closed_at is null for update;
  if w.portal_update_required_at is null and o.reopen_id is null then raise exception using errcode = '55000', message = 'NOT_OPEN_FOR_PORTAL_UPDATE'; end if;
  if length(btrim(coalesce(p_note, ''))) < 10 then raise exception using errcode = '23514', message = 'NOTE_REQUIRED', hint = 'Say what was checked on the portal.'; end if;

  if o.reopen_id is not null then
    s := o.snapshot;
    c := regulatory.eaushadhi_product_changes_v1(s, regulatory.eaushadhi_product_snapshot_v1(p_product_id));
    -- an untouched composition: drop the empty revision this reopen opened. "Untouched" is judged against the moment of reopening;
    -- the general cancel action compares with the approved formulation and already refuses some unchanged products (262 among them).
    if o.revision_opened and not (c->>'composition')::boolean then
      delete from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT' and f.authority_type = 'WORKING_DRAFT'
         and not exists (select 1 from regulatory.formulation_line l where l.formulation_version_id = f.id);
    end if;
    perform regulatory.eaushadhi_product_restore_v1(p_product_id, s, c);
    v_actor := regulatory.eaushadhi_portal_approver_v1();
  end if;

  select string_agg(what, ', ') into v_wait from (
    select 'product details' what from regulatory.eaushadhi_product_review where product_id = p_product_id and review_status <> 'VERIFIED'
    union all select 'classification' from regulatory.eaushadhi_product_classification_review where product_id = p_product_id and review_status <> 'VERIFIED'
    union all select 'pharmacological action' from regulatory.eaushadhi_product_action_review where product_id = p_product_id and review_status <> 'VERIFIED' group by product_id
    union all select 'composition lines' from regulatory.eaushadhi_line_review where product_id = p_product_id and review_status <> 'VERIFIED' group by product_id
    union all select 'QC Register' from regulatory.eaushadhi_qc_preparation where product_id = p_product_id and preparation_status <> 'VERIFIED' group by product_id
    union all select 'formulation revision' from regulatory.formulation_version where product_id = p_product_id and status = 'DRAFT' group by product_id) t;
  if v_wait is not null then
    raise exception using errcode = '55000', message = 'APPROVALS_INCOMPLETE', hint = 'Approve first: ' || v_wait; end if;

  update regulatory.eaushadhi_qc_prep_run set reconciled_at = now(), reconciled_by = v_actor, reconciled_note = btrim(p_note)
   where product_id = p_product_id and save_outcome = 'AMBIGUOUS' and reconciled_at is null;
  update regulatory.eaushadhi_product_workflow set portal_update_required_at = null, portal_update_required_by = null,
         review_status = 'VERIFIED',
         verified_by = case when c is null or c = regulatory.eaushadhi_product_changes_v1(s, s) then coalesce((s->'workflow'->>'verified_by')::uuid, verified_by, v_actor) else v_actor end,
         verified_at = case when c is null or c = regulatory.eaushadhi_product_changes_v1(s, s) then coalesce((s->'workflow'->>'verified_at')::timestamptz, verified_at, now()) else now() end,
         portal_verified_at = case when entry_status = 'PORTAL_VERIFIED' then now() else portal_verified_at end,
         portal_verified_by = case when entry_status = 'PORTAL_VERIFIED' then v_actor else portal_verified_by end,
         workflow_notes = concat_ws(E'\n', nullif(btrim(workflow_notes), ''), '[PORTAL CHECKED BY HAND] ' || btrim(p_note)),
         row_version = row_version + 1, updated_by = v_actor
   where product_id = p_product_id;
  update regulatory.eaushadhi_product_reopen set closed_at = now(), closed_by = v_actor, closed_note = btrim(p_note), changed = c where reopen_id = o.reopen_id;
  select row_version into v_rv from regulatory.eaushadhi_product_workflow where product_id = p_product_id;
  return v_rv;
end $f$;

-- 3. For the Overview: is the product open, and what has changed since it was opened.
create or replace function public.rpc_eaushadhi_product_changes_v1(p_product_id integer)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare o regulatory.eaushadhi_product_reopen%rowtype;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  select * into o from regulatory.eaushadhi_product_reopen where product_id = p_product_id and closed_at is null;
  if not found then return jsonb_build_object('open', false); end if;
  return jsonb_build_object('open', true, 'opened_at', o.opened_at,
    'changed', regulatory.eaushadhi_product_changes_v1(o.snapshot, regulatory.eaushadhi_product_snapshot_v1(p_product_id)));
end $f$;
revoke all on function public.rpc_eaushadhi_product_changes_v1(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_product_changes_v1(integer) to authenticated, service_role;

notify pgrst, 'reload schema';
