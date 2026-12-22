# PR #659: final deployment receipt, 22 Dec 2026

Status: **owner-accepted, squash-merged and deployed. Issue #641 stays open. No Electron release. No server, production-function or migration change.**

## 1. Acceptance and merge
- Owner final client acceptance was granted at exact head `d36354b2cc960149fceb6293cf3bcb303c52288c`. The owner accepted the remaining minor statement-note duplication and the 36 to 40 px Monthly toolbar button height for this release.
- Before merging: head confirmed as `d36354b2`, PR mergeable and clean, main unmoved, all six required checks green (`client`, `integrated-pec`, `isolated (16)`, `isolated (17)`, `reporting`, `wp10-offline`) plus the Netlify preview.
- Squash-merged with the head pinned (`--match-head-commit`) as `066dec5502df10b1ae796ce2f49f305259500af5` onto `main`.
- Post-merge checks on `066dec55`: `package`, `integrated-pec` and `hosted-provenance` all succeeded.

## 2. Production verification (`sasv-utilities-hub.netlify.app`)
- Cache token `20261222-pr26` is served (dashboard script `pr=20261222-pr26`).
- Byte-for-byte match between the repository blob and the served file for `periodic-reporting-statement.js`, `periodic-reporting-evidence.js`, `periodic-reporting.js`, `production-execution-queue.js`, `executive-mis-dashboard.js` and `executive-mis-dashboard.html` (blobs `24616fc5`, `9058c886`, `cab91605`, `0226f76a`, `3b81bf44`, `c26cca91`).
- PEQ correction preserved: `production-execution-queue.js` differs from the pre-correction file only in its import cache token; `public/sw.js` and `module-registry.js` are untouched and `sw.js` returns 200. The PEQ tests passed in the final-head CI run.
- Signed-in, read-only functional check on production:
  - Manufacturing statement, November 2026: 149 rows, serials 1 to 149 continuous, no Grand Total, no obsolete WIP sentence, "No complete total is shown" note present, established amount 10,07,080.27.
  - Monthly report, November 2026: generated in 18.7 s; no prohibited sentence, no "requirement exceptions not established" contradiction; headline "10 batches with a material requirement exception of 369 active"; the ₹62.6 lakh and ₹2.82 lakh figures present.
- PDF, PNG and phone checks were performed on the identical code in the preview (see `PERIODIC_REPORTING_FINAL_ACCEPTANCE_RECEIPT_20261222.md`) and were not repeated on production.

## 3. Obligations that remain open (tracked separately; none is blocked by this release)
1. **Performance investigation (reopened, read-only).** Three runs exceeded 20 s (W-F3 22.6 s, W-R1 21.3 s, recovery after O2 24.0 s); the production Monthly check above took 18.7 s. Cause undetermined; scheduled-job contention not supported. Any optimisation needs a separate owner-approved server change. See `PERIODIC_REPORTING_PERFORMANCE_INVESTIGATION_REOPENED_20261222.md`.
2. **Cross-account tests O5, O6 and O8** pending until an authorised second-user session and a restricted-reader session exist.
3. **Material-evidence state alternation** (available versus not available between runs of the same period) is server-side; the client now describes both states consistently.
4. **Scheduled operational obligations** (DB stability and monthly temp-disk review, `docs/db-stability-2026-12/DB_PERFORMANCE_STABILITY_AUDIT_AND_PLAN.md`) continue on their existing schedule and are not changed by this release.
5. **Issue #641** stays open.
