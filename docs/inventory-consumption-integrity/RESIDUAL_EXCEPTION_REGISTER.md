# Governed residual exception register (as of Receipt 49, 2026-12-11)

One register. Every item is withheld, not accepted. None is investigated further without the evidence in the last column. "Affects" = consumption (C) / book stock (S) / MOS / procurement (P).

| # | Exception | Records | Why withheld | Operational impact | C / S / MOS / P | Evidence needed to clear |
|---|---|---:|---|---|---|---|
| 1 | Comparator HOLD records (item-period with at least one held line) | 335 (FY24-25 69, FY25-26 111, FY26-27 155) | Item has movements whose quantity cannot be posted: unmapped item, no unit conversion, or invoice relationship unproven | Those items' stock is excluded from parity and from C2 publication; consumption for them is excluded from qualification | C no (signs 0), S yes, MOS yes, P no | Items 2–5 below clear the holds; no other source |
| 2 | Invoice lines with unresolved receipt relationship (`INVOICE_RELATIONSHIP_REVIEW`) | 1,526 lines (was 1,584 at Receipt 47) | A: item unmapped 479; B: no unit conversion 5; G: untracked, earlier receipts exist 945; H: untracked, receipts only later 65; I: item has no receipt notes 27; D–F: tracked, 1 no receipt (item 264, 303/31), 1 ambiguous (item 245, tracking 2), plus quantity/short cases | Purchase quantity withheld from physical stock (physical qty null) so book stock for these items can be understated | C no, S yes, MOS yes, P yes (procurement receipt matching) | G/H/I: Tally voucher reference or receipt-note number per invoice; A/B: owner item mapping or conversion factor |
| 3 | Purchase returns (`PURCHASE_RETURN_REVIEW`) | 122 lines | Return has no matched original invoice/receipt | Quantity withheld; stock may be overstated for returned goods | C no, S yes, MOS yes, P yes | Original invoice or receipt number for each return |
| 4 | Unmapped items (`ITEM_UNMAPPED`) | 74,626 lines (mostly finished-goods and non-RM/PM/IND traffic; relevant subset 479 invoice lines in row 2) | No alias to a stock item | Excluded from stock and consumption; the live rate view shows UNRESOLVED_IDENTITIES | C yes for relevant subset, S yes | Owner alias decisions for the relevant subset |
| 5 | Unit-conversion exceptions | 11 `NO_CONVERSION` + 2 `UOM_UNMAPPED` lines | No authoritative conversion | Withheld | S small | Owner-confirmed factor |
| 6 | Unclassified movements | 8 lines (Foil is item 1300): Material Out WIP Balasarvangam, Ksheerabala 101 ×2, Nirgundyadi Erandam ×2, Printed Al Foil Chathilinga Thailam **29.3 Kg**; Stock Journal RMS 130 A 400 G HDPE Jar PP Wad 918 Nos, Bulk Stock Murukkanvithai Mathirai 4,800 Nos | Direction/purpose not evidenced. **Foil 29.3 Kg kept unresolved** | Foil item 1300 not posted; 29.3 Kg remains unclassified | C no, S yes (1 record) | Owner statement of the disposition of each |
| 7 | Item 2843 "Uluva: Grade 2" — the two comparator MISMATCH records | FY24-25 (Tally row 3853): inward 3,071.905 vs 3,094.305 and outward 3,008.355 vs 3,030.755 (both 22.400 short in canonical, closing equal 100.900); FY25-26 (row 3950): inward 0.320 vs 21.320 and outward 101.220 vs 122.220 (both 21.000 short) | Net-zero paired in/out that Tally shows and canonical nets or omits; canonical already carries a 22.400 Kg positive Stock Journal RMS adjustment in FY24-25. No unclassified line exists for this item. **Correction to Receipts 46–48, which attributed these two mismatches to the Foil 29.3 Kg movement: the Foil line belongs to item 1300 (Printed Al Foil - Chathilinga Thailam), not to 2843.** | Closing equal in FY24-25; FY25-26 closing not comparable (Tally closing blank) | S only, not C | Tally Stock Item Register for Uluva: Grade 2, FY24-25 and FY25-26 (two exports) |
| 8 | (reserved, merged into row 7) | — | — | — | — | — |
| 9 | Negative book stock | Anchanakkallu, item 68 FY26-27, −0.455 (matches Tally) | Tally itself is negative | None operational beyond MOS display | S | Owner stock correction in Tally |
| 10 | Outsourced custody dispatch, 10,000 tablets (RM - Sudhipathram Kashyam Tablet) | 1 evidence row, listed in `inv_movement_evidence_recovery_exception` | A dispatch to a job-worker with no return/receipt; not a stock receipt | Not posted. **Kept unresolved** | C no, S yes | Return or consumption document from the job-worker |
| 11 | Outstanding custody movements | per `v_inv_custody_*` views (unchanged) | Awaiting return documents | As above | S | Documents |
| 12 | Red/White Cap Shell | item 1289 inactive; FY24-25 opening blank in Tally | Convention not applied | Item not in FY24-25 population | S | Owner view on blank = zero opening; current procurement/BOM evidence for activation |
| 13 | Eight opening-evidence writes | 8 | Not authorised | Opening evidence stays as is | S | Owner approval |
| 14 | Orphan evidence rows (aggregates for items with no mapping and no stub) | not enumerated here; view `v_inv_stale_evidence_for_mapped_items` = 0 | Only mapped-item staleness is a defect | None | none | none |

Comparator end state: 4,228 records = 3,890 parity + 335 held + 2 mismatch (row 7) + 1 matching negative (row 9).

## Additions at Receipt 52 (2026-12-11)
| # | Exception | Records | Why withheld | Operational impact | C / S / MOS / P | Evidence needed to clear |
|---|---|---:|---|---|---|---|
| 15 | Active materials not certified for C2 stock (preview shows WITHHELD) | 1,285 (RM 641, PM 585, IND 59) plus 4 unresolved-movement | Blank opening not corroborated, no Tally identity or comparison coverage, unresolved lines, no activity; see Receipt 51 section 2 | C2 preview shows withheld, MOS unavailable, never zero | S, MOS | Opening evidence or Tally identity per item; owner decision |
| 16 | C2 snapshot staleness for changes that do not alter the source fingerprint | 0 observed | Classification migrations and mapping edits are not in the fingerprint | Snapshot bounded by 6 h maximum age; RPC falls back to live afterwards | S, MOS | Run `app_private.inv_c2_serving_refresh(true)` after any such change |


## Operational publication

Row 16 remains a production limitation until the new serving migration is installed. The release package tracks canonical revisions and supplemental receipt, invoice, posting-policy and certification changes in the source transaction. Unknown stock continues to show the reported quantity with its status, and MOS remains unavailable where its inputs are unqualified. See [Receipt 53](53_EXECUTION_RECEIPT.md).
