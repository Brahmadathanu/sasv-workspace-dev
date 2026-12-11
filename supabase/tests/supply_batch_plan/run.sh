#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."

test_dir=supabase/tests/supply_batch_plan
migration=supabase/migrations/20261211152000_supply_batch_plan_wip_chronology.sql
rollback=supabase/rollback-evidence/supply-batch-plan/rollback.sql
scratch_dir=$(mktemp -d)
trap 'rm -rf "$scratch_dir"' EXIT
psql_run=(psql -X -q -A -t -v ON_ERROR_STOP=1)

# Use a disposable PostgreSQL instance. Fixture roles are cluster-wide.
"${psql_run[@]}" -d postgres -c 'create database supply_plan_test'
export PGDATABASE=supply_plan_test
"${psql_run[@]}" -f "$test_dir/live_baseline.sql" -f "$test_dir/seed.sql"
"${psql_run[@]}" -f "$test_dir/catalog.sql" > "$scratch_dir/catalog.before"
"${psql_run[@]}" -f "$test_dir/operational_hash.sql" > "$scratch_dir/data.before"
"${psql_run[@]}" -f "$migration"
"${psql_run[@]}" -f "$test_dir/operational_hash.sql" > "$scratch_dir/data.migrated"
diff -u "$scratch_dir/data.before" "$scratch_dir/data.migrated"
"${psql_run[@]}" -f "$test_dir/cases.sql" > "$scratch_dir/cases"

wait_for_event() {
  local app="$1" kind="$2" found
  for (( retry=0; retry<80; retry++ )); do
    found=$("${psql_run[@]}" -c "select count(*) from pg_stat_activity where application_name='$app' and $kind")
    if [[ "$found" == "1" ]]; then return 0; fi
    sleep 0.05
  done
  return 1
}

# Prepare distinct headers for the mapping and application races.
"${psql_run[@]}" <<'SQL'
update public.batch_plan_headers set window_from='2034-03-01', window_to='2034-03-31' where id=41;
update public.batch_plan_batches set bmr_id=id where id in (41,42,43);
SQL

run_race() {
  local first_sql="$1" second_sql="$2" expected="$3" first_pid second_pid
  PGAPPNAME=supply_plan_first "${psql_run[@]}" -c "begin; $first_sql; select pg_sleep(2); commit" > "$scratch_dir/first" 2>&1 &
  first_pid=$!
  if ! wait_for_event supply_plan_first "wait_event = 'PgSleep'"; then
    cat "$scratch_dir/first"
    return 1
  fi
  PGAPPNAME=supply_plan_second "${psql_run[@]}" -c "$second_sql" > "$scratch_dir/second" 2>&1 &
  second_pid=$!
  wait_for_event supply_plan_second "wait_event_type = 'Lock'"
  wait "$first_pid" || { cat "$scratch_dir/first"; return 1; }
  if [[ -z "$expected" ]]; then
    wait "$second_pid" || { cat "$scratch_dir/second"; return 1; }
  else
    if wait "$second_pid"; then
      echo 'Unexpected success in the competing transaction' >&2
      return 1
    fi
    grep -F "$expected" "$scratch_dir/second"
  fi
}

run_race "update public.batch_plan_batches set bmr_id=40 where id=40" \
  "update public.batch_plan_headers set status='applied' where id=40" ""
run_race "update public.batch_plan_headers set status='applied' where id=41" \
  "update public.batch_plan_batches set bmr_id=null where id=41" 'applied (read-only)'
run_race "update public.batch_plan_headers set status='applied' where id=42" \
  "update public.batch_plan_headers set status='applied' where id=43" 'batch_plan_applied_window_no_overlap'

if "${psql_run[@]}" -c "begin isolation level repeatable read; update public.batch_plan_headers set status='applied' where id=6" > "$scratch_dir/rr" 2>&1; then
  echo 'Expected stale-snapshot application rejection' >&2
  exit 1
fi
grep -F 'Apply batch plans in a READ COMMITTED transaction' "$scratch_dir/rr"

"${psql_run[@]}" -f "$test_dir/operational_hash.sql" > "$scratch_dir/data.pre_rollback"
"${psql_run[@]}" -f "$rollback"
"${psql_run[@]}" -f "$test_dir/operational_hash.sql" > "$scratch_dir/data.rolled_back"
"${psql_run[@]}" -f "$test_dir/catalog.sql" > "$scratch_dir/catalog.rolled_back"
diff -u "$scratch_dir/data.pre_rollback" "$scratch_dir/data.rolled_back"
diff -u "$scratch_dir/catalog.before" "$scratch_dir/catalog.rolled_back"
"${psql_run[@]}" -c "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'; update public.batch_plan_headers set status='applied' where id=2"
echo 'Synthetic behavior, role boundaries, three concurrency races, and exact rollback passed.'

"${psql_run[@]}" -d postgres -c 'create database supply_plan_replay'
# Roles were created in the first fixture and are visible in both databases.
sed '/^create role /d' "$test_dir/live_baseline.sql" | "${psql_run[@]}" -d supply_plan_replay
"${psql_run[@]}" -d supply_plan_replay -f "$test_dir/live_replay.sql"
