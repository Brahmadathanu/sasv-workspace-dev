# IND final server correction (#641): production acceptance receipt, 2026-12-24

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Status: **server correction DEPLOYED and ACCEPTED in production.** Issue #641 stays open (client, agent and operational work below).
Project `qhmoqtxpeasamtlxaoak` (PG 17.4). PR #677, head `04880f98` (documentation commit follows).

## 1. What was applied

- Exactly one write: the pinned migration `20261224100000_ind_final_planning_correction_641.sql`
  (git blob `46851352272543cf45138b451c626dd9528b8f0c`, SHA-256 `7c81bee3...eba63`, unchanged), inside one transaction:
  `lock_timeout 15s`, `statement_timeout 5min`, ledger guard, the migration text verbatim, ledger insert, installed-image check (7 functions, 3 views,
  2 triggers, ledger row, e-Aushadhi row), `COMMIT`. No `db push`, no ledger repair.
- Authorised through the application permission layer in Manual mode (two earlier attempts were blocked by Auto mode before execution; nothing ran).
- The rollback script (blob `5e26cb01...`, SHA-256 `6b8117a4...840ea`) was kept ready and was **not needed**.
- Intervening migration `20261223210000 eaushadhi_native_manual_preparation` (other workstream): present before, checked inside the transaction, present after. Untouched.
  A rollback would delete only version `20261224100000`.

## 2. Gates

| Gate | Result |
|---|---|
| Live preflight immediately before apply | ledger latest `20261223210000`, target not recorded, 0 active jobs, 0 waiting locks, 0 long transactions, 7/90 connections, all 10 preimage hashes match, cron job 86 active |
| Baselines (8, authenticated where API-facing) | history 5.3 ms/544 rows; consumption 43.6/764; by-item 1401.9/12660; stock 164.3/1819; core 1001.2/29; priority 983.7/1; diagnostics 1057.8/1; PEC 989.6/1 |
| Post-apply probe (10, individually, 4 s timeout) | evidence view 49.2 ms/780; history 34.6/552 (limit 1021); consumption 78.4/772 (limit 1174); by-item 1299.8/12668; stock 144.6/1820 (limit 1657); core 1062.1/28; priority 1063.3/1; diagnostics 1271.2/1; PEC 1069.6/1; readiness 15.8 ms. All within limit, none empty, no error, no timeout |
| Post-image catalogue readback | all 7 function and 3 view hashes equal the pinned post-image; 2 lifecycle triggers enabled; planner `proc_pec_s5_unified_plan`, `enqueue_ind_monthly_jobs` hashes unchanged; cron 86 active |

## 3. Functional acceptance (production, read-only or rolled back)

- Alias lifecycle (connecting role `postgres`, rolled-back transaction, no impersonation, no trigger disabling):
  reactivation without approval blocked; delete of a retired alias blocked; approval without reason blocked; authority + approval + reason allowed; change after the approval is cleared blocked.
- Retirements: exactly 8 retired aliases; A5 mapped (alias 2321 -> item 2663, current). Retired names still resolve (status stays `mapped`), so purchases and history keep resolving.
- Stock reconciliation: consumable stock total in `v_stock_current_by_item` 598.000 = latest snapshot 598.000; 70 consumable/fuel rows, 0 withheld. The 8 affected items each have 1 current alias and the old names retired; stock 0 equals the source (0).
- Consumption reconciliation: 12-month raw observed quantity [withheld]; evidence view total [amount withheld]. The 2.000 difference is Carbon Paper (item 2811): 8 months withheld as `UOM_MISMATCH` (quantity 2.000). **Carbon Paper remains an unresolved UOM review; no conversion factor was assumed.** All 8 review rows are this item.
- FY roster boundary: 2026-03-31 closes FY 2024-25; 2026-04-01 closes FY 2025-26 with roster 44 items (snapshots 2026-03-31, both groups); FY 2025-26 is `NOT_ASSESSABLE` (FY_NOT_ACQUIRED: a historical gap, not a pending close); 2027-04-01 gives `FY_CLOSE_PENDING` (expected 70, observed 0). Missing-group handling is covered by the CI scale suite; production has no missing-group case to observe (a date before any snapshot returns an empty roster and `NOT_ASSESSABLE`).
- PEC planning: `proc_pec_s5_review_plan` as `authenticated` (owner account, `auth.uid()` confirmed) returns normally in about 1.07 s; `proc_pec_s5_unified_plan` is unchanged.
- EI reporting: `ind_priority_v1`: state PROVISIONAL, 27 assessed, 15 ranked, 27 provisional (basis months stated, no recommended quantity); `exception_diagnostics_v1(false)`: 3 groups (`IND_CONSUMPTION_MONTHS_MISSING` 4, `IND_CONSUMPTION_EVIDENCE_CONFLICT` 1, `IND_IND_DEMAND_SOURCE_REVIEW` 28).

## 4. Health after deployment

12 connections, 0 active queries, 0 waiting locks, 0 long transactions, 0 queued or in-progress jobs, 0 job errors in the last hour,
DB 21 GB, cache hit 99.65%, 46 active cron jobs, 0 failed cron runs in 30 minutes, ledger latest `20261224100000`.

## 5. Not done, by instruction

No other production write. No enqueue of any company/year, no agent installation, no Electron release, no cron change, no client change merged or released.

## 6. Repository consolidation (proposal; nothing merged)

1. The server artifacts (migration, rollback, probe scripts, docs) are **already deployed**; merging them must never re-apply the migration.
   `scripts/ind-canonical-641/verify-merge-sequence-641.sh` prints `MERGE_SEQUENCE_VERIFIED`; the pinned ledger now lists `20261223210000` and `20261224100000`.
2. PR #677 is a draft against `claude/zen-cori-l3r9so`. Merge order: `zen-cori` into `main` first (owner review), then retarget #677 to `main`. Never run `supabase db push` on the merged tree.
3. EI client changes (Management Alerts R8 and related) are a separate, unaccepted stream; do not merge or release them with this PR.
4. Owner decisions pending: take #677 out of draft; merge timing; keep #641 open.

## 7. Remaining work (inventory)

Client: show provisional priority basis text and FY-close card in EI; surface `IND_RETIRED_NAME_REAPPEARED` and conflict groups; client acceptance and release of the R8 work.
Operational: FY 2025-26 close month March 2026 is a historical gap (company `SASV 2025-2026` not acquired); a controlled close needs the owner to confirm the company is reachable in Tally;
the Tally agent must keep sending current stock names (a retired name that re-appears withholds the item); Carbon Paper UOM decision; four missing consumption months remain.
Housekeeping: diagnostics code prefix reads `IND_IND_DEMAND_SOURCE_REVIEW` (existing naming, cosmetic); document that the e-Aushadhi migration is another workstream's.
