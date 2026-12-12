# Supply Batch Plan — authenticated Electron acceptance, 12 December 2026

Client commit under test: `5c5ff24d70d6fbd71b755fecba0f98a50264b3d1` (PR #602, branch `claude/elegant-lovelace-rv2ago`). Server PR #601 merged; migration not rerun.

## Method

- Checked out into a separate worktree; no other local work touched. Electron 45.6.1 started with `npm start`.
- Planner signed in by the owner in the Electron window. The access token was read inside the renderer from the app's own session and used for the HTTP checks there; it was never printed, logged or written to a file.
- Checks were read-only: `GET v_batch_plan_batches_status` with the exact client projection (`CHRONOLOGY_SELECT_COLUMNS`), seven runs per header. No writes, no RPCs, no plan action was clicked.
- The UI was driven only by navigation, tab selection and filters.

## HTTP contract and latency (authenticated, from the Electron renderer)

| Header | HTTP | Contract | Rows / unique | Valid | Conflict | Review | No evidence | WIP | Size mismatch |
|---|---|---|---|---|---|---|---|---|---|
| 33 November | 200 | available | 81 / 81 | 42 | **0** | **2** | 37 | **23** (23 valid) | 0 |
| 34 December | 200 | available | 98 / 98 | 10 | **5** | **1** | 82 | 16 (10 valid, 5 conflict, 1 review) | 0 |

| Header | min | p50 | p95 | max (ms, 7 runs, end-to-end including network and JSON parse) |
|---|---|---|---|---|
| 33 | 106 | 120 | 260 | 260 |
| 34 | 100 | 105 | 156 | 156 |

Counts equal the activation baseline and the earlier live catalog re-read exactly; no operational drift.

## Electron UI

| Check | Result |
|---|---|
| #33 applied, Apply Plan disabled | Pass |
| #33 Batches: 81 rows, no "Work began before mapping", 2 "Evidence review needed" (same-day: logs #22929, #22927), 23 in progress, all 23 "Mapped before work began" | Pass |
| #33 Review & Apply: "2 batches need evidence review… plan stays applied" (informational) | Pass |
| #34 applied, Apply Plan disabled | Pass |
| #34 Batches: 98 rows, 5 conflict rows with mapping date, work date, activity and log id (e.g. #196, mapped 9 Dec, RM dispensation 8 Dec, log #24115), 1 review, 10 valid | Pass |
| #34 Review & Apply: "5 batches began before mapping; 1 batch needs evidence review… stays applied" | Pass |
| Size Consistency, Mapping Complete, Overrides, Unique Active Plan checks | Pass (green) |
| Plan state | Both remain `applied`; nothing written |

Screenshots (Electron window): [hdr33-review-electron](evidence/hdr33-review-electron.png), [hdr33-review-rows-electron](evidence/hdr33-review-rows-electron.png), [hdr34-batches-electron](evidence/hdr34-batches-electron.png), [hdr34-conflicts-electron](evidence/hdr34-conflicts-electron.png), [hdr34-review-electron](evidence/hdr34-review-electron.png).

## Owner-approved follow-up: wording corrections (applied plans)

Both nits were corrected after owner acceptance (client-only; no gating change):

| Where | Applied / archived plan | Draft / submitted |
|---|---|---|
| Review & Apply intro (`#healthChecksIntro`) | "Historical exceptions are recorded for information and do not affect this plan's existing applied status." | unchanged: "Resolve the failing health checks before submitting" |
| Conflict row reason (`classifyRow(row, headerStatus)`) | "...This is a historical exception and does not change the plan's applied status." | unchanged: "...Re-check the mapping before the plan is applied." |

Verified live in Electron on #34 (intro and all five conflict rows): [hdr34-conflicts-historical-wording-electron](evidence/hdr34-conflicts-historical-wording-electron.png). Three tests added (34 -> 37 in `supply-batch-plan-chronology.test.mjs`).

## Row menus and lifecycle controls: audit (read-only, nothing mutated)

| Control | Client rule | Server safeguard (catalog read) |
|---|---|---|
| Apply Plan | Disabled for applied/archived; apply re-reads chronology and refuses on conflict/review/unavailable | `trg_bph_validate_application` (`batch_plan_apply_guard`): validates on apply, requires READ COMMITTED |
| Reopen for Editing / Submit | Hidden for applied; `setHeaderStatus` refuses any change from applied except to archived | Guard raises "Applied batch plan header is read-only (archive only)" for any other status change or header field change |
| Archive Plan | Offered for any non-archived plan, with confirmation; by design the only exit from applied | Guard allows applied -> archived only |
| Delete / Rename | Delete only for draft; rename only draft/submitted | Guard rejects delete of applied/archived headers |
| Row menu, unmapped rows | Pick BN / Map by BN / Create BN; size edit only on UNMAPPED rows when not applied | `trg_bpb_edit_guard`, `trg_bpl_editable_header`, `trg_active_bmr_batch_plan` |
| Row menu, mapped/WIP rows | "View BMR" (navigation); "Administrative Correction..." only with `_canAdminCorrect`, disabled for WIP | `trg_bpb_edit_guard` limits administrative correction to the BMR mapping only; governed workflow |
| Access | Authenticated planners | RLS `authenticated` CRUD plus external-reviewer quarantine policy and DML-reject triggers; `anon` has no grants |

Conclusion: no client or server gap found. Observation (pre-existing, not a defect of this change): table RLS itself is generic authenticated CRUD, so enforcement of lifecycle rules rests on the triggers above, which are in place.

## Not exercised

- Map Single BN Rows was **not tested against live production**: no suitable unmapped draft exists and no operational test records were created. It remains covered by the mocked-browser suite and `ui-mod-4e-sbp-verify`.
- The Electron window was ~1110 px wide, so screenshots show the top of each panel; full-width layouts remain in the mocked-browser screenshots.

## Verdict

Owner accepted on 12 December 2026. Wording corrections applied.
