-- e-Aushadhi documents: stored file names carry no version or study number. The version moves into the folder (a report already has its study folder), so uniqueness rules are unchanged.
-- Existing files and reservations are not renamed.
alter table regulatory.eaushadhi_qc_report_reservation drop constraint eaushadhi_qc_report_reservation_expected_file_name_check;
alter table regulatory.eaushadhi_qc_report_reservation add constraint eaushadhi_qc_report_reservation_expected_file_name_check check (
     (naming_epoch = 1 and document_kind = 'STABILITY_REPORT' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_QC_TEST_REPORT_V[0-9]+[.]pdf$')
  or (naming_epoch = 2 and document_kind = 'STABILITY_REPORT' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_STABILITY_REPORT(_S[0-9]{2,}_V[0-9]{2,})?[.]pdf$')
  or (naming_epoch = 2 and document_kind = 'APPROVED_PRODUCT_COPY' and expected_file_name ~ '^EAUSHADHI_P[0-9]+_[A-Z0-9_]+_APPROVED_PRODUCT_COPY(_V[0-9]{2,})?[.]pdf$'));

do $mig$
declare
  procedure_name text; d text; o text; n text;
  patches text[][] := array[
    ['regulatory.eaushadhi_document_name_v1', $a$_APPROVED_PRODUCT_COPY_V%s.pdf', lpad(p_product_id::text, 4, '0'), v_slug, lpad(p_version_no::text, 2, '0'))$a$, $b$_APPROVED_PRODUCT_COPY.pdf', lpad(p_product_id::text, 4, '0'), v_slug)$b$],
    ['regulatory.eaushadhi_document_name_v1', $a$_STABILITY_REPORT_S%s_V%s.pdf', lpad(p_product_id::text, 4, '0'), v_slug, lpad(p_study_no::text, 2, '0'), lpad(p_version_no::text, 2, '0'))$a$, $b$_STABILITY_REPORT.pdf', lpad(p_product_id::text, 4, '0'), v_slug)$b$],
    ['regulatory.eaushadhi_approved_copy_reserve_v1', $a$'APPROVED_PRODUCT_COPY', p_product_id, null, v_file);$a$, $b$'APPROVED_PRODUCT_COPY', p_product_id, null, 'v' || v_version || '/' || v_file);$b$],
    ['regulatory.eaushadhi_qc_report_reserve_v1', $a$'STABILITY_REPORT', p_product_id, p_preparation_id, v_file);$a$, $b$'STABILITY_REPORT', p_product_id, p_preparation_id, 'v' || v_version || '/' || v_file);$b$]];
  i int;
begin
  for i in 1 .. array_length(patches, 1) loop
    d := pg_get_functiondef(patches[i][1]::regproc); o := patches[i][2]; n := patches[i][3];
    if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'PATCH_TARGET_MISSING in %', patches[i][1]; end if;
    execute replace(d, o, n);
  end loop;
end
$mig$;
