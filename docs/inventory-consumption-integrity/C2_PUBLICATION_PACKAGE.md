# C2 stock and MOS publication package (prepared 2026-12-11; superseded by 50_EXECUTION_RECEIPT.md for the activation package and by 52_EXECUTION_RECEIPT.md for the serving layer; NOT executed)

Basis: owner decisions of 2026-12-11 (milestones 07 and 10 accepted on a qualified basis; withheld quantities are not certified accurate). Publication itself is a gated production change and needs a separate explicit go-ahead.

## Publication scope rule
- **Publish**: item-period records at comparator PARITY — 3,890 of 4,228 (FY24-25 1,337; FY25-26 1,273; FY26-27 1,280).
- **Withhold and label "withheld quantity — not certified"**: 335 HOLD records; item 2843 Uluva: Grade 2 FY24-25 and FY25-26 (documented exceptions); Anchanakkallu FY26-27 shown as negative book stock matching Tally.
- Items whose invoice or return relationship is unresolved (register rows 2–3) stay withheld at line level (physical quantity null); MOS for such items must show the withheld flag, never a silently understated stock.
- 10,000-tablet dispatch, Foil 29.3 Kg and Red/White 1289 (inactive) stay out of scope; eight opening-evidence writes remain unauthorised.

## Preconditions (all checkable from existing objects)
1. Comparator rerun on the release head equals the Receipt 49 figures or differences are explained.
2. `v_inv_stale_evidence_for_mapped_items` = 0; 0 duplicate (company, guid, line_key); 0 stale receipt-invoice group members.
3. `c2-book-stock-shadow.test.mjs`, protected-path guard (15 pins), resolver guard, spray hook, EOL guard and overlay tests green on the final head; migration registry equals the repository set.
4. Queue idle; recurring ETL jobs 71, 72, 74, 75 active. Cron 77 is a finite historical recovery controller: inactive and never reactivated (corrects earlier wording that treated its reactivation as an owner action).
5. Rollback ready: `prepared/PREPARED_C2_rollback.sql` and `prepared/C1_ROLLBACK.sql` pattern; R48–R51 rollbacks unchanged.

## Remaining gates after publication (unchanged)
Operational module integration; planner cutover (needs a full monthly parity cycle); PWA acceptance with withheld labelling visible; PR #583 merge; Approval D. Monitoring windows (seven-day general, three-day focused; outcome-based rule approved, periods not shortened) continue; routine monitoring uses the recurring ETL scheduler; cron 77 stays inactive.

## Open choice for the go-ahead
Publish all 3,890 parity records at once, or per financial year starting with FY26-27 (current operations) — recommended, so withheld labelling can be checked on live screens first.
