#!/usr/bin/env bash
# Runs on a disposable PostgreSQL server (PGHOST, PGPORT, PGUSER). Fixture roles are cluster-wide.
set -euo pipefail
cd "$(dirname "$0")/../../.."
t=supabase/tests/supply_overrides
m=supabase/migrations/20261230091736_supply_overrides_apply_reliability.sql
r=supabase/rollback-evidence/supply-overrides/rollback.sql
q=(psql -X -q -A -t -v ON_ERROR_STOP=1)
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
catalog="select p.oid::regprocedure::text, p.proacl, p.proowner::regrole, p.prosecdef, md5(pg_get_functiondef(p.oid)) from pg_proc p where proname in ('apply_manual_plan_set','apply_production_overrides','rollback_manual_plan_apply') union all select c.oid::regclass::text, c.relacl, c.relowner::regrole, false, md5(pg_get_viewdef(c.oid)) from pg_class c where relname like 'v_product_bulk%' order by 1"

"${q[@]}" -d postgres -c 'create database supply_overrides_test'
export PGDATABASE=supply_overrides_test
"${q[@]}" -f $t/live_baseline.sql -f $t/as_user.sql
"${q[@]}" -c "$catalog" > "$out/before"
# A plan for every one of the 430 bulk products, applied and applied again as an editor with the live 8 s limit; rolled back.
timed() {
  "${q[@]}" -c '\timing on' -c "begin; set local statement_timeout = '8s'" \
    -c "insert into manual_plan_sets (id, title) values (92, 'Load'); insert into manual_plan_lines (set_id, product_id, month_start, proposed_qty) select 92, product_id, month_start, product_id % 90 from v_product_bulk_consolidated where month_start = '2027-01-01' and product_id > 100" \
    -c "select 'first apply ' || as_user(1, 'select * from apply_manual_plan_set(92,null,null,0)')" \
    -c "select 'second apply ' || as_user(1, 'select * from apply_manual_plan_set(92,null,null,0)')" \
    -c "select 'overrides ' || count(*) from production_qty_overrides where is_active" -c "rollback" | grep -A1 -E '^(first|second|overrides)' | grep -v '^--' | paste -d' ' - - | sed "s/^/$1: /"
}
timed before
"${q[@]}" -f $t/old_defects.sql > /dev/null
"${q[@]}" -f $m
"${q[@]}" -c "$catalog" > "$out/after"
diff <(cut -d'|' -f1-4 "$out/before") <(cut -d'|' -f1-4 "$out/after")   # signatures, grants, owner and caller rights unchanged
if "${q[@]}" -f $m > "$out/again" 2>&1; then echo 'The guard accepted an unreviewed version' >&2; exit 1; fi
grep -q 'is not the reviewed version' "$out/again"
timed after | tee "$out/load"
grep -q 'first apply ok' "$out/load"; grep -q 'second apply ok' "$out/load"; grep -q 'overrides 430' "$out/load"
"${q[@]}" -f $t/cases.sql > /dev/null

# Two applies at once: the second waits, both succeed, and the last one rules.
"${q[@]}" -c "update manual_plan_lines set month_start='2027-01-01', proposed_qty=5 where set_id=30; insert into manual_plan_lines (set_id,product_id,month_start,proposed_qty) values (23,1,'2027-01-01',300)"
"${q[@]}" -c "begin; select as_user(1,'select * from apply_manual_plan_set(23,null,null,0)'); select pg_sleep(2); commit" > "$out/one" & one=$!
sleep 0.7
"${q[@]}" -c "select as_user(1,'select * from apply_manual_plan_set(30,null,null,0)')" > "$out/two"
wait $one
grep -qx ok "$out/one"; grep -qx ok "$out/two"
"${q[@]}" -c "select expect('concurrent applies: last one rules', fin(1,'2027-01-01'), 5::numeric), expect('and the first is draft', status(23), 'draft')" > /dev/null

"${q[@]}" -f $r
"${q[@]}" -c "$catalog" > "$out/restored"
diff "$out/before" "$out/restored"
echo 'Supply Overrides: old defects shown, migration, behaviour, permissions, concurrency and exact rollback passed.'
