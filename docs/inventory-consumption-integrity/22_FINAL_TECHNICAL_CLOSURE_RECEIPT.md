# 22 — Final technical closure receipt

8 December 2026 IST (evening). Supabase `qhmoqtxpeasamtlxaoak`; draft PR #573, starting from `3a039a84`. Every number below was read live in this session except where marked *carried*.

**Formal progress: 8/14. Approval C is NOT ready.** The blockers are source evidence and an on-site Windows session, not engineering on the server or in the PWA. No production reader, merge, migration or retirement was done.

## 1. Assignment 1 — ASUS-PN41 acceptance: NOT executed (external blocker)
This workstation (`DESKTOP-QSG0Q6S`) is not ASUS-PN41. It has no SSH config or WinRM route to it, no live agent process, no `D:\tally-agent`, and `C:\tally-agent` holds only an old `logs` folder. Earlier remote operation went through the Supabase job queue (FETCH_XML templates). That route runs Tally requests but cannot read or write the agent's code root, so it cannot install the consumer, edit the producer, or verify installed hashes. Receipt 18 recorded the same limit. Nothing was inferred or simulated.

Database evidence consistent with this: zero receipts with `source_mode='verified_legacy_handoff'` among all 1,088 receipts. All recent extraction is direct.

Still needed on the machine, in one sitting, using the prepared runner (`tools/tally-agent-canonical/run_inventory_acceptance.py`, steps in `prepared/WINDOWS_HANDOFF_AND_OPENING_EVIDENCE.md`): confirm agent PID, code root `C:\tally-agent` and data root `D:\tally-agent`; opening-balance capture for FY24-25, then FY25-26 and FY26-27; sampled quantity/unit check against the Tally UI; consumer install; producer manifest hook; one matched producer-consumer receipt; one withheld-token fallback receipt; rollback rehearsal via `--rollback`.

## 2. Assignment 2 — reconciliation
- Fire Wood 200,840 Kg discontinuity: **unresolved, scope unchanged.** Database evidence is exhausted (receipt 17): the 8→9 June jump has no same-interval movement, and the 11–12 June ±35,600 Kg pair is a booking-boundary effect. Only the Tally opening and snapshot source can separate stale stock from opening provenance. No balancing entry was posted. May 0 Kg and June 105,000 Kg consumption stay as accepted; Fire Wood 3/6/12-month averages are unaffected (they use movements, not stock).
- Governed scope: physical stock and MOS stay withheld for the affected items; consumption outputs are not withheld.
- Residuals listed in receipts 17–19 (551 raw mapped classification, 10 stock-UOM, 83 unallocated receipt lines, 15,391 Kg / 294,848 Nos invoice-only financial quantity) were not re-opened here: this session obtained no new source evidence for them, and the instruction is not to invent conversions, dates or counterparts.
- Cutover-blocking vs governed: **blocking** = opening balances and the Fire Wood stock discontinuity for any physical-stock/MOS publication. **Governed, non-blocking** = consumption rates (per-scope eligibility already enforced), the 10 UOM items, unlinked receipts, and the 551 classification residuals, each withheld only at its own item/month scope.

## 3. Assignment 3 — dependencies and CI

### Dependency review (live scan of every public function and view body, plus repo grep)
| Dependency | Finding | Decision |
|---|---|---|
| Stock & Purchase Explorer | only client reading `v_item_consumption_*`, `fn_consumption_*_filtered`, `v_item_supply_overview` directly | migrate at Approval C (canonical RPCs already built and accepted) |
| S4, S5, JIT, CCF planners (`proc_pec_*`) | read `v_item_consumption_monthly_by_item` | switch with the view/RPC cutover; canonical previews already pass |
| MOS (`v_proc_item_mos` ← `v_proc_item_consumption_rate`) | derives from the monthly view | migrate; status-aware, null when withheld |
| Indent priority (`v_proc_indent_priority_system`, `proc_build_indent_priority_generation_internal`) | read MOS | follows MOS; **needs null-MOS handling check in regression** |
| `v_item_supply_overview` | reads monthly base/agg (not listed in doc 08) | **new finding**: include in cutover |
| PEC console, MRP Material Board | no direct legacy reference; use RPCs | no client migration beyond preview opt-in removal |
| MRP issue ingestion, `v_batch_rm_usage`, `v_batch_pm_usage`, `v_rm_pm_issues_*` | read `tally_rm_pm_issues_snapshot` | **unchanged**: independent historical/planning input |
| Costing Suite, Executive Intelligence | **no function or view body references any consumption or issue object; no client reference** | unchanged |
Existing PRs, MRPs, plans and costing runs are untouched.

### PR #573 CI: 7 failing checks, one root cause
The PR bumped `public/sw.js` `CACHE_NAME` v396→v399 and added a network-first rule for five preview modules. 45 test files pin v396, and `pec-protected-path-guard` pins the exact hash of `sw.js` (branch-bound; "re-pin only with owner review"). Failing jobs: FG-BIT, client, contract, integrated-pec, mock-sw, offline-regression, verify. Main CI is green, so this is PR-caused, not baseline.

**Fix applied (this checkpoint):** `CACHE_NAME` restored to v396. The file's own comment says network-first rules bypass older cached copies, so no cache-name bump is needed. The new network-first rule is kept, so the installed preview PWA still cannot pair the new Supabase client with stale modules. Local results: FG-BIT 10/10, wp10 client 6/6, cache-bump-coupling 6/6, scheme-audit-actor 8/8, csr-pwa-freshness 4/4, pricing-policy-sw 8/8, pec-pwa-cache-freshness 20/20, jit-route 6/6. That clears six of the seven jobs.

**Remaining: `integrated-pec`.** The guard fails by design because `sw.js` differs from main. It needs an owner-reviewed branch-bound pin for the one-line change (LF SHA-256 `a6caffaaa4f559fdcc17541d337cb9bd79a8072a844bea9a5cdd834ba0aefbd5`, base main `b796578a…e351`). I did not add the pin myself: it is the owner's control. Alternative: drop the SW rule from this PR and ship it at cutover. That is safe for non-preview users, but it can leave an installed preview PWA on a stale client.

Baseline (unrelated, fails on main too): `scripts/wp09-protected-sw-pin.test.mjs`. Windows baseline from memory: `ei-number-presentation` and 9 `executive-intelligence-debtor-kyc` tests.

### Consolidated regression (run once, local)
Agent package unittests: 6/7 modules pass; `test_inv_movement_job` could not import `scripts.common` (needs the installed agent tree, so not run here). Prepared preview `contract-test.mjs`/`preview-test.mjs`: fixture server exited on start in this shell (environment), not verified here. Not claimed.

## 4. Assignment 4 — unattended operation (live)
| Job | Schedule (UTC) | Last 36 h |
|---|---|---|
| 51 daily_preflight_0800 | 30 2 | 2 succeeded, 08:00 IST |
| 71 probe 04:45 IST | 15 23 | 2 succeeded |
| 72 refresh 05:45 IST | 15 0 | 7 Dec succeeded; **8 Dec failed: "No recent successful inventory probe for SASV 2026-2027"** |
| 74 retrospective 45d | 20,40 2 | 2 succeeded (07:50, 08:10 IST) |
| 75 recovery hourly 04:15–17:15 | 15 4-17 | 4 succeeded |
| 76 projection refresh | */5 | 40 succeeded |
Cron 70 and 73 are inactive as designed.

- Coverage: **981/981** company-days (365 + 365 + 251) through 7 Dec; `v_inv_movement_etl_health` shows 0 failed, 0 unavailable, 0 pending; FY26-27 `days_behind` 0. 8 Dec appears after the 9 Dec morning cycle.
- Automatic recovery: the 8 Dec probe failure (the worker's Tally probe, `v_inv_movement_queue` shows one `inv_company_probe` in `error` and 8 `done`) left 72 failed by gate. Cron 75 then recovered. 7 FAILED receipts in 36 h (5 on 12 Apr between 04:45–05:28, 10-minute cadence; 27 Nov and 28 Oct at ~12:15) each have a later SUCCESS. The 12 Apr run shows five attempts, so the bound is working but should be confirmed as ≤5 in the coordinator source before Approval C.
- Duplicates: unique key `(company, voucher_guid, line_key)` is enforced by index; multiple successful receipts per date are the overlapping 8-day/45-day/recovery re-extractions. Two distinct source hashes on the same date show late edits being captured (e.g. 30 Nov–6 Dec). No duplicate admissions beyond that were seen in the last 8 days.
- Source mode: no `verified_legacy_handoff` receipts (see §1).
- Security: all ten `inv_movement_*` tables have RLS on and no `anon`/`authenticated` SELECT. The advisor reports "RLS enabled, no policy" for them (INFO, intended deny-all). It flags `inv_explorer_overview_canonical_preview` and `inv_explorer_consumption_canonical_preview` as authenticated-executable SECURITY DEFINER functions (WARN); they are the IAM-gated preview RPCs that the owner tested, so this matches the design, but an `anon` revoke check belongs in the cutover list. Other advisor items are platform-wide (SECURITY DEFINER view, leaked-password protection, Postgres version) and not caused by this work.
- Storage (live): `inv_movement_line` 170 MB (176k rows), `inv_movement_unmapped_evidence` 233 MB (812k rows), `inv_movement_receipt` 616 kB. Legacy `tally_rm_pm_issues_snapshot` 22 MB, `tally_consumables_*` ~5 MB.
- Monitoring: `v_inv_movement_etl_health` and the receipt table already serve as the integrity surface. A new alert table or notifier was **not** created; adding one needs a notification channel decision. Suggested minimum is in `23_APPROVAL_C_D_PACKAGES.md`.
- Not independently verified: reporting-freshness/dirty-month invalidation beyond receipt 21 (*carried*), bounded-retry limit in source.

## 5. Milestones
| ID | Verdict | Reason |
|---|---|---|
| 07 | stays IN PROGRESS | evidence-gated identity, UOM and classification residuals remain |
| 10 | stays PENDING | needs opening balances and the Fire Wood source evidence |
| 11 | one step from acceptance | dependency review complete; six of seven CI jobs fixed; `integrated-pec` waits for the owner's SW pin decision |
| 13 | stays PENDING | worker receipts, recovery and coexistence verified; Windows producer/fallback receipts and on-site rollback proof outstanding |
Formal count **8/14 (57.1%)**.

## 6. Residual governed exceptions
Fire Wood 200,840 Kg boundary (stock/MOS only); 10 stock-UOM items; 551 raw mapped classification rows; 83 unallocated receipt lines; invoice-only financial quantity 15,391 Kg and 294,848 Nos; remaining demand-gating identities held at company-month scope. None blocks consumption rates already qualified (1,396 / 74 / 72 for 3/6/12 months, *carried from receipt 19*).

## 7. External blockers
1. ASUS-PN41 on-site (or remote-desktop) session. Indispensable for openings, hook, matched receipt, fallback, rollback.
2. Owner decision on the `sw.js` pin.
3. Warehouse and return source documents per receipt 11.
