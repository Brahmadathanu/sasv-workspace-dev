# 32 — Post-Codex contained closure receipt

Continues [receipt 31](31_C2_READINESS_EXECUTION_RECEIPT.md) (PR head `e1eaac9d`, no later Codex commits found). Date 2026-12-09. No workbook-derived data was transmitted or committed. No production mutation, planner switch, C2 publication, retirement or merge occurred.

Legend: **Executed** (done this session), **Verified** (evidence checked), **Prepared** (in repo, not run on production), **Blocked**.

## 1. Milestone 07 acceptance assessment — NOT accepted (stays IN PROGRESS)
- Verified (project metadata): `sasv-workspace`, ref `qhmoqtxpeasamtlxaoak`, ap-south-1, PostgreSQL 17.4, ACTIVE_HEALTHY.
- Residual holds carried from receipt 31 (not re-queried; unchanged evidence): 142 classification-held items and 1 UOM-held item (Sandal FS, item 852, quantity withheld pending conversion evidence). The 36 owner decisions were not reopened.
- Live ETL health still reports unresolved lines per company: unclassified 18,440 / 3,994 / 1,373 and unmapped-relevant 39,478 / 23,217 / 12,737 (FY24-25 / FY25-26 / FY26-27). These are line counts across all materials and include inactive and out-of-scope traffic, so they do not by themselves give the active-procurement residual.
- Not done: the split of residual holds into active procurement versus historical/inactive materials. It needs a per-item query on the production projection, and I did not run it. Acceptance with narrowly scoped exceptions cannot be recommended until that split exists; Fire Wood Journal semantics (below) are also open.

## 2. Book-stock reconciliation
- Verified: SASV 2026-27 coverage is now **252/252 through 2026-12-08**, 0 failed, last success 2026-12-09 00:43 UTC. The 8 Dec cutoff is therefore extractable.
- Item-level counts unchanged from receipt 31 (4,223 records): BOOK_PARITY 1,457; item stock hold 1,077; quantity mismatch without hold 255; cutoff pending 1,434.
- Blocked: the 1,434 FY26-27 records cannot be compared. The Stock Summary workbook exported at the 8 Dec 2026 cutoff is not accessible from this container (no workbook files found). Exact missing input: the Stock Summary export (xlsx) for SASV 2026-2027 as of 8 Dec 2026, to be run locally through `tools/tally-agent-canonical/scripts/reconcile_book_stock.py` with the read-only export `prepared/SASV_BOOK_STOCK_RECONCILIATION.sql`. Nothing needs uploading.
- Results remain Tally book stock only. No physical count exists; none is inferred. Calculated canonical balances were not used as their own validation.

## 3. Planner verification
- Executed: disposable PostgreSQL 17.5 fixture run (`run-isolated-planner-fixtures.mjs`): JIT, S4, CCF and S5 plan and writer assertions passed. `c2-book-stock-shadow`, protected-path guard and JIT route contract tests: 10/10 pass.
- Not re-executed against production data; I did not extend the fixtures to cover each priority item (withheld vs verified-zero, MOQ/duplicates, stale-input rejection, frozen evidence) beyond what the existing assertions exercise. This is not full production-data parity.

## 4. Operational monitoring (live, 2026-12-09)
- Coverage: 365/365, 365/365, 252/252; no failed or unavailable days.
- Active cron: daily refresh (00:15 UTC), daily probe (23:15 UTC), retrospective 45d (02:20/02:40), hourly recovery (04–17), preview material month refresh (5 min). Refill and the morning trial jobs are inactive.
- Queue: 5 job groups; one `inv_company_probe` error on 2026-12-07 (probe gate failure noted in receipt 31), later probes done.
- ETL health reports 37 pending jobs for FY26-27 although the queue view shows no pending template rows; the cause was not investigated.
- Integrity alerts and projection freshness were not re-queried. Full operational acceptance remains open.

## 5. Windows operator procedure
Prepared: [prepared/ASUS_PN41_JOURNAL_AND_WRITER_EXERCISE.md](prepared/ASUS_PN41_JOURNAL_AND_WRITER_EXERCISE.md) covers raw Voucher Register XML for 8 June 2026, the 19 Fire Wood Journal vouchers and counterparts, why Journal movements were omitted, and the installed monthly consumables writer. Journal quantity 224,490 Kg stays unexplained; no balancing entry or accounting treatment is inferred. Blocked on an on-site operator.

## 6. CI and migration registration
- Verified: migration versions 20261208164712, 20261208165058, 20261208165632 and 20261208161725 are present in the live registry (version match only; I did not re-hash payloads; receipt 31 recorded byte equality for the three PR #583 files).
- Working tree shows CRLF-only line-ending noise in seven older migrations; it was stashed (`crlf-noise-pre-session`) and not committed. Some files reappeared modified after the merge; they are not part of this change.
- CI: `.github/workflows/sasv-inventory-readiness.yml` runs fixtures and tests only. Remote CI status for this commit is not yet observed. No protected-path control was weakened.

## 7. Remaining owner actions
1. Provide the 8 Dec 2026 Stock Summary workbook locally for the reconciler (no upload).
2. On-site operator to run the ASUS-PN41 exercise and return redacted results.
3. Decide treatment of Sandal FS Kg/L conversion evidence.
4. Approve the active-procurement residual-hold split and any scoped exception policy for milestone 07.

## 8. C2 activation readiness — NOT ready
Open: current-cutoff comparison, 255 unexplained mismatches, 1,077 holds, Fire Wood Journal, production-equivalent integration, and held items. Publication needs separate approval.

## 9. Formal milestone count: **10/14** (unchanged). Milestone 07 in progress; 10, 13, 14 pending.
