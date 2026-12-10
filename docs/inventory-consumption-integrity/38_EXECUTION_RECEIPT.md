# Receipt 38 — Worker reachable, corrected deployment package, FY25-26 common cause, spray-drying receipts (2026-12-10)

Continues [receipt 37](37_EXECUTION_RECEIPT.md). **APPLIED** = production, verified; **STAGED** = ready, owner action pending; **PROJECTED**; **BLOCKED**. Nothing in this receipt changed production data.

## 1. Connectivity (resolved) and an earlier inference corrected
The worker's DHCP address moved from 192.168.0.4 to **192.168.0.11**. Port 445 and the `\\192.168.0.11\tally-agent` share work from this PC. Receipt 37 §6 / §13's "daily 04:45–10:30 IST window" described when jobs ran, not when the host was reachable; the host was reachable all along at its new address. Active instructions now use the new address and say addresses may change (`prepared/WORKER_ACCESS.md`; runbook and two other prepared notes updated). Receipts 33, 35, 36 are unchanged. No router, Windows or policy settings were touched.

## 2. Worker preflight — the previously "reviewed" package would have failed
| Check | Result |
|---|---|
| Installed parser | `e009224b…` = v1.1 (an accepted previous revision) |
| Installed job | `68d4292d…` = the **5 Dec** revision (commit `08c3f905`), **not** the previous revision the deploy script accepted (`80f19ca4`/`e4976078`). `ASUS_PN41_PARSER_DEPLOY.ps1` (2-file) would have aborted at its gate. |
| Missing dependency | The new job imports `inv_vreg_handoff` (added in #573). It does not exist on the worker, and the 2-file script's import check only imported the parser, so a "successful" install would have broken every inventory job at import time. |
| Other worker files | `tally_source_validate.py`, the three `inv_*.xml` request templates and `fetch_xml_worker.py` match the 5 Dec install (#573's `ntpath` edits are cosmetic on Windows and optional) |
| Execution mechanism | `fetch_xml_worker.py` is spawned per FETCH_XML job (log: "FETCH_XML worker starting … hard_timeout_s=1800"), so new files are used by the next job with no restart |
| Job state | `agent.log` last job 04:30 UTC; agent process restarted 14:19 UTC (host restart); `etl_jobs` has no pending/running FETCH_XML job; last done 02:30 UTC. Nothing is running, so a file copy cannot interrupt an extraction |

New package **`operator_stage_20261210c`** (supersedes `…20261209b`, which must not be used): three LF files + a corrected `ASUS_PN41_PARSER_DEPLOY.ps1` (hash-gated before and after for each file, accepts the 5 Dec job as "previous", creates `inv_vreg_handoff.py` as a new file, restores or removes on any failure, import-checks both modules, `-Rollback` restores v1.1 and removes the new file). Hashes (reviewed repository files, LF):
| File | sha256 |
|---|---|
| `parser_v1_2\inv_movement_parse.py` | `a878ea9c31ad4a07836911f7c3d327f719b3134c28b18f734e621e7dc289573c` |
| `parser_v1_2\inv_movement_job.py` | `68231fc2425fcb1ec452716e753006b907692e950daf55dce838747809a309ed` |
| `parser_v1_2\inv_vreg_handoff.py` | `9badcc397f7cda31662ca8b210a12a52623ba7504fc0dde7756a9d374f145af9` |
| `ASUS_PN41_PARSER_DEPLOY.ps1` | `734f28a5b35e395ecdbb20d9e8e9aab82e27ad38ab4842bec8fd422fd0786079` |
Copied to `\\192.168.0.11\tally-agent\operator_stage_20261210c` and **re-hashed on the share: identical**. Simulation: the worker's current `scripts` folder overlaid with the three files imports (`scripts.inv_movement_parse` = `inv-movement-v1.2`, `scripts.inv_vreg_handoff`, `scripts.inv_movement_job`) cleanly. Staged only; nothing installed.

Owner command (host-local, Windows PowerShell 5.1, no policy bypass; the script is unsigned, so if the host's policy is Restricted, enable RemoteSigned for this **process only**, which was your earlier approach):
```powershell
Set-ExecutionPolicy -Scope Process RemoteSigned
cd C:\tally-agent\operator_stage_20261210c
.\ASUS_PN41_PARSER_DEPLOY.ps1 -Stage C:\tally-agent\operator_stage_20261210c
```
Real-job proof after install is the pilot (§5); a standalone import is not accepted as proof.

## 3. Three FY2025-26 Stock Item Registers (local evidence, not in Git)
Files in `D:\tally-reports`; company SASV (header: Santhigiri Ayurveda & Siddha Vaidyasala), period `1-Apr-25 to 31-Mar-26`, one sheet each. sha256 prefixes: Aadutheendappala (D) `60ba4ffe…` (34 transaction rows), Aanachuvadi (D) `2158ac57…` (36), Uluva Grade 2 `b528ddd7…` (36).

Every register row was compared with `inv_movement_line` (by date, voucher type, number, quantity, direction). **All vouchers match canonical exactly except these:**
| Item | Tally-only voucher | Effect | Comparator gap |
|---|---|---|---|
| Aadutheendappala (D) | `Journal` No. 1, **21-Mar-2026**, outward 3.4 | plain Journal (parser v1.1 never reads Journals) | outward −3.400 (exact) |
| Aanachuvadi (D) | same `Journal` No. 1, 21-Mar-2026, outward 0.187 | same | outward −0.187 (exact) |
| Uluva: Grade 2 | five `Stock Journal : Prdn` inward and four outward rows totalling 21.00 in / 21.00 out | stock-neutral production pairs, diverted to evidence-only by design | inward −21.000, outward −21.000 (exact), closing matches |

**Common cause established:** one plain `Journal` voucher dated **21 March 2026** (No. 1, a year-end stock journal) carries inventory allocations for the herb "(D)" items and is invisible to v1.1, exactly like the Fire Wood Journals. It reproduces both sampled outward-only gaps to the third decimal. It is consistent with the FY25-26 shape from receipt 37 (224 outward-only, 153 inward-only, tiny quantities, "(D)" items). It is **not** consistent with a blanket cause in FY24-25 (6 mismatches) or FY26-27 (5).
- **Scoped correction:** add **one** date to the replay: SASV 2025-2026 `2026-03-21`, run key `redo-journal-20261210-j2603` (dry-run just executed: `WOULD_ENQUEUE`, nothing written). The recovery population is now 34 dates (receipt 36's 33 + this one).
- **Projected**, not achieved: up to ~377 of the 381 FY25-26 mismatches (every outward-only/inward-only record) reach parity once that Journal is read; the remainder are the Prdn-pair class (Uluva-type, stock-neutral: the comparator counts the diverted pair as a quantity gap even though closing agrees) and any item with several causes. Parity is recomputed after the replay; no balancing or item-by-item correction was made.
- Uluva-type pairs: a comparator treatment (net closing), not a data defect; kept as a labelled exception.

## 4. Spray-drying: receipts come back through `Wastage` (structurally linked, evidence in `prepared/SPRAY_CUSTODY_EVIDENCE.sql`)
Link key: **item + external godown + exact quantity + later date**, not narration, proximity or yield. A `Wastage` voucher's OUT line is booked from godown `Haridev, Moovattupuzha` for exactly the dispatched quantity, and its IN line is the processed output into Warehouse No.2.
| Dispatch (Material Out) | Qty Kg | Released by Wastage | Output Kg | Output % | Mass reduction Kg |
|---|---:|---|---:|---:|---:|
| SP1, 8-Jul-24, MO 2 | 347 | W/0243, 27-Sep-24 | 67.900 | 19.6 | 279.100 |
| SP1, 7-Nov-24, MO 49 | 355 | W/0337, 10-Dec-24 | 78.600 | 22.1 | 276.400 |
| SP2, 26-Feb-25, MO 83 | 194 | W/0020, 21-Apr-25 | 118.430 | 61.0 | 75.570 |
| SP1, 15-Aug-25, MO 4 | 341 | W/0270, 1-Nov-25 | 64.600 | 18.9 | 276.400 |
| SP1, 26-Mar-26, MO 10 | 353 | W/0074, 1-Jun-26 | 85.050 | 24.1 | 267.950 |
| SP2, 28-Oct-26, MO 5 | 187 | W/0215, 17-Nov-26 | 100.250 | 53.6 | 86.750 |
| Sudhipathram Kashyam Tablet, 28-Oct-26, MO 5 | 10,000 Nos | **none found** | – | – | – |
Six of seven custody dispatches are linked one-to-one; yields differ by material (SP1 about 19–24 %, SP2 about 54–61 %), so no yield is hardcoded and the owner's 10 % example is not representative. The tablet dispatch has no receipt in any voucher type yet (still at the processor, or booked under another name): left open.

**Current treatment and its effect (read-only analysis):**
- Stock: correct. Material Out is custody (no stock change), Wastage OUT removes the dispatched quantity and the IN adds the output, so SP1/SP2 stock reflects the processed output.
- **Consumption: unaffected.** Wastage is carried in `wastage_qty`, separate from `consumed_qty`; the consumption rates, MOS inputs, Fire Wood averages and the qualification counts do not change.
- **Wastage reporting is overstated** for SP1/SP2: the OUT leg is class `wastage` (+1) and the IN leg `wastage_recovery` (−1), so the **1,262.17 Kg** processing mass reduction in the table is reported as wastage. That is not wastage by your definition (moisture removal, a conversion).
- **No registry change applied.** A correct per-line fix is not possible with the current rule columns: the OUT leg is identifiable only by godown (no godown criterion in `inv_movement_class_rule`) and the IN leg only by its sibling OUT line in the same voucher, which a per-line classifier cannot see, and the other `Wastage` vouchers of the same items (e.g. W/0138 "Dried wastage", 748.86 Kg out) are legitimate wastage. Reclassifying only one leg would make wastage negative. A safe implementation needs a voucher-level rule (godown + sibling), which is a classification-function change and is proposed, not applied (see §10 decision 2). Custody and processed-receipt evidence are preserved separately; the six links above are the scoped exception record.
- **Future `Material In` coexists without double counting:** `Material In` for an RM/PM/IND item stays `UNCLASSIFIED` by the receipt-37 guard rows (held, visible, never a quantity), and the historical Wastage pairs keep their present treatment, so a month can contain both forms without any quantity counted twice. Until a voucher-level rule exists, the new form will leave a visible hold per receipt, and the weight reduction should be entered separately (below).

**Recommended future Tally entry (no module):**
1. Dispatch: `Material Out`, item RM-SPx, godown from Warehouse No.2 to `Haridev, Moovattupuzha`, narration "Spray drying", exact quantity (as now).
2. Receipt: `Material In` from `Haridev, Moovattupuzha` to Warehouse No.2, **item RM-SPx, the weighed output quantity only**, narration "Spray output of MO <n>" (the dispatch voucher number). Do not use `Wastage` for the receipt.
3. Reduction: the dispatched quantity not returned stays in the processor godown after step 2. Clear it with one `Stock Journal : RMS` out-line "Spray drying mass reduction MO <n>" for exactly that remainder, so the stock register closes and the quantity is clearly an adjustment, not wastage or consumption. Any abnormal loss (spillage, rejection) is a separate `Wastage` voucher with its own narration.
4. One MO → one Material In → one RMS adjustment, voucher numbers cross-quoted in the narrations.

## 5. Fire Wood and Journal replay — BLOCKED until the owner installs (§2); procedure fixed
After the owner confirms: (1) dry-run the 34 dates again; (2) enqueue the pilot `redo-journal-20261209-pilot` (8 Jun 2026: expect 19 lines, +224,490 Kg, `parser_version=inv-movement-v1.2`, a structure record with 0 unsupported); (3) verify unchanged hashes, no duplicates, projection refresh, June consumption 105,000 / May 0; (4) enqueue the 32 Fire Wood dates and `2026-03-21` of 2025-26 in bounded batches (`-hist`, `-j2603`); (5) reconcile Fire Wood (204,724 / 13 / 65,280 Kg) and re-run the full comparator; (6) idempotence by re-enqueue. Other inventory-bearing Journals: the structure record reports per-day Journal vouchers for any item, and the `2026-03-21` finding shows the exposure is wider than Fire Wood; the census therefore runs over the **dates that carry Journals** (every Journal date, which the Fire Wood and year-end dates already identify; the voucher-register day files stay on the worker), not a blanket re-extraction.

## 6. Eight opening-evidence records — derivable from production plus local master rows; not applied
The summary keys, item ids (2776 Label ×2, 2614 Eucalyptus, 595 Menthol) and the four finished-good dispositions are all in production, but each name-correction also needs the master-workbook row and unit. Prepared locally (outside Git): `D:\claude-sessions\local_payloads\OPENING_EVIDENCE_SUPERSESSION_8_LOCAL_ONLY.sql`. **Dry run in production (transaction rolled back, nothing persisted):** all eight pass the audit triggers; effective statuses would be `OPENING_MATCH` 14,138, `OUTSIDE_RM_PM_IND_DOMAIN` 4, `MISSING_OR_AMBIGUOUS_NAME` 3 (the three perfume UOM holds, untouched, no Kg/L factor). The table is **append-only (cannot be rolled back after commit)**, so the write needs your explicit go-ahead.

## 7. Remaining eight unclassified lines — left held (genuine uncertainty)
Five `Material Out` OUT_ONLY WIP lines from Filling Section ("For Encapsulation (not for sale)": Wip Balasarvangam ×1, Wip Ksheerabala 101 ×2, Wip Nirgundyadi Erandam ×2), whose items are not inventory items; one **mapped PM** `Material Out` OUT_ONLY (Printed Al Foil – Chathilinga Thailam, 29.3 Kg, "For Encapsulation – not for sale"; only this one touches an item's rate qualification); two unmapped `Stock Journal : RMS` IN_ONLY lines (a jar wad, a bulk-stock item). No rule can classify them without guessing; consumption of the foil is probable but is the owner's call.

## 8. Not re-run (nothing changed that could move it)
Parity stays **3,495 / 335 / 392 / 1 of 4,223**, qualification 2,640 / 2,638 / 2,632 of 2,642, integrity 0, unclassified 8. Registry, production, Fire Wood consumption and CI discipline unchanged. Fire Wood is three records; Anchanakkallu is the one Tally-side negative book.

## 9. Monitoring and milestones
General seven-day monitoring continues (receipts 7–10 Dec at the usual times; the agent restarted at 14:19 UTC on a host restart). The **three-day focused acceptance is accepted by the owner and starts at the first job run under v1.2**; failed or unavailable days will not count. Formal milestones remain **10/14**.

## 10. Owner decisions and actions
1. Run the §2 commands on ASUS-PN41 (any time; the worker is idle) and tell me.
2. Approve a voucher-level classification extension for the spray receipts (godown + sibling line, so the 1,262 Kg stops being reported as wastage), or keep the current evidence-only treatment until the receipts move to `Material In`.
3. Authorise the §6 append-only write for the eight opening-evidence rows (or keep them local).
4. Foil line (§7): consumption (yes/no) and where the 10,000 tablets from MO 5 returned.
