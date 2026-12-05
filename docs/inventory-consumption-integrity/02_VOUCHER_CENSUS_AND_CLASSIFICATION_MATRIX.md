# 02 — Voucher census and classification matrix

## Census scope and its limits (read first)
* **Parsed with the new fail-closed parser** (`inv_movement_parse.py`): the 6 non-empty retained FY 2026-27 days on the share — 2026-04-01, 05-01, 06-01, 06-05, 08-06, 08-07 (2 further retained files are 234-byte outage payloads). 885 vouchers seen, 5,170 inventory lines, **0 parse errors, 0 direction conflicts, 0 quantity issues, 0 cancelled/deleted**, 5 optional vouchers (excluded).
* **Requested spread of representative months could not be fully executed.** I enqueued 8 `FETCH_VREG_LOCAL` jobs (2026-04-15 … 2026-11-12, priority 9, run `20261205C`); all completed (e.g. 28 MB for 08-18). The agent wrote the XML to `D:\tally-agent\work\vreg-in\` which is **not exposed by the network share** (the share is `C:\tally-agent`; admin-share probing was denied), so those 8 days are not yet censused. They remain on the Tally PC; run `python -m scripts.census_vreg out.json <files>` there (read-only, aggregate output) — see doc 09 step 0.
* Tally itself is not reachable from the dev machine (port 9011 closed), so new request contracts could not be exercised directly; they are verified indirectly (daily VREG is the existing, proven request).

## What each file proves about the existing export
`Voucher Register` (per day, `ExcludeCancelled=YES`, `EXPLODEVOUCHERS=No`) already provides everything required: `GUID`, `ALTERID`, `MASTERID`, `REMOTEID`, `VOUCHERTYPENAME`, `VCHENTRYMODE`, `NARRATION`, `ISCANCELLED/ISDELETED/ISOPTIONAL`, and per inventory entry `STOCKITEMNAME`, `ACTUALQTY`/`BILLEDQTY` (dual-UOM text), `ISDEEMEDPOSITIVE`, container tag (`INVENTORYENTRIESIN/OUT`, `ALLINVENTORYENTRIES`), `AMOUNT`, `BATCHALLOCATIONS.LIST` (`GODOWNNAME`, `DESTINATIONGODOWNNAME`). **No new XML request is required.** (No duplicate GUIDs in any file.)

## Observed voucher types (inventory lines, 6 days; direction as emitted by the parser)
| Voucher type | Mode | Dir | Vouchers | Lines | UOMs seen | Notes |
|---|---|---|---|---|---|---|
| RM - Issue | Manufacturing Journal | OUT | 72 | 507 | Gm./Kg./Ltr/Nos | production consumption |
| RM - Issue | Manufacturing Journal | IN | 72 | 72 | Kg./Ltr/Nos | **product stub** (name `RM - <product>`); not a receipt |
| RM - Issue | Stock Journal | OUT / IN | 8 / 1 | 9 / 2 | Kg./Ltr | non-production issue / **issue return** |
| PM - Issue | Stock Journal | OUT | 22 | 67 | Kg./Nos | includes IND items (adhesive tape) |
| PM - Issue | Manufacturing Journal | OUT | 1 | 3 | Nos | |
| **Firewood - Issue** | Stock Journal | OUT | 8 | 10 | Kg. | Fire Wood + Varali (IND fuel); `IN` entry is an empty placeholder |
| Stock Journal : RMS | Stock Journal | IN / OUT | 6 / 2 | 7 / 3 | Kg. | includes "Excess stock" +5,587 Kg Fire Wood |
| Wastage | Stock Journal | IN / OUT | 6 / 6 | 13 / 14 | Kg. | |
| Production Note, WIP, Stock Journal : Prdn | Stock Journal | IN/OUT | 21,28,8 | 72+72, 28, 8 | Btl/Kg./Ltr/Nos/Pkt/Tin | WIP/FG internals |
| Credit Purchase | Item Invoice | IN | 58 | 106 | Kg./Ltr/Nos | |
| Purchase | Item Invoice | IN | 2 | 3 | Btl/Pcs | |
| Receipt Note : Tvm / Kkd | — | IN | 12 / 3 | 121 / 9 | Btl/Pkt/Pcs | FG receipts |
| Stock Transfer : IK/OK/Tvm/Kkd | — | OUT | 9/4/9/1 | 62/17/105/2 | Btl/Pkt/Tin | FG unit transfers |
| Sales / Sales Order / Sales Return / Sample Issue / Damage & Breakage / Medical Camp | — | OUT/IN | ~330 | ~4,900 | Btl/Pcs/Pkt/Tin | FG; **Sales Orders have no stock effect** |

Purchase returns (`Debit Note`, `Purchase Return`) and sales returns of RM/PM/IND items were **not present** in the sample (only FG `Sales Return` ×2). Stock adjustments seen: only the Fire Wood "Excess stock" journal. These classes are covered by rules but **unverified on real data** (gap, doc 03).

`DESTINATIONGODOWNNAME` is populated on almost every line (equal to `GODOWNNAME`), so a **transfer is only meaningful when destination ≠ godown** — encoded by `cross_godown`.

## Proposed classification contract (`inv_movement_class_rule`, first match by priority)
| Prio | Voucher type | Mode | Dir | Narration | Class | Consumption sign | In stock equation |
|---|---|---|---|---|---|---|---|
| 10 / 20 | RM / PM - Issue | %Manufacturing% | OUT | | consumption_production | +1 | yes |
| 11 / 21 | RM / PM - Issue | %Manufacturing% | IN | | production_stub | 0 | **no** |
| 12 / 22 | RM / PM - Issue | any | OUT | | consumption_nonproduction | +1 | yes |
| 13 / 23 | RM / PM - Issue | any | IN | | issue_return | **−1** | yes |
| 30 / 31 | Firewood - Issue | | OUT / IN | | consumption_fuel / issue_return | +1 / −1 | yes |
| 40 | Stock Journal : RMS | | IN | excess\|surplus\|found | adjustment_positive | 0 | yes |
| 41 | Stock Journal : RMS | | OUT | short\|loss\|deficit\|damag\|write off | adjustment_negative | 0 | yes |
| 50 / 51 | Wastage | | OUT / IN | | wastage / wastage_recovery | 0 | yes |
| 60–65 | Credit Purchase, Purchase, Debit Note, Receipt Note | | IN/OUT | | purchase / purchase_return / receipt_note | 0 | yes |
| 70 | Stock Transfer% | | any | | transfer_internal | 0 | yes |
| 80 | Sales Order%, Purchase Order%, Proforma% | | any | | order_no_stock_effect | 0 | **no** |
| 81–85 | Sales Return / Sales / Sample / Damage / Medical Camp | | | | sales_return / sales / sample_issue / damage_breakage / free_issue | 0 | yes |
| 90 | Production Note, WIP, Stock Journal : Prdn | | any | | production_internal | 0 | yes |
| fallback | anything else | | | | **unclassified** | 0 | no |

Open business decisions flagged for the owner (rules are data, changeable without re-extraction via `inv_reclassify_movements`): (a) whether `wastage` counts as consumption; (b) classification of RMS journals other than excess/short (currently `unclassified`); (c) whether `receipt_note` + later invoice double-counts inward (surfaces as a reconciliation residual); (d) **Varali** is IND with *no group* (only Biomass Briquette, LPG, Fire Wood, Umi are group `fuel`) — classification must be fixed in master data for fuel reporting.

## Addendum 2026-12-05 — new real-data evidence (6 retained days, FY 2026-27)
* **Stock Journal : RMS (6 vouchers):** `Excess stock` / `New stock` / `Excess stock` = IN-only adjustments (single item); `Transfer` and one blank-narration journal = paired IN+OUT of *different* items in the same godown (grade re-designation / blend) ⇒ shape-based `material_conversion`, not consumption, not adjustment.
* **Wastage (12 vouchers):** OUT and IN of the *same item* inside one voucher (e.g. Chukku OUT 345.0 / IN 343.5 ⇒ net loss 1.5 Kg) ⇒ `wastage` = OUT − IN.
* **Receipt/Purchase tracking:** every sampled `Receipt Note : Tvm/Kkd` (130 lines, FG), `Credit Purchase` (106) and `Purchase` (3) line has TRACKINGNUMBER/ORDERNO = `Not Applicable` ⇒ no machine-detectable Receipt-Note↔invoice link; policy = count once at the invoice.
* Still **unobserved** on real data: purchase returns, RM/PM/IND transfers, Umi / Biomass Briquette / LPG movements. Census jobs (doc 10 step 8) will report them; do not treat those rules as verified.
