-- Rollback for 20261219090100: restores the pre-change MAINTAIN grant observed on 2026-12-19 (authenticated and service_role).
GRANT MAINTAIN ON TABLE app_private.mv_tally_fg_transfer_snapshot_latest TO authenticated, service_role;
