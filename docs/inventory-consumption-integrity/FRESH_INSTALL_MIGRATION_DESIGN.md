# Clean-install design for production-state-dependent migrations

## Finding
Four applied corrections assert exact production populations and `RAISE EXCEPTION` otherwise, so `supabase db reset` stops at the first of them on an empty database: `20261211095115` (R45, 284 evidenced lines), `20261211120000` (item 251), `20261211150000` (Red/White) and `20261211170000` (tracked groups, aborts when the population is not exactly 21/24/28). `20261211160000` (spray) is fresh-safe: its structural part is unconditional and its data step runs only when matching lines exist.

## Constraint
Registered statements in `supabase_migrations.schema_migrations` and the pinned SHA-256 of each file must stay exactly as applied. A fresh-install fix therefore cannot edit those bytes without recording drift.

## Recommended design (not applied; needs reviewer sign-off because it touches pinned files)
1. Keep every applied file byte-identical (registry and pin unchanged).
2. Add `supabase/fresh-install/` containing, for each of the four non-fresh-safe versions, a fresh-install twin with the same version and name and a leading guard `IF NOT EXISTS (<production signature>) THEN RAISE NOTICE 'production-state migration skipped on a database without the evidenced population'; RETURN; END IF;` followed by the original body; the structural part of R45 (resolver anchor text) stays in the twin so the resolver guard holds on new databases.
3. A script `scripts/fresh-install-overlay.mjs` builds the migration directory for a disposable database by replacing those four files with their twins; production and `supabase db push` keep using `supabase/migrations`. Add the overlay to `sasv-inventory-readiness` together with a check that every twin differs from its original only by the guard.
4. Do not mark any migration as applied.

Alternative: amend the four files in place (smaller change, but the registered statement text then differs from the file; the sha pin and a drift manifest would both need review).

Reason this was not implemented here: both options modify or shadow pinned production-applied files, and nothing in this session can run the full migration chain on an empty database to prove the twins. Guard test `scripts/migration-eol-guard.test.mjs` is separate and already in place.
