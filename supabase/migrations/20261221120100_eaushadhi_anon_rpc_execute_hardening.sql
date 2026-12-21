-- EA-SERVER-FINAL (2026-12-20): remove anonymous / PUBLIC EXECUTE from the 13 live rpc_eaushadhi_* functions found with
-- anon EXECUTE during read-only inspection. Candidate migration, NOT applied to production.
-- Each function is SECURITY DEFINER and re-checks public.rpc_eaushadhi_require_permission() internally, so anonymous
-- calls already fail at runtime; this removes the reachable surface (defence in depth). Additive; no function body or
-- signature changes. authenticated keeps EXECUTE (re-granted explicitly so removing PUBLIC cannot remove it).
-- Functions are resolved by name at run time so that a signature drift never makes this migration fail or widen grants.
do $h$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('rpc_eaushadhi_capture_portal_vocabulary','rpc_eaushadhi_document_upload_contract',
         'rpc_eaushadhi_pharmacological_action_options','rpc_eaushadhi_prefill_diseases_from_therapeutic_master',
         'rpc_eaushadhi_product_actions_get','rpc_eaushadhi_product_classification_options',
         'rpc_eaushadhi_product_classification_review_get','rpc_eaushadhi_product_classification_review_save',
         'rpc_eaushadhi_product_evidence_status','rpc_eaushadhi_product_review_get',
         'rpc_eaushadhi_promote_verified_formulation','rpc_eaushadhi_register_approved_product_copy',
         'rpc_eaushadhi_reopen_product_classification')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end
$h$;
