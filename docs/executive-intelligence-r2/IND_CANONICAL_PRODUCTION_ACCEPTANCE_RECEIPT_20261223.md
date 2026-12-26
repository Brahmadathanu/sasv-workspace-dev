# IND canonical cutover: production acceptance receipt (issue #641)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Date: 2026-12-23. Reviewed head: `1e1cfea33aa99d99a67f00d76e85c41229313422` (PR #677, accepted in comment 7988247627). Production project `qhmoqtxpeasamtlxaoak`.

**Status: COMPLETE for acquisition and recovery of the current financial year (see section 11); two genuine data exceptions remain (section 12). Sections 1 to 10 are the first-pass receipt of 2026-12-23; sections 11 onward record the owner-approved correction and recovery.**

## 1. Preflight (before the agent stop)
0 queued or in-progress `etl_jobs`, 0 waiting locks, 0 applied versions, planner md5 `ad06a1eb9790a84101a4a53752bea7f4`, latest ledger `20261222153000`, agent `v5.13`.

## 2. Agent stop (manual on PN41, owner)
Heartbeat for ASUS-PN41 froze at 15:04:07 UTC, `agent_task.log` ended at `^C`, 0 active jobs. Remote process control was unavailable (RPC), so the stop was verified by heartbeat and log, not by process list.

## 3. Installer
Dry run: REPLACE x5, NEW x4, RETIRE x3, no pre-image mismatch. Apply with `--confirm-agent-stopped`, then `--verify`: all 12 entries UP_TO_DATE. Backup `_ind641_backup_20261223T152007Z`; retired parsers in `scripts/_retired_ind641/`.

## 4. Atomic migration deployment
- Attempt 1 rolled back entirely. Cause: the wrapper's final check expected the fixture planner ACL (`{postgres=X/postgres,authenticated=X/postgres}`); production's real ACL also has `service_role=X/postgres`. A wrapper post-check error, not a migration defect. Verified after the rollback: planner md5 unchanged, no ledger rows, legacy tables intact.
- Attempt 2 committed, one `DO` block, embedded texts md5-verified (candidate `0f0936e6…`, cutover `cf3cd712…`). The check now compares the planner ACL with its pre-state. Corrected in `scripts/ind-canonical-641/deploy-atomic-641.sql` (not re-run as a file; the executed block was equivalent).
- Verified: ledger `20261222190036`, `20261223120000`; planner md5 `16eee2702ba4eb246e5284d58bad7ef8`, ACL unchanged; canonical stock [withheld] rows ([withheld] FUEL = [withheld] archived); monthly [withheld] rows ([withheld] OBSERVED, [withheld] PLACEHOLDER, none deleted); no API-role write grant on canonical tables; publishers executable by `service_role` only.

## 5. Agent
Heartbeat `agent_ver = v5.14-ind641`, no error, at 15:21:53 UTC.

## 6. Stock acquisition, 2026-12-23, company `SASV 2026-2027`
Enqueued through `enqueue_daily_ind_stock_snapshot_jobs`; exactly 4 jobs.

| Group | FETCH_XML job | PARSE_IND_STOCK_SNAPSHOT job | Run |
|---|---|---|---|
| FUEL | `5f9abc37-bcaa-43b8-a10c-9faea8b393c8` | `c32ed29e-2715-437d-b934-a248b8789ca0` | `c44266a6-6ce3-4cc1-b882-f403923c9087` |
| INDIRECT MATERIALS AND UTILITIES | `a87550b4-c608-4bc5-a47d-87754cf0ee51` | `f3c5a5e2-ed60-4ed2-81aa-19d1a7798299` | `92c905ef-f770-4dac-92f4-7a4908cad8cc` |

Real Tally responses stored with manifests (`tally-raw`). FUEL: 6 items, all REPORTED, rates present, matches the 6 items of the prior days. IND: 64 items, 4 REPORTED (12 MM 228 @10, 18 MM 293 @15.69, 48x130 73 @80, 48x650 4 @400, unit Nos), 60 NOT_REPORTED (Tally printed no closing quantity or rate). Item set equals the last legacy snapshot (2026-12-12): 64 of 64, none added or lost. Against it, 3 reported quantities moved plausibly (305→293, 81→73) and 59 legacy zeros are now NOT_REPORTED.
Not done: a side-by-side comparison with a Tally screen export. That needs a person on the Tally machine.

## 7. Monthly consumption
Dry run planned exactly one item. Pilot item `18 MM x 65 M Adhesive Tape`, 2026-04..2026-11, run `46af7377-ad21-4b1e-961c-2a998c8b273c` (FETCH `56515bd9-f647-493f-b996-d87f2a00fe7f`, PARSE `489baea7-a697-4dba-bb79-8f1755951284`): 8 of 8 months REPORTED (quantities withheld), consistent with its earlier history. Format validated for reported months.
First bounded batch (10 items, FY2026-27): all 10 published, 0 rejected. Runs: `febe3b1c`, `258b9bdd`, `644c7a5d`, `667c67f4`, `46c12265`, `1e3f4845`, `670393d0`, `1a8cf2cc`, `62c98f46`, `e729a402` (FUEL item Arakkappodi). Many months were blank in Tally and stored NOT_REPORTED; items with real use show figures.
**Not run:** the remaining items for FY2026-27 and all of FY2025-26 (Dec 2025 to Mar 2026).

## 8. Genuine exception: blank means what?
Tally prints no figure for a zero closing stock and, apparently, for a month with no outward movement. The reviewed rules keep these as NOT_REPORTED (unknown), never zero. Consequences today:
- 59 of 69 current IND stock rows have unknown quantity, so the planner gates them as STOCK_MAPPING_REVIEW. Planner for 2026-12: 5 STOCK_MAPPING_REVIEW, 4 IND_DEMAND_SOURCE_REVIEW, 0 AUTO_ELIGIBLE. EI indirect-material priority is NOT_ESTABLISHED.
- Consumption months that are blank are not evidence either way.
This is a policy decision, not a defect: treat a listed item with blank closing quantity as zero, or keep it unknown. Flipping needs Tally confirmation of what blank means and a reviewed change (`BLANK_MONTH_POLICY`; a stock equivalent does not exist yet). Nothing was fabricated.

## 9. Health
Last 3 hours: 26 jobs, all done. No failed jobs, no waiting locks, no slow active queries; queue drained.

## 10. Not done, by instruction
No merge of stacked PRs, no client, SW or Electron change, #641 stays open pending ChatGPT's verification.

## 11. Blank-quantity correction, recovery and recurring acquisition (2026-12-23 to 2026-12-24)

**Owner decision (verified in Tally by the owner):** reported stock quantities are correct; a blank closing quantity is genuine zero stock; a blank monthly outward quantity is zero consumption.

**Parser correction** (changeset `tools/tally-agent-canonical/changesets/ind-canonical-641-blank-zero`, 3 files; the reviewed v1 changeset is unchanged):
- Stock: a listed closing block with a blank quantity is stored REPORTED 0 (`blank_zero_items` counted). An item with no closing block, a blank rate, an invalid report stay unknown or rejected; a report with no printed quantity at all is still rejected (`NO_QUANTITIES`).
- Monthly: `BLANK_MONTH_POLICY = "ZERO_LISTED"`; a listed month with a blank outward quantity is `NO_MOVEMENT_LISTED` with outward 0. Unlisted months still reject the whole report.
- 71 focused tests pass. Installed with the agent stopped (backup `_ind641_backup_20261223T161537Z`), verified UP_TO_DATE, heartbeat afterwards `v5.14-ind641`. No migration applied earlier was edited.

**Reprocessing through the governed publishers:** today's stock re-fetched and republished (new runs; IND 64 of 64 REPORTED: 60 zero, 4 positive, rates unknown for the 60 zero items; FUEL 6 of 6), and the 11 previously acquired items re-acquired with replace. Replaced rows are archived by the database.

**Scope limit (owner instruction):** current financial year only (company `SASV 2026-2027`, April to November 2026). FY2025-26 was not requested: the group rename is days old and the previous year's company is not reachable through the XML API.

**Recovery result (checked 2026-12-24 02:35 UTC):** `ind_monthly_coverage_v1` for 2026-04 to 2026-11 shows 70 expected, 70 observed, 0 missing for every month ([withheld] rows: 68 REPORTED, 492 NO_MOVEMENT_LISTED, all OBSERVED, 0 negative, 0 legacy rows). 81 monthly publication runs, 0 rejected. The recovery driver finished and removed itself.

**Migrations (new, forward-only, applied atomically per statement and ledgered):**
- `20261223183000_ind_monthly_recurring_acquisition_641`: wrapper `app_private.ind_enqueue_closed_months_v1()` and cron `ind_monthly_consumption_closed_months_daily` (21:50 UTC, last 3 closed months, 10 items per month per run, reviewed enqueuer, backlog guard).
- `20261223190000_ind_monthly_recurring_current_fy_only_641`: restricts the wrapper to the current financial year (never an earlier company).
- `20261223193000_ind_fy_recovery_driver_641`: self-terminating bounded recovery cron (`*/10`), finished and unscheduled.
Cron interplay checked: the recurring job runs at 21:50 UTC, clear of the daily preflight enqueues (00:00, 02:00, 02:30 UTC) and the stock push (03:00 to 04:00 UTC); monthly jobs run at agent priority 20 and 25 against 1 for daily jobs. Its first scheduled run (2026-12-23 21:50 UTC) succeeded. Rollback: `scripts/ind-canonical-641/ind-monthly-recurring-641-rollback.sql`.
**Known limit:** March closes on 1 April, when the new financial year is already current, so March is not requested automatically; it needs a deliberate request while the old company is reachable.

## 12. Verification and remaining genuine exceptions

Verified: stock for 2026-12-24 is 70 of 70 items, none unknown; latest and current-position rows use the canonical table only; no retired job types created in 24 hours; scheduled daily preflight jobs produce `PARSE_IND_STOCK_SNAPSHOT`; no stuck jobs, waiting locks or slow queries; 0 cron failures in 24 hours; canonical tables 11 MB and [withheld] kB. Two older `FETCH_XML` error jobs (2026-12-17 and 2026-12-19) pre-date the cutover and are unrelated.

Planner (shared core, 2026-12): 29 items assessed, **0 AUTO_ELIGIBLE**; EI indirect-material priority is **NOT_ESTABLISHED**. Two causes, both outside the code:

1. **Mapping master (6 items gated STOCK_MAPPING_REVIEW, plus 2 unmapped Tally items).** Six inventory items still carry an old Tally name as a second mapped alias that the current report no longer lists (Absorbent Cotton Wool IP: `Surgical Cotton - 300 G (400 G)`, `Absorbent Surgical Cotton`; Copier Paper - A4: `A4 Paper Bundle`; [material E]: `Finger Cap`; Note Book - College / A4: `Note Book School Size`; Note Book - School: `Note Book College Size`; Stapler Pin No. 10: `Stapler Pin No. 10`). By the reviewed all-or-nothing rule their stock is therefore unknown. Two items in today's report have no mapping: `Copier Paper - A5 (80 GSM)` and `Bleaching powder`. Resolving these is a mapping-master decision (retire or ignore the stale aliases, map the two items) and was not made here.
2. **Demand source (23 items gated IND_DEMAND_SOURCE_REVIEW).** The reviewed rule needs 12 observed closed months of history, or an operator plan, for the 12-month window. Only April to November 2026 (8 months) can be acquired; December 2025 to March 2026 is not reachable. No operator plan exists for these items. The window reaches 12 observed months only after March 2027 is captured (see the known limit above). Options for the owner: enter operator plans for the IND items, or approve a reviewed change to the 12-month rule. Neither was changed.

PEC was checked through the shared core (`app_private.ind_requirement_core_v1`), the same calculation `proc_pec_s5_unified_plan` and the EI section call; the public function itself needs an authenticated PEC reader and was not exercised.

## 13. Closure

Not merged, no client, service worker, module registry or Electron change, #641 stays open pending ChatGPT's verification of this receipt.
