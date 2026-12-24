-- E-Aushadhi native preparation: READ-ONLY production compatibility preflight (audit finding A7).
-- Run with a SELECT-only role. It changes nothing and does not apply the migration.
-- Expected: section 1 mismatch = 0 apart from the two known cosmetic separator differences listed in the receipt;
-- section 2 every *_violations = 0 and every *_exists = 0 (the migration creates them); section 3 shows the ledger tail.

-- 1. Definition fingerprints of every function the migration rewrites or patches (whitespace-normalised md5 of pg_get_functiondef).
--    The expected hashes are those of the baseline fixture the migration was developed and tested against.
with exp(sig, h) as (values
    ('public.rpc_eaushadhi_capture_portal_vocabulary(p_domain_code text, p_source_endpoint text, p_options jsonb, p_payload_json jsonb, p_context_json jsonb, p_is_complete boolean, p_notes text)', '75d1e8e16d9d47ee4c8319d0eaa74cd9'),
    ('public.rpc_eaushadhi_composition_execution_preflight(p_product_id integer)', '9e6da1c7046ef0e6516ed20ea078b000'),
    ('public.rpc_eaushadhi_composition_run_arm(p_product_id integer, p_target_source_composition_line_id bigint, p_expected_workflow_row_version bigint, p_expected_content_hash text, p_expected_stage_row_version bigint, p_page_identity_evidence jsonb, p_before_list_evidence jsonb, p_planner_report jsonb)', '1be22c79382b390b87e86b655f9ba9d9'),
    ('public.rpc_eaushadhi_correct_working_source_line(p_source_composition_line_id bigint, p_raw_ingredient_name text, p_raw_scientific_name text, p_raw_part_used text, p_raw_quantity_text text, p_raw_quantity_value numeric, p_raw_unit_text text, p_correction_reason text)', 'c6ce3a0ec418d6baebb4c5c827cac7aa'),
    ('public.rpc_eaushadhi_my_roles_v1()', '0def5409449a9170682f24192f05effb'),
    ('public.rpc_eaushadhi_portal_entry_gate_get_v1(p_product_id integer)', 'd4c4971ab2d3ca5f0a1ae8e92dff0fd5'),
    ('public.rpc_eaushadhi_portal_entry_gate_set_v1(p_product_id integer, p_enabled boolean, p_reason text)', '11419c3dcd6de39ddadbf0ca1203af00'),
    ('public.rpc_eaushadhi_product_actions_get(p_product_id integer)', '1ce6fa3651d422b6848dc99e9cd62a67'),
    ('public.rpc_eaushadhi_product_actions_save(p_product_id integer, p_expected_workflow_row_version bigint, p_actions text[], p_verify boolean)', 'f4b6c9b52e9e9235eeee018453819e8e'),
    ('public.rpc_eaushadhi_product_classification_review_get(p_product_id integer)', 'eaa772ad7bb021c4772f8989069baf3b'),
    ('public.rpc_eaushadhi_product_classification_review_save(p_product_id integer, p_expected_row_version bigint, p_product_type_option_id bigint, p_product_category_option_id bigint, p_product_subtype_option_id bigint, p_subtype_mode text, p_review_notes text, p_verify boolean)', 'edeb6e4240e99728aa3c24299a186abb'),
    ('public.rpc_eaushadhi_product_dossier_portal_fields_get(p_product_id integer)', 'ccf9f196a37ebd8615d4a4af7af55258'),
    ('public.rpc_eaushadhi_product_dossier_portal_fields_save(p_product_id integer, p_expected_row_version bigint, p_remarks text, p_portal_shelfmonth_route text)', 'e43059dc0a757e9b94feedd8f21f0c16'),
    ('public.rpc_eaushadhi_product_issues(p_product_id integer)', 'a1ff962bb1101e71bd0b9b288e3e5e12'),
    ('public.rpc_eaushadhi_product_portal_text_get(p_product_id integer)', 'e752ac1d08b7bf87054c5dcaad709832'),
    ('public.rpc_eaushadhi_product_portal_text_save(p_product_id integer, p_expected_row_version bigint, p_portal_text text, p_verify boolean, p_reason text)', '493f9f744d95df91bb5123a23b7eed66'),
    ('public.rpc_eaushadhi_product_review_get(p_product_id integer)', 'cd76d0d8feaaf0350d846039de3de1fe'),
    ('public.rpc_eaushadhi_product_review_save(p_product_id integer, p_expected_row_version bigint, p_permission_purpose_term_id bigint, p_composition_title text, p_diseases_conditions_text text, p_contains_bhang boolean, p_contains_opium boolean, p_contains_other_narcotic boolean, p_contains_schedule_e1 boolean, p_contains_self_generated_alcohol boolean, p_review_notes text, p_verify boolean)', '233ff69ad8c57da9f097ae0cbdbdd54c'),
    ('public.rpc_eaushadhi_promote_verified_formulation(p_product_id integer, p_expected_workflow_row_version bigint, p_approval_notes text)', 'e1d339eca86f3ad73d6850f4df141e94'),
    ('public.rpc_eaushadhi_qc_preparation_reopen_v1(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_reason_note text)', 'e4ad1d10d5c75d0f138c60acbb7ff523'),
    ('public.rpc_eaushadhi_qc_preparation_review_v1(p_payload jsonb)', '58ceb424d8326435df2f214c3f87e40c'),
    ('public.rpc_eaushadhi_qc_preparation_save_v1(p_preparation_id uuid, p_product_id integer, p_source_key text, p_expected_row_version bigint, p_payload jsonb)', '35469b51591612055560db586e37d838'),
    ('public.rpc_eaushadhi_qc_preparation_verify_v2(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_fact_evidence jsonb)', '558c3d362da7e1806eaa189c6a136001'),
    ('public.rpc_eaushadhi_qc_report_register_v1(p_reservation_id uuid, p_expected_row_version bigint, p_object_id uuid, p_original_upload_file_name text, p_claimed_sha256 text)', '3eb5d1a0becb9a9310f46c5e361eee20'),
    ('public.rpc_eaushadhi_qc_report_reserve_v1(p_product_id integer, p_preparation_id uuid, p_expected_row_version bigint)', '214fd416d2bbb48a68d4c86917a1a702'),
    ('public.rpc_eaushadhi_reference_alias_draft_create(p_source_reference_text text, p_controlled_term_id bigint)', 'a81c00de6a4faf28add26fdd6c6feeee'),
    ('public.rpc_eaushadhi_reference_portal_mapping_draft_create(p_controlled_term_id bigint, p_portal_option_id bigint)', 'fa86f24e9ff76e3f56ea4bb71de1b34c'),
    ('public.rpc_eaushadhi_reference_work_create(p_label text)', '808f9e0386c64ce8e64c24e9ac922d96'),
    ('public.rpc_eaushadhi_register_approved_product_copy(p_product_id integer, p_storage_bucket text, p_storage_path text, p_original_file_name text, p_mime_type text, p_file_size_bytes bigint, p_content_sha256 text, p_mapping_notes text)', 'e8d4b38e4ce37ea4415ec1a5998b6064'),
    ('public.rpc_eaushadhi_reopen_line_review(p_source_composition_line_id bigint, p_expected_row_version bigint, p_reason text)', 'c9d52aa42f51c146c23c834449762823'),
    ('public.rpc_eaushadhi_reopen_product_actions(p_product_id integer, p_expected_workflow_row_version bigint, p_reason text)', '5cf9dd1e6272d23b9de3c251f9cf084b'),
    ('public.rpc_eaushadhi_reopen_product_classification(p_product_id integer, p_expected_row_version bigint, p_reason text)', '7a1b886fbc1fad1c59c2201717ab15c5'),
    ('public.rpc_eaushadhi_reopen_product_review(p_product_id integer, p_expected_row_version bigint, p_reason text)', 'bdb38ec307edb2b97dec35528aee1302'),
    ('public.rpc_eaushadhi_resolve_source_issue(p_source_composition_line_id bigint, p_expected_resolution_id bigint, p_confirm_current_identity boolean, p_part_used_term_id bigint, p_resolution_notes text)', '5b8c0907a918796ed194cfda82c6e012'),
    ('public.rpc_eaushadhi_role_grant_set_v1(p_user_id uuid, p_role text, p_active boolean, p_note text)', 'af9cc16e94312b6a210cab980d0b29d1'),
    ('public.rpc_eaushadhi_save_line_review(p_source_composition_line_id bigint, p_expected_row_version bigint, p_ingredient_type_option_id bigint, p_ingredient_form_option_id bigint, p_part_used_option_id bigint, p_measurement_option_id bigint, p_verify boolean, p_review_notes text)', '3cdab264a5e979b944c9c01f692afdef'),
    ('public.rpc_eaushadhi_set_source_reference_bulk_v1(p_product_id integer, p_request_id uuid, p_reference_text text, p_allow_new_wording boolean, p_reason text, p_lines jsonb)', 'bad0761267d698a6f3fbd2a4d67da1f4'),
    ('public.rpc_eaushadhi_source_issue_context(p_source_composition_line_id bigint)', '9934ea4b4384e42954c656c16214a601'),
    ('public.rpc_eaushadhi_verify_product(p_product_id integer, p_expected_row_version bigint, p_notes text)', 'a0c4ea375f562133139d64e72bfd52e6'),
    ('public.rpc_eaushadhi_worker_content_get(p_product_id integer, p_expected_workflow_row_version bigint)', 'd0860d19b331e153833c60af3f85f336'),
    ('public.rpc_eaushadhi_worker_payload_get(p_product_id integer, p_expected_workflow_row_version bigint)', '6cb14cf74e8508cc3bcf1491a05c8a79'),
    ('public.rpc_eaushadhi_worker_payload_get_legacy_v1(p_product_id integer, p_expected_workflow_row_version bigint)', 'aebf1c2af3cf7d639702b0bc97bde341'),
    ('public.rpc_eaushadhi_worker_preflight(p_product_id integer)', '0979bf0025438ceeff7dca94fc3cd6cc'),
    ('public.rpc_eaushadhi_worker_run_begin(p_product_id integer, p_expected_workflow_row_version bigint, p_expected_content_hash text, p_expected_payload_hash text, p_start_context jsonb)', 'c17acf07f3e7424ddc46970b9a894040'),
    ('public.rpc_eaushadhi_worklist_v1()', '296a57363c2ebed51ab5bf49e9b62b74'),
    ('regulatory.eaushadhi_composition_snapshot_v1(p_product_id integer, p_expected_workflow_row_version bigint)', '5d463b9ea11381fc96a7a1f5f17d5335'),
    ('regulatory.eaushadhi_qc_preparation_reopen_v1(p_preparation_id uuid, p_expected_row_version bigint, p_attest boolean, p_reason_note text, p_actor uuid)', '63aa01152e8e3c54ea54c9ad6df4d27f'),
    ('regulatory.eaushadhi_qc_preparation_save_v1(p_preparation_id uuid, p_product_id integer, p_source_key text, p_expected_row_version bigint, p_payload jsonb, p_actor uuid)', '4574f104794bd59894912ebc4d8810d6'),
    ('regulatory.eaushadhi_term_from_portal_option(p_option_id bigint, p_target_domain text)', '17612f53d8909db41d6dfd13ff99eb12'),
    ('regulatory.trg_guard_approved_formulation_line()', '63a6bc7d11590a7819a0cee65724697c'),
    ('regulatory.trg_validate_formulation_line_terms()', '39476e41f9bd2e8ec9955e0a99804b9b')),
live as (select format('%s.%s(%s)', s.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) sig,
                md5(regexp_replace(pg_get_functiondef(p.oid), '\s+', ' ', 'g')) h
           from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public','regulatory') and p.prokind = 'f')
select e.sig, case when l.sig is null then 'MISSING' when l.h = e.h then 'MATCH' else 'DIFFERENT' end as state
  from exp e left join live l on l.sig = e.sig where l.sig is null or l.h <> e.h order by 1;

-- 2. Constraint / index compatibility with existing rows, and objects the migration will create.
select
  (select count(*) from regulatory.source_composition_line where match_status not in ('UNMATCHED','AUTO_MATCHED','REVIEW_REQUIRED','VERIFIED','REJECTED','DIRECT_ENTRY')) as match_status_violations,
  (select count(*) from regulatory.source_composition_line where source_import_id is null) as origin_check_violations,
  (select count(*) from regulatory.formulation_line_evidence where evidence_role not in ('STRUCTURED_SOURCE','APPROVED_AUTHORITY','REFERENCE_AUTHORITY','OPERATIONAL_CROSSCHECK','MANUAL_ENTRY','BACKFILL_SOURCE')) as evidence_role_violations,
  (select count(*) from (select product_id from regulatory.formulation_version where status = 'DRAFT' group by 1 having count(*) > 1) x) as open_revision_unique_violations,
  (select count(*) from regulatory.eaushadhi_role_grant where role not in ('VERIFIER','APPROVER','PRODUCT_DETAILS_EDITOR','COMPOSITION_EDITOR','DOCUMENT_EDITOR','QC_EDITOR','TERMINOLOGY_EDITOR','ADMINISTRATOR')) as role_check_violations,
  (select count(*) from information_schema.columns where table_schema = 'regulatory' and table_name = 'source_composition_line' and column_name = 'line_origin') as line_origin_exists,
  (select count(*) from pg_class where relname in ('source_composition_line_manual_row_key','formulation_version_open_revision_uidx')) as new_indexes_exist,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'regulatory' and c.relname = 'eaushadhi_responsibility_setting') as setting_table_exists;

-- 3. Migration ledger: the native-preparation version must sort after every applied version and must not already be applied.
select max(version) as latest_applied, bool_or(version = '20261223210000') as native_prep_already_applied
  from supabase_migrations.schema_migrations;

-- 4. Grants: the public entry points must not be executable by anon or PUBLIC (the migration revokes and re-grants explicitly).
select p.oid::regprocedure::text as function, has_function_privilege('anon', p.oid, 'execute') as anon_can_execute, has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'rpc_eaushadhi%' and has_function_privilege('anon', p.oid, 'execute') order by 1;

-- 5. Storage policies relied on by documents/QC (read-only listing; the migration does not alter them).
select policyname, cmd from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname ilike '%aushadhi%' order by 1;

-- 6. Closure review (2026-12-24): the preimages of the two verifier service wrappers and the readiness view that the migration REPLACES, captured read-only from production.
--    Every row must read MATCH before the cutover; DIFFERENT or MISSING stops it.
--    IMPORTANT (corrects the earlier A7 statement): the migration AMENDS these recorder policies (an actor responsibility check at the recording step), and the
--    LIVE Edge sources (QC verifier v1, support-document verifier v2, verify_jwt = true) do NOT call rpc_eaushadhi_require_responsibility_v1.
--    BOTH Edge functions must therefore be deployed after the SQL wrapper exists and before enforcement is switched on.
with exp(what, h) as (values
  ('public.rpc_eaushadhi_qc_report_record_byte_check_v1 prosrc', '47c056dd9e293f00f566bac1b2f8ee7f'),
  ('public.rpc_eaushadhi_support_doc_record_byte_check_v1 prosrc', '9015f9a47f65a11f14027e351c630d26'),
  ('regulatory.v_eaushadhi_server_readiness_v1 viewdef', '452eabf63896200f2126374e4548c3cf')),
live(what, h) as (
  select 'public.rpc_eaushadhi_qc_report_record_byte_check_v1 prosrc', md5(prosrc) from pg_proc where oid = to_regprocedure('public.rpc_eaushadhi_qc_report_record_byte_check_v1(uuid,uuid,uuid,text,text,bigint,boolean)')
  union all select 'public.rpc_eaushadhi_support_doc_record_byte_check_v1 prosrc', md5(prosrc) from pg_proc where oid = to_regprocedure('public.rpc_eaushadhi_support_doc_record_byte_check_v1(integer,bigint,uuid,uuid,text,text,bigint)')
  union all select 'regulatory.v_eaushadhi_server_readiness_v1 viewdef', md5(pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass)))
select e.what, case when l.h is null then 'MISSING' when l.h = e.h then 'MATCH' else 'DIFFERENT' end as state from exp e left join live l on l.what = e.what order by 1;

-- 7. The ACL of both recorder wrappers must be exactly postgres + service_role (no client grant), and the responsibility wrapper must not exist yet.
select p.oid::regprocedure::text as function, p.proacl::text as acl from pg_proc p
 where p.proname in ('rpc_eaushadhi_qc_report_record_byte_check_v1','rpc_eaushadhi_support_doc_record_byte_check_v1','rpc_eaushadhi_qc_report_byte_check_target_v1') order by 1;
select count(*) as responsibility_wrapper_exists_before_migration from pg_proc where proname = 'rpc_eaushadhi_require_responsibility_v1';
