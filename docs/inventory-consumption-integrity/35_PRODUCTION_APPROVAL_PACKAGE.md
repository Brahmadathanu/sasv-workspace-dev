# Receipt 35 — consolidated production approval package (2026-12-09)

Branch `docs/post-c1-closure-evidence` (PR #583) and `claude/inv-final-closure` carry the same commits. Nothing below has been applied to production. No workbook-derived payload is in Git.

## 1. Repository and CI — Verified
- PR #583's branch was fast-forwarded to include `main` (EI R8 #584/#585) and this work. The delta against `main` holds only inventory files: three receipt-30 migrations with their guard pins, the readiness workflow, docs and tools, plus the two new pinned migrations below. No EI change is duplicated.
- The seven protected older migrations were never staged and are byte-identical to the branch they came from.
- Remote checks on the pushed head: `integrated-pec` **pass**, `isolated` **pass** (it now runs the posting, supersession and invoice-only tests), Netlify checks pass. The guard was not weakened: two pin entries were added with exact path, LF-SHA-256 and head branches, with 7 new tests (367/367).

## 2. Journal diagnosis — **Pending the owner's `summary.json`**
The bundle is staged at `\\192.168.0.4\tally-agent\operator_stage_20261209` with the corrections requested: no command lines recorded (PID and executable only), no execution-policy override, explicit exit-code checks, data/code roots chosen from evidence (VREG folder plus newest log), a new time-stamped evidence folder (nothing existing is touched), and a hand-over copy of the summary beside the staged files. The owner runs two commands on ASUS-PN41. A background watcher is waiting for `summary-*.json` on the share. If the fresh register excludes the 19 Journal vouchers, the next step is a targeted export (the existing request uses `EXPLODEVOUCHERS No`); no parser change until the evidence names the mechanism.

## 3. Stock-posting migration — Prepared, versioned, pinned
`supabase/migrations/20261209140000_inv_stock_posting_admission.sql` (LF-SHA-256 `2659a8be…6409`, heads `docs/post-c1-closure-evidence`, `claude/inv-final-closure`). Changes only the view `v_inv_movement_stock_posting`.
1. Overlap: one admission per line (`lowest policy_code`), plus a unique index on the active policy key. Tested with deliberately overlapping policies: row count unchanged (production: 176,261 lines = 176,261 posting rows).
2. Direction and sign must agree (IN > 0, OUT < 0). Production check: all 538 inward lines are positive, all 12 outward lines negative, all 110 stubs positive.
3. A semi-finished receipt stays posted if the master is later deactivated (tested).
4. Warehouse receipt/invoice pairs and verified linked returns keep precedence (tested).
5. Consumption, replenishment and wastage signs are untouched: the view does not read or write them.
6. Column contract (13 columns, names, types, order), `security_invoker`, and privileges are identical before and after (tested); the new policy table is RLS-protected with no access except `service_role` select.
7. Local comparison re-run (section 7).

## 4. Opening-evidence supersession — Prepared, versioned, pinned
`supabase/migrations/20261209141000_sasv_opening_evidence_supersession.sql` (`05a9ff7a…d139`). Opening evidence stays append-only. A new append-only table (insert-time checks: row still `MISSING_OR_AMBIGUOUS_NAME`; master name equal after case/space/punctuation; opening equal) plus `app_private.sasv_opening_evidence_effective`. The opening-input SQL now reads the effective view.
- Four corrections (Eucalyptus Oil and Menthol FY26–27; the Prabhanjana label in each year) and four rows classified **outside the RM/PM/IND domain** (Dhanwantharam Kuzhambu 5 Ltr and Mahanarayana Thailam 450 ML, both years; their movement lines are `ITEM_UNMAPPED` only; no inventory item is created) are generated into local files outside Git.
- The three perfume rows (AG Rose, Bharat Darsan, Jasmine) keep their unit hold: master unit Kg, database unit L, no density.
- Tool: `name_evidence_correction.py` now emits INSERTs for review, never UPDATEs. Tests: 50 agent tests pass; supersession PGlite test passes (rejects wrong opening, wrong name, non-pending rows, duplicates, any update or delete).

## 5. Receipt/invoice relationship holds — findings and a prepared, scoped rule
**Cohort:** 3,159 FY26–27 lines on 693 items are purchase invoices (3,011 Credit Purchase, 148 Purchase) outside any reviewed receipt/invoice group. The existing mechanism admits a pair only when tracking names the receipt, quantity and location match, and the pairing is one-to-one.
**Causes (production, norm OK, ungrouped):** about 94% of lines carry no tracking reference and belong to items that never have a receipt note, so the invoice is the only document; a small group has tracking that matches no receipt (35 lines), a group belongs to items that have receipt notes but no tracking (140), and a few have unresolved units or items.
**Local Tally-book corroboration (counts only):** admitting every ungrouped invoice moves 1,061 held rows to parity and 241 to mismatch (FY24–25 424/22, FY25–26 271/169, FY26–27 366/52). By group: invoice-only items without tracking: 776 to parity, 134 to mismatch; items with receipt notes: 285 parity, 60 mismatch or negative (duplicate risk, not admitted); items with tracking: 0 parity, 47 mismatch (genuine ambiguity, not admitted).
**Prepared rule (not applied):** `WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql`. Governed `invoice_only` groups only for an item (per company) whose purchase lines are all resolved inward lines in one unit, with **no tracking reference anywhere and no receipt note in any company**. Production scope: 615 / 551 / 530 items and 3,164 / 3,012 / 2,432 lines (FY24–25 / FY25–26 / FY26–27). Scope test passes (excludes tracked, receipt-bearing, unresolved, multi-unit and already-grouped items; idempotent).
**Policy note for the owner:** this rule rests on the absence of any receipt process and on the Tally book agreeing, not on a positive receipt document. It departs from "do not infer physical quantity from invoice existence" only by that absence. If the owner does not accept it, the cohort stays held and the 776+ rows stay out of parity. The tracked and receipt-bearing groups need document-level review, not a rule.

## 6. Planner verification — Verified with exact exports
Definitions of `create_pr_from_mrp_plan_pec_internal`, `proc_pr_set_manual_delta_pec_internal` and `proc_pec_jit_mrp_plan` were machine-exported (`pg_get_functiondef`), their MD5 matched the server's, and the files were written byte-exact by script. SHA-256: `9c0150dc…8575`, `333bc3a2…c41a`, `96574b0d…4bc14`. S4, S5, JIT and CCF assertions pass on PostgreSQL 17.5 with those definitions.

## 7. Reconciliation counts (4,223 records)
| Step | Parity | Item hold | Mismatch | Negative |
|---|---:|---:|---:|---:|
| Receipt 33 baseline | 2,413 | 1,546 | 263 | 1 |
| After posting admission (P1+P2) | 2,511 | 1,439 | 272 | 1 |
| Plus all ungrouped invoices (upper bound) | 3,572 | 135 | 513 | 3 |
| Plus invoice-only items only (prepared rule, approximate) | ≈3,287 | ≈529 | ≈406 | ≈1 |
Projections are local what-ifs on the real workbooks; the prepared-rule row uses the nearest local grouping. Mismatches rise because admitted invoices that disagree with Tally are now visible. They need raw-source review.

## 8. Deployment, rollback and approvals
**Order after approval:** (1) apply `20261209140000` (posting) — rollback: re-create the previous view from `20261207114342` lines 176–207, drop the policy table; (2) apply `20261209141000` (supersession) — rollback: drop the view and the table; (3) insert the reviewed local supersession payload; (4) optionally run the invoice-only SQL — rollback: delete groups whose evidence starts `INVOICE_ONLY_ITEM_RULE`; (5) re-run the comparison. Each step is separately approvable. **Worker:** no change; a parser or request correction waits for the Journal evidence; rollback for any later worker change is the previous installed file set with the hashes in receipt 33 section 4.
**Not authorised and not done:** applying any migration or data write, worker installation, planner cutover, C2 publication, Approval D, destructive retirement, merging PR #583.

## 9. Milestones
10 of 14 accepted, unchanged. 07 stays open (consumption classification holds are deliberately kept). 10 stays open until the posting change and any invoice decision are applied and the comparison is re-run, and until the Journal cause is closed.
