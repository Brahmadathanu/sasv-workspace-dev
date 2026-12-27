#!/usr/bin/env bash
# R09 multi-session concurrency tests. Requires the fixture DB built by run_wp03_local.sh (committed data, real sessions).
set -uo pipefail
export PGDATABASE=${FX_DB:-wp03_fx}; FAIL=0
export PGOPTIONS="-c client_min_messages=warning"
q(){ psql -X -Atq -v ON_ERROR_STOP=1 "$@"; }
ok(){ echo "PASS: $1"; }; bad(){ echo "FAIL: $1"; FAIL=1; }
now_ms(){ date +%s%3N; }
cm="date_trunc('month',current_date)::date"
# committed seed data (no t schema outside the regression transaction -> plain SQL)
q <<SQL
TRUNCATE public.fx_pm_raw, public.fx_rm_raw, public.pm_blockers_snapshot_current_month, public.rm_blockers_snapshot_current_month, public.pm_issue_priority_snapshot_current_month, public.rm_issue_priority_snapshot_current_month, public.rm_unassigned_issues_snapshot_current_month;
INSERT INTO public.fx_pm_raw (month_start,product_id,batch_number,pm_stock_item_id,pm_name,pm_uom,remaining_pm_qty,total_risk_reduction_units,last_issue_date)
 SELECT $cm, 1+g%5, 'B'||(g%4), 1+g%7, 'PM'||(1+g%7), 'NOS', 10+g, 5+g, current_date FROM generate_series(1,60) g;
INSERT INTO public.fx_rm_raw (month_start,product_id,batch_number,rm_stock_item_id,rm_name,rm_uom,remaining_rm_qty,total_risk_reduction_units,rm_blocker_class,last_issue_voucher_date,batch_id)
 SELECT $cm, 1+g%5, 'B'||(g%4), 1+g%7, 'RM'||(1+g%7), 'KG', 10+g, 5+g, (ARRAY['RM_SHORTAGE','RM_UNASSIGNED_ISSUE','RM_STOCK_EVIDENCE_REVIEW'])[1+g%3], current_date, g FROM generate_series(1,90) g;
SQL
adv(){ q -c "select count(*) from pg_locks where locktype='advisory'"; }
expect_state(){ # aggregates equal a fresh evaluation of the canonical views (excluding refreshed_at)
 q -c "select (select count(*) from ((select month_start,pm_stock_item_id,pm_name,pm_uom,blocked_batch_count,total_remaining_pm_qty,total_risk_unlocked_units,risk_per_pm_qty from public.pm_issue_priority_snapshot_current_month except all select * from public.v_pm_issue_priority_current_month) union all (select * from public.v_pm_issue_priority_current_month except all select month_start,pm_stock_item_id,pm_name,pm_uom,blocked_batch_count,total_remaining_pm_qty,total_risk_unlocked_units,risk_per_pm_qty from public.pm_issue_priority_snapshot_current_month)) a)
  + (select count(*) from ((select month_start,rm_stock_item_id,rm_name,rm_uom,blocked_batch_count,total_remaining_rm_qty,total_risk_share_units,risk_share_per_rm_qty from public.rm_issue_priority_snapshot_current_month except all select * from public.v_rm_issue_priority_current_month) union all (select * from public.v_rm_issue_priority_current_month except all select month_start,rm_stock_item_id,rm_name,rm_uom,blocked_batch_count,total_remaining_rm_qty,total_risk_share_units,risk_share_per_rm_qty from public.rm_issue_priority_snapshot_current_month)) b)
  + (select count(*) from ((select month_start,rm_stock_item_id,rm_name,rm_uom,affected_batches,total_risk_locked_units,last_issue_voucher_date from public.rm_unassigned_issues_snapshot_current_month except all select * from public.v_rm_unassigned_issues_current_month) union all (select * from public.v_rm_unassigned_issues_current_month except all select month_start,rm_stock_item_id,rm_name,rm_uom,affected_batches,total_risk_locked_units,last_issue_voucher_date from public.rm_unassigned_issues_snapshot_current_month)) c)"; }

# C1: job40 holds (4s source); job41 starts 1s later -> must WAIT on the shared publication lock, then both succeed
( q -c "set fx.sleep='4'; select public.refresh_blocker_snapshots_current_month()" >/dev/null; echo A_done > /tmp/c1a ) & 
sleep 1; t0=$(now_ms)
( q -c "select public.refresh_execution_gate_snapshots_current_month()" >/dev/null; echo $(( $(now_ms)-t0 )) > /tmp/c1b ) &
sleep 1.5; w=$(q -c "select count(*) from pg_locks where locktype='advisory' and not granted"); wait
el=$(cat /tmp/c1b)
[ "$w" = "1" ] && ok "C1 job41 waits (1 ungranted advisory lock observed) while job40 publishes" || bad "C1 expected 1 waiter, saw $w"
[ "$el" -ge 2500 ] && ok "C1 job41 completed after job40 released the shared lock (elapsed ${el}ms)" || bad "C1 job41 did not wait (elapsed ${el}ms)"
[ "$(expect_state)" = "0" ] && ok "C1 aggregates consistent with canonical views after concurrent run" || bad "C1 aggregates inconsistent"
[ "$(adv)" = "0" ] && ok "C1 no advisory locks leaked" || bad "C1 leaked locks"

# C2: concurrent job40 + job40 -> second returns immediately (existing skip contract), no error
( q -c "set fx.sleep='4'; select public.refresh_blocker_snapshots_current_month()" >/dev/null ) &
sleep 1; t0=$(now_ms); q -c "select public.refresh_blocker_snapshots_current_month()" >/dev/null; el=$(( $(now_ms)-t0 )); wait
[ "$el" -lt 1500 ] && ok "C2 second concurrent job40 skips immediately (${el}ms)" || bad "C2 second job40 blocked ${el}ms"

# C3: job41 holds, job40 starts -> job40 waits for shared lock then completes
( q -c "set fx.sleep='4'; select public.refresh_execution_gate_snapshots_current_month()" >/dev/null ) &
sleep 1; t0=$(now_ms); q -c "select public.refresh_blocker_snapshots_current_month()" >/dev/null; el=$(( $(now_ms)-t0 )); wait
[ "$el" -ge 2000 ] && ok "C3 job40 waited for in-flight job41 (${el}ms)" || bad "C3 job40 did not wait (${el}ms)"
[ "$(expect_state)" = "0" ] && ok "C3 aggregates consistent" || bad "C3 aggregates inconsistent"

# C4: freshness ordering. job40 reads OLD source, source changes+commits while it publishes, job41 queued behind it recomputes from NEW source -> last publisher is newest
( q -c "set fx.sleep='4'; select public.refresh_blocker_snapshots_current_month()" >/dev/null ) &
sleep 1; q -c "update public.fx_rm_raw set remaining_rm_qty=remaining_rm_qty+1000, total_risk_reduction_units=total_risk_reduction_units+50; update public.fx_pm_raw set remaining_pm_qty=remaining_pm_qty+1000"
( q -c "select public.refresh_execution_gate_snapshots_current_month()" >/dev/null ) &
wait
[ "$(expect_state)" = "0" ] && ok "C4 final aggregates reflect the NEWEST source (queued writer recomputed after waiting; no stale overwrite)" || bad "C4 stale aggregate published over newer data"

# C5: both jobs started simultaneously 20x (no deadlock / error / leak)
errs=0; for i in $(seq 1 20); do
 ( q -c "select public.refresh_blocker_snapshots_current_month()" >/dev/null 2>/tmp/e1_$i ) & ( q -c "select public.refresh_execution_gate_snapshots_current_month()" >/dev/null 2>/tmp/e2_$i ) & wait
 [ -s /tmp/e1_$i ] || [ -s /tmp/e2_$i ] && errs=$((errs+1)); done
[ $errs -eq 0 ] && ok "C5 20 simultaneous 40+41 launches: zero errors/deadlocks" || bad "C5 $errs launches errored"
[ "$(expect_state)" = "0" ] && ok "C5 aggregates consistent after race loop" || bad "C5 inconsistent"
[ "$(adv)" = "0" ] && ok "C5 no advisory locks leaked" || bad "C5 leaked locks"

# C6: shared lock held >60s by an external session -> job41 fails cleanly with 55P03 after ~60s, state unchanged, previous snapshot kept
h=$(q -c "select md5(string_agg(x::text,'|' order by x::text)) from (select * from public.pm_issue_priority_snapshot_current_month union all select month_start,rm_stock_item_id,rm_name,rm_uom,blocked_batch_count,total_remaining_rm_qty,total_risk_share_units,risk_share_per_rm_qty,refreshed_at from public.rm_issue_priority_snapshot_current_month) x")
( q -c "begin; select pg_advisory_xact_lock(hashtext('sasv.blocker_aggregate_publication')); select pg_sleep(66); commit" >/dev/null ) &
sleep 1; t0=$(now_ms); st=$(psql -X -Atq -c "select public.refresh_execution_gate_snapshots_current_month()" 2>&1 | grep -o 'lock timeout\|canceling statement due to lock timeout' | head -1); el=$(( $(now_ms)-t0 )); wait
[ -n "$st" ] && [ $el -ge 58000 ] && [ $el -le 70000 ] && ok "C6 bounded wait: job41 raised lock timeout after ${el}ms" || bad "C6 expected lock timeout ~60s, got '$st' after ${el}ms"
h2=$(q -c "select md5(string_agg(x::text,'|' order by x::text)) from (select * from public.pm_issue_priority_snapshot_current_month union all select month_start,rm_stock_item_id,rm_name,rm_uom,blocked_batch_count,total_remaining_rm_qty,total_risk_share_units,risk_share_per_rm_qty,refreshed_at from public.rm_issue_priority_snapshot_current_month) x")
[ "$h" = "$h2" ] && ok "C6 snapshot untouched by the timed-out call" || bad "C6 snapshot changed"
[ "$(adv)" = "0" ] && ok "C6 no advisory locks leaked" || bad "C6 leaked locks"
grep -qi deadlock /var/tmp/pgfx/pg.log && bad "deadlock reported in server log" || ok "server log: zero deadlocks"
[ $FAIL -eq 0 ] && echo "ALL CONCURRENCY ASSERTIONS PASSED" || { echo "CONCURRENCY FAILURES"; exit 1; }
