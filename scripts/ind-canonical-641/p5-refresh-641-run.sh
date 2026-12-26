#!/usr/bin/env bash
# P5 (#641) local acceptance: fixture, migration, checks, concurrent reader, rollback, re-apply.  Disposable local cluster only.
# Usage: PGHOST=127.0.0.1 PGPORT=.. PGUSER=postgres p5-refresh-641-run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
case "${PGHOST:-}" in /*|localhost|127.0.0.1|::1) ;; *) echo "REFUSED: PGHOST is not a local socket/loopback" >&2; exit 2;; esac
DB=p5_refresh_fixture; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
MIG="$ROOT/supabase/migrations/20261228100000_material_refresh_sequence_641.sql"
q() { psql -X -d $DB -v ON_ERROR_STOP=1 -q "$@"; }
one() { psql -X -d $DB -v ON_ERROR_STOP=1 -Atc "$1" | tr -d '\r'; }
psql -X -d postgres -v ON_ERROR_STOP=1 -qc "DROP DATABASE IF EXISTS $DB" -c "DROP ROLE IF EXISTS authenticated" -c "CREATE DATABASE $DB"
q -f "$HERE/p5-refresh-641-fixture.sql" >/dev/null
# the guard must refuse a database whose functions are not the pinned ones
if q -1 -f "$MIG" >"$T/guard.log" 2>&1; then echo "P5 FAIL: unpinned pre-image accepted"; exit 1; fi
grep -q 'not the pinned production definition' "$T/guard.log" || { cat "$T/guard.log"; exit 1; }
cp "$MIG" "$T/mig.sql"
while IFS='|' read -r sig pin; do
  here="$(one "select md5(pg_get_functiondef('$sig'::regprocedure))")"
  sed -i "s/$pin/$here/" "$T/mig.sql"
done < <(grep -oE '"[a-z_]+\.[a-z_]+\([^"]*\)":"[0-9a-f]{32}"' "$MIG" | sed -E 's/^"([^"]+)":"([0-9a-f]{32})"$/\1|\2/')
PRE_DEFS="$(one "select md5(string_agg(pg_get_functiondef(p)||coalesce((select proacl::text from pg_proc where oid=p),''),'' order by p::text)) from unnest(array['public.refresh_after_rm_allocation()'::regprocedure,'app_private.ei_alerts_reporting_signals(timestamptz)'::regprocedure]) p")"
PRE_CRON="$(one "select md5(string_agg(jobname||schedule||command||active::text,'' order by jobname)) from cron.job")"
q -1 -f "$T/mig.sql" >/dev/null
q -f "$HERE/p5-refresh-641-acceptance.sql" 2>&1 | grep -E 'ok |FAIL|ERROR|PASS' | sed 's/^psql:.*NOTICE:  //'

# 8: readers during a run see the complete previous set and are not blocked
q -c "update public.tally_plm_stock_snapshot set qty_value=qty_value+1; insert into public.fixture_fault values('blockers','sleep'); update public.fixture_queue_source set label='batch one changed'"
BEFORE="$(one "select (select label from app_private.mv_production_priority_queue_current_month)||'/'||(select max(generation_id) from app_private.material_refresh_generation)||'/'||(select sum(v) from public.rm_reservation_snapshot_current_month)")"
one "select app_private.material_refresh_tick()->>'outcome'" >"$T/bg.log" &
sleep 1.2
DURING="$(psql -X -d $DB -v ON_ERROR_STOP=1 -Atc "set lock_timeout='500ms'; select (select label from app_private.mv_production_priority_queue_current_month)||'/'||(select max(generation_id) from app_private.material_refresh_generation)||'/'||(select sum(v) from public.rm_reservation_snapshot_current_month)" | tail -1 | tr -d '\r')"
SECOND="$(one "select app_private.material_refresh_tick()->>'outcome'")"
wait
[ "$BEFORE" = "$DURING" ] || { echo "P5 FAIL: reader saw '$DURING' instead of '$BEFORE'"; exit 1; }
[ "$SECOND" = "SKIPPED_IN_PROGRESS" ] || { echo "P5 FAIL: overlapping run was '$SECOND'"; exit 1; }
grep -q PUBLISHED "$T/bg.log" || { echo "P5 FAIL: background run"; cat "$T/bg.log"; exit 1; }
echo "ok readers during a run see the previous complete set; a second run is refused"
q -c "delete from public.fixture_fault"

q -1 -f "$HERE/p5-refresh-641-rollback.sql" >/dev/null
POST_DEFS="$(one "select md5(string_agg(pg_get_functiondef(p)||coalesce((select proacl::text from pg_proc where oid=p),''),'' order by p::text)) from unnest(array['public.refresh_after_rm_allocation()'::regprocedure,'app_private.ei_alerts_reporting_signals(timestamptz)'::regprocedure]) p")"
POST_CRON="$(one "select md5(string_agg(jobname||schedule||command||active::text,'' order by jobname)) from cron.job")"
[ "$PRE_DEFS" = "$POST_DEFS" ] && [ "$PRE_CRON" = "$POST_CRON" ] || { echo "P5 FAIL: rollback did not restore"; exit 1; }
[ "$(one "select count(*) from pg_class where relname like 'material_refresh%'")" = "0" ] || { echo "P5 FAIL: objects left"; exit 1; }
q -1 -f "$T/mig.sql" >/dev/null
echo "P5_ROLLBACK_AND_REAPPLY_PASS"
