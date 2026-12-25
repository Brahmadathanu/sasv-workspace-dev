-- STORAGE BUCKET LIMITS — canonical documents, Stage 1 companion. 2026-12-25.
-- *** NOT APPLIED. Requires its own explicit production approval (storage configuration change). Apply only AFTER the Stage 1 migration and the
-- *** Edge verifier deployment, and only when no legacy-client upload of a JPEG/PNG or of a file over 2 MiB is still expected (see the audit below).
--
-- Target state (specification revision 6, "one server constant, PDF only"):
--   storage.buckets 'eaushadhi-evidence': file_size_limit = 2097152 (2 MiB), allowed_mime_types = {application/pdf}
-- Present state (measured read-only 2026-12-25): file_size_limit 20971520, allowed_mime_types {application/pdf, image/jpeg, image/png}; 2 objects (both PDF, 904 982 B and 1 723 549 B).
--
-- CONSUMER AUDIT (every reader/writer of the bucket in this repository at origin/main 9e241a0e plus this branch):
--   1. Approved product copy  — canonical kind. Stage 1 freezes the legacy upload contract, so no new JPEG/PNG approved copy can be registered; the
--      one existing copy is a PDF. Stage 2 client uploads PDF only.
--   2. Stability report       — canonical kind. PDF only, 2 MiB since the original QC report mechanism; unchanged.
--   3. Supporting document (document_type OTHER, rpc_eaushadhi_register_supporting_document_v1, up to 20 MiB, image types allowed) — a DORMANT
--      path: zero production rows (document_asset holds exactly two rows), no client in this repository calls it as a governed workflow, and it is
--      retired in Stage 3. This change only narrows an unused path; nothing legitimate depends on it. If the owner wishes to keep it alive instead,
--      do NOT apply this file; raise it before Stage 3.
--   4. Electron approved-copy-resolve.js (reads) and qc-report-upload.js (writes the QC report PDF) — PDF only; unaffected.
--   5. public/shared/js/eaushadhi-review-helpers.js EVIDENCE_ALLOWED_* (client-side pre-check still allows jpg/png): tightened by the Stage 2 client;
--      until then a JPEG/PNG chosen in the old client is refused by the freeze (approved copy) or by this bucket rule — a visible refusal, never a silent loss.
--   No other bucket consumer exists; no non-e-Aushadhi module uses this bucket.
--
-- Pre-flight (read-only): the statement below must return 2 objects, all PDF, all <= 2 097 152 bytes, before this file may be applied.
--   select count(*), count(*) filter (where metadata->>'mimetype' <> 'application/pdf'), count(*) filter (where (metadata->>'size')::bigint > 2097152)
--     from storage.objects where bucket_id = 'eaushadhi-evidence';   -- expected 2 | 0 | 0  (the largest object, 1 723 549 B, is under 2 MiB)
--
-- Rollback: restore the previous values (second statement, commented).

update storage.buckets
   set file_size_limit = 2097152,
       allowed_mime_types = array['application/pdf']
 where id = 'eaushadhi-evidence';

-- rollback to the present state:
-- update storage.buckets set file_size_limit = 20971520, allowed_mime_types = array['application/pdf','image/jpeg','image/png'] where id = 'eaushadhi-evidence';
