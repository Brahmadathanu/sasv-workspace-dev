# 33 — Local consolidated closure receipt

Continues [receipt 32](32_POST_CODEX_CLOSURE_RECEIPT.md) from PR #583 head `8c5cf758`. Date 2026-12-09. Run locally on the owner's development PC with read access to the worker share. Formal progress stays **10/14**.

Legend: **Executed** (done here), **Verified** (evidence read back), **Prepared** (in repo, not run on production or the worker), **Blocked**, **Deferred** (policy or approval).

Data handling: the eight workbooks stayed in `D:\tally-reports` (outside Git). All three SHA-256 sets were **verified** against receipt 29 (8 of 8 match). The Supabase project was verified as `sasv-workspace` (`qhmoqtxpeasamtlxaoak`, ap-south-1, PostgreSQL 17.4). Production access was read-only `SELECT`. Nothing derived from a workbook was uploaded. Item-level join output lives only in the local scratch area. No migration was applied, no worker file was changed, nothing was committed or pushed.

## 1. Book-stock reconciliation (Package A) — Executed

The read-only canonical export ran for each fiscal company and the existing local comparator joined it to the matching Stock Summary. FY24–25 and FY25–26 reproduced receipt 31 exactly, which also confirms the pipeline. FY26–27 is new (cutoff 8 Dec 2026, extraction 252/252, `complete = true`).

| Company, cutoff | Records | Book parity | Item stock hold | Quantity mismatch | Negative book |
|---|---:|---:|---:|---:|---:|
| SASV 2024-2025, 31 Mar 2025 | 1,406 | 828 | 570 | 8 | 0 |
| SASV 2025-2026, 31 Mar 2026 | 1,383 | 629 | 507 | 247 | 0 |
| **SASV 2026-2027, 8 Dec 2026** | **1,434** | **956** | **469** | **8** | **1** |
| **Total** | **4,223** | **2,413** | **1,546** | **263** | **1** |

FY26–27 same-cutoff measures: inward match 975, outward match 1,430, closing match 974 of 1,434. Inward and outward were compared separately, so offsetting errors cannot pass. The negative-book row has matching movements (a negative calculated closing, not a data gap).

- **Current-year parity, 956 items:** all active. 584 PM, 365 RM, 7 IND. By kind: 286 directly procured RM (`stock_required` 282, `jit_procured` 4), 78 semi-processed, 584 PM, 7 IND, 1 other RM.
- **Current-year holds, 469:** 243 + 9 directly procured RM, 210 PM, 4 IND, 2 semi-processed, 1 other. Each has an item-specific stock-line hold.
- **New unexplained discrepancies in FY26–27:** 8 (all in the semi-processed Podimarunnu family), plus 1 negative book. None is unexplained noise; see causes.
- **Active versus inactive across all FYs (parity):** 12 of 2,413 parity records are inactive (8 FY24–25, 4 FY25–26, 0 FY26–27). Whole analytical population 2,642 = 2,619 active + 23 inactive.
- **Direct versus semi-processed (whole population, active):** 1,007 directly procured RM, 201 semi-processed, 1,411 PM, IND and other RM.
- **Eleven master/summary name differences (3 in FY25–26, 8 in FY26–27):** every one is whitespace or spelling only (for example `Sri Lakshmi` / `Srilakshmi`, `KUZHAMBU  5` double space) with exactly one candidate in the matching master and no competing candidate. They are resolvable by exact normalised alias. They are **not** added to the counts above: their ingested opening rows carry status `SOURCE_NAME_REVIEW`, and changing that needs a further evidence write. Listed as deferred, no ambiguous case needs an individual hold.
- **Potential item-specific MOS eligibility, FY26–27, same-cutoff parity and an active qualified positive rate:** 3-month **430** (160 direct RM, 31 semi-processed, 239 PM/IND/other), 6-month **587** (191, 51, 345), 12-month **675** (216, 53, 406). Verified-zero demand: 526 / 369 / 272, kept distinct and shown without MOS. 9 parity items are classification-held at 12 months. This is *potential* eligibility: it depends on the C2 rules in section 9, not on a published change.

These are Tally **book** balances only. A same-cutoff match does not certify physical stock; no count was supplied, and none is inferred.

## 2. Root causes of quantity differences — Verified from production lines

1. **Semi-processed stub inwards excluded from the stock equation.** 'RM - Issue' lines with class `production_stub` (direction IN) have `in_stock_equation = false`. For the Podimarunnu family the Tally inward minus the canonical inward equals the stub quantity exactly (for example 247.5 on item 1181 in FY26–27 and 227.5 in FY24–25, 113.4 on item 1140). This explains 4 of 8 FY26–27 mismatches and 4 of 8 FY24–25 mismatches. Whether stubs are stock is an accounting-policy choice (they may double-count the paired Production Note); it is not changed here.
2. **'Stock Journal : RMS' one-sided inwards with free-text narration.** Narrations 'Excess stock' and 'New stock' are classified; 'Return', 'Return stock', 'In stock', blank, 'Entry mistake' and similar are not, so those lines are withheld. This is the whole root of the 142 classification holds (131 items with unclassified inwards, 6 with unclassified outwards since Dec 2025, 6 only earlier in the 12-month window), and a large part of the 1,546 item holds.
3. **Journal vouchers with stock inwards absent from canonical** (Fire Wood). 754,500 Kg FY24–25 and 224,490 Kg FY26–27, matching section 5.
4. **Small residual outward and inward gaps.** 157 of FY25–26's 247 mismatches have no inward gap but a short canonical outward, with values mostly under 1 unit and 160 of the 247 are dried herbs ('(D)' items); several items share identical amounts (two herbs both short by 0.138), which points at a few shared issue vouchers rather than item-level errors. Item 35 has no FY25–26 canonical line at all while Tally shows an outward of 1, so these are movements missing from canonical rather than misclassified ones. The DB alone cannot say which vouchers; the cause needs raw day XML (section 5). They are small in aggregate (835 units outward, 1,982 units inward across 247 items).

The local attribution tool is [book_stock_attribution.py](../../tools/tally-agent-canonical/scripts/book_stock_attribution.py) (no data in Git). Its exact-closure test attributes 4/8 FY24–25 and 4/8 FY26–27 mismatches to non-posting classes, 0 of FY25–26's, and a minority of holds, so cause 4 and the hold residue stay open.

## 3. Residual material exceptions and milestone 07 (Package C) — Verified, not closed

The 143 twelve-month holds, all on active masters: 142 classification + 1 UOM.

| Kind | Holds |
|---|---:|
| RM directly procured, `stock_required` | 110 |
| RM directly procured, `jit_procured` | 6 |
| RM semi-processed | 9 |
| RM other (no procurement mode) | 2 |
| PM | 13 |
| IND | 2 |
| RM, UOM hold (Sandal FS, item 852) | 1 |

Every classification hold traces to unclassified `Stock Journal : RMS` lines. Existing owner policy ([15](15_INVENTORY_VOUCHER_CLASSIFICATION_AND_ACCOUNTING_POLICY.md), [13](13_APPROVAL_B_BUSINESS_DECISIONS.md)) deliberately leaves bare 'Return' and similar narrations unclassified because only a verified issue reversal may reduce demand. The narrations are heterogeneous free text (returns from named departments, sale returns, 'entry mistake', pending issues, one 29,164-unit correction), so no rule is independently supportable from system evidence. Nothing was reclassified. No corrective migration was written, because guessing would reopen decided policy.

**Recommendation for Approval B2 (needs the owner).** Add one narrow rule: one-sided `Stock Journal : RMS` inwards and outwards whose narration is not in the existing reference or adjustment rules become *stock-affecting, demand-neutral* (consumption and replenishment sign 0). That clears stock completeness while leaving demand rates unable to fall from an unverified reversal. A one-time replay through `inv_movement_resolve_line` with derivation receipts follows the receipt 30 pattern. Exact SQL is deliberately held until the owner accepts the policy. Decide separately whether the 29,164-unit and 1,412-unit outward corrections should be held individually.

**Sandal FS (852):** checked once. The only conversion table, `inv_uom_conversion`, has no item column and no Kg↔L pair for this item. No supplier density record exists in the schema. No density was assumed; the quantity hold stays item-specific and unrelated items are not held.

**Milestone 07 assessment: not closed.** Acceptance needs every analytically relevant classification disposed. 143 are not, and the policy decision is the owner's. Closure after Approval B2 would cover 142 holds; the Sandal hold would then be governed as an item-specific exception.

## 4. Remote worker inspection (Package B1) — Executed (read-only)

The share is reachable at `\\192.168.0.4\tally-agent` (ASUS-PN41). **The NetBIOS name `\\ASUS-PN41\…` hangs from this PC; use the IP.** No credentials were entered, no admin share was used, no `.env` value was read (only key names: `SUPABASE_URL`, `SUPABASE_KEY`, `TALLY_URL`, `TALLY_COMPANY`).

**Layout correction.** The share is `C:\tally-agent`: code, `config`, `logs`, `work`. The **installed code and today's logs, however, write the active voucher register working data to `D:\tally-agent\work\vreg-in`** (hard-coded in `agent.py`, `fetch_vreg_local.py`, `inv_movement_job.py`, `parse_rm_pm_issues.py`, `vreg_purchases_job.py`). Log lines from 9 Dec 04:24 UTC show `source=local:D:\tally-agent\work\vreg-in\…` and `VREG_CLEANUP: deleted local XML D:\…`. `vreg_common.py` still names `C:\tally-agent\work\vreg-in`, which on the share holds stale files (latest 7 Aug 2026). The owner's "no D: drive" statement conflicts with this evidence. The first operator step now reports which roots exist.

Installed hashes (SHA-256):

| File | Hash |
|---|---|
| `scripts/agent.py` | `76c885c840514c61d4a679c8002813b92d4eaff5beeec4c8f0f5dd062fa0a6a4` |
| `scripts/inv_movement_parse.py` (v1.1, = install receipt) | `e009224b0e9c5bc53ef4d6ff7958b94732eeda81ca72a3968c454b0c86c53624` |
| `scripts/inv_movement_job.py` | `68d4292d2c01b07cb22eb46422cdfe6b26584c3f5d81fa7bf059f599ccea130d` |
| `scripts/fetch_xml_worker.py` | `53b438a44cbf960ba13918c2166d23226770a2f183652f808d8f232b53b7edfe` |
| `scripts/tally_source_validate.py` | `dd756517d010a552c0e409ea829e5d85c53386ce2844a551fec39bb6b51117c8` |
| `scripts/fetch_vreg_local.py` | `24dfc7086157ac275bc60e98f04818945ec2af37acf56f60bd57b5478eb5b21f` |
| `scripts/vreg_common.py` | `7645325e60b41f634f5d4b9e48ad8a2037e51095e029e024d6af5814af2d6fd5` |
| `scripts/parse_rm_pm_issues.py` | `04331bcd5b3a77651843acc0d6b9199f98859b82ab41c27d92ec32f4fde6faa4` |
| `scripts/parse_item_monthly_consumption.py` | `f3c733ebc1991e97942b131779eb596d2d7471fd38a6557171487abfaa3bf5ce` |

The canonical request is built in code (`inv_movement_job.build_envelope`): Export / Data / `Voucher Register`, `SVFROMDATE` = the day, **`EXPLODEVOUCHERS No`**. The `config\requests\inv_*.xml` files are dispatch markers only, never sent to Tally. Source validation is `tally_source_validate.py`. The loopback endpoint is `TALLY_URL` (value not read).

## 5. Journal recovery and omission mechanism (Package B2–B4) — **Blocked, narrowed**

**No original 8 June Voucher Register is retained.** Evidence: (a) `D:\tally-agent\work\vreg-in` is not reachable through the share and the retained C: copy has no 8 June file; (b) the 30 Nov 17:58 sales job refetched 2026-06-08 (38,117 KB, 38,992,744 bytes), parsed 49 sales vouchers, and the cleanup step then deleted the XML (log line `VREG_CLEANUP … deleted`); (c) the 5 Dec canonical run (`parsed=1660 stored=154`) and the 8 Dec census parse in memory. Neither digest (`0e726898…`, `27396518…`) can be matched to a file; the second is the census result digest only.

The mechanism is **not yet proved**. What the evidence does establish:

- The omission is at or before parser admission for voucher type `Journal` (receipt 30) and the parser reads inventory only from direct children `ALLINVENTORYENTRIES.LIST`, `INVENTORYENTRIES.LIST`, `INVENTORYENTRIESIN/OUT.LIST` of a voucher. A stock item nested under a ledger entry (for example `ALLLEDGERENTRIES.LIST/INVENTORYALLOCATIONS.LIST`) is never read and no warning is raised.
- Six retained raw registers from the same worker (1 Apr, 1 May, 1 Jun, 5 Jun, 6 Aug, 7 Aug 2026; the other retained files are 234-byte stubs) were parsed locally. They contain 50 vouchers of exact type `Journal` and **no stock item anywhere inside any of them**; in the three large registers where Journal quantity tags were inspected (1 Jun, 5 Jun, 6 Aug), every Journal `ACTUALQTY` is a cost-centre allocation quantity. Every other voucher type keeps its stock under a parser-read container. So on those days Journals are accounting-only, and the 8 June Fire Wood Journals are unlike them. That makes a general nested-structure correction a hypothesis, not a finding, and the request setting `EXPLODEVOUCHERS No` is a second candidate.
- The 19 vouchers carry a supplier-style party name and 224,490 Kg inward at Warehouse No.2. Their accounting treatment (receipt, retrospective booking, adjustment or conversion) is not established, and no balancing adjustment was created.

**Prepared for the one host-local exercise** (consolidated, read-only):

- [ASUS_PN41_OPERATOR_BUNDLE.ps1](prepared/ASUS_PN41_OPERATOR_BUNDLE.ps1): detects the actual C:/D: roots, searches both for any 8 June file and compares decompressed digests with both receipt digests, takes one fresh validated extraction with exclusive-create, runs the new audit against every candidate source using the 19 voucher numbers, and lists tasks and services by name. It parsed with zero errors.
- [journal_ancestry_audit.py](../../tools/tally-agent-canonical/scripts/journal_ancestry_audit.py): per-voucher ancestry of every stock element, whether it is under a parser-read container, the quantity and godown, ledger roles, and what the parser emitted; plus a whole-file census of stock paths by voucher type. Names are hashed unless `--names`. Three sanitised fixture tests pass (the Python agent suite is now 45 passed, 2 skipped).

**Gated correction (not implemented).** After the bundle names the structure, the smallest change is to teach `parse_movement_lines` to read that container (or to change the request's explode setting), emit lines with the original voucher/line identity (`guid#entry.alloc`), and rely on the existing `(company, voucher_guid, line_key)` uniqueness for idempotency. Guards against double counting: the parser change only emits lines; `v_inv_movement_stock_posting` and the warehouse-receipt reconciliation already decide purchase versus receipt posting. Replay strategy: re-extract only dates that the census shows contain Journal-type or nested-container stock (targeted, not three years), through the existing retrospective path, with before/after movement, rate and book-stock expectations captured first. Fire Wood consumption (May 0, June 105,000 Kg, averages 38,483.333 / 48,525 / 36,871.083 Kg per month) is outward and must not move; a correction that adds only inwards cannot change it. Rollback is the receipt `backup_dir` plus the installer's rollback flag in the handoff note.

## 6. Production-equivalent planner verification (Package D) — Partly verified, not complete

**Verified:** PR #583's `isolated` readiness check succeeded on head `8c5cf758`; the earlier PGlite 0.3.15 and PostgreSQL 17.5 fixture executions in receipts 30 and 31 (S4, S5, JIT, CCF generate/apply, MOQ, commitments, duplicates, stale signature, frozen evidence, withheld, verified-zero, protected active PRs). Local Python suite: 45 passed, 2 skipped.
**Not done:** PGlite is not installed on this PC, and installing it needs a network download I did not take without approval. The representative-production-input run and the production cutover package (function definitions, grants, rollback) were therefore not produced here. C2 is not ready.

## 7. C2 item-specific book-stock/MOS gate — Prepared design, not published

Eligibility for item *i* and window *w* requires all of: explicit supported opening; complete extraction for every date opening → cutoff; same-company, same-scope, same-UOM Tally closing evidence; exact separate inward and outward parity; no applicable unresolved stock-affecting line; qualified positive replenishment rate for *w*. Then `MOS = eligible stock / rate`. Verified-zero demand gives no MOS and is displayed distinctly. Anything else keeps MOS null and the priority component neutral at 50. Items qualify independently; one item's hold never blocks another.

Certificate lifetime: a parity record binds `(item, company, cutoff, evidence hash, line-set fingerprint)`. It is **invalidated** by any new or altered movement for the item dated on or before the cutoff, any later line after the cutoff (the certificate then covers history only, and current stock is *not* certified), a change in the master/UOM/alias fingerprint, or evidence older than the freshness bound. Re-certification needs a new same-cutoff summary comparison. This repeats the existing `c2-book-stock-shadow.mjs` contract; the new 2026-12-08 results are its first real input. No banner or UI change; PR #582 is untouched.

## 8. Operational monitoring (Package E) — Verified once, 2026-12-09

- Extraction: 365/365, 365/365, **252/252 through 8 Dec**. Failed dates **0**. Integrity exceptions **0**. Duplicate canonical keys **0**.
- Active cron: daily refresh `15 0 * * *`, probe `15 23 * * *`, retrospective 45-day `20,40 2 * * *`, hourly recovery `15 4-17 * * *`, preview refresh `*/5`. The refill and morning-trial jobs are inactive.
- `FETCH_XML` last 24 h: 317 done, 19 queued, 1 in progress, 0 errors. Queue admission is consistent with the 07:50 IST retrospective admission, not missing dates.
- Registry holds `20261208161725`, `20261208164712`, `20261208165058`, `20261208165632`.
The seven-day period continues; milestone 13 stays open.

## 9. Installed monthly consumables writer — Verified, dormant

`PARSE_CONSUMABLES_MONTHLY` is registered in the installed dispatcher (`agent.py` lines 99 and 1170) and imports `parse_and_load_consumables_monthly` from `parse_item_monthly_consumption.py`, which deletes then inserts into `public.tally_consumables_monthly_snapshot`. Retained evidence: the table has 528 rows for FY25–26 only, first insert 2025-09-10 07:52, **last insert 2025-09-10 08:07** (15 months ago); `etl_jobs` holds no `PARSE_CONSUMABLES_MONTHLY` job; no `pg_cron` job references it. Its Tally request template `item_monthly_summary_request.xml` ran as `FETCH_XML` once on 2026-12-05 (one done, one error). That is the only recent activity; no parser job followed. Scheduled-task and service state needs the host (step 5 of the bundle). The similarly named `PARSE_CONSUMABLES_STOCK_SNAPSHOT` (856 done, last 9 Dec 02:30) is a different, shared component and is **not** part of the legacy writer. Nothing was disabled.

**Freeze and restore manifest.** Freeze: stop adding `PARSE_CONSUMABLES_MONTHLY` jobs (none exist) and leave the registration in place; deploy a one-line guard only after Approval D. Restore: nothing runs today, so restore is simply not applying the guard. Retire last: the handler, the import, `tally_consumables_monthly_snapshot` readers and the table. Preserve Cron 51, VREG acquisition, RM/PM issue ingestion, `tally_rm_pm_issues_snapshot` and its views, batch usage, MRP, stock snapshots, purchases, costing, EI, canonical ETL and audit evidence. No destructive step before Approval D and the observation period.

## 10. Repository, migrations, CI (Package F)

No new migration exists and none was applied; the three receipt 30 versions are registered and are not replayed. No protected-path pin change is needed. The seven older migration files still show line-ending-only differences in this worktree; they were not touched. Changed files in this worktree (uncommitted): `book_stock_attribution.py`, `journal_ancestry_audit.py`, `test_journal_ancestry_audit.py`, `ASUS_PN41_OPERATOR_BUNDLE.ps1`, this receipt, tracker and handoff-note edits. PR #583 `integrated-pec` ("PEC Integrated Browser Acceptance") is failing on head `8c5cf758`; the `isolated` inventory check passes. The failure is in the PEC browser workflow, not a file this branch changes; I did not diagnose it further.

## 11. Formal milestone count: **10/14**

07 in progress (143 holds need policy decision B2). 10 not accepted: book parity is evidenced for 2,413 of 4,223 records, but 1,546 are held and 263 mismatched, and Journal/residual causes are open. 13 and 14 pending.

## 12. Indispensable approvals and operator actions

1. **Operator, once:** run `prepared/ASUS_PN41_OPERATOR_BUNDLE.ps1` on ASUS-PN41 and return `summary.json` (it also settles whether `D:\tally-agent` is the live data root).
2. **Owner policy B2:** accept or amend the demand-neutral rule for unclassified one-sided `Stock Journal : RMS` lines; decide the stub-inward policy for semi-processed Podimarunnu RMs.
3. **After step 1:** approve the evidence-named Journal parser/request correction, then a targeted replay, then the 11 normalised-name rows and re-run of this receipt's comparison.
4. **Approval to install PGlite** (or run in CI) for the production-input planner verification and cutover package.
5. **Approval C2 publication** and **Approval D retirement** stay separate and are not requested yet.
