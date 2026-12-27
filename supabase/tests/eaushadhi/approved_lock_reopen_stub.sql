-- Self-contained stand-in for the objects the lock/reopen migration touches. Disposable database only.
create role anon; create role authenticated; create role service_role;
create schema regulatory; create schema test;
create table test.who(id uuid);
create table test.approvers(id uuid);
create table regulatory.eaushadhi_product_workflow(product_id int, entry_status text);
create function regulatory.eaushadhi_has_role_v1(u uuid, r text) returns boolean language sql as $$ select exists(select 1 from test.approvers where id=u) $$;
create function public.rpc_eaushadhi_require_permission(w boolean) returns uuid language sql as $$ select id from test.who $$;
create table regulatory.eaushadhi_product_review(product_id int primary key, review_status text, row_version bigint default 1, reviewed_by uuid, review_notes text,
  selected_permission_purpose_term_id bigint, selected_composition_title text, selected_diseases_conditions_text text, selected_contains_bhang boolean, selected_contains_opium boolean,
  selected_contains_other_narcotic boolean, selected_contains_schedule_e1 boolean, selected_contains_self_generated_alcohol boolean,
  selected_diseases_conditions_portal_text text, diseases_conditions_portal_review_status text);
create table regulatory.eaushadhi_product_classification_review(product_id int primary key, review_status text, row_version bigint default 1, reviewed_by uuid,
  selected_product_type_option_id bigint, selected_product_category_option_id bigint, selected_product_subtype_option_id bigint, selected_subtype_mode text);
create table regulatory.eaushadhi_line_review(source_composition_line_id bigint primary key, product_id int, review_status text, row_version bigint default 1, reviewed_by uuid,
  selected_ingredient_type_option_id bigint, selected_ingredient_form_option_id bigint, selected_part_used_option_id bigint, selected_measurement_option_id bigint, selected_reference_work_term_id bigint);
create table regulatory.eaushadhi_product_action_review(product_id int, sequence_no int, action_text text, review_status text, reviewed_by uuid);
create table regulatory.eaushadhi_qc_preparation(preparation_id uuid primary key, preparation_status text, draft_payload jsonb, verified_by uuid, row_version bigint default 1);
create table regulatory.eaushadhi_qc_report_reservation(reservation_id serial primary key, preparation_id uuid, status text);
create function regulatory.eaushadhi_review_content_v1(t text, r jsonb) returns jsonb language sql as $$
  select case t when 'eaushadhi_product_review' then jsonb_build_array(r->'selected_composition_title')
    when 'eaushadhi_line_review' then jsonb_build_array(r->'selected_part_used_option_id')
    when 'eaushadhi_product_classification_review' then jsonb_build_array(r->'selected_product_type_option_id')
    else jsonb_build_array(r->'draft_payload') end $$;
create function public.rpc_eaushadhi_reopen_product_review(p_product_id int, p_expected_row_version bigint, p_reason text) returns regulatory.eaushadhi_product_review language plpgsql security definer as $$
  declare v regulatory.eaushadhi_product_review; begin update regulatory.eaushadhi_product_review set review_status='IN_REVIEW' where product_id=p_product_id returning * into v; return v; end $$;
create function public.rpc_eaushadhi_reopen_product_classification(p_product_id int, p_expected_row_version bigint, p_reason text) returns regulatory.eaushadhi_product_classification_review language plpgsql security definer as $$
  declare v regulatory.eaushadhi_product_classification_review; begin update regulatory.eaushadhi_product_classification_review set review_status='IN_REVIEW' where product_id=p_product_id returning * into v; return v; end $$;
create function public.rpc_eaushadhi_reopen_product_actions(p_product_id int, p_expected_workflow_row_version bigint, p_reason text) returns table(product_id int, workflow_row_version bigint, action_count int, review_status text) language plpgsql security definer as $$
  begin update regulatory.eaushadhi_product_action_review a set review_status='IN_REVIEW' where a.product_id=p_product_id; return query select p_product_id, 1::bigint, 1, 'IN_REVIEW'::text; end $$;
create function public.rpc_eaushadhi_reopen_line_review(p_source_composition_line_id bigint, p_expected_row_version bigint, p_reason text) returns table(source_composition_line_id bigint, product_id int, review_status text, row_version bigint) language plpgsql security definer as $$
  begin return query update regulatory.eaushadhi_line_review l set review_status='IN_REVIEW' where l.source_composition_line_id=p_source_composition_line_id returning l.source_composition_line_id, l.product_id, l.review_status, l.row_version; end $$;
create function public.rpc_eaushadhi_qc_preparation_reopen_v1(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_reason_note text) returns jsonb language plpgsql security definer as $$
  begin update regulatory.eaushadhi_qc_preparation set preparation_status='REVIEW_REQUIRED' where preparation_id=p_preparation_id; return jsonb_build_object('ok',true); end $$;
create function public.rpc_eaushadhi_post_entry_reconcile_line_ingredient_form(p_source_composition_line_id bigint, p_expected_line_row_version bigint, p_expected_workflow_row_version bigint, p_ingredient_form_option_id bigint, p_reason text)
 returns TABLE(source_composition_line_id bigint, product_id integer, review_status text, line_row_version bigint, workflow_row_version bigint, entry_status text, old_ingredient_form_option_id bigint, old_ingredient_form_external_id text, old_ingredient_form_label text, new_ingredient_form_option_id bigint, new_ingredient_form_external_id text, new_ingredient_form_label text)
 language plpgsql security definer as $$ begin update regulatory.eaushadhi_line_review l set selected_part_used_option_id=99 where l.source_composition_line_id=p_source_composition_line_id; return; end $$;
