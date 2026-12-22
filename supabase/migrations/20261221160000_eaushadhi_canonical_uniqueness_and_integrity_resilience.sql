-- E-Aushadhi server closure, inherited defect corrections D1 and D2 (additive; applied migrations are untouched).
--
-- D1  Document integrity resilience. regulatory.eaushadhi_support_doc_state_v1 cast metadata_json->>'storage_object_id'
--     straight to uuid, so ONE malformed identifier raised 22P02 and disabled product readiness, inventory and summary.
--     A malformed identifier now resolves to no storage object, i.e. the existing OBJECT_MISSING state for that document
--     only (existing blocker SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED). Same function, signature, security and ACL.
--
-- D2  Canonical licensed-product uniqueness. v_eaushadhi_server_readiness_v1 joined regulatory.licensed_product_scope
--     one-to-many, so a duplicated licensed record multiplied that product's rows (inflated counts, paging drift, an
--     arbitrary classification at registration). The view now keeps exactly one row per product: identical duplicates
--     collapse; a conflicting classification or system of medicine is left NULL and raises the explicit identity blockers
--     LICENSED_CLASSIFICATION_CONFLICT / LICENSED_SYSTEM_OF_MEDICINE_CONFLICT (overall_status IDENTITY_CONFLICT, never
--     complete). The view column set and order are unchanged. The registration RPC now reads its classification and
--     identity status from this same view row. public.v_product_details and regulatory.licensed_product_scope are untouched.
--
-- Rollback: re-apply the definitions of 20261221120000_eaushadhi_server_final_projection.sql (view, state function,
-- registration RPC); no data is changed by this migration.

-- D1 ------------------------------------------------------------------------------------------------------------
create or replace function regulatory.eaushadhi_support_doc_state_v1(p_asset_id bigint) returns text
language sql stable security definer set search_path to 'regulatory','storage','pg_temp' as $f$
  select case
    when a.id is null then 'MISSING'
    when not a.is_active or a.content_sha256 is null then 'INACTIVE'
    when a.generation_status = 'FAILED' then 'BYTES_MISMATCH'
    when o.id is null or coalesce(o.is_delete_marker, false) or o.archived_at is not null then 'OBJECT_MISSING'
    when o.bucket_id is distinct from a.storage_bucket or o.name is distinct from a.storage_path
      or o.version is distinct from a.metadata_json->>'storage_object_version'
      or (o.metadata->>'size') is distinct from a.file_size_bytes::text then 'OBJECT_CHANGED'
    when a.generation_status = 'VERIFIED'
      and a.metadata_json->>'verified_sha256' = a.content_sha256
      and a.metadata_json->>'verified_size_bytes' = a.file_size_bytes::text
      and a.metadata_json->>'verified_object_version' = o.version then 'VERIFIED'
    else 'REGISTERED_UNVERIFIED' end
  from (select 1) one
  left join regulatory.document_asset a on a.id = p_asset_id
  left join storage.objects o on o.id = case when a.metadata_json->>'storage_object_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                           then (a.metadata_json->>'storage_object_id')::uuid end
$f$;

-- D2 ------------------------------------------------------------------------------------------------------------
create or replace view regulatory.v_eaushadhi_server_readiness_v1 as
with
univ as (
  select product_id from regulatory.product_dossier where scope_decision = 'IN_SCOPE'
  union
  select product_id from regulatory.licensed_product_scope
),
-- one canonical licensed record per product: identical duplicates collapse; conflicting classification or system of
-- medicine is NEVER resolved arbitrarily (the conflicting field is NULL and the product carries an explicit identity blocker)
lic as (
  select l.product_id,
         (count(distinct coalesce(lower(btrim(l.subcategory_name)), '')) > 1) as class_conflict,
         (count(distinct coalesce(lower(btrim(l.category_name)), '')) > 1) as system_conflict,
         min(l.subcategory_name) as classification, min(l.category_name) as system_of_medicine
    from regulatory.licensed_product_scope l group by l.product_id
),
base as (
  select u.product_id,
         (d.product_id is not null and d.scope_decision = 'IN_SCOPE') as in_dossier_scope,
         (l.product_id is not null) as in_licensed_scope,
         coalesce(l.class_conflict, false) as lic_class_conflict, coalesce(l.system_conflict, false) as lic_system_conflict,
         (p.id is not null) as product_exists,
         p.item as product_item, d.portal_product_name, d.dossier_status, d.row_version as dossier_row_version,
         case when l.system_conflict then null else l.system_of_medicine end as system_of_medicine,
         case when l.class_conflict then null else l.classification end as classification,
         (count(*) filter (where p.id is not null) over (partition by lower(btrim(p.item)))) as name_count
    from univ u
    left join regulatory.product_dossier d on d.product_id = u.product_id
    left join lic l on l.product_id = u.product_id
    left join public.products p on p.id = u.product_id
),
dr as (select product_id, blocking_reasons from regulatory.v_product_dossier_readiness),
srcres as (select distinct product_id from regulatory.source_product_resolution
            where resolution_status = 'VERIFIED' and product_id is not null),
scl as (select matched_product_id as product_id, count(*)::int as n from regulatory.source_composition_line
         where match_status = 'AUTO_MATCHED' and matched_product_id is not null group by 1),
wf as (select * from regulatory.eaushadhi_product_workflow),
gate as (select product_id, enabled from regulatory.eaushadhi_portal_entry_gate),
-- attachments ------------------------------------------------------------------------------------------------
doc as (
  select pd.product_id,
         bool_or(pd.document_purpose = 'APPROVED_PRODUCT_COPY') as copy_present,
         bool_or(pd.document_purpose = 'APPROVED_PRODUCT_COPY' and a.is_active and a.content_sha256 is not null) as copy_ok,
         bool_or(pd.document_purpose = 'SUPPORTING_DOCUMENT') as support_present,
         (array_agg(regulatory.eaushadhi_support_doc_state_v1(a.id) order by a.id desc)
            filter (where pd.document_purpose = 'SUPPORTING_DOCUMENT'))[1] as support_state
    from regulatory.product_document pd
    join regulatory.document_asset a on a.id = pd.document_asset_id
   where pd.is_current
   group by pd.product_id
),
-- Product Details components ---------------------------------------------------------------------------------
ar as (select product_id, count(*)::int as n, (count(*) filter (where review_status = 'VERIFIED'))::int as v,
              (count(*) filter (where review_status = 'IN_REVIEW'))::int as ir, max(updated_at) as ts
         from regulatory.eaushadhi_product_action_review group by 1),
pdc as (
  select b.product_id as pdc_pid,
    -- prepared
    (pr.product_id is not null and nullif(btrim(coalesce(pr.selected_composition_title,'')),'') is not null
       and nullif(btrim(coalesce(pr.selected_diseases_conditions_text,'')),'') is not null
       and pr.selected_permission_purpose_term_id is not null) as details_prepared,
    (cr.product_id is not null and cr.selected_product_type_option_id is not null
       and cr.selected_product_category_option_id is not null
       and ((cr.selected_subtype_mode = 'OPTION' and cr.selected_product_subtype_option_id is not null)
         or (cr.selected_subtype_mode = 'BLANK' and cr.selected_product_subtype_option_id is null))) as class_prepared,
    (coalesce(ar.n,0) > 0) as actions_prepared,
    -- approved
    (pr.review_status = 'VERIFIED' and pr.diseases_conditions_portal_review_status = 'VERIFIED'
       and nullif(btrim(coalesce(pr.selected_diseases_conditions_portal_text,'')),'') is not null) as details_verified,
    (cr.review_status = 'VERIFIED') as class_verified,
    (coalesce(ar.n,0) > 0 and ar.v = ar.n) as actions_verified,
    -- saved for review (verification by the first person, awaiting a different approver)
    (pr.review_status = 'IN_REVIEW' or pr.diseases_conditions_portal_review_status = 'IN_REVIEW') as details_in_review,
    (cr.review_status = 'IN_REVIEW') as class_in_review,
    (coalesce(ar.ir,0) > 0) as actions_in_review,
    -- governed content changed after the stage approval / portal verification anchor
    (coalesce(pr.updated_at, '-infinity') > coalesce(w.portal_verified_at, w.verified_at, 'infinity')
      or coalesce(cr.updated_at, '-infinity') > coalesce(w.portal_verified_at, w.verified_at, 'infinity')
      or coalesce(ar.ts, '-infinity') > coalesce(w.portal_verified_at, w.verified_at, 'infinity')) as changed_after_anchor,
    (pr.product_id is not null) as has_review_row
  from base b
  left join regulatory.eaushadhi_product_review pr on pr.product_id = b.product_id
  left join regulatory.eaushadhi_product_classification_review cr on cr.product_id = b.product_id
  left join ar on ar.product_id = b.product_id
  left join wf w on w.product_id = b.product_id
),
wr as (  -- worker (Product Details) runs
  select distinct on (product_id) product_id, run_id, run_status, last_save_outcome, started_at
    from regulatory.eaushadhi_worker_run order by product_id, started_at desc
),
-- Composition ------------------------------------------------------------------------------------------------
cs as (select * from regulatory.eaushadhi_composition_stage),
lt as (
  select l.product_id, l.source_composition_line_id, l.review_status, l.updated_at, l.reviewed_at,
         (l.selected_ingredient_type_option_id is not null and l.selected_ingredient_form_option_id is not null
           and l.selected_part_used_option_id is not null and l.selected_measurement_option_id is not null) as opts_ok,
         case
           when l.selected_reference_work_term_id is not null
             then regulatory.eaushadhi_ref_mapping_state_v1(l.selected_reference_work_term_id)
           when nullif(btrim(coalesce(s.raw_reference_text,'')),'') is not null then
             case when a.id is null then 'MISSING'
                  when a.mapping_status <> 'VERIFIED' then 'CANDIDATE'
                  else regulatory.eaushadhi_ref_mapping_state_v1(a.controlled_term_id) end
           else 'MISSING' end as term_state,
         c.portal_verified_at as stage_portal_verified_at
    from regulatory.eaushadhi_line_review l
    left join regulatory.source_composition_line s on s.id = l.source_composition_line_id
    left join lateral (
      select ca.id, ca.mapping_status, ca.controlled_term_id
        from regulatory.controlled_term_alias ca
       where ca.domain_code = 'REFERENCE_WORK'
         and ca.alias_key = regulatory.normalize_controlled_term_alias(s.raw_reference_text)
         and ca.mapping_status in ('DRAFT','VERIFIED')
         and (ca.effective_from is null or ca.effective_from <= now())
         and (ca.effective_to is null or ca.effective_to > now())
       order by (ca.mapping_status = 'VERIFIED') desc, ca.id desc limit 1
    ) a on nullif(btrim(coalesce(s.raw_reference_text,'')),'') is not null
    left join cs c on c.product_id = l.product_id
),
lagg as (
  select product_id, count(*)::int as n,
         (count(*) filter (where review_status = 'VERIFIED'))::int as v,
         (count(*) filter (where review_status = 'IN_REVIEW'))::int as ir,
         (count(*) filter (where opts_ok and term_state = 'VERIFIED'))::int as complete_n,
         (count(*) filter (where not opts_ok))::int as opts_missing,
         (count(*) filter (where term_state = 'VERIFIED'))::int as tv,
         (count(*) filter (where term_state = 'CANDIDATE'))::int as tc,
         (count(*) filter (where term_state = 'MISSING'))::int as tm,
         (count(*) filter (where review_status = 'VERIFIED'
              and updated_at > coalesce(stage_portal_verified_at, reviewed_at, 'infinity')))::int as changed_n
    from lt group by 1
),
cr_run as (
  select distinct on (product_id) product_id, run_id, run_status, armed_at
    from regulatory.eaushadhi_composition_run order by product_id, armed_at desc
),
cr_active as (
  select product_id, run_id from regulatory.eaushadhi_composition_run
   where run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS')
),
-- QC Register ------------------------------------------------------------------------------------------------
qcp as (
  select q.product_id, q.preparation_id, q.preparation_status, q.row_version, q.verified_payload_hash,
         q.draft_payload, q.updated_at,
         regulatory.eaushadhi_try_date_v1(q.draft_payload->>'study_start_date') as d_start,
         regulatory.eaushadhi_try_date_v1(q.draft_payload->>'study_end_date') as d_end,
         regulatory.eaushadhi_try_date_v1(q.draft_payload->>'report_date') as d_report,
         coalesce(nullif(btrim(q.draft_payload->>'date_basis'),''), '') as date_basis,
         coalesce(q.draft_payload->>'quality_control_mode','') as qc_mode,
         (q.draft_payload ? 'testing_protocol_term_id' and nullif(q.draft_payload->>'testing_protocol_term_id','') is not null
            and q.draft_payload ? 'shelf_life_months' and nullif(q.draft_payload->>'shelf_life_months','') is not null
            and jsonb_typeof(q.draft_payload->'batches') = 'array' and jsonb_array_length(q.draft_payload->'batches') > 0) as fields_ok,
         exists (select 1 from regulatory.eaushadhi_qc_lab_basis lb
                  where lb.preparation_id = q.preparation_id and lb.basis_status = 'PROVISIONALLY_APPROVED') as lab_basis_present,
         (select bd.binding_id from regulatory.eaushadhi_qc_evidence_binding bd
           where bd.preparation_id = q.preparation_id and q.verified_payload_hash is not null
             and bd.verified_payload_hash = q.verified_payload_hash
           order by bd.binding_id desc limit 1) as binding_id,
         (q.verified_payload_hash is not null
            and encode(extensions.digest(convert_to(q.draft_payload::text,'UTF8'),'sha256'),'hex') <> q.verified_payload_hash) as payload_drift
    from regulatory.eaushadhi_qc_preparation q
),
qcp2 as (
  select p.*,
         (d_start is not null and d_end is not null and d_report is not null
            and d_start <= d_end and d_end <= d_report and d_report <= current_date) as dates_ok,
         (date_basis <> '' and upper(date_basis) !~ 'ANALYSIS') as basis_ok,
         case when preparation_status = 'VERIFIED' and binding_id is not null and not payload_drift
              then regulatory.eaushadhi_qc_readiness_v1(preparation_id)->>'status' end as readiness_status
    from qcp p
),
qagg as (
  select product_id, count(*)::int as n,
         (count(*) filter (where preparation_status = 'VERIFIED'))::int as v,
         (count(*) filter (where preparation_status = 'REVIEW_REQUIRED'))::int as ir,
         (count(*) filter (where fields_ok and dates_ok and basis_ok and (qc_mode <> 'OUT' or lab_basis_present)))::int as complete_n,
         (count(*) filter (where not dates_ok))::int as dates_bad,
         (count(*) filter (where not basis_ok))::int as basis_bad,
         (count(*) filter (where qc_mode = 'OUT' and not lab_basis_present))::int as out_lab_missing,
         (count(*) filter (where preparation_status = 'VERIFIED' and binding_id is null))::int as unbound,
         (count(*) filter (where payload_drift))::int as drift,
         (count(*) filter (where readiness_status in ('READY','READY_PROVISIONAL')))::int as ready_n,
         (count(*) filter (where readiness_status = 'READY_PROVISIONAL'))::int as provisional_n,
         (array_agg(readiness_status order by readiness_status) filter (where readiness_status is not null))[1] as readiness_status,
         max(verified_payload_hash) as hash,
         max(row_version)::bigint as max_row_version
    from qcp2 group by 1
),
qs as (select * from regulatory.eaushadhi_qc_stage),
qr as (
  select distinct on (product_id) product_id, run_id, run_status, save_outcome, armed_at
    from regulatory.eaushadhi_qc_prep_run order by product_id, armed_at desc
),
qr_active as (
  select product_id, run_id from regulatory.eaushadhi_qc_prep_run
   where run_status in ('SAVE_ARMED','SAVE_CONFIRMED','SAVE_AMBIGUOUS','SAVE_UNAUTHORIZED','SAVE_FOUND_UNAUTHORIZED','ROW_MISMATCH','DOCUMENT_MISMATCH')
),
qr_full as (select distinct product_id from regulatory.eaushadhi_qc_prep_run where run_status = 'FULLY_VERIFIED'),
-- stage assembly -----------------------------------------------------------------------------------------------
s as (
  select b.*,
    coalesce(dr.blocking_reasons, '{}'::text[]) as dossier_reasons,
    (srcres.product_id is not null) as has_resolution, coalesce(scl.n,0) as src_lines,
    w.review_status as wf_review, w.entry_status as wf_entry, w.row_version as wf_rv, w.verified_at as wf_verified_at,
    w.portal_verified_at as wf_portal_verified_at, coalesce(g.enabled, false) as gate_enabled,
    coalesce(doc.copy_present,false) as copy_present, coalesce(doc.copy_ok,false) as copy_ok,
    coalesce(doc.support_present,false) as support_present, (doc.support_state = 'VERIFIED') is true as support_ok,
    coalesce(doc.support_state, 'MISSING') as support_state,
    (lower(btrim(coalesce(b.classification,''))) = 'proprietary') as is_proprietary,
    pdc.details_prepared, pdc.class_prepared, pdc.actions_prepared, pdc.details_verified, pdc.class_verified,
    pdc.actions_verified, pdc.details_in_review, pdc.class_in_review, pdc.actions_in_review, pdc.changed_after_anchor,
    pdc.has_review_row,
    wr.run_id as wr_run_id, wr.run_status as wr_status, wr.last_save_outcome as wr_last_outcome,
    coalesce(lagg.n,0) as l_n, coalesce(lagg.v,0) as l_v, coalesce(lagg.ir,0) as l_ir, coalesce(lagg.complete_n,0) as l_complete,
    coalesce(lagg.opts_missing,0) as l_opts_missing, coalesce(lagg.tv,0) as l_tv, coalesce(lagg.tc,0) as l_tc,
    coalesce(lagg.tm,0) as l_tm, coalesce(lagg.changed_n,0) as l_changed,
    cs.stage_status as cs_status, cs.row_version as cs_rv, cs.content_hash as cs_hash, cs.portal_verified_at as cs_pv_at,
    cs.governed_line_count as cs_governed, cs.portal_match_count as cs_matched,
    coalesce(jsonb_array_length(case when jsonb_typeof(cs.latest_evidence->'planner'->'duplicates') = 'array'
                                     then cs.latest_evidence->'planner'->'duplicates' end), 0) as cs_dupes,
    coalesce(jsonb_array_length(case when jsonb_typeof(cs.latest_evidence->'planner'->'conflicts') = 'array'
                                     then cs.latest_evidence->'planner'->'conflicts' end), 0) as cs_conflicts,
    cr_run.run_id as cr_last_run_id, cr_run.run_status as cr_last_status, cr_active.run_id as cr_active_run_id,
    coalesce(qagg.n,0) as q_n, coalesce(qagg.v,0) as q_v, coalesce(qagg.ir,0) as q_ir, coalesce(qagg.complete_n,0) as q_complete,
    coalesce(qagg.dates_bad,0) as q_dates_bad, coalesce(qagg.basis_bad,0) as q_basis_bad,
    coalesce(qagg.out_lab_missing,0) as q_out_lab_missing, coalesce(qagg.unbound,0) as q_unbound,
    coalesce(qagg.drift,0) as q_drift, coalesce(qagg.ready_n,0) as q_ready, coalesce(qagg.provisional_n,0) as q_provisional,
    qagg.readiness_status as q_readiness_status, qagg.hash as q_hash, qagg.max_row_version as q_rv,
    qs.stage_status as qs_status, qs.row_version as qs_rv, qs.portal_verified_at as qs_pv_at,
    qr.run_id as qr_last_run_id, qr.run_status as qr_last_status, qr.save_outcome as qr_last_save_outcome,
    qr_active.run_id as qr_active_run_id, (qr_full.product_id is not null) as qr_fully_verified
  from base b
  left join dr on dr.product_id = b.product_id
  left join srcres on srcres.product_id = b.product_id
  left join scl on scl.product_id = b.product_id
  left join wf w on w.product_id = b.product_id
  left join gate g on g.product_id = b.product_id
  left join doc on doc.product_id = b.product_id
  left join pdc on pdc.pdc_pid = b.product_id
  left join wr on wr.product_id = b.product_id
  left join lagg on lagg.product_id = b.product_id
  left join cs on cs.product_id = b.product_id
  left join cr_run on cr_run.product_id = b.product_id
  left join cr_active on cr_active.product_id = b.product_id
  left join qagg on qagg.product_id = b.product_id
  left join qs on qs.product_id = b.product_id
  left join qr on qr.product_id = b.product_id
  left join qr_active on qr_active.product_id = b.product_id
  left join qr_full on qr_full.product_id = b.product_id
),
x as (
  select s.*,
    ((case when details_prepared then 1 else 0 end) + (case when class_prepared then 1 else 0 end) + (case when actions_prepared then 1 else 0 end)) as pd_complete,
    ((case when details_verified then 1 else 0 end) + (case when class_verified then 1 else 0 end) + (case when actions_verified then 1 else 0 end)) as pd_verified,
    ((case when details_in_review then 1 else 0 end) + (case when class_in_review then 1 else 0 end) + (case when actions_in_review then 1 else 0 end)) as pd_in_review,
    (not exists (select 1 from unnest(s.dossier_reasons) r where r <> 'APPROVED_PRODUCT_COPY_MISSING')) as pd_dossier_ok,
    (coalesce(s.cs_status,'') = 'PORTAL_VERIFIED') as cp_pv,
    (coalesce(s.qs_status,'') = 'PORTAL_VERIFIED' or s.qr_fully_verified) as qc_pv,
    (coalesce(s.wf_entry,'') in ('PORTAL_VERIFIED','SUBMITTED')) as pd_pv,
    (s.product_exists and s.in_dossier_scope and s.in_licensed_scope and s.name_count <= 1
       and not s.lic_class_conflict and not s.lic_system_conflict) as id_ok,
    (case when s.copy_ok then 1 else 0 end + case when s.is_proprietary and s.support_ok then 1 else 0 end) as att_complete,
    (case when s.is_proprietary then 2 else 1 end) as att_required,
    greatest(s.src_lines, s.l_n) as cp_required
  from s
),
y as (
  select x.*,
    (pd_complete = 3 and pd_dossier_ok) as pd_prepared,
    (l_n > 0 and l_complete = l_n and src_lines <= l_n) as cp_prepared,
    (q_n > 0 and q_complete = q_n) as qc_prepared,
    (coalesce(wf_review,'') = 'VERIFIED' and (not (details_verified and class_verified and actions_verified) or changed_after_anchor)) as pd_stale,
    (cp_pv and l_changed > 0) as cp_changed_after_pv,
    ((not cp_pv) and l_v > 0 and l_changed > 0) as cp_stale_pre_pv,
    (q_drift > 0) as qc_stale,
    case when l_n = 0 then 'NO_SOURCE' when l_tm > 0 then 'MISSING_MAPPING' when l_tc > 0 then 'CANDIDATE_ONLY' else 'VERIFIED' end as terminology_status
  from x
),
y2 as (
  select y.*,
    case when pd_prepared then 'PREPARED' when not has_resolution and not has_review_row then 'NO_SOURCE'
         when not has_review_row then 'NOT_STARTED' else 'IN_PREPARATION' end as pd_prep,
    case when l_n = 0 and src_lines = 0 then 'NO_SOURCE' when l_n = 0 then 'NOT_STARTED'
         when cp_prepared then 'PREPARED' else 'IN_PREPARATION' end as cp_prep,
    case when q_n = 0 then 'NO_SOURCE' when qc_prepared then 'PREPARED' else 'IN_PREPARATION' end as qc_prep,
    case when pd_stale then 'STALE'
         when pd_verified = 3 and coalesce(wf_review,'') = 'VERIFIED' then 'APPROVED'
         when pd_in_review > 0 or pd_verified = 3 then 'PENDING_APPROVAL'
         when pd_verified > 0 then 'PARTIALLY_APPROVED' else 'NOT_VERIFIED' end as pd_approval,
    case when (cp_changed_after_pv or cp_stale_pre_pv) then 'STALE'
         when l_n > 0 and l_v = l_n then 'APPROVED' when l_ir > 0 then 'PENDING_APPROVAL'
         when l_v > 0 then 'PARTIALLY_APPROVED' else 'NOT_VERIFIED' end as cp_approval,
    case when qc_stale then 'STALE'
         when q_n > 0 and q_v = q_n then 'APPROVED' when q_ir > 0 then 'PENDING_APPROVAL'
         when q_v > 0 then 'PARTIALLY_APPROVED' else 'NOT_VERIFIED' end as qc_approval,
    coalesce(wf_entry, 'NOT_STARTED') as pd_portal_status,
    coalesce(cs_status, 'NOT_STARTED') as cp_portal_status,
    case when qc_pv then 'PORTAL_VERIFIED'
         when qr_last_status = 'ROW_VERIFIED_DOCUMENT_NOT_VERIFIED' then 'ROW_VERIFIED_DOCUMENT_PENDING'
         when qr_last_status = 'SAVE_CONFIRMED' then 'SAVE_CONFIRMED_PENDING_VERIFICATION'
         when qr_last_status = 'SAVE_ARMED' then 'IN_PROGRESS'
         when qr_last_status is not null then qr_last_status
         else coalesce(qs_status, 'NOT_STARTED') end as qc_portal_status
  from y
),
z as (
  select y2.*,
    array(select 'IDENTITY:' || c from unnest(array[
        case when not product_exists then 'PRODUCT_RECORD_MISSING' end,
        case when not in_dossier_scope then 'NOT_IN_DOSSIER_SCOPE' end,
        case when not in_licensed_scope then 'NOT_LICENSED_CLASSIFICATION' end,
        case when name_count > 1 then 'AMBIGUOUS_PRODUCT_NAME' end,
        case when lic_class_conflict then 'LICENSED_CLASSIFICATION_CONFLICT' end,
        case when lic_system_conflict then 'LICENSED_SYSTEM_OF_MEDICINE_CONFLICT' end]) c where c is not null) as id_blockers,
    array(select c from unnest(array[
        case when not copy_present then 'MISSING_DATA:APPROVED_PRODUCT_COPY_MISSING' end,
        case when copy_present and not copy_ok then 'MISSING_DATA:ATTACHMENT_INTEGRITY_UNVERIFIED' end,
        case when is_proprietary and not support_present then 'MISSING_DATA:SHELF_LIFE_SUPPORT_DOCUMENT_MISSING' end,
        case when is_proprietary and support_present and support_state = 'INACTIVE' then 'MISSING_DATA:ATTACHMENT_INTEGRITY_UNVERIFIED' end,
        case when is_proprietary and support_present and support_state = 'REGISTERED_UNVERIFIED' then 'PENDING_VERIFICATION:SHELF_LIFE_SUPPORT_DOCUMENT_BYTES_UNVERIFIED' end,
        case when is_proprietary and support_present and support_state in ('BYTES_MISMATCH','OBJECT_MISSING','OBJECT_CHANGED')
             then 'MISSING_DATA:SHELF_LIFE_SUPPORT_DOCUMENT_INTEGRITY_FAILED' end]) c
        where c is not null group by c) as att_blockers,
    array(select b from (
        select 'MISSING_DATA:' || r as b from unnest(dossier_reasons) r where r <> 'APPROVED_PRODUCT_COPY_MISSING'
        union all select 'MISSING_DATA:SOURCE_RESOLUTION_MISSING' where not has_resolution and not has_review_row
        union all select 'MISSING_DATA:DETAILS_REVIEW_INCOMPLETE' where not details_prepared
        union all select 'MISSING_DATA:CLASSIFICATION_REVIEW_INCOMPLETE' where not class_prepared
        union all select 'MISSING_DATA:ACTIONS_MISSING' where not actions_prepared
        union all select 'PENDING_VERIFICATION:PRODUCT_DETAILS_AWAITING_REVIEW' where pd_prepared and pd_approval in ('NOT_VERIFIED','PARTIALLY_APPROVED')
        union all select 'PENDING_APPROVAL:PRODUCT_DETAILS_AWAITING_APPROVER' where pd_prepared and pd_approval = 'PENDING_APPROVAL'
        union all select 'STALE:PRODUCT_DETAILS_APPROVAL_STALE' where pd_approval = 'STALE'
        union all select 'EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED' where wr_status = 'RUNNING' and upper(coalesce(wr_last_outcome,'')) = 'AMBIGUOUS'
        union all select 'IN_FLIGHT:ACTIVE_RUN' where wr_status in ('RUNNING','ENTERED') and upper(coalesce(wr_last_outcome,'')) <> 'AMBIGUOUS'
        union all select 'EXECUTION:FINAL_SUBMIT_NOT_AUTHORIZED' where wf_entry = 'SUBMITTED'
      ) q group by b) as pd_blockers,
    array(select b from (
        select 'MISSING_DATA:COMPOSITION_SOURCE_MISSING' as b where l_n = 0 and src_lines = 0
        union all select 'MISSING_DATA:COMPOSITION_REVIEW_NOT_SEEDED' where l_n = 0 and src_lines > 0
        union all select 'MISSING_DATA:COMPOSITION_LINES_NOT_SEEDED' where l_n > 0 and src_lines > l_n
        union all select 'MISSING_DATA:COMPOSITION_LINE_OPTIONS_INCOMPLETE' where l_opts_missing > 0
        union all select 'MISSING_DATA:TERMINOLOGY_MAPPING_MISSING' where l_n > 0 and l_tm > 0
        union all select 'PENDING_VERIFICATION:TERMINOLOGY_MAPPING_CANDIDATE_ONLY' where l_n > 0 and l_tc > 0
        union all select 'PENDING_VERIFICATION:COMPOSITION_AWAITING_REVIEW' where cp_prepared and cp_approval in ('NOT_VERIFIED','PARTIALLY_APPROVED')
        union all select 'PENDING_APPROVAL:COMPOSITION_AWAITING_APPROVER' where cp_prepared and cp_approval = 'PENDING_APPROVAL'
        union all select 'STALE:COMPOSITION_APPROVAL_STALE' where cp_stale_pre_pv
        union all select 'STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION' where cp_changed_after_pv
        union all select 'EXECUTION:DUPLICATE_PORTAL_ROW' where cs_dupes > 0
        union all select 'EXECUTION:PORTAL_ROW_CONFLICT' where cs_conflicts > 0
        union all select 'EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED' where cr_last_status = 'SAVE_AMBIGUOUS'
        union all select 'IN_FLIGHT:ACTIVE_RUN' where cr_active_run_id is not null and cr_last_status <> 'SAVE_AMBIGUOUS'
      ) q group by b) as cp_blockers,
    array(select b from (
        select 'MISSING_DATA:QC_PREPARATION_MISSING' as b where q_n = 0
        union all select 'MISSING_DATA:QC_DATES_INVALID_OR_MISSING' where q_dates_bad > 0
        union all select 'MISSING_DATA:QC_DATE_BASIS_MISSING_OR_NOT_ALLOWED' where q_basis_bad > 0
        union all select 'MISSING_DATA:QC_OUT_LAB_EVIDENCE_MISSING' where q_out_lab_missing > 0
        union all select 'MISSING_DATA:QC_FIELDS_INCOMPLETE' where q_n > 0 and q_complete < q_n and q_dates_bad = 0 and q_basis_bad = 0 and q_out_lab_missing = 0
        union all select 'MISSING_DATA:QC_REPORT_EVIDENCE_NOT_BOUND' where q_unbound > 0
        union all select 'STALE:QC_PAYLOAD_CHANGED_AFTER_VERIFICATION' where q_drift > 0
        union all select 'PENDING_VERIFICATION:QC_AWAITING_REVIEW' where qc_prepared and qc_approval in ('NOT_VERIFIED','PARTIALLY_APPROVED')
        union all select 'PENDING_APPROVAL:QC_AWAITING_APPROVER' where qc_prepared and qc_approval = 'PENDING_APPROVAL'
        union all select 'PENDING_VERIFICATION:QC_READINESS_NOT_MET' where qc_prepared and qc_approval = 'APPROVED' and q_ready < q_n and q_unbound = 0
        -- a recorded AMBIGUOUS Save outcome stays unresolved until a portal-verified QC stage exists, whatever status the run carries
        union all select 'EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED' where qr_last_status = 'SAVE_AMBIGUOUS'
            or (upper(coalesce(qr_last_save_outcome,'')) = 'AMBIGUOUS' and qr_last_status <> 'FULLY_VERIFIED' and not qc_pv)
        union all select 'EXECUTION:' || qr_last_status where qr_last_status in ('SAVE_UNAUTHORIZED','SAVE_FOUND_UNAUTHORIZED','ROW_MISMATCH','DOCUMENT_MISMATCH')
        union all select 'IN_FLIGHT:ACTIVE_RUN' where qr_last_status = 'SAVE_ARMED'
        union all select 'IN_FLIGHT:QC_PORTAL_VERIFICATION_PENDING' where (not qc_pv) and qr_last_status in ('SAVE_CONFIRMED','ROW_VERIFIED_DOCUMENT_NOT_VERIFIED')
            and upper(coalesce(qr_last_save_outcome,'')) <> 'AMBIGUOUS'
      ) q group by b) as qc_blockers
  from y2
),
w0 as (
  select z.*,
    array(select b from (select unnest(id_blockers || att_blockers || pd_blockers || cp_blockers || qc_blockers) as b) q group by b order by b) as all_blockers,
    (id_ok and att_complete = att_required and pd_pv and cp_pv and qc_pv
       and pd_approval = 'APPROVED' and cp_approval = 'APPROVED' and qc_approval = 'APPROVED') as complete_base
  from z
),
w as (
  select w0.*,
    (w0.complete_base and cardinality(w0.all_blockers) = 0) as is_complete   -- never bypasses approval, evidence integrity or source consistency
  from w0
)
select
  w.product_id,
  coalesce(nullif(btrim(w.product_item),''), 'product ' || w.product_id::text) as canonical_product_name,
  w.portal_product_name, w.system_of_medicine, w.classification, w.dossier_status, w.dossier_row_version,
  w.in_dossier_scope, w.in_licensed_scope, w.product_exists, w.name_count, w.id_ok,
  w.has_resolution, w.src_lines,
  w.att_required, w.att_complete, w.copy_present, w.copy_ok, w.support_present, w.support_ok, w.support_state, w.is_proprietary,
  w.terminology_status, w.l_n as line_count, w.l_tv as terminology_verified_lines, w.l_tc as terminology_candidate_lines,
  w.l_tm as terminology_missing_lines,
  w.wf_review, w.wf_entry, w.wf_rv, w.gate_enabled,
  -- Product Details
  w.pd_prep, (case when w.pd_prepared then 'VALID' else 'INVALID' end) as pd_validation, w.pd_approval,
  (w.pd_prepared and w.pd_approval = 'APPROVED' and w.id_ok and w.copy_ok and (not w.pd_pv) and w.pd_portal_status = 'NOT_STARTED') as pd_portal_ready,
  w.pd_portal_status, 3 as pd_required, w.pd_complete, w.pd_verified, w.pd_in_review, w.pd_blockers,
  case when w.wr_status in ('RUNNING','ENTERED') then w.wr_run_id end as pd_active_run_id,
  coalesce(w.wr_last_outcome, w.wr_status) as pd_last_outcome, w.wf_portal_verified_at as pd_portal_verified_at,
  case when w.wr_run_id is not null then 'worker_run:' || w.wr_run_id::text end as pd_evidence_reference,
  w.wf_rv as pd_row_version, w.pd_pv,
  -- Composition
  w.cp_prep, (case when w.cp_prepared then 'VALID' else 'INVALID' end) as cp_validation, w.cp_approval,
  (w.cp_prepared and w.cp_approval = 'APPROVED' and w.id_ok and (not w.cp_pv) and w.cr_active_run_id is null
     and w.cs_dupes = 0 and w.cs_conflicts = 0 and coalesce(w.cr_last_status,'') <> 'SAVE_AMBIGUOUS') as cp_portal_ready,
  w.cp_portal_status, w.cp_required, w.l_complete as cp_complete, w.l_v as cp_verified, w.l_ir as cp_in_review, w.cp_blockers,
  w.cr_active_run_id as cp_active_run_id, w.cr_last_status as cp_last_outcome, w.cs_pv_at as cp_portal_verified_at,
  case when w.cr_last_run_id is not null then 'composition_run:' || w.cr_last_run_id::text
       when w.cs_status is not null then 'composition_stage:' || w.product_id::text end as cp_evidence_reference,
  w.cs_rv as cp_row_version, w.cs_hash as cp_content_hash, w.cp_pv, w.cs_governed as cp_governed_line_count, w.cs_matched as cp_portal_match_count,
  -- QC Register
  w.qc_prep, (case when w.qc_prepared and w.q_unbound = 0 and w.q_drift = 0 then 'VALID' else 'INVALID' end) as qc_validation, w.qc_approval,
  (w.qc_prepared and w.qc_approval = 'APPROVED' and w.id_ok and w.q_unbound = 0 and w.q_drift = 0 and w.q_ready = w.q_n
     and (not w.qc_pv) and w.qr_active_run_id is null and coalesce(w.qr_last_status,'') <> 'SAVE_AMBIGUOUS'
     and not (upper(coalesce(w.qr_last_save_outcome,'')) = 'AMBIGUOUS' and w.qr_last_status <> 'FULLY_VERIFIED')) as qc_portal_ready,
  w.qc_portal_status, greatest(w.q_n, 1) as qc_required, w.q_complete as qc_complete, w.q_v as qc_verified, w.q_ir as qc_in_review, w.qc_blockers,
  w.qr_active_run_id as qc_active_run_id, coalesce(w.qr_last_save_outcome, w.qr_last_status) as qc_last_outcome, w.qs_pv_at as qc_portal_verified_at,
  case when w.qr_last_run_id is not null then 'qc_prep_run:' || w.qr_last_run_id::text end as qc_evidence_reference,
  w.q_rv as qc_row_version, w.q_hash as qc_content_hash, w.qc_pv, (w.q_provisional > 0) as qc_provisional_lab, w.q_readiness_status as qc_readiness_status,
  -- product level
  w.all_blockers as blockers, w.id_blockers, w.att_blockers, w.is_complete,
  case
    when not w.id_ok then 'IDENTITY_CONFLICT'
    when w.is_complete then 'COMPLETE'
    when exists (select 1 from unnest(w.all_blockers) b where b like 'EXECUTION:%' or b = 'STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION') then 'EXECUTION_BLOCKED'
    when exists (select 1 from unnest(w.all_blockers) b where b like 'MISSING_DATA:%') then 'MISSING_DATA'
    when exists (select 1 from unnest(w.all_blockers) b where b like 'PENDING_VERIFICATION:%' or b like 'STALE:%') then 'PENDING_VERIFICATION'
    when exists (select 1 from unnest(w.all_blockers) b where b like 'PENDING_APPROVAL:%') then 'PENDING_APPROVAL'
    else 'PORTAL_ENTRY_PENDING' end as overall_status,
  (case when w.pd_prep = 'PREPARED' and w.cp_prep = 'PREPARED' and w.qc_prep = 'PREPARED' and w.id_ok
          and w.att_complete = w.att_required and w.terminology_status = 'VERIFIED' then 'COMPLETE'
        when w.pd_prep = 'NO_SOURCE' and w.cp_prep = 'NO_SOURCE' and w.qc_prep = 'NO_SOURCE' and w.att_complete = 0 then 'NO_SOURCE'
        else 'PARTIAL' end) as source_status,
  (case when w.pd_verified + w.pd_in_review = 3 and w.cp_required > 0 and w.l_v + w.l_ir = w.cp_required
          and w.q_n > 0 and w.q_v + w.q_ir = w.q_n then 'COMPLETE'
        when w.pd_verified + w.pd_in_review + w.l_v + w.l_ir + w.q_v + w.q_ir = 0 then 'NOT_STARTED'
        else 'PARTIAL' end) as verification_status,
  (case when 'STALE' in (w.pd_approval, w.cp_approval, w.qc_approval) then 'STALE'
        when w.pd_approval = 'APPROVED' and w.cp_approval = 'APPROVED' and w.qc_approval = 'APPROVED' then 'COMPLETE'
        when w.pd_approval = 'NOT_VERIFIED' and w.cp_approval = 'NOT_VERIFIED' and w.qc_approval = 'NOT_VERIFIED' then 'NOT_STARTED'
        else 'PARTIAL' end) as approval_status,
  (w.id_ok and w.att_complete = w.att_required and (not w.is_complete)
     and w.pd_prepared and w.cp_prepared and w.qc_prepared
     and w.pd_approval = 'APPROVED' and w.cp_approval = 'APPROVED' and w.qc_approval = 'APPROVED'
     and cardinality(w.all_blockers) = 0) as portal_ready,   -- product-level readiness: no blocker of any category remains
  case
    when not w.id_ok then 'RESOLVE_PRODUCT_IDENTITY'
    when w.is_complete then 'NONE'
    when exists (select 1 from unnest(w.all_blockers) b where b like 'EXECUTION:%' or b = 'STALE:SOURCE_CHANGED_AFTER_PORTAL_VERIFICATION') then 'RECONCILE_PORTAL_OUTCOME'
    when w.pd_prep <> 'PREPARED' or w.cp_prep <> 'PREPARED' or w.qc_prep <> 'PREPARED' then 'PREPARE_SOURCE_DATA'
    when w.att_complete < w.att_required and w.copy_ok and w.support_state = 'REGISTERED_UNVERIFIED' then 'VERIFY_DOCUMENT_INTEGRITY'
    when w.att_complete < w.att_required then 'REGISTER_REQUIRED_DOCUMENT'
    when w.terminology_status in ('MISSING_MAPPING','CANDIDATE_ONLY') then 'VERIFY_TERMINOLOGY_MAPPING'
    when 'STALE' in (w.pd_approval, w.cp_approval, w.qc_approval) then 'REVERIFY_CHANGED_CONTENT'
    when 'NOT_VERIFIED' in (w.pd_approval, w.cp_approval, w.qc_approval) or 'PARTIALLY_APPROVED' in (w.pd_approval, w.cp_approval, w.qc_approval) then 'SAVE_FOR_REVIEW'
    when 'PENDING_APPROVAL' in (w.pd_approval, w.cp_approval, w.qc_approval) then 'APPROVE_BY_DIFFERENT_APPROVER'
    when not w.pd_pv then (case when w.pd_portal_status = 'NOT_STARTED' then 'ENTER_PORTAL_PRODUCT_DETAILS' else 'VERIFY_PORTAL_PRODUCT_DETAILS' end)
    when not w.cp_pv then (case when w.cp_portal_status = 'PARTIAL' then 'VERIFY_PORTAL_COMPOSITION' else 'ENTER_PORTAL_COMPOSITION' end)
    else (case when w.qc_portal_status = 'NOT_STARTED' then 'ENTER_PORTAL_QC_REGISTER' else 'VERIFY_PORTAL_QC_REGISTER' end)
  end as next_required_action
from w;

revoke all on regulatory.v_eaushadhi_server_readiness_v1 from public, anon, authenticated;

create or replace function public.rpc_eaushadhi_register_supporting_document_v1(
  p_product_id integer, p_storage_path text, p_original_file_name text, p_mime_type text, p_file_size_bytes bigint,
  p_content_sha256 text, p_expected_current_asset_id bigint, p_reason text, p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path to 'public','regulatory','pg_temp' as $f$
declare
  v_actor uuid; v_class text; v_path text; v_current bigint; v_existing record; v_asset bigint; v_audit bigint; v_resp jsonb;
  v_obj record; v_id_ok boolean;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  if p_product_id is null or p_product_id <= 0 or p_idempotency_key is null then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product id and idempotency key are required';
  end if;
  if p_reason is null or length(btrim(p_reason)) < 10 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a reason of at least 10 characters is required';
  end if;
  if not exists (select 1 from regulatory.product_dossier d where d.product_id = p_product_id and d.scope_decision = 'IN_SCOPE') then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: product is not an in-scope licensed product';
  end if;
  -- the canonical readiness projection is the only classification authority: a product whose identity or licensed
  -- classification is unresolved (conflicting or ambiguous source records) is refused, never registered arbitrarily
  select r.classification, r.id_ok into v_class, v_id_ok from regulatory.v_eaushadhi_server_readiness_v1 r where r.product_id = p_product_id;
  if not found or v_id_ok is not true then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: product identity or licensed classification is unresolved (identity conflict); resolve it before registering evidence';
  end if;
  if lower(btrim(coalesce(v_class, ''))) <> 'proprietary' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a shelf-life support document applies to proprietary products only';
  end if;
  if p_original_file_name is null or p_original_file_name !~* '^[A-Za-z0-9_.-]{5,150}\.pdf$' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: file name must be a governed .pdf name';
  end if;
  v_path := format('supporting-document/%s/%s', p_product_id, p_original_file_name);
  if p_storage_path is distinct from v_path then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: storage path must equal ' || v_path;
  end if;
  if lower(btrim(coalesce(p_mime_type, ''))) <> 'application/pdf' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: MIME type must be application/pdf';
  end if;
  if p_file_size_bytes is null or p_file_size_bytes <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: file size must be positive';
  end if;
  if p_content_sha256 is null or p_content_sha256 !~ '^[0-9a-fA-F]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: a SHA-256 digest is required';
  end if;
  if p_file_size_bytes > 20971520 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: file exceeds the 20 MiB bucket limit';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('eaushadhi:supporting-document:' || p_product_id::text, 0));
  -- the object must actually exist at the governed location, with the stated size and type, before anything is recorded
  select so.id, so.version, so.metadata->>'size' as sz, so.metadata->>'mimetype' as mt, so.archived_at, coalesce(so.is_delete_marker, false) as del
    into v_obj from storage.objects so where so.bucket_id = 'eaushadhi-evidence' and so.name = v_path;
  if not found or v_obj.del or v_obj.archived_at is not null then
    raise exception using errcode = 'P0002', message = 'MISSING_EVIDENCE: no uploaded storage object exists at ' || v_path;
  end if;
  if v_obj.sz is distinct from p_file_size_bytes::text then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: stated file size does not match the stored object';
  end if;
  if lower(btrim(coalesce(v_obj.mt, ''))) <> 'application/pdf' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: the stored object is not application/pdf';
  end if;
  select a.id, a.content_sha256, a.is_active,
         exists (select 1 from regulatory.product_document pd where pd.product_id = p_product_id
                  and pd.document_asset_id = a.id and pd.document_purpose = 'SUPPORTING_DOCUMENT' and pd.is_current) as is_current
    into v_existing from regulatory.document_asset a where a.storage_bucket = 'eaushadhi-evidence' and a.storage_path = v_path;
  if found then
    if v_existing.content_sha256 is distinct from lower(p_content_sha256) then
      raise exception using errcode = 'P0001', message = 'INVALID_TRANSITION: this storage path is already registered with different content';
    end if;
    if v_existing.is_current and v_existing.is_active then
      return jsonb_build_object('success', true, 'product_id', p_product_id, 'stage', 'ATTACHMENTS', 'resulting_row_version', null,
        'validation_result', jsonb_build_object('valid', true), 'blockers', '[]'::jsonb,
        'resulting_status', regulatory.eaushadhi_support_doc_state_v1(v_existing.id),
        'integrity_state', regulatory.eaushadhi_support_doc_state_v1(v_existing.id),
        'document_asset_id', v_existing.id, 'replayed', true, 'audit_event_id', null);
    end if;
  end if;

  select pd.document_asset_id into v_current from regulatory.product_document pd
   where pd.product_id = p_product_id and pd.document_purpose = 'SUPPORTING_DOCUMENT' and pd.is_current;
  if v_current is distinct from p_expected_current_asset_id then
    raise exception using errcode = 'P0001', message = 'STALE_ROW_VERSION: the current supporting document changed; reload and retry';
  end if;

  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type,
        file_size_bytes, content_sha256, generation_status, is_active, metadata_json, created_by)
  values ('OTHER', 'eaushadhi-evidence', v_path, p_original_file_name, 'application/pdf', p_file_size_bytes,
          lower(p_content_sha256), 'SOURCE', true,
          jsonb_build_object('registered_via', 'rpc_eaushadhi_register_supporting_document_v1', 'support_kind', 'SHELF_LIFE',
                             'integrity_status', 'UNVERIFIED_BYTES', 'claimed_sha256', lower(p_content_sha256),
                             'storage_object_id', v_obj.id, 'storage_object_version', v_obj.version,
                             'idempotency_key', p_idempotency_key, 'reason', btrim(p_reason)), v_actor)
  on conflict (storage_bucket, storage_path) do update set is_active = true
  returning id into v_asset;
  update regulatory.product_document set is_current = false
   where product_id = p_product_id and document_purpose = 'SUPPORTING_DOCUMENT' and is_current and document_asset_id <> v_asset;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose, is_current, mapping_notes, created_by)
  values (p_product_id, v_asset, 'SUPPORTING_DOCUMENT', true, btrim(p_reason), v_actor)
  on conflict (product_id, document_asset_id, document_purpose) do update set is_current = true, mapping_notes = excluded.mapping_notes;

  v_resp := jsonb_build_object('success', true, 'product_id', p_product_id, 'stage', 'ATTACHMENTS', 'resulting_row_version', null,
    'validation_result', jsonb_build_object('valid', true), 'blockers', '[]'::jsonb,
    'resulting_status', 'REGISTERED_UNVERIFIED', 'integrity_state', regulatory.eaushadhi_support_doc_state_v1(v_asset),
    'document_asset_id', v_asset, 'replaced_asset_id', v_current, 'actor_user_id', v_actor, 'replayed', false);
  insert into regulatory.audit_event(entity_schema, entity_table, entity_key, action, new_data, actor_user_id, application_name)
  values ('public', 'eaushadhi_supporting_document', p_product_id::text, 'INSERT', v_resp || jsonb_build_object('event', 'REGISTER_SUPPORTING_DOCUMENT'), v_actor, current_setting('application_name', true))
  returning id into v_audit;
  return v_resp || jsonb_build_object('audit_event_id', v_audit);
end
$f$;
