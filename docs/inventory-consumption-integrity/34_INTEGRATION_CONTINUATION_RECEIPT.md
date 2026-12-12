# Receipt 34 — integration continuation (2026-12-09)

Branch `claude/inv-final-closure`, built on PR #583 head `8c5cf758`, then merged with `main` at `8c084ddf`. Nothing was applied to production. No workbook-derived data is in Git. Receipt 33 stays the record of the first pass; this receipt adds what the continuation changed.

## 1. Status key

| State | Items |
|---|---|
| **Verified (executed)** | Planner fixtures S4, S5, JIT, CCF on PostgreSQL 17.5 (also with live function definitions); stock-posting admission test; integrated-PEC diagnosis and its fix; local what-if reconciliation; eleven-name corroboration; agent suite 49 passed, 2 skipped |
| **Prepared, not applied** | `20261209140000_inv_stock_posting_admission.sql (moved to supabase/migrations)`; guarded name-evidence correction (generated locally, kept out of Git); ASUS-PN41 runbook |
| **Blocked on the owner** | ASUS-PN41 operator run (Journal mechanism); production review and apply of the posting admission |
| **Deferred** | Journal parser/request correction (needs operator evidence); planner cutover; C2 publication |

## 2. ASUS-PN41 operator exercise — Prepared, awaiting owner

Exact commands: [ASUS_PN41_OPERATOR_RUNBOOK_20261209.md](prepared/ASUS_PN41_OPERATOR_RUNBOOK_20261209.md). Stage two files on the share by IP, verify the C:/D: layout on the host, stage the installed parser next to the audit tool (hash-checked against the deployed v1.1 digest), run the bundle on the host, copy `summary.json` back through the share. Tally and worker configuration are read-only. **Journal omission mechanism: not yet proven** (original 8 June XML is gone; see receipt 33 section 5). The ancestry diagnosis and any parser correction start as soon as `summary.json` returns.

## 3. Stock Journal policy — implemented as a separate stock-posting layer

**Principle applied.** Stock-posting eligibility and consumption classification are separate. The change touches only the book-stock projection `v_inv_movement_stock_posting` (no database object depends on it; only the local reconciliation SQL reads it). It writes no fact row, no classification, and no consumption or replenishment sign. The consumption-rate, MRP and planner objects are not touched, so consumption-rate integrity is preserved by construction.

**Admission rule P1.** One-sided `Stock Journal : RMS` lines that are still `UNCLASSIFIED`, with a mapped item and a resolved unit: the signed quantity enters the stock equation. `classification_status` stays `UNCLASSIFIED`, so consumption windows stay `CLASSIFICATION_INCOMPLETE`: a bare "Return" never reverses consumption. Stock status for these lines reads `STOCK_POSTED_CONSUMPTION_HOLD`.

**Safeguards kept.** Linked returns, inter-godown transfers, outsourcing custody, material conversion, receipt notes and warehouse receipt/invoice pairs are classified by earlier rules and take their existing branch first. Two-sided unclassified lines, unmapped items and unresolved units stay withheld.

**Production cohort (read-only count).** 550 unclassified one-sided RMS lines with a resolved unit (538 inward on 323 items, 12 outward on 12 items). Narration mix: 452 inward lines say "return", 25 are blank, 21 are "mistake/correction" and 34 are other free text. None is reclassified.

**Honest answer to "does the separation resolve the cohort?"** It resolves the *stock reconciliation* side of the RMS lines, and it cannot dispose the *consumption classification* holds (milestone 07). Those need an evidenced reversal or an owner decision per line; the 143 twelve-month classification holds are unchanged. The larger stock-hold driver in FY26–27 is not RMS at all: 3,159 posting lines on 693 items are `INVOICE_RELATIONSHIP_REVIEW` (receipt-note/invoice pairing), plus 1,100 `CLASSIFICATION_REVIEW` lines, 27 purchase-return reviews, 22 unit reviews and 15 missing-original-issue lines.

## 4. Semi-processed production receipts — implemented in the same layer

**Evidence (read-only).** 110 `production_stub` inward lines, all on 13 **active `semifinished_goods` items**, all with resolved units and positive quantity, in 'RM - Issue' manufacturing journals that also carry 618 RM outward lines. None has a same-day, same-quantity inward in any other voucher type (0 duplicates; 8 have some other same-day inward of a different quantity). 2024-04-09 to 2026-11-17. No placeholder, non-inventory or non-semi-processed stub exists.

**Admission rule P2.** Inward `production_stub` lines on an active semi-finished item, positive quantity, resolved unit: physical quantity enters the stock equation, stock status `PRODUCTION_RECEIPT`. Signs stay 0/0/0, so the receipt is never external procurement demand. A stub on an inactive or non-semi-finished item, or with a non-positive quantity, is not admitted (tested). The independent internal-production and form-changing material planning logic is untouched.

## 5. Reconciliation effect — local what-if, verified against the workbooks

Re-ran the real comparator with P1 and P2 added to each company's canonical aggregates (local, outside Git).

| Company | Parity before → after | Item hold | Mismatch | Negative book |
|---|---:|---:|---:|---:|
| FY24–25 | 828 → **886** | 570 → 512 | 8 → 8 | 0 |
| FY25–26 | 629 → **638** | 507 → 485 | 247 → **260** | 0 |
| FY26–27 | 956 → **987** | 469 → 442 | 8 → **4** | 1 |
| All | 2,413 → **2,511** (+98) | 1,546 → 1,439 | 263 → 272 | 1 |

P2 alone closes 4 of the 8 FY24–25 and 4 of the 8 FY26–27 mismatches exactly, matching receipt 33. P1 moves 107 held rows out of hold: most become parity, and 17 become *visible mismatches* (4 in FY24–25, 13 in FY25–26) because the admitted lines do not match Tally's own movement. That is the intended outcome: those rows were hidden by the hold and now show real unexplained gaps. FY25–26's 247 small residual outward gaps are unaffected and still need raw day XML. These are Tally book balances, not physical stock.

## 6. Eleven workbook name differences — corroborated locally, not all correctable

Method: [name_evidence_correction.py](../../tools/tally-agent-canonical/scripts/name_evidence_correction.py) (4 synthetic tests, no workbook data). Every row needs a unique master-only normalised candidate, an agreeing opening and unit, and exactly one database item.

| Result | Rows | Detail |
|---|---:|---|
| **Corroborated** | 4 | Eucalyptus Oil (FY26–27), Menthol (FY26–27), Label – Prabhanjana Vimarddanam 200 ML (one row per year). One DB item each, unit and opening agree |
| **Unit disagrees — held** | 3 | AG Rose, Bharat Darsan, Jasmine Multipurpose (FY26–27): master unit Kg, database unit L. Converting would need a density that does not exist, so none is invented and none is corrected |
| **No database item** | 4 | Dhanwantharam Kuzhambu 5 Ltr and Mahanarayanathailam 450 ML (both years), master units Tin/Btl: not in the RM/PM/IND inventory master, so there is nothing to attach evidence to |

The guarded UPDATE for the four corroborated rows was generated locally and is **not in Git** (it carries workbook quantities); it updates only rows still at `MISSING_OR_AMBIGUOUS_NAME` with a matching opening and expects exactly four rows. Re-run the tool, review the SQL, then apply on approval. Expected effect: up to four more comparable rows; parity is not asserted until the comparison is re-run after the write.

## 7. Planner verification — Verified

Pinned `@electric-sql/pglite@0.3.15` was installed in a scratch folder outside the repository: no repository manifest or lockfile changed. PostgreSQL 17.5.

| Check | Result |
|---|---|
| Isolated S4, S5, JIT and CCF plan and writer assertions (repository fixtures) | passed |
| Same, replaying the **live** definitions of `create_pr_from_mrp_plan_pec_internal`, `proc_pr_set_manual_delta_pec_internal` and `proc_pec_jit_mrp_plan` exported read-only from production | passed |
| `c2-book-stock-shadow`, protected-path guard (353/353), JIT route contract | 10 tests passed |
| New stock-posting admission test | passed |

Caveat: the three live definitions were re-typed from the read-only export with comments removed; logic is unchanged. This is production-equivalent function logic on fixture data, not a run on production data. No planner cutover.

## 8. Integrated PEC CI diagnosis (PR #583)

**Cause: a stale base, unrelated to inventory.** The failure is `no unauthorized new SQL/SW paths`. The guard compares the PR tree with the current `main` by two-tree diff. `main` gained the EI R8 server and client merges (#584, #585, five commits) after PR #583 was cut, so `main`'s new SQL and test files showed up as differences: `20261208161725_ei_production_approved_cost_reference.sql`, three `rollback-evidence/ei-r8-production` files and three `mis_g7/production_r8` test files. None belongs to this branch. The three receipt-30 migrations were not in the failing list: they are pinned by the reviewed-migration allowlist for head `docs/post-c1-closure-evidence`.

**Classification:** not a regression from this workflow, not a stale assertion, and no genuine integration defect: an unrelated, pre-existing consequence of merging order. **No assertion was weakened.**

**Verification.** After merging `main` into this branch the differences against `main` contain only this work. Running the smoke with `GITHUB_BASE_REF=main` and `GITHUB_HEAD_REF=docs/post-c1-closure-evidence` fails only on the seven older migrations that show CRLF noise in this Windows working tree (see section 11). A clean Linux checkout does not have that noise. PR #583 itself needs `main` merged into it to turn green; that change was not made there.

## 9. Exact migration and worker deployment package

**Database (owner approval needed, in this order):**
1. Review [20261209140000_inv_stock_posting_admission.sql (moved to supabase/migrations)](../../supabase/migrations/20261209140000_inv_stock_posting_admission.sql): one table, a policy of three rows, and one replaced view. Reversible by re-creating the previous view and dropping the table (rollback in the file). It is a `docs/` file by design, so no pin is needed in the protected-path guard. Moving it into `supabase/migrations/` later requires a reviewed pin and a head-branch allowance in `scripts/lib/pec-protected-path-guard.mjs`, as for receipt 30; that is a deliberate review gate and is not added here.
2. After the posting change, re-run the comparison from the receipt-33 pipeline to confirm section 5.
3. Name-evidence correction for four rows (section 6), after re-generating and reviewing the SQL.

**Worker:** no worker file changed. The Journal parser/request correction waits for the operator evidence. The installed worker remains as hashed in receipt 33 section 4.

## 10. Remaining production approvals

| Item | Needed |
|---|---|
| Stock-posting admission (P1, P2) | Owner/reviewer approval to apply; then re-run comparison |
| Four-row name evidence correction | Approval to apply the generated SQL |
| Journal correction + targeted replay | After operator `summary.json`; evidence-named change first |
| Seven-day monitoring, milestone 13/14 | Separate; period not shortened |
| Planner cutover, C2 publication, Approval D, legacy retirement | Not requested; separate explicit approvals |
| Consumption classification of the 143 holds | Owner decision per cohort (evidenced reversal vs hold); P1 deliberately does not decide it |

## 11. Notes and cautions

- Seven older migration files (`20261112…`, `20261126102211`, `20261129081907`) show line-ending differences in this Windows working tree. They were never staged, rewritten or committed.
- `claude/sasv-inventory-c2-closure-z51cu7` was not merged.
- Nothing was uploaded; production access was read-only.
- Local-only scratch (what-if canonicals, generated SQL, DB item lists) lives in the session scratchpad and is not in Git.

## 12. Formal milestones

**10 of 14 accepted, unchanged.** 07 stays open: 143 consumption classification holds are not disposed by stock posting. 10 stays open: parity for 2,413 of 4,223 records today, projected 2,511 after the posting change is applied, with mismatches and the Journal cause still open. 13 and 14 pending.
