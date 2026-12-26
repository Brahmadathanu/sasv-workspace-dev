# Issue #641, IND workflow: authoritative status (2026-12-26)

This is the **single active status document** for the IND (Indirect Materials and Utilities plus Fuel) workflow of issue #641.
All other `IND_*` documents in this folder are **historical evidence** and carry no active instructions. Where one of them disagrees with this page, this page wins.
Issue #641 is **completed** for the delivered reporting.

## FINAL POSITION (26 December 2026): delivered and closed

The owner gave final acceptance and authorised publication. PR #682 (head `9b8530f77e2c9240879df573e49d1eee7dcd38f8`) was merged to `main` as `e0a0bb3921a6fa2654a295f284eda71c542fb1c7`.

| Item | State |
|---|---|
| Live PWA | Published by Netlify with release token `20261226-pr36`. The report page, stylesheet and report modules served live were compared with the merge commit and match. No signed-in report was generated after publication, by the owner's instruction. |
| Developer PC copy used with `npm start` | Fast-forwarded to the merge commit; it was clean beforehand. Only the package version number changed, so no dependency install is needed. |
| Superseded PRs | #675 merged with #682; #677 and #681 closed, their heads being contained in `main`. |
| Electron | Not published by this work. |
| Issue #641 | Completed for the delivered reporting. Open items are tracked separately (below). |

### Deployed migration reconciliation
All 14 migrations carried by #682 are recorded in the production ledger (checked by version and name on 26 December). Merging applied nothing; no `db push` or ledger repair was run.

`20261222110046`, `20261222153000`, `20261222190036`, `20261223120000`, `20261223183000`, `20261223190000`, `20261223193000`, `20261224100000`, `20261224150000`, `20261225100000`, `20261225110000`, `20261225120000`, `20261228100000`, `20261228110000`

### Remaining work inventory
| Item | Tracked in |
|---|---|
| P5 observations (real stock change, 03:30 and 11:30 IST runs) and monthly report duration against the 30-second limit; the one-second regression limit was not independently established | #704 |
| Readiness rollback test: one assertion in section B cannot fail | #705 |
| Material stock-record linking, units and historical completeness | #706 |
| Procurement planner and material already issued | #688 |
| Forecast run of 26 December | #698 |
| Allocation save validation and permission | #699 |
| Formal acceptance of the Tally agent changeset files, historical consumption FY 2025-26 and the Carbon Paper unit review (see section 1 below) | #706 |

The sections below are **historical** and carry no active instructions.

## Pre-publication position (26 December 2026, historical)

| Item | State |
|---|---|
| P1 (content-aware material readiness) | **Operationally accepted by the owner.** Recorded limitation: one scheduler tick at 08:00 IST on 26 December exceeded the 4 s content-check threshold while three other jobs ran; the fingerprint's own time inside that tick cannot be recovered. It measures well under the threshold on its own. No repeat acceptance unless a regression appears. |
| P5 (one ordered material refresh) | **Applied 26 December** and passed post-application checks. Open operational acceptance items are listed below. |
| P4 (material population and supply position) | **Applied 26 December** within the approved window and verified (see below). |
| Message correction | PR #697 merged and confirmed live on 26 December. No Electron release. |
| Allocation save integrity | Separate priority issue #699: validation, conflict protection and permission at the point of writing. Not part of #641 or P5. |
| Screen, infographic, PDF | Prepared on this branch, not published. |
| Forecast failure of 26 December | Separate issue #698. Not part of #641. |

### P4 verification (26 December)
- Installation, permissions, the function-scoped fresh-plan setting and readiness checked; database-wide settings unchanged; the 30-second limit unchanged.
- One reconciliation on live data passed: every queued material appears once; shortages and uncovered quantities match a separate calculation from the reservation records; no restricted field reaches the shared block.
- The owner generated the monthly report once from the preview; it appeared and the shortage count matched the reconciliation.
- **Not established:** the one-second regression limit for the monthly document. The single request was at the slow end of earlier ordinary requests and is not a controlled comparison. No benchmarking is to be repeated; ordinary request durations in the logs are the evidence from here.

### Open operational acceptance items (observe only; do not force stock changes or refreshes)
| Item | State |
|---|---|
| P5 run triggered by a real stock change | Not yet observed |
| P5 scheduled run, 03:30 IST | Not yet observed |
| P5 scheduled run, 11:30 IST | Not yet observed |
| Monthly report duration in ordinary use (30-second limit) | Watch |

### Allocation console
- A saved allocation shows at once; only the derived blocker lists follow a few minutes later. Matters about the save itself are tracked separately in #699.

### P5 deployment
- Scripts: `scripts/ind-canonical-641/p5-apply-editor-build.py` (apply and undo), one transaction each.
- Undo of P4 then P5 rehearsed in production inside a rolled-back transaction on 26 December: restored.
- No timing tests or repeated report runs on the production database. P4 verification there is a single bounded check.
- Window: 12:00 to 18:00 IST, with no upload or processing job queued or running (the script checks both).
- Readiness records the last run of the disabled jobs for information only; those entries stop advancing after P5.

## Design approval and implementation preparation (25 December 2026, historical: see the section above)

**Status: the management design is APPROVED by the owner after ChatGPT's review. The Opus planning phase is closed. The next stage is implementation preparation by Sonnet 5.6.**

| Need | Document |
|---|---|
| **Authoritative specification** | `IND_641_MANAGEMENT_DESIGN_PLAN_20261225.md` |
| Mock-ups | `design-641-mockups/` (six images) |
| Prompt for the Sonnet session | `IND_641_SONNET_IMPLEMENTATION_HANDOVER_20261225.md` |

### Next stage
1. Sonnet 5.6 carries out plan steps 0 to 7: prepare P5 (refresh order), P4 (material population) and the client together, then rehearse both migrations in a rolled-back production transaction.
2. It stops and asks the owner to approve applying P5. P4 needs its own approval afterwards.
3. Live client verification, owner acceptance, merge and publication follow, each separately authorised.

### Approved decisions (25 December 2026)
1. Revised design and mock-ups.
2. Preparation of P5 and P4. Applying either needs separate authorisation.
3. Rank by distinct batches affected, then by batches already in process.
4. Indent coverage and leading uncovered quantities on the infographic, for exporters with procurement access. Total materials stock value stays on it.
5. Outstanding indent value on screen and PDF only, by permission.
6. No exporter identity in any circulated report, and no new audit mechanism.
7. The monthly planner question is a separate high-priority investigation: issue #688.

These decisions resolve the five owner observations recorded at the earlier design checkpoint.

### State to preserve
- **Release token:** `b367883151fffbd80d4c9e935c3c088f4e92bc4e` (preview https://deploy-preview-682--sasv-utilities-hub.netlify.app/shared/executive-mis-dashboard.html#periodic). Later commits change documents only.
- **Accepted functionality** (owner, on token `2ce249fe574cc29b065482d3f76dce35b4cc4096`): daily, weekly and monthly reporting; RM and PM quantities, indent coverage and additional procurement; PDF and infographic consistency; Records to complete; mobile usability. The procurement quantities are accepted as recorded by the canonical planner. Observations 2 and 3 above concern how they are presented and need examination; they do not authorise any recalculation.
- **Refinement delivered but not accepted:** `IND_641_FINAL_PRESENTATION_REFINEMENT_RECEIPT_20261225.md` (measurements, design targets not met, items not verified).
- **Production migrations:** P1 `20261225100000`, P2 `20261225110000`, P3 `20261225120000` are deployed (ledger 965 at P3 acceptance). Nothing further is authorised.
- **PR #682:** draft and unmerged; client not published.
- **CI:** all hosted checks passed at `5f57b53e`. Known intermittent failures, each passing on re-run without a code change: an EI test skipped when the runner lacks PostgreSQL binaries (`reporting`), a readiness SQL assertion hitting the refresh throttle (`isolated`), and the installed-PWA service-worker test (`client`).
- **Local tests:** periodic-reporting client suite 297 of 297 at the release token.

### Still pending or open
- **P1 ETL operational acceptance (independent gate; P5 must not be applied before its result is recorded):** owner scheduled it for 26 December 09:40 IST and will provide the result (`scripts/ind-canonical-641/r3-p1-etl-observe.sql`, read-only).
- **Procurement-record integrity follow-up:** older open indent balances and the purchase-order snapshot (see "Owner decision" below).
- **Monthly planner and issued material:** issue #688, separate from this work.
- **36 required materials without a usable stock record:** the reports will list them; correcting the records needs separate authorisation (plan section 2.5).
- **Not authorised:** applying P5 or P4, production data changes, merge, client publication, Electron release, Tally agent release or installation, `db push`, migration-ledger repair, issue closure.
- **Other items recorded in this document and its receipts remain as stated there**; this checkpoint closes none of them.
- **Not verified in the refinement:** Records to complete on a phone with live data; exports on a physical phone or through WhatsApp.

## 0. R3 (25 Dec 2026): P1, P2 and P3 DEPLOYED; awaiting final owner acceptance

**Current state (supersedes the older paragraphs below):** the owner functionally accepted release token `2ce249fe` and requested a final presentation refinement; it is complete at `b367883151fffbd80d4c9e935c3c088f4e92bc4e` and was not accepted (see the checkpoint above): `IND_641_FINAL_PRESENTATION_REFINEMENT_RECEIPT_20261225.md`. Merge and publication are not authorised. The P1 ETL observation remains separate. Issue #641 stays open.

**Earlier state (before the refinement):** P1, P2 and P3 are in production and server acceptance is approved; feature freeze. PR #682 is draft and unmerged, up to date with `main` `341b619d`; release token `2ce249fe574cc29b065482d3f76dce35b4cc4096`, all hosted checks passed. Open: the P1 ETL-window observation (26 December after 09:30 IST), the owner's consolidated PWA acceptance (indent balances accepted as recorded; see the decision below), then separately authorised merge and client publication. Package: section 9 of `IND_641_R3_P3_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md`. Issue #641 stays open.

**P3 DEPLOYED (2026-12-25, final attempt): `20261225120000` is in production and passed `pre3` 22 of 22 and `post3` 35 of 35 (`R3_VERIFY_ALL_OK`); no rollback.** Ledger 965; whole-document lossless equivalence EQUAL for daily, weekly and monthly (raw size -54.8%, -52.2%, -47.8%); old-client behaviour unchanged. Receipt: `IND_641_R3_P3_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md`. Remaining: browser-side technical checks (need the owner to sign in once in the browser pane), consolidated owner acceptance, the P1 ETL-window observation on 2026-12-26 (read-only script `scripts/ind-canonical-641/r3-p1-etl-observe.sql`), and the separate merge and client-publication decisions. Issue #641 stays open.

**P3 final correction package (2026-12-25, latest): READY FOR THE FINAL DEPLOYMENT, NOT YET AUTHORISED.** The verifier baseline defect was corrected (dynamic report metadata verified semantically in one snapshot; `freshness` proven equal to the live readiness status), the verifier self-test is 101 cases on PostgreSQL 16 and 17, and the complete `pre3` then apply then `post3` sequence was rehearsed against production inside rolled-back transactions: `pre3` 22 of 22 and `post3` 35 of 35 `R3_VERIFY_ALL_OK` with the baseline taken in an earlier transaction; production unchanged afterwards (ledger 964, `section_v1` `e6ab6b3b…`, 0 P3 functions). Exact pins, evidence, remaining acceptance sequence and owner-only checks: `IND_641_R3_P3_FINAL_DEPLOYMENT_READINESS_RECEIPT_20261225.md`. Verifier LF sha-256 `97005e00698c86f305f3c03fc0383407c6adc865ce5128ab928ad4f37b68e656`; migration and rollback unchanged.

**P3 deployment attempt (2026-12-25, later): FAILED `post3` AND ROLLED BACK; P3 is NOT in production.** `pre3` passed 22 of 22; P3 applied; `post3` ran 31 of 31 checks with 29 passing and the two baseline-equality checks failing (`UNEXPLAINED_DIFFERENCE`); P3 was rolled back alone (ledger 964, `section_v1` is the P2 image, P1 and P2 untouched). Read-only evidence with P3 absent shows the original document changes between transactions in live queue-evidence fields (`pipeline.active_queue_coverage`, `material_shortages.independent_material_evidence`), which the verifier's baseline comparison did not account for: a verifier design defect, not a demonstrated P3 incompatibility. Items 6 to 11 of the authorisation were not run. A retry needs a corrected P3D check and a new authorisation. See `IND_641_R3_P3_ATTEMPT_AND_ROLLBACK_RECEIPT_20261225.md`. The paragraph below about the verification closure and P3 readiness is superseded by this.

**Verification closure (2026-12-25):** the deployment verifier was rewritten (exact per-phase manifest, real pin ladders, exact ledger set, fail-closed, P3 coverage of pipeline and material_shortages, baseline accounting) and is proven by a 68-case self-test on PostgreSQL 16 and 17. The corrected `post2` run on production returned `R3_VERIFY_ALL_OK` with all 21 checks executed (read-only, rolled back). Verifier LF sha-256 `2f88d9cc2058893b839523a2107aa949c8124a0aa392cf1df2d98ad5bf2156cf`; hosted CI green at code head `e0466dd2`. P2 retained; the earlier failed `post2` result stays on record as a one-time accepted deviation. P3 is ready for an owner decision and is NOT applied. See `IND_641_R3_VERIFICATION_CLOSURE_RECEIPT_20261225.md`.

**P2 (`20261225110000`, on-demand canonical RM and PM requirement quantities) was deployed on 2026-12-25 under separate owner authorisation:** `IND_641_R3_P2_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md` (ledger 964 rows, latest `20261225110000`; full 873-material reconciliation with 0 mismatches; section 4.8 s against the 12 s threshold; WITHHELD without quantity or planner run for unauthorised accounts; P3 absent). One disclosed deviation (a defect in the `post2` checker, corrected and re-run to `R3_VERIFY_ALL_OK`) awaits the owner's confirmation (receipt section 4). **P1 operational acceptance remains open until the next ETL window (2026-12-26 about 05:50 to 09:20 IST) is observed.**

**P1 (`20261225100000`, content-aware readiness) was deployed to production on 2026-12-25 under separate owner authorisation and accepted:** `IND_641_R3_P1_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md` (ledger now 963 rows, latest `20261225100000`; `post1` verification `R3_VERIFY_ALL_OK`; no rollback threshold reached; monitoring items in its section 7). P2 (`20261225110000`) and P3 (`20261225120000`) remain prepared only and each needs its own authorisation. The paragraph below describes the whole package as prepared.

P1 (content-aware readiness), P2 (on-demand canonical requirement quantities) and P3 (lossless payload compaction) are implemented as three ordered migrations `20261225100000`, `20261225110000`, `20261225120000` with rollbacks and PostgreSQL 16 and 17 acceptance, and dry-run against production in rolled-back transactions only. **Nothing is applied.** Read `IND_641_R3_SERVER_DEPLOYMENT_RECEIPT_20261225.md` (pins, measurements, deployment order, rollback thresholds, decisions). **Revision 2 (owner review closure, same day):** P3 compaction is now negotiated by the request header `X-Report-Encoding: defaults-v1` (callers without it, including cached PWA clients and existing Electron installations, receive the original representation byte for byte), so the server package is backward compatible and is deployed and verified BEFORE the integrated owner acceptance and BEFORE any client publication; the workload, detection and full-population reconciliation evidence and the fail-closed verification script are in the receipt (sections 0 and 7). Another owner PWA acceptance is not requested until the server changes have been reviewed, deployed under separate authorisation and verified.

### Owner decision (25 December 2026) and separate follow-up: procurement-record integrity

**Decision:** the procurement quantities are accepted as recorded by the canonical planner, including outstanding approved indent balances. No indent expiry rule, alternative procurement calculation or client-side adjustment is to be introduced. The infographic wording, the interim material-position qualification and the concise PDF treatment are accepted in principle. Feature freeze continues. The owner now performs the consolidated PWA acceptance on release token `2ce249fe574cc29b065482d3f76dce35b4cc4096`; merge and publication await those results and a separate authorisation. The owner has scheduled the P1 ETL verification separately (26 December, 09:40 IST) and will provide its result.

**Follow-up, outside this package (no record changed; figures as read on 25 December, December 2026 plan):** confirm whether older open indent balances are still live, and refresh the outdated purchase-order snapshot.
- 185 materials have a recorded queue deficit; 161 show nothing further to procure: 49 with no requirement left after stock, 94 covered by balances approved on or after 1 September 2026, 18 also relying on older balances.
- The 18, raw materials (13): Thamara Alli (D), Champa Pachari, Thina, Ragi, Njavara Nellu, Aval, Irumbu Podi, Malaru, Muthira, Rasa Karpooram, Meera (D), Malli, Paruthi Kuru (D). Packing materials (5): Printed Cover Roll - Meninokki, Mailanchi Podi - Dangler, 450 ML PET Bottle Ribbed Amber, 450 ML PET Bottle Ribbed Natural, 100 ML PET Bottle Natural. Irumbu Podi and Rasa Karpooram rest wholly on a February 2026 balance.
- Wider findings: all 73 indents are `approved`, none closed or cancelled, no age limit; of 1,047 open RM and PM indent lines, 146 were approved before April 2026 and 733 have no receipt allocated. The purchase-order snapshot was last loaded on 4 November 2025, so actual ordering cannot be verified.
- Elakka: 1,147.03 Kg open on indents 84 (27 Oct 2025, 48.82), 118 (17 Feb 2026, 250), 156 (13 Jun, 312), 191 (17 Sep, 536.21); indent 191 alone exceeds the 107.8 Kg requirement.
- Detail: section 9.4 of `IND_641_R3_P3_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md`.

## 1. State in one table

| Area | State | Evidence |
|---|---|---|
| Server: canonical IND stock and consumption (`20261223120000`) | DEPLOYED, accepted | `IND_CANONICAL_PRODUCTION_ACCEPTANCE_RECEIPT_20261223.md` |
| Server: recurring acquisition, current-FY-only, FY recovery driver (`20261223183000`, `190000`, `193000`) | DEPLOYED, accepted; recovery cron finished and unscheduled | same receipt, section 11 |
| Server: final planning correction (`20261224100000`) | **DEPLOYED and ACCEPTED 2026-12-24** | `IND_FINAL_SERVER_PRODUCTION_ACCEPTANCE_RECEIPT_20261224.md` |
| Tally agent on PN41 (`v5.14-ind641` plus blank-zero parser) | Installed by the owner on PN41, running; **formal acceptance of the changeset files pending** (see remaining-work package) | receipt section 5 and 11 |
| EI client (public/shared) | **Option A chosen 2026-12-24.** Built on draft PR #681 and integrated on current `main` in draft PR #682 (branch `claude/ind-ei-integration-641`, preview https://deploy-preview-682--sasv-utilities-hub.netlify.app/utilities-hub/, exact-head CI green): provisional-priority basis, on-request "Records to complete", FY-close card, retired-name and evidence-conflict groups. **Awaiting owner acceptance on a deploy preview. Not merged, not published.** | `IND_641_CLIENT_ACCEPTANCE_PACKAGE_20261224.md` |
| Historical consumption FY 2025-26 | Not acquired (company `SASV 2025-2026` not confirmed reachable) | receipt `20261224` section 7 |
| Carbon Paper (item 2811) | Unresolved UOM review, no factor assumed | same |
| **Pipeline defect found at owner acceptance of #682: FIXED IN PRODUCTION** | Server alias collision (42702) from `20261222190036`. Migration `20261224150000` applied 2026-12-24 (blob `2f16bad4`), ledger row added, daily/weekly/monthly/WIP/diagnostics verified as the owner probe identity. Client unchanged. Awaiting owner acceptance of the #682 preview. | `IND_641_PIPELINE_DEFECT_RECEIPT_20261224.md`, `IND_641_PIPELINE_FIX_DEPLOYMENT_RECEIPT_20261224.md` |
| **Owner acceptance refinements A–D (25 Dec 2026)** | Client work on PR #682 (token `20261225-pr30`): priority matrix, readiness wording and Check again, Records to complete dialog. Server proposals P1–P3 are **awaiting owner approval; nothing applied to production**. See `IND_641_R3_REFINEMENT_PACKAGE_20261225.md` and `IND_641_R3_SERVER_PROPOSALS_20261225.md`. |
| Netlify | Config is `public/netlify.toml` (static, no build). Production branch assumed `main`; any merge to `main` publishes. Preview URL form `deploy-preview-<PR>--sasv-utilities-hub.netlify.app` | acceptance package section 5 |
| Merge of #677 / #675 / `zen-cori` | **Not done.** One integration lineage (#682) will be merged after owner acceptance; Tally changesets are excluded from it and stay on #677 | `IND_641_MERGE_READINESS_RECEIPT_20261224.md` |

## 2. Which document to use for what

| Need | Document |
|---|---|
| Current status | this page |
| Approved design and implementation specification | `IND_641_MANAGEMENT_DESIGN_PLAN_20261225.md` |
| What is left to do | `IND_641_REMAINING_WORK_PACKAGE_20261224.md` |
| Merge order, pins, classification, ledger reconciliation | `IND_641_MERGE_READINESS_RECEIPT_20261224.md` |
| Deployment runbook and rollback (kept for reference; already executed) | `IND_FINAL_SERVER_DEPLOYMENT_SAFETY_RECEIPT_20261224.md` (runbook v3) |
| Historical evidence only | `IND_CANONICAL_CUTOVER_PACKAGE_20261223.md`, `IND_CANONICAL_PRODUCTION_ACCEPTANCE_RECEIPT_20261223.md`, `IND_FINAL_SERVER_CORRECTION_PACKAGE_20261224.md`, `..._CORRECTION_RECEIPT_...`, `..._DEPLOYMENT_ATTEMPT_RECEIPT_...` (first attempt, rolled back), `..._PERFORMANCE_CORRECTION_RECEIPT_...` |

The deployment procedures in the historical documents (apply, rollback, probe) were **executed once and are closed**. They must not be re-run: the migration is recorded in the ledger and its pre-image guard refuses a second application.

## 3. What is and is not deployed

- **Production database:** everything in the IND server stream is applied (ledger through `20261224150000`), plus R3 parts P1 `20261225100000`, P2 `20261225110000` and P3 `20261225120000`.
- **Repository `main`:** does **not** yet contain any IND migration or script. The files exist only on the PR #677 branch (and the EI server files on #675 / `zen-cori`).
  Merging is a paperwork step for the server files: it must never cause an application.
- **Client:** `public/shared` changes (22 files) live on the #675 lineage. They are an EI client stream that has not been accepted by the owner. They are not part of the IND server acceptance.
- **Agent:** the changeset files under `tools/tally-agent-canonical/changesets/` are inert in the repository (packaging excludes `tools/`; installation is a manual, hash-checked, agent-stopped procedure on PN41).

## 4. Diagnostics code naming (cosmetic)

`exception_diagnostics_v1` emits the group code `IND_IND_DEMAND_SOURCE_REVIEW` (prefix `IND_` added to a gate that already begins with `IND_`). The same code is asserted by two acceptance suites and already existed in production before this correction; no client file references it.
**Decision: leave as is.** A later correction, only if the owner wants it, is a forward migration that emits `IND_DEMAND_SOURCE_REVIEW`, changes the two acceptance assertions in the same commit, and is released together with the client that reads codes. The accepted production implementation is not to be edited for this alone.
