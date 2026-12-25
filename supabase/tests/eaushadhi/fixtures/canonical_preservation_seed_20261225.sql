-- Stage 1 data-preservation seed: a faithful miniature of production's Product 262 (one registered approved copy with its storage object, one VERIFIED
-- stability preparation with its report, reservation, byte event and binding), plus products without evidence. Disposable databases only.
\ir scenario_helpers.sql
select test.seed_users();
select test.seed_product(262, 'Karpooradi Thailam', 'Ayurveda', 'Proprietary');
select test.seed_product(301, 'Preservation Classical', 'Ayurveda', 'Classical');
select test.seed_product(302, 'Preservation Proprietary B', 'Ayurveda', 'Proprietary');
do $s$
declare v_a bigint; v_n text := 'EAUSHADHI_P0262_KARPOORADI_THAILAM_APPROVED_PRODUCT_COPY_V01.pdf'; v_p text; v_sha text := encode(extensions.digest(convert_to('approved:262','UTF8'),'sha256'),'hex');
begin
  v_p := 'approved-product-copy/262/' || v_n;
  insert into storage.objects(bucket_id, name, version, metadata) values ('eaushadhi-evidence', v_p, 'v-approved', jsonb_build_object('size', 904982, 'mimetype', 'application/pdf'));
  insert into regulatory.document_asset(document_type, storage_bucket, storage_path, original_file_name, mime_type, file_size_bytes, content_sha256, generation_status, is_active, metadata_json, created_by)
    values ('APPROVED_PRODUCT_COPY', 'eaushadhi-evidence', v_p, v_n, 'application/pdf', 904982, v_sha, 'SOURCE', true, jsonb_build_object('registered_via', 'rpc_eaushadhi_register_approved_product_copy'), test.u('editor')) returning id into v_a;
  insert into regulatory.product_document(product_id, document_asset_id, document_purpose) values (262, v_a, 'APPROVED_PRODUCT_COPY');
end $s$;
select test.seed_qc(262, 'VERIFIED');
select test.seed_qc(301, 'PREPARING');
select test.seed_qc(301, 'PREPARING', null, true, false, 'S2');
