# Executive Intelligence client — owner-approved design baseline (R2–R5)

Initial client PR #541 was stacked on server PR #540; subsequent R5 PRs #542, #543 and #544 are merged. Module key, route and permission target `executive-mis-dashboard` are unchanged. The only launcher change is one narrow exception in `public/shared/js/module-registry.js` (sales-only entry). The final R5 cosmetic delta contains no migration, registry data, grant, service-worker or Electron version change.

- `R5_PRODUCTION_UX_RECEIPT_20261126.md`: R5 production UX harmonisation receipt (HOME parity, freshness, canonical controls, strips, before/after evidence, guard decision, acceptance checklist).
- `r5-before/`, `r5-after/`: synthetic before/after renders (390 and 1280, every lens and sales sub-view).
- `LIVE_INTEGRATION_RECEIPT_20261126.md`: consolidated receipt for the live-contract integration (commit identity, tests, screenshots, owner acceptance checklist).
- `R3_PARITY_MATRIX.md`: Sales Viewer functional parity against the installed contracts, gaps and the sales-only entry.
- `R3_R4_CLIENT_RECEIPT.md`: earlier R3/R4 package receipt (against the then-uninstalled review candidates; superseded where it conflicts with the live receipt).
- `screenshots/`: synthetic-fixture renders from `scripts/mis-g7-reporting/capture-ei-screenshots.mjs` at 320/375/390/430/520/768/1280/1440 (not production, not acceptance).

Architecture: `public/shared/js/executive-intelligence-model.js` is a pure, DOM-free model (analysis, labels, hierarchy cascade, export scope, refresh/facility view-models, CSV, pivot, error classes); `executive-mis-dashboard.js` renders lenses with per-slot latest-wins request guards. The server objects the page may touch are pinned by a static test.

## Owner design approval — 26 November 2026

Owner explicitly approved the module design following production inspection and final cosmetic corrections (conversation: “Now i approve the module design.”). Approved visual/interaction baseline: main 0a602ff8dc1cb0acb1fd439d92e56fe9feaf77a4, merged PR #544; preceding R5 PRs #542 and #543. Scope includes HOME parity, dashboard presentation, compact summaries and record cards, detail dialogs, infinite scrolling, Finance three-row signed currency summary and historical line charts. Visual-design gate CLOSED. No further redesign required unless specific operational defect or new approved requirement arises.

Evidence: final #544 EI reporting/C1, WP10 and PEC workflows all successful (runs 45859253875, 45859253980, 45859253947). Prior #543 complete reporting suite 183/183, no skips. Synthetic browser tests are not authenticated production acceptance. Owner design approval is not blanket approval of data accuracy, permissions, release or destructive retirement.

Remaining execution: verify hosted build/cache and authenticated executive/sales-only/denied role boundaries, reporting/data integrity and operational interactions; reconcile remaining formal G7 gates (last recorded 7/11), then controlled Electron release. Audit Sales Viewer exclusive vs shared dependencies and permission compatibility; retire obsolete client and database elements only following replacement acceptance and explicit reviewed destructive scope. No blanket DROP CASCADE or raw/normalized shared sales removal. Preserve shared ETL, aliases, dimensions, monthly/daily evidence and job 17. G8/PWL remain parked. Continue in bulk packages; ChatGPT owns server/guards/merge, Claude only if necessary for substantial client work. Progress reported in each substantive continuation. Indicative A 100%, B 100%, C 95% (design approved; operational acceptance and release open), D 0%; overall 73.75% before remaining gate evidence.

## R6 live authorization and merged client — 27 November 2026

Owner overrode legacy permission continuity: no copying, relabeling, repurposing or assignment of Sales Viewer permissions. Independent authorization correction registered LIVE as `20261127044401_ei_r6_independent_authorization` (PG17.4), exact reviewed SQL blob `0a6e74b00761eae042430bcfc479a7a932a6d829`. Rehearsal completed in rollback transaction, installed once, do not replay. Post-install legacy permission references across functions/views/policies 0/0/0; assignment fingerprint unchanged `a7b39bff5059367e918d9937a8f10e90`. Actual JWT role simulation legacy-only false/false, sales and executive summary 0 rows; executive true/true, both summaries one row. No user assignment changes. PR #545 merged at 2f0f8ea8138e4c83a1c030309df9d0d03009cb19; tested head 608cdd743c0adfe6e56234bd742031e546081c2f, EI 186/186, WP10, PEC, Windows candidate all pass. The prior R3 launcher exception is removed; sales-only legacy access is no longer accepted. All earlier contradictory wording is historical. PWA hosting and supported Electron client acceptance remain open. No obsolete database objects dropped. Eight-object DROP RESTRICT candidate requires final acceptance and exact-scope approval. Five shared v_sdv views and cron17 retain unchanged. G7 formal 7/11 remains independent; G8/PWL parked.

## R7 owner direction — 27 November 2026
Visual parity gate REOPENED, functional layout approval retained. Stable publication held pending R7. Claude owns consolidated client parity, validation, merge, exact-main candidate and guarded stable publication under owner instruction. See [R7 assignment](R7_CLAUDE_DESIGN_PARITY_RELEASE_ASSIGNMENT.md). Earlier candidate builds superseded. R6 database retirement remains separate and blocked on updated client acceptance. No permission changes.

## R7 outcome — 27 November 2026
Design-language parity merged (PR #546, main `6babbdd9`) and stable **v6.6.0** published from that exact commit (build run 45993005118, publish run 45993646580): see [R7 receipt](R7_DESIGN_PARITY_RECEIPT_20261127.md). Owner production visual acceptance, hosted PWA check and supported-client update acceptance remain open; R6 database retirement remains separate.

## R8 owner-guided local refinement — 27 November 2026
Owner rejects current overall visual presentation; reopen visual acceptance, preserve v6.6.0 and functional/server baseline. Stock & Purchase Explorer is primary reference. PR #548 remains open/unmerged; Claude Code works locally in isolated R8 worktree with owner-guided browser preview, no intermediate pushes or deployments. See [R8 local handover](R8_LOCAL_REFINEMENT_HANDOVER_20261127.md). ChatGPT must not compete with local edits. R6 retirement parked until final acceptance and supported-client compatibility.

## Debtor KYC server integration — 28 November 2026

Production migration `20261128084946_ei_r8_debtor_kyc_canonical` was registered and verified on PostgreSQL 17.4. Existing v6.6.1 Finance calls reconcile on the 28 November snapshot. Verified live receivables were ₹22,553,369.10 across 4,502 bills and 1,286 parties. Management Alerts now includes the outstanding debtor KYC finding alongside the six existing alerts. The [production receipt](debtor-kyc/SERVER_PRODUCTION_RECEIPT_20261128.md) records registration, reconciliation, permissions and tests. The [consolidated client assignment](debtor-kyc/CODEX_CLIENT_IMPLEMENTATION_ASSIGNMENT_20261128.md) is the handoff for the Finance KYC panel and the remaining R8 visual work. R8 visual acceptance is 3/10. Stable Electron is v6.6.1.
- `SALES_PERFORMANCE_DESIGN_PLAN_20261129.md` and `sales-performance-r8/`: Sales Performance design and implementation plan (planning only; before/after renders, fixture-only mockups, server requirement matrix, phased plan, owner decisions).
- `PRODUCTION_ALERTS_CLIENT_IMPLEMENTATION_RECEIPT_20261208.md` and `r8-production-alerts-evidence/`: R8 Production Performance (five modes, `ei_production_performance`) and Management Alerts (`ei_management_alerts`) client implementation, tests and responsive evidence.
- `SALES_PERFORMANCE_R8_IMPLEMENTATION_20261129.md`: Sales Performance phases 1-3 implementation receipt (six views, navigation, History line chart, Territory, Data Health; verification and blockers).

## R8 Materials Inventory and Finished Goods refinement — 8 December 2026
Owner-led local refinement of all six modes after PR #579: `MATERIALS_FG_R8_REFINEMENT_RECEIPT.md` (delivery, tests, governance, evidence) and `MATERIALS_FG_R8_REFINEMENT_ACCEPTANCE_LOG.md` (per-mode acceptance record).

## Production Performance and Management Alerts — current continuation (8 December 2026)
Materials and Finished Goods production PWA accepted and locked after PR #580. Read [current server continuation handover](PRODUCTION_ALERTS_SERVER_HANDOVER_20261208.md) and [live audit/deferred work](PRODUCTION_ALERTS_SERVER_AUDIT_20261208.md). November plan applied retrospectively; December draft unchanged. Supply Batch Plan chronology correction deferred until EI completion by owner direction. No EI server implementation yet; continue remaining source investigation and consolidated verified server package before Claude client work.

## Standalone Debtor KYC Workbench — 12 December 2026

See [workbench delivery](debtor-kyc/WORKBENCH_DELIVERY_20261212.md) and the [implementation brief](debtor-kyc/WORKBENCH_IMPLEMENTATION_20261212.md).

## Periodic Management Reporting client (2026-12-15)
See `PERIODIC_REPORTING_CLIENT_RECEIPT_20261215.md` (client delivery, acceptance steps), `PERIODIC_REPORTING_CLAUDE.md` / `PERIODIC_REPORTING_SERVER_EXECUTION.md` (server contract) — integrated into Executive Intelligence as a drawer + workspace overlay; no separate module registration.

## Periodic Reporting — mandatory server readiness correction (18 December 2026)
Current continuation: [stage-aware material readiness server handover](PERIODIC_REPORTING_READINESS_SERVER_HANDOVER_20261218.md). The first three reports are PWA-accepted (#632); bank and interim queue-coverage server #636 is deployed and merged. **Owner has not sent prior Claude assignments; client implementation is on hold until independent full-pipeline, stage-aware material readiness is established and verified.** Do not conflate planning flags with physical stoppage or hide coverage gaps. Afterwards issue one consolidated client assignment for all four reports. The earlier drawer+workspace description is historical (Periodic Reporting is now the eighth EI lens). No Electron release; preserve bank Finance approval safeguards and post-trial SP856 BOM action.

Periodic Reporting, current state (29 December 2026): reliability, wording and export refinement completed and published; see [the closure record](PERIODIC_REPORTING_RELIABILITY_20261229.md).
