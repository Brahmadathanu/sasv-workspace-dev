# PR #122 reconciliation (EA-SERVER-FINAL, 2026-12-20)

PR #122 (`28ca7e22…`, unmerged) carried nine WP-07 historical SQL files. Each was compared with the **live migration
ledger** (`supabase_migrations.schema_migrations`, read-only SELECT) on 2026-12-20.

| Version (== live version) | Name | Result |
|---|---|---|
| 20261025163252 | wp07_ux1_2_worklist_classification | statement MD5 equals live; PR bytes identical |
| 20261025173239 | wp07_ux1_four_eyes | equal; identical |
| 20261026133841 | wp07_ux2_stage_review_state | equal; identical |
| 20261027135522 | wp07_ux3_bulk_seed_review_rows | equal; identical |
| 20261027161124 | wp07_ux4_saved_for_review_by | equal; identical |
| 20261029141456 | wp07_pkg2_correction_note_separator | equal; identical |
| 20261029141512 | wp07_pkg3a_portal_entry_gate | equal; identical |
| 20261029144643 | wp07_pkg1_portal_option_capture_load | **PR copy contains 4 CR bytes (102,253 B); live statement is 102,249 B.** The CR-free copy equals live and is registered (`.gitattributes` forces LF on migrations). |
| 20261031102139 | eaushadhi_ux9_bulk_source_reference | equal; identical |

Version numbers equal the live versions; file names equal the live ledger names. None of the nine existed on `main`. They
are registered here **unexecuted** (history only; they are already applied live) and gated by
`live-md5-manifest.tsv`, which the regression runner re-checks before every run.

Not mergeable as-is from #122: the pkg1 file's CR bytes (would not match the live checksum if a tool normalised EOLs
differently). Related provenance gap (not fixed here, out of scope): ≈52 live e-Aushadhi/WP-07 migrations from September
2026 are absent from the repository under their live versions (the repo holds differently-timestamped equivalents), so the
production schema is **not replayable from the repository**; this is why the regression uses structural stand-ins.

## How PR #122 can be retired
1. Merge this branch (it supersedes #122's nine SQL files byte-for-byte, with the pkg1 CR correction).
2. Compare #122's eleven documentation files with `docs/eaushadhi/wp07/` and carry across anything still wanted (the
   package did not alter them).
3. Merge prerequisite: the WP-10 G2 supabase-path guard (`scripts/wp10-g2-safeguards`) must first gain an approved e-Aushadhi server lane for the registered blobs (see `SERVER_FINAL_REGRESSION_20261220.md`); it rejects the same files in #122.
4. The owner then closes #122 as superseded. This package did not merge, close, rebase or comment on #122.
