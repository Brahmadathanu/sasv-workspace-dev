-- Rollback of the additive queue evidence contract: restores the live refresh function under its original name and drops the new columns.
DROP FUNCTION public.refresh_priority_queue_snapshot();
ALTER FUNCTION public.refresh_priority_queue_snapshot_legacy() RENAME TO refresh_priority_queue_snapshot;
GRANT EXECUTE ON FUNCTION public.refresh_priority_queue_snapshot() TO authenticated, service_role;
ALTER TABLE public.priority_queue_snapshot_current_month
  DROP COLUMN IF EXISTS rm_evidence_state, DROP COLUMN IF EXISTS pm_evidence_state, DROP COLUMN IF EXISTS evidence_lane,
  DROP COLUMN IF EXISTS rm_evidence_pending_lines, DROP COLUMN IF EXISTS pm_evidence_pending_lines, DROP COLUMN IF EXISTS evidence_contract;
