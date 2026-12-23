# IND canonical cutover: production acceptance receipt (issue #641)

Date: 2026-12-23. Reviewed head: `1e1cfea33aa99d99a67f00d76e85c41229313422` (PR #677, accepted in comment 7988247627). Production project `qhmoqtxpeasamtlxaoak`.

**Status: PARTIAL. Deployed and acquiring; blank-quantity policy decision outstanding. Bulk consumption recovery is paused on purpose.**

## 1. Preflight (before the agent stop)
0 queued or in-progress `etl_jobs`, 0 waiting locks, 0 applied versions, planner md5 `ad06a1eb9790a84101a4a53752bea7f4`, latest ledger `20261222153000`, agent `v5.13`.

## 2. Agent stop (manual on PN41, owner)
Heartbeat for ASUS-PN41 froze at 15:04:07 UTC, `agent_task.log` ended at `^C`, 0 active jobs. Remote process control was unavailable (RPC), so the stop was verified by heartbeat and log, not by process list.

## 3. Installer
Dry run: REPLACE x5, NEW x4, RETIRE x3, no pre-image mismatch. Apply with `--confirm-agent-stopped`, then `--verify`: all 12 entries UP_TO_DATE. Backup `_ind641_backup_20261223T152007Z`; retired parsers in `scripts/_retired_ind641/`.

## 4. Atomic migration deployment
- Attempt 1 rolled back entirely. Cause: the wrapper's final check expected the fixture planner ACL (`{postgres=X/postgres,authenticated=X/postgres}`); production's real ACL also has `service_role=X/postgres`. A wrapper post-check error, not a migration defect. Verified after the rollback: planner md5 unchanged, no ledger rows, legacy tables intact.
- Attempt 2 committed, one `DO` block, embedded texts md5-verified (candidate `0f0936e6…`, cutover `cf3cd712…`). The check now compares the planner ACL with its pre-state. Corrected in `scripts/ind-canonical-641/deploy-atomic-641.sql` (not re-run as a file; the executed block was equivalent).
- Verified: ledger `20261222190036`, `20261223120000`; planner md5 `16eee2702ba4eb246e5284d58bad7ef8`, ACL unchanged; canonical stock 20,838 rows (2,754 FUEL = 2,754 archived); monthly 528 rows (220 OBSERVED, 308 PLACEHOLDER, none deleted); no API-role write grant on canonical tables; publishers executable by `service_role` only.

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
Dry run planned exactly one item. Pilot item `18 MM x 65 M Adhesive Tape`, 2026-04..2026-11, run `46af7377-ad21-4b1e-961c-2a998c8b273c` (FETCH `56515bd9-f647-493f-b996-d87f2a00fe7f`, PARSE `489baea7-a697-4dba-bb79-8f1755951284`): 8 of 8 months REPORTED (59, 94, 42, 40, 20, 24, 22, 54 Nos), consistent with its earlier history. Format validated for reported months.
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
