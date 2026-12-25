-- canonical_documents_prod_objects_20261225.sql — TEST INFRASTRUCTURE ONLY (disposable databases; never production).
-- Loaded after the native-preparation migration and before the canonical-document migration. It installs, verbatim from the
-- live catalog (read-only inspection 2026-12-25, project qhmoqtxpeasamtlxaoak), the two live functions that the reduced fixture
-- catalog omits but that the canonical-document migration patches, plus the empty legacy run table the arm function reads.
--   public.rpc_eaushadhi_qc_prep_run_arm_v1            md5(pg_get_functiondef) 18e9db0abf89fb97bd4a61bde86b291a
--   regulatory.eaushadhi_qc_prep_projection_v1          md5(pg_get_functiondef) 8766d1950b9b3a3d2362a4805ec962cc
-- The fixture asserts the md5 values so that a transcription error can never make a test pass against a function that differs
-- from production.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create table if not exists regulatory.eaushadhi_qc_run (
  run_id uuid primary key default gen_random_uuid(),
  product_id integer not null,
  run_status text not null
);

CREATE OR REPLACE FUNCTION public.rpc_eaushadhi_qc_prep_run_arm_v1(p_product_id integer, p_preparation_id uuid, p_expected_readiness_tuple text, p_provisional_lab_ack boolean, p_provisional_ack_note text, p_page_identity_evidence jsonb, p_before_list_evidence jsonb, p_derived_fact_ack boolean, p_derived_fact_ack_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'extensions', 'pg_temp'
AS $function$
declare v_actor uuid; p regulatory.eaushadhi_qc_preparation%rowtype; pj jsonb; r jsonb; v_run uuid; v_prov boolean; v_hash text; v_derived jsonb; v_qual jsonb;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  if p_product_id <> 262 then raise exception using errcode='42501', message='QC prep run V1 is restricted to Product 262'; end if;
  select * into p from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id and product_id=p_product_id for share;
  if not found then raise exception using errcode='P0002', message='QC draft not found for product'; end if;
  perform pg_advisory_xact_lock(hashtext('eaushadhi_qc_prep_run'), p_product_id);
  pj := regulatory.eaushadhi_qc_prep_projection_v1(p_preparation_id);
  if jsonb_array_length(pj->'blockers') > 0 then
    raise exception using errcode='55000', message='ARM_BLOCKED: '||(pj->>'blockers'); end if;
  r := pj->'readiness';
  if r->>'readiness_tuple' is distinct from p_expected_readiness_tuple then
    raise exception using errcode='40001', message='READINESS_CHANGED'; end if;
  v_prov := (r->>'status') = 'READY_PROVISIONAL';
  if v_prov and (p_provisional_lab_ack is distinct from true or length(btrim(coalesce(p_provisional_ack_note,''))) not between 10 and 2000) then
    raise exception using errcode='23514', message='PROVISIONAL_LAB_ACK_REQUIRED'; end if;
  -- R2.2: every derived fact (e.g. study start = earliest batch manufacturing date) needs an explicit acknowledgement
  --       that the derived value is suitable for the portal field.
  v_derived := coalesce(pj->'context'->'derived_facts','[]'::jsonb);
  if jsonb_array_length(v_derived) > 0 and (p_derived_fact_ack is distinct from true
     or length(btrim(coalesce(p_derived_fact_ack_note,''))) not between 10 and 2000) then
    raise exception using errcode='23514', message='DERIVED_FACT_ACK_REQUIRED'; end if;
  if jsonb_typeof(p_page_identity_evidence)<>'object'
     or coalesce(p_page_identity_evidence->>'actualRoute','')<>'/admin/addQCRegister'
     or coalesce(p_page_identity_evidence->>'expectedRoute','')<>'/admin/addQCRegister'
     or coalesce(p_page_identity_evidence->>'actualProductId','')<>p_product_id::text
     or coalesce(p_page_identity_evidence->>'expectedProductId','')<>p_product_id::text then
    raise exception using errcode='22023', message='PAGE_IDENTITY_INVALID'; end if;
  if jsonb_typeof(p_before_list_evidence)<>'object'
     or coalesce((p_before_list_evidence->>'settled')::boolean,false) is not true
     or coalesce((p_before_list_evidence->>'success')::boolean,false) is not true
     or coalesce((p_before_list_evidence->>'coverageComplete')::boolean,false) is not true
     or jsonb_typeof(p_before_list_evidence->'rows')<>'array' then
    raise exception using errcode='22023', message='BEFORE_LIST_EVIDENCE_REQUIRED'; end if;
  if exists(select 1 from regulatory.eaushadhi_qc_prep_run where product_id=p_product_id
            and run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS','SAVE_UNAUTHORIZED','SAVE_FOUND_UNAUTHORIZED','ROW_MISMATCH','DOCUMENT_MISMATCH'))
     or exists(select 1 from regulatory.eaushadhi_qc_run where product_id=p_product_id and run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS')) then
    raise exception using errcode='23505', message='ACTIVE_RUN_EXISTS'; end if;
  if exists(select 1 from regulatory.eaushadhi_qc_prep_run where product_id=p_product_id and run_status in ('ROW_VERIFIED_DOCUMENT_NOT_VERIFIED','FULLY_VERIFIED')) then
    raise exception using errcode='55000', message='ALREADY_ROW_VERIFIED'; end if;
  v_qual := jsonb_build_object('readiness_status', r->>'status', 'provisional', v_prov,
    'lab_basis_id', (r->'lab_basis'->>'lab_basis_id')::bigint, 'report_issuer', r->'lab_basis'->>'report_issuer',
    'portal_laboratory', r->'lab_basis'->>'portal_laboratory', 'internal_selection', r->'lab_basis'->>'internal_selection',
    'legal_lab_identity_verified', false, 'portal_eligibility_verified', false,
    'statement', case when r->'lab_basis' is null then 'No laboratory decision applies.'
      else 'Portal laboratory is an internal provisional selection. It is not the report issuer, and legal laboratory identity and portal eligibility are not verified.' end);
  v_hash := encode(extensions.digest(convert_to((pj->'fill_fields')::text,'UTF8'),'sha256'),'hex');
  insert into regulatory.eaushadhi_qc_prep_run(product_id, preparation_id, preparation_row_version, binding_id, readiness_status,
    readiness_tuple, readiness_snapshot, lab_basis_id, provisional_lab, provisional_ack_note, derived_facts, derived_fact_ack_note, qualification, protocol_mapping_id, projection,
    projection_sha256, run_status, page_identity_evidence, before_list_evidence, armed_by, updated_by)
  values (p_product_id, p.preparation_id, p.row_version, (r->>'binding_id')::bigint, r->>'status', r->>'readiness_tuple', r,
    (r->'lab_basis'->>'lab_basis_id')::bigint, v_prov, case when v_prov then btrim(p_provisional_ack_note) end,
    v_derived, case when jsonb_array_length(v_derived) > 0 then btrim(p_derived_fact_ack_note) end, v_qual,
    (pj->'protocol_mapping'->>'mapping_id')::bigint, pj - 'readiness', v_hash, 'SAVE_ARMED',
    p_page_identity_evidence, p_before_list_evidence, v_actor, v_actor)
  returning run_id into v_run;
  perform regulatory.eaushadhi_qc_prep_log_v1(v_run,'ARMED','SAVE_ARMED',jsonb_build_object('readiness_tuple',r->>'readiness_tuple',
    'readiness_status',r->>'status','binding_id',r->>'binding_id','lab_basis_id',r->'lab_basis'->>'lab_basis_id',
    'provisional_lab',v_prov,'provisional_ack_note',p_provisional_ack_note,'derived_facts',v_derived,'derived_fact_ack_note',p_derived_fact_ack_note,'projection_sha256',v_hash,'fill_fields',pj->'fill_fields'),v_actor);
  return jsonb_build_object('run_id',v_run,'run_status','SAVE_ARMED','fill_fields',pj->'fill_fields','projection_sha256',v_hash,
    'provisional_lab',v_prov,'qualification',v_qual,'portal_action','SAVE_ONLY_SUBMIT_OUT_OF_SCOPE');
end $function$
;

CREATE OR REPLACE FUNCTION regulatory.eaushadhi_qc_prep_projection_v1(p_preparation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'regulatory', 'extensions', 'pg_temp'
AS $function$
declare p regulatory.eaushadhi_qc_preparation%rowtype; r jsonb; b regulatory.eaushadhi_qc_evidence_binding%rowtype;
  t regulatory.controlled_term%rowtype; m regulatory.term_portal_mapping%rowtype; o regulatory.portal_option%rowtype;
  v_blockers text[] := '{}'; v_fill jsonb; v_term_id bigint; v_wf regulatory.eaushadhi_product_workflow%rowtype; v_comp text;
begin
  select * into p from regulatory.eaushadhi_qc_preparation where preparation_id=p_preparation_id;
  if not found then return jsonb_build_object('blockers',jsonb_build_array('PREPARATION_MISSING')); end if;
  r := regulatory.eaushadhi_qc_readiness_v1(p_preparation_id);
  if r->>'status' not in ('READY_PROVISIONAL','READY') then v_blockers := array_append(v_blockers,'READINESS_'||(r->>'status')); end if;
  select * into b from regulatory.eaushadhi_qc_evidence_binding where binding_id=(r->>'binding_id')::bigint;
  select * into v_wf from regulatory.eaushadhi_product_workflow where product_id=p.product_id;
  if not found or v_wf.entry_status <> 'PORTAL_VERIFIED' or coalesce(v_wf.portal_product_ref,'')='' then
    v_blockers := array_append(v_blockers,'PRODUCT_DETAILS_NOT_PORTAL_VERIFIED'); end if;
  select stage_status into v_comp from regulatory.eaushadhi_composition_stage where product_id=p.product_id;
  if v_comp is distinct from 'PORTAL_VERIFIED' then v_blockers := array_append(v_blockers,'COMPOSITION_NOT_PORTAL_VERIFIED'); end if;
  if coalesce(p.draft_payload->>'testing_protocol_term_id','') !~ '^[0-9]{1,18}$' then
    v_blockers := array_append(v_blockers,'PROTOCOL_TERM_MISSING');
  else
    v_term_id := (p.draft_payload->>'testing_protocol_term_id')::bigint;
    select * into t from regulatory.controlled_term where id=v_term_id and domain_code='QC_PROTOCOL' and is_active;
    if not found then v_blockers := array_append(v_blockers,'PROTOCOL_TERM_INVALID'); end if;
    select * into m from regulatory.term_portal_mapping x where x.controlled_term_id=v_term_id and x.portal_code='E_AUSHADHI'
      and (x.effective_from is null or x.effective_from <= now()) and (x.effective_to is null or x.effective_to > now())
      order by (x.mapping_status='VERIFIED') desc, x.id desc limit 1;
    if not found then v_blockers := array_append(v_blockers,'PROTOCOL_MAPPING_MISSING');
    else
      if m.mapping_status <> 'VERIFIED' then v_blockers := array_append(v_blockers,'PROTOCOL_MAPPING_NOT_VERIFIED'); end if;
      select * into o from regulatory.portal_option where id=m.portal_option_id and is_active and domain_code='QC_PROTOCOL';
      if not found then v_blockers := array_append(v_blockers,'PROTOCOL_OPTION_INACTIVE'); end if;
    end if;
    if t.code = 'OTHER' and length(btrim(coalesce(p.draft_payload->>'other_testing_protocol_text',''))) < 5 then
      v_blockers := array_append(v_blockers,'OTHER_PROTOCOL_TEXT_MISSING'); end if;
  end if;
  -- R2.1: keys and values exactly as the portal's SaveData() posts qcdetails (productId is bound by page identity, not typed).
  --   When the study type is Others the portal posts the #otherText value AS typeOfStudy (no separate key).
  -- R2.2: a study start date that the report does not state must be flagged as derived (OPERATOR_DERIVATION).
  if exists(select 1 from jsonb_array_elements(coalesce(r->'operator_asserted_facts','[]'::jsonb)) x
            where x->>'fact'='study_start_date' and coalesce(x->>'basis_category','') <> 'OPERATOR_DERIVATION') then
    v_blockers := array_append(v_blockers,'STUDY_START_NOT_FLAGGED_DERIVED'); end if;
  v_fill := jsonb_build_object(
    'typeOfStudy', case when t.code='OTHER' then btrim(p.draft_payload->>'other_testing_protocol_text') else o.external_id end,
    'startDate', p.draft_payload->>'study_start_date', 'endDate', p.draft_payload->>'study_end_date',
    'reportDate', p.draft_payload->>'report_date',
    'batchNo', (select string_agg(btrim(x->>'batch_no'), ',' order by n) from jsonb_array_elements(p.draft_payload->'batches') with ordinality e(x,n)),
    'duration', p.draft_payload->>'shelf_life_months',
    'labName', r->'lab_basis'->>'portal_laboratory',
    'qualityCntrl', case p.draft_payload->>'quality_control_mode' when 'OUT' then 'Out' when 'IN' then 'In' end);
  return jsonb_build_object('blockers', to_jsonb(v_blockers), 'readiness', r,
    'protocol_mapping', case when m.id is null then null else jsonb_build_object('mapping_id',m.id,'mapping_status',m.mapping_status,
       'portal_option_id',m.portal_option_id,'term_id',v_term_id,'term_code',t.code) end,
    'fill_fields', v_fill,
    'context', jsonb_build_object('product_id',p.product_id,'study_type_select_value',o.external_id,
       'study_type_other_text_control', case when t.code='OTHER' then '#otherText' end,'laboratory_label',r->'lab_basis'->>'portal_laboratory','portal_product_ref',v_wf.portal_product_ref,
       'report_issuer',r->'lab_basis'->>'report_issuer','provisional_lab',(r->>'status')='READY_PROVISIONAL',
       'document_asset_id',b.document_asset_id,'report_sha256',b.verified_sha256,'report_size_bytes',b.verified_size_bytes,
       'report_filename',p.draft_payload->>'report_filename','binding_id',b.binding_id,
       'portal_action','SAVE_ONLY_SUBMIT_OUT_OF_SCOPE',
       'derived_facts', coalesce((select jsonb_agg(jsonb_build_object('fact',x->>'fact','acceptance_id',(x->>'acceptance_id')::bigint,'basis_note',x->>'basis_note'))
          from jsonb_array_elements(coalesce(r->'operator_asserted_facts','[]'::jsonb)) x where x->>'basis_category'='OPERATOR_DERIVATION'),'[]'::jsonb)));
end $function$
;

do $assert$
declare v_arm text; v_proj text;
begin
  select md5(pg_get_functiondef(p.oid)) into v_arm from pg_proc p where p.proname = 'rpc_eaushadhi_qc_prep_run_arm_v1' and p.pronamespace = 'public'::regnamespace;
  select md5(pg_get_functiondef(p.oid)) into v_proj from pg_proc p where p.proname = 'eaushadhi_qc_prep_projection_v1' and p.pronamespace = 'regulatory'::regnamespace;
  if v_arm is distinct from '18e9db0abf89fb97bd4a61bde86b291a' then raise exception 'fixture transcription differs from production: arm_v1 md5 %', v_arm; end if;
  if v_proj is distinct from '8766d1950b9b3a3d2362a4805ec962cc' then raise exception 'fixture transcription differs from production: projection md5 %', v_proj; end if;
end $assert$;
