# Formal acceptance

Formal progress is **12/14 (85.71%)**. This register records decisions and gates. Technical instructions and current deployment evidence are in [Receipt 53](53_EXECUTION_RECEIPT.md).

| Gate | State and evidence required |
|---|---|
| 07 and 10 | Accepted on a qualified basis. The owner accepted the governed exception register. Withheld quantities remain uncertified. |
| Authenticated stock and MOS preview | All seven owner checks accepted on desktop and mobile. Regression for the operational release uses the new client and existing module permissions. |
| Default stock publication | Requires release authorization, final-head CI, schema and permissions checks, current snapshot, and approved activation procedure. The internal switch starts disabled. |
| 13 Scheduled end-to-end acceptance | Require the full seven-day general and three-day parser-focused windows, plus operational serving evidence on the release. Use routine cron jobs 71, 72, 74, 75 and serving refresh 79. Under the approved outcome-based rule, failures must recover and there must be zero parser failures and zero unrecovered failures. Cron 77 remains inactive. |
| Planner cutover | Read-only parallel parity capture for at least one full monthly cycle, review of missing/withheld data and differences, then owner sign-off. |
| PR #583 merge | Definitive checks on the final head, owner review and resolution of blocking review threads. |
| 14 Approval D | Require acceptance of 07, 10, 13, ordinary stock publication and planner cutover, with approved retention and individually scoped retirement. |

The seven-day and three-day windows may overlap. Record actual receipts and failure dispositions. Deployment changes require follow-up release-head evidence.
