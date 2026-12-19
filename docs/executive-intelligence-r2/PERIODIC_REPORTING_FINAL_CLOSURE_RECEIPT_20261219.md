# Periodic Reporting: final closure receipt (19 Dec 2026)

## Merged and deployed
| Item | Evidence |
|---|---|
| Server PR #638 | squash `a53b4c3c`; exact-head hosted CI green (isolated PostgreSQL 16 and 17, Netlify header/redirect rules) |
| Client PR #640 | squash `3fdb685e`; exact-head CI green (reporting, integrated-pec, wp10-offline, isolated 16/17, Netlify rules) after merging main |
| PWA | Production serves `periodic-reporting-evidence.js` byte-identical to the repo blob (`9169b4f1`); `sw.js` and assets `no-cache` / `must-revalidate`, so a reload picks up the release |
| Electron | No release |

## Production migrations (actual versions)
`20261218160406` departmental statement; `20261218160500` queue gate evidence contract; `20261219015925` material readiness serving layer; `20261219020854` independent material report adapter.
Cron: 80 month-end capture (unchanged), **81** scheduled readiness refresh (04:55, 22:55 UTC), **82** tick (every minute). Jobs 36-39, 44 unchanged.

## What changed since the activation hold
The independent evidence is computed on a schedule and served from one latest-assessment table (`MATERIAL_READINESS_SERVING_V1`, see `MATERIAL_READINESS_SERVING_LAYER_20261219.md`).
Authenticated reports (idle): Monthly 14.8 s and 15.3 s, Weekly 12.4 s and 10.8 s, Daily 7.5 s, against the 30 s limit. Parity 372/372 exact. Stale, failed and unassessed evidence is never shown as current (server state and PWA wording both tested).

## Not verified by me
Signed-in production HTTP/PDF/CSV and iPhone layout need the owner's session. Signed HTTP is verified against PostgREST in CI.
The first 04:55 UTC scheduled refresh and the first real month-end capture (1 Jan 2027 00:01 IST) had not yet run at writing.

## Remaining data-quality limits
Planning evidence only (no physical shortage, stoppage, readiness or valuation claim). Nine bottled lineage exceptions retained. November costing run 158 lacks rates for some FG bulk/bottled lines, so no totals there.
`["WIP"]` alone still requires an approved reconciled close.

## iPhone acceptance checklist
1. Reload the app twice (or close and reopen) so the new version loads.
2. Reports: open Daily, Weekly, Monthly. Each opens without a timeout and each shows a "material evidence" line with a date, and no "ready" or "shortage" verdict.
3. Open the Production section: stage counts add to the active batches (372 at last check).
4. Export PDF and CSV for one report; the figures match the screen.
5. Manufacturing Inventory Statement: one combined table, PDF and CSV only, wording says it goes to Finance (not the bank); buttons fit the narrow screen without overlap.
6. If a page says material evidence is "not shown as current", wait a few minutes and reload; tell me if it persists after the 04:55 UTC (10:25 IST) refresh.
