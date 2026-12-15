# PR #620 • server certification follow-up • 15 December 2026

**Isolated acceptance passed. Hosted release remains gated.** Compared da7a369749b95379cc84259834f4db473635bc18 with the updated migration on the saved December fixture. No hosted mutation or historical rebuild. See [contract](SERVER_CONTRACT.md), [original evidence](SERVER_EVIDENCE.md) and [staging runbook](HOSTED_ACCEPTANCE.md).

## Inventory and financial review

One observation is a product × SKU × region × hypothetical bulk level with automatic units and final cover strictly above 12 months. The 332 observations recur across scenarios. Never add their values as if six fills were executed. Opening above 12 is classified as existing. Moving from exactly 12 to above 12 counts as crossing. The threshold is for reporting only.

| Bulk × effective month | High rows | Existing | Crossed | Packs added to existing | Excess pack equivalents on crossings | Peak MOS |
|---:|---:|---:|---:|---:|---:|---:|
| 0.05 | 2 | 2 | 0 | 7 | 0 | 22.55 |
| 0.25 | 2 | 2 | 0 | 36 | 0 | 22.75 |
| 1 | 4 | 4 | 0 | 148 | 0 | 23.50 |
| 2 | 12 | 10 | 2 | 487 | 31 | 31.72 |
| 4 | 22 | 11 | 11 | 1,414 | 1,348 | 36.50 |
| 10 | 290 | 14 | 276 | 4,722 | 87,052.20 | 83.60 |

All 332 had a first balancing target above 12. None was pushed above 12 solely by the final tie pass. At 0.05×, SKU 362 IK rose from 22.50 to 22.55 months as the only positive-demand row. SKU 1104 IK rose from 13.48 to 13.55 while OK already held 14.51 months. These are increases to pre-existing excess. At 10×, 276 of the 289 crossings occurred. SKU 290 IK started at 12 and received 1,432 packs at demand 20. OK stopped at its 378-pack rare cap, leaving IK as the sole uncapped destination. SKU 684 IK went from zero to 53.22 months while OK stopped at 3. Large budgets, protected demand below the governed scenario basis and binding regional caps can concentrate stock even under correct equalisation. These are material inventory risks. Review the intended bulk and exclusions before accepting such a plan. No automatic ceiling or forced consumption was introduced.

### Indicative exposure after correction

Values use 15 December stock ledger units. Calculate the matching SKU-region rate as sum(stock_value) / sum(qty_units) from v_sku_stock_current joined to godowns and regions, only for positive regional quantity and value. Multiply by opening excess max(stock − 12 × demand, 0), then separately by incremental excess min(auto, stock + auto − 12 × demand) for the high rows. Fractions denote coverage equivalents. Actual allocated units remain whole. No other region's rate, price or invented cost is substituted. Values represent stock exposure, not incremental cash expense, write-down or a forecast of losses.

| × | Priced rows | Opening excess | Increase on existing | Newly crossed excess | Unpriced rows |
|---:|---:|---:|---:|---:|---:|
| 0.05 | 2 | 10,084.19 | 306.29 | 0 | 0 |
| 0.25 | 2 | 10,084.19 | 1,579.32 | 0 | 0 |
| 1 | 4 | 19,240.72 | 6,439.16 | 0 | 0 |
| 2 | 11 | 39,412.97 | 18,982.36 | 396.88 | 1 |
| 4 | 20 | 77,814.19 | 52,526.77 | 42,299.43 | 2 |
| 10 | 235 | 95,854.24 | 172,973.01 | 3,571,589.73 | 55 |

All missing rates are crossings from zero stock. The last three rows are partial valuations. Financial sign-off requires owner review of this exposure and a governed valuation source for the missing rows. Reproduce counts with [exposure.sql](../../supabase/tests/fill_planner/exposure.sql) after cohort.sql in the same session. Join rates only in the analysis environment. No valuation enters the allocator.

## All missed stock-outs

Each quantity uses its product's base UOM. Every automatic limit allowed at least one pack. Starting bulk below pack cost rules out any sequencing fix. For competing shortages, prior is the exact cost of one pack per earlier feasible shortage. Residual is after all passes.

| × | Product / SKU | Region | Demand | Bulk | Pack | Residual | Cause |
|---:|---|---|---:|---:|---:|---:|---|
| 0.05 | 102 / 54 | IK | 9 | 75 | 100 | 75 | Starting bulk |
| 0.05 | 102 / 54 | OK | 6 | 75 | 100 | 75 | Starting bulk |
| 0.05 | 308 / 489 | IK | 2 | 1.51515 | 4.55 | 0.05915 | Starting bulk |
| 0.05 | 315 / 510 | IK | 5 | 4.2952 | 4.55 | 0.1092 | Starting bulk |
| 0.05 | 315 / 510 | OK | 2 | 4.2952 | 4.55 | 0.1092 | Starting bulk |
| 0.05 | 332 / 592 | IK | 5 | 21.65345 | 9.1 | 0.08645 | Prior 18.291 |
| 0.05 | 449 / 657 | IK | 14 | 10.8 | 12 | 10.8 | Starting bulk |
| 0.05 | 449 / 657 | OK | 3 | 10.8 | 12 | 10.8 | Starting bulk |
| 0.05 | 697 / 883 | IK | 7 | 1.016 | 1 | 0.016 | Prior 0.04 |
| 0.05 | 772 / 975 | IK | 2 | 0.12425 | 1 | 0.00425 | Starting bulk |
| 0.25 | 772 / 975 | IK | 2 | 0.62125 | 1 | 0.00125 | Starting bulk |
| 0.05 | 876 / 1102 | OK | 5.5 | 0.1456 | 0.182 | 0.1456 | Starting bulk |
| 0.05 | 978 / 1255 | OK | 6 | 14 | 20 | 14 | Starting bulk |

For 332, SKU 588 OK, 591 IK, 591 OK and 592 OK took 0.091 + 4.55 + 4.55 + 9.1, leaving 3.36245. Covering all five required 27.391. For 697, SKU 881 OK at demand 20 took 0.04 before 883 IK at demand 7, leaving 0.976 against a one-unit pack. Both required 1.04. Reordering could only change who missed out. Across 1,740 opportunities, 11 unaffordable from the start, two competing and zero attributable to safeguards or defects.

## Demonstrated precision defect and regression

A four-unit year yields a repeating average. Multiplying the rounded average by six produced 1.99999999999999999998. With governed delta four and the 3-MOS cap, SKU 1255 OK allowed 17 instead of 18 packs. The new test failed on the original code. Evaluating the same spike guard as half the annual total fixes the loss without changing policy. Eleven SKU-region pairs gained one capped pack across 34 scenarios, with 72 changed allocation rows including redistribution. High-cover counts and missed stock-outs were unchanged. At 10×, excess equivalents above the threshold fell from 91,804.20 to 91,774.20.

Final local PG17.11 replay passed 2,574 scaled cases, 456 fixed-bulk cases, original and extra SQL, integration, permission and owner/search-path checks. Scaled p50/p95/max were 17.02/28.98/83.93 ms. Local rollback restored the legacy fixture. PostgREST 16.8 passed 17 HTTP requests using disposable JWTs, including both signatures, defaults, debug and equal planner/admin/job payloads apart from time. [GitHub Actions](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/49580638163) passed the isolated fixture at 9c1a9fdae12926dacad73b5e6eb72013afc15004. Verify subsequent head checks separately. Hosted CI uses only product 247, and does not authenticate against Supabase.

## Operational identity and permissions

Read-only catalog, cron, queue, run and extensions.pg_stat_statements evidence on 15 December.

- Job 16 ran as postgres. On 26 November it started at 02:00:00.201022 UTC. FORECAST_ALL was created at 02:00:00.201054 via enqueue_forecast_job → enqueue_job → etl_jobs. It ran from 02:00:01 to 02:07:46. Runs 125–127 completed OK within this interval. Run 125 had 23,376 surviving baseline rows. October showed the same timing relationship. Forecast Console JS line 228 and Operations Control JS line 403 enqueue jobs, leaving writes to the worker.
- The observed downstream database identity is **service_role**. PostgREST statement entries from 31 August show 13 forecast_run_open, 12 forecast_write_model_run, 139 forecast_upsert_monthly_base and 13 forecast_run_close calls under that role. The upsert is an invoker. Both EXECUTE and baseline DML survive for this role. Statistics aggregate executions without job IDs. They cannot identify the external process or attest each individual run.
- Five observed fast rebuild calls were direct postgres SQL since 5 December. Three were count wrappers and two created temporary rebuilt_pack tables. Jobs 21 and 24 refresh forecast materialization and ingest PLM issues respectively. Neither invokes the fast rebuild. The PM dashboard's issue allocation RPCs are separate. No callable writer reference in application JS beyond generated declarations. No direct DML against either table appeared in retained top-level statement text. This does not exclude infrequent or dynamic callers.
- Baseline reads include marketing_baseline_export, ei_alerts_compute, ei_fg_scope and the effective forecast chain. Four authenticated baseline statement calls were reads. Monthly PLM feeds the MRP views including v_mrp_pm_contrib_detail via detailFetchers.js. Retained signed-in read policies protect invoker compatibility. Both restrictive reviewer policies remain. No observed writer loses required access. The queue itself and unrelated ETL permissions were left unchanged.
- Fixture pg_proc confirms postgres owns fill_result, the sole definer in this change. Its path is pg_catalog, pg_temp. Both public overloads and the private numeric core are invokers with pg_catalog only. The gate requires the reporting job helper or Fill view permission and no external reviewer status. Denials precede data access. Only authenticated/service_role and owner execute the gated function. Only owner executes the core. The candidate is absent from production, so hosted ownership verification remains a staging step.
