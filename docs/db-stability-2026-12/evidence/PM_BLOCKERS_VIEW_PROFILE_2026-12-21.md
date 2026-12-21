# Evidence — `v_pm_blockers_priority_batches_current_month` profile (2026-12-21 00:35–00:37 UTC)

**What this is:** the filtered output captured from one bounded production probe. **The full 5,681-line `EXPLAIN (ANALYZE, BUFFERS)` plan was NOT retained** — the probe printed only 45 selected lines (spill, buffers, sort keys, hash batches, scans). Re-capturing the full plan is deferred to the owner's 09:00 IST acceptance window (no further production profiling before then).

**Probe:** `SET LOCAL statement_timeout='60s'`; `EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF, SUMMARY ON) SELECT * FROM public.v_pm_blockers_priority_batches_current_month WHERE month_start = date_trunc('month', current_date)::date` — read-only, finished well inside the timeout (whole probe ≈ 70 s). Pre-checks: no cron running, no session active > 5 s, ETL queue empty, no startup timeouts/failures in 30 min, job 72 OK, no restart. Post-check: healthy, no side effects. Execution Time was beyond the 45-line cap and was **not captured**.

## Captured lines (verbatim, in plan order; `Buffers` lines repeat per node)
```
plan lines total: 5681
Buffers: shared hit=571557 read=2641 dirtied=30, temp read=13001 written=20087
->  Merge Join (actual rows=1412 loops=1)
Buffers: shared hit=534884 read=2610, temp read=13001 written=20087
Sort Key: q.product_id, q.batch_number
Buffers: shared hit=430771 read=2530, temp read=10635 written=16752
Sort Key: (CASE WHEN (c.is_rm_ok_for_stage AND c.is_pm_ok) THEN 1 WHEN (c.is_rm_ok_for_stage AND c.is_pm_blocked) THEN 2 ELSE 3 END), (COALESCE(COALES…
Buffers: shared hit=430768 read=2530, temp read=10635 written=16752
->  Hash Left Join (actual rows=1343 loops=1)
Buffers: shared hit=32844, temp read=548 written=963
->  Seq Scan on products p_1 (actual rows=1343 loops=1)
Buckets: 1024  Batches: 1  Memory Usage: 29kB
->  Sort (actual rows=1109 loops=1)            Sort Key: ps_1.product_id
->  Hash Join (actual rows=1109 loops=1)
->  Subquery Scan on ds (actual rows=1109 loops=1)
->  GroupAggregate (actual rows=1109 loops=1)
->  Sort (actual rows=1917 loops=1)            Sort Key: f.region_code, ((f.sku_id)::bigint), ((f.product_id)::bigint)
->  Subquery Scan on f (actual rows=1917 loops=1)
->  Append (actual rows=1917 loops=1)
->  Hash (actual rows=1343 loops=1)           Buckets: 2048  Batches: 1  Memory Usage: 74kB
->  Seq Scan on products p_93 (actual rows=1343 loops=1)
->  Seq Scan on godowns g_13 (actual rows=3 loops=1)
->  Seq Scan on regions r_13 (actual rows=2 loops=1)
->  HashAggregate (actual rows=1321 loops=1)   Batches: 1  Memory Usage: 721kB
->  Hash Join (actual rows=1321 loops=1)
->  Unique (actual rows=1321 loops=1)
->  Sort (actual rows=1321 loops=1)
```
## Reading
Output 1,412 rows; 571,557 shared-buffer touches (~4.5 GB) and 20,087 temp blocks written (~157 MB); the sort/merge subtree alone accounts for 430,771 hits and 16,752 temp writes; sub-plan aliases `p_93`, `g_13`, `r_13` show the same relations re-scanned many times (repeated inlined sub-queries). Leaf row counts are small (1,109–1,917). **Interpretation, not yet proven by the full plan:** the cost is repeated recomputation inside the view, not a work_mem shortage.
