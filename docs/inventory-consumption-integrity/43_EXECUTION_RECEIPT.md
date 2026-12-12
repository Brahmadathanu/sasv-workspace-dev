# Receipt 43 — Handover package: FY2024-25 probe, migration 20261210130000 committed, scratch table restricted (2026-12-11)

Scope was only the four handover items. No extraction was admitted, no job enqueued beyond the one probe, cron 77 stays inactive, no scheduler created, no migration reapplied, worker not touched.

## 1. Preflight and the single FY2024-25 probe
| Check (05:05–05:06 UTC) | Result |
|---|---|
| Cron 77 `inv_targeted_journal_recovery_20261210` | `active = false` |
| ETL queue | 0 queued / running (statuses in last 3 days: done, error only); last job finished 04:23:39 UTC, so the 60 s cooldown was satisfied |
| Worker share / agent | `\192.168.0.11\tally-agent` reachable; agent log idle after job `879316b9` |
| FY24-25 loaded in Tally | confirmed by the probe itself (Claude cannot see Tally directly; the probe selects the company on the real host) |

One probe only: job `2fb62c6d-1747-430d-93b5-bc7130875067`, run key `probe-v12-20261211-handoff`, enqueued 05:06:29 UTC.
**Result: SUCCESS. Receipt ID `1345`, created `2026-12-11 05:09:19.278554+00`, started 05:09:08, finished 05:09:18 UTC, `parser_version inv-movement-v1.2`, no failure code**; log line `INV_MOVEMENT probe company='SASV 2024-2025' date=2024-04-14 ok ... parser=inv-movement-v1.2`. After it: cron 77 still inactive, queue 0. No retry was needed and none made.

## 2. Migration `20261210130000_inv_journal_ledger_stock_classification` (already applied; not reapplied)
- LF sha256 `10a730bb7a934ec41361e8f342caf8dfad15a97a3467a0518ed03c36c67e7a56`, equal to the registry record ChatGPT read back.
- Content: 6 `inv_movement_class_rule` rows (priority 74, notes `R38:%`: Journal IN, and paired Journal OUT shape BOTH, for RM/PM/IND → `adjustment_positive` / `adjustment_negative`, signs 0, `in_stock_equation false`) and 2 `inv_stock_posting_admission_policy` rows (`JOURNAL_LEDGER_STOCK_IN_ADJ`, `JOURNAL_LEDGER_STOCK_OUT_ADJ`), plus a set-based reclassification of existing `UNCLASSIFIED` Journal lines.
- Why: the first real v1.2 job (pilot, 8 Jun 2026) recovered 19 Fire Wood Journal lines that were admitted to stock but left `UNCLASSIFIED`, which made the June 2026 consumption month `CLASSIFICATION_INCOMPLETE` for Fire Wood.
- **Verified effect (production, before this receipt):** 19 Journal lines `UNCLASSIFIED` → `CLASSIFIED / adjustment_positive`; posting status still `STOCK_POSTED_JOURNAL_BOOK`, 19 lines, 224,490 Kg, no double posting; Fire Wood June 2026 `CLASSIFICATION_INCOMPLETE` → `VALID` at 105,000 Kg, May 2026 `VERIFIED_ZERO`; integrity exceptions 0. Consumption, replenishment and wastage signs of the new rules are 0, so no demand quantity moved. Not accepted from this report alone per ChatGPT's note: the rule rows and policy rows can be read back with `select * from inv_movement_class_rule where note like 'R38:%'`.
- Rollback: `prepared/RECEIPT_38_ROLLBACK.sql` (resets R38-classified lines to UNCLASSIFIED, deletes the 6 rules and 2 policy rows, deletes registry version `20261210130000`). **Not executed**; the registry row's rollback column was recorded as null by the apply script, so this file is the rollback of record.
- Repository: migration, pin in `REVIEWED_SASV_STOCK_POSTING_PINS` for heads `docs/post-c1-closure-evidence` and `claude/inv-final-closure`, guard test (pinned set now 8 = 5 earlier + ChatGPT's two + this one), rollback, signature evidence. The seven CRLF-differing migrations were not touched or staged.

## 3. `public._tmp_r38_presig`
- Still needed: **yes, until the three-year reconciliation is accepted.** It holds 34 rows (company, date, count, md5 of sorted `line_hash` of non-Journal lines) captured at about 15:17 UTC on 10 Dec, after the 8 Jun pilot and before any other replay date; post-replay comparison of the same signature proves the existing source lines did not change. The 2026-06-08 row is post-pilot.
- Evidence preserved in Git: `prepared/R38_PRE_REPLAY_SIGNATURES.json` (34 rows).
- Exposure fixed (production): row-level security enabled; `anon`, `authenticated` and `public` privileges revoked; `service_role` keeps access (ACL now `postgres`, `service_role` only); table comment records the purpose and the cleanup rule. No data was changed.
- Cleanup (not performed): after reconciliation is accepted and the JSON is retained, run `drop table public._tmp_r38_presig;` (single statement; the JSON file is the permanent copy).

## 4. Repository and remote coordination
- Local branch `claude/inv-final-closure` was committed, then **merged** with `origin/docs/post-c1-closure-evidence` (ChatGPT's receipts 39–42, controller SQL, policy document and two pins arrive intact: the four receipts are byte-identical to the remote) and again with the latest `origin/main`; one conflict (the pin-lookup list in `pec-protected-path-guard.mjs`) was resolved by keeping both sides' entries. Nothing was force-pushed.
- Guard test passes; the local static smoke, run with the CI base/head settings, flags only the seven known CRLF-differing migrations (not normalised, not staged).
- This receipt is 43 so as not to touch 39–42.

## 5. Unchanged
Formal milestones **10/14**; no stock-parity claim (extraction completion is not parity); eight opening-evidence records still held; no planner cutover, C2 publication or Approval D; monitoring continues, three-day parser acceptance running. Controller activation and reconciliation stay with ChatGPT.
