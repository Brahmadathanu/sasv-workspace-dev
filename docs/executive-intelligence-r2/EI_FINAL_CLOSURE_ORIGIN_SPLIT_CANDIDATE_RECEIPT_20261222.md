# EI final closure #641 — Stock Checker / Fill Planner origin-split correction (candidate, NOT applied)

Branch `claude/fervent-curie-9js68j`, draft PR #675. Candidate for independent verification; **no production change was made for this correction.** The seed, classification approvals, taxonomy and migration `20261222110046` are not repeated or edited. PR #675 is not merged, no client change, no Electron release, issue #641 stays open, the overall EI workflow is **not** declared closed.

## 1. Defect and exact cause
`public.v_stock_checker` serves its stock rows **by origin** (verified from the live definition, 22 Dec 2026):
| branch | audience gate | rows |
|---|---|---|
| A `v_fill_inputs` | `module:fill-planner` **or** reporting job | active SKUs only |
| B direct snapshot | `module:stock-checker` **and not** (`module:fill-planner` or job) | active SKUs **or traded** (migration 20261222110046) |
| C direct forecast | same as B | active SKUs |

The traded widening lives only in B, so a user holding **both** modules (the owner) is served by A and sees **no** held traded stock (reproduced in the fixture and on production: owner 585 rows vs stock-checker-only 595). This is permission-dependent filtering inside one canonical view, not a data problem: `v_sku_stock_current` holds all 10 traded SKUs / 258,158.80.

## 2. Contract implemented (one canonical source, no new table, no data write)
* **Stock Checker** — every `module:stock-checker` holder sees held traded stock, inactive SKUs included, whatever other modules they hold: new branch B″ of `v_stock_checker` (traded SKUs only, same `v_sku_stock_current`) gated on `module:stock-checker` **and** (fill-planner or job) = exactly the audience B does not serve → branches disjoint (no duplicate rows / inflation).
* **Fill Planner** — traded products never enter fill/manufacturing inputs, also after a traded SKU is activated: `v_fill_inputs` and `v_fill_inputs_monthly` add `p.is_traded_product IS NOT TRUE` to the existing `LEFT JOIN products p` (no extra join/subquery on the PEQ-critical views); `app_private.fill_result` (behind `calc_fill_plan`) refuses a traded product with the same refusal as an unknown product; the forecast branch C implies no demand for traded SKUs.
* **Executive MIS finished-goods views** (`v_mis_fg_inventory_position`, `v_mis_finished_goods_tab_summary`) read `v_stock_checker`; they are kept manufactured-only so their values are identical for every viewer (before the correction a stock-checker + lens holder saw 1910 and a fill-planner + lens holder 210 in the fixture).
* Unchanged: `stock_checker_query` (md5 asserted unchanged in the migration), ACLs/owners, reloptions (carried forward explicitly because `CREATE OR REPLACE VIEW` resets them), guard triggers, activation helper, signatures, column lists (PostgREST cache unaffected), manufactured/sample/valuation/lifecycle behaviour.

## 3. Consumer inventory (read-only, production)
Direct: `v_stock_checker` ← `stock_checker_query`, `v_mis_fg_inventory_position`, `v_mis_finished_goods_tab_summary`; `v_fill_inputs` ← `v_stock_checker`; `v_fill_inputs_monthly` ← `v_demand_products_current_month`, `v_product_sku_share_current_month`, `v_stock_coverage_*`, `v_supply_candidates_current_month`, `periodic_private.active_queue_coverage()`; `fill_result` ← `calc_fill_plan(bigint,numeric,jsonb,jsonb)`. Transitive: 37 views/materialised views (PEQ chain `mv_production_priority_queue_current_month`, `v_batch_*`, `v_rm_/v_pm_*_priority_*`, `mv_mis_executive_summary`, …). No cron job references the changed objects. Client: Stock Checker uses `stock_checker_query` (pages/export) and `v_stock_checker` (UOM lookup); Fill Planner uses `calc_fill_plan`, `products`, `product_skus` — no client file changes.

## 4. Changed-object manifest (exact pre-image md5s asserted by the migration guard)
| object | kind | pre-image md5 (live 22 Dec 2026) | change |
|---|---|---|---|
| `public.v_stock_checker` | view | `ea8025be24d2d990cfc17dc331777e64` | + traded branch B″; branch C excludes traded |
| `public.v_fill_inputs` (barrier, invoker) | view | `6d24222ed2d14be3817e73991186c12d` | `AND p.is_traded_product IS NOT TRUE` |
| `public.v_fill_inputs_monthly` (invoker) | view | `89b829bfcaa589d785cdfe87dc1eff99` | same |
| `public.v_mis_fg_inventory_position` | view | `d1ee545f9f9e8fd104f9109da9bcde37` | manufactured-only filter on `v_stock_checker` |
| `public.v_mis_finished_goods_tab_summary` | view | `830c3f486970ebd670473f01da8d1488` | same |
| `app_private.fill_result(bigint,numeric,jsonb,jsonb)` | function | `d7be87a050c9c60dfba0689b152bb996` | product lookup `AND is_traded_product IS NOT TRUE` |
| `public.stock_checker_query` | function | `f69009a11ac4f1633bf03f6aba1222d2` | **unchanged** (asserted) |

Files: `supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql` (sha256 `65b597eb819dbfdf0ae5123ed0279e8290680968d8bcb404f008faf45e46613c`, git blob `47947c64bb1a8abcffaddfe3b7ee7c76005e6b1b` at commit 6d58530); rollback `scripts/periodic-reporting/ei-final-closure-641-origin-split-rollback.sql` (sha256 `f747122e136e176798458c2d4569024db110ee2f2cc846d85606c5b9ed91e3ec`); harness `ei-final-closure-641-origin-{fixture,data,acceptance-pre,acceptance}.sql`, `-run.sh`, `-api.py`; CI step added to `.github/workflows/periodic-reporting.yml`. Checksums are for the commit named above; verify against the exact head at deployment.

## 5. Evidence
**Local PG16.16 (disposable fixture; hosted PG16/17 results are recorded in §7 once CI completes).**
* Defect reproduced before the migration: stock-checker-only 4 SKUs / 1910; stock-checker+fill-planner 2 SKUs (no traded); executive FG value viewer-dependent 1910 vs 210.
* After the migration (32 assertions, `EI_FINAL_CLOSURE_641_ORIGIN_SPLIT_PASS`): all four permission combinations (SC only, FP only, both, neither) + lens-only, lens combinations, reporting job (service_role) and anon; SC holders see all held traded SKUs (inactive, incl. sample) = 1700 + 210 manufactured = 1910, one row per SKU; FP-only/job see manufactured only; neither/lens-only see nothing; anon denied on view and RPC.
* `stock_checker_query` output byte-identical for SC-only / SC+FP / +lens across all, traded only/exclude, samples, product filter, page 1–3 + sort cases; pagination count/totals independent of page and pages contain each SKU once; totals value_traded 1700 / value_manufactured 210.
* Manufactured and sample rows byte-identical to the pre-correction baseline for all 8 principals; `calc_fill_plan` for the manufactured product unchanged.
* Activated traded SKU (with stock and forecast): in no `v_fill_inputs` / `v_fill_inputs_monthly` / demand-product row; `calc_fill_plan` refuses it (22023); Stock Checker still one row, 1910, no forecast/MOS for traded; Fill Planner still denied (42501) without `module:fill-planner`.
* Reloptions and ACLs preserved; no sales-refresh work triggered; no triggers on views.
* Rollback restores every object md5 + reloptions exactly (`…PREIMAGE_RESTORED`); re-apply after rollback works. Signed HTTP (PostgREST, real JWT): the four permission combinations over `/v_stock_checker`, `/rpc/stock_checker_query`, `/rpc/calc_fill_plan`, `/v_mis_fg_inventory_position`, service_role and anon (`EI_FINAL_CLOSURE_641_ORIGIN_SIGNED_HTTP_PASS`).
* Existing regression unchanged and green: `ei-final-closure-641-run.sh` (all #641 markers), fill-planner `core`/`browser` tests (20/56), `executive-intelligence-r8-stock` (32), PEQ client tests `peq-compat` 22, `peq-pwa` 5, `peq-render-regression` 1.

**Production, read-only (patched view text built by the migration's own transformation and executed against live data, nothing written):**
| view | principal | current rows | patched rows | only in current | only in patched |
|---|---|---|---|---|---|
| v_stock_checker | owner (SC+FP) | 585 | **595** | 0 | **10 (the held traded SKUs)** |
| v_stock_checker | SC only | 595 | 595 | 0 | 0 |
| v_stock_checker | reporting job | 585 | 585 | 0 | 0 |
| v_fill_inputs | owner / job | 4,862 / 4,862 | 4,862 / 4,862 | 0 | 0 |
| v_fill_inputs_monthly | all | 125,584 | 125,584 | 0 | 0 |
| v_mis_fg_inventory_position / tab summary | owner / job | 1 / 1 | 1 / 1 | 0 | 0 |
Timing (5-run average, `count(*)`): `v_stock_checker` 632 ms → 638 ms; `v_fill_inputs_monthly` 217 ms → 218 ms (no material change; no extra refresh workload — no data written, MVs untouched).
Held traded valuation for a stock-checker user: 10 SKUs, 258,158.80 (IK 79,209.32 / OK 115,526.82 / KKD 63,422.66), value_manufactured 0 — subject to subsequent legitimate stock movements.

## 6. PEQ and material readiness (dedicated checks, production, read-only)
* PEQ snapshot (`priority_queue_snapshot_current_month`): 351 rows, 351 ranked (v4), last refresh 2026-12-22 06:10 UTC; `mv_production_priority_queue_current_month` 351 rows; **0 traded rows** in either. `periodic_private.active_queue_coverage()` PIPELINE_QUEUE_READINESS_V1: 371 active pipeline rows, 348 matched, 23 unmatched (unchanged taxonomy of causes); traded in batch pipeline 0; active traded SKUs 0 → the patched `v_fill_inputs_monthly` output is identical on current data (row-for-row, above).
* Material readiness after its scheduled refresh: **run 56** at 2026-12-22 14:30 UTC, reason SOURCE_CHANGED, success, 371/371 reconciled, `source_changed_at` cleared (the earlier open point), 0 consecutive failures, 0 traded products in the evidence. No forced refresh was run.
* Deployment effect on PEQ: `CREATE OR REPLACE VIEW` with unchanged column lists does not invalidate the 37 dependents or refresh any materialised view; the next scheduled PEQ refresh reads the patched views and produces identical rows while no traded SKU is active.

## 7. Hosted CI
Code head `6d5853025b77ab75b62fa4aac3194e458bf80671`: workflow `periodic-reporting` jobs **isolated (16)** (PostgreSQL 16.16, job 157736185867) and **isolated (17)** (PostgreSQL 17.12, job 157736185015) both succeeded; each log contains `EI_FINAL_CLOSURE_641_ORIGIN_DEFECT_REPRODUCED`, `…_ORIGIN_SPLIT_PASS`, `…_ORIGIN_PREIMAGE_RESTORED`, `…_ORIGIN_REAPPLY_OK`, `…_ORIGIN_SIGNED_HTTP_PASS`, and the unchanged traded-product markers (`EI_FINAL_CLOSURE_641_PASS`, `…_ROLLBACK_PASS`, `…_POSTROLLBACK_PASS`, `…_SEED_PASS`, `…_SEED_FAILURE_MATRIX_PASS`, `…_SIGNED_HTTP_PASS`). Later commits on the branch are documentation only.

## 8. Controlled deployment plan (for ChatGPT verification; not executed)
1. Verify head SHA, migration sha256/blob, rollback sha256; verify the six pre-image md5s above live, `stock_checker_query` md5, migration ledger last = `20261222110046`, our version absent, 1 active session, 0 waiting locks.
2. Choose a quiet window (not within a minute of the 06:10 / 14:30 UTC PEQ / material-readiness jobs); `SET lock_timeout='5s'`; the migration takes brief ACCESS EXCLUSIVE locks only on the five views and replaces one function; retry on lock timeout (nothing is partially applied: single transaction, guard fails closed).
3. Apply the unmodified migration in one transaction together with the ledger row `20261222153000 / ei_final_closure_stock_origin_split_641`.
4. Read-back: new md5s differ; reloptions `{security_barrier=true,security_invoker=t}` / `{security_invoker=true}` / none; ACLs unchanged (no anon/PUBLIC); `stock_checker_query` md5 unchanged; owner session (read-only simulation) `v_stock_checker` 585→595, traded-only 10 SKUs / 258,158.80, `value_manufactured` unchanged 18,513,845.13; SC-only unchanged; MIS views unchanged; `calc_fill_plan` refuses a traded product id; DB health.
5. Owner confirmation in the real PWA/Electron session: Stock Checker shows the held traded SKUs (filter “traded only”), totals add up; Fill Planner unchanged.
6. Rollback if any check fails: `ei-final-closure-641-origin-split-rollback.sql` (md5-verified restore, run before any rollback of 20261222110046).

## 9. Findings / still open (explicit)
* **Fill Planner product picker (client)** lists every `Active` product from `products`, so traded products appear in the dropdown (they have no active SKUs; the server now refuses them). A client change (filter `is_traded_product`) is recommended but out of scope here (no client work authorised).
* **MIS finished-goods** deliberately stays manufactured-only (≈ ₹258,158.80 of held traded stock is outside the executive FG figure). Whether the executive FG lens should include traded held stock is an owner decision; today's behaviour is viewer-independent.
* `stock_checker_query` is unchanged by design; exports/pagination come from it and were verified identical across audiences.
* Remaining separately tracked (not claimed done): consumables ETL, IND consumption evidence/UOM, territory ₹42,003 reconciliation (42,774.93 reproduced on fact basis), performance A/B after seed, `?33/-` and other historical alias variants, SKU activation pending genuine MRP and selling-price/GST approvals.
