# EI R8 Materials Inventory and Finished Goods: consolidated receipt

Base SHA (main): `64951d4bba1706e0d17a01ea4a0ceca919e8421d`
Implementation SHA: `cf1016fb4c5ede5a9f10d68f2a8b3a114363cdc6` (the PR head is this commit plus this receipt-only commit)
Branch: `claude/sasv-inventory-finished-goods-r8-nlz6vn`. Draft PR only. Not merged, not published, no Electron release.

## What changed (changed paths with git blob hashes at the implementation SHA)
```
654bdeb79541  docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/CONTRACT_MATRIX.md
b4846fe7aaef  docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/candidate_migration.sql
040228e24b0a  docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/preflight.sql
a397cc2227a8  docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/regression_fixtures.sql
8fe8be63cf27  docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/rollback.sql
671a3e8388d3  docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/test_stub_schema.sql
a64416847b57  public/shared/executive-mis-dashboard.html
3605c69256c4  public/shared/js/executive-intelligence-model.js
8e390e71fd7d  public/shared/js/executive-mis-dashboard.js
95ddd5ab965c  scripts/mis-c1/capture-r8-stock.mjs
65c08f5dba97  scripts/mis-c1/ei-stock-fixture.mjs
b96db44a7650  scripts/mis-c1/executive-mis-c1.test.mjs
bff1aad94c67  scripts/mis-c1/mis-harness.mjs
f88380956a90  scripts/mis-c1/serve-ei-preview.mjs
249bfddb9d8f  scripts/mis-g7-reporting/executive-intelligence-debtor-kyc.test.mjs
7f31a9d20281  scripts/mis-g7-reporting/executive-intelligence-r5-maturity.test.mjs
5697aa00be5e  scripts/mis-g7-reporting/executive-intelligence-r5-visual.test.mjs
d441dc40b203  scripts/mis-g7-reporting/executive-intelligence-r5.test.mjs
9b481304da59  scripts/mis-g7-reporting/executive-intelligence-r8-access.test.mjs
c8cfda7f2039  scripts/mis-g7-reporting/executive-intelligence-r8-stock.test.mjs
04d004f3ad67  scripts/mis-g7-reporting/executive-intelligence.test.mjs
7ae9ef90b2a4  scripts/mis-g7-reporting/static.test.mjs
(plus 24 screenshot files under docs/executive-intelligence-r2/evidence/materials-finished-goods-r8/)
```

## Protected assets (unchanged versus base)
- `public/sw.js` blob `63f39e1be605` = base `63f39e1be605`
- `public/shared/js/wp10-safeguards.js` blob `b835c1733b90` = base `b835c1733b90`
- `public/shared/js/wp10-safeguards-ui.js` blob `b32f11f25e4d` = base `b32f11f25e4d`
- `scripts/lib/pec-protected-path-guard.mjs` blob `fb95c5b46589` = base `fb95c5b46589`
- No change to Sales views, navigation shell, Finance, Debtor KYC, Overview, Production, Alerts, Costing, PEC, MRP, Forecast, ETL, Electron, or any migration. Seven migration files show CRLF-only working-copy noise in this container; none is committed.
- Only asset cache query strings were bumped once (`ei-r8-stock-1`, model `ei-r8=19`). `sw.js` is untouched.

## Scope delivered (client)
Materials: Stock | Analysis | Exceptions. Finished Goods: Stock | Coverage | Distribution. Reused Products components (mode bar, KPI strip, chips, detail dialog, phone cards, infinite scroll). Valuation concentration, category breakdown, exceptions, cover-band distribution, location-wise stock/forecast and heatmap, status indicators, drill-through to the filtered register, complete-scope CSV export. Current stock positions only: no historical selector and no consumption-derived metric. Zero quantity is an observation, missing is never zero, shares need a verified positive denominator.

## Installed vs proposed contract
See `docs/executive-intelligence-r2/candidates/materials-finished-goods-r8/CONTRACT_MATRIX.md`. The client detects the proposed RPCs by presence (PGRST202 = absent); the proposal is never a runtime fallback. With the installed contract the lenses work, send no extended arguments, and state what needs the server extension.

## Candidate SQL (NOT APPLIED)
`candidate_migration.sql`, `preflight.sql`, `rollback.sql`, `regression_fixtures.sql`, `test_stub_schema.sql` in the same folder. Executed only on a throw-away local PostgreSQL 16 against stub views: migration applies, all fixture assertions pass, a deliberate mutation was caught, rollback restores the 4-argument signatures. This does NOT prove the live column names (`[VERIFY]` items; run preflight). Fingerprint pins for the two replaced functions must be re-pinned by the reviewing party.

## Test results (one integrated run on the candidate, plus targeted reruns after fixes)
- Integrated run: 515 tests, 504 pass, 10 fail, 1 skipped.
  - 9 failures are `webkit:` tests: WebKit is not installed in this container (`/opt/pw-browsers/webkit-2359` missing). Not run here; Chromium only.
  - 1 failure is `scripts/wp09-protected-sw-pin.test.mjs`: `public/sw.js` is byte-identical to base, so this is independent of this change; it fails on base content (the pin expects branch `claude/wp09-g2-launcher-families`). Not investigated further, not edited.
  - 1 skipped: pre-existing.
- Before that run, 11 legacy assertions on the replaced Materials/FG markup were updated to the new layout with intent preserved (none weakened or skipped); focus return after a filter change was a real defect and was fixed in code.
- Late visual fixes (phone toolbar, drawer styling, tab height) came after the integrated run started; the affected suites were re-run individually and passed (R8 stock 17/17, R5, R5 visual, maturity, live, and the executive-intelligence file), not the full set again.
- New: `executive-intelligence-r8-stock.test.mjs` (9 model/contract tests + 8 browser tests: installed vs candidate, sort/filter arguments, latest-wins, export parity, coverage sums, distribution, focus return, six viewports 320 to 1440, lazy requests).

## Limitations
- Previews and tests use synthetic fixtures; nothing was exercised against production data.
- Safari/WebKit not tested. Screen-reader behaviour not tested manually.
- The stock source records no as-at time; the UI says so rather than invent one.
- Candidate row counts are computed per request (fine at current scale).
