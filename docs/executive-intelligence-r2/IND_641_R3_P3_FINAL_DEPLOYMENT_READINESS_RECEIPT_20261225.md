# Issue #641, R3 P3: final deployment-readiness receipt (2026-12-25)

Status: **ready for one final, separately authorised P3 deployment.** Nothing in this document changed production. P1 and P2 are untouched. Issue #641 stays open. PR #682 is not merged; no client is published; no `db push`, ledger repair, Tally agent or Electron release.

## 1. What the failed attempt taught, and what is now different

The first P3 attempt (`IND_641_R3_P3_ATTEMPT_AND_ROLLBACK_RECEIPT_20261225.md`) failed `post3` on `P3D_pipeline` and `P3D_material_shortages` and was rolled back correctly. The cause was a verifier baseline defect, not a P3 incompatibility. Investigating it read-only on production (P3 absent) and then rehearsing the whole sequence found **three** places where the original report document legitimately changes between transactions, even though the readiness run, the source fingerprint and `source_changed_at` are unchanged:

| Block | Why it changes | How it is now verified |
|---|---|---|
| `pipeline.active_queue_coverage.pipeline_observed_at` | `periodic_private.active_queue_coverage()` stamps `statement_timestamp()` of the read | removed ONLY from the cross-transaction hash; semantic check `P3G_pipeline` (contract, basis, stoppage not established, active = matched + unmatched, coverage rows add up, gate counts consistent, queue month, parseable observed time) on the original AND on the reconstruction; whole document still compared byte for byte in one snapshot (`P3C`, `P3H`) |
| the live queue content behind it | queue rows are refreshed during the day | `oldest/newest_queue_refresh` are part of the baseline token; a content change is accepted as an explained source change only if a queue refresh is recorded, otherwise `UNEXPLAINED_DIFFERENCE` fails |
| `material_shortages.independent_material_evidence.freshness` | it is the **live readiness status**: upstream cron end times, `age_seconds` and `operational_health` (tick every minute). Proven on production in one snapshot: it equals `app_private.material_readiness_status_v1()` exactly | removed ONLY from the cross-transaction hash; `P3G_material_shortages` now requires, on the original AND on the reconstruction, that it EQUALS `material_readiness_status_v1()` of the same snapshot, that `run_id` equals the control row, that the upstream map is a non-empty object whose entries have a string status and a string end time, plus contract, scope, stage totals and null counts |

No field is skipped without an exact replacement check. The captured pre-image (`app_private.r3_rollback_defs` part 3) is also run in the same statement as the new function for three headers (none, unknown, malformed) and must give identical documents (`P3H`).

A second finding of the rehearsal: the combined verifier took longer than the SQL gateway allows (HTTP 502, result lost, nothing persisted: every attempt was a transaction that ends in `ROLLBACK`). The verifier now runs all checks inside one statement and reads each distinct report variant once per transaction (a repeated read inside one snapshot and one statement time returns exactly what a fresh read returns). The check manifest is unchanged (36 ids, digest `e161390f02050667d86f1910c54e475d`).

## 2. Exact pins for the final deployment

| Item | Value |
|---|---|
| Branch / PR | `claude/ind-ei-integration-641`, draft PR #682 (head recorded in section 6) |
| P3 migration `supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql` (LF sha-256, **unchanged**) | `1efe13af0ce036d78a704c8de86ebd995f4224f5e69731394d93a17dcce63af0` |
| P3 rollback `scripts/ind-canonical-641/r3-compaction-641-rollback.sql` (LF sha-256, **unchanged**) | `5d83b2c244c0b4283ca6bfa0644c08694acc130fd5b7517ce3ef3e4366f84e11` |
| Verifier `scripts/ind-canonical-641/r3-deploy-verify.sql` (LF sha-256, **new**; replaces `5a9d9d78…` and `2f88d9cc…`) | `97005e00698c86f305f3c03fc0383407c6adc865ce5128ab928ad4f37b68e656` |
| Verifier manifest digest | `e161390f02050667d86f1910c54e475d` (pre3: 22 checks, post3: 35 checks) |
| Baseline token (7 fields) | `end date \| run id \| source fingerprint md5 \| pipeline hash \| material_shortages hash \| pipeline queue marker \| material_shortages queue marker` |
| P3 function pins (md5 of `pg_get_functiondef`, ACL `{postgres=X/postgres}`) | `factor_v1` `c4a12844a501805eae64071957319821`, `unfactor_v1` `3af465a96db556a986eb40b0f3869808`, `trim_numbers_v1` `0b8207b32216182118dcb3f7d8ff0aa1`, `compact_rows_v1` `96a74c852467db1e288362ef2bcea277`, `accepts_defaults_v1` `04494621e3617c6963ff5e79da4a0c50`, `compact_section_v1` `87a3ed2ddee4e86e2bfba2a42c0c3c13`; patched `section_v1` `4830e686700e9f1a6766746861c3243e` (all verified on production by the first apply and again by the rehearsal) |
| Production pre-image | ledger 964 rows; R3 versions `20261225100000`, `20261225110000`; `section_v1` md5 `e6ab6b3b99316d079c7c22df80ed26fe`; 0 P3 functions; rollback definitions parts 1 and 2 (6 rows) |

## 3. Verification evidence

* **Self-test:** 101 cases pass on PostgreSQL 16.16 and on 17.12. New cases cover the production conditions: upstream end times moved, read time different, `age_seconds` and `operational_health` changing, queue content changing with and without a queue refresh, and deliberate corruption of both dynamic blocks (inconsistent counts, both-gate count, empty or malformed upstream, freshness differing from the live status, wrong run id, stage totals, an appearing physical-shortage count, corrupt observed time, compact-only and no-header-only corruption with re-derived pins, missing pre-image). All earlier fail-closed cases stay (omitted, duplicated, unexpected checks, tampered manifest, wrong response paths, drifted pins, ledger, permissions, old-client behaviour).
* **Acceptance suites on both versions:** `R3_P3_COMPACTION_PASS`, `R3_P2_QUANTITIES_PASS`, `R3_P1_READINESS_PASS`, `R3_P1_ROLLBACK_PASS`.
* **Production rehearsal (rolled back, committed nothing):** `pre3` in its own transaction: `R3_VERIFY_ALL_OK`, 22 of 22, baseline `2026-12-24|108|9cbf2703ec638318f4ec6812f5addc82|9fdfd3ecbc230b9309344723f6e3bfb9|806d0d34cb551fde6235b417df588563|eb027eca98eb146bda682ab98c4c2a18|3a9ebfedac905f82d66dae208deb8755`. Then, in a later transaction that ends in `ROLLBACK`: the unchanged P3 migration text, its ledger row and its in-transaction assertions applied (ledger 965, rollback definitions 7 inside the transaction), and `post3` with that earlier-transaction baseline: **`R3_VERIFY_ALL_OK`, 35 of 35, no missing, unexpected, duplicated or failed check.** This is the real cross-transaction condition that failed on 2026-12-25. A first rehearsal with the previous freshness handling failed `P3D_material_shortages` (`UNEXPLAINED_DIFFERENCE`): that is the defect the rehearsal was for; it was fixed in the verifier before anything was proposed.
* **Production after the rehearsals (read-only):** ledger 964, R3 versions unchanged, `section_v1` `e6ab6b3b…`, 0 P3 functions, rollback definitions 6, no other active statement.
* **Hosted CI:** see section 6.

## 4. Remaining acceptance sequence (the next authorised deployment is the final attempt)

A. **Deployment (needs your authorisation, one message).**
1. Re-read production: ledger 964, pins, health, no active statement, cron failures 0.
2. `pre3` through the SQL API with the rendered verifier; require `R3_VERIFY_ALL_OK` 22 of 22; record the printed baseline line.
3. Apply the unchanged migration and its ledger row in ONE transaction with the in-transaction assertions (as on the first attempt).
4. `post3` immediately afterwards with that baseline; require `R3_VERIFY_ALL_OK` 35 of 35. Any other result: run the unchanged rollback (P3 only), verify ledger 964 and `section_v1` `e6ab6b3b…`, stop. No verifier change after the deployment.
5. Read-only server measurements for daily, weekly and monthly: size and server time of both representations (original vs `X-Report-Encoding: defaults-v1`), lossless comparison, old-client check (no header gives the original bytes).

B. **Integrated owner acceptance on the PR #682 preview** (`https://deploy-preview-682--sasv-utilities-hub.netlify.app/utilities-hub/`): daily, weekly, monthly timed; screen, PDF and infographic parity; readiness wording; interim-report qualification; RM and PM quantities and the Records-to-complete dialog; permission matrix; narrow-screen behaviour; HTTP negotiation and compressed transfer (see section 5). Only then the final merge decision and client publication (separate authorisation).

C. **P1 operational acceptance** stays an explicit open requirement: the ETL window 2026-12-26 about 05:50 to 09:20 IST (a refresh after a real source change; nothing is altered to provoke it).

## 5. Tools, access and owner-only checks (established now)

Available and tested: the SQL API for read-only and rolled-back runs; local PostgreSQL 16 and 17 for the suites; `curl` reaches the preview (HTTP 200); the built-in browser pane has been granted the preview site and loads the sign-in page; GitHub CLI for CI; Playwright and Chromium for the hosted suites.

Owner-only (I will not enter passwords or sign in for you):
1. **Sign in once** on the preview in the built-in browser pane (or tell me to use another route). After that I run the authenticated checks from the page session: header negotiation, compressed transfer bytes (`Content-Encoding`, encoded and decoded sizes) for daily, weekly and monthly, browser parse and render time, screen/PDF/infographic parity, narrow-screen layout.
2. Owner judgement of the report content and wording (readiness text, interim qualification, Records-to-complete dialog).
3. The P1 ETL-window observation (cannot be advanced by me).
4. The final merge and client publication authorisations.

Known limit: the platform service worker registration fails on deploy previews (`sw.js` fetch error in the console); it is a preview artefact and not part of this package.

## 6. Hosted CI at the exact head

Code head `a731cc7eafeb71b2a164421d83395851f4563930` and documentation head `a532c583f6a397f5b3ad8a954ec0c6ea473ea94b` (the commit that added this receipt): every hosted check passed (client, isolated on Node and PostgreSQL 16 and 17, reporting, integrated-pec, wp10-offline, explorer-chromium, contrast, hosted-provenance, header and redirect rules, Netlify deploy preview). The only later commit changes this section of this document.
