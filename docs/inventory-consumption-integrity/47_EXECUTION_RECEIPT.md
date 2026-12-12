# Receipt 47 — Red/White shell separation; spray-drying classification prepared (not applied)

Date: 2026-12-11. Scope: partial completion of the post-Receipt-46 consolidated package. Not complete — see "Not done".

## Applied in production
- Migration `20261211150000_inv_red_white_cap_shell_identity_separation` (sha256 f5035aa86851fd20dd49b49670ac2c30c5197832c090e9e9a2303c92efb16bbd), registered, pinned in `scripts/lib/pec-protected-path-guard.mjs`.
  - Dark Maroon stays item 2694. Red/White is item 1289 (still `active=false`, so no planning visibility).
  - Alias 988 repointed to 1289; lines 56992, 78070, 154155, 128758 relinked to 1289.
  - Invoice-only group 976 keeps financial qty 300,000; new SASV 2024-2025 invoice-only group holds 121,000 for 1289; posting not withheld.
- Rollback (never executed): `prepared/R47_RED_WHITE_ROLLBACK.sql`.

## Prepared, tested, NOT applied
- `prepared/R48_SPRAY_PROCESSING_RECEIPT_CLASSIFICATION.sql` (sha256 726d4d02a27b0e9bb2032e51ca1e9718c9baace76d8f8bca85263e96857c04a7 before the header comment was added).
- Self-aborting production dry-run succeeded: six vouchers (W/0243, W/0337, W/0020, W/0270, W/0074, W/0215) classify as 6 `processing_release` + 6 `processing_output`, all signs 0/0/0, quantities unchanged. The 10,000-tablet dispatch has no receipt invented.
- The real apply was refused by the permission classifier. It was not retried or routed around. It replaces the classifier, day-ingest and reclassify functions, so it needs the owner's explicit go-ahead.

## Held-record analysis (200 invoice-relationship-only)
Of 1,584 lines currently at INVOICE_RELATIONSHIP_REVIEW: 479 ITEM_UNMAPPED and 5 NO_CONVERSION (identity, not relationship); 945 OK with a prior receipt for the item but no tracking number; 62 OK with a tracking number equal to a receipt note's tracking number, same item and (mostly) equal quantity but no relationship group. The last set is a candidate logic gap (no group built for tracked, quantity-equal receipt/invoice pairs, e.g. FY26-27-INV1701 against receipts 36/2); several have receipts split in multiple vouchers or summing above the invoice and need review. No group was created: that is a production write requiring its own evidence package, and quantity-and-tracking agreement is not applied blindly.

## Not done in this turn
Podimarunnu export list finalisation, group-building for tracked pairs, CRLF/clean-install migration redesign, definitive CI on PR #583, full comparator rerun after Red/White (expected: Dark Maroon and Red/White records move to parity), monitoring rewrite. Monitoring facts from Receipt 46 stand: 26 non-success receipts of 1,343, all recovered, 0 parser failures; strict and outcome-based views remain separate.

## Owner decisions
1. Approve applying R48 (spray classification).
2. Item 1289 activation / planning visibility.
3. Approve building tracked receipt-invoice groups for the 62 lines after an evidence listing.
