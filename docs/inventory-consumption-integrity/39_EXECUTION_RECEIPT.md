# Receipt 39 — Independent live readback after parser v1.2 pilot (10 Dec 2026, ~21:25 IST)

Scope: read-only GitHub and Supabase verification following Receipt 38 and owner's worker deployment. No migrations, job admissions, source modification, owner-held supersessions, PR merge, C2 activation or retirement in this receipt.

## Independently observed
- GitHub PR #583 remains OPEN and DRAFT. Both `docs/post-c1-closure-evidence` and `claude/inv-final-closure` branches exist. Receipt 38 is the latest numbered receipt verified on the docs branch before this append.
- Production migration registered: `20261210130000 inv_journal_ledger_stock_classification`; prior stock-posting `20261209140000` and Journal structural `20261209142000` migrations also registered. Registration alone does not prove every historical disposition.
- `redo-journal-20261209-pilot`: SASV 2026-2027, 2026-06-08, job DONE, receipt SUCCESS, parser `inv-movement-v1.2`; 1,679 lines parsed, 173 stored. Structure day: 230 inventory-bearing vouchers, 1,660 supported allocations, 0 duplicate representations, 0 unsupported allocations and 0 unsupported vouchers. Pilot upsert source hash `18ef4e9846bbceb6a6a66230a3384ec18a25b337b7f59f3121dad9a3ff1448f9`. Historical versions of this date have distinct source hashes; do not assert hash equivalence across different extraction/parser contexts without independent scope verification.
- Exactly one `redo-journal-%` receipt/job was visible, the successful pilot. No verified completed Journal replay for the other 33 targeted dates. Do not duplicate Claude's ongoing admissions.
- Most recent older-FY probes are failing repeatedly with `CompanyUnavailable`: SASV 2024-2025 and SASV 2025-2026 return Tally LINEERROR `Could not set 'SVCurrentCompany'`. Their two jobs are queued with prior error details; current FY probe succeeded. This is a Tally company-selection/availability issue, not evidence of a renewed Windows-share/DHCP fault. Do not count failed probe dates as focused acceptance.
- Queue at readback: movement upsert 1,206 done, none queued/running/error in the queue aggregate; company probes 11 done, 1 error, 2 queued; census 18 done. Jobs created Dec 10: 292 done, 2 queued. Historical recovery admission is dependent on older-company probe repair.
- Cron: 70 historical refill disabled; 71 daily probe, 72 daily refresh, 74 retrospective 45d and 75 hourly recovery active.
- **Important qualification issue requiring immediate investigation:** On `v_inv_consumption_rate_v2` filtered to anchor month `2026-11-01`, all 2,642 materials returned window status `UNRESOLVED_IDENTITIES` for 3m/6m/12m, no numeric 6m replenishment average and no `rate_authoritative_6m` true, even though `data_fresh` was true for all 2,642. This conflicts with previously reported 2,640/2,638/2,632 qualified windows. Do not interpret absent numeric rates as verified zero, nor proclaim historical rate acceptance without investigating the scoped/global unresolved identity gate and the current consuming view. Preserve C1 safety; do not force eligibility.
- A read of `v_inv_movement_reconciliation` gave 901,882 rows with 32,374 non-zero residuals, but this is a different population from the approved 4,223 item-period comparator. These figures MUST NOT be reported as current parity or as an apples-to-apples regression.

## Next bounded package
1. Local Claude session: make both older FY Tally companies selectable/loaded, then obtain successful genuine v1.2 probes. No router reset or worker reinstall.
2. Independently inspect journal classification migration semantics, Fire Wood pilot line classification, repeated keys, unchanged accepted consumption windows and comparison cutoff; distinguish parser-source hash differences from material data drift.
3. Continue the remaining 33 identified dates under existing controlled scheduler only after probes pass; reconcile each year and 21-Mar-2026 item effects. Do not submit overlapping recovery enqueues.
4. Investigate unexpected 2,642/2,642 `UNRESOLVED_IDENTITIES` status against prior qualified receipts: inspect dependent scoped views, active unresolved-scope conditions and regression after Journal pilot. Read-only first; separately review any proposed fix.
5. Track seven-day general and three-day v1.2 focused monitoring independently; failed older-FY probes are not successful days.
6. Outstanding owner holds remain: spray voucher-level extension; foil 29.3 Kg disposition; 10,000 dispatched tablets; append-only eight opening corrections subject to pre-existing production-write restriction; three perfume Kg/L UOM holds.
7. Formal milestones remain 10/14. Do not publish C2 stock/MOS, switch planner, merge #583 or commence Approval D without approval.

This receipt is deliberately additive. Existing Receipt 38 and local Claude work are not modified.
