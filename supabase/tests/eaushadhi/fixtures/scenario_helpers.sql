-- Scenario builders for the acceptance suites (executed as the database owner: auth.uid() is NULL, so the four-eyes
-- triggers do not fire — exactly like live server jobs. Four-eyes behaviour is exercised in suite 04 with real logins).
create or replace function test.seed_users() returns void language plpgsql as $f$
begin
  insert into public.user_permissions_canonical(user_id, target, can_view, can_edit) values
    (test.u('viewer'),   'module:e-aushadhi-automation', true, false),
    (test.u('editor'),   'module:e-aushadhi-automation', true, true),
    (test.u('editor2'),  'module:e-aushadhi-automation', true, true),
    (test.u('approver'), 'module:e-aushadhi-automation', true, true),
    (test.u('approver2'),'module:e-aushadhi-automation', true, true)
  on conflict do nothing;
  insert into regulatory.eaushadhi_role_grant(user_id, role) values
    (test.u('editor'),'VERIFIER'), (test.u('editor2'),'VERIFIER'), (test.u('approver'),'APPROVER'), (test.u('approver2'),'APPROVER');
end $f$;

create or replace function test.seed_product(p_id integer, p_name text, p_system text default 'Ayurveda',
  p_class text default 'Classical', p_in_scope boolean default true) returns void language plpgsql as $f$
begin
  insert into public.products(id, item) values (p_id, p_name);
  insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name)
    values (p_id, p_name, 'ACTIVE', p_class, p_system);
  insert into regulatory.product_dossier(product_id, scope_decision, dossier_status)
    values (p_id, case when p_in_scope then 'IN_SCOPE' else 'HOLD' end, 'RECONCILIATION_PENDING');
end $f$;

create or replace function test.seed_copy(p_id integer) returns bigint language plpgsql as $f$
declare v_a bigint;
begin
  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, content_sha256)
  values ('APPROVED_PRODUCT_COPY','eaushadhi-evidence','approved-product-copy/'||p_id||'/c.pdf','c.pdf','application/pdf', repeat('a',64))
  returning id into v_a;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose) values (p_id, v_a, 'APPROVED_PRODUCT_COPY');
  return v_a;
end $f$;

create or replace function test.seed_dossier_complete(p_id integer, p_with_copy boolean default true) returns void language plpgsql as $f$
begin
  update regulatory.product_dossier set system_term_id=1, medicine_class_term_id=1, dosage_form_term_id=1, subtype_term_id=1,
     permission_purpose_term_id=1, composition_title='T', diseases_conditions_text='D' where product_id=p_id;
  insert into regulatory.product_pharmacological_action(product_id, action_text) values (p_id, 'A');
  insert into regulatory.product_controlled_declaration(product_id, verification_status) values (p_id, 'VERIFIED');
  insert into regulatory.formulation_version(product_id, status) values (p_id, 'APPROVED');
  if p_with_copy then perform test.seed_copy(p_id); end if;
end $f$;

create or replace function test.seed_resolution(p_id integer) returns void language plpgsql as $f$
begin insert into regulatory.source_product_resolution(product_id, resolution_status) values (p_id, 'VERIFIED'); end $f$;

-- Product Details review rows. p_state: 'PENDING' | 'IN_REVIEW' | 'VERIFIED'
create or replace function test.seed_pd(p_id integer, p_state text default 'PENDING', p_prepared boolean default true) returns void language plpgsql as $f$
declare v_sfr uuid := test.u('editor');
begin
  insert into regulatory.eaushadhi_product_workflow(product_id, review_status, verified_by, verified_at)
    values (p_id, case when p_state = 'VERIFIED' then 'VERIFIED' else 'PENDING' end,
            case when p_state = 'VERIFIED' then test.u('approver') end, case when p_state = 'VERIFIED' then now() - interval '1 hour' end);
  insert into regulatory.eaushadhi_product_review(product_id, review_status, selected_composition_title, selected_diseases_conditions_text,
      selected_permission_purpose_term_id, selected_diseases_conditions_portal_text, diseases_conditions_portal_review_status,
      reviewed_at, saved_for_review_by, updated_at)
    values (p_id, p_state, case when p_prepared then 'T' end, case when p_prepared then 'D' end, case when p_prepared then 1 end,
            case when p_prepared then 'D' end, case when p_state = 'VERIFIED' then 'VERIFIED' else 'PENDING' end,
            now() - interval '2 hours', case when p_state = 'IN_REVIEW' then v_sfr end, now() - interval '2 hours');
  insert into regulatory.eaushadhi_product_classification_review(product_id, review_status, selected_product_type_option_id,
      selected_product_category_option_id, selected_subtype_mode, reviewed_at, saved_for_review_by, updated_at)
    values (p_id, p_state, case when p_prepared then 1 end, case when p_prepared then 1 end, case when p_prepared then 'BLANK' else 'UNRESOLVED' end,
            now() - interval '2 hours', case when p_state = 'IN_REVIEW' then v_sfr end, now() - interval '2 hours');
  if p_prepared then
    insert into regulatory.eaushadhi_product_action_review(product_id, sequence_no, action_text, review_status, reviewed_at, saved_for_review_by, updated_at)
      values (p_id, 1, 'A', p_state, now() - interval '2 hours', case when p_state = 'IN_REVIEW' then v_sfr end, now() - interval '2 hours');
  end if;
end $f$;

-- Reference terminology: returns the controlled_term id; p_kind 'VERIFIED' | 'CANDIDATE' | 'NONE'
create or replace function test.ref_term(p_kind text) returns bigint language plpgsql as $f$
declare v_t bigint; v_o bigint;
begin
  select id into v_t from regulatory.controlled_term where domain_code='REFERENCE_WORK' and code='REF-'||p_kind;
  if v_t is not null then return v_t; end if;
  insert into regulatory.controlled_term(domain_code, code, label) values ('REFERENCE_WORK','REF-'||p_kind,'Ref '||p_kind) returning id into v_t;
  insert into regulatory.portal_option(portal_code, domain_code, external_id, label) values ('E_AUSHADHI','REFERENCE','28','Ref') returning id into v_o;
  if p_kind = 'VERIFIED' then
    insert into regulatory.term_portal_mapping(controlled_term_id, portal_code, portal_option_id, mapping_status) values (v_t,'E_AUSHADHI',v_o,'VERIFIED');
  elsif p_kind = 'CANDIDATE' then
    insert into regulatory.term_portal_mapping(controlled_term_id, portal_code, portal_option_id, mapping_status) values (v_t,'E_AUSHADHI',v_o,'DRAFT');
  end if;
  return v_t;
end $f$;

-- Composition: p_lines source lines; p_state 'PENDING'|'IN_REVIEW'|'VERIFIED'; p_ref 'VERIFIED'|'CANDIDATE'|'NONE'; p_seed_review false => source only
create or replace function test.seed_composition(p_id integer, p_lines integer default 3, p_state text default 'PENDING',
  p_ref text default 'VERIFIED', p_seed_review boolean default true, p_options boolean default true) returns void language plpgsql as $f$
declare v_line bigint; i integer; v_ref bigint := case when p_ref = 'NONE' then null else test.ref_term(p_ref) end;
begin
  for i in 1..p_lines loop
    insert into regulatory.source_composition_line(matched_product_id, match_status, raw_ingredient_name)
      values (p_id, 'AUTO_MATCHED', 'ing'||i) returning id into v_line;
    if p_seed_review then
      insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, review_status,
          selected_ingredient_type_option_id, selected_ingredient_form_option_id, selected_part_used_option_id, selected_measurement_option_id,
          selected_reference_work_term_id, reviewed_at, saved_for_review_by, updated_at)
        values (v_line, p_id, p_state, case when p_options then 1 end, case when p_options then 2 end, case when p_options then 3 end,
                case when p_options then 4 end, v_ref, now() - interval '2 hours',
                case when p_state = 'IN_REVIEW' then test.u('editor') end, now() - interval '2 hours');
    end if;
  end loop;
end $f$;

create or replace function test.qc_payload(p_mode text default 'IN') returns jsonb language sql immutable as $f$
  select jsonb_build_object('testing_protocol_term_id', 1, 'shelf_life_months', 36, 'batches', jsonb_build_array('B1'),
    'quality_control_mode', p_mode, 'study_start_date', '2021-10-01', 'study_end_date', '2025-01-04', 'report_date', '2025-01-04',
    'date_basis', 'OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN')
$f$;

-- QC preparation. p_status 'PREPARING'|'REVIEW_REQUIRED'|'VERIFIED'; p_bind => evidence binding (trusted bytes) for VERIFIED rows
create or replace function test.seed_qc(p_id integer, p_status text default 'PREPARING', p_payload jsonb default null,
  p_bind boolean default true, p_provisional_lab boolean default false, p_source_key text default 'S1') returns uuid language plpgsql as $f$
declare v_pl jsonb := coalesce(p_payload, test.qc_payload()); v_prep uuid; v_hash text;
begin
  v_hash := encode(extensions.digest(convert_to(v_pl::text,'UTF8'),'sha256'),'hex');
  insert into regulatory.eaushadhi_qc_preparation(product_id, source_key, draft_payload, preparation_status, verified_payload_hash, verified_by, verified_at,
      created_by, updated_by, saved_for_review_by)
    values (p_id, p_source_key, v_pl, p_status, case when p_status='VERIFIED' then v_hash end, case when p_status='VERIFIED' then test.u('approver') end,
            case when p_status='VERIFIED' then now() end, test.u('editor'), test.u('editor'),
            case when p_status='REVIEW_REQUIRED' then test.u('editor') end)
    returning preparation_id into v_prep;
  if p_status = 'VERIFIED' and p_bind then
    insert into regulatory.eaushadhi_qc_evidence_binding(preparation_id, preparation_row_version, verified_payload_hash, bound_by)
      values (v_prep, 1, v_hash, test.u('editor'));
  end if;
  if p_provisional_lab then
    insert into regulatory.eaushadhi_qc_lab_basis(preparation_id) values (v_prep);
  end if;
  return v_prep;
end $f$;

-- A product whose every stage is APPROVED and data-ready but nothing has been entered in the portal
create or replace function test.seed_ready_product(p_id integer, p_name text default null, p_class text default 'Classical',
  p_system text default 'Ayurveda') returns uuid language plpgsql as $f$
declare v_prep uuid;
begin
  perform test.seed_product(p_id, coalesce(p_name, 'Ready '||p_id), p_system, p_class);
  perform test.seed_dossier_complete(p_id);
  perform test.seed_resolution(p_id);
  perform test.seed_pd(p_id, 'VERIFIED');
  perform test.seed_composition(p_id, 2, 'VERIFIED');
  v_prep := test.seed_qc(p_id, 'VERIFIED', null, true, true);
  if lower(p_class) = 'proprietary' then
    insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, content_sha256)
      values ('OTHER','eaushadhi-evidence','supporting-document/'||p_id||'/s.pdf','s.pdf','application/pdf',repeat('b',64));
    insert into regulatory.product_document(product_id, document_asset_id, document_purpose)
      values (p_id, currval('regulatory.document_asset_id_seq'), 'SUPPORTING_DOCUMENT');
  end if;
  return v_prep;
end $f$;

-- Mark stages portal verified (owner context)
create or replace function test.mark_pd_portal_verified(p_id integer) returns void language plpgsql as $f$
begin
  update regulatory.eaushadhi_product_workflow set entry_status='PORTAL_VERIFIED', entered_at=now()-interval '30 minutes',
     portal_verified_at=now()-interval '20 minutes', portal_verified_by=test.u('approver') where product_id=p_id;
end $f$;
create or replace function test.mark_cp_portal_verified(p_id integer) returns void language plpgsql as $f$
begin
  insert into regulatory.eaushadhi_composition_stage(product_id, stage_status, content_hash, governed_line_count, portal_match_count,
     latest_evidence, portal_verified_at, portal_verified_by)
  values (p_id, 'PORTAL_VERIFIED', 'hash-'||p_id, (select count(*) from regulatory.eaushadhi_line_review where product_id=p_id),
     (select count(*) from regulatory.eaushadhi_line_review where product_id=p_id),
     '{"planner":{"duplicates":[],"conflicts":[],"missing":[],"extras":[]}}', now()-interval '20 minutes', test.u('approver'))
  on conflict (product_id) do update set stage_status='PORTAL_VERIFIED', portal_verified_at=now()-interval '20 minutes';
end $f$;
create or replace function test.mark_qc_portal_verified(p_id integer, p_prep uuid) returns void language plpgsql as $f$
begin
  insert into regulatory.eaushadhi_qc_stage(product_id, stage_status, portal_verified_at, portal_verified_by)
  values (p_id, 'PORTAL_VERIFIED', now()-interval '10 minutes', test.u('approver'))
  on conflict (product_id) do update set stage_status='PORTAL_VERIFIED';
end $f$;
grant execute on all functions in schema test to anon, authenticated, service_role;

-- Set the authenticated actor WITHOUT switching database role (owner context, auth.uid() = actor). Used to drive the
-- live four-eyes / saver-tracking triggers exactly as the live RPCs do.
create or replace function test.as_actor(p_user uuid) returns void language plpgsql as $f$
begin perform set_config('request.jwt.claim.sub', coalesce(p_user::text,''), true); end $f$;
-- Fetch one product's readiness row as jsonb (the view is created later by the candidate migration)
set check_function_bodies = off;
create or replace function test.row(p_id integer) returns jsonb language sql stable as $f$
  select to_jsonb(r) from regulatory.v_eaushadhi_server_readiness_v1 r where r.product_id = p_id $f$;
create or replace function test.has_blocker(p_id integer, p_code text) returns boolean language sql stable as $f$
  select exists (select 1 from regulatory.v_eaushadhi_server_readiness_v1 r, unnest(r.blockers) b
                  where r.product_id = p_id and (b = p_code or substr(b, position(':' in b) + 1) = p_code)) $f$;
grant execute on all functions in schema test to anon, authenticated, service_role;
set check_function_bodies = on;
