-- Independent read-only progress and protection check. Execute separately.
-- Reconstruct only the proven/anticipated R3 display transitions for approved deletion IDs 80,82,148.
-- The original full-period baseline digest must still match after exact transition validation.
WITH approved AS (
 SELECT unnest(ARRAY[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,55,56,57,58,59,62,63,64,65,67,68,69,70,71,72,73,74,79,80,81,82,83,84,86,87,88,89,90,91,92,93,94,95,96,98,99,102,103,104,107,108,110,111,112,113,114,115,116,117,118,119,120,121,124,125,126,127,128,147,148]::bigint[]) id
), protected AS (
 SELECT unnest(ARRAY[85,97,100,101,105,106,122,130,131,133,134,135,136,138,139,140,143,149,150,151,152,153,154,155,156,157,158]::bigint[]) id
), details AS (
 SELECT p.id,x.table_name,x.rows_for_run FROM protected p CROSS JOIN LATERAL costing_retention.fn_purge_run_preview(p.id) x
), period_normalized AS (
 SELECT s.period_start,
 CASE
   WHEN s.period_start IN ('2026-07-01','2026-08-01') AND l.detail_state IN ('PURGE_IN_PROGRESS','DETAILS_PURGED')
     THEN to_jsonb(s)||jsonb_build_object('displayed_run_id',l.refresh_run_id,'displayed_run_basis','LATEST_SUCCESS','display_state','DRAFT','display_label','DRAFT run '||l.refresh_run_id||' - not approved','display_label_v2','Draft run '||l.refresh_run_id||' - not for pricing')
   WHEN s.period_start='2026-10-01' AND l.detail_state IN ('PURGE_IN_PROGRESS','DETAILS_PURGED')
     THEN to_jsonb(s)||jsonb_build_object('newer_draft_run_id',148,'display_state','APPROVED_NEWER_DRAFT','display_label','Approved run 143 (newer DRAFT run 148 - not approved)')
   ELSE to_jsonb(s) END AS normalized,
 CASE
   WHEN s.period_start IN ('2026-07-01','2026-08-01') AND l.detail_state IN ('PURGE_IN_PROGRESS','DETAILS_PURGED')
     THEN s.displayed_run_id IS NULL AND s.displayed_run_basis IS NULL AND s.display_state='NO_SUCCESSFUL_RUN' AND s.display_label='No successful run' AND s.display_label_v2='No successful run' AND s.approved_run_id IS NULL
   WHEN s.period_start='2026-10-01' AND l.detail_state IN ('PURGE_IN_PROGRESS','DETAILS_PURGED')
     THEN s.displayed_run_id=143 AND s.approved_run_id=143 AND s.newer_draft_run_id IS NULL AND s.display_state='APPROVED' AND s.display_label='Approved run 143' AND s.is_latest_approved_period
   ELSE true END AS transition_valid
 FROM costing.v_costing_period_run_status s
 LEFT JOIN costing.costing_run_retention_ledger l ON l.refresh_run_id=CASE s.period_start WHEN '2026-07-01' THEN 80 WHEN '2026-08-01' THEN 82 WHEN '2026-10-01' THEN 148 ELSE NULL END
), checks AS (
 SELECT (SELECT count(*) FROM details)=1377 AND (SELECT count(*) FROM details WHERE rows_for_run IS NULL)=0 AND (SELECT md5(string_agg(id||':'||table_name||':'||coalesce(rows_for_run::text,'NULL'),',' ORDER BY id,table_name)) FROM details)='e17f7ea01bdb4714a535d46d834ce324' AS protected_counts_match,
 (SELECT md5(string_agg(to_jsonb(r)::text,',' ORDER BY r.id)) FROM costing.costing_refresh_run r JOIN protected p ON p.id=r.id)='7e57f4cb0a8ff89b6ae9ae5c26d0261b' AS protected_headers_match,
 (SELECT md5(string_agg(to_jsonb(e)::text,',' ORDER BY e.id)) FROM costing.governance_evidence_event e)='0f08b7ea11bc7d824d95538c06ada72e' AS governance_match,
 (SELECT md5(string_agg(to_jsonb(a)::text,',' ORDER BY a.id)) FROM costing.regional_marketing_evidence_acceptance a)='9658c9dfc37ae0b05c749bd3d7126465' AS regional_match,
 (SELECT md5(string_agg(to_jsonb(a)::text,',' ORDER BY a.id)) FROM costing.sales_allocation_quantity_driver_acceptance a)='afb73146c691bfeb63e4342b8ad33841' AS sales_match,
 (SELECT md5(string_agg(normalized::text,',' ORDER BY period_start)) FROM period_normalized)='8b0a95621ad78076b0f055dbf78652b3' AND (SELECT bool_and(transition_valid IS TRUE) FROM period_normalized) AS period_status_match
), progress AS (
 SELECT count(*) FILTER(WHERE l.detail_state='DETAILS_PURGED') completed_runs,
 count(*) FILTER(WHERE l.detail_state IS DISTINCT FROM 'DETAILS_PURGED') remaining_runs,
 array_agg(a.id ORDER BY a.id) FILTER(WHERE l.detail_state='PURGE_IN_PROGRESS') in_progress_ids
 FROM approved a LEFT JOIN costing.costing_run_retention_ledger l ON l.refresh_run_id=a.id
), totals AS (
 SELECT coalesce(sum(deleted_rows) FILTER(WHERE kind='STEP'),0) bulk_deleted_rows,
 count(*) FILTER(WHERE kind='FINAL') bulk_final_receipts
 FROM costing_retention.purge_step_receipt WHERE refresh_run_id IN (SELECT id FROM approved)
)
SELECT progress.*,totals.*,12615308-bulk_deleted_rows AS expected_remaining_rows,
 checks.*,
 (SELECT count(*) FROM costing.costing_refresh_run) AS run_headers,
 (SELECT count(*) FROM costing.governance_evidence_event) AS evidence_events,
 (SELECT count(*) FROM costing_retention.fn_purge_structural_blockers()) AS structural_blockers,
 (SELECT count(*) FROM costing.costing_refresh_run WHERE overall_status IN ('QUEUED','RUNNING')) AS active_refreshes,
 (SELECT count(*) FROM costing_retention.purge_step_receipt WHERE refresh_run_id<>123 AND refresh_run_id NOT IN (SELECT id FROM approved)) AS unauthorized_receipts,
 (SELECT pilot_run_id FROM costing_retention.retention_policy) AS selected_run,
 (SELECT purge_enabled FROM costing_retention.retention_policy) AS purge_enabled,
 (SELECT count(*) FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.roleid WHERE r.rolname='sasv_retention_executor' AND a.set_option) AS retained_set_grants,
 pg_database_size(current_database()) AS database_bytes,
 pg_wal_lsn_diff(pg_current_wal_insert_lsn(),'34D/B7535B0') AS wal_interval_bytes
FROM progress CROSS JOIN totals CROSS JOIN checks;
