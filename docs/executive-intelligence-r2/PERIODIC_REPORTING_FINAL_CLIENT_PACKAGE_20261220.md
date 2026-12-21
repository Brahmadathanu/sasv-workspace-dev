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
