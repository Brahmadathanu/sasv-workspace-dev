# Issue #641, R3 P3: production deployment and server acceptance receipt (2026-12-25)

**Result: P3 (`20261225120000`) is DEPLOYED to production project `qhmoqtxpeasamtlxaoak` and passed every required verification.** No rollback was needed. P1 and P2 are unchanged. PR #682 is not merged, no client is published, no `db push`, no ledger repair, no Tally agent, no Electron release. Issue #641 stays open.

## 1. Authorisation and exact pins (all re-checked before starting)

Head `87cb24ed08df8b99c04c827923edc713833e837f`: every hosted check green (client, isolated, isolated 16, isolated 17, reporting, integrated-pec, wp10-offline, explorer-chromium, contrast, hosted-provenance, header and redirect rules, Netlify deploy preview).

| Item | LF sha-256 / value | Matched |
|---|---|---|
| Migration `20261225120000_periodic_report_payload_compaction_641.sql` | `1efe13af0ce036d78a704c8de86ebd995f4224f5e69731394d93a17dcce63af0` | yes |
| Rollback `r3-compaction-641-rollback.sql` | `5d83b2c244c0b4283ca6bfa0644c08694acc130fd5b7517ce3ef3e4366f84e11` | yes (not used) |
| Verifier `r3-deploy-verify.sql` | `97005e00698c86f305f3c03fc0383407c6adc865ce5128ab928ad4f37b68e656` | yes, unchanged |
| Manifest digest | `e161390f02050667d86f1910c54e475d` | yes (checked inside the verifier, check `K04`) |

## 2. Sequence executed

1. **Reconfirmed before:** ledger 964, R3 versions `20261225100000,20261225110000`, `section_v1` `e6ab6b3b…`, `material_quantities_v1` `6c2518b1…`, tick `20c48dfd…`, 0 P3 functions, 6 rollback definitions, readiness run 108 with 0 consecutive failures and no source change pending, 0 other active statements, 0 failed cron runs in 2 hours.
2. **`pre3`:** `R3_VERIFY_ALL_OK`, **22 of 22**, none missing, unexpected, duplicated or failed. Baseline: `2026-12-24|108|9cbf2703ec638318f4ec6812f5addc82|9fdfd3ecbc230b9309344723f6e3bfb9|806d0d34cb551fde6235b417df588563|eb027eca98eb146bda682ab98c4c2a18|3a9ebfedac905f82d66dae208deb8755`.
3. **Apply:** the unchanged migration text, its ledger row and the in-transaction assertions in ONE committed transaction (lock timeout 15 s). Result: ledger **965**, `section_v1` `4830e686700e9f1a6766746861c3243e`, rollback definitions 7.
4. **`post3` against that baseline** (taken in an earlier transaction, the condition that failed on the first attempt): `R3_VERIFY_ALL_OK`, **35 of 35**, none missing, unexpected, duplicated or failed.

## 3. Server measurements (owner probe; read-only, each run in a rolled-back transaction)

| Document | Original | Compact (`X-Report-Encoding: defaults-v1`) | Size change | Server time original / compact |
|---|---|---|---|---|
| Daily 2026-12-24 | 10,404,924 B | 4,699,727 B | **-54.8%** | 12.2 to 12.6 s / 13.8 s |
| Weekly ending 2026-12-20 | 10,919,275 B | 5,214,078 B | **-52.2%** | 13.7 to 15.5 s / 17.1 s |
| Monthly ending 2026-11-30 | 11,942,055 B | 6,236,858 B | **-47.8%** | 16.2 to 20.7 s / 17.6 to 17.7 s |

Raw (uncompressed) reduction meets the 40 to 50% target for all three; every document stays far below the 30 s statement limit (largest 20.7 s). Compact costs up to about 3 s more on weekly (the weekly 17.1 s is the highest compact time), inside the existing timeout. **Compressed transfer over the HTTP edge is measured in the browser step (section 6).**

**Lossless equivalence (whole document, one snapshot):** decoding every `DEFAULTS_V1` block of the compact document reproduces the original document exactly for **daily, weekly and monthly (EQUAL, document level)**, in addition to the section-level checks of `post3` (`P3C`, `P3H`).

**Old-client compatibility (document level, daily):** no header, `defaults-v2`, a non-JSON header value, and a header whose NAME is upper-cased (`X-Report-Encoding`, which PostgREST would have lower-cased) all return the ORIGINAL representation, identical size 10,404,924 B. Only the exact lower-case name with a value of `defaults-v1` (case-insensitive value) selects the compact form.

**Permissions:** the new helper functions have no `anon` or `authenticated` execute right; the account without reporting access receives `42501 Reporting access denied` for a section with the header present; an anonymous HTTP call to `ei_periodic_report_document_v1` returns HTTP 401 `42501`. The CORS preflight for the production API allows the header `x-report-encoding` (HTTP 200, `access-control-allow-headers` echoes it), so the preview client can send it.

**Production after deployment:** ledger 965 (latest `20261225120000`), readiness run 108, `consecutive_failures` 0, `freshness_state` CURRENT, no failed cron run in the last 45 minutes.

## 4. Independently executed client acceptance checks

* Hosted CI at the exact head (section 1) covers the client unit, contrast, wp10-offline, explorer-chromium and integrated-pec suites, including the client decoder (`r3-refinements.test.mjs`).
* Preview `https://deploy-preview-682--sasv-utilities-hub.netlify.app/utilities-hub/` is live (HTTP 200) and shows the sign-in page in the built-in browser pane.
* **Not possible without a signed-in session** (needs the owner to sign in once): the authenticated HTTP negotiation, compressed transfer bytes, and the browser-rendered checks of section 6.

## 5. Release token

Exact release token for the later, separately authorised client publication: **`a2756fafe84488c2f5ed4968ab964b0b317dab5a`** on `claude/ind-ei-integration-641`. Every hosted check passed on it. Compared with the authorised head `87cb24ed…` it adds only documentation, the read-only ETL script and that script's guard pin; no client, migration, rollback or verifier file changed. Any later commit changes documentation only. PR #682 stays unmerged.

CI note: on the intermediate head `3406eb59…` two jobs failed. `reporting` failed because the new script was not yet pinned in the protected-files guard (fixed by the pin commit). `isolated (16)` failed once in the P1 rollback acceptance test (`restored tick sees no change after re-baseline`: `SOURCE_CHANGED_THROTTLED`); that file was not changed and the job passed on `a2756faf…`. It is recorded as an intermittent test with an unestablished cause, outside this package.

## 6. Remaining acceptance

### 6.1 Browser-side technical checks (I run them autonomously once you sign in once in the browser pane)
1. Daily, weekly, monthly document requests from the preview: request header `x-report-encoding: defaults-v1` sent; response `content-encoding` (gzip or br), encoded and decoded sizes, total time.
2. The decoded in-page document equals the original representation (restored rows, no `rows_encoding` left in the rendered model).
3. Screen render, PDF and infographic parity for the same period; timings; console free of errors; narrow-screen layout.
4. The negative control: the same request without the header returns the original representation.

### 6.2 Owner acceptance (one concise checklist, owner-only judgement)
1. **Report content:** daily, weekly and monthly open, are complete and read correctly.
2. **Readiness wording:** the readiness card and the interim-report qualification use the intended words; unavailable evidence is never shown as zero.
3. **Material quantities:** RM and PM requirement quantities for a few materials agree with the planner and procurement console; a non-procurement account sees WITHHELD and no quantity.
4. **Screen, PDF and infographic parity:** the same numbers and labels in all three.
5. **Records-to-complete dialog:** opens on request, lists the records to complete, closes cleanly.
6. **Mobile usability:** narrow screen, no clipped tables, dialogs usable by touch.
7. **Final merge and client publication decisions** (separate authorisation, not given here).

### 6.3 P1 ETL-window observation (26 December, about 05:50 to 09:20 IST), prepared
Read-only script `scripts/ind-canonical-641/r3-p1-etl-observe.sql` (no write, runs on any SQL API session). Run it once after 09:30 IST (optionally once at 06:30 IST). Pass conditions: every `SOURCE_CHANGED_DETECTED` row names its inputs; automatic refreshes at least 600 s apart; every `SOURCE_CHANGED` refresh preceded by a detection within 30 minutes; zero failed refreshes and cron runs; every refresh under 60 s; `consecutive_failures` below 3; `freshness_state` CURRENT. If the ETL rewrote identical data, zero detections and zero refreshes is the "identical rewrite caused no refresh" proof; nothing may be altered to provoke a detection. Dry run on production now (no ETL yet): 0 detections, 1 refresh (the P1 baseline, 22.3 s), 0 failures, run 108, CURRENT.

### 6.4 Rollback readiness (unused)
`scripts/ind-canonical-641/r3-compaction-641-rollback.sql` (sha-256 above) restores `section_v1` `e6ab6b3b…` and removes the P3 functions and the ledger row; it remains available if the owner acceptance finds a P3 defect.

## 7. Browser-side technical checks (2026-12-25 about 19:00 IST, owner signed in to the built-in browser; preview at the release token code)

No file was saved to the owner's computer and nothing was shared: the PDF bytes were captured in the page, the infographic was shown in the preview dialog only.

| Check | Result |
|---|---|
| Negotiation over HTTP | No header: original form (no `rows_encoding`); `x-report-encoding: defaults-v1`: compact form. All six calls HTTP 200, `content-encoding: gzip` |
| Decoded document equals original (client decoder `expandDocument`, separate calls) | Daily and weekly: no difference; monthly: one, `sections.kyc.data.as_of` (the read time, shown to change between two consecutive calls). Read-time fields excluded: `generated_at`, `retrieved_at`, `served_at`, `pipeline_observed_at`, `freshness` |
| Compressed size | The wire size is not readable from the page (no Timing-Allow-Origin). Local gzip of the received bodies, an ESTIMATE: daily 453 to 387 KB (-14%), weekly 530 to 464 KB (-12%), monthly 629 to 564 KB (-10%) |
| Decode cost in the browser (parse plus restore) | 23 to 107 ms compact, 16 to 19 ms original |
| Report generation on screen | Daily, weekly and monthly render; weekly 24 s and monthly 28 s until the export buttons enable (they wait for the on-demand material quantities) |
| PDF | Daily 8, weekly 10, monthly 9 pages; no encoding marker, `undefined` or `NaN`. Daily and monthly key figures agree with the screen (monthly: every screen amount present, some as full rupee figures). Weekly: every screen amount present, some as full rupee figures. The daily screen line "580 book-stock deficit lines" is not printed in the concise PDF |
| Infographic | Daily 1080 x 3764, weekly and monthly 1080 x 4016 px, all render; daily and weekly headline figures viewed and agree with the screen |
| Records to complete | Opens and closes, desktop and 375 px width |
| Narrow screen | Daily at 375 px: no unclipped overflow, readable |
| Console | Only the preview service-worker error (section 5 of the readiness receipt). One HTTP 400 came from this session's own probe with a non-existent section name |

**Reading of the size result:** the 40 to 50% reduction holds for uncompressed bytes (and therefore for what the browser must hold and parse); on the compressed transfer the estimated saving is only about 10 to 14%. This is a limit of the package, not a defect.

**For owner judgement:** "0 to procure" appears beside materials with recorded deficit batches. These are the procurement planner's figures: open indents already cover the month (for example Elakka: gross requirement 107.8 Kg, open indents 1,147 Kg). Whether those open indents are still live is a records question for the owner.

**Not exercised:** an interim report (the period pickers offer only closed periods: yesterday, the last complete week, the last complete month), a non-procurement account in the browser (verified server-side only), a real phone.

## 8. CI after the last documentation commit

On `a7fcb401…` one job failed: `integrated-pec`, check "no unauthorized new SQL/SW paths", naming e-Aushadhi files that this branch does not touch. `main` advanced during the session (pull requests #683 to #686). Every check passed on the release token `a2756faf…`. Before publication the branch must be brought up to date with `main` and the hosted checks re-run, which will produce a new release head.
