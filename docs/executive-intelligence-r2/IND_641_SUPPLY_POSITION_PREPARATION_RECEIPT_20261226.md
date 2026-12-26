# IND #641 supply position: preparation receipt (26 December 2026)

**Status: final. P5 and P4 are applied to production; the client is merged (#682) and published.** See the final closure section at the end and `IND_641_AUTHORITATIVE_WORKFLOW_STATUS.md`.

Branch `claude/ind-ei-integration-641`, draft PR #682. Design: `IND_641_MANAGEMENT_DESIGN_PLAN_20261225.md`. Handover: `IND_641_SONNET_IMPLEMENTATION_HANDOVER_20261225.md`.

## What was built

| Part | Files |
|---|---|
| P5, one ordered material refresh | `supabase/migrations/20261228100000_material_refresh_sequence_641.sql`, `scripts/ind-canonical-641/p5-refresh-641-*` |
| P4, one material population and supply position | `supabase/migrations/20261228110000_material_supply_position_641.sql`, `scripts/ind-canonical-641/p4-supply-641-*` |
| Production rehearsal | `scripts/ind-canonical-641/p5p4-rehearse.sql`, `p5p4-rehearsal-checks.sql` |
| Screen, infographic, PDF | `public/shared/js/periodic-reporting-*.js` around the new `periodic-reporting-management.js` |

Exporter identity is removed from every export. The footer is the date and time; PDF pages stay numbered. No audit mechanism was added.

## Pins (LF SHA-256)

| File | SHA-256 |
|---|---|
| P5 migration | `a30f5b071547a41a8c9defc2e93deab9928c05c90724da7b128841563cce62cc` |
| P4 migration | `79791a22c6333daffa11864e18cf2b8b7e73825ba3c508d03464021cbd4b1242` |
| P5 rollback | `22f6bb279e9dbbc1452445c73189bd0d4369fe92b3591f376adb06b4b2937225` |
| P4 rollback | `303c3fc7a2f02d0e8b87ecfdf849ed3f21af3078c4ebefe380d7aa6c716ed78c` |

Each migration refuses to run unless the function definitions it replaces or relies on match their pinned production fingerprints. Rollback order: P4, then P5.

## Test results (synthetic data only)

- P5 and P4 acceptance, rollback and re-apply, and the P4 apply / undo package with its deployment check: pass on PostgreSQL 16.15 locally. PostgreSQL 17 runs in CI (job `material-refresh`).
- Client suite: 305 of 305 pass.
- Safeguard tests: 250 pass locally. Four files (`guards`, `horizon`, `preview`, `provenance`) need a Linux PostgreSQL and are left to CI.
- Screen at 1280, 768 and 375 px: no sideways overflow.
- Infographic: daily, weekly and monthly, 1080 px wide, within the target heights.
- PDF main pages: daily 3, weekly 4, monthly 5, plus annexures. Screen, infographic, PDF and the Records to complete dialog were rendered and viewed.

## Technical questions (plan section 13)

1. The refresh runs in one transaction. The queue view has a unique index, so it is refreshed concurrently; snapshots are delete and insert, with no truncate.
2. Blocker snapshots are report inputs and are rebuilt before publication. Execution gates are not and run after it.
3. A run takes longer than a signed-in request may. The refresh asked for after a raw-material allocation now queues a request served by a one-minute tick.
4. The readiness refresh handles its own errors, so P5 checks its outcome and takes the same lock first. Its existing scheduled jobs stay active.
5. A change in stock is detected from a content digest of the latest stock rows, including the stock date, and waits while a stock parse job is queued or running.

## Behaviour changes the owner should know

- After a raw-material allocation, the saved allocation and the console itself are current at once. Only the blocker lists, which are derived from it, follow after about three minutes (longer while a stock upload is being processed). The existing immediate refresh takes longer than a signed-in request is allowed, so this is not a new delay. Two on-screen messages were reworded to say so; they are not published.
- A new day's identical stock load causes one refresh.
- The main screen and infographic show shortages only from the new supply position. Without it they say shortages could not be assessed.
- Requirement exceptions, indirect-material requirements, queue diagnostics and the gross monthly requirement left the main views as the plan's section 7 sets out. Details, Records to complete and the PDF keep them.

## One addition beyond the handover's file list

Acceptance criterion 12 limits procurement figures to readers with procurement access, so P4 now also changes `periodic_private.ind_priority_v1`: such a reader gets the items, rank and recorded stock, with no indent quantity, net requirement, recommendation or cover figure. The released client will show a "not shown" message for that block to those readers until the new client is published.

Observed purchase voucher amounts in the materials section are unchanged; they follow the existing materials permission.

## Old tests changed

`client`, `refinement`, `r3-refinements`, `management-reconciliation`, `live-export-defects`, `final-management`, `ind-client-641`, `ind-client-641-browser`, `final-c1-browser`, `final-client-browser`, `ei-final-closure-traded-products`, `integration` and the footer tests. Each changed expectation follows from the approved design (moved or removed presentation, new headings and page plan, date-and-time footer). New: `ind-management-641.test.mjs`.

## Production rehearsal (26 December, rolled back)

P5, one full refresh, P4 and the checks ran in one transaction in the SQL Editor and ended in a deliberate error. A later read-only query confirmed that neither change is present. Counts are kept privately, outside the repository.

- The refresh published, with execution gates OK, in about two minutes (limit 2.5 minutes).
- Every check passed: each queue material appears once; short set and uncovered quantities match a direct calculation; coverage classes add up; ranks are complete; no restricted field reaches the report block; indirect indent figures are withheld without procurement access.
- Optional packing materials are not part of the shortage population, as in the design of P4.
- The shortage calculation on its own takes about 0.8 seconds (read-only measurement). The one-second limit for material quantities is therefore close, and the monthly document limit is not yet established.

## P4 deployment (carried out 26 December; kept as the record and for rollback)

1. Choose a time between 12:00 and 18:00 IST with no upload or processing job running.
2. Run `p4-supply-641-verify.sql` once and keep the result.
3. Build the scripts with `python p4-apply-editor-build.py <folder>` and run `ind641-p4-APPLY.sql` once in the SQL Editor. It stops without changing anything if a precondition fails.
4. Run the check once more: 4 new functions, none callable by anon or signed-in users, the report setting present, no failed jobs, no long statements.
5. Open the monthly report once in the preview. No further timing runs.

Roll back with `ind641-p4-UNDO.sql` if any of these occurs: the check differs from step 4; a report fails or takes more than 30 seconds; a scheduled job that succeeded before starts failing; material figures contradict the allocation console. If the editor disconnects, run the check before doing anything else.

## Publication

Merge PR #682 only after the owner's final preview acceptance; merging publishes the web client. No Electron release. Afterwards update the developer copy from `main`.

Not authorised by this receipt: ledger repair, merge, publication or release.

## Client cleanup after P4

Unused client code and styles from the replaced presentation were removed (old screen layout included); screenshots before and after match apart from the clock. Release token `20261226-pr35`.

## Final closure (26 December 2026)

This section supersedes earlier statements in this receipt about publication, test counts and page counts.

- Owner accepted the three production reports and infographics, then two client closures: annexure scopes made distinct, and PDF sections flowing without forced page breaks.
- Approved head `9b8530f77e2c9240879df573e49d1eee7dcd38f8`; merge `e0a0bb3921a6fa2654a295f284eda71c542fb1c7`; release token `20261226-pr36`.
- Client suite 307 of 307 and 57 local safeguard tests, also run against the trial merge with the then current `main`. All hosted checks passed on the approved head.
- Main PDF pages on synthetic data: daily 3, weekly 4, monthly 4 (ceilings 3, 4 and 5).
- Follow-up: #704, #705, #706.
