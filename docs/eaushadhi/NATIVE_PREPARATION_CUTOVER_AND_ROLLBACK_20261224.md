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
* `v_eaushadhi_server_readiness_v1` definition, options and grants match the reviewed image; the new `v_eaushadhi_product_identity_v1` has no client grant.
* **Row preservation:** per-table row counts and row-level SHA-256 of every pre-existing regulatory table equal the pre-deployment capture (the data-preservation script defines the comparison); 931 dossiers remain (of which 798 still lack classification terms and are reported as blockers, not altered).
* Product 262: its blockers and restrictions are unchanged.
* Edge: both functions ACTIVE, `verify_jwt` true, deployed source hash equals the repo blob.

## 4. Rollback plan

* **Before any native manual data exists** (nothing written through the new paths): restore the recorded preimages (function bodies, readiness view, policies) from the preflight capture and deploy the previous Edge versions; drop the added objects.
* **After native manual rows exist:** never restore a NOT NULL constraint or the old import dependency — that would destroy or reject legitimate rows. Roll **forward**: keep all tables, columns (`line_origin`, the four `selected_*_term_id` columns) and constraints; if the new behaviour must be paused, switch the affected functions to read-only by revoking client execute on the write RPCs (one reviewed statement per function), leaving all rows readable and auditable.
* Edge functions can always be redeployed to the previous version independently; with enforcement ON the previous versions would not check responsibility, but the SQL recorders still do.
* Enforcement OFF is available to the owner at any time as a compatibility valve; it is audited.
* Nothing in a rollback deletes historical audit or evidence revisions.
