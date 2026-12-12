# Supply Batch Plan — client chronology integration

Client-only change that consumes the server contract installed by migration `20261211155701_supply_batch_plan_wip_chronology` (server PR #601, activation receipt in [PRODUCTION_ACTIVATION_20261211.md](PRODUCTION_ACTIVATION_20261211.md)). No migration, RPC, table or unrelated module is touched. The migration was not rerun.

## Delivery surface

Supply Batch Plan is registered **only for Electron** in the live module registry (`v_app_module_registry`: `module_key = supply-batch-plan`, `client_key = electron`, `route_path = supply-batch-plan.html`, checked read-only 12 December 2026). It is not registered for the PWA, so acceptance is Electron acceptance (`npm start`), not PWA acceptance. This change does not alter registration, permissions or packaging.

## Principle

Current WIP is an operational fact, not a planning conflict. The only conflict is the server's `chronology_status = CONFLICT` (qualified work started before the BMR was mapped). The client never compares commencement and mapping dates: it validates the server contract, maps statuses to wording, tallies counts and gates application.

## What changed

| Area | Change |
|---|---|
| `public/shared/js/supply-batch-plan-chronology.js` (new) | Pure presenter: contract validation, status wording, evidence text, summary, apply gate, server-error text. No Supabase, no date ordering. |
| `js/supply-batch-plan.js` | Batches read uses the explicit chronology projection from `v_batch_plan_batches_status`; table gains a Chronology column, in-progress and size-mismatch pills, a chronology filter and a status banner; Review & Apply replaces "No WIP Conflicts" (`is_wip === true`) with a server-chronology check; the obsolete `mismatch_text` replaced by `size_mismatch_label`; applying re-reads chronology fresh and blocks on conflict, review or unavailable; real server errors are shown. |
| `supply-batch-plan.html`, `sasv-supply-batch-plan.css` | Column, filter, banner, renamed check, scoped chips. Existing tokens and layout reused. |
| Asset versioning | Script, stylesheet and new module use a `?v=20261212-chronology` URL (repository precedent). The service worker is not modified. Because the module is Electron-only, the PWA cache behaviour is a defensive measure and is covered by the offline service-worker test, not by an acceptance step. |

## Wording (server status → user-facing)

| Server status | Badge | Notes |
|---|---|---|
| `VALID` | Mapped before work began | Normal WIP shows an additional "In progress" pill |
| `CONFLICT` | Work began before mapping | Evidence: mapping date, work date, activity, log id |
| `REVIEW_SAME_DAY` / `REVIEW_MISSING_MAPPING` / `REVIEW_MISSING_COMMENCEMENT` / `REVIEW_IDENTITY` | Evidence review needed | Four distinct plain-language reasons |
| `NO_COMMENCEMENT_EVIDENCE` | No work recorded yet | Never treated as a defect |
| `UNMAPPED` | Not mapped | Mapping completeness remains its own check |
| missing / unknown / inconsistent / query failure | Check unavailable | Apply blocked; never reported as "no conflicts" |

`size_mismatch_label` drives the independent size pill and the Size Consistency check. `is_wip` and `map_status` stay operational indicators ("In progress", Mapped/Unmapped, the existing "Cannot unlink WIP" rule).

## Behaviour

- Draft/submitted: conflict or review blocks Apply (check fails, button disabled, `setHeaderStatus("applied")` re-reads and refuses before writing). No-evidence rows and valid later WIP never block. The database remains the final authority; its error text is shown verbatim (concurrency and overlap codes get short wording).
- Applied/archived: exceptions are informational ("this plan stays applied and needs no reapplication"), the check is a warning, Apply stays disabled and nothing writes.
- Fail-safe: unknown status, null/missing fields, flags that disagree with the status, duplicate rows per batch, or a failed chronology query make validation unavailable. If only the new columns fail, the table falls back to the pre-chronology projection so planners can still work, with the banner and check showing unavailable.
- Existing validations retained: mapping completeness, residual threshold, size consistency, pending overrides, one active plan per month.

## Verification

| Evidence | Result |
|---|---|
| `node --test scripts/supply-batch-plan-chronology.test.mjs` | 34/34 (contract, wording, gate, fail-safe, baseline replays for headers 33 and 34, source guards, PWA freshness) |
| `node scripts/supply-batch-plan-chronology-browser.mjs --shots docs/supply-batch-plan/evidence` | 42/42 against the real page and CSS with a mocked Supabase client; screenshots in [evidence/](evidence/) at 1366, 820 and 390 px |
| Existing suites | `pec-pwa-cache-freshness`, `fg-bit-ux-1/sw-freshness`, `wp10-client-release-contract`, `pec-protected-path-guard` 38/38; `bmr-lifecycle-client-smoke`, `bmr-admin-correction-contract-smoke`, `ui-mod-4e-sbp-verify`, `production-route-helpers-smoke`, `ui-mod-4d-so-verify` pass |
| Pre-existing failures (identical on unchanged main) | `supply-batch-size-rpc-cutover-smoke` (PRM inventory 54), `ui-mod-4b1-forecast-verify`, `production-route-workload-summary-polish-smoke` |

### Live re-read, 12 December 2026 (read-only, project `qhmoqtxpeasamtlxaoak`)

The view exposes all eight new columns plus `size_mismatch_label`; `anon` has no SELECT, `authenticated` does. Counts equal the activation baseline exactly, so there is no drift to explain:

| Header | Status | Rows / unique | Valid | Conflict | Review | No evidence | Current WIP | Size mismatch |
|---|---|---|---|---|---|---|---|---|
| 33 November | applied | 81 / 81 | 42 | 0 | 2 | 37 | 23 (all valid) | 0 |
| 34 December | applied | 98 / 98 | 10 | 5 | 1 | 82 | 16 (10 valid, 5 conflict, 1 review) | 0 |

Database execution of the exact client projection for header 34 was 26 ms (first run, includes 98 evidence lookups). This is database time only.

### Not executable from the build environment

The cloud session's network blocks `*.supabase.co`, Electron is not installed there, and no planner credential is available. Therefore **authenticated Electron acceptance, the PostgREST HTTP exposure check and end-to-end API latency are owner-side steps**. They are scripted, read-only and listed below; the contract exposure itself was confirmed in the catalog.

### Update, 12 December 2026: authenticated Electron acceptance completed

The steps above were run on the owner's machine against the live project; see [ELECTRON_ACCEPTANCE_20261212.md](ELECTRON_ACCEPTANCE_20261212.md). Headers 33 and 34 match the baseline, HTTP 200 with p50 120 ms / 105 ms, both plans applied and read-only. Owner acceptance is still pending.

## Owner acceptance checklist (local Electron, `npm start`)

1. Sign in as a planner and open Supply Batch Plan (it appears under Planning Workspace).
2. In a terminal: `SBP_ACCESS_TOKEN=<your session token> node scripts/supply-batch-plan-live-verify.mjs 33 34`. Expect HTTP 200, `contractAvailable: true`, one row per batch, counts as in the table above (explain any operational change); note the latency line.
3. Header 33 (November): no "Work began before mapping"; two evidence-review rows; the 23 in-progress rows read "Mapped before work began".
4. Header 34 (December): five conflict rows showing mapping date, work date, activity and log id; one same-day review; the banner says the plan stays applied.
5. Both plans show Applied, Apply is disabled and nothing is editable. Do not apply or edit any production plan to test.
6. Pick BN / Map Single BN Rows still work on an unmapped draft row (only if one exists).

Merge only after Electron acceptance; production verification follows as separately authorised. Observation, not caused by this change: at 390 px the page already scrolls horizontally (847 px) from the workflow tab strip and plan header on main; the table itself scrolls inside its container.
