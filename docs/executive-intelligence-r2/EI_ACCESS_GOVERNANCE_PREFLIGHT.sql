-- Read-only aggregate and catalog checks. Run as the governed database reviewer.
BEGIN TRANSACTION READ ONLY;

-- Expected result: all three registered targets exist and no candidate key collides.
SELECT key,kind,is_assignable FROM public.permission_targets
WHERE key IN ('module:executive-mis-dashboard','role:ei-debtor-kyc','role:ei-debtor-commercial')
   OR key IN (
     'role:ei-lens-overview','role:ei-lens-materials','role:ei-lens-finished-goods',
     'role:ei-lens-production','role:ei-lens-sales','role:ei-lens-finance','role:ei-lens-alerts',
     'role:ei-debtor-lifecycle','role:ei-debtor-master','role:ei-debtor-identity','role:ei-debtor-audit','role:ei-export'
   )
ORDER BY key;

-- Counts by legacy effective capability. The rollback rehearsal returns the
-- exact per-target mode counts from the migration's canonical INSERT.
WITH legacy AS (
  SELECT user_id,can_view,can_edit,
    public.app_has_permission_core(user_id,'role:ei-debtor-kyc','view')
      OR public.app_has_permission_core(user_id,'role:ei-debtor-kyc','edit') AS kyc,
    public.app_has_permission_core(user_id,'role:ei-debtor-kyc','edit') AS kyc_edit,
    public.app_has_permission_core(user_id,'role:ei-debtor-commercial','view')
      OR public.app_has_permission_core(user_id,'role:ei-debtor-commercial','edit') AS commercial
  FROM public.user_permissions_canonical WHERE target='module:executive-mis-dashboard'
)
SELECT
  count(*) FILTER (WHERE can_view AND NOT can_edit) AS module_view_only,
  count(*) FILTER (WHERE can_view AND can_edit) AS module_full_use,
  count(*) FILTER (WHERE can_edit AND NOT can_view) AS anomalous_edit_only,
  count(*) FILTER (WHERE can_view AND kyc AND NOT kyc_edit) AS kyc_view_only,
  count(*) FILTER (WHERE can_view AND kyc_edit) AS kyc_full_use,
  count(*) FILTER (WHERE can_view AND commercial) AS existing_commercial,
  count(*) FILTER (WHERE can_view AND (kyc OR commercial)) AS eligible_audit_view
FROM legacy;

SELECT version();
SELECT
  (SELECT count(*) FROM public.ei_debtor) AS identities,
  (SELECT count(*) FROM public.ei_debtor_kyc) AS profiles,
  (SELECT count(*) FROM public.ei_debtor_kyc WHERE lifecycle_status='ACTIVE') AS active_profiles,
  (SELECT count(*) FROM public.ei_debtor_classification) AS classifications;
SELECT report_date, group_name, count(*) AS bills,count(DISTINCT party_name) AS parties,
  sum(outstanding_amount_tally_value) AS signed_total
FROM public.v_mis_finance_outstanding_detail
GROUP BY report_date,group_name ORDER BY report_date,group_name;

-- Pin the affected ACL/RLS shapes before rehearsal. Review the private helpers
-- and the public view owners alongside the originating module tests.
SELECT n.nspname,c.relname,c.relkind,c.relrowsecurity,c.reloptions,c.relacl
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','app_private') AND c.relkind IN ('r','v','m')
  AND c.relname ~ '^(v_mis_|v_ei_|v_sdv_|ei_debtor|tally_.*snapshot$|sku_stock_snapshot$|mv_mis_|sales_monthly$|mv_tally_fg_transfer_snapshot_latest$)'
ORDER BY n.nspname,c.relname;
SELECT schemaname,tablename,policyname,cmd,roles,qual,with_check FROM pg_policies
WHERE schemaname='public' AND tablename ~ '^(ei_debtor|tally_|sku_stock_snapshot$|permission_targets$|sales_item_scope$|user_permissions_canonical$)'
ORDER BY tablename,policyname;
SELECT n.nspname,p.oid::regprocedure,p.prosecdef,p.proconfig,p.proacl
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname IN ('public','app_private') AND p.proname ~ '^(ei_|get_mis_|refresh_sales|sales_item_scope|set_user_access_by_email_key$|revoke_user_access$)'
ORDER BY n.nspname,p.proname,p.oid;
ROLLBACK;
