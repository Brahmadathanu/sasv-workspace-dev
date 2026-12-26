# Issue #641, R3 P3: deployment attempt, verification failure and rollback (2026-12-25)

**Outcome: P3 (`20261225120000`) was applied, FAILED its `post3` verification, and was rolled back as the authorisation requires. P3 is NOT in production. P1 and P2 are preserved. The verifier was not modified.** Issue #641 stays open. No merge, no client publication, no `db push`, no ledger repair, no Tally agent, no Electron. Steps 6 to 11 of the authorisation were not run because progression stopped at the failed step 5.

## 1. Sequence (UTC, project `qhmoqtxpeasamtlxaoak`)

| Step | Result |
|---|---|
| Pins | Migration LF sha-256 `1efe13af…3af0`, rollback `5d83b2c2…4e11`, verifier `2f88d9cc…56cf` all equal the authorised values; repository head `220e4d44`. |
| Health (10:10) | PostgreSQL 17.4; ledger 964, latest `20261225110000`; 0 active statements, 0 waiting locks, 0 long transactions, no queued or running ETL job, 0 cron failures since P1; control run 108, 0 failures, `CURRENT`; rollback definitions parts 1 and 2 only. |
| `pre3` | `R3_VERIFY_ALL_OK`, 22 of 22 checks, 0 missing, 0 unexpected, 0 duplicated, 0 failed. Baseline `2026-12-24|108|9cbf2703ec638318f4ec6812f5addc82|7321e560021fcca44de88962d12f2fa6|f86b296dc9d9d3f0d85e59aa2dbe7c72`. |
| Apply | One transaction: migration text, ledger row, assertions (ledger 965, exact R3 set, 7 rollback rows, `section_v1` equal to the pinned post-image), COMMIT. Succeeded. |
| `post3` | **`R3_VERIFY_FAILED`**, 31 of 31 checks executed, 29 passed, 2 failed: `P3D_pipeline` and `P3D_material_shortages` returned `UNEXPLAINED_DIFFERENCE`. All pin, ledger, rollback-definition, no-header (ORIGINAL), header (COMPACT), lossless reconstruction (LOSSLESS, both sections) and malformed-header (ORIGINAL) checks passed. |
| Rollback | The stored `r3-compaction-641-rollback.sql` logic, atomically with the ledger delete: `section_v1` restored to the captured P2 image (md5 and ACL verified), the six P3 functions dropped, part 3 row deleted, ledger back to 964. Assertions passed. |
| After | Ledger 964 (`…100000`, `…110000`); `section_v1` md5 `e6ab6b3b…` (P2 image); quantities and tick functions at their pins; 0 P3 functions; rollback definitions 6 (parts 1 and 2); control run 108, 0 failures; 0 active statements; 0 cron failures. P3 was live for about two minutes; no client sends the encoding header, so no caller received a compact document. |

## 2. Cause of the `post3` failure (read-only evidence, P3 absent)

The failing check compares the md5 of the original representation read at `pre3` with the one read at `post3`, and excuses a difference only when the readiness run id, the live content fingerprint or a recorded source change moved. None moved (run 108, same fingerprint). The difference is real but is not caused by P3: with P3 removed and P2 in place, three separate read-only transactions about 30 seconds apart gave three different pipeline hashes (`54da07c0…`, `0897914d…`, `3674e2ca…`) and different `material_shortages` hashes, while the 3 reads inside one transaction were identical. Field-level comparison of two such reads showed the differences confined to `pipeline.active_queue_coverage` and `material_shortages.independent_material_evidence` (live queue evidence); every row field, `total_rows`, `coverage`, `cost_reference` and the other sections' fields were identical. So the report document contains live queue figures that change between transactions independently of the readiness run, and the verifier's source-change accounting (run id, fingerprint, recorded change) does not cover them. This is a defect in the verifier's baseline comparison design, not evidence of an incompatibility in P3. It cannot be proven from this attempt alone that P3 is lossless against the baseline, and per the authorisation it is not accepted on partial evidence.

## 3. What is not yet shown

Items 6 to 11 of the authorisation (header and no-header behaviour beyond the `post3` checks, row counts and totals comparisons, daily, weekly and monthly size and time, HTTP negotiation, compressed transfer, integrated preview checks, client compatibility) were not run. The in-transaction `post3` checks that did pass (no header returns the original, unknown and malformed headers return the original, the explicit header returns the compact form, and reconstruction equals the original for both sections) are evidence, not acceptance.

## 4. What a retry needs (not done, needs a new authorisation)

* A corrected P3D design that is valid on a live source: compare the stable parts of the original representation (rows, totals, coverage, cost reference and every field except the two live queue-evidence blocks) against the baseline, and prove the live blocks in the same snapshot (original versus reconstruction, already done by `P3C`), instead of relying on a hash of the whole section. The 68-case self-test would gain cases for live-volatile fields.
* The migration and rollback are unchanged and need no change.
* Re-run `pre3`, apply, `post3` with the new verifier hash, then items 6 to 11.
