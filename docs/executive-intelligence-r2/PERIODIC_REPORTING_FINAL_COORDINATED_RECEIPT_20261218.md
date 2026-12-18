# Periodic Reporting — final coordinated client package receipt (continuation of server #638 / client #640)
18 December 2026. Client only. Nothing merged, deployed or released; no Electron; `public/sw.js` untouched; no server SQL.

## 1. Manufacturing Inventory Statement simplified
- One departmental flow: month, stages (all seven non-empty combinations, all three by default, inline checkboxes, at least one required), **Generate**, one combined table (stage, product, detail, UOM, quantity, rate, value), **Download PDF** (A4 landscape, vector, repeating header, page numbers) and **Download CSV** (UTF-8 with BOM, native numeric source figures unrounded, identity columns, empty cell for unknown). A changed month or stage selection clears the previous result.
- Removed from the departmental interface: bank-facing wording, certification/approval metadata, the separate current-position trial (client RPC call and UI), the infographic/PNG and the XLSX writer, the stage dialog.
- Finance approval is no longer a client prerequisite. The server still decides what it can return; until server #638 supplies the requested departmental contract (`PERIODIC_REPORTING_DEPARTMENTAL_STATEMENT_CONTRACT_20261218.md`) a month without an approved close shows a neutral "no statement for this month yet" message. No substitute calculation was added.
- Never fabricated: null rate/quantity/value stays "—" and blank in the CSV, totals are shown only when the server supplies them for a complete statement.

## 2. Review corrections (PR #640)
1. PEQ lane/gate: the displayed state is derived from the validated gates; lane 3 with a known-clear RM gate and PM under review no longer reads "RM Blocked"; lane/gate contradictions read as Evidence review and never "all gates clear". Contradictory fixtures for all lanes.
2. Independent evidence fails closed (CONFLICT with a reason): missing_basis length/absence/malformed/duplicate/wrong-stage, dropped or inconsistent full export, stray rows, unknown or duplicate stages and statuses.
3. Statement validation: exact requested-selection equality, unknown/duplicate stages, malformed rows and summary, bank fields; display rounding is labelled as rounded, with the CSV carrying source precision.
4. PDF text and CSV cells verified against the on-screen table; PWA: the new PEQ child module is imported with the release token (`?v=20261218-pr14`) and the real unchanged `sw.js` is exercised online, offline and across a release.
- Cache token bumped `20261218-pr13` → `pr14`; protected-blob pins refreshed (active for the PR #640 head and the session branch).

## 3. Tests (local)
client 22/22 · refinement 61/61 · statement 11/11 · peq-compat 17/17 · peq-pwa 5/5 · evidence-adversarial 5/5 · integration (Chromium) 28/28 · WP10 source 26/26 · executive-intelligence-live 24/24 · mis-c1 34/34 · home-nav static 9/9. Screenshots (desktop 1280, mobile 390 emulation) and the sample PDF/CSV: `docs/executive-intelligence-r2/periodic-reporting-departmental-evidence/`.

## 4. Not claimed / open gates
Server acceptance, guarded migration, controlled snapshot refresh, 30 s latency, authenticated production acceptance and the departmental server contract remain with #638. Fixtures are synthetic; Chromium emulation only (no WebKit/device). Final PWA acceptance on a phone is the owner's.
