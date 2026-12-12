# Receipt 36 — Production execution, structural completeness and Fire Wood recovery (2026-12-09)

Supersedes the *execution* parts of receipt 35 (35 stays as the policy record). Status words are strict:
**APPLIED** = changed in production and verified; **TESTED** = proven in an isolated fixture, not applied; **PROJECTED** = estimate;
**BLOCKED** = needs an action only the owner can take.

## 1. Validation of the three Fire Wood Stock Item Register workbooks (local only, not in Git)

| File | SHA-256 | Company / period (header) | Data rows |
|---|---|---|---|
| `D:\tally-reports\Fire_Wood_2024-2025.xlsx` | `be62b2fb…0019` | Santhigiri Ayurveda & Siddha Vaidyasala · 1-Apr-24 to 31-Mar-25 | 408 + opening + totals |
| `D:\tally-reports\Fire_Wood_2025-2026.xlsx` | `99137d90…b537` | same · 1-Apr-25 to 31-Mar-26 | 318 + opening + totals |
| `D:\tally-reports\Fire_Wood_2026-2027.xlsx` | `0314b4eb…68a0` | same · 1-Apr-26 to 9-Dec-26 | 243 + opening + totals |

Every workbook has the same structure (Date, Particulars, Vch Type, Vch No., Inwards, Outwards, Closing). Opening + inward − outward = closing holds in each
year and at every printed running balance (0 running-balance mismatches). Year-to-year: closing 204,724 → opening 204,724; closing 13 → opening 13.
The eight earlier workbooks were not touched.

## 2. Exact Fire Wood recovery population

Compared with canonical `inv_movement_line`: **every Credit Purchase, Firewood-Issue and Stock Journal : RMS row already matches exactly**
(purchases 270,230 and 137,090; issues 637,151 / 501,641 / 304,850; RMS 8,537). The only omitted transactions are the **plain `Journal` vouchers (parser v1.1 never read them)**:

| Year (company) | Journal vouchers | Distinct dates | Inward Kg | Outward Kg | Notes |
|---|---:|---:|---:|---:|---|
| 2024-25 | 88 (+1 outward row, voucher 246 on 6-Apr-24) | 31 (4-Apr-24 … 14-Jan-25) | 754,500 | 190 | All FY24-25 Fire Wood inward arrives as Journals (six supplier ledgers); no Credit Purchase exists |
| 2025-26 | 1 | 1 (15-Jan-26) | 26,700 | 0 | |
| 2026-27 | 19 | 1 (8-Jun-26) | 224,490 | 0 | the verified pilot |
| **Total** | **108** | **33** | **1,005,690** | **190** | none is already recorded; no amendment, reversal or duplicate pair appears |

Dry-run admission (`enqueue_inv_movement_range(..., p_dry_run => true)`) returned **WOULD_ENQUEUE for all 33 dates** (run keys `redo-journal-20261209-pilot` and `-hist`; `redo…` bypasses the COMPLETE-day skip).
The actual enqueue is **BLOCKED** on the worker parser (§6): replaying with v1.1 would change nothing.

**Systemic exposure.** The canonical table contains no `Journal` line for *any* item. Only Fire Wood Journals have been proven; other items' Journals, if any, are invisible until a Journal-day census runs. §5 makes any such voucher visible on its next extraction.

## 3. Voucher registry review (`inv_movement_class_rule`, 49 active rules, 29 voucher types in canonical data)

* **Deterministic by voucher type** (no narration): Firewood - Issue, Credit Purchase, Purchase, Purchase Return, Debit Note, Receipt Note, Stock Transfer, Purchase/Sales/Proforma Order, Sales, Sales Return, Damage, Sample Issue, Medical Camp, Production Note, Stock Journal : Prdn, WIP, Wastage, Stock Journal - Stock Adjustement (entry mode + direction).
* **Multipurpose (structure needed)**: plain `Journal` (previously **no rule at all**), `Stock Journal : RMS`, `RM - Issue` (entry mode + shape), `Material Out/In`.
* **Narration-dependent active rules (retained, flagged for owner review, not changed)**: 9 `^Ex(c)?ess stock$`, 12 `excess|surplus|found|new stock`, 13 `short|loss|deficit|damag|write off`, 41 `stock write-off`, 44 filling-cancel return, 45 stock-return citation, 47 spray dispatch, 49 `^Stock adjust$`. All sit on RMS / RM-Issue / Material Out. Their *stock* effect is admitted structurally by G1/G4 where narration does not match, so none of them can now silently decide book stock; they still decide demand treatment.
* **Registry gaps (unclassified, not in the stock equation)**: POS (6,243 OUT), Production Return (5,677 OUT), Material Out/In (≈ 6,300 lines), Stock Journal : Tvm / Kkd (≈ 2,700), Stock Journal : RMS one-sided (552, now stock-admitted). These need an owner statement of business purpose per voucher type; nothing was invented.
* **Confusion risk stock vs consumption**: Journal lines are intentionally left `unclassified` with zero consumption/replenishment/wastage signs and `in_stock_equation=false`; book stock admission is a separate policy layer. The narration-based Journal rule of receipt 35 was **deleted** (never applied).

## 4. Journal stock admission (G4) — APPLIED as migration `20261209142000`

`supabase/migrations/20261209142000_inv_structure_completeness_journal_admission.sql`, LF SHA-256 `94ee160f28ea1966833b853cac3256a0c1edc285aec8a906b57884bacda4456c`, guard-pinned for both reviewed heads, registered in `supabase_migrations.schema_migrations`.
Policy `JOURNAL_LEDGER_STOCK_IN` (Journal, IN, unclassified, parse flag `LEDGER_ALLOCATION_STOCK`) and `JOURNAL_LEDGER_STOCK_OUT` (same, OUT, only when the voucher also has an IN line). Status `STOCK_POSTED_JOURNAL_BOOK`.
It is stock-only: no purchase claim, no receipt certification, no demand sign, narration unused. A lone Journal OUT, a Journal without the ledger-allocation structure, an unmapped item, an unresolved unit or a sign conflict all stay held (PGlite test asserts each).
Production effect today is **zero rows** (no Journal line exists yet); it activates when the replay lands.

## 5. Parser completeness safeguard — TESTED (code) / APPLIED (server)

* Parser v1.2 (`a878ea9c…573c`) now classifies every stock-item-bearing element as **supported / duplicate (nested in a read entry, never read twice) / unsupported** and reports counts plus up to 50 scoped exceptions (voucher guid, type, number, XML ancestry, allocations). Unsupported structure no longer withdraws the rest of the day.
* Job `inv_movement_job.py` (`68231fc2…09ed`) writes that evidence through `record_inv_movement_structure` and into the receipt details; the ingest RPC does not receive it.
* Server (APPLIED): `inv_movement_structure_day`, `inv_movement_structure_exception`, the RPC (service role only) and two new rules in the existing `inv_integrity_exceptions()`: **7 UNSUPPORTED_INVENTORY_STRUCTURE** (high) and **8 STRUCTURE_EVIDENCE_MISSING** (medium, v1.2+ inventory-bearing day without a record). Unmapped / unresolved-UOM / unclassified counts stay in the existing extraction receipt columns. Source success, structural completeness and classification remain separate signals.
* Tests: agent suite 60 passed, 2 skipped (7 new parser cases: supported Journal, unsupported nested type, day-scoped exception, accounting-only voucher, duplicate representation, unknown voucher type with standard inventory, rerun idempotence; 1 job case). PGlite test (`sasv-structure-journal-admission.test.mjs`) covers the view, RPC idempotence/clearing, access and both rules.
* Scope decision for 4.2: nested ledger allocations stay Journal-only. A nested allocation under any other voucher type is now *reported* as unsupported instead of read, so a duplicate representation cannot double-count and a genuinely new structure cannot disappear.
* Regression on the recovered real register XML could not be repeated in this session (worker unreachable, XML is host-local); the earlier v1.2 result (1,660 lines unchanged, +19) stands and the new counters will be returned by the worker run in §6.

## 6. Worker deployment — BLOCKED on the host (owner action, one contained instruction)

State: `ASUS-PN41` last wrote a receipt at 2026-12-09 05:02 UTC (187 jobs in 3 days, 43.6 s average, all parser v1.1). The share `\\192.168.0.4\tally-agent` is **unreachable now** (no ICMP, TCP 445 closed from `DESKTOP-QSG0Q6S`), so nothing could be staged or checked remotely. A host that answers jobs but shows no resident process is consistent with a poller/scheduled-task that starts Python per job (inference, not proved); idle host or sleep also explains the closed share.
Prepared and tested in a sandbox (install, idempotent rerun, rollback): `ASUS_PN41_PARSER_DEPLOY.ps1` now installs **two** files, each hash-gated before and after, with `*.v1.1.bak` backups and automatic restore:

| File | New SHA-256 (LF) | Accepted previous hashes |
|---|---|---|
| `scripts\inv_movement_parse.py` | `a878ea9c31ad4a07836911f7c3d327f719b3134c28b18f734e621e7dc289573c` | `e009224b…3624` (CRLF) / `f44002af…6cb7` (LF) |
| `scripts\inv_movement_job.py` | `68231fc2425fcb1ec452716e753006b907692e950daf55dce838747809a309ed` | `80f19ca4…47aa` (CRLF) / `e4976078…b170` (LF) |

Staged locally at `D:\claude-sessions\operator_stage_20261209b` (not in Git). Owner instruction: when the host is awake, copy that folder to `C:\tally-agent\operator_stage_20261209b` (or the share) and run, in Windows PowerShell 5.1 on ASUS-PN41:

```powershell
cd C:\tally-agent\operator_stage_20261209b
.\ASUS_PN41_PARSER_DEPLOY.ps1 -Stage C:\tally-agent\operator_stage_20261209b
```

Success output ends with `Parser version inv-movement-v1.2` and two `Installed … sha256=` lines. Rollback: `.\ASUS_PN41_PARSER_DEPLOY.ps1 -Rollback`. No policy change, no restart. Proof of the real job: after it finishes, say "installed"; the next step enqueues the 8 Jun pilot and the receipt must show `parser_version = inv-movement-v1.2` with 19 new lines.

## 7. Production migrations applied and verified

| Gate | Migration | LF SHA-256 | Result |
|---|---|---|---|
| G1 | `20261209140000_inv_stock_posting_admission` | `2659a8be…6409` | view 13 columns unchanged, `security_invoker`, access unchanged (`anon`/`authenticated` none), row cardinality 176,261 unchanged, **660 lines newly stock-posted** (550 `STOCK_POSTED_CONSUMPTION_HOLD` = +114,062.128, 110 `PRODUCTION_RECEIPT` = +9,429.418); `CLASSIFIED` count/quantity and every classification, sign and demand column unchanged. No object depended on the view. |
| G2 | `20261209141000_sasv_opening_evidence_supersession` | `05a9ff7a…d139` | original evidence 14,145 rows (11 name holds) untouched; supersession table empty; effective view equals original; triggers reject update/delete; service-role select only. **The 8 evidence rows (4 corrections, 4 outside-domain) are NOT inserted:** they are workbook-derived and the data-transfer restriction stands. They need an authorised write path chosen by the owner (see §20). |
| G4 | `20261209142000_inv_structure_completeness_journal_admission` | `94ee160f…456c` | §4–5; integrity function runs clean (no active exception). |

Registry rows were written with the committed file's version and hash (`created_by claude-receipt-36`). The scripts were applied exactly as committed, through the project's SQL write mechanism, inside explicit transactions.

## 8. Historical replay — NOT YET RUN (blocked by §6). Pilot acceptance tests are fixed: exactly 19 Journal lines, +224,490 Kg, 0 changed existing hashes, June consumption still 105,000 Kg, May 0, projection refresh, structure record present with 0 unsupported.

## 9. Invoice-only admission (G6) — APPLIED

Script as executed: `prepared/WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql` (single transaction, 8 aborting assertions, temp snapshots of all pre-existing postings and groups). Eligibility per line: genuine `purchase` class, canonical stock line with godown, IN, `OK`, quantity > 0, mapped item, resolved unit, no tracking on the line, no ungrouped tracked line for that company/item, no `Receipt Note - WH` for the item on or before the invoice date, not already grouped. **Journals are never eligible.**
Cross-company review: the three companies are consecutive fiscal-year files of one entity and one warehouse, so the earliest-receipt date is deliberately item-wide; it suppresses only invoices dated **on or after** that receipt, never earlier ones, so a later receipt workflow cannot invalidate earlier invoice movements. A per-company date would double-count items whose receipt workflow began in an earlier company file.
Result: **1,985 groups (ids 208–2192, contiguous, md5 `511eeaa79c861d22048aac2ca7041989`), 9,721 members, 20,037,572.659 base-unit inward admitted**, all `INVOICE_ONLY`; zero lines in two groups; zero stale or inconsistent members; posted quantity equals invoice quantity; **0 unrelated posting rows and 0 pre-existing groups changed**. By company: 3,877 / 3,391 / 2,453 lines. Not eligible (left held): unmapped 478, unresolved unit 5, tracked line 63, unresolved-tracking item 297, on/after first receipt 705. `INVOICE_RELATIONSHIP_REVIEW` fell 11,269 → 1,548.
Rollback scoped to those exact ids: `prepared/RECEIPT_36_ROLLBACK.sql`.

## 10. Opening-evidence supersession — schema APPLIED, payload pending (see §7 G2). Expected effect when applied: 4 more records reach comparison (name corrections) and 4 leave the domain.

## 11. Fire Wood, three years (Tally register vs canonical; Kg)

| | FY24-25 | FY25-26 | FY26-27 (to 8 Dec) |
|---|---:|---:|---:|
| Opening | 87,565 | 204,724 | 13 |
| Recorded purchase inward (Credit Purchase) | 0 | 270,230 | 137,090 |
| Journal stock inward (unrecovered) | 754,500 | 26,700 | 224,490 |
| Other inward (Stock Journal : RMS) | 0 | 0 | 8,537 |
| Consumption issues (Firewood - Issue) | 637,151 | 501,641 | 304,850 |
| Other outward (Journal) | 190 | 0 | 0 |
| **Expected closing** | **204,724** | **13** | **65,280** |
| Tally closing | 204,724 | 13 | 65,280 |
| Remaining difference | 0 | 0 | 0 |
| Canonical book closing today (opening + admitted inward − outward, Journals missing) | −549,586 | −26,687 | −159,210 |

Today's canonical book (purchases now admitted, Journals missing) is short of Tally by exactly the Journal net: FY24-25 754,310 (754,500 − 190), FY25-26 26,700, FY26-27 224,490; the comparator shows these as the FY26-27 negative book and Fire Wood mismatches (each year's opening is the Tally opening, so the shortfalls do not compound). Remaining unsupported evidence: none beyond the 108 Journals. Purchase value, recorded inward and consumption stay separate (purchase value is not used; consumption is the Issue vouchers only).
Consumption preserved: May 2026 **0**, June 2026 **105,000** (72 lines), Jul 26,400, Aug 44,300, Sep 39,300, Oct 22,700, Nov 53,450. 3-month (Sep–Nov) average 38,483 Kg/month, 6-month (Jun–Nov) 48,525 Kg/month. These are computed from `consumption_fuel` lines, which no migration or replay touches (Journals carry zero demand signs), so the November-anchored averages are identical before and after recovery.

## 12. Actual stock parity after G1 + G4 + G6 (local comparator, same 4,223 records, same cutoffs, same workbooks, original opening evidence)

| | Parity | Held | Mismatch | Negative |
|---|---:|---:|---:|---:|
| Receipt 33 baseline | 2,413 | 1,546 | 263 | 1 |
| Receipt 35 projection (admission + invoice-only + Journal) | 3,462 | 335 | 425 | 1 |
| **Actual now (no Journal recovery yet)** | **3,495** | **335** | **392** | **1** |

Per company: FY24-25 1,331 parity / 69 held / 6 mismatch; FY25-26 891 / 111 / 381; FY26-27 1,273 / 155 / 5 + 1 negative. Population unchanged at 4,223 (no denominator change; 4,223 = 1,406 + 1,383 + 1,434). Records outside the inventory domain: 4 identified, not yet recorded (§10). Actual parity beat the projection by 33 because the projection assumed more newly visible mismatches than appeared.
Expected after the 33-date replay: the 3 Fire Wood mismatches and the 1 negative convert to parity (4), remaining mismatches ≈ 388. FY25-26's 381 mismatches are the largest block and were not hidden holds: they appear where recorded inward differs from Tally for settled/invoice-only items and need common-cause review from raw sources (next package); none will be forced.

## 13. Remaining exceptions by cause (population → treatment)

CLASSIFICATION_REVIEW 20,870 (POS, Production Return, Material In/Out, Tvm/Kkd Stock Journals: owner statement per voucher type) · INVOICE_RELATIONSHIP_REVIEW 1,548 (tracked / unresolved-tracking / post-receipt invoices: document-level review) · UOM_REVIEW 192 (incl. 3 perfume Kg/L holds; no density invented) · PURCHASE_RETURN_REVIEW 120 · MISSING_ORIGINAL_ISSUE 75 · 392 comparison mismatches (raw-source review). None was posted by assumption.

## 14. Consumption non-regression · 15. MOS / planner readiness

No `inv_movement_line` row, classification, sign or demand column changed; `v_inv_movement_stock_posting` has no dependent object (checked before and after), so Stock & Purchase Explorer, MRP Material Board, PEC S4/S5/JIT/CCF, consumption-rate projection, material priority, Costing Suite, Executive Intelligence, batch usage and MRP issue lines read unchanged inputs. No planner cutover, no C2 publication. The previous qualification, demand-rate-hold, MOS-ceiling and direct-procurement figures therefore stand; they will be re-read after the Journal replay.

## 16. Monitoring

The seven-day monitoring window is not shortened. Existing probe, trailing 8-day refresh, bounded recovery and projection schedules were not touched. Integrity function now has 8 rules (the two new ones are quiet today). Worker freshness: last receipt 05:02 UTC; host currently unreachable — see §6.

## 17. Repository

Branches `claude/inv-final-closure` and `docs/post-c1-closure-evidence` carry this work (commits listed in the PR). Protected-path guard pins updated for the new migration (three reviewed stock-posting pins) and CI runs the new PGlite test. Bytecode caches and temp files are not committed.

## 18. Exact rollback evidence — `prepared/RECEIPT_36_ROLLBACK.sql` (G6 exact ids, G4, G1 view source = migration 20261207114342 lines 176-207, G2); parser: `ASUS_PN41_PARSER_DEPLOY.ps1 -Rollback`.

## 19. Formal milestones: **10/14 accepted** (unchanged until you accept). Executed and verified, awaiting acceptance: posting admission (G1), invoice-only admission (G6), structural completeness (G4/§5) → 13/14 on acceptance. The 14th, historical Journal recovery with the parser on the worker, is open.

## 20. Indispensable owner actions
1. On ASUS-PN41, wake the host and run the §6 command (or tell me the deploy cannot run there).
2. Choose a write path for the 8 opening-evidence rows (they are workbook-derived; I will not send them under the existing restriction), or confirm they stay local.
3. Accept or amend the G6 population (1,985 groups) and the Journal stock-only policy.
4. Tell me the business purpose of POS, Production Return, Material In/Out and Stock Journal : Tvm / Kkd if they should enter stock.
