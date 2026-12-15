# Fill Planner • isolated server receipt • 2026-12-15

**Current review** — [final inventory, worker and regression evidence](CERTIFICATION.md) and [hosted acceptance procedure](HOSTED_ACCEPTANCE.md) supersede the preliminary measurements and worker questions below.

**Initial draft evidence.** Migration [20261215153000](../../supabase/migrations/20261215153000_fill_planner_canonical.sql) promotes the candidate into one private numeric core. [RPC and Claude contract](SERVER_CONTRACT.md). Branch milestones 411e5fe6, ffdb5742 and 79e01976 verified. Read-only Supabase inspection on qhmoqtxpeasamtlxaoak (17.4). No deployment, client changes, snapshot rebuilds or operational writes.

## What ran

PostgreSQL 17.11 x86_64, local Unix socket, disposable cluster with fsync off. SQL sent by node-postgres with errors fatal. Original candidate and regression also passed on PG 19.0. For a fresh **empty disposable** PG17 cluster as postgres, use `psql -X -v ON_ERROR_STOP=1 -f supabase/tests/fill_planner/run.sql`. This creates roles, relations and functions. Never run the harness on Supabase. It includes just product 247, two bulk comparisons, its 17 BOM lines and six scaled cases. The extracted helpers, PLM function and invoker effective view are test copies. The fixture simulates auth, permissions, stock, sales, writer signatures and RLS dependencies. The live reporting and module permission functions run against fixture users. No real accounts, keys or job bodies are needed.

For the larger run, [read-only extraction](../../supabase/tests/fill_planner/extract.sql) joined product masters, current regional stock, December governed forecast and prior 12 months of net sales. Replace the first fixture JSON array (fixtures table) with this result as JSON. Keep BOM rows for product 247. Use the same dated data for comparisons. Harness reconstitutes monthly totals across the observed positive months and puts positive forecast differences into target rows. Dates shift relative to the test month. This reproduces aggregates, not a database clone. The full business dataset is excluded from Git.

| Executed tests | Outcome |
|---|---|
| Original suite | Eight bulk levels with repeat calls and reconciliation, urgent-only, exclusion, three rejection paths and anonymous core denial passed |
| Extra core | Eight checks including deficits, no demand, large-pack floor, tiny bulk, 1,999,999,999 units, integer saturation, empty input and permutation stability passed |
| RPC integration | Two PLM/legacy comparisons, three individual exclusions, all excluded, committed-only, mixed, 20 invalid requests, two invalid conversions/packs, inactive/sample filtering, monthly netting, stock aggregation, protected uplift and downward override passed |
| Fixed 100 base units | 456 products including 352 single-SKU, 604 commercial SKUs, 1,208 IK/OK rows. Counts and mass balance passed |
| Scaled SQL | 429 products × 6 positive bulk levels = 2,574 runs. Zero violations of exact mass, nonnegative residual, whole units, demand, cap or remaining affordable eligible pack checks |
| Role tests | Nine contexts passed. Both signatures denied for anon, missing permission, Forecast Console only, external reviewer with Fill permission, anonymous JWT with permission, and service role carrying an unauthorised subject. Planner-only, administrator with both canonical permissions and subject-free service job produced identical plans apart from time. Planner could not read marketing targets directly. ACL assertions covered writers and rebuild. |

The original observed subset was 430 products and 1,092 stock or raw-forecast pairs. The expanded cross join includes empty pairs. Scenarios cover Ashta Choornam 115, Sahacharadi Thailam 247, Chandraprabha Gulika 396 and Solanum Syrup 973. Scaled inputs use 0.05, 0.25, 1, 2, 4 and 10 × one effective month in base units. 13 of 1,740 positive-demand stockout opportunities remained unfilled. No affordable eligible row remained at exit. Residual exceeded 1% in 416 runs. Allocated rows had median/p95 post-cover 2.99/12.43 months, with 332 above 12. High cover is a real trade-off of no universal ceiling. Review the warning before acceptance.

Local full RPC p50, p95 and maximum were 16.402, 25.503 and 77.679 ms after ANALYZE. An earlier analysed run under concurrent load recorded 22.112, 35.593 and 1,231.047 ms. A preliminary unanalysed run was cancelled after 334 seconds while a fixture grant waited on its transaction. Treat these figures as local workload evidence only. Check query plans, statistics and timeout headroom with real staging views. The core seeds shortages once, then uses at most N passes of 144 binary probes over N rows (N ≤ 128), never iterating once per unit. Coverage is searched in 10^-16 month ticks. Mass accounting uses exact numeric multiplication and subtraction.

## Sahacharadi and PLM impact

The deployed legacy body replayed against the pinned fixture reproduced both original allocations. Counts below are IK/OK. New PLM totals were executed through the original invoker function on the isolated BOM fixture.

| kg | engine | 100 mL | 200 mL | 450 mL | 5 L | used / residual kg |
|---|---|---|---|---|---|---|
| 240 | old | 17/0 | 930/380 | 0/0 | 0/0 | 239.967 / 0.033 |
| 240 | canonical | 0/1 | 0/0 | 214/94 | 16/9 | 239.967 / 0.033 |
| 480 | old | 10/4 | 1880/750 | 0/0 | 0/0 | 479.934 / 0.066 |
| 480 | canonical | 0/21 | 0/0 | 441/193 | 33/15 | 479.934 / 0.066 |

First balancing levels were 1.725806 and 3.556452 MOS. The small 100 mL OK remainder at 240 fits after lower-cover packs no longer fit. BOM impact at 240/480 kg is 308/634 450 mL bottles and 25/48 jerry cans, replacing 1,310/2,630 200 mL bottles. 100 mL bottles change from 17/14 to 1/21. Optional fractional carton quantities remain the PLM consumer's responsibility.

## Security and compatibility

Live pg_get_functiondef MD5 matched the audit for calc_fill_plan (04415709b5b0a70e88c4df5b45d5ad91), plm_requirement_for_fill_plan (efcedcdeffb996601ea9f28989381684) and mrp_plm_fill_plan_rebuild_range_fast (ce923fdd6d4a98e5a86c423e8463a24a). All were invokers executable by postgres, authenticated and service_role. The repository client calls both normal and debug variants. Its generated types describe the legacy signature. The PLM aggregator is the only direct SQL caller found. Both named booleans and defaults, 11 columns, ordering, nonpositive legacy empty response and positive-only versus debug rows remain. Debug includes commercial zero rows. Obsolete benefit is null, curr_mos is post-cover and mos is the first balancing level. Existing debug prose, raw metrics and client-side urgent deductions remain obsolete until the client package. Legacy PLM callers require Fill permission or the existing job context.

The invoker effective view depends on Forecast Console-only override/target policies. The private fixed-query definer owned by postgres checks ei_origin_read and app_is_external_reviewer or ei_reporting_job before reading. No caller-controlled SQL or temp relations. Only public invokers are exposed in API schemas. The raw core denies direct API roles. Sales still uses the existing gated barrier view. Stock is summed once from current godown rows. The legacy v_fill_inputs and direct client reads stay in place for migration compatibility. Day 26 rollover differs from that old view on day 25.

Both shared tables had authenticated CRUD and restrictive external reviewer quarantine. Preserve quarantine and signed-in non-anonymous SELECT. A recursive pg_rewrite audit found 21 dependent views/materializations for monthly PLM and 71 for forecast base, including MRP detailFetchers, supply, production, MIS, stock checker and forecast reports. Broad signed-in reads remain a review item. No direct application writers found beyond generated types. The migration removes authenticated DML and confines the fast snapshot rebuild and forecast_upsert_monthly_base to trusted jobs/owner. The separate PM dashboard issue allocation wrappers and template rebuilds are unchanged. Cron names included forecast_all_monthly_26th, refresh_mv_forecast_plan_12m_daily and plm_issue_ingest_prevday. Verify actual external worker principals before rollout. No inference that every external consumer has been identified.

## Release gate and reversal

1. Compare target hashes, owners, grants, table policies, view definitions, app_private USAGE and exposed schemas. Save pg_get_functiondef for the exact legacy four-argument function plus ACL and policy DDL before applying. Run the migration transactionally as postgres on isolated staging. No snapshot refresh.
2. Require real PostgREST named-argument routing, signed-in role checks and service worker identity checks, representative PLM/report consumers, hosted timing and CI. Confirm residual and high-cover policy with the owner. Production remains unauthorised.
3. On failure roll back the transaction. After commit, revert dependent clients first. In one transaction restore the saved legacy function with CREATE OR REPLACE, then use the [rollback SQL](../../supabase/rollback-evidence/20261215153000_fill_planner_canonical.sql). Stop before its ACL section unless explicitly restoring the old broad permissions. Never use CASCADE. Verify grants and old outputs, commit and reload PostgREST schema cache. Reconcile migration tracking via the normal release process. Local full reversal restored 1,327 units at 240 kg and sampled original privileges. No historical rewrite is required.
