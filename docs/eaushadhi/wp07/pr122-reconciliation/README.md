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
| 20261029144643 | wp07_pkg1_portal_option_capture_load | statement MD5 `31e8cf47…` equals live; the PR #122 git blob (`1f43d13f…`, 102,253 bytes, 0 CR) is identical to the repo blob. (An earlier note here claiming '4 stray CR bytes' was wrong: 102,249 is the *character* count — the file holds two U+2013 en-dashes, +2 bytes each. There never was a CR or EOL difference.) |
| 20261031102139 | eaushadhi_ux9_bulk_source_reference | equal; identical |

Version numbers equal the live versions; file names equal the live ledger names. None of the nine existed on `main`. They
are registered here **unexecuted** (history only; they are already applied live) and gated by
`live-md5-manifest.tsv`, which the regression runner re-checks before every run.

All nine PR #122 files are byte-identical to live; none needed correction. Related provenance gap (not fixed here, out of scope): ≈52 live e-Aushadhi/WP-07 migrations from September
2026 are absent from the repository under their live versions (the repo holds differently-timestamped equivalents), so the
production schema is **not replayable from the repository**; this is why the regression uses structural stand-ins.

## Final manifest (closure continuation)
`live-md5-manifest.tsv` now lists **16** rows (9 PR #122 files, 5 recovered table creators, 2 foundation creators); the regression
runner reports 16/16 byte-identical to the live statement MD5. The two foundation files are registered, not executed.

## How PR #122 can be retired
1. Merge this branch (it supersedes #122's nine SQL files byte-for-byte).
2. Compare #122's eleven documentation files with `docs/eaushadhi/wp07/` and carry across anything still wanted (the
   package did not alter them).
3. The WP-10 G2 approved e-Aushadhi server lane (branch + exact blob pins) is part of this branch; PR #122 must not be merged separately and is not closed by this work.
4. The owner then closes #122 as superseded. This package did not merge, close, rebase or comment on #122.
