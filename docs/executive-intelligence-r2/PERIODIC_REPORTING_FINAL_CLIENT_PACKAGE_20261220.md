# Final client completion package — issue #641 — 20 Dec 2026

Continue existing open PR #659, branch claude/zealous-johnson-z0vbqk, recorded head 633432ab9fe4be5f7a98f089e7414ffd9d620f8a, base main 20466937b6426401dbbe3a81b3bcddbdfa6f04ac. Fetch latest main and verify actual head before work. Preserve completed implementation; no rebuild. Read FINAL_HANDOFF and FINAL_OPERATIONAL 20261220 receipts in this directory and C1_FINAL_CLIENT receipt on PR. Server regression PG16.15/17.12 and signed HTTP passed; production reconciliation passed; no new server work or manual repetition. Preview https://deploy-preview-659--sasv-utilities-hub.netlify.app token 20261220-pr21.

## Exact scope
Existing PR changed paths (allow only necessary client corrections within these exact paths; workflow and documentation changes only if necessary, not to weaken checks):
- .github/workflows/ei-periodic-client.yml
- docs/executive-intelligence-r2/PERIODIC_REPORTING_C1_FINAL_CLIENT_20261220.md
- public/shared/executive-mis-dashboard.html
- public/shared/js/executive-mis-dashboard.js
- public/shared/js/periodic-reporting-annex.js
- public/shared/js/periodic-reporting-api.js
- public/shared/js/periodic-reporting-brief.js
- public/shared/js/periodic-reporting-detail.js
- public/shared/js/periodic-reporting-evidence.js
- public/shared/js/periodic-reporting-export.js
- public/shared/js/periodic-reporting-model.js
- public/shared/js/periodic-reporting-report.js
- public/shared/js/periodic-reporting-statement.js
- public/shared/js/periodic-reporting-story.js
- public/shared/js/periodic-reporting-view.js
- public/shared/js/periodic-reporting.js
- public/shared/js/production-execution-queue.js
- public/shared/periodic-reporting/sasv-periodic-reporting.css
- scripts/mis-g7-reporting/debtor-kyc-overview.test.mjs
- scripts/periodic-reporting/client/final-c1-browser.test.mjs
- scripts/periodic-reporting/client/final-c1.test.mjs
- scripts/periodic-reporting/client/fixtures.mjs
- scripts/periodic-reporting/client/harness.mjs
- scripts/periodic-reporting/client/integration.test.mjs
- scripts/periodic-reporting/client/peq-pwa.test.mjs
- scripts/periodic-reporting/client/refinement.test.mjs
Additional documentation path: docs/executive-intelligence-r2/PERIODIC_REPORTING_FINAL_CLIENT_PACKAGE_20261220.md; existing FINAL_HANDOFF and FINAL_OPERATIONAL receipts may receive append-only evidence. All other paths off limits unless explicit owner approval. In particular public/sw.js, public/shared/js/module-registry.js, all supabase/migrations, server scripts, canonical source/costing/stock/permissions, cron, Electron, package/dependency changes and unrelated modules are off limits. Leave applied migration CRLF discrepancy untouched; no normalization, commit or restore of it. No new snapshots or legacy API removal.

## Protected approval
Reporting run 50592912679: 666/667, sole protected exact-blob failure job 156110556799. Client 186/186 run 50592912744, PEC 50592912670, PG16/17 50592912645 passed. Obtain explicit owner approval of branch-specific exact final blob manifest (path, SHA, reason, diff against current main); 23 previously retrieved blobs are not approval. Only after approval may scripts/wp10-g2-safeguards/ei-approved-delta.mjs be edited narrowly to register that exact branch and blobs. No wildcard, baseline weakening, test bypass, or approval of future changes; changed blobs require renewed approval. Do not merge red. If main advanced, reconcile without overwriting unrelated changes and revalidate final manifest.

## Contracts
Authenticated user session only, no service-role impersonation. Read RPCs ei_periodic_report_context_v1(p_kind,p_end), ei_periodic_report_section_v1(p_kind,p_end,p_section,p_limit,p_offset), ei_periodic_report_document_v1(p_kind,p_end[,p_stages]); ei_capabilities for existing authorization. Preserve issuer/export rights, refusal clears generated state, no persistence. daily/weekly/monthly omit stages; wip uses nonempty unique subset of WIP, FG_BULK, BOTTLED in canonical order. Reject malformed/conflicting data, incomplete pagination, invalid stage or review keys, missing offset/invalid observation, unknown costing basis and estimates on withheld rows. DEPARTMENTAL_MANUFACTURING_STATEMENT_V1, bank_issue_allowed false. Preserve lossless decimals and exact CSV tokens, null unknowns, products.uom_base for bulk independently of costing, PACK for bottled. Approved eligible cutoff run first else latest successful exact-cutoff draft; distinguish provisional and established. WIP standard cost estimate excluded from evidenced totals; capture_observed_at and capture_cutoff_review basis OBSERVATION_NOT_HISTORICAL_REPLAY, affected_wip_keys withheld (blank quantity/rate/value), no claim of midnight replay or unchanged membership. No grand total unless complete. November baseline 61 rows, 18 established 1007080.27, 29 provisional 1355293.38, 14 unavailable, 9 excluded negative keys, run 158, null grand total; exact decimals in operational receipt. Preserve historical flow vs current stock/pipeline/finance dates, sales reconciliation, territory reasons, report-period raw-unmapped, dated book evidence, no unsupported physical shortage/work stoppage. Preserve existing C1 status classes, compact provisional note, plan counts, exception counts and stage colors.

## Acceptance
Run exact client workflow: Node 22, poppler-utils, isolated playwright@1.62.1 Chromium; node --test --test-reporter=tap scripts/periodic-reporting/client/*.test.mjs; zero failures/skips/cancellations. Include final-c1.test.mjs, final-c1-browser.test.mjs, integration, refinement, peq-pwa and all existing suites. Exact-head GitHub CI reporting, PEC, client, PG16/17 (normal CI only), WP10/protected guard and Netlify preview all green; no manual server rerun. Verify 320/390/768 px, no overflow, fresh cache, stale cache upgrade, permissions/denied generation, malformed/conflicting inputs, valid prospective WIP, unavailable WIP-only, all seven stage selections. Screen/PDF/CSV statement parity from same document, nine columns Stage | Product | Batch No. | Status | Quantity | UOM | Rate (₹) | Value (₹) | Remarks; A4 landscape repeating headers, totals with last row, no clipped notes, exact CSV decimals, no PNG for statement. Management Daily/Weekly/Monthly screen/PDF/PNG parity from same transient document, counts, dates, totals, annexures, stage colors, plan table pagination; no duplicate or misleading wording. Inspect actual exports not merely fixture assertions.

## Signed-in performance and release
Use legitimate owner-authorized session on preview then production PWA; never extract or log credentials. Measure Daily/Weekly/Monthly representative periods, cold/warm and bounded overlapping requests (prefer two concurrent calls, stop on errors or pressure), RPC elapsed ms, end-to-end generation, payload bytes, HTTP result, date, head/token, device/network and any timeout; record individual values and ranges. Target normal <20s, retain 30s hard limit; prior real mean 20.06s/max 28.04s four calls, statement mean 1.18s/max 2.57s. Fixture timing is not production. If no authorized session, request owner assistance and leave gate pending. No speculative server fixes or timeout increase. Verify live November statement and actual exports against same response; avoid comparing changing current positions across different generations. Obtain explicit owner phone PWA acceptance on preview before requesting merge approval; after approved merge verify production fresh token, signed-in performance and actual exports, obtain final owner acceptance. No Electron. Do not merge without owner authorization. Record exact head, approved pins, CI, timings, exports, deploy token and owner acceptance in docs and issue #641. Keep #641 open; job 85 first scheduled execution and Jan 1 2027 actual December capture/costing acceptance remain due; no early/late recapture. Return one consolidated receipt with only genuine blockers. No broad redesign or repetitive audit.

## Client acceptance run — 20 Dec 2026 (stopped at owner gates)
PR #659 head verified unchanged: `633432ab9fe4be5f7a98f089e7414ffd9d620f8a`, base `20466937…`; main has since advanced by documentation only (no overlap), so no reconciliation was needed. PR branch not modified by this run.

### Executed (independently executable)
- Exact client suite re-run locally (Node 22.23.5, poppler-utils) from the exact PR head: `node --test --test-reporter=tap scripts/periodic-reporting/client/*.test.mjs` → 186 tests, 186 pass, 0 fail, 0 skipped, 0 cancelled (includes final-c1, final-c1-browser, integration, refinement, peq-pwa; 320/390/768 px browser checks). Note: the pinned playwright@1.62.1 Chromium build is not downloadable in this environment, so the pre-installed Chromium/Playwright was used; the official exact-head CI run 50592912744 (186/186) remains the authoritative result.
- Exact-head GitHub checks on 633432a: client, integrated-pec, PG16, PG17, Netlify header/redirect rules success; **reporting failed**, solely the protected-file exact-blob guard (`scripts/mis-g7-reporting/executive-intelligence-live.test.mjs`, "only the Executive Intelligence client, its tests and its docs may change"), job 156110556799.

### Gate 1 — owner approval of protected pins (NOT granted; nothing registered)
Approval is requested for branch `claude/zealous-johnson-z0vbqk` and exactly these 15 blobs (current-main diff sizes shown); no wildcard, no future changes, no baseline weakening. `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` is untouched until the owner replies with explicit approval.

| Path | Blob SHA | Change vs main | Reason |
|---|---|---|---|
| public/shared/executive-mis-dashboard.html | b27f976ae297d8429300a5c2f09ba8bd7c02be3d | +2/−2 | cache token pr21 |
| public/shared/js/executive-mis-dashboard.js | 0b566518b95abed96dd6a4ee617f29d4fcf1bea9 | +1/−1 | cache token pr21 |
| public/shared/js/periodic-reporting-annex.js | d2b34c80ab66c374d75748254c87176f777e0e87 | +8/−7 | annexure wording/classification |
| public/shared/js/periodic-reporting-api.js | 42cee6382d2a3a393b3554b99e3b637f1b8726b9 | +1/−1 | token |
| public/shared/js/periodic-reporting-brief.js | 714e8854b93479f1a52a16d4414507c0d5644bcb | +13/−7 | plan/exception counts |
| public/shared/js/periodic-reporting-detail.js | 4a56b85152830b5f2b16dc566a5642599d2b8b3f | +5/−5 | detail wording |
| public/shared/js/periodic-reporting-evidence.js | 714951d9fabe9875af8bf7343cb90fa8965d138f | +2/−2 | evidence wording |
| public/shared/js/periodic-reporting-export.js | de40a7d8edf15068f2055a9bc53729ed608cf465 | +5/−5 | PDF/CSV export |
| public/shared/js/periodic-reporting-model.js | c8493c0cc617a4c484943f7940d5cb06c5396832 | +8/−1 | observation/cutoff review validation |
| public/shared/js/periodic-reporting-report.js | 0089fe812bb79e1c795d94a65c808c115854e675 | +8/−7 | report assembly |
| public/shared/js/periodic-reporting-statement.js | d94820cf959def24d4d62c6bb5a67b66c7614b83 | +67/−16 | statement status, basis, notes, pagination |
| public/shared/js/periodic-reporting-story.js | 82efdf6abf34575687e77630c9e203f70c5ca06e | +20/−8 | story/infographic counts and colours |
| public/shared/js/periodic-reporting-view.js | 416a9d3226bcfacc82784f3d2ccd593fbe9f7265 | +10/−9 | view |
| public/shared/js/periodic-reporting.js | 9cffef5d357098d264eda0c1aab1f8bde6c07f75 | +8/−8 | controller |
| public/shared/js/production-execution-queue.js | 08d998c364a7bdd361c2ef1efc7c23bbafde5c81 | +1/−1 | token |

Any further change to these blobs requires renewed approval. Not touched by the PR: public/sw.js, module-registry.js, migrations, server scripts, package files, Electron.

### Gates not executable in this run (pending, nothing claimed)
- Exact-head green reporting check: blocked on Gate 1.
- Netlify preview functional checks (fresh/stale cache, token pr21 served): preview host not reachable from this environment.
- Signed-in Daily/Weekly/Monthly/statement timings (cold/warm, two concurrent), live November statement vs actual PDF/CSV exports, management PNG/PDF parity on live responses: need an owner-authorised signed-in session; none available, none impersonated.
- Owner phone PWA acceptance on preview, merge approval, post-merge production token/performance/export verification and final owner acceptance.
- Operational: job 85 first scheduled run and 1 Jan 2027 December capture/costing verification remain due. Issue #641 stays open.

### Preview readback (unauthenticated, static only)
`deploy-preview-659` serves `executive-mis-dashboard.html` (HTTP 200) with cache token `20261220-pr21` and `periodic-reporting-statement.js` whose git blob SHA equals the PR head's `d94820cf…`. This confirms the deployed preview matches head 633432a; it is not signed-in, fresh/stale-cache or device acceptance.

### Gate 1 correction — manifest incomplete (20 Dec 2026)
Owner approved the 15 blobs above; all 15 SHAs were independently confirmed against PR #659 head 633432a via the GitHub contents API (15/15 match). Running the guard locally (`executive-intelligence-live.test.mjs`, base 20466937) shows it flags **23** paths, not 15: the manifest omitted the 8 below. Nothing is registered yet; registering them exceeds the approval, so a further explicit owner approval is required.

| Path | Blob SHA |
|---|---|
| public/shared/periodic-reporting/sasv-periodic-reporting.css | 07e2e9275f9a985ee418640928112d67b83de19f |
| scripts/periodic-reporting/client/final-c1-browser.test.mjs | 6ed9a4fe94b6c127d3ff9f8435ba6c953491cabf |
| scripts/periodic-reporting/client/final-c1.test.mjs | 41f0a9465482224224681f347839d94b00ed3a66 |
| scripts/periodic-reporting/client/fixtures.mjs | 88f7b2809d6276c6699f8ce8077b4c9048e8c959 |
| scripts/periodic-reporting/client/harness.mjs | 2dbff5fec9abdf4063cd4592d504f56f84661fad |
| scripts/periodic-reporting/client/integration.test.mjs | 9d71e67041041b8987b8adf3e2d8cbf1d3520955 |
| scripts/periodic-reporting/client/peq-pwa.test.mjs | add2bac146ee9bf28628d96018cc8ca736f76d54 |
| scripts/periodic-reporting/client/refinement.test.mjs | 5ccb617d444016970b8486bc7824eca4c53d9f06 |

### Gate 1 closed — pins registered, exact-head CI green (20 Dec 2026)
Owner approved all 23 blobs (15 + 8 above) for branch `claude/zealous-johnson-z0vbqk` only. All 23 blob SHAs were verified against PR head 633432a (git rev-parse) and matched the approved list before registration. Change: `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` only — new `EI_PERIODIC_C1_BRANCH`/`EI_PERIODIC_C1_BLOBS`, applied through the existing `eiPeriodicPins` and `eiClientApproved` helpers; exact blobs, one branch, no wildcard, guard logic otherwise unchanged. Commits 4469278 (pins for the reporting guard) and 4b7082d (same pins in the shared wp10 client check, which the first commit exposed because `wp10-offline` runs when this file changes; 4469278's wp10-offline failure was resolved by 4b7082d).
Exact PR head `4b7082d89dbc0957ca13581fd4c2493cf78e419a`, all checks green: reporting/EI regression 50615116449, client suite 50615116400, PEC browser 50615116487, periodic server PG16/17 50615116404, WP10 offline 50615116446, Netlify header/redirect rules success. Preview readback: token `20261220-pr21`, statement blob unchanged. PR mergeable_state `clean`; not merged.
Still pending: owner signed-in mobile PWA acceptance, signed-in timings and live export parity, merge approval, post-merge production verification. Issue #641 open.
