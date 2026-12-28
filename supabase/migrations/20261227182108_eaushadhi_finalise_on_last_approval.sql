create or replace function public.rpc_eaushadhi_verify_product(p_product_id integer, p_expected_row_version bigint, p_notes text default null)
returns table(product_id integer, review_status text, row_version bigint, verified_at timestamptz)
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  v_status text;
  v_selected text;
begin
  perform public.rpc_eaushadhi_require_permission(true);
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);

  select pr.diseases_conditions_portal_review_status, pr.selected_diseases_conditions_portal_text
    into v_status, v_selected
  from regulatory.eaushadhi_product_review pr
  where pr.product_id = p_product_id;

  if v_status is distinct from 'VERIFIED' or nullif(btrim(v_selected), '') is null then
    raise exception using errcode = '55000',
      message = 'e-Aushadhi-compatible Diseases and Conditions must be VERIFIED before product verification';
  end if;

  if not exists (select 1 from regulatory.eaushadhi_qc_preparation q where q.product_id = p_product_id and q.preparation_status = 'VERIFIED')
     or exists (select 1 from regulatory.eaushadhi_qc_preparation q where q.product_id = p_product_id and q.preparation_status <> 'VERIFIED') then
    raise exception using errcode = '55000', message = 'The QC Register must be approved before product verification';
  end if;

  -- the older check did not require these two section approvals
  if not exists (select 1 from regulatory.eaushadhi_product_classification_review c where c.product_id = p_product_id and c.review_status = 'VERIFIED')
     or not exists (select 1 from regulatory.eaushadhi_product_action_review a where a.product_id = p_product_id and a.review_status = 'VERIFIED')
     or exists (select 1 from regulatory.eaushadhi_product_action_review a where a.product_id = p_product_id and a.review_status <> 'VERIFIED') then
    raise exception using errcode = '55000', message = 'Portal Classification and Pharmacological Action must be approved before product verification';
  end if;

  if exists (select 1 from regulatory.product_document d
               join regulatory.eaushadhi_qc_report_reservation r on r.document_asset_id = d.document_asset_id and r.document_kind = 'APPROVED_PRODUCT_COPY'
              where d.product_id = p_product_id and d.is_current and d.document_purpose = 'APPROVED_PRODUCT_COPY'
                and r.integrity_status is distinct from 'VERIFIED_BYTES') then
    raise exception using errcode = '55000', message = 'The approved product copy must pass its file check before product verification';
  end if;

  return query
  select * from public.rpc_eaushadhi_verify_product_legacy_v1(p_product_id, p_expected_row_version, p_notes);
end;
$function$;

create or replace function regulatory.eaushadhi_last_approver_v1(p_product_id integer)
returns uuid language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
  select x.who from (
    select reviewed_by who, reviewed_at at from regulatory.eaushadhi_product_review where product_id = p_product_id and review_status = 'VERIFIED'
    union all select reviewed_by, reviewed_at from regulatory.eaushadhi_product_classification_review where product_id = p_product_id and review_status = 'VERIFIED'
    union all select reviewed_by, reviewed_at from regulatory.eaushadhi_product_action_review where product_id = p_product_id and review_status = 'VERIFIED'
    union all select reviewed_by, reviewed_at from regulatory.eaushadhi_line_review where product_id = p_product_id and review_status = 'VERIFIED'
    union all select verified_by, verified_at from regulatory.eaushadhi_qc_preparation where product_id = p_product_id and preparation_status = 'VERIFIED'
  ) x
  where x.who is not null and regulatory.eaushadhi_has_role_v1(x.who, 'APPROVER')
  order by x.at desc nulls last limit 1;
$function$;

create or replace function regulatory.eaushadhi_try_promote_v1(p_product_id integer)
returns void language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  v_rv bigint;
  o regulatory.eaushadhi_product_reopen%rowtype;
  v_approver uuid := regulatory.eaushadhi_last_approver_v1(p_product_id);
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
begin
  if v_approver is null then return; end if;
  select w.row_version into v_rv from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id;
  if v_rv is null then return; end if;

  -- already promoted and no revision open: nothing to do
  if exists (select 1 from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null)
     and not exists (select 1 from regulatory.formulation_version f where f.product_id = p_product_id and f.status = 'DRAFT') then return; end if;

  -- reopened product: only a composition that really changed gets a new formulation version
  select * into o from regulatory.eaushadhi_product_reopen r where r.product_id = p_product_id and r.closed_at is null;
  if o.reopen_id is not null
     and not (regulatory.eaushadhi_product_changes_v1(o.snapshot, regulatory.eaushadhi_product_snapshot_v1(p_product_id))->>'composition')::boolean then return; end if;

  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_approver, 'role', 'authenticated')::text, true),
            set_config('request.jwt.claim.sub', v_approver::text, true);
    perform public.rpc_eaushadhi_promote_verified_formulation(p_product_id, v_rv, 'Promoted automatically on the last approval.');
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true), set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  exception when others then
    -- the failed block has already rolled the identity back
    raise log 'eaushadhi auto-promote skipped for product %: %', p_product_id, sqlerrm;
  end;
end;
$function$;

create or replace function regulatory.eaushadhi_try_finalise_v1(p_product_id integer)
returns void language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  w regulatory.eaushadhi_product_workflow%rowtype;
  v_approver uuid;
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
begin
  -- one at a time per product, so two people giving the last two approvals together cannot both miss it
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  v_approver := regulatory.eaushadhi_last_approver_v1(p_product_id);
  if v_approver is null then return; end if;
  perform regulatory.eaushadhi_try_promote_v1(p_product_id);

  select * into w from regulatory.eaushadhi_product_workflow x where x.product_id = p_product_id;
  -- a reopened product is closed by "Finish changes", never here
  if w.product_id is null or w.review_status = 'VERIFIED'
     or regulatory.eaushadhi_portal_closed_v1(w.entry_status, w.portal_update_required_at)
     or exists (select 1 from regulatory.eaushadhi_product_reopen r where r.product_id = p_product_id and r.closed_at is null) then return; end if;

  begin
    perform set_config('request.jwt.claims', json_build_object('sub', v_approver, 'role', 'authenticated')::text, true),
            set_config('request.jwt.claim.sub', v_approver::text, true);
    perform public.rpc_eaushadhi_verify_product(p_product_id, w.row_version, 'Verified automatically on the last approval.');
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true), set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  exception when others then
    -- the failed block has already rolled the identity back
    raise log 'eaushadhi auto-verify skipped for product %: %', p_product_id, sqlerrm;
  end;
end;
$function$;

create or replace function regulatory.eaushadhi_finalise_trigger_v1()
returns trigger language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $function$
declare
  v_product integer;
begin
  if tg_op = 'DELETE' then
    -- removing the last unapproved entry completes a product only when an Approver removes it
    if not regulatory.eaushadhi_has_role_v1(auth.uid(), 'APPROVER') then return null; end if;
    v_product := old.product_id;
  else
    v_product := new.product_id;
  end if;
  begin
    perform regulatory.eaushadhi_try_finalise_v1(v_product);
  exception when others then
    -- the person's own action is always kept
    raise log 'eaushadhi auto-finalise skipped for product %: %', v_product, sqlerrm;
  end;
  return null;
end;
$function$;

revoke all on function regulatory.eaushadhi_last_approver_v1(integer) from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_try_promote_v1(integer) from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_try_finalise_v1(integer) from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_finalise_trigger_v1() from public, anon, authenticated;

create constraint trigger zz_eaushadhi_finalise after insert or update of review_status, diseases_conditions_portal_review_status
  on regulatory.eaushadhi_product_review deferrable initially deferred for each row
  when (new.review_status = 'VERIFIED' or new.diseases_conditions_portal_review_status = 'VERIFIED')
  execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise after insert or update of review_status
  on regulatory.eaushadhi_product_classification_review deferrable initially deferred for each row
  when (new.review_status = 'VERIFIED') execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise after insert or update of review_status
  on regulatory.eaushadhi_product_action_review deferrable initially deferred for each row
  when (new.review_status = 'VERIFIED') execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise after insert or update of review_status
  on regulatory.eaushadhi_line_review deferrable initially deferred for each row
  when (new.review_status = 'VERIFIED') execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise after insert or update of preparation_status
  on regulatory.eaushadhi_qc_preparation deferrable initially deferred for each row
  when (new.preparation_status = 'VERIFIED') execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise after insert or update of is_current
  on regulatory.product_document deferrable initially deferred for each row
  when (new.is_current and new.document_purpose = 'APPROVED_PRODUCT_COPY') execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise after update of integrity_status
  on regulatory.eaushadhi_qc_report_reservation deferrable initially deferred for each row
  when (new.integrity_status = 'VERIFIED_BYTES' and new.document_kind = 'APPROVED_PRODUCT_COPY' and new.shared_heading is null)
  execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise_removed after delete
  on regulatory.eaushadhi_line_review deferrable initially deferred for each row
  execute function regulatory.eaushadhi_finalise_trigger_v1();
create constraint trigger zz_eaushadhi_finalise_removed after delete
  on regulatory.eaushadhi_product_action_review deferrable initially deferred for each row
  execute function regulatory.eaushadhi_finalise_trigger_v1();

do $patch$
declare
  v_def text := pg_get_functiondef('public.rpc_eaushadhi_portal_update_confirm_v1'::regproc);
  v_after constant text := 'v_actor := regulatory.eaushadhi_portal_approver_v1();' || E'\n  end if;';
begin
  if position(v_after in v_def) = 0 then raise exception 'Finish changes function differs from the reviewed version; nothing applied'; end if;
  execute replace(v_def, v_after,
    'v_actor := regulatory.eaushadhi_portal_approver_v1();' || E'\n    perform regulatory.eaushadhi_try_promote_v1(p_product_id);\n  end if;');
end;
$patch$;
