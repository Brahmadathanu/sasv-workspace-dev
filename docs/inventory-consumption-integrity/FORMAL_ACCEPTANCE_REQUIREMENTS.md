# Formal acceptance — exact remaining requirements (Receipt 49, 2026-12-11)

Requirements only. Nothing here has been executed. No C2 publication, planner cutover, PR merge or Approval D has been done. Cron 77 (finite historical recovery controller) remains inactive permanently; routine monitoring uses the recurring ETL scheduler.

## Milestones still open (authoritative definitions: WORKFLOW_TRACKER.md)
| ID | Definition | Why not accepted | What closes it |
|---|---|---|---|
| 07 | Resolve or disposition mapping, UOM, classification and movement semantics; approve recovery rules | Rows 2–6 of `RESIDUAL_EXCEPTION_REGISTER.md` are dispositioned as withheld, not resolved: 479 unmapped invoice lines, 13 unit-conversion lines, 8 unclassified lines | Owner either approves the register as the accepted disposition (withheld = governed exception) or supplies the mapping/conversion/disposition evidence in its last column |
| 10 | Independently reconcile all FYs: stock/receipt/issue parity and analytical eligibility | 3,890 of 4,228 parity, 335 held, 2 mismatch, 1 matching negative | Same owner choice as 07 on the 335 held, the Uluva: Grade 2 registers (row 7) and the negative (row 9) |
| 13 | Operational closure: scheduling, alerts, freshness, security/performance/storage, end-to-end scheduled acceptance | Scheduled end-to-end acceptance needs the monitoring window | Monitoring window below completes under the approved outcome-based rule, measured on the existing recurring ETL scheduler (jobs 71 daily probe, 72 daily refresh, 74 retrospective 45-day, 75 hourly recovery). **Cron 77 is not part of acceptance: it was a finite historical recovery controller (`inv_targeted_journal_recovery_20261210`), stays inactive, and must not be reactivated.** |
| 14 | Approval D: retire legacy writes and readers | Gated on acceptance of 07, 10, 13 and C2 | See Approval D below |

## Monitoring
- Strict rule (zero non-success receipts per day): only 7 Dec is clean; 26 non-success receipts since 5 Dec, all later recovered, 0 parser failures, 1,343 receipts, last 11 Dec 07:30 UTC. Seven-day general and three-day focused windows have not started under this rule; the earliest a three-day window could finish is 14 Dec.
- Outcome-based rule (every failure recovered; none parser or unrecovered): 6–10 Dec qualify, 11 Dec qualifies if it closes clean. Not accepted by the owner, so no gate uses it. Windows are not shortened.
- Required: owner decision on the outcome-based rule (accept / reject).

## Gated actions
- **C2 stock/MOS publication**: needs milestone 10 accepted (including disposition of the 335 held), an owner-approved publication scope that excludes or labels held items, the C2 book-stock shadow test (already in CI) green on the release head, and a rollback script (exists: `prepared/`). Held items must be excluded or marked from MOS.
- **Operational module integration**: needs C2 published, consumers switched module by module, each with its own regression and a stated rollback.
- **Planner cutover**: needs C2 accepted, planner parity run against canonical consumption for at least one full monthly cycle, owner sign-off. Planning inputs stay independent until then.
- **PWA acceptance**: owner walk-through of stock/MOS/rate screens after C2, with the withheld-item labelling visible.
- **PR #583 merge**: needs definitive CI on the final head (this receipt), owner review, and no unresolved review thread. It is not merged.
- **Approval D / retirement of superseded pathways**: only after 07, 10, 13, C2 and planner cutover are accepted and a retention period for legacy evidence is agreed.
