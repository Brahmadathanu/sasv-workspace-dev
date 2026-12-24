# Maintenance issue: 143 production migration-ledger versions have no repository file

**Status:** open, deliberately not remediated during the native preparation cutover. Recorded 2026-12-24.

**Symptom.** `supabase db push --linked --dry-run` (CLI 2.48.3) stops with "Remote migration versions not found in local migrations directory" even with all 868 migration files of `main` present. 143 versions in `supabase_migrations.schema_migrations` (959 rows before the cutover, 960 after) have no file in the repository; they lie between `20260901144319` and `20261223193000`. `supabase migration list --linked` works and showed only `20261223210000` as local-only.

**Why it matters.** The CLI cannot dry-run or push to this project until the ledger and the repository are reconciled. The cutover therefore used the approved atomic psql route.

**Not to be done as a shortcut.** Do not run `supabase migration repair --status reverted`, `supabase db pull`, delete or edit ledger rows, or add placeholder migration files. Any reconciliation needs its own reviewed plan (identify each version's origin, e.g. applied directly or via the dashboard/MCP; then decide per version whether to add the real file or document it).

**Evidence the cutover left it untouched.** Digest over every ledger row other than `20261223210000` is `f035311dd79e4c669414cf238c061e17` before and after.
