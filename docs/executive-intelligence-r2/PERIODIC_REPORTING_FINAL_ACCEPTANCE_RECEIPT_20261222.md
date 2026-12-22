# PR #659: consolidated final acceptance receipt, 22 Dec 2026

Status: **corrections complete and verified; awaiting owner acceptance. PR #659 is not merged. No Electron release. Issue #641 stays open. No server, production-function or migration change.**

Preview: https://deploy-preview-659--sasv-utilities-hub.netlify.app/shared/executive-mis-dashboard.html (Periodic Reporting lens). It serves cache token `20261222-pr26`.

## 1. Heads
| Commit | Content |
| --- | --- |
| `71458186` | PR head reviewed in the autonomous acceptance run |
| `efc5d871` | acceptance receipt and raw matrix CSVs (docs only) |
| `11522fd2` | client corrections, regression tests, cache token `20261222-pr26`, 40 exact pins, reopened performance note |
| `e6b217f3` | synchronised with `origin/main` `2a1fb1e6` (32 commits: eAushadhi server work, two newer migrations, `ei-approved-delta.mjs` and `source.test.mjs` edits). Clean merge; none of the 40 approved blobs changed |

The final head also carries this receipt (docs only, no protected file).

## 2. Corrections made (client only)
| Finding | Change |
| --- | --- |
| Statement: obsolete "no WIP quantity or value is shown" paragraph | The server's `valuation.footer` still contains it (the server was not changed). The client now drops the obsolete and duplicated sentences whenever inline WIP figures are present and keeps the provisional explanation. Older servers without inline WIP keep their footer whole |
| Statement: blank Grand Total (A+B+C) row | Removed from screen, PDF and CSV. A grand row is emitted only when a complete total exists. One note, "No complete total is shown: ...", gives the reason |
| Management: "no recorded mandatory requirement basis" | Removed in every path, including the legacy and stale-evidence fallbacks |
| Management: "requirement exceptions are not established" beside an established count | The cause breakdown is now reported separately as "Requirement exception causes are not available (state)". The batch count and the annexure come from the independent evidence and stay visible |
| Terminology | "Batches with a requirement exception" on screen, infographic (PNG source), PDF and annexure |

Retained: all six stage subtotals, established and provisional amounts, continuous serials, inline WIP quantity, rate and value, exporter identity and IST timestamp.

## 3. Regression and governance
- Client suite: 243 tests, 241 pass, 2 fail. Both failures are identical on the untouched `71458186` head (233 of 235 there) and have established, environment-only causes:
  - `integration.test.mjs` "existing wiring is untouched": diffs the tree against the local `origin/main` ref. That ref gained two eAushadhi migrations (`20261221150000`, `20261221160000`) that this branch's base lacked, so they appeared as 759 deletions. Against the merge-base the diff is empty. Not a CRLF effect. It clears now that main is merged.
  - `peq-pwa.test.mjs` "protected service worker is unchanged": uses `new URL(".", root).pathname` as `cwd`, which on Windows is `/D:/...`, so `git` fails with ENOENT before it runs. Passes on Linux. `git diff origin/main -- public/sw.js` is empty.
  Neither test, nor any migration or safeguard, was modified.
- New `live-export-defects.test.mjs` (8 tests): obsolete footer sentences, blank grand row, prohibited phrase on every surface and state (established, stale, absent), distinct wording for unavailable causes, and the count and annexure staying visible.
- Pins: `EI_PERIODIC_C1_BLOBS` re-registered with the exact approved blobs (23 updated, 1 new, 40 in total), branch `claude/zealous-johnson-z0vbqk` only. Verified against `HEAD` after the main merge: 0 mismatches. 23 changed = 11 hand-edited plus 12 files that carry the token (dashboard HTML and JS, api, detail, export, model, story, view, `periodic-reporting.js`, `production-execution-queue.js` import only, `harness.mjs`, `peq-pwa.test.mjs`). 16 pinned files are unchanged.
- Local guards after the merge: `executive-intelligence-live.test.mjs` and `source.test.mjs` 62 of 62. The four `wp10-g2-safeguards` files that need PostgreSQL (`guards`, `horizon`, `preview`, `provenance`) cannot run locally and are covered by hosted CI.
- `public/sw.js`, `module-registry.js` and `supabase/migrations` are untouched by this PR.

## 4. Live acceptance on the rebuilt preview (signed-in session, read-only)
**Manufacturing statement, November 2026.** 149 rows (88 / 50 / 11), continuous serials 1 to 149, no Grand Total on screen, in the 6-page PDF or in the CSV (149 of 149 rows). The obsolete sentences and the duplicate costing sentence are absent. Subtotals match the benchmark: WIP issued cost 4,14,267.26 (25) and 2,90,750.22 (18), finished bulk 10,06,932.91 established and 12,44,331.47 provisional, bottled stock 147.35 and 1,10,961.91; separate amounts 10,07,080.27 established and 13,55,293.38 provisional. PDF and CSV carry "Exported by: <verified user> | 22 Dec 2026, 12:55 PM IST".

**Monthly report, November 2026.** Generated in 19.4 s (under the 20 s target). No prohibited sentence and no "not established" contradiction on screen or in the 9-page PDF. Headline "10 batches with a material requirement exception of 369 active"; the cause breakdown reads "not available (planning evidence only)".

**Untraced Monthly figures reconciled.**
- ₹62.6 lakh · 44.4% "Not assigned to a territory" is the PDF's "All unassigned 62,60,486.34".
- ₹2.82 lakh · 2.0% "Sales not mapped to a product" (204 of 8,958 raw rows) is the PDF's "No SKU alias for the item ... 204 ... 2,82,064.74".

**Requirement exceptions: headline versus annexure.** Headline 10 = annexure "batches with a requirement exception, 10 rows" = infographic stage exceptions 4 + 3 + 3 + 0 + 0 = 10. No difference exists on live data. Contract basis: the client refuses to show the evidence unless the missing-basis list length equals the sum of the stage counts and every stage list matches its count; the exception block is shown only if its category totals equal `evidence_batches` (otherwise "do not reconcile, so not shown"). The earlier fixture difference of 149 against 15 was a synthetic mock and is not a live reading.

**PNG.** Real rendering was verified once the pane was visible: the infographic is 1080 × 3182 px and shows the same terminology ("Requirement exceptions 10", "10 batches with a material requirement exception of 369 active"). The footer reads "Exported by: <verified user> | 22 Dec 2026, 12:56 PM IST". Grey-scale: with a grayscale filter the stage bar segments and legend dots stay distinguishable (light grey, mid, dark, near-black); the palette test (distinct hues and grey-scale lightness) passes.

**Phone (375 × 812).** No horizontal overflow; the report is legible. Observation: the Monthly toolbar controls (Generate, export, view tabs) measure 36 to 40 px tall, below the 44 px the statement tests assert. That is existing design and was not changed here.

**Loading-state protection (direct).** During a Monthly generation the Generate button and both export buttons are disabled and the report area is `aria-busy`. Two extra clicks issued mid-load produced no further request (one report request in total).

Not repeated live (deliberately): the Weekly and Daily live exports. The Weekly and Monthly stale or legacy fallback wording is covered by the regression tests on every surface.

## 5. Performance and cross-account evidence
All earlier evidence is preserved in `PERIODIC_REPORTING_AUTONOMOUS_ACCEPTANCE_RECEIPT_20261222.md` and the matrix CSVs, including every deviation and the aborted observation. Three runs exceeded 20 s (W-F3 22.6 s, W-R1 21.3 s, the recovery after O2 24.0 s); none reached 30 s. The read-only investigation is reopened in `PERIODIC_REPORTING_PERFORMANCE_INVESTIGATION_REOPENED_20261222.md` (scheduled-job contention not supported; cause undetermined; no optimisation implemented). This session's single Monthly run took 19.4 s. **O5, O6 and O8 remain pending** until an authorised second-user session and a restricted-reader session exist.

## 6. Residual observations for the owner
1. The statement notes still carry two overlapping pairs ("Provisional rates await Finance approval. Unavailable figures are left blank." with the later provisional and blank-figure sentences). Trimming them would change protected blobs and need a fresh exact-blob approval.
2. The material-evidence state still alternates between available and not available across runs of the same period (server-side). The client now describes both states consistently.
3. The 20 s target is not met in every run (section 5).
