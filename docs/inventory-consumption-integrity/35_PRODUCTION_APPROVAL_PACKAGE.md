> **Superseded in execution by [receipt 36](36_EXECUTION_RECEIPT.md):** the narration-based Journal rule referenced below was withdrawn and deleted; G1, G2 (schema), G4 and G6 were applied there.

# Receipt 35 — consolidated production approval package (2026-12-09, execution-ready)

Branches `docs/post-c1-closure-evidence` (PR #583) and `claude/inv-final-closure` carry the same commits. **Nothing below is applied to production; no worker file is installed.** No workbook-derived payload is in Git. Receipt 34's stale path to the posting SQL is corrected (the file is now a migration).

## 1. Journal findings — mechanism **proved**
Source: the owner's `summary-20261209093953.json` (host ASUS-PN41, run 09:39–09:41 UTC) and the fresh register it produced.
- Roots: code `C:\tally-agent` (installed worker); `D:\tally-agent` also exists (newest VREG write 9 Dec 03:44 UTC, but newest log 18 May). The operator selected `C:` for both, and evidence and data were written under `C:\tally-agent\work`. The D:-only layout described in receipt 33 is therefore not what the host shows today. No agent process was running when the summary was taken; the only scheduled task and services listed are unrelated Windows items. No original 8 June file exists in either root.
- Fresh extraction: validated `SUCCESS`, 39,031,929 bytes, sha256 `18ef4e9846bbceb6a6a66230a3384ec18a25b337b7f59f3121dad9a3ff1448f9`, fetched through the installed validated path. The installed parser matched receipt 33 (`e009224b…3624`).
- Ancestry audit (29 selected vouchers): **the 19 Journal vouchers are present in the register with inventory allocations**, all under `ALLLEDGERENTRIES.LIST/INVENTORYALLOCATIONS.LIST`, a path parser v1.1 never reads. The other 10 selected vouchers have no stock element. So they are not absent, not allocation-free and not dropped later: the cause is an **unsupported container in the parser**. The request setting `EXPLODEVOUCHERS No` is exonerated, because the allocations are returned.
- Content (local parse; voucher numbers 001–012, 18609, 18622, 18624–18626, 18634, 18697): Fire Wood, inward, 224,490 Kg in total, godown Warehouse No.2 (Ready to Use), positive quantities, resolved unit, narration "Being purchase of fire wood …", entry mode As Voucher. None of the 19 quantities duplicates an existing Fire Wood inward in production (there is no Fire Wood inward on 8 June), and `inv_movement_line` holds no Journal lines today.
- Other days: six retained registers earlier showed Journals as accounting-only. The earlier years show the same Fire Wood gap (Tally inward 754,500 Kg FY24–25, 296,930 Kg FY25–26), but their dates are not recoverable from retained data (§4).

## 2. Parser correction (repository only; worker not touched)
`tools/tally-agent-canonical/scripts/inv_movement_parse.py` becomes `inv-movement-v1.2`. It reads `INVENTORYALLOCATIONS.LIST` under `ALLLEDGERENTRIES.LIST` **only for voucher type `Journal`**, flags those lines `LEDGER_ALLOCATION_STOCK`, keeps the identity `guid#entry.alloc`, and uses the same deemed-positive direction rule and quantity parsing.
Verified on the real fresh register: v1.1 gives 1,660 lines (equal to the 5 Dec `parsed=1660`); v1.2 gives 1,679 = the same 1,660 **unchanged** (0 changed, 0 removed line hashes) **plus exactly 19 new lines, one per Journal voucher**. Tests: new positive and non-Journal negative parser tests; the audit tests were updated for the new behaviour; agent suite 52 passed, 2 skipped. LF sha256 `779b5b016e769f60d6130ae88d0345441ae5c3dda0b8f1770eb1083b1016cf7f`.
**Protection of accepted data:** existing line identities and hashes are unchanged, so the idempotent upsert leaves accepted consumption quantities untouched; the Journal lines have new keys, so no existing inward is duplicated. Fire Wood outward cannot move because the change only adds inward lines.

## 3. Worker deployment and rollback (owner, host-local)
Staged on the share (`\\192.168.0.4\tally-agent\operator_stage_20261209`): `parser_v1_2\inv_movement_parse.py` and `ASUS_PN41_PARSER_DEPLOY.ps1`. Tested on Windows PowerShell 5.1 in a sandbox: install, second run ("Already installed"), rollback, and the automatic v1.1 restore when the import check fails.
```powershell
cd C:\tally-agent\operator_stage_20261209
.\ASUS_PN41_PARSER_DEPLOY.ps1 -Stage C:\tally-agent\operator_stage_20261209
```
The script copies only `scripts\inv_movement_parse.py` after hash gates (installed must be `e009224b…`, staged must be `779b5b01…`), keeps `inv_movement_parse.py.v1.1.bak`, checks compilation and `PARSER_VERSION`, and stops or restarts nothing. **Rollback:** `.\ASUS_PN41_PARSER_DEPLOY.ps1 -Rollback` restores v1.1 after checking the backup hash. Whether a restart is needed depends on whether the agent launches Python per job; that is the owner's call.

## 4. Targeted replay population
- **FY26–27 (`SASV 2026-2027`): 2026-06-08 only**, 19 vouchers, 224,490 Kg. Replay through the existing path: `enqueue_inv_movement_range('SASV 2026-2027','2026-06-08','2026-06-08','redo-journal-20261209', …)`. A `redo` run key bypasses the COMPLETE-day skip; run it first with `p_dry_run => true`. The daily 05:45 IST refresh only re-fetches the last 8 days, so it will not do 8 June by itself.
- **FY24–25 and FY25–26:** dates unknown. One owner action: export the Fire Wood stock-item-vouchers workbook for each of the three fiscal years (like `SASV_Fire_Wood_June_2026.xlsx`) into `D:\tally-reports`. I then list the Journal-type dates locally (counts and dates only) and add them to the replay list. Their reconciliation effect is outside the projection below.
- A repeated replay is harmless: the key is `(company, voucher_guid, line_key)`.

## 5. Invoice-only book-stock policy — final
Accepted policy: *book-stock accounting, not physical certification; genuine inventory-bearing purchase invoices qualify when no separate receipt posting applies; a later receipt-note workflow never invalidates earlier invoice movements.*
`WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql` is rewritten (no longer item-wide). A line is admitted **only if all hold, per line and per period**:
purchase class on a canonical stock line with a godown; direction IN, `norm_status OK`, positive signed quantity; mapped item and resolved normalised unit; no tracking reference on the line; **no unresolved tracking relationship** (the item has no ungrouped tracked purchase line in that company); **no receipt note for the item dated on or before the invoice date** (absence of receipt notes alone is not enough, and invoices dated after the item's first receipt note are left to the existing exact pairing); not already grouped.
It writes only reviewed `invoice_only` groups and members, and is idempotent. The PGlite test covers each exclusion (tracked, unresolved tracking on the item, after the first receipt, unresolved line, no unit, no godown, wrong sign, non-purchase, receipt in another company, idempotence). Production scope: 3,877 / 3,391 / 2,453 lines on 758 / 680 / 547 items (FY24–25 / 25–26 / 26–27).
Journal purchase lines meet the same rule once classified: `PREPARED_JOURNAL_PURCHASE_CLASSIFICATION_RULE.sql` adds one narrow rule (plain `Journal`, inward, in-only, narration containing "purchas" → `purchase`). Not applied; owner decision (§9b).

## 6. Reviewed migrations and hashes (retained, unchanged)
| File | LF sha256 | Heads |
|---|---|---|
| `20261209140000_inv_stock_posting_admission.sql` | `2659a8be77f934a233eeaea2328c8e74dcc4cdff8a6cf03b8592f6ec4f336409` | `docs/post-c1-closure-evidence`, `claude/inv-final-closure` |
| `20261209141000_sasv_opening_evidence_supersession.sql` | `05a9ff7a55f37d8d8193d698f9558cf3484df55540299055254a07bbb884d139` | same |

Retained and tested: posting admission; immutable opening-evidence supersession; four corroborated name corrections; four finished-goods exclusions (outside the RM/PM/IND domain); three perfume unit holds (no density); exact machine-exported planner verification (SHA-256 `9c0150dc…8575`, `333bc3a2…c41a`, `96574b0d…4bc14`, MD5 matched the server); protected-path guard pins (367/367); the integrated PEC CI correction (remote `integrated-pec` and `isolated` passed on `7429082f`). The seven older CRLF migrations were never staged. The invoice-only SQL, Journal rule and parser deploy script are prepared files, not migrations.

## 7. Expected reconciliation (4,223 records; local what-ifs on the real workbooks)
| Step | Parity | Item hold | Mismatch | Negative |
|---|---:|---:|---:|---:|
| Receipt 33 baseline | 2,413 | 1,546 | 263 | 1 |
| + posting admission (P1+P2) | 2,511 | 1,439 | 272 | 1 |
| + final invoice-only rule | 3,461 | 335 | 426 | 1 |
| + Journal Fire Wood replay (FY26–27) | **3,462** | 335 | **425** | 1 |

After the invoice rule, per company (parity / hold / mismatch): FY24–25 1,309 / 69 / 28; FY25–26 888 / 111 / 384; FY26–27 1,264 / 155 / 14 (+1 negative). 950 holds become parity and 154 become visible mismatches; those are admitted invoices that disagree with Tally and need raw-source review, not a rule. The Journal replay alone moves the FY26–27 Fire Wood row from mismatch to parity; for FY24–25 and FY25–26 the Fire Wood row did not change in the what-if. The remaining 335 holds are classification, purchase-return, unit and missing-original-issue items.

## 8. Ordered production execution and verification gates (each separately approvable)
1. **G1 Posting view:** apply `20261209140000`. Verify: 13-column contract, ACL and `security_invoker` unchanged, posting rows = movement lines. Rollback: previous view from `20261207114342` lines 176–207, drop the policy table.
2. **G2 Supersession:** apply `20261209141000`, then the local payload (4 + 4). Verify: row counts, immutability trigger, effective view. Rollback: drop view and table.
3. **G3 Parser:** run `ASUS_PN41_PARSER_DEPLOY.ps1`. Verify: `inv-movement-v1.2` and the hash. Rollback: `-Rollback`.
4. **G4 Journal rule (if accepted):** apply the rule SQL; verify one active row. Rollback is in the file.
5. **G5 Replay:** dry-run, then the 8 June job (plus any dates from §4). Verify: 19 Journal lines, 224,490 Kg inward, 1,679 lines for the day, 0 changed existing hashes, Fire Wood outward unchanged, no duplicate keys.
6. **G6 Invoice-only groups (if accepted):** run the SQL in one transaction; verify every new group reads `INVOICE_ONLY` and no member is stale. Rollback: delete groups whose evidence starts `INVOICE_ONLY_BOOK_RULE`.
7. **G7 Re-run** the book-stock comparison; expect §7.
8. Seven-day monitoring continues unshortened.

**Not authorised and not done:** applying any migration or data write, worker installation, planner cutover, C2 publication, Approval D, destructive retirement, merging PR #583.

## 9. Remaining owner decisions
(a) Approve G1–G7 individually. (b) Accept or amend the Journal purchase classification rule. (c) Export the three Fire Wood stock-item-voucher workbooks (§4). (d) Decide whether a worker restart follows G3. (e) Policy B2 (demand-neutral one-sided `Stock Journal : RMS` holds) and review of the 154 newly visible mismatches. (f) A perfume Kg/L density, only if ever wanted.

## 10. Formal workflow progress
10 of 14 accepted (unchanged). 07 open (consumption classification holds are kept deliberately). 10 open until G1–G7 are applied and the comparison re-run. The Journal cause is now **closed in evidence**: mechanism proved, correction implemented and tested, deployment gated. 13 and 14 pending.
