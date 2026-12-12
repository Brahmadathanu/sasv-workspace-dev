# Receipt 46 — Consolidated residual reconciliation after Receipt 45 (2026-12-11)

One production change: item 251 (Cinnamon Leaf Oil) default unit L → Kg with re-resolution of its two movements (migration `20261211120000`, §3). Everything else is read-only. No extraction, enqueue or worker action; cron 77 inactive; R45 not reapplied; no C2 publication, planner cutover, PR merge, Approval D or opening-evidence write. Receipts 39–45 untouched. No workbook-derived data is committed.

## 1. Podimarunnu — the eight outstanding records

| Year | Row | Item (id) | Tally inward − canonical | Canonical closing | Tally closing | Outward |
|---|---:|---|---:|---:|---:|---|
| FY24-25 | 2984 | RM - Artiban Podimarunnu (1090) | 217.520 | −217.520 | 0 | equal |
| FY24-25 | 3015 | RM - Balavardhini Capsule Podimarunnu (1074) | 12.225 | 0.000 | 12.225 | equal |
| FY24-25 | 3330 | RM - Pramehakalpam Podimarunnu (1100) | 37.221 | −37.221 | 0 | equal |
| FY25-26 | 3521 | RM - Thriphala Choornam Tablet Podimarunnu (1111) | 140.000 | −122.500 | 17.5 | equal |
| FY26-27 | 3114 | RM - Artiban Podimarunnu (1090) | 81.024 | −72.916 | 8.108 | equal |
| FY26-27 | 3273 | RM - Jumbolene Podimarunnu (1134) | 127.200 | −127.200 | 0 | equal |
| FY26-27 | 3498 | RM - Regas Podimarunnu (1212) | 100.350 | −100.350 | 0 | equal |
| FY26-27 | 3587 | RM - Thriphala Choornam Tablet Podimarunnu (1111) | 140.000 | −100.000 | 40 | equal |

Suspected voucher type: **`RM - Issue` production-output legs (IN, shape BOTH, class `production_stub`)** that parser v1.1 did not store; v1.2 stores them (five such lines already appeared in the 34-date replay, Receipt 45 §3). The in-house semi-finished item is produced from the ingredient OUT lines of the same voucher, so a missing output leg leaves the ingredients out and the product never in.

Evidence, all from existing local and production data:
- Every gap is an exact multiple of a known single-batch output: Regas 100.350 = 3 × 33.450, Jumbolene 127.200 = 3 × 42.400, Thriphala FY26-27 140.000 equals the four `Wastage` OUT quantities (Receipt 45 §2; FY25-26 shows the same 140.000 gap). Artiban FY26-27 (81.024) is not a clean multiple; v1.2 already stores one 8.108 stub on 2026-11-16 that v1.1 lacks.
- Artiban FY24-25: the Wastage OUT lines (121.62, 76.8, 27.208, 40.54) reconcile exactly with the Tally-implied production total once the 48.648 opening is excluded.
- Artiban's 31-ingredient recipe signature (the only discriminating one) gives five candidate `RM - Issue` vouchers after the first stored stub: 1679 (2024-08-23), 2010 and 2011 (2025-10-22), 3344 (2026-02-09), 78 (2026-04-10), 1353 (2026-08-01). The single- and three-ingredient recipes of the other items match dozens of unrelated vouchers and cannot be pinned.
- No raw historical XML exists on the worker share (only diagnostics, evidence, rm-pm-out, vreg-in, vreg-pack), so the exact vouchers cannot be named from local files.

Not proven to the voucher level, and not claimed. No correction applied.

**Finite evidence request (not issued; needs owner approval and serial execution):** owner-exported Tally *Stock Item Register* (voucher-wise, inward rows only) for the six items above, for only the item-years in the table (8 sheets: Artiban FY24-25 and FY26-27, Balavardhini FY24-25, Pramehakalpam FY24-25, Thriphala FY25-26 and FY26-27, Jumbolene FY26-27, Regas FY26-27), saved beside the existing Stock Summary workbooks. No worker run, no historical company reload. The registers list voucher number, date and type of each missing inward, which closes the question without any broad extraction. The alternative, re-running parser v1.2 on the affected `RM - Issue` days, needs the owner's serial-execution and historical-company approval and is not requested.

## 2. Dark Maroon / White vs Red / White capsule shells

Evidence that they are **two physically distinct stock items**, not aliases:
- Tally master and Stock Summary list both names as separate rows with separate opening, inward, outward and closing in every year (Red/White FY24-25: inward 147,800, outward 89,800, closing 58,000; closing 60,000 in the two later years; Dark Maroon has its own purchase and issue history).
- The merged canonical totals reproduce Tally to the unit when Red/White is taken out: FY24-25 inward 447,800 − 147,800 = 300,000 and outward 273,800 − 89,800 = 184,000 (Tally), closing 199,000 − 58,000 = 141,000; FY25-26 inward 109,200 − 2,000 = 107,200, closing 75,000 − 2,000 = 73,000.
- Canonical already has a separate item **1289** "Red / White - 0 Size HG Cap Shell Regas" (class map identical, unit Nos) with three purchase-request lines. The tally alias row for the Red/White name currently points at 2694, which is what merged them.
- Owner note on indent line 1927: "preferred Dark Maroon / White, Red / White alternate", i.e. interchangeable alternates for the same product, not the same material.

Dependency and mapping impact of a split (item 2694 stays Dark Maroon / White):
- Movement lines to re-link 2694 → 1289: four (56992 purchase AFA/24-25/067 121,000; 78070 issue 89,800; 154155 journal adjustment +26,800; 128758 journal adjustment +2,000).
- One alias row (Red/White name) to repoint 2694 → 1289.
- Invoice-only groups for 2694 (ids 976, 1616, 251, three years) cover both names; the FY24-25 group needs a re-review for the Red/White purchase before it is re-keyed.
- BOM (four lines), template (two), indent (three), PR (two) lines on 2694 all stay on Dark Maroon (the preferred shell); the three existing PR lines on 1289 already treat Red/White as separate.
- Comparator effect expected: both records move to parity; Red/White gains two new FY records (opening evidence for 1289).

Recommendation: **split**. Not applied: it changes identity mappings and needs the owner's approval (decision 1 below). Prepared steps are the three bullets above; nothing is staged.

## 3. Cinnamon Leaf Oil, item 251 — corrected

- Authoritative unit: Tally stock item master in all three years lists base unit Kg. Stock Summary closing 1 / 2.9 / 2.9 Kg = opening 1 + inward 2 − outward 0.1. No density, no Kg/L conversion.
- Dependencies checked over all `*stock_item_id` columns in `public` and `app_private`: only the two movement lines, the item row, its class map and one alias reference item 251. None in BOM, template, indent, PR, MRP, vendor rate, invoice group, UOM map or form conversion tables. `inv_month_projection` (33 rows) and EI sales tables carry rows keyed 251; they are derived analytics, not unit masters, and were not edited by hand.
- Change (`20261211120000_inv_cinnamon_leaf_oil_default_uom_kg.sql`): guarded DO block (advisory lock 60120261205, queue idle, cron 77 inactive, item and population preconditions, no-dependency check), `default_uom_id` L → Kg, resolver re-run for the two lines, post-conditions. Dry-run first (self-aborting): `54051 material_conversion +2.000 CLASSIFIED; 208566 adjustment_negative −0.100 CLASSIFIED/STOCK_POSTED_JOURNAL_BOOK`. Applied, registry row inserted with the file's LF sha256 `dc94f1bf…a07d` (matches). Rollback `prepared/R46_ITEM251_ROLLBACK.sql` (not executed).
- Result: unclassified lines remaining in production: 8, none of them Journal and none item 251; unresolved Journal lines 0; item 251 withheld 0; stock FY25-26 and FY26-27 closing 2.9 Kg, parity in all three years.
- Qualification rerun (same recipe as the 2,640 / 2,638 / 2,631 baseline): **2,640 / 2,638 / 2,632 of 2,642**, item 251 now qualifies for the 12-month window (3 valid months, no blocking lines). Note the live `v_inv_consumption_rate_v2` currently reports `UNRESOLVED_IDENTITIES` for all 2,642 items because its own identity test counts month-level unmapped lines; that is the view's own gate and was also the reason the scoped recipe was used.

## 4. Monitoring — failed receipts since 5 Dec 22:29 IST

26 non-success receipts in 1,343 (5 Dec 16:00 UTC onwards). All 26 are **recovered** by a later success for the same company/date.

| Category | Receipts | Cause | Recovered | Relevant to routine extraction |
|---|---:|---|---|---|
| Expected historical-company unavailability (`CompanyUnavailable`, v1.2, 10 Dec 20:48–21:31 IST) | 10 | FY24-25 / FY25-26 company not open in Tally during the replay | 10 of 10 (22:31 IST same day, and 11 Dec for 2024-04-14) | No (never in the routine 8-day window) |
| Database statement timeout (`APIError`) | 7 | `canceling statement due to statement timeout`, during the heavy replay/reclassification | 7 of 7 | One (3 Dec, receipt 1230) is inside the routine window; the rest are replay dates |
| Tally connection (`ConnectTimeout`) | 5 | 12-Apr-2026 job, Tally unreachable 8 Dec 04:45–05:28 IST | 5 of 5 | No (replay date) |
| Read timeout | 3 | worker↔Tally read timeout | 3 of 3 | No |
| Connection reset (`WriteError`) | 1 | WinError 10054 | 1 of 1 | No |
| **Parser failure** | **0** | – | – | – |

Daily results (IST): 5 Dec 68 ok / 0 bad (partial day); 6 Dec 980 / 3; 7 Dec 46 / 0; 8 Dec 47 / 7; 9 Dec 46 / 1; 10 Dec 55 / 14; 11 Dec 75 / 1 (to 07:30 UTC).

Counting qualifying days (no policy change; monitoring period not shortened; both counts are informational):
- **Strict** (a day qualifies only with zero non-success receipts): complete clean days since the start: 7 Dec only (5 Dec was partial). Last failure 11 Dec 09:43 IST (receipt 1332), so on this reading the strict three-day v1.2 acceptance cannot complete before 14 Dec 09:43 IST and the seven-day period cannot complete before three/seven clean days follow it.
- **Proposed outcome-based** (a day qualifies if every failure was recovered on the same or a later run and no parser or unrecovered failure remains): 6, 7, 8, 9, 10 Dec qualify and 11 Dec qualifies once the day closes with no new unrecovered failure; the three-day v1.2 period (from 10 Dec 15:04 UTC = 20:34 IST) would complete 13 Dec 20:34 IST and the seven-day period 12 Dec 22:29 IST.
- Neither criterion is changed here. Adopting the outcome-based rule is an owner decision.

## 5. The 335 held comparator records, record-level

Re-derived from `v_inv_movement_stock_posting` for every held item-period (store window 1 Apr–cutoff). 335 held records. **None of the 335 is an intentionally excluded or non-applicable record**: excluded items (outside the RM/PM/IND domain, unmapped, base-unit or overlapping identities) never enter the 4,226 and are not in this count. All 335 are genuine unresolved evidence, driven by line-level reviews (not by quantity differences):

| Hold cause set | Records | Items |
|---|---:|---:|
| INVOICE_RELATIONSHIP_REVIEW only | 200 | 147 |
| PURCHASE_RETURN_REVIEW only | 58 | 56 |
| MISSING_ORIGINAL_ISSUE only | 41 | 37 |
| INVOICE_RELATIONSHIP_REVIEW + PURCHASE_RETURN_REVIEW | 27 | 26 |
| MISSING_ORIGINAL_ISSUE + PURCHASE_RETURN_REVIEW | 4 | 4 |
| INVOICE_RELATIONSHIP_REVIEW + MISSING_ORIGINAL_ISSUE | 4 | 4 |
| all three | 1 | 1 |

Any involvement: invoice relationship 232, purchase return 90, missing original issue 50. No UOM-review or classification-review hold remains at the record level after the item 251 correction. Record keys for the 335 are kept in the local scratchpad only.

## 6. Documented comparator artefacts (retained, no correction)

- Uluva: Grade 2 FY24-25 (row 3853) and FY25-26 (row 3950): stock-neutral production pairs, inward and outward both 22.400 / 21.000 below Tally, closing equal.
- Anchanakkallu FY26-27 (row 219): Tally and canonical both −0.455; matching negative book stock.
- No artificial stock correction created.

## 7. R45 / CI / protected-path review

- Guard pins for R45 and the new item 251 migration added in `scripts/lib/pec-protected-path-guard.mjs`; guard test now expects 10 pinned paths; both pass locally.
- **Clean-install compatibility:** R45 and the item 251 migration are state-dependent corrections (they check exact line populations, queue idle and cron 77 inactive). On an empty database they would stop with their precondition exceptions, so the registry-row-and-guarded-DO pattern is for the production database only. A clean install must start from the schema snapshot plus data load, with these two registry versions marked applied. Not changed; flagged for the controller.
- **Regression protection:** new `scripts/inv-resolver-guard.test.mjs` fails if any migration after R45 redefines `public.inv_movement_resolve_line` without the R45 guard text, and checks the R45 migration still installs it. Live check for operators: `select pg_get_functiondef('public.inv_movement_resolve_line(text,text,text,text,text,text,text,text,numeric,text)'::regprocedure) like '%-- R45:%'` must be true (it is; the rollback rehearsal in Receipt 45 relied on it).
- CI status on the pushed head is recorded in the PR; origin/main merged before push.

## 8. Comparator and qualification after all changes

| | Parity | Held | Mismatch | Negative | Total |
|---|---:|---:|---:|---:|---:|
| Receipt 45 | 3,875 | 335 | 12 | 1 | 4,223 |
| **Now** | **3,878** | **335** | **12** | **1** | **4,226** |

Three new item-period records (item 251 in each year, previously excluded for base-unit review) enter at parity; the 335 holds, 12 mismatches and one negative book are unchanged. Parity 91.8 % of 4,226. Scoped qualification 2,640 / 2,638 / 2,632.

## 9. Owner decisions still open

1. Approve splitting Red/White (item 1289) from Dark Maroon/White (item 2694) as in §2.
2. Approve the finite Stock Item Register request for the eight Podimarunnu records (§1).
3. Monitoring day rule: strict versus outcome-based (§4). Monitoring periods stay as agreed.
4. Spray-receipt voucher-level rule (1,262.17 Kg), foil 29.3 Kg and 10,000-tablet questions, the three perfume holds, other Kg/L holds, append-only authorisation for the eight opening-evidence rows (all carried from Receipt 45).
5. Milestones unchanged at 10 of 14 (open 07, 10, 13, 14).

Stray local file `D:\claude-sessions\cmp_tmp.py` (scratch comparator helper) could not be deleted by the harness; it is outside the repository.
