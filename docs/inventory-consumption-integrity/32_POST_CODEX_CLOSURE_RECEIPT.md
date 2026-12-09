# 32 — Post-Codex contained closure receipt

Continues [receipt 31](31_C2_READINESS_EXECUTION_RECEIPT.md) (PR head `e1eaac9d`, no later Codex commits found). Date 2026-12-09. No workbook-derived data was transmitted or committed. No production mutation, planner switch, C2 publication, retirement or merge occurred.

Legend: **Executed** (done this session), **Verified** (evidence checked), **Prepared** (in repo, not run on production), **Blocked**.

## 1. Milestone 07 acceptance assessment — NOT accepted (stays IN PROGRESS)
- Verified by me (project metadata): `sasv-workspace`, ref `qhmoqtxpeasamtlxaoak`, ap-south-1, PostgreSQL 17.4, ACTIVE_HEALTHY. The 36 owner decisions were not reopened.
- Residual holds, **reported by ChatGPT's independent read-only production check (not re-run here)**: 3/6/12-month holds **78/95/143** (supersedes the 78/94/142 carried from receipt 31). The 12-month 143 are 128 RM, 13 PM and 2 IND items, including one RM UOM hold (Sandal FS, item 852; quantity hold retained pending conversion evidence).
- All holds are associated with **active material masters**. Active master status is not proof of direct-procurement eligibility: the master flag does not show that an item is bought directly (versus intermediate, converted or no longer purchased). No per-item procurement-eligibility split has been established, so the number of holds that actually block procurement planning is not yet known.
- Live ETL health still reports unresolved lines per company: unclassified 18,440 / 3,994 / 1,373 and unmapped-relevant 39,478 / 23,217 / 12,737 (FY24-25 / FY25-26 / FY26-27). These are line counts across all traffic, not an item-level residual.
- Assessment: milestone 07 cannot be accepted yet. Acceptance with scoped exceptions needs the procurement-eligibility split of the 143 holds, plus Fire Wood Journal semantics (section 5).

## 2. Book-stock reconciliation
- Verified: SASV 2026-27 coverage is now **252/252 through 2026-12-08**, 0 failed, last success 2026-12-09 00:43 UTC. The 8 Dec cutoff is therefore extractable.
- Item-level counts unchanged from receipt 31 (4,223 records): BOOK_PARITY 1,457; item stock hold 1,077; quantity mismatch without hold 255; cutoff pending 1,434.
- Pending: the 1,434 FY26-27 records are not yet compared. The owner has already supplied the 8 Dec 2026 Stock Summary workbook for a local session (it is not in this cloud container, and no fresh export is requested). Run it locally through `tools/tally-agent-canonical/scripts/reconcile_book_stock.py` with the read-only export `prepared/SASV_BOOK_STOCK_RECONCILIATION.sql`. Nothing is uploaded.
- Results remain Tally book stock only. No physical count exists; none is inferred. Calculated canonical balances were not used as their own validation.

## 3. Planner verification
- Executed: disposable PostgreSQL 17.5 fixture run (`run-isolated-planner-fixtures.mjs`): JIT, S4, CCF and S5 plan and writer assertions passed. `c2-book-stock-shadow`, protected-path guard and JIT route contract tests: 10/10 pass.
- Not re-executed against production data; I did not extend the fixtures to cover each priority item (withheld vs verified-zero, MOQ/duplicates, stale-input rejection, frozen evidence) beyond what the existing assertions exercise. This is not full production-data parity.

## 4. Operational monitoring (2026-12-09)
Reported by ChatGPT's independent read-only checks (not re-run here): reporting coverage **982/982 through 8 Dec**, current FY delay 0, failed reporting dates 0, integrity exceptions 0, dirty projection months 0. The 37 queued jobs came from the scheduled retrospective admission at 07:50 IST on 9 Dec (explains the earlier "37 pending").

Observed by me: per-company extraction coverage 365/365, 365/365, 252/252 through 8 Dec with no failed days. Active cron: daily refresh, daily probe, retrospective 45d, hourly recovery, 5-minute preview refresh; the refill and morning trial jobs are inactive. One probe error on 2026-12-07 (later probes done).
Zero integrity exceptions do not resolve the item-specific holds. Full operational acceptance (milestone 13) remains open.

## 5. Windows operator procedure
Prepared: [prepared/ASUS_PN41_JOURNAL_AND_WRITER_EXERCISE.md](prepared/ASUS_PN41_JOURNAL_AND_WRITER_EXERCISE.md) covers raw Voucher Register XML for 8 June 2026, the 19 Fire Wood Journal vouchers and counterparts, why Journal movements were omitted, and the installed monthly consumables writer. Journal quantity 224,490 Kg stays unexplained; no balancing entry or accounting treatment is inferred. Blocked on an on-site operator.

## 6. CI and migration registration
- Verified: migration versions 20261208164712, 20261208165058, 20261208165632 and 20261208161725 are present in the live registry (version match only; I did not re-hash payloads; receipt 31 recorded byte equality for the three PR #583 files).
- Seven older migrations show line-ending-only differences in the working copy (content diff empty). Per owner instruction they are neither normalised nor committed; committed contents are preserved. They are not part of this change.
- CI: `.github/workflows/sasv-inventory-readiness.yml` runs fixtures and tests only. Remote CI status for this commit is not yet observed. No protected-path control was weakened.

## 7. Remaining owner actions
1. Run the already-supplied 8 Dec 2026 Stock Summary workbook through the local reconciler (no upload, no fresh export).
2. On-site operator to run the ASUS-PN41 exercise and return redacted results.
3. Decide treatment of Sandal FS Kg/L conversion evidence.
4. Establish which of the 143 holds are direct-procurement items, and approve any scoped exception policy for milestone 07.

## 8. C2 activation readiness — NOT ready
Open: current-cutoff comparison, 255 unexplained mismatches, 1,077 holds, Fire Wood Journal, production-equivalent integration, and held items. Publication needs separate approval.

## 9. Formal milestone count: **10/14** (unchanged). Milestone 07 in progress; 10, 13, 14 pending.
