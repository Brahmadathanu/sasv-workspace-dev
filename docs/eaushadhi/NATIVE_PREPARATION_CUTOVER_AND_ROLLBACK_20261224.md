# E-Aushadhi native preparation — coordinated cutover and rollback plan (prepared 2026-12-24, NOT executed)

Status: **preparation only.** Nothing here is authorised until independent final acceptance of the exact server head. No migration, Edge deployment, role grant, enforcement switch, merge or release has been performed.

## 1. Ordered cutover (one coordinated window)

| Step | Action | Who | Verified by |
|---|---|---|---|
| 0 | Re-run the read-only preflight `supabase/tests/eaushadhi/preflight/eaushadhi_native_preparation_production_compat_readonly.sql` and the live-ledger fetch; stop if the ledger tip is not `20261223193000` or any fingerprint differs. | engineering | preflight output |
| 1 | Announce a short write freeze for e-Aushadhi preparation (ordinary writes blocked only if needed during steps 2–4). Reads and the portal are unaffected. | owner | – |
| 2 | Apply **only** `20261223210000_eaushadhi_native_manual_preparation.sql` through the exact-version Supabase CLI route (section 2). Enforcement stays OFF. | engineering | dry run lists exactly one migration; post checks (section 3) |
| 3 | Deploy BOTH Edge functions from the reviewed sources (`eaushadhi-qc-report-verify`, `eaushadhi-support-doc-verify`) with `verify_jwt = true`. The live sources do not call the responsibility wrapper; the new SQL recorders also check the actor, so ordering is: SQL wrapper exists (step 2) -> Edge deploy (step 3) -> enforcement (step 6). | engineering | `list_edge_functions`: version bumped, `verify_jwt` true; deployed source hash equals the repo blob |
| 4 | Client compatibility check: PWA and Electron 6.9.0 still use the old call shapes (12-argument Product Details save is superseded by the 16-argument form with four optional trailing term ids; legacy callers keep working because the new arguments default to null). | engineering | read-only role/shape tests |
| 5 | Owner-named role assignment (separate operation, one `rpc_eaushadhi_role_grant_set_v1` call per person and role). Every responsibility needs at least one holder before enforcement can be switched on. | owner | `rpc_eaushadhi_my_roles_v1` per user |
| 6 | Switch enforcement ON (permanent final state). OFF is only the bounded pre-assignment compatibility state. | owner | enforcement setting + audit event; a user without a role is refused (42501) |
| 7 | Lift the freeze; smoke-test one representative read-only flow per role. | owner | – |

Retirement of the unsafe optional row-version interfaces and the source-first copy happens only after every supported client (including 6.9.0) has migrated; it is not part of this cutover.

## 2. Deployment route (no SQL-connector substitution)

1. Pin the Supabase CLI to the exact version recorded in the reviewed manifest; verify `supabase --version`.
2. Create an **isolated workspace** (a clean directory containing only `supabase/config.toml` and the reviewed migration file), link it to the production project, and fetch the live migration ledger (`supabase migration list`).
3. `supabase db push --dry-run` must list **only** `20261223210000`. Any other pending or missing version aborts the cutover.
4. Apply with `supabase db push`; the migration is idempotent and its anchors are asserted (a changed production object raises before any change is kept).
5. Deploy Edge functions with `supabase functions deploy <slug>` from the same reviewed tree.

## 3. Post-deployment verification (read-only, SELECT)

* Ledger tip is `20261223210000`; `after` set contains exactly the four earlier entries plus the new one.
* Hashes of every object the migration replaces equal the reviewed post-image; ACLs equal the reviewed list (no client grant on either byte-check recorder wrapper; `rpc_eaushadhi_require_responsibility_v1` executable by authenticated and service_role only).
* `v_eaushadhi_server_readiness_v1` definition, options and grants match the reviewed image; no new view is created.
* **Row preservation:** per-table row counts and row-level SHA-256 of every pre-existing regulatory table equal the pre-deployment capture (the data-preservation script defines the comparison); 931 dossiers remain (of which 798 still lack classification terms and are reported as blockers, not altered).
* Product 262: its blockers and restrictions are unchanged.
* Edge: both functions ACTIVE, `verify_jwt` true, deployed source hash equals the repo blob.

## 4. Rollback plan

* **Before any native manual data exists** (nothing written through the new paths): restore the recorded preimages (function bodies, readiness view, policies) from the preflight capture and deploy the previous Edge versions; drop the added objects.
* **After native manual rows exist:** never restore a NOT NULL constraint or the old import dependency — that would destroy or reject legitimate rows. Roll **forward**: keep all tables, columns (`line_origin`, the four `selected_*_term_id` columns) and constraints; if the new behaviour must be paused, switch the affected functions to read-only by revoking client execute on the write RPCs (one reviewed statement per function), leaving all rows readable and auditable.
* Edge functions can always be redeployed to the previous version independently; with enforcement ON the previous versions would not check responsibility, but the SQL recorders still do.
* Enforcement OFF is available to the owner at any time as a compatibility valve; it is audited.
* Nothing in a rollback deletes historical audit or evidence revisions.

---

# Completion of the cutover package (2026-12-24 acceptance pass) — exact versions, fingerprints, manifests and executable rollback

Nothing in this section has been executed against production. Every production query used here was a single read-only `SELECT`.

## 5. Pinned tooling and reviewed source fingerprints

| Item | Value |
|---|---|
| Supabase CLI (the only version the cutover may use) | **2.48.3** (`supabase --version` prints `2.48.3`; a newer 3.8.0 exists and is deliberately NOT used: 2.48.3 is the version installed on the authoring machine and its command surface is what section 2 and 7.3 describe; the route itself has not been executed, and changing CLI version mid-cutover would be an unreviewed variable. Re-pin only by an explicit reviewed amendment of this table) |
| Production project / engine | `qhmoqtxpeasamtlxaoak`, PostgreSQL 17.4 (aarch64) |
| Migration file | `supabase/migrations/20261223210000_eaushadhi_native_manual_preparation.sql` |
| Migration git blob | `5257fda7a2fdfd6c93a18339d533fb294fc9469e` |
| Migration SHA-256 | `6b7b54094c4dcc7a0e456919143e8d8b5755a48dc049582e1fa36c83c66fd18f` |
| Migration size | 158 505 bytes (LF line endings, no BOM; no explicit transaction control; idempotent with asserted anchors) |
| Edge `eaushadhi-qc-report-verify` — reviewed source blob / SHA-256 / bytes | `b19814bc1fc55f3ed5efd5944e4a9228b8da8ae3` / `2509399bba08f5957e4cc3b954b600c1273f008a187d47e011cb4afb0ff87bbe` / 5 177 |
| Edge `eaushadhi-support-doc-verify` — reviewed source blob / SHA-256 / bytes | `20f6698aa4dd5ed4591832b9a523516808c901b1` / `f2d9ec32b31abd278eba820b4c0009bbc5104ccae3b09f729378710cee824d7e` / 8 552 |
| Previous (live) Edge sources, = `origin/main` blobs | qc-report-verify `142999f50236b6afe4885a703b09d5de710a77b3`; support-doc-verify `41b060435d76ba8d13c508b8244988d6bcd84093` |
| Live Edge deployments before cutover | `eaushadhi-qc-report-verify` ACTIVE v1, `verify_jwt` true, bundle (ezbr) SHA-256 `5a2f80ecad8a3344efac75ef26f7f79d1a80d4719202c46e42db686177857fde`; `eaushadhi-support-doc-verify` ACTIVE v2, `verify_jwt` true, bundle SHA-256 `bb0dd86924100e48f05a49c57a4df3129acdc13164af8a8c06dc7b0081996657` |
| Ledger tip before cutover | `20261223193000` |

The Edge bundle (ezbr) hash is a hash of the platform's compiled artefact and cannot be compared with a repository blob; the cutover therefore records (a) the repository blob/SHA-256 above for the reviewed source and (b) the bundle hash before and after (it must change for both functions after deployment and `verify_jwt` must remain true). Both functions live in directories containing only `index.ts` (no import map, no config entry; `supabase/config.toml` is not changed by this branch).

Recompute every value above at the exact accepted head with `node scripts/eaushadhi-native-prep-s6-manifest.mjs json` (blobs, SHA-256 and sizes of every `supabase/` path) and `git show HEAD:<path> | sha256sum`.

## 6. Image fingerprints (pre-image and post-image verification manifests)

* **Definition.** `scripts/eaushadhi-sql/native-preparation-image-fingerprint.sql` — one read-only SELECT. Scope: every function, view, trigger, table (columns, non-NOT-NULL constraints, indexes, ACL) and policy in schemas `public` and `regulatory` whose name contains `eaushadhi`, plus `regulatory.source_composition_line` and `regulatory.formulation_version`. Function fingerprint = md5(source, config, security definer, volatility, argument list, result, sorted ACL).
* **Reviewed manifest.** `docs/eaushadhi/native-preparation-rollback/image_manifest.tsv` — `PRE` lines (the reduced production-faithful catalog before the migration) and `POST` lines (after it), produced by `scripts/eaushadhi-server-image-roundtrip.mjs`: base lines are the PostgreSQL 17 values (production is 17.4); `PRE@N`/`POST@N` lines override single objects whose catalog deparse differs on PostgreSQL N (16 in CI, 19 for local authoring).
* **Executable verification SELECTs (generated from the manifest, read-only, single statement):**
  * `docs/eaushadhi/native-preparation-rollback/verify_production_pre_image_readonly.sql` — run at cutover step 0 and after any rollback.
  * `docs/eaushadhi/native-preparation-rollback/verify_production_post_image_readonly.sql` — run at step 2 after the migration.
  * Output columns `expected, missing, differs, extra, live_objects, detail`.
* **What changes (PRE → POST):** 32 existing functions replaced, 2 functions removed (the 12-argument `rpc_eaushadhi_product_review_save` and the 8-argument `rpc_eaushadhi_correct_working_source_line`), 4 tables altered (`eaushadhi_product_review`, `eaushadhi_role_grant`, `formulation_version`, `source_composition_line`), 1 view replaced (`v_eaushadhi_server_readiness_v1`), 41 functions, 1 table (`eaushadhi_responsibility_setting`) and 3 triggers added.

### 6.1 Production pre-image result (2026-12-24, SELECT only)

The reviewed PRE image was compared with live production:

* Of the **39 objects the migration changes or removes**, all 39 exist in production; **all 34 functions** (32 replaced + 2 removed) and the `eaushadhi_product_review` table **match the reviewed pre-image fingerprint byte for byte** (this includes the production QC wrapper `prosrc` md5s `47c056dd…`/`9015f9a4…` recorded earlier and the readiness view definition md5 `452eabf6…`).
* The remaining 3 modified tables (`eaushadhi_role_grant`, `formulation_version`, `source_composition_line`) and the readiness view do **not** fingerprint-match the reduced test catalog. This is expected and reviewed: the test catalog carries only the columns, indexes and constraints the suites need, while production carries more (and PostgreSQL 19, used for local authoring, deparses view text differently from 17). The migration alters these objects surgically (add column / add constraint / add index / `create or replace view`) and asserts its anchors; the rollback restores the view from its original reviewed source text. Production facts the rollback and the migration depend on were read directly: `source_import_id` is NOT NULL, `line_origin` is absent, the `match_status` check lists exactly UNMATCHED, AUTO_MATCHED, REVIEW_REQUIRED, VERIFIED, REJECTED, the role-grant `role` check lists exactly VERIFIER and APPROVER, the four term columns are absent, and the responsibility-setting table is absent.
* Production holds 75 further in-scope objects that the reduced test catalog does not model (worker/run/QC-preparation RPCs and tables); none is touched by the migration. Twelve unmodified functions reproduced in the test catalog differ from production only in comments, whitespace or ACL (verified by whitespace- and comment-normalised md5 for the eight with source differences); none is replaced by the migration.
* **Production capture for cutover step 0 / rollback comparison:** `docs/eaushadhi/native-preparation-rollback/production_pre_image_capture_20261224.tsv` — per-kind digests over all 269 in-scope production objects (156 functions, 26 tables, 61 triggers, 24 policies, 2 views) and the fingerprint of each of the 39 changed objects. At step 0 the same SELECT must reproduce this file exactly (otherwise production drifted: stop). After a rollback it must reproduce it again.

### 6.2 Production post-image acceptance (step 2, after the migration)

Run `verify_production_post_image_readonly.sql` and the capture SELECT again. Acceptance: for the 34 functions the migration replaces or adds the fingerprints equal the POST manifest values from the CI PostgreSQL 17 run; the added objects (41 functions, 1 table, 3 triggers) are all present; the removed functions are absent; no object outside the 39 changed ones changed (digest per kind differs from the capture only through the added objects). Tables and the view are accepted on the structural checks in section 3, because their fingerprints depend on production-only columns and on the engine version.

## 7. Executable rollback

### 7.1 Before any native data exists (pre-data rollback; one transaction)

File: `docs/eaushadhi/native-preparation-rollback/rollback_to_pre_image_pre_data_only.sql` (SHA-256 recorded in the receipt; generated by `scripts/eaushadhi-sql/generate-native-preparation-rollback.py` from the PRE and POST images; 243 statements).

* **Guards (the script refuses and changes nothing)** if any of these exist: a source composition line that is not an IMPORT line; a populated `selected_*_term_id` column; a grant of any of the six new responsibility roles; enforcement switched on; a WORKING_DRAFT formulation revision. Message prefix `ROLLBACK_REFUSED`.
* **Then, atomically:** drops the 3 added triggers and 41 added functions and the table `eaushadhi_responsibility_setting`; restores the readiness view from its original reviewed source text; drops the four term columns, the two added indexes and `line_origin`; restores NOT NULL on `source_import_id`, the original `match_status` and role checks; drops and recreates the 32 replaced and 2 removed functions from their pre-image definitions with their exact ACLs.
* **CI proof (every run, PostgreSQL 16 and 17):** `scripts/eaushadhi-server-image-roundtrip.mjs` builds PRE and POST in disposable databases, runs this script on POST and asserts the fingerprints equal PRE, then proves it refuses when enforcement is on, when a responsibility role is granted and when a native composition line exists.
* **Order inside the freeze window:** (1) run `psql "$PROD_DIRECT_URL" -v ON_ERROR_STOP=1 -f rollback_to_pre_image_pre_data_only.sql` (the file carries its own begin/commit; any error aborts and leaves production unchanged); (2) immediately redeploy the previous Edge sources (7.3); (3) verify (7.4).

### 7.2 After native data exists: roll forward only

Never restore a NOT NULL constraint or the old import dependency; that would reject or destroy legitimate native rows. Instead keep tables, columns and constraints, set enforcement as required (the setting can be switched OFF by the owner at any time; audited), and if a write path must be paused revoke client `EXECUTE` on that RPC with one reviewed `revoke execute on function … from authenticated, anon;` per function, leaving all rows readable and auditable. Evidence revisions and audit events are never deleted.

### 7.3 Edge functions (independent of the SQL)

From a clean checkout of the previously live sources (`git show origin/main:<path>` blobs above) in an isolated workspace containing only that function's `index.ts`:

```powershell
supabase functions deploy eaushadhi-qc-report-verify --project-ref qhmoqtxpeasamtlxaoak
supabase functions deploy eaushadhi-support-doc-verify --project-ref qhmoqtxpeasamtlxaoak
```

(`verify_jwt` stays true because `--no-verify-jwt` is not passed.) A redeploy creates new versions (v2 and v3) holding the old source; afterwards confirm with `list_edge_functions` that both are ACTIVE with `verify_jwt` true and that the working files hash to the previous blobs.

### 7.4 Verification after a rollback

1. Run the capture SELECT of section 6.1; it must equal `production_pre_image_capture_20261224.tsv` exactly.
2. Section 3 checks (ledger entry for `20261223210000` is removed with `supabase migration repair --status reverted 20261223210000` only after the SQL rollback committed, one reviewed command).
3. Product 262 and the 931 dossier rows unchanged; row counts equal the pre-deployment capture.

## 8. Cutover acceptance checklist (all must hold before step 5)

1. Step 0 capture equals `production_pre_image_capture_20261224.tsv`; ledger tip `20261223193000`.
2. Dry run lists exactly `20261223210000`; applied migration blob/SHA-256 equal section 5.
3. Post-image checks (6.2) and section 3 pass; Edge bundle hashes changed; `verify_jwt` true.
4. Responsibility enforcement still OFF until the owner has assigned roles (section 1, steps 5 and 6).
