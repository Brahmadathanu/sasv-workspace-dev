# E-Aushadhi native preparation — atomic psql cutover procedure (alternative to `supabase db push`)

Prepared 2026-12-24. **Nothing in this document has been executed against production.** It amends section 2 of `NATIVE_PREPARATION_CUTOVER_AND_ROLLBACK_20261224.md` only for the migration step; every other step, fingerprint, safeguard and the rollback plan of that document stand. Responsibility enforcement stays OFF; no role is assigned; no backfill; no portal operation; no client change.

## 1. Why the CLI route cannot be used

`supabase db push --linked --dry-run` (CLI 2.48.3) refuses before listing anything: the production ledger (`supabase_migrations.schema_migrations`, 959 rows) holds **143 historical versions that have no file in the repository** (`20260901144319` … `20261223193000`). The CLI's remedy is to mark them reverted and `db pull`, i.e. to rewrite 143 ledger rows. That is not part of this cutover and is refused. **Separate maintenance issue (not remediated here):** "143 production migration-ledger versions have no repository file; the CLI cannot dry-run or push against this project until reconciled." `supabase migration list --linked` itself works and shows `20261223210000` as the only local-only version.

## 2. Native ledger structure and registration semantics (read-only, production, 2026-12-24)

`supabase_migrations.schema_migrations` (owner `postgres`, no ACL, no triggers): `version text NOT NULL` (primary key), `statements text[]`, `name text`, `created_by text`, `idempotency_key text` (unique), `rollback text[]`. The three most recent production rows (`20261222190036`, `20261223190000`, `20261223193000`) have `name` set and `statements`, `created_by`, `idempotency_key` NULL. The CLI derives `version` and `name` from the file name (`<version>_<name>.sql`). The registration written here is therefore exactly `(version = '20261223210000', name = 'eaushadhi_native_manual_preparation')`, all other columns NULL — the same shape as the latest accepted rows; no historical row is touched.

## 3. The atomic apply script

`scripts/eaushadhi-sql/native-preparation-atomic-apply.sql` runs **one transaction** under `ON_ERROR_STOP`:

1. `begin`, `lock_timeout 15s`, `statement_timeout 15min`, and `LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE` (no concurrent ledger writer).
2. **Preconditions (any failure raises `ATOMIC_APPLY_REFUSED` and nothing is applied):** `20261223210000` is not already registered; the ledger tip is exactly `20261223193000` and older than the new version; the five per-kind digests over all 269 in-scope objects equal the reviewed production capture (`156 functions 8a79fed4…`, `24 policies 90fb2554…`, `26 tables c8ff97d7…`, `61 triggers e20301e9…`, `2 views d65da775…`); the responsibility-setting table is absent.
3. `\i` of the **unmodified approved migration file** (verified below to contain no transaction control, `CONCURRENTLY`, `CREATE EXTENSION`, `ALTER SYSTEM`, `VACUUM`, session-level `SET`, or psql meta-commands).
4. `INSERT` of the ledger row.
5. Postconditions: exactly one ledger row and it is the tip; the new objects exist; `eaushadhi_responsibility_enforced_v1()` is false; no role grant outside VERIFIER/APPROVER exists. Then `commit`.

Any error stops psql with the transaction uncommitted; the connection closing rolls back **both** the migration and the ledger row. Transaction pooling is not used: the runner connects to the **session** pooler (port 5432).

Migration source check (approved blob `5257fda7…`, SHA-256 `6b7b5409…`, 158 505 bytes, 1 736 lines): a grep for `begin;`, `commit;`, `rollback;`, `concurrently`, `create extension`, `alter system`, `vacuum`, `set session`, `alter database`, `\i`, `\copy` finds nothing; the only `set` lines are `UPDATE … SET` inside function bodies.

## 4. Rehearsal evidence (disposable PostgreSQL only)

`scripts/eaushadhi-server-cutover-rehearsal.mjs` builds the production-faithful pre-image and a ledger with production's exact table shape, then (25 checks incl. historical-ledger tamper refusal and the atomic rollback; CI on PostgreSQL 16 and 17):

| Case | Result |
|---|---|
| Successful apply | exit 0, `COMMITTED`; ledger 4 → 5 rows, tip `20261223210000`, row = version + name, other columns NULL; migration objects exist; enforcement OFF |
| Duplicate version | script refused (`already registered`), ledger byte-identical; a plain second INSERT is also refused by the primary key |
| Ledger-tip drift | refused, nothing applied |
| Pre-image drift (altered digest, and a real column added to a table) | refused, nothing applied |
| Failing migration (`select 1/0` appended) | error; migration objects absent and ledger unchanged (both rolled back); no `COMMITTED` |
| Ledger registration fails after the migration was applied (blocking trigger) | error; the already-applied migration is rolled back too |

## 5. Execution procedure (after independent approval and the owner's written freeze confirmation)

All production statements before step 3 are single read-only SELECTs through the existing connector.

1. **Freeze.** The owner confirms the e-Aushadhi preparation write freeze is in effect. **It stays in effect until both Edge deployments and every production acceptance check are complete**, and is lifted only by the owner after the receipt.
2. **Re-verify immediately before applying (assistant, read-only):** `origin/main` and the three approved blobs/SHA-256 in the workspace; the five production digests; ledger tip, row count and a **complete-ledger digest** (every row: version, name, statements, created_by, idempotency_key, rollback), and absence of `20261223210000`; the row-preservation capture (`native-preparation-production-row-fingerprint.sql`, 59 tables) as the pre-image; Edge versions/bundle hashes. Any difference stops the cutover.
3. **Apply (owner, own terminal; the password is typed into psql only)** with `run-native-preparation-cutover.ps1` (command supplied at execution time with the verified hashes). The runner re-hashes the migration and both Edge sources and the apply script before connecting.
4. **Interpret the outcome by production state, never by exit code alone.** `ATOMIC_APPLY_REFUSED` / `ATOMIC_APPLY_POST` errors occur before COMMIT and leave production unchanged. A **non-zero exit without such a message, a lost connection, or a hung session is ambiguous** (the connection may have dropped around COMMIT): do **not** retry; the assistant verifies read-only whether the ledger row `20261223210000` exists and whether the migration objects exist. Exactly one of the two without the other is impossible by construction (single transaction); both present = committed (continue with step 5), both absent = not committed (diagnose, then a fresh full pre-check and a new run).
5. **Post-image (assistant, read-only):** the ledger now equals the pre-image ledger plus exactly the one new row (complete-ledger digest over every other row identical; 959 → 960 rows); `verify_production_post_image_readonly.sql`; digest capture (changed objects only; every other object unchanged); row-preservation capture equals the pre-image; enforcement OFF and no new role grants; security advisors and ACL checks; readiness smoke (licensed products' readiness rows resolve; product 262 unchanged); client call-shape compatibility (the legacy 12-argument call shape resolves to the 16-argument function through its defaults).
6. **Edge (assistant, CLI 2.48.3, JWT verification stays on):** from the workspace, no Docker on the machine: `supabase functions deploy eaushadhi-qc-report-verify --project-ref qhmoqtxpeasamtlxaoak --use-api`, same for `eaushadhi-support-doc-verify`. Never `--prune`, never `--no-verify-jwt`. Verify both ACTIVE, `verify_jwt` true, new bundle hashes.
7. **Receipt and canonical source.** The consolidated production acceptance receipt and the reviewed tooling are committed on `claude/eaushadhi-native-cutover-tooling` and enter `main` only through the normal reviewed pull request (the tooling is not copied anywhere else; the workspace holds only the approved migration and Edge sources).

**Stop rules.** Any unexpected migration, hash/fingerprint mismatch, production drift, refusal, deployment failure or failed post-check stops the cutover at that step. After a commit, a failed post-check is handled by the rollback plan with the owner's decision.

## 6. Rollback of this route (atomic)

`docs/eaushadhi/native-preparation-rollback/rollback_to_pre_image_pre_data_only.sql` is one transaction that (after its native-data guards) restores every object **and deletes the one ledger row** `20261223210000` in the same transaction; the deletion raises `ROLLBACK_LEDGER` unless exactly that one row is deleted, which aborts the whole rollback including the object restoration. It is generated by `generate-native-preparation-rollback.py` and rehearsed in CI (`eaushadhi-server-cutover-rehearsal.mjs` cases 6 and 7: object digests return to the pre-image, the ledger returns to its pre-image, and a blocked ledger deletion leaves the migration fully in place). Historical rows are never modified; the CLI-style repair is never used. Run it only after the owner decides to roll back, with the same exit-code discipline as step 4.

## 7. Fingerprints of the executable tooling

See the receipt for the exact commit; hashes are of the files as committed: `scripts/eaushadhi-sql/native-preparation-atomic-apply.sql`, `scripts/eaushadhi-sql/run-native-preparation-cutover.ps1`, `scripts/eaushadhi-sql/native-preparation-production-row-fingerprint.sql`, `scripts/eaushadhi-server-cutover-rehearsal.mjs` (recomputed and recorded in the approval request).
