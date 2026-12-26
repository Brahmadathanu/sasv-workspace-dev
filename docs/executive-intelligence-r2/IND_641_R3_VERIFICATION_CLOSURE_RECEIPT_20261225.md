# Issue #641, R3: verification closure receipt (2026-12-25)

**Status: VERIFICATION CLOSED. P1 and P2 retained in production. P3 is NOT deployed.** Issue #641 stays open. No merge of PR #682, no client publication, no `db push`, no ledger repair, no Tally agent, no Electron release. Production was touched only by read-only queries and one rolled-back transaction. The accepted P1 and P2 implementations were not changed.

## 1. The failed result and the deviation are preserved

The first `post2` run on 2026-12-25 returned `R3_VERIFY_FAILED 1` because the verifier read the top-level `state` field instead of `data.state` of the quantities response. The implementation was correct. The verifier was corrected and re-run to `R3_VERIFY_ALL_OK` (14 checks). The owner accepted that one-time exception on the condition of this closure. Both results stay in `IND_641_R3_P2_PRODUCTION_ACCEPTANCE_RECEIPT_20261225.md`.

## 2. What changed in the verifier (items 1 to 6)

`scripts/ind-canonical-641/r3-deploy-verify.sql` was rewritten. It is plain SQL in one `REPEATABLE READ` transaction that always ends in `ROLLBACK`. The runner `r3-verify-run.mjs` fills the two tokens and exits 0 only on the exact verdict.

| Item | Result |
|---|---|
| 1 Exact manifest | 32 check ids with a phase range each (pre1 11, post1 and pre2 17, post2 21, pre3 22, post3 31). The manifest carries a pinned digest. `R3_VERIFY_ALL_OK` requires exactly one valid phase and executed ids equal to the due ids: a missing, duplicated, skipped or unexpected check fails. |
| 2 Real pins | Per phase, the md5 and ACL of every production pre-image, deployed post-image and (NULL means absent) not-yet-deployed function, and of the six preserved rollback definitions. Each stored rollback text must also match its recorded md5. Nothing is hardcoded. |
| 3 Exact ledger | The set of versions newer than `20261224150000`, with names, must equal the phase set exactly, not a row count. |
| 4 Fail closed | A check passes only when its actual value is not NULL and equals the expectation. A wrong response path, error, missing table, function, baseline value or input fails. |
| 5 P3 coverage | Both `pipeline` and `material_shortages`: original representation without the header, compaction with it (rows 20 or more), lossless reconstruction through the deployed `unfactor_v1`, and unknown or malformed headers still return the original. |
| 6 Baseline | `pre3` records `end date|run id|content fingerprint md5|pipeline md5|material_shortages md5`. `post3` requires a well-formed baseline. The original representation must equal the recorded hash unless the run id, the live content fingerprint or a recorded source change proves the source changed since. An unexplained difference fails. Compatibility is not weakened. |

## 3. Regression coverage (item 7)

`scripts/ind-canonical-641/r3-verify-selftest.mjs` builds a production-shaped fixture in a disposable local database (real P3 migration applied for the last state), derives pins from it, and checks:

* Every phase returns `R3_VERIFY_ALL_OK` on its correct state, and `pre3` prints a well-formed baseline.
* None of these returns `R3_VERIFY_ALL_OK`: wrong response path (the production defect), wrong key, mistyped section; omitted checks (including the P3 checks); a duplicated check; an unexpected check; a tampered or digest-broken manifest; missing, malformed or unreplaced baseline; a baseline hash that differs without a source change; unknown phase; wrong, missing, extra or misnamed ledger versions; function body drift; ACL drift on P2 and P3 functions; missing tables and functions; inactive cron; changed throttle; privilege leaks on the rollback and event tables; tampered, missing or wrong rollback definitions; a non-procurement account receiving quantities; never-compacting, always-compacting, row-dropping, one-section-only compaction, header-ignoring behaviour (each with pins re-derived so only the behavioural checks can catch it); a truncated script; a phase run against the wrong state.
* Positive controls: a differing baseline is accepted only when the source demonstrably changed (run id, fingerprint, recorded change).

Result: **68 passed, 0 failed on PostgreSQL 16.16 and 68 passed, 0 failed on PostgreSQL 17.12.** The six P3 function pins in the verifier equal the md5 values produced by the real P3 migration on both versions. The `section_v1` post-P3 pin comes from the rolled-back production dry run and is confirmed at deployment by `post3`.

## 4. Corrected `post2` against production (item 8)

Read-only, one `REPEATABLE READ` transaction, rolled back, using the verifier text with the phase set to `post2` (the final listing statement was replaced by a single result row for transport; the verdict logic is unchanged):

`phase post2, verdict R3_VERIFY_ALL_OK, checks_run 21, checks_required 21, missing [], unexpected [], duplicated [], failed []`. All 21 checks (K00 to K04, I01 to I04, R01, T01, F11 to F16, F31 to F34) were executed and passed. That confirms the exact ledger set (`20261225100000`, `20261225110000`), all P1 and P2 post-image pins, the six rollback definitions with intact text, the status contract (32 keys), throttle 600/300 with its constraint, cron jobs 81 and 82 active, event table shape, control health, owner quantities with run id equal to the control row, WITHHELD with no data for a non-procurement probe account, and populated RM and PM counts. P1 and P2 are healthy. No planner failure or timeout was induced.

## 5. Verifier pin and CI (item 9)

* Verifier `scripts/ind-canonical-641/r3-deploy-verify.sql`: git blob `260e99516a6003f45162007036ad8f88107693a5`, LF sha-256 `2f88d9cc2058893b839523a2107aa949c8124a0aa392cf1df2d98ad5bf2156cf`, pinned in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs`. It replaces the earlier pins `323f1b73…` and `74356c66…`.
* Code head verified by hosted CI: `e0466dd2a31a8ed43a64c4663ec2bebf252b94c7`. The CI table is in section 7 and the closing note.

## 6. Readiness for P3

Ready for an owner decision. P3 (`20261225120000`) is unchanged and not applied. Required sequence when authorised: `pre3` (record the baseline line), apply, `post3 --baseline "<line>"` immediately, then the size and timing measurements in section 7 of the deployment receipt. Open operational item from P1: the ETL window of 2026-12-26 (about 05:50 to 09:20 IST) is still to be observed.

## 7. Hosted CI at the exact code head e0466dd2

All 13 required checks passed: client, contrast, integrated-pec, isolated, isolated (16), isolated (17), reporting, wp10-offline, explorer-chromium, hosted-provenance, the Netlify deploy preview, header rules and redirect rules (pages-changed was skipped by design). The eight GitHub workflows for that commit all concluded success (inventory readiness, Periodic Reporting client suite, EI reporting and C1 regression, PEC integrated browser acceptance, periodic reporting server acceptance, WP10 G2 offline verification, WP11 contrast, WP12 provenance). This receipt and the status page were added in a documentation-only commit after that head; no code or pin changed in it.
