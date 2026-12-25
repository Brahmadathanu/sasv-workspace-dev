# Product 262 (Karpooradi Thailam): owner guide for the read-only portal reconciliation (23 Dec 2026)

Follows `PRODUCT_262_READONLY_RECONCILIATION.md` section 4 unchanged. This guide adds the exact values to compare (read from the server with SELECT-only queries on 23 Dec 2026; nothing was written) and a record sheet. Nothing here arms, saves, updates or submits anything.

## Before you start (safety)
- Use a normal browser window for the government portal. Sign in yourself; credentials are never given to Claude or entered by the app.
- Do **not** start the SASV desktop app with `EAUSHADHI_QC_NATIVE_SAVE`. A normal start has Save off.
- Open only the Q.C Register **list** and each row's **view/details** screen. Never open the Add form's green Submit, never Update/Delete, never the final Submit.
- Do not change any filter that writes anything; sorting and paging are fine.

## Steps
1. Portal: sign in, open the Q.C (Quality Control) Register list, find Product 262 Karpooradi Thailam.
2. Count the rows for it: 0, 1, or more than 1. Write it in the record sheet.
3. For each row open the view/details screen and copy each value exactly as displayed.
4. Compare with the frozen values below. Mark Match / Differs.
5. Note the portal row identity as displayed and the time you looked. Send the completed sheet back; the architect then decides the next step using the decision table in the runbook.

## Frozen values to compare (preparation `d5b425c3...`, VERIFIED, row version 7)
| Portal field | Frozen value |
|---|---|
| Quality control mode | Out-house (OUT) |
| Testing protocol | Others - Cross Sectional Approach (API Vol VIII Page No:226) |
| Study start date | 01-10-2021 |
| Study end date | 04-01-2025 |
| Report date | 04-01-2025 |
| Shelf life (months) | 36 |
| Batches | 3369, 4896, 2434, 3250, 3738, 4601, 5201 |
| Laboratory (portal selection) | HARIDEV FORMULATIONS (provisional internal selection; legal identity unverified) |
| Report document attached | file name only: portal copy of EAUSHADHI_P0262_KARPOORADI_THAILAM_QC_TEST_REPORT_V01.pdf (uploaded as "KARPOORADI THAILAM.pdf"), 1,723,549 bytes, SHA-256 starts 0795de1d |

Background facts (server records, not portal evidence): the one QC run `fc0cd11f...` has run status SAVE_CONFIRMED and save outcome AMBIGUOUS; before the Save the portal list was recorded as empty and fully covered; no portal row identity was ever recorded; `eaushadhi_qc_stage` has 0 rows. WP-07 notes a likely cause of the ambiguity (one portal response counted twice). That is a hypothesis; only the portal list settles it. Study start date and testing protocol are operator determinations (not stated on the NUPAL report); study end and report date are the report date; this is recorded in the fact acceptances and is not changed by this reconciliation.

## Record sheet (fill and return)
- Observation date/time (IST):
- Rows found for Product 262 (0 / 1 / more):
- Portal row identity as displayed:
- Per row: mode __ protocol __ start __ end __ report date __ shelf life __ batches __ laboratory __ document attached (file name) __
- Per field: Match / Differs:
- Anything else shown on screen that surprised you:
