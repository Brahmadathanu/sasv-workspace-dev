create or replace function regulatory.eaushadhi_reopen_authorize_v1(p_actor uuid, p_approver uuid, p_reason text, p_confirm text)
returns void language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  if p_actor is null or not regulatory.eaushadhi_has_role_v1(p_actor, 'APPROVER') then
    raise exception using errcode='42501', message='APPROVER_ROLE_REQUIRED', hint='Only a colleague with the Approver role can reopen an approved record.'; end if;
  if p_approver is not null and p_approver = p_actor then
    raise exception using errcode='42501', message='REOPEN_SAME_PERSON', hint='You approved this record. A different approver must reopen it.'; end if;
  if length(btrim(coalesce(p_reason,''))) < 10 then
    raise exception using errcode='23514', message='REOPEN_REASON_REQUIRED', hint='Give a reason of at least 10 characters.'; end if;
  if p_confirm is distinct from 'REOPEN' then
    raise exception using errcode='23514', message='REOPEN_CONFIRMATION_REQUIRED', hint='Type REOPEN to confirm.'; end if;
end $f$;
revoke all on function regulatory.eaushadhi_reopen_authorize_v1(uuid,uuid,text,text) from public, anon, authenticated, service_role;

create or replace function regulatory.eaushadhi_approved_lock_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
declare v_col text := tg_argv[0]; v_old jsonb := to_jsonb(old); v_new jsonb; v_changed boolean;
begin
  if (v_old->>v_col) is distinct from 'VERIFIED' or coalesce(current_setting('eaushadhi.unlock', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception using errcode='55000', message='APPROVED_RECORD_LOCKED', hint='This record is approved. Reopen it before changing it.';
  end if;
  v_new := to_jsonb(new);
  v_changed := (v_new->>v_col) is distinct from 'VERIFIED';
  if tg_table_name = 'eaushadhi_product_action_review' then
    v_changed := v_changed or (v_new->>'action_text') is distinct from (v_old->>'action_text');
  else
    v_changed := v_changed or regulatory.eaushadhi_review_content_v1(tg_table_name, v_new) is distinct from regulatory.eaushadhi_review_content_v1(tg_table_name, v_old);
  end if;
  -- the existing correction of portal text during an in-progress portal entry (reason and running worker required) stays possible
  if tg_table_name = 'eaushadhi_product_review' and v_old->>'diseases_conditions_portal_review_status' = 'VERIFIED'
     and not exists (select 1 from regulatory.eaushadhi_product_workflow w where w.product_id = (v_old->>'product_id')::int and w.entry_status = 'IN_PROGRESS') then
    v_changed := v_changed or (v_new->>'selected_diseases_conditions_portal_text') is distinct from (v_old->>'selected_diseases_conditions_portal_text');
  end if;
  if v_changed then
    raise exception using errcode='55000', message='APPROVED_RECORD_LOCKED', hint='This record is approved. Reopen it before changing it.';
  end if;
  return new;
end $f$;
revoke all on function regulatory.eaushadhi_approved_lock_guard() from public, anon, authenticated, service_role;

drop trigger if exists zz_eaushadhi_product_review_approved_lock on regulatory.eaushadhi_product_review;
create trigger zz_eaushadhi_product_review_approved_lock before update or delete on regulatory.eaushadhi_product_review
  for each row execute function regulatory.eaushadhi_approved_lock_guard('review_status');
drop trigger if exists zz_eaushadhi_product_classification_review_approved_lock on regulatory.eaushadhi_product_classification_review;
create trigger zz_eaushadhi_product_classification_review_approved_lock before update or delete on regulatory.eaushadhi_product_classification_review
  for each row execute function regulatory.eaushadhi_approved_lock_guard('review_status');
drop trigger if exists zz_eaushadhi_line_review_approved_lock on regulatory.eaushadhi_line_review;
create trigger zz_eaushadhi_line_review_approved_lock before update or delete on regulatory.eaushadhi_line_review
  for each row execute function regulatory.eaushadhi_approved_lock_guard('review_status');
drop trigger if exists zz_eaushadhi_product_action_review_approved_lock on regulatory.eaushadhi_product_action_review;
create trigger zz_eaushadhi_product_action_review_approved_lock before update or delete on regulatory.eaushadhi_product_action_review
  for each row execute function regulatory.eaushadhi_approved_lock_guard('review_status');
drop trigger if exists zz_eaushadhi_qc_preparation_approved_lock on regulatory.eaushadhi_qc_preparation;
create trigger zz_eaushadhi_qc_preparation_approved_lock before update or delete on regulatory.eaushadhi_qc_preparation
  for each row execute function regulatory.eaushadhi_approved_lock_guard('preparation_status');

create or replace function regulatory.eaushadhi_qc_report_lock_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  if (tg_op = 'INSERT' or (new.status = 'REGISTERED' and old.status is distinct from 'REGISTERED'))
     and exists (select 1 from regulatory.eaushadhi_qc_preparation q where q.preparation_id = new.preparation_id and q.preparation_status = 'VERIFIED') then
    raise exception using errcode='55000', message='APPROVED_RECORD_LOCKED', hint='This study is approved. Reopen it before replacing its report.';
  end if;
  return new;
end $f$;
revoke all on function regulatory.eaushadhi_qc_report_lock_guard() from public, anon, authenticated, service_role;
drop trigger if exists zz_eaushadhi_qc_report_lock on regulatory.eaushadhi_qc_report_reservation;
create trigger zz_eaushadhi_qc_report_lock before insert or update on regulatory.eaushadhi_qc_report_reservation
  for each row execute function regulatory.eaushadhi_qc_report_lock_guard();

alter function public.rpc_eaushadhi_reopen_product_review(integer,bigint,text) set schema regulatory;
alter function regulatory.rpc_eaushadhi_reopen_product_review(integer,bigint,text) rename to core_eaushadhi_reopen_product_review;
revoke all on function regulatory.core_eaushadhi_reopen_product_review(integer,bigint,text) from public, anon, authenticated, service_role;
create function public.rpc_eaushadhi_reopen_product_review(p_product_id integer, p_expected_row_version bigint, p_reason text, p_confirm text default null)
returns regulatory.eaushadhi_product_review language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
#variable_conflict use_column
declare v_actor uuid; v_approver uuid; v_out regulatory.eaushadhi_product_review;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select r.reviewed_by into v_approver from regulatory.eaushadhi_product_review r where r.product_id = p_product_id for update;
  perform regulatory.eaushadhi_reopen_authorize_v1(v_actor, v_approver, p_reason, p_confirm);
  perform set_config('eaushadhi.unlock', 'on', true);
  select * into v_out from regulatory.core_eaushadhi_reopen_product_review(p_product_id, p_expected_row_version, p_reason);
  perform set_config('eaushadhi.unlock', '', true);
  return v_out;
end $f$;
revoke all on function public.rpc_eaushadhi_reopen_product_review(integer,bigint,text,text) from public, anon;
grant execute on function public.rpc_eaushadhi_reopen_product_review(integer,bigint,text,text) to authenticated, service_role;

alter function public.rpc_eaushadhi_reopen_product_classification(integer,bigint,text) set schema regulatory;
alter function regulatory.rpc_eaushadhi_reopen_product_classification(integer,bigint,text) rename to core_eaushadhi_reopen_product_classification;
revoke all on function regulatory.core_eaushadhi_reopen_product_classification(integer,bigint,text) from public, anon, authenticated, service_role;
create function public.rpc_eaushadhi_reopen_product_classification(p_product_id integer, p_expected_row_version bigint, p_reason text, p_confirm text default null)
returns regulatory.eaushadhi_product_classification_review language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
#variable_conflict use_column
declare v_actor uuid; v_approver uuid; v_out regulatory.eaushadhi_product_classification_review;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select r.reviewed_by into v_approver from regulatory.eaushadhi_product_classification_review r where r.product_id = p_product_id for update;
  perform regulatory.eaushadhi_reopen_authorize_v1(v_actor, v_approver, p_reason, p_confirm);
  perform set_config('eaushadhi.unlock', 'on', true);
  select * into v_out from regulatory.core_eaushadhi_reopen_product_classification(p_product_id, p_expected_row_version, p_reason);
  perform set_config('eaushadhi.unlock', '', true);
  return v_out;
end $f$;
revoke all on function public.rpc_eaushadhi_reopen_product_classification(integer,bigint,text,text) from public, anon;
grant execute on function public.rpc_eaushadhi_reopen_product_classification(integer,bigint,text,text) to authenticated, service_role;

alter function public.rpc_eaushadhi_reopen_product_actions(integer,bigint,text) set schema regulatory;
alter function regulatory.rpc_eaushadhi_reopen_product_actions(integer,bigint,text) rename to core_eaushadhi_reopen_product_actions;
revoke all on function regulatory.core_eaushadhi_reopen_product_actions(integer,bigint,text) from public, anon, authenticated, service_role;
create function public.rpc_eaushadhi_reopen_product_actions(p_product_id integer, p_expected_workflow_row_version bigint, p_reason text, p_confirm text default null)
returns TABLE(product_id integer, workflow_row_version bigint, action_count integer, review_status text) language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
#variable_conflict use_column
declare v_actor uuid; v_approver uuid;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select r.reviewed_by into v_approver from regulatory.eaushadhi_product_action_review r
   where r.product_id = p_product_id and r.review_status = 'VERIFIED' order by (r.reviewed_by = v_actor) desc nulls last limit 1;
  perform regulatory.eaushadhi_reopen_authorize_v1(v_actor, v_approver, p_reason, p_confirm);
  perform set_config('eaushadhi.unlock', 'on', true);
  return query select * from regulatory.core_eaushadhi_reopen_product_actions(p_product_id, p_expected_workflow_row_version, p_reason);
  perform set_config('eaushadhi.unlock', '', true);
end $f$;
revoke all on function public.rpc_eaushadhi_reopen_product_actions(integer,bigint,text,text) from public, anon;
grant execute on function public.rpc_eaushadhi_reopen_product_actions(integer,bigint,text,text) to authenticated, service_role;

alter function public.rpc_eaushadhi_reopen_line_review(bigint,bigint,text) set schema regulatory;
alter function regulatory.rpc_eaushadhi_reopen_line_review(bigint,bigint,text) rename to core_eaushadhi_reopen_line_review;
revoke all on function regulatory.core_eaushadhi_reopen_line_review(bigint,bigint,text) from public, anon, authenticated, service_role;
create function public.rpc_eaushadhi_reopen_line_review(p_source_composition_line_id bigint, p_expected_row_version bigint, p_reason text, p_confirm text default null)
returns TABLE(source_composition_line_id bigint, product_id integer, review_status text, row_version bigint) language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
#variable_conflict use_column
declare v_actor uuid; v_approver uuid;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select r.reviewed_by into v_approver from regulatory.eaushadhi_line_review r where r.source_composition_line_id = p_source_composition_line_id for update;
  perform regulatory.eaushadhi_reopen_authorize_v1(v_actor, v_approver, p_reason, p_confirm);
  perform set_config('eaushadhi.unlock', 'on', true);
  return query select * from regulatory.core_eaushadhi_reopen_line_review(p_source_composition_line_id, p_expected_row_version, p_reason);
  perform set_config('eaushadhi.unlock', '', true);
end $f$;
revoke all on function public.rpc_eaushadhi_reopen_line_review(bigint,bigint,text,text) from public, anon;
grant execute on function public.rpc_eaushadhi_reopen_line_review(bigint,bigint,text,text) to authenticated, service_role;

alter function public.rpc_eaushadhi_qc_preparation_reopen_v1(uuid,bigint,boolean,text) set schema regulatory;
alter function regulatory.rpc_eaushadhi_qc_preparation_reopen_v1(uuid,bigint,boolean,text) rename to core_eaushadhi_qc_preparation_reopen_v1;
revoke all on function regulatory.core_eaushadhi_qc_preparation_reopen_v1(uuid,bigint,boolean,text) from public, anon, authenticated, service_role;
create function public.rpc_eaushadhi_qc_preparation_reopen_v1(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_reason_note text, p_confirm text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
#variable_conflict use_column
declare v_actor uuid; v_approver uuid; v_out jsonb;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select q.verified_by into v_approver from regulatory.eaushadhi_qc_preparation q where q.preparation_id = p_preparation_id;
  perform regulatory.eaushadhi_reopen_authorize_v1(v_actor, v_approver, p_reason_note, p_confirm);
  perform set_config('eaushadhi.unlock', 'on', true);
  v_out := regulatory.core_eaushadhi_qc_preparation_reopen_v1(p_preparation_id, p_expected_row_version, p_attest, p_reason_note);
  perform set_config('eaushadhi.unlock', '', true);
  return v_out;
end $f$;
revoke all on function public.rpc_eaushadhi_qc_preparation_reopen_v1(uuid,bigint,boolean,text,text) from public, anon;
grant execute on function public.rpc_eaushadhi_qc_preparation_reopen_v1(uuid,bigint,boolean,text,text) to authenticated, service_role;

alter function public.rpc_eaushadhi_post_entry_reconcile_line_ingredient_form(bigint,bigint,bigint,bigint,text) set schema regulatory;
alter function regulatory.rpc_eaushadhi_post_entry_reconcile_line_ingredient_form(bigint,bigint,bigint,bigint,text) rename to core_eaushadhi_post_entry_reconcile_line_ingredient_form;
revoke all on function regulatory.core_eaushadhi_post_entry_reconcile_line_ingredient_form(bigint,bigint,bigint,bigint,text) from public, anon, authenticated, service_role;
create function public.rpc_eaushadhi_post_entry_reconcile_line_ingredient_form(p_source_composition_line_id bigint, p_expected_line_row_version bigint, p_expected_workflow_row_version bigint, p_ingredient_form_option_id bigint, p_reason text)
returns TABLE(source_composition_line_id bigint, product_id integer, review_status text, line_row_version bigint, workflow_row_version bigint, entry_status text, old_ingredient_form_option_id bigint, old_ingredient_form_external_id text, old_ingredient_form_label text, new_ingredient_form_option_id bigint, new_ingredient_form_external_id text, new_ingredient_form_label text) language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $f$
begin
  perform public.rpc_eaushadhi_require_permission(true);
  perform set_config('eaushadhi.unlock', 'on', true);
  return query select * from regulatory.core_eaushadhi_post_entry_reconcile_line_ingredient_form(p_source_composition_line_id, p_expected_line_row_version, p_expected_workflow_row_version, p_ingredient_form_option_id, p_reason);
  perform set_config('eaushadhi.unlock', '', true);
end $f$;
revoke all on function public.rpc_eaushadhi_post_entry_reconcile_line_ingredient_form(bigint,bigint,bigint,bigint,text) from public, anon;
grant execute on function public.rpc_eaushadhi_post_entry_reconcile_line_ingredient_form(bigint,bigint,bigint,bigint,text) to authenticated, service_role;

notify pgrst, 'reload schema';