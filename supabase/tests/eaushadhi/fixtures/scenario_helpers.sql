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
    (test.u('editor'),'VERIFIER'), (test.u('editor2'),'VERIFIER'), (test.u('approver'),'APPROVER'), (test.u('approver2'),'APPROVER')
  on conflict do nothing;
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
  values ('APPROVED_PRODUCT_COPY','eaushadhi-evidence','approved-product-copy/'||p_id||'/c.pdf','c.pdf','application/pdf', encode(extensions.digest(convert_to('copy:'||p_id,'UTF8'),'sha256'),'hex'))
  returning id into v_a;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose) values (p_id, v_a, 'APPROVED_PRODUCT_COPY');
  return v_a;
end $f$;

-- one active EAUSHADHI portal option per domain (the live option-domain triggers reject arbitrary ids)
create or replace function test.opt(p_domain text, p_ext text default 'T1') returns bigint language plpgsql as $f$
declare v bigint;
begin
  select id into v from regulatory.portal_option where portal_code='E_AUSHADHI' and domain_code=p_domain and external_id=p_ext;
  if v is null then
    insert into regulatory.portal_option(portal_code, domain_code, external_id, label) values ('E_AUSHADHI', p_domain, p_ext, 'Opt '||p_domain||' '||p_ext) returning id into v;
  end if;
  return v;
end $f$;

-- one active controlled term per domain (the live term-domain trigger rejects arbitrary ids)
create or replace function test.dom_term(p_domain text) returns bigint language plpgsql as $f$
declare v bigint;
begin
  select id into v from regulatory.controlled_term where domain_code = p_domain and code = 'T-'||p_domain;
  if v is null then
    insert into regulatory.controlled_term(domain_code, code, label) values (p_domain, 'T-'||p_domain, 'Term '||p_domain) returning id into v;
  end if;
  return v;
end $f$;

create or replace function test.seed_dossier_complete(p_id integer, p_with_copy boolean default true) returns void language plpgsql as $f$
begin
  update regulatory.product_dossier set system_term_id=test.dom_term('SYSTEM'), medicine_class_term_id=test.dom_term('MEDICINE_CLASS'),
     dosage_form_term_id=test.dom_term('DOSAGE_FORM'), subtype_term_id=test.dom_term('PRODUCT_SUBTYPE'),
     permission_purpose_term_id=test.dom_term('PERMISSION_PURPOSE'), composition_title='T', diseases_conditions_text='D' where product_id=p_id;
  insert into regulatory.product_pharmacological_action(product_id, action_term_id) values (p_id, test.dom_term('PHARMACOLOGICAL_ACTION'));
  insert into regulatory.product_controlled_declaration(product_id, contains_bhang, contains_opium, contains_other_narcotic, contains_schedule_e1,
     contains_self_generated_alcohol, verification_status, verified_by, verified_at)
   values (p_id, false, false, false, false, false, 'VERIFIED', test.u('approver'), now());
  insert into regulatory.formulation_version(product_id, version_no, composition_title, authority_type, status, approved_by, approved_at)
   values (p_id, 1, 'T', 'CLASSICAL_ACCEPTED_REFERENCE', 'APPROVED', test.u('approver'), now());
  if p_with_copy then perform test.seed_copy(p_id); end if;
end $f$;

create or replace function test.seed_resolution(p_id integer) returns void language plpgsql as $f$
begin insert into regulatory.source_product_resolution(source_product_record_id, product_id, resolution_status) values (p_id, p_id, 'VERIFIED'); end $f$;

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
    values (p_id, p_state, case when p_prepared then 'T' end, case when p_prepared then 'D' end, case when p_prepared then test.dom_term('PERMISSION_PURPOSE') end,
            case when p_prepared then 'D' end, case when p_state = 'VERIFIED' then 'VERIFIED' else 'PENDING' end,
            now() - interval '2 hours', case when p_state = 'IN_REVIEW' then v_sfr end, now() - interval '2 hours');
  -- the live BEFORE trigger derives the portal text from the diseases text and resets its review state on every write of that text;
  -- portal-text verification is a separate later update of the portal columns only
  if p_state = 'VERIFIED' and p_prepared then
    set local session_replication_role = replica;   -- keep the seeded timestamps (the set_updated_at trigger would stamp now())
    update regulatory.eaushadhi_product_review set selected_diseases_conditions_portal_text = suggested_diseases_conditions_portal_text,
        diseases_conditions_portal_review_status = 'VERIFIED', diseases_conditions_portal_reviewed_by = test.u('approver'),
        diseases_conditions_portal_reviewed_at = now() - interval '2 hours', updated_at = now() - interval '2 hours'
      where product_id = p_id;
    set local session_replication_role = origin;
  end if;
  insert into regulatory.eaushadhi_product_classification_review(product_id, review_status, selected_product_type_option_id,
      selected_product_category_option_id, selected_subtype_mode, reviewed_at, saved_for_review_by, updated_at)
    values (p_id, p_state, case when p_prepared then test.opt('PRODUCT_TYPE') end, case when p_prepared then test.opt('PRODUCT_CATEGORY') end, case when p_prepared then 'BLANK' else 'UNRESOLVED' end,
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
  insert into regulatory.portal_option(portal_code, domain_code, external_id, label) values ('E_AUSHADHI','REFERENCE','28-'||p_kind,'Ref '||p_kind) returning id into v_o;
  if p_kind = 'VERIFIED' then
    insert into regulatory.term_portal_mapping(controlled_term_id, portal_code, portal_option_id, mapping_status, verified_by, verified_at) values (v_t,'E_AUSHADHI',v_o,'VERIFIED',test.u('approver'),now());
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
    insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, raw_ingredient_name)
      values (p_id, i, 'P'||p_id, p_id, 'AUTO_MATCHED', 'ing'||i) returning id into v_line;
    if p_seed_review then
      insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, review_status,
          selected_ingredient_type_option_id, selected_ingredient_form_option_id, selected_part_used_option_id, selected_measurement_option_id,
          selected_reference_work_term_id, reviewed_by, reviewed_at, saved_for_review_by, updated_at)
        values (v_line, p_id, p_state, case when p_options then test.opt('INGREDIENT_TYPE') end, case when p_options then test.opt('INGREDIENT_FORM') end,
                case when p_options then test.opt('PART_USED') end, case when p_options then test.opt('MEASUREMENT_UNIT') end, v_ref, case when p_state = 'VERIFIED' then test.u('approver') end, now() - interval '2 hours',
                case when p_state = 'IN_REVIEW' then test.u('editor') end, now() - interval '2 hours');
    end if;
  end loop;
end $f$;

create or replace function test.qc_payload(p_mode text default 'IN') returns jsonb language sql immutable as $f$
  select jsonb_build_object('testing_protocol_term_id', 1, 'shelf_life_months', 36, 'batches', jsonb_build_array('B1'),
    'quality_control_mode', p_mode, 'study_start_date', '2021-10-01', 'study_end_date', '2025-01-04', 'report_date', '2025-01-04',
    'date_basis', 'OPERATOR_REVIEWED_CROSS_SECTIONAL_MANUFACTURING_SPAN')
  || case when p_mode = 'OUT' then jsonb_build_object('source_report_issuer', 'Issuer Laboratory', 'portal_laboratory_candidate', 'Portal Laboratory') else '{}'::jsonb end
$f$;

-- Full trusted-byte evidence chain exactly as the live QC lane builds it: storage object -> VERIFIED QC_TEST_REPORT asset ->
-- REGISTERED/VERIFIED_BYTES reservation -> BYTES_VERIFIED event -> immutable binding with complete fact evidence.
create or replace function test.bind_qc_evidence(p_prep uuid, p_sha text, p_hash text default null) returns bigint language plpgsql as $f$
declare pr regulatory.eaushadhi_qc_preparation%rowtype; v_obj uuid; v_asset bigint; v_res uuid; v_ev bigint; v_bind bigint;
  v_path text; v_name text; v_facts jsonb;
begin
  select * into pr from regulatory.eaushadhi_qc_preparation where preparation_id = p_prep;
  v_name := 'EAUSHADHI_P'||pr.product_id||'_'||pr.source_key||'_QC_TEST_REPORT_V1.pdf';
  v_path := 'qc-reports/'||pr.product_id||'/'||v_name;
  insert into storage.objects(bucket_id, name, version, metadata) values ('eaushadhi-evidence', v_path, 'v1', jsonb_build_object('size', 1000, 'mimetype', 'application/pdf')) returning id into v_obj;
  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, generation_status, metadata_json)
    values ('QC_TEST_REPORT', 'eaushadhi-evidence', v_path, v_name, 'application/pdf', 1000, p_sha, 'VERIFIED', jsonb_build_object('verified_sha256', p_sha)) returning id into v_asset;
  insert into regulatory.eaushadhi_qc_report_reservation(preparation_id, product_id, version_no, preparation_row_version, expected_storage_path, expected_file_name, status,
      document_asset_id, storage_object_id, storage_object_version, original_upload_file_name, claimed_sha256, integrity_status, reserved_by, registered_by, registered_at,
      bytes_checked_at, bytes_checked_by, verified_sha256, verified_size_bytes)
    values (p_prep, pr.product_id, 1, pr.row_version, v_path, v_name, 'REGISTERED', v_asset, v_obj, 'v1', v_name, p_sha, 'VERIFIED_BYTES', test.u('editor'), test.u('editor'), now(),
      now(), test.u('editor'), p_sha, 1000) returning reservation_id into v_res;
  insert into regulatory.eaushadhi_qc_report_event(reservation_id, event_type, event_payload, actor)
    values (v_res, 'BYTES_VERIFIED', jsonb_build_object('computed_sha256', p_sha, 'object_version', 'v1'), test.u('editor')) returning event_id into v_ev;
  select jsonb_object_agg(f, jsonb_build_object('supported_by_report', true, 'source_reference', 'Report p.1 '||f)) into v_facts
    from unnest(array['study_start_date','study_end_date','report_date','testing_protocol','batches','shelf_life_months']) f;
  insert into regulatory.eaushadhi_qc_evidence_binding(preparation_id, preparation_row_version, verified_payload_hash, reservation_id, report_version_no, document_asset_id,
      storage_bucket, storage_path, storage_object_id, storage_object_version, verified_sha256, verified_size_bytes, bytes_checked_at, byte_event_id,
      attested_reviewed_against_report, fact_evidence, bound_by)
    values (p_prep, pr.row_version, coalesce(p_hash, pr.verified_payload_hash), v_res, 1, v_asset, 'eaushadhi-evidence', v_path, v_obj, 'v1', p_sha, 1000,
      (select bytes_checked_at from regulatory.eaushadhi_qc_report_reservation where reservation_id = v_res), v_ev, true, v_facts, test.u('editor')) returning binding_id into v_bind;
  return v_bind;
end $f$;

-- QC preparation. p_status 'PREPARING'|'REVIEW_REQUIRED'|'VERIFIED'; p_bind => trusted-byte evidence binding for VERIFIED rows;
-- p_provisional_lab => provisional lab basis (only meaningful for quality_control_mode OUT, and only with a binding, as in production)
create or replace function test.seed_qc(p_id integer, p_status text default 'PREPARING', p_payload jsonb default null,
  p_bind boolean default true, p_provisional_lab boolean default false, p_source_key text default 'S1') returns uuid language plpgsql as $f$
declare v_pl jsonb := coalesce(p_payload, test.qc_payload()); v_prep uuid; v_hash text; v_sha text := encode(extensions.digest(convert_to('report:'||p_id||':'||p_source_key,'UTF8'),'sha256'),'hex');
  v_bind bigint; v_opt bigint;
begin
  if p_status = 'VERIFIED' and p_bind then v_pl := v_pl || jsonb_build_object('report_sha256', v_sha); end if;
  v_hash := encode(extensions.digest(convert_to(v_pl::text,'UTF8'),'sha256'),'hex');
  insert into regulatory.eaushadhi_qc_preparation(product_id, source_key, draft_payload, preparation_status, verified_payload_hash, verified_by, verified_at,
      created_by, updated_by, saved_for_review_by)
    values (p_id, p_source_key, v_pl, p_status, case when p_status='VERIFIED' then v_hash end, case when p_status='VERIFIED' then test.u('approver') end,
            case when p_status='VERIFIED' then now() end, test.u('editor'), test.u('editor'),
            case when p_status='REVIEW_REQUIRED' then test.u('editor') end)
    returning preparation_id into v_prep;
  if p_status = 'VERIFIED' and p_bind then
    v_bind := test.bind_qc_evidence(v_prep, v_sha);
    if p_provisional_lab and coalesce(v_pl->>'quality_control_mode','') = 'OUT' then
      select id into v_opt from regulatory.portal_option where portal_code='E_AUSHADHI' and domain_code='QC_LABORATORY' and external_id='LAB1';
      if v_opt is null then
        insert into regulatory.portal_option(portal_code, domain_code, external_id, label) values ('E_AUSHADHI','QC_LABORATORY','LAB1','Portal Laboratory') returning id into v_opt;
      end if;
      insert into regulatory.eaushadhi_qc_lab_basis(preparation_id, preparation_row_version, binding_id, decision_action, basis_status, basis_type, issuer_name,
          portal_option_id, portal_external_id, portal_lab_label, document_reference, basis_note, attested, recorded_by)
        values (v_prep, (select row_version from regulatory.eaushadhi_qc_preparation where preparation_id = v_prep), v_bind, 'INITIAL', 'PROVISIONALLY_APPROVED',
          'CROSS_LABORATORY_TIE_UP', 'Issuer Laboratory', v_opt, 'LAB1', 'Portal Laboratory', 'DOC-REF-1', 'Provisional cross laboratory tie up note', true, test.u('editor'));
    end if;
  end if;
  return v_prep;
end $f$;

-- A faithful QC preparation run row (the live table is written by SECURITY DEFINER RPCs; tests seed its state directly)
create or replace function test.seed_qc_run(p_id integer, p_status text, p_outcome text default null) returns uuid language plpgsql as $f$
declare pr regulatory.eaushadhi_qc_preparation%rowtype; b regulatory.eaushadhi_qc_evidence_binding%rowtype; v_map bigint; v_run uuid;
begin
  select * into pr from regulatory.eaushadhi_qc_preparation where product_id = p_id order by created_at desc limit 1;
  select * into b from regulatory.eaushadhi_qc_evidence_binding where preparation_id = pr.preparation_id order by binding_id desc limit 1;
  perform test.ref_term('VERIFIED');
  select m.id into v_map from regulatory.term_portal_mapping m join regulatory.controlled_term t on t.id = m.controlled_term_id and t.code = 'REF-VERIFIED' limit 1;
  insert into regulatory.eaushadhi_qc_prep_run(product_id, preparation_id, preparation_row_version, binding_id, readiness_status, readiness_tuple, readiness_snapshot,
      provisional_lab, protocol_mapping_id, projection, projection_sha256, run_status, qualification, page_identity_evidence, before_list_evidence, save_outcome, armed_by, updated_by)
    values (p_id, pr.preparation_id, pr.row_version, b.binding_id, 'READY', repeat('a',64), '{}', false, v_map, '{}', repeat('b',64), p_status, '{}', '{}', '{}', p_outcome,
      test.u('editor'), test.u('editor')) returning run_id into v_run;
  return v_run;
end $f$;

create or replace function test.seed_worker_run(p_id integer, p_status text default 'RUNNING', p_by uuid default null, p_outcome text default null) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into regulatory.eaushadhi_worker_run(product_id, run_status, start_workflow_row_version, current_workflow_row_version, start_content_hash, started_by, last_save_outcome)
    values (p_id, p_status, 1, 1, repeat('c',64), coalesce(p_by, test.u('editor')), p_outcome) returning run_id into v;
  return v;
end $f$;

create or replace function test.seed_comp_run(p_id integer, p_status text, p_by uuid default null) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into regulatory.eaushadhi_composition_run(product_id, target_source_composition_line_id, run_status, start_stage_row_version, current_stage_row_version, workflow_row_version,
      content_hash, portal_product_ref, page_identity_evidence, before_list_evidence, planner_report, target_projection, armed_by)
    values (p_id, (select min(id) from regulatory.source_composition_line where matched_product_id = p_id), p_status, 1, 1, 1, repeat('d',64), 'PORTAL-REF', '{}', '{}', '{}', '{}',
      coalesce(p_by, test.u('editor'))) returning run_id into v;
  return v;
end $f$;

-- an uploaded object in the governed bucket (what the client uploads before it registers a document)
create or replace function test.put_object(p_path text, p_size bigint default 1000, p_version text default 'v1', p_mime text default 'application/pdf') returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into storage.objects(bucket_id, name, version, metadata) values ('eaushadhi-evidence', p_path, p_version, jsonb_build_object('size', p_size, 'mimetype', p_mime))
    on conflict (bucket_id, name) do update set version = excluded.version, metadata = excluded.metadata returning id into v;
  return v;
end $f$;

-- a CURRENT supporting document exactly as the registration RPC leaves it (claimed digest, UNVERIFIED_BYTES); p_verify runs the trusted byte check
create or replace function test.seed_support_doc(p_id integer, p_verify boolean default true, p_suffix text default 'V01') returns bigint language plpgsql as $f$
declare v_path text := 'supporting-document/'||p_id||'/S_'||p_suffix||'.pdf'; v_obj uuid; v_asset bigint; v_sha text := encode(extensions.digest(convert_to('support:'||p_id||':'||p_suffix,'UTF8'),'sha256'),'hex');
begin
  v_obj := test.put_object(v_path, 1000, 'v1');
  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, generation_status, metadata_json)
    values ('OTHER','eaushadhi-evidence', v_path, 'S_'||p_suffix||'.pdf','application/pdf', 1000, v_sha, 'SOURCE',
            jsonb_build_object('integrity_status','UNVERIFIED_BYTES','claimed_sha256',v_sha,'storage_object_id',v_obj,'storage_object_version','v1')) returning id into v_asset;
  update regulatory.product_document set is_current = false where product_id = p_id and document_purpose = 'SUPPORTING_DOCUMENT' and is_current;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose, is_current) values (p_id, v_asset, 'SUPPORTING_DOCUMENT', true);
  if p_verify then perform regulatory.eaushadhi_support_doc_record_byte_check_v1(v_asset, v_obj, 'v1', v_sha, 1000); end if;
  return v_asset;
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
  if lower(p_class) = 'proprietary' then perform test.seed_support_doc(p_id, true); end if;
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
  values (p_id, 'PORTAL_VERIFIED', encode(extensions.digest(convert_to('cp:'||p_id,'UTF8'),'sha256'),'hex'), (select count(*) from regulatory.eaushadhi_line_review where product_id=p_id),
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
-- the response document (the JSON contract) of one product, built by the same builder the RPCs use
create or replace function test.rj(p_id integer) returns jsonb language sql stable as $f$
  select regulatory.eaushadhi_readiness_json_v1(r) from regulatory.v_eaushadhi_server_readiness_v1 r where r.product_id = p_id $f$;
create or replace function test.has_blocker(p_id integer, p_code text) returns boolean language sql stable as $f$
  select exists (select 1 from regulatory.v_eaushadhi_server_readiness_v1 r, unnest(r.blockers) b
                  where r.product_id = p_id and (b = p_code or substr(b, position(':' in b) + 1) = p_code)) $f$;
grant execute on all functions in schema test to anon, authenticated, service_role;
set check_function_bodies = on;
