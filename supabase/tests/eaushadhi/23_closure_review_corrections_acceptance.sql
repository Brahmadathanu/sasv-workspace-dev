-- 23 — independent closure review (Section 14) corrections: (1) verifier responsibility at the recording step, (2) one eligibility and mutation guard,
-- (3) first-write completeness incl. the governed classification terms, (4) backfill respects the employee's working draft.
-- Everything runs in a rolled-back transaction; grants and enforcement here are test data only. (The two-session lock races are in suite 09, section 5d.)
\set ON_ERROR_STOP on
set client_min_messages = notice;
begin;
select test.seed_users();

-- master terms the licensed names map to (production: SYSTEM Ayurveda/Siddha, MEDICINE_CLASS Classical Medicine/Proprietary Medicine)
insert into regulatory.controlled_term(domain_code, code, label) values
  ('SYSTEM','AYURVEDA','Ayurveda'), ('SYSTEM','SIDDHA','Siddha'),
  ('MEDICINE_CLASS','CLASSICAL','Classical Medicine'), ('MEDICINE_CLASS','PROPRIETARY','Proprietary Medicine')
on conflict do nothing;
select test.dom_term('DOSAGE_FORM') as df \gset
select test.dom_term('PRODUCT_SUBTYPE') as st \gset
select test.dom_term('PERMISSION_PURPOSE') as pp \gset
select id as sys_ay from regulatory.controlled_term where domain_code = 'SYSTEM' and code = 'AYURVEDA' \gset
select id as cls_cl from regulatory.controlled_term where domain_code = 'MEDICINE_CLASS' and code = 'CLASSICAL' \gset

-- ====================================================================================================================================================
-- (2) ELIGIBILITY: one guard for every product mutation; denied attempts leave no trace
-- ====================================================================================================================================================
-- a stale IN_SCOPE dossier whose product is not licensed (no v_product_details row)
insert into public.products(id, item) values (2302, 'Stale Unlicensed');
insert into regulatory.product_dossier(product_id, scope_decision, dossier_status) values (2302, 'IN_SCOPE', 'RECONCILIATION_PENDING');
create temp table _stale0 as select row_version rv, to_jsonb(d)::text j from regulatory.product_dossier d where product_id = 2302;
grant select on _stale0 to authenticated;
-- duplicate product name (ambiguous identity), classification conflict, HOLD, and a current product
select test.seed_product(2303, 'Dup Name'); select test.seed_product(2304, 'Dup Name');
select test.seed_product(2305, 'Class Conflict'); insert into public.v_product_details(product_id, product_name, status, subcategory_name, category_name) values (2305, 'Class Conflict', 'ACTIVE', 'Proprietary', 'Ayurveda');
select test.seed_product(2306, 'On Hold', 'Ayurveda', 'Classical', false);
select test.seed_product(2307, 'Current Product');

select test.login(test.u('editor'));
-- every mutation family, on every ineligible product, is refused before anything is written
select test.raises('E1 a stale IN_SCOPE dossier does not make an unlicensed product eligible: copy registration refused',
  $q$select public.rpc_eaushadhi_register_approved_product_copy(2302, 'eaushadhi-evidence', 'approved-product-copy/2302/x.pdf', 'x.pdf', 'application/pdf', 100, repeat('a',64), null)$q$, 'P0002', 'NOT_FOUND%');
select test.raises('E1 ... Product Details save refused', format($q$select public.rpc_eaushadhi_product_review_save(2302, 0, %s, 'T', 'D', false,false,false,false,false)$q$, :pp), 'P0002', 'NOT_FOUND%');
select test.raises('E1 ... composition line save refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(2302, null, 0, 'I', null, null, '1', 1, 'g', null, null)$q$, 'P0002', 'NOT_FOUND%');
select test.raises('E1 ... revision open refused', $q$select public.rpc_eaushadhi_formulation_revision_open_v1(2302, 0, 'a stale unlicensed product')$q$, 'P0002', 'NOT_FOUND%');
select test.raises('E1 ... Product Details reopen refused', $q$select public.rpc_eaushadhi_reopen_product_review(2302, 0, 'x reason here')$q$, 'P0002', 'NOT_FOUND%');
select test.raises('E1 ... verify refused', $q$select public.rpc_eaushadhi_verify_product(2302, 0, 'x')$q$, 'P0002', 'NOT_FOUND%');
select test.raises('E1 ... the dossier portal-fields save is refused', $q$select public.rpc_eaushadhi_product_dossier_portal_fields_save(2302, (select rv from _stale0), 'r', 'RegularAsPerClause')$q$, 'P0002', 'NOT_FOUND%');
select test.logout();
select test.eq('E1 the refused attempts left the stale dossier untouched', (select to_jsonb(d)::text from regulatory.product_dossier d where product_id = 2302), (select j from _stale0));
select test.eq('E1 ... and created no working rows at all', (select (select count(*) from regulatory.eaushadhi_product_workflow where product_id = 2302) + (select count(*) from regulatory.eaushadhi_product_review where product_id = 2302)
  + (select count(*) from regulatory.eaushadhi_product_classification_review where product_id = 2302) + (select count(*) from regulatory.eaushadhi_line_review where product_id = 2302)), 0::bigint);

select test.login(test.u('editor'));
select test.raises('E2 a duplicate product name is an identity conflict: composition save refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(2303, null, 0, 'I', null, null, '1', 1, 'g', null, null)$q$, '22023', 'INVALID_INPUT: product identity or licensed classification is unresolved%');
select test.raises('E2 ... the other product with the same name too', $q$select public.rpc_eaushadhi_composition_line_save_v1(2304, null, 0, 'I', null, null, '1', 1, 'g', null, null)$q$, '22023', 'INVALID_INPUT: product identity or licensed classification is unresolved%');
select test.raises('E2 a licensed classification conflict is refused', $q$select public.rpc_eaushadhi_composition_line_save_v1(2305, null, 0, 'I', null, null, '1', 1, 'g', null, null)$q$, '22023', 'INVALID_INPUT: product identity or licensed classification is unresolved%');
select test.raises('E3 a HOLD decision is respected', $q$select public.rpc_eaushadhi_composition_line_save_v1(2306, null, 0, 'I', null, null, '1', 1, 'g', null, null)$q$, '55000', 'PRODUCT_NOT_IN_SCOPE%');
select test.ok('E4 a current licensed product prepares normally', (select (r->>'ok')::boolean from (select public.rpc_eaushadhi_composition_line_save_v1(2307, null, 0, 'Fine Ing', 'Fine sp', 'Root', '2', 2, 'g', null, null) r) q));
select test.logout();
select test.eq('E2/E3 the denied attempts created no working rows', (select count(*) from regulatory.eaushadhi_product_workflow where product_id in (2303,2304,2305,2306)), 0::bigint);
select test.ok('E5 the readiness view reports the same identity conflicts (single source)', test.has_blocker(2303, 'AMBIGUOUS_PRODUCT_NAME') and test.has_blocker(2305, 'LICENSED_CLASSIFICATION_CONFLICT'));

-- ====================================================================================================================================================
-- (3) FIRST WRITES: per-target creation, governed classification terms, a completely new licensed product end to end
-- ====================================================================================================================================================
-- 2310: the workflow row exists, the Product Details row does not (the old single created-flag made a version-zero save fail forever)
select test.seed_product(2310, 'New Licensed');
insert into regulatory.eaushadhi_product_workflow(product_id) values (2310);
select test.eq('F0 setup: the workflow and a bare dossier exist, the Product Details row does not', (select count(*) from regulatory.eaushadhi_product_review where product_id = 2310), 0::bigint);
select test.login(test.u('editor'));
create temp table _f1 as select public.rpc_eaushadhi_product_review_save(2310, 0, :pp, 'New Title', 'New diseases', false,false,false,false,false, 'first write') r;
select test.logout();
select test.ok('F1 a version-zero save succeeds although the workflow already existed', (select (r).product_id = 2310 from _f1));
select test.ok('F1 the draft did not touch the dossier (committed only by verification): no title, no invented terms', (select composition_title is null and dosage_form_term_id is null and subtype_term_id is null from regulatory.product_dossier where product_id = 2310));
select test.login(test.u('editor'));
select test.ok('F1b system and class are offered as derived values, never as stored facts, until verification',(select s->'details'->'terms'->'system'->>'source' = 'DERIVED' and s->'details'->'terms'->'medicine_class'->>'source' = 'DERIVED' from (select public.rpc_eaushadhi_preparation_state_v1(2310) s) q));
select test.ok('F2 the preparation state shows the employee what is derived, what is missing and the choices', 
  (select s->'details'->'terms'->'system'->>'source' = 'DERIVED' and s->'details'->'terms'->'dosage_form'->>'term_id' is null and (s->'details'->>'complete')::boolean is false
          and jsonb_array_length(s->'details'->'options'->'dosage_form') >= 1 from (select public.rpc_eaushadhi_preparation_state_v1(2310) s) q));
select test.logout();
-- verification needs every term: a missing one is refused with an instruction, not a placeholder
select row_version as rv2310 from regulatory.eaushadhi_product_review where product_id = 2310 \gset
select test.login(test.u('approver'));
select test.raises('F3 verification without dosage form and subtype is refused with a plain instruction',
  format($q$select public.rpc_eaushadhi_product_review_save(2310, %s, %s, 'New Title', 'New diseases', false,false,false,false,false, null, true)$q$, :rv2310, :pp), '22023', 'DOSSIER_TERMS_REQUIRED%');
select test.raises('F3 a term from the wrong domain is refused', format($q$select public.rpc_eaushadhi_product_review_save(2310, %s, %s, 'New Title', 'New diseases', false,false,false,false,false, null, false, null, null, %s, %s)$q$, :rv2310, :pp, :cls_cl, :st), null, null);
select test.ok('F4 with the explicit selections verification succeeds',
  (select (r).review_status = 'VERIFIED' from (select public.rpc_eaushadhi_product_review_save(2310, :rv2310, :pp, 'New Title', 'New diseases', false,false,false,false,false, null, true, null, null, :df, :st) r) q));
select test.logout();
select test.ok('F4 the dossier now carries all four terms and the verified title', (select system_term_id is not null and medicine_class_term_id is not null and dosage_form_term_id = :df and subtype_term_id = :st and composition_title = 'New Title' from regulatory.product_dossier where product_id = 2310));
select test.ok('F4 the readiness view no longer reports any classification-term blocker', not (test.has_blocker(2310, 'DOSAGE_FORM_MISSING') or test.has_blocker(2310, 'SUBTYPE_MISSING') or test.has_blocker(2310, 'SYSTEM_MISSING') or test.has_blocker(2310, 'MEDICINE_CLASS_MISSING')));
select row_version as wv2310 from regulatory.eaushadhi_product_workflow where product_id = 2310 \gset
select test.login(test.u('editor'));
select test.ok('F5 the first composition write for the new product works', (select (r->>'ok')::boolean from (select public.rpc_eaushadhi_composition_line_save_v1(2310, null, :wv2310, 'New Ing', 'New sp', 'Root', '5', 5, 'g', null, null) r) q));
select test.logout();
select test.ok('F5 ... the product is not portal-ready (composition, QC and approval evidence are outstanding)', coalesce((test.row(2310)->>'portal_ready')::boolean, false) = false);

-- a proprietary product derives the other class
select test.seed_product(2311, 'New Proprietary', 'Siddha', 'Proprietary'); delete from regulatory.product_dossier where product_id = 2311;
select test.login(test.u('editor'));
select public.rpc_eaushadhi_product_review_save(2311, 0, :pp, 'T', 'D', false,false,false,false,false);
select test.logout();
select test.ok('F5b a brand-new dossier (no row at all) is created WITH the derived system and class', (select count(*) = 1 from regulatory.product_dossier where product_id = 2311 and system_term_id is not null));
select test.eq('F6 Siddha / Proprietary are derived from the master list', (select (select code from regulatory.controlled_term where id = system_term_id) || '/' || (select code from regulatory.controlled_term where id = medicine_class_term_id) from regulatory.product_dossier where product_id = 2311), 'SIDDHA/PROPRIETARY');
-- an unmapped licensed name is never guessed
select test.seed_product(2312, 'Unmapped System', 'Unani', 'Classical'); delete from regulatory.product_dossier where product_id = 2312;
select test.login(test.u('editor'));
select public.rpc_eaushadhi_product_review_save(2312, 0, :pp, 'T', 'D', false,false,false,false,false);
select test.logout();
select test.ok('F7 a licensed system with no confirmed master term stays empty (explicit selection required)', (select system_term_id is null and medicine_class_term_id is not null from regulatory.product_dossier where product_id = 2312));

-- ====================================================================================================================================================
-- (4) BACKFILL respects the employee's working value, its version and the protection of verified/started products
-- ====================================================================================================================================================
create temp table _prov as select '{"source_system":"SHEET"}'::jsonb p;
-- 2320: a non-empty UNVERIFIED manual draft exists; the dossier is empty
select test.seed_product(2320, 'Backfill Draft Product');
select test.login(test.u('editor')); select public.rpc_eaushadhi_product_review_save(2320, 0, :pp, 'Manual draft title', null, false,false,false,false,false); select test.logout();
select row_version as pr0 from regulatory.eaushadhi_product_review where product_id = 2320 \gset
create temp table _b1 as select regulatory.eaushadhi_backfill_product_details_v1(2320, '{"composition_title":"Imported title","diseases_conditions_text":"Imported diseases"}', (select p from _prov), 'closure review: draft first', false, test.u('approver')) r;
select test.eq('B1 the existing draft title is a CONFLICT (never overwritten)', (select e->>'outcome' from _b1, jsonb_array_elements(r->'fields') e where e->>'field' = 'composition_title'), 'CONFLICT');
select test.eq('B1 ... reported with its source', (select e->>'existing_source' from _b1, jsonb_array_elements(r->'fields') e where e->>'field' = 'composition_title'), 'DRAFT');
select test.eq('B1 the empty diseases text is FILLED', (select e->>'outcome' from _b1, jsonb_array_elements(r->'fields') e where e->>'field' = 'diseases_conditions_text'), 'FILLED');
select test.eq('B1 the manual draft title is intact', (select selected_composition_title from regulatory.eaushadhi_product_review where product_id = 2320), 'Manual draft title');
select test.eq('B1 the fill went to the DRAFT', (select selected_diseases_conditions_text from regulatory.eaushadhi_product_review where product_id = 2320), 'Imported diseases');
select test.ok('B1 the dossier was NOT written (verification commits it)', (select composition_title is null and diseases_conditions_text is null from regulatory.product_dossier where product_id = 2320));
select test.ok('B1 the draft row version moved, so a form opened earlier is stale', (select row_version > :pr0 from regulatory.eaushadhi_product_review where product_id = 2320));
select test.login(test.u('editor'));
select test.raises('B2 a stale manually opened form is refused after the backfill (never silently overwrites it)', format($q$select public.rpc_eaushadhi_product_review_save(2320, %s, %s, 'Stale form title', 'x', false,false,false,false,false)$q$, :pr0, :pp), '40001', null);
select test.logout();
create temp table _b3 as select regulatory.eaushadhi_backfill_product_details_v1(2320, '{"composition_title":"Imported title","diseases_conditions_text":"imported DISEASES"}', (select p from _prov), 'closure review: repeat', false, test.u('approver')) r;
select test.eq('B3 a repeat is IDENTICAL (case-insensitive) for the filled field', (select e->>'outcome' from _b3, jsonb_array_elements(r->'fields') e where e->>'field' = 'diseases_conditions_text'), 'IDENTICAL');
select test.eq('B3 a repeat changes nothing', (select (r->'counts'->>'filled')::int from _b3), 0);
-- 2321: empty first write
select test.seed_product(2321, 'Backfill First Write'); delete from regulatory.product_dossier where product_id = 2321;
create temp table _b4 as select regulatory.eaushadhi_backfill_product_details_v1(2321, '{"composition_title":"First title","remarks":"First remark"}', (select p from _prov), 'closure review: first write', false, test.u('approver')) r;
select test.eq('B4 an empty first write fills both fields', (select (r->'counts'->>'filled')::int from _b4), 2);
select test.ok('B4 the draft carries the title, the dossier carries only the direct-save remark', (select (select selected_composition_title from regulatory.eaushadhi_product_review where product_id = 2321) = 'First title' and d.remarks = 'First remark' and d.composition_title is null from regulatory.product_dossier d where d.product_id = 2321));
-- dry run changes nothing
select test.seed_product(2324, 'Backfill Dry');
select md5(coalesce((select string_agg(to_jsonb(r)::text, '|') from regulatory.eaushadhi_product_review r where product_id = 2324), '') || coalesce((select to_jsonb(d)::text from regulatory.product_dossier d where product_id = 2324), '')) as h0 \gset
select regulatory.eaushadhi_backfill_product_details_v1(2324, '{"composition_title":"Dry title"}', (select p from _prov), 'closure review: dry run', true, test.u('approver'));
select test.eq('B5 a dry run changes nothing', md5(coalesce((select string_agg(to_jsonb(r)::text, '|') from regulatory.eaushadhi_product_review r where product_id = 2324), '') || coalesce((select to_jsonb(d)::text from regulatory.product_dossier d where product_id = 2324), '')), :'h0');
-- protected: verified details (the Product 262 shape), and a started portal entry
select test.seed_product(2325, 'Backfill Protected'); select test.seed_pd(2325, 'VERIFIED');
create temp table _b6 as select regulatory.eaushadhi_backfill_product_details_v1(2325, '{"composition_title":"Other title"}', (select p from _prov), 'closure review: protected', false, test.u('approver')) r;
select test.eq('B6 verified Product Details are PROTECTED', (select e->>'outcome' from _b6, jsonb_array_elements(r->'fields') e limit 1), 'PROTECTED');
select test.eq('B6 ... and unchanged', (select selected_composition_title from regulatory.eaushadhi_product_review where product_id = 2325), 'T');
select test.seed_product(2326, 'Backfill Started'); select test.seed_pd(2326, 'PENDING', false);
update regulatory.eaushadhi_product_workflow set entry_status = 'IN_PROGRESS', entry_started_at = now() where product_id = 2326;
create temp table _b7 as select regulatory.eaushadhi_backfill_product_details_v1(2326, '{"composition_title":"Other title"}', (select p from _prov), 'closure review: entry started', false, test.u('approver')) r;
select test.eq('B7 a product whose portal entry has started is PROTECTED', (select e->>'outcome' from _b7, jsonb_array_elements(r->'fields') e limit 1), 'PROTECTED');

-- ====================================================================================================================================================
-- (1) VERIFIER RESPONSIBILITY at the recording step (enforcement ON); the wrappers have no client execution grant
-- ====================================================================================================================================================
select test.seed_product(2330, 'Verifier Product', 'Ayurveda', 'Proprietary');
-- a registered QC report that still needs its byte check
select test.seed_qc(2330, 'PREPARING', null, false) as prep2330 \gset
select test.put_object('qc-reports/2330/EAUSHADHI_P2330_S1_QC_TEST_REPORT_V1.pdf', 1000, 'v1') as qobj \gset
select encode(extensions.digest(convert_to('qc-bytes-2330','UTF8'),'sha256'),'hex') as qsha \gset
insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, generation_status)
  values ('QC_TEST_REPORT','eaushadhi-evidence','qc-reports/2330/EAUSHADHI_P2330_S1_QC_TEST_REPORT_V1.pdf','EAUSHADHI_P2330_S1_QC_TEST_REPORT_V1.pdf','application/pdf',1000,:'qsha','SOURCE') returning id as qasset \gset
insert into regulatory.eaushadhi_qc_report_reservation(preparation_id, product_id, version_no, preparation_row_version, expected_storage_path, expected_file_name, status, document_asset_id,
    storage_object_id, storage_object_version, original_upload_file_name, claimed_sha256, integrity_status, reserved_by, registered_by, registered_at, expected_bucket)
  values (:'prep2330', 2330, 1, (select row_version from regulatory.eaushadhi_qc_preparation where preparation_id = :'prep2330'), 'qc-reports/2330/EAUSHADHI_P2330_S1_QC_TEST_REPORT_V1.pdf', 'EAUSHADHI_P2330_S1_QC_TEST_REPORT_V1.pdf', 'REGISTERED', :qasset,
    :'qobj', 'v1', 'EAUSHADHI_P2330_S1_QC_TEST_REPORT_V1.pdf', :'qsha', 'UNVERIFIED_BYTES', test.u('editor'), test.u('editor'), now(), 'eaushadhi-evidence') returning reservation_id as qres \gset
select test.seed_support_doc(2330, false) as sasset \gset
select o.id as sobj from storage.objects o where o.bucket_id = 'eaushadhi-evidence' and o.name = 'supporting-document/2330/S_V01.pdf' \gset
select (metadata_json->>'claimed_sha256') as ssha from regulatory.document_asset where id = :sasset \gset

-- holders: a QC editor, a document editor, a user with neither, and an administrator
create temp table _v as select * from (values ('qc','00000000-0000-4000-8000-000000002331'::uuid), ('doc','00000000-0000-4000-8000-000000002332'::uuid),
  ('none','00000000-0000-4000-8000-000000002333'::uuid), ('admin','00000000-0000-4000-8000-000000002334'::uuid)) x(n, id);
insert into public.user_permissions_canonical(user_id, target, can_view, can_edit) select id, 'module:e-aushadhi-automation', true, true from _v on conflict do nothing;
insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) select id, r, test.u('approver') from (values
  ((select id from _v where n='qc'), 'QC_EDITOR'), ((select id from _v where n='doc'), 'DOCUMENT_EDITOR'), ((select id from _v where n='admin'), 'ADMINISTRATOR'),
  ((select id from _v where n='admin'), 'COMPOSITION_EDITOR'), ((select id from _v where n='admin'), 'PRODUCT_DETAILS_EDITOR'), ((select id from _v where n='admin'), 'TERMINOLOGY_EDITOR')) g(id, r);
select test.login((select id from _v where n='admin'));
select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'closure review verifier responsibility tests');
select test.logout();
select test.ok('V0 enforcement is on', regulatory.eaushadhi_responsibility_enforced_v1());

select test.eq('V1 the QC recorder wrapper has no client execution grant', (select count(*) from information_schema.routine_privileges where routine_schema = 'public' and routine_name = 'rpc_eaushadhi_qc_report_record_byte_check_v1' and grantee in ('anon','authenticated','PUBLIC')), 0::bigint);
select test.eq('V1 ... nor does the document recorder wrapper', (select count(*) from information_schema.routine_privileges where routine_schema = 'public' and routine_name = 'rpc_eaushadhi_support_doc_record_byte_check_v1' and grantee in ('anon','authenticated','PUBLIC')), 0::bigint);
select test.raises('V2 QC: an actor without the QC_EDITOR responsibility is refused by the recorder', format($q$select public.rpc_eaushadhi_qc_report_record_byte_check_v1(%L, %L, %L, 'v1', %L, 1000, true)$q$, :'qres', (select id from _v where n='none'), :'qobj', :'qsha'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('V2 QC: a DOCUMENT_EDITOR is not a QC_EDITOR', format($q$select public.rpc_eaushadhi_qc_report_record_byte_check_v1(%L, %L, %L, 'v1', %L, 1000, true)$q$, :'qres', (select id from _v where n='doc'), :'qobj', :'qsha'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.eq('V2 QC: nothing was recorded by the refusals', (select integrity_status from regulatory.eaushadhi_qc_report_reservation where reservation_id = :'qres'), 'UNVERIFIED_BYTES');
select test.raises('V3 documents: an actor without the DOCUMENT_EDITOR responsibility is refused by the recorder', format($q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(2330, %s, %L, %L, 'v1', %L, 1000)$q$, :sasset, (select id from _v where n='none'), :'sobj', :'ssha'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.raises('V3 documents: a QC_EDITOR is not a DOCUMENT_EDITOR', format($q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(2330, %s, %L, %L, 'v1', %L, 1000)$q$, :sasset, (select id from _v where n='qc'), :'sobj', :'ssha'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
select test.eq('V3 documents: nothing was recorded by the refusals', (select metadata_json->>'integrity_status' from regulatory.document_asset where id = :sasset), 'UNVERIFIED_BYTES');
-- revocation before recording: the pre-check passed earlier, the role is gone at record time
update regulatory.eaushadhi_role_grant set active = false, revoked_by = test.u('approver'), revoked_at = now() where user_id = (select id from _v where n='qc') and role = 'QC_EDITOR';
insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) values ((select id from _v where n='admin'), 'QC_EDITOR', test.u('approver')) on conflict do nothing;
select test.raises('V4 QC: a responsibility revoked before recording is honoured', format($q$select public.rpc_eaushadhi_qc_report_record_byte_check_v1(%L, %L, %L, 'v1', %L, 1000, true)$q$, :'qres', (select id from _v where n='qc'), :'qobj', :'qsha'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
update regulatory.eaushadhi_role_grant set active = false, revoked_by = test.u('approver'), revoked_at = now() where user_id = (select id from _v where n='doc') and role = 'DOCUMENT_EDITOR';
insert into regulatory.eaushadhi_role_grant(user_id, role, granted_by) values ((select id from _v where n='admin'), 'DOCUMENT_EDITOR', test.u('approver')) on conflict do nothing;
select test.raises('V4 documents: a responsibility revoked before recording is honoured', format($q$select public.rpc_eaushadhi_support_doc_record_byte_check_v1(2330, %s, %L, %L, 'v1', %L, 1000)$q$, :sasset, (select id from _v where n='doc'), :'sobj', :'ssha'), '42501', 'RESPONSIBILITY_ROLE_REQUIRED%');
-- a current holder records
select test.ok('V5 QC: the current holder records the byte check', (select r->>'integrity_status' = 'VERIFIED_BYTES' from (select public.rpc_eaushadhi_qc_report_record_byte_check_v1(:'qres', (select id from _v where n='admin'), :'qobj', 'v1', :'qsha', 1000, true) r) q));
select test.ok('V5 documents: the current holder records the byte check', (select (r->>'integrity_status') = 'VERIFIED_BYTES' from (select public.rpc_eaushadhi_support_doc_record_byte_check_v1(2330, :sasset, (select id from _v where n='admin'), :'sobj', 'v1', :'ssha', 1000) r) q));
select test.raises('V6 a missing actor is rejected by the recorder itself', format($q$select public.rpc_eaushadhi_qc_report_record_byte_check_v1(%L, null, %L, 'v1', %L, 1000, true)$q$, :'qres', :'qobj', :'qsha'), null, null);

rollback;
