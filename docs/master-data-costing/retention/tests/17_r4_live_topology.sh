#!/usr/bin/env bash
# Replay production FK topology with synthetic rows only.
set -euo pipefail
test "$PGDATABASE" = retention_r4_live_fixture
p=(psql -X -q -v ON_ERROR_STOP=1)
"${p[@]}" -f lib.sql -f ../candidates/R3_run_detail_availability.sql -f ../candidates/R3B_exact_run_read_guards_and_verification.sql
python3 - <<'PY' | "${p[@]}"
import json
from pathlib import Path

edges = json.loads(Path("../evidence/R4_LIVE_FK_TOPOLOGY_20261202.json").read_text())
assert len(edges) == 127
assert sum(parent == "costing_refresh_run" for _, parent, *_ in edges) == 66
for relation in sorted({child for child, *_ in edges} | {edge[1] for edge in edges}):
    print(f'CREATE TABLE IF NOT EXISTS costing."{relation}" (id bigint PRIMARY KEY);')
for number, (child, parent, constraint, key, ddl, covered, _) in enumerate(edges):
    assert ddl.startswith(f"FOREIGN KEY ({key}) REFERENCES costing.{parent}(id)")
    relation = f'costing."{child}"'
    print(f'ALTER TABLE {relation} ADD COLUMN IF NOT EXISTS "{key}" bigint;')
    print(f"""
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='{relation}'::regclass AND conname='{constraint}')
 THEN ALTER TABLE {relation} ADD CONSTRAINT "{constraint}" {ddl}; END IF;
END $$;""")
    if covered:
        print(f'CREATE INDEX fixture_cover_{number} ON {relation}("{key}");')
print("""
ALTER TABLE costing.sku_internal_loaded_cost_snapshot
 ADD COLUMN sku_id bigint, ADD COLUMN period_start date,
 ADD COLUMN internal_loaded_cost_per_sku numeric,
 ADD COLUMN internal_loaded_cost_status text, ADD COLUMN refreshed_at timestamptz;
""")
PY
"${p[@]}" <<'SQL'
SELECT t.as_user('00000000-0000-0000-0000-000000000001');
SET ROLE authenticated;
SELECT costing.rpc_accept_sales_allocation_quantity_driver_review(122,3,'Isolated topology fixture acceptance');
RESET ROLE;
SQL
"${p[@]}" -f ../candidates/R2C_drop_legacy_snapshot_fks.sql \
  -f ../operations/R2C_restore_legacy_fks.sql -f ../candidates/R2C_drop_legacy_snapshot_fks.sql \
  -f ../candidates/R4_guarded_purge.sql -f ../operations/R4_restore_preinstall.sql \
  -f ../candidates/R4_guarded_purge.sql
"${p[@]}" -f ../candidates/R4_LIVE_INDEX_CANDIDATES.sql
"${p[@]}" <<'SQL'
SET costing_retention.seed_reviewed_by='Production topology fixture';
\i ../candidates/R4_LIVE_ALLOWLIST_CANDIDATE.sql
DO $$
DECLARE b text;
BEGIN
 SELECT string_agg(blocker||' '||detail,E'\n') INTO b FROM costing_retention.fn_purge_structural_blockers();
 ASSERT b IS NULL, b;
 ASSERT (SELECT count(*) FROM pg_constraint k WHERE costing_retention.fn_is_pinned_cascade(k.oid))=3;
 ASSERT NOT EXISTS (
  SELECT 1 FROM costing_retention.fn_purge_order() p
  JOIN pg_constraint k ON k.confrelid=to_regclass(format('%I.%I',p.table_schema,p.table_name))
  JOIN costing_retention.fn_purge_order() c ON k.conrelid=to_regclass(format('%I.%I',c.table_schema,c.table_name))
  WHERE k.contype='f' AND c.ord>=p.ord
 ), 'purge order puts every child before its parent';
END $$;

CREATE TABLE costing.route_step_load_provenance_snapshot(refresh_run_id bigint PRIMARY KEY);
INSERT INTO costing.route_step_load_provenance_snapshot VALUES (152);
DO $$ BEGIN
 ASSERT EXISTS (SELECT 1 FROM costing_retention.fn_purge_run_blockers(152) WHERE blocker='IMMUTABLE_ROUTE_PROVENANCE');
END $$;

INSERT INTO costing.product_qc_workload_snapshot(id,refresh_run_id) VALUES(1001,80),(1002,80);
INSERT INTO costing.product_qc_method_workload_snapshot(id,refresh_run_id,product_workload_snapshot_id)
 VALUES(1001,80,1001),(1002,122,1002);
DO $$ BEGIN
 ASSERT EXISTS (SELECT 1 FROM costing_retention.fn_purge_run_blockers(80) WHERE blocker='CROSS_RUN_REFERENCE');
 PERFORM t.fails('SELECT costing_retention.purge_run_step(80,1)','CROSS_RUN_REFERENCE');
END $$;
DELETE FROM costing.product_qc_workload_snapshot WHERE id=1002;
DO $$ BEGIN
 ASSERT NOT EXISTS (SELECT 1 FROM costing.product_qc_method_workload_snapshot WHERE id=1002);
END $$;
UPDATE costing_retention.retention_policy SET pilot_run_id=80;
\o /dev/null
SELECT costing_retention.purge_run_step(80,1);
SELECT costing_retention.purge_run_step(80,1);
SELECT costing_retention.purge_run_step(80,1);
\o
DO $$ BEGIN
 ASSERT (SELECT (detail_state,retention_decision) FROM costing.costing_run_retention_ledger WHERE refresh_run_id=80)=('DETAILS_PURGED'::text,'RETAIN'::text);
 ASSERT (SELECT count(*) FROM costing_retention.purge_step_receipt WHERE refresh_run_id=80 AND kind='STEP' AND deleted_rows=1)=2;
 ASSERT (SELECT count(DISTINCT transaction_id) FROM costing_retention.purge_step_receipt WHERE refresh_run_id=80)=3;
END $$;
\echo PASS 17_r4_live_topology
SQL
