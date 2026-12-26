#!/usr/bin/env bash
# R3 part 3 (#641) local acceptance runner.  Disposable local cluster only.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
case "${PGHOST:-}" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST is not a local socket/loopback" >&2; exit 2;; esac
DB=r3_compaction_fixture; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
cd "$HERE"
# the stub section_v1 is not the production function: substitute its md5 for the production pin (the pin itself is proven against production in the dry run)
sed -n '1,/^\\ir :migration_sql/p' r3-compaction-641-acceptance.sql | head -n -1 > "$T/part1.sql"
psql -X -d $DB -v ON_ERROR_STOP=1 -q -f "$T/part1.sql" >/dev/null
MD5="$(psql -X -d $DB -Atc "select md5(pg_get_functiondef('periodic_private.section_v1(jsonb,jsonb,text,integer,integer,boolean)'::regprocedure))")"
sed "s/4deba97365d13ff50d718b973df7689f/$MD5/" "$ROOT/supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql" > "$T/migration.sql"
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
psql -X -d $DB -v ON_ERROR_STOP=1 -q -v migration_sql="$T/migration.sql" -v rollback_sql="$HERE/r3-compaction-641-rollback.sql" -f r3-compaction-641-acceptance.sql 2>&1 | grep -v "^SET$" | tail -30
