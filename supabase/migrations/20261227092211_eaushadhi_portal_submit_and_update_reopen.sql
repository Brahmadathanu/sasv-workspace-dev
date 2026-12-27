-- Applied to production 27 December 2026 with the owner's approval. Per-product portal lifecycle and locks.
alter table regulatory.eaushadhi_product_workflow
  add column if not exists portal_update_required_at timestamptz,
  add column if not exists portal_update_required_by uuid;
alter table regulatory.eaushadhi_qc_prep_run
  add column if not exists reconciled_at timestamptz,
  add column if not exists reconciled_by uuid,
  add column if not exists reconciled_note text;

-- Closed for editing = anything on the portal, unless a verified (not submitted) product was reopened for update.
create or replace function regulatory.eaushadhi_portal_closed_v1(p_entry_status text, p_update_at timestamptz)
returns boolean language sql immutable set search_path to 'pg_temp' as $f$
  select coalesce(p_entry_status, 'NOT_STARTED') <> 'NOT_STARTED'
     and not (p_entry_status = 'PORTAL_VERIFIED' and p_update_at is not null)
$f$;
revoke all on function regulatory.eaushadhi_portal_closed_v1(text, timestamptz) from public, anon, authenticated, service_role;

-- Change one condition inside an existing function; abort the whole draft if the text is not there.
create function pg_temp.patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn::regproc);
begin
  if position(p_old in v_def) = 0 then raise exception 'PATCH_TARGET_MISSING in %: %', p_fn, p_old; end if;
  execute replace(v_def, p_old, p_new);
end $f$;

-- ---- the existing "portal entry started" blocks now allow a product reopened for update ----
select pg_temp.patch('regulatory.core_eaushadhi_reopen_product_review',
  $o$coalesce(v_workflow.entry_status,'NOT_STARTED')<>'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_workflow.entry_status, v_workflow.portal_update_required_at)$n$);
select pg_temp.patch('regulatory.core_eaushadhi_reopen_product_classification',
  $o$coalesce(v_workflow.entry_status,'NOT_STARTED')<>'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_workflow.entry_status, v_workflow.portal_update_required_at)$n$);
select pg_temp.patch('regulatory.core_eaushadhi_reopen_product_actions',
  $o$coalesce(v_workflow.entry_status,'NOT_STARTED') <> 'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_workflow.entry_status, v_workflow.portal_update_required_at)$n$);
select pg_temp.patch('regulatory.core_eaushadhi_reopen_line_review',
  $o$coalesce(v_workflow.entry_status,'NOT_STARTED') <> 'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_workflow.entry_status, v_workflow.portal_update_required_at)$n$);
select pg_temp.patch('public.rpc_eaushadhi_product_classification_review_save',
  $o$coalesce(v_workflow.entry_status,'NOT_STARTED') <> 'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_workflow.entry_status, v_workflow.portal_update_required_at)$n$);
select pg_temp.patch('public.rpc_eaushadhi_product_dossier_portal_fields_save',
  $o$coalesce(v_workflow.entry_status, 'NOT_STARTED') is distinct from 'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_workflow.entry_status, v_workflow.portal_update_required_at)$n$);
select pg_temp.patch('public.rpc_eaushadhi_product_portal_text_save',
  $o$v_workflow.entry_status in ('ENTERED','PORTAL_VERIFIED','SUBMITTED')$o$,
  $n$v_workflow.entry_status in ('ENTERED','PORTAL_VERIFIED','SUBMITTED') and regulatory.eaushadhi_portal_closed_v1(v_workflow.entry_status, v_workflow.portal_update_required_at)$n$);
select pg_temp.patch('public.rpc_eaushadhi_verify_product_legacy_v1',
  $o$coalesce(v_w.entry_status, 'NOT_STARTED') <> 'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_w.entry_status, v_w.portal_update_required_at)$n$);
select pg_temp.patch('public.rpc_eaushadhi_formulation_revision_open_v1',
  $o$v_wf.entry_status <> 'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_wf.entry_status, v_wf.portal_update_required_at)$n$);
select pg_temp.patch('public.rpc_eaushadhi_formulation_revision_cancel_v1',
  $o$v_wf.entry_status <> 'NOT_STARTED'$o$,
  $n$regulatory.eaushadhi_portal_closed_v1(v_wf.entry_status, v_wf.portal_update_required_at)$n$);
select pg_temp.patch('regulatory.eaushadhi_composition_edit_state_v1',
  $o$if coalesce(v_entry, 'NOT_STARTED') <> 'NOT_STARTED' then$o$,
  $n$if exists (select 1 from regulatory.eaushadhi_product_workflow u where u.product_id = p_product_id and regulatory.eaushadhi_portal_closed_v1(u.entry_status, u.portal_update_required_at)) then$n$);
select pg_temp.patch('public.rpc_eaushadhi_set_line_reference_v1',
  $o$if v_entry is distinct from 'NOT_STARTED' then$o$,
  $n$if v_entry is distinct from 'NOT_STARTED' and not exists (select 1 from regulatory.eaushadhi_product_workflow u where u.product_id = p_product_id and u.entry_status = 'PORTAL_VERIFIED' and u.portal_update_required_at is not null) then$n$);

-- QC study: editable again while the product is reopened for update.
alter function regulatory.eaushadhi_qc_portal_entry_started_v1(integer, uuid) rename to core_eaushadhi_qc_portal_entry_started_v1;
create function regulatory.eaushadhi_qc_portal_entry_started_v1(p_product_id integer, p_preparation_id uuid)
returns boolean language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
  select regulatory.core_eaushadhi_qc_portal_entry_started_v1(p_product_id, p_preparation_id)
     and not exists (select 1 from regulatory.eaushadhi_product_workflow u
                      where u.product_id = p_product_id and u.entry_status = 'PORTAL_VERIFIED' and u.portal_update_required_at is not null)
$f$;
revoke all on function regulatory.eaushadhi_qc_portal_entry_started_v1(integer, uuid) from public, anon, authenticated, service_role;

-- No new composition line once every line is approved (unless a controlled revision is open).
select pg_temp.patch('public.rpc_eaushadhi_composition_line_save_v1',
  $o$perform regulatory.eaushadhi_composition_edit_guard_v1(p_product_id);$o$,
  $n$perform regulatory.eaushadhi_composition_edit_guard_v1(p_product_id);
  if p_line_id is null
     and exists (select 1 from regulatory.eaushadhi_line_review a where a.product_id = p_product_id)
     and not exists (select 1 from regulatory.eaushadhi_line_review a where a.product_id = p_product_id and a.review_status <> 'VERIFIED')
     and not exists (select 1 from regulatory.formulation_version d where d.product_id = p_product_id and d.status = 'DRAFT' and d.authority_type = 'WORKING_DRAFT') then
    raise exception using errcode = '55000', message = 'COMPOSITION_APPROVED_LOCKED', hint = 'All lines are approved. Reopen a line before adding another.';
  end if;$n$);

-- ---- common checks for the four actions ----
create or replace function regulatory.eaushadhi_portal_action_row_v1(p_product_id integer, p_expected_row_version bigint)
returns regulatory.eaushadhi_product_workflow language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare w regulatory.eaushadhi_product_workflow%rowtype;
begin
  select * into w from regulatory.eaushadhi_product_workflow where product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: product workflow'; end if;
  if w.row_version is distinct from p_expected_row_version then
    raise exception using errcode = '40001', message = 'STALE_ROW_VERSION: the product changed; refresh and try again'; end if;
  return w;
end $f$;
revoke all on function regulatory.eaushadhi_portal_action_row_v1(integer, bigint) from public, anon, authenticated, service_role;

create or replace function regulatory.eaushadhi_portal_approver_v1()
returns uuid language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := public.rpc_eaushadhi_require_permission(true);
begin
  if not regulatory.eaushadhi_has_role_v1(v_actor, 'APPROVER') then
    raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED'; end if;
  return v_actor;
end $f$;
revoke all on function regulatory.eaushadhi_portal_approver_v1() from public, anon, authenticated, service_role;

-- Reopening anything on a verified product marks it for a portal update automatically (no separate step).
create or replace function regulatory.eaushadhi_portal_reopen_mark_v1(p_product_id integer, p_actor uuid, p_reason text)
returns void language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare w regulatory.eaushadhi_product_workflow%rowtype;
begin
  select * into w from regulatory.eaushadhi_product_workflow where product_id = p_product_id for update;
  if w.entry_status = 'SUBMITTED' then
    raise exception using errcode = '55000', message = 'PORTAL_SUBMITTED_LOCKED', hint = 'Submitted on the portal. It can be reopened only after the authority refers it back.'; end if;
  if w.entry_status = 'PORTAL_VERIFIED' and w.portal_update_required_at is null then
    -- row_version is left alone: the reopen that follows in the same transaction checks the version the screen sent
    update regulatory.eaushadhi_product_workflow set portal_update_required_at = now(), portal_update_required_by = p_actor,
           workflow_notes = concat_ws(E'\n', nullif(btrim(workflow_notes), ''), '[PORTAL NEEDS UPDATE] ' || btrim(p_reason)), updated_by = p_actor
     where product_id = p_product_id;
  end if;
end $f$;
revoke all on function regulatory.eaushadhi_portal_reopen_mark_v1(integer, uuid, text) from public, anon, authenticated, service_role;

select pg_temp.patch('public.rpc_eaushadhi_reopen_product_review', $o$perform set_config('eaushadhi.unlock', 'on', true);$o$,
  $n$perform regulatory.eaushadhi_portal_reopen_mark_v1(p_product_id, v_actor, p_reason); perform set_config('eaushadhi.unlock', 'on', true);$n$);
select pg_temp.patch('public.rpc_eaushadhi_reopen_product_classification', $o$perform set_config('eaushadhi.unlock', 'on', true);$o$,
  $n$perform regulatory.eaushadhi_portal_reopen_mark_v1(p_product_id, v_actor, p_reason); perform set_config('eaushadhi.unlock', 'on', true);$n$);
select pg_temp.patch('public.rpc_eaushadhi_reopen_product_actions', $o$perform set_config('eaushadhi.unlock', 'on', true);$o$,
  $n$perform regulatory.eaushadhi_portal_reopen_mark_v1(p_product_id, v_actor, p_reason); perform set_config('eaushadhi.unlock', 'on', true);$n$);
select pg_temp.patch('public.rpc_eaushadhi_reopen_line_review', $o$perform set_config('eaushadhi.unlock', 'on', true);$o$,
  $n$perform regulatory.eaushadhi_portal_reopen_mark_v1((select a.product_id from regulatory.eaushadhi_line_review a where a.source_composition_line_id = p_source_composition_line_id), v_actor, p_reason); perform set_config('eaushadhi.unlock', 'on', true);$n$);
select pg_temp.patch('public.rpc_eaushadhi_qc_preparation_reopen_v1', $o$perform set_config('eaushadhi.unlock', 'on', true);$o$,
  $n$perform regulatory.eaushadhi_portal_reopen_mark_v1((select a.product_id from regulatory.eaushadhi_qc_preparation a where a.preparation_id = p_preparation_id), v_actor, p_reason_note); perform set_config('eaushadhi.unlock', 'on', true);$n$);

-- 1. Reopen the whole product (used where no single record is being reopened, e.g. to replace a file).
create or replace function public.rpc_eaushadhi_product_reopen_v1(p_product_id integer, p_expected_row_version bigint, p_reason text, p_confirm text)
returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := regulatory.eaushadhi_portal_approver_v1(); w regulatory.eaushadhi_product_workflow%rowtype;
begin
  w := regulatory.eaushadhi_portal_action_row_v1(p_product_id, p_expected_row_version);
  if w.entry_status in ('IN_PROGRESS', 'ENTERED') then
    raise exception using errcode = '55000', message = 'PORTAL_NOT_VERIFIED', hint = 'Finish and verify the portal entry first.'; end if;
  if w.entry_status = 'NOT_STARTED' and w.review_status <> 'VERIFIED' then raise exception using errcode = '55000', message = 'NOT_APPROVED'; end if;
  perform regulatory.eaushadhi_reopen_authorize_v1(v_actor, w.verified_by, p_reason, p_confirm);
  perform regulatory.eaushadhi_portal_reopen_mark_v1(p_product_id, v_actor, p_reason);
  update regulatory.eaushadhi_product_workflow set
         review_status = case when entry_status = 'NOT_STARTED' then 'IN_REVIEW' else review_status end,
         verified_by = case when entry_status = 'NOT_STARTED' then null else verified_by end,
         verified_at = case when entry_status = 'NOT_STARTED' then null else verified_at end,
         workflow_notes = concat_ws(E'\n', nullif(btrim(workflow_notes), ''), '[PRODUCT REOPENED] ' || btrim(p_reason)),
         row_version = row_version + 1, updated_by = v_actor where product_id = p_product_id;
  return w.row_version + 1;
end $f$;

-- 2. The one closing button: the portal has been corrected by hand and checked. It also settles an unclear QC Register save.
create or replace function public.rpc_eaushadhi_portal_update_confirm_v1(p_product_id integer, p_expected_row_version bigint, p_note text)
returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := regulatory.eaushadhi_portal_approver_v1(); w regulatory.eaushadhi_product_workflow%rowtype;
begin
  w := regulatory.eaushadhi_portal_action_row_v1(p_product_id, p_expected_row_version);
  if w.portal_update_required_at is null then raise exception using errcode = '55000', message = 'NOT_OPEN_FOR_PORTAL_UPDATE'; end if;
  if length(btrim(coalesce(p_note, ''))) < 10 then raise exception using errcode = '23514', message = 'NOTE_REQUIRED', hint = 'Say what was checked on the portal.'; end if;
  if w.review_status <> 'VERIFIED'
     or exists (select 1 from regulatory.eaushadhi_line_review a where a.product_id = p_product_id and a.review_status <> 'VERIFIED') then
    raise exception using errcode = '55000', message = 'APPROVALS_INCOMPLETE', hint = 'Approve the reopened records first.'; end if;
  update regulatory.eaushadhi_qc_prep_run set reconciled_at = now(), reconciled_by = v_actor, reconciled_note = btrim(p_note)
   where product_id = p_product_id and save_outcome = 'AMBIGUOUS' and reconciled_at is null;
  update regulatory.eaushadhi_product_workflow set portal_update_required_at = null, portal_update_required_by = null,
         portal_verified_at = now(), portal_verified_by = v_actor,
         workflow_notes = concat_ws(E'\n', nullif(btrim(workflow_notes), ''), '[PORTAL CHECKED BY HAND] ' || btrim(p_note)),
         row_version = row_version + 1, updated_by = v_actor where product_id = p_product_id;
  return w.row_version + 1;
end $f$;

-- 3. Someone pressed Submit for this product on the portal. The app only records it.
create or replace function public.rpc_eaushadhi_portal_submit_record_v1(p_product_id integer, p_expected_row_version bigint, p_submitted_on date, p_confirm text)
returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := regulatory.eaushadhi_portal_approver_v1(); w regulatory.eaushadhi_product_workflow%rowtype;
begin
  w := regulatory.eaushadhi_portal_action_row_v1(p_product_id, p_expected_row_version);
  if p_confirm is distinct from 'SUBMITTED' then raise exception using errcode = '23514', message = 'CONFIRMATION_REQUIRED', hint = 'Type SUBMITTED to confirm.'; end if;
  if p_submitted_on is null or p_submitted_on > current_date then raise exception using errcode = '22023', message = 'INVALID_INPUT: submission date'; end if;
  if w.entry_status <> 'PORTAL_VERIFIED' or w.portal_update_required_at is not null then
    raise exception using errcode = '55000', message = 'PORTAL_NOT_VERIFIED', hint = 'Verify the product on the portal (and close any update) first.'; end if;
  update regulatory.eaushadhi_product_workflow set entry_status = 'SUBMITTED', submitted_at = p_submitted_on, submitted_by = v_actor,
         row_version = row_version + 1, updated_by = v_actor where product_id = p_product_id;
  return w.row_version + 1;
end $f$;

-- 4. The authority referred the product back.
create or replace function public.rpc_eaushadhi_portal_referback_record_v1(p_product_id integer, p_expected_row_version bigint, p_remarks text)
returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_actor uuid := regulatory.eaushadhi_portal_approver_v1(); w regulatory.eaushadhi_product_workflow%rowtype;
begin
  w := regulatory.eaushadhi_portal_action_row_v1(p_product_id, p_expected_row_version);
  if w.entry_status <> 'SUBMITTED' then raise exception using errcode = '55000', message = 'NOT_SUBMITTED'; end if;
  if length(btrim(coalesce(p_remarks, ''))) < 10 then raise exception using errcode = '23514', message = 'REMARKS_REQUIRED', hint = 'Record what the authority asked for.'; end if;
  update regulatory.eaushadhi_product_workflow set entry_status = 'PORTAL_VERIFIED', submitted_at = null, submitted_by = null,
         workflow_notes = concat_ws(E'\n', nullif(btrim(workflow_notes), ''), '[REFERRED BACK] ' || btrim(p_remarks)),
         row_version = row_version + 1, updated_by = v_actor where product_id = p_product_id;
  return w.row_version + 1;
end $f$;

-- What the screens need to show the state and the buttons.
create or replace function public.rpc_eaushadhi_portal_status_v1(p_product_id integer)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return (select jsonb_build_object('product_id', p_product_id, 'entry_status', coalesce(w.entry_status, 'NOT_STARTED'), 'row_version', w.row_version,
            'submitted_at', w.submitted_at, 'update_required_at', w.portal_update_required_at,
            'closed', regulatory.eaushadhi_portal_closed_v1(w.entry_status, w.portal_update_required_at))
          from (select p_product_id as id) x left join regulatory.eaushadhi_product_workflow w on w.product_id = x.id);
end $f$;

do $g$ declare f text; begin
  foreach f in array array['rpc_eaushadhi_product_reopen_v1(integer,bigint,text,text)', 'rpc_eaushadhi_portal_update_confirm_v1(integer,bigint,text)',
    'rpc_eaushadhi_portal_submit_record_v1(integer,bigint,date,text)', 'rpc_eaushadhi_portal_referback_record_v1(integer,bigint,text)', 'rpc_eaushadhi_portal_status_v1(integer)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop; end $g$;

-- ---- documents: no change once submitted; no replacement of an approved or portal-verified file unless reopened ----
create or replace function regulatory.eaushadhi_document_portal_lock_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare w regulatory.eaushadhi_product_workflow%rowtype;
begin
  if not (tg_op = 'INSERT' or (new.status = 'REGISTERED' and old.status is distinct from 'REGISTERED')) then return new; end if;
  select * into w from regulatory.eaushadhi_product_workflow where product_id = new.product_id;
  if w.entry_status = 'SUBMITTED' then
    raise exception using errcode = '55000', message = 'PORTAL_SUBMITTED_LOCKED', hint = 'Submitted on the portal. Files cannot change.'; end if;
  if ((w.entry_status = 'PORTAL_VERIFIED' and w.portal_update_required_at is null)
       or (w.entry_status = 'NOT_STARTED' and w.review_status = 'VERIFIED'))
     and exists (select 1 from regulatory.product_document d where d.product_id = new.product_id and d.is_current
                  and d.document_purpose = 'APPROVED_PRODUCT_COPY' and new.document_kind = 'APPROVED_PRODUCT_COPY') then
    raise exception using errcode = '55000', message = 'APPROVED_FILE_LOCKED', hint = 'This product is approved. Reopen it before replacing the file.'; end if;
  return new;
end $f$;
revoke all on function regulatory.eaushadhi_document_portal_lock_guard() from public, anon, authenticated, service_role;
drop trigger if exists zz_eaushadhi_document_portal_lock on regulatory.eaushadhi_qc_report_reservation;
create trigger zz_eaushadhi_document_portal_lock before insert or update on regulatory.eaushadhi_qc_report_reservation
  for each row execute function regulatory.eaushadhi_document_portal_lock_guard();

-- A QC save that was checked by hand and closed no longer counts as unclear.
do $v$
declare v_def text := pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass);
  v_opts text; o1 text := 'eaushadhi_qc_prep_run.save_outcome,';
  o2 text := 'WHERE (eaushadhi_qc_prep_run.run_status = ''FULLY_VERIFIED''::text)';
begin
  if position(o1 in v_def) = 0 or position(o2 in v_def) = 0 then raise exception 'PATCH_TARGET_MISSING in readiness view'; end if;
  v_def := replace(v_def, o1, 'CASE WHEN eaushadhi_qc_prep_run.reconciled_at IS NOT NULL THEN ''CHECKED_BY_HAND''::text ELSE eaushadhi_qc_prep_run.save_outcome END AS save_outcome,');
  v_def := replace(v_def, o2, 'WHERE ((eaushadhi_qc_prep_run.run_status = ''FULLY_VERIFIED''::text) OR (eaushadhi_qc_prep_run.reconciled_at IS NOT NULL))');
  select 'with (' || array_to_string(c.reloptions, ', ') || ')' into v_opts from pg_class c where c.oid = 'regulatory.v_eaushadhi_server_readiness_v1'::regclass;
  execute format('create or replace view regulatory.v_eaushadhi_server_readiness_v1 %s as %s', coalesce(v_opts, ''), v_def);
end $v$;

-- The evidence store takes PDFs of 2 MB or less only (the portal's limit).
update storage.buckets set file_size_limit = 2097152, allowed_mime_types = array['application/pdf'] where id = 'eaushadhi-evidence';

notify pgrst, 'reload schema';
