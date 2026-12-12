# Supply Batch Plan — client chronology integration

Client-only change that consumes the server contract installed by migration `20261211155701_supply_batch_plan_wip_chronology` (server PR #601, activation receipt in [PRODUCTION_ACTIVATION_20261211.md](PRODUCTION_ACTIVATION_20261211.md)). No migration, RPC, table or unrelated module is touched. The migration was not rerun.

## Principle

Current WIP is an operational fact, not a planning conflict. The only conflict is the server's `chronology_status = CONFLICT` (qualified work started before the BMR was mapped). The client never compares commencement and mapping dates: it validates the server contract, maps statuses to wording, tallies counts and gates application.

## What changed

| Area | Change |
|---|---|
| `public/shared/js/supply-batch-plan-chronology.js` (new) | Pure presenter: contract validation, status wording, evidence text, summary, apply gate, server-error text. No Supabase, no date ordering. |
| `js/supply-batch-plan.js` | Batches read uses the explicit chronology projection from `v_batch_plan_batches_status`; table gains a Chronology column, in-progress and size-mismatch pills, a chronology filter and a status banner; Review & Apply replaces "No WIP Conflicts" (`is_wip === true`) with a server-chronology check; the obsolete `mismatch_text` replaced by `size_mismatch_label`; applying re-reads chronology fresh and blocks on conflict, review or unavailable; real server errors are shown. |
| `supply-batch-plan.html`, `sasv-supply-batch-plan.css` | Column, filter, banner, renamed check, scoped chips. Existing tokens and layout reused. |
| Cache | Script, stylesheet and new module use a new `?v=20261212-chronology` URL (repository precedent). The service worker is not modified: it is cache-first for static assets and the old unversioned URLs are simply no longer requested; the page HTML is already network-first. |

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

The cloud session's network blocks `*.supabase.co`, and no planner credential is available. Therefore **the authenticated PWA preview run, the PostgREST HTTP exposure check and end-to-end API latency are owner-side steps**. They are scripted, read-only and listed below; the contract exposure itself was confirmed in the catalog.

## Owner acceptance checklist (on the Netlify deploy preview)

1. Hard-refresh the installed PWA; confirm the page loads `supply-batch-plan.js?v=20261212-chronology`.
2. Run `SBP_ACCESS_TOKEN=<your session token> node scripts/supply-batch-plan-live-verify.mjs 33 34`: HTTP 200 for both, counts as in the table above (or explain operational changes), `contractAvailable: true`, one row per batch; record the latency line.
3. November (33): Batches tab shows no "Work began before mapping"; two evidence-review rows; 23 In progress rows read "Mapped before work began".
4. December (34): five conflict rows with mapping date, work date, activity and log id; one same-day review; banner and Review tab say the plan stays applied; Apply remains disabled.
5. Both plans still show Applied and are read-only.
6. On a draft with a conflict or review row: Apply disabled and explains why; on a clean draft Apply enables and a server rejection shows its actual message. Do not apply a production draft only to test.
7. Mapping (Pick BN, Map by BN, Map Single BN Rows) and the size-mismatch pill behave as before.
8. Check at desktop, tablet and phone widths.

Merge only after acceptance; production verification follows as separately authorised. Observation, not caused by this change: at 390 px the page already scrolls horizontally (847 px) from the workflow tab strip and plan header on main; the table itself scrolls inside its container.
