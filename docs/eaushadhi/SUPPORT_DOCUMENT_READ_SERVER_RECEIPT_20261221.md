# E-Aushadhi support-document read — server closure receipt (21 December 2026)

Status: CANDIDATE. Isolated PG16 and PG17 regression passed (local PG16.15; CI PG16.16 and PG17.12). The exact S6 permit is wired as directed. NOT applied to production, NOT merged, NOT deployed. Programme baseline 46% retained; no work-package completion is claimed. Authority: `SUPPORT_DOCUMENT_READ_SERVER_CLOSURE_PACKAGE_20261221.md` (commit `f51a5c99ebfc80810bb943f8e66495f34178f3d6`). Owner directive honoured: one canonical source, no parallel RPC, version, wrapper, fallback or data path. The standalone proposal is withdrawn and was not implemented. Client PR #665 was not touched.

## 1. Baseline and head
- Base `origin/main`: `a0fa41a705026a103057ec17fd4557731e75ba6e` (reconciled at execution; #666 EA11 fix and #667 present).
- Branch `feat/eaushadhi-support-doc-read-20261221` = base + docs-only closure package branch (merge commit) + the implementation commit. Exact head SHA is stated in the PR description and in the PR, because a receipt cannot contain its own commit hash.
- Draft PR only.

## 2. What changed (the whole server change)
| Path | Status | Purpose |
|---|---|---|
| `supabase/migrations/20261221150000_eaushadhi_extend_product_readiness_document_detail.sql` | added (10,801 bytes, MD5 `e59487ea70c4ffb0e9908585ecbe6dd8`, git blob `d45b3bfdd6a56e8968e6c44a87285228e64e4fa3`; revised after review round 1, see section 10) | `CREATE OR REPLACE` of the existing `public.rpc_eaushadhi_product_readiness_v1(integer)` only. Version is greater than the live ledger (`20261221120100`) and the repository maximum. `supabase migration new` is not available here, so the version was chosen by hand. |
| `supabase/tests/eaushadhi/14_support_document_read.sql` | added | 92 assertions. |
| `supabase/tests/eaushadhi/15_support_document_fail_closed.sql` | added | 14 assertions: ambiguous licensed classification and malformed storage-object identity (section 10). |
| `.github/workflows/eaushadhi-server-regression-pg16-pg17.yml` | added | Hosted CI: the same runner against throw-away service containers `postgres:16` and `postgres:17` on loopback. One exact path was added to the runner's path allow-list; no gate was weakened. |
| `scripts/wp10-g2-safeguards/ei-approved-delta.mjs`, `source.test.mjs` | modified | The exact S6 closure permit (section 8). |
| `supabase/tests/eaushadhi/01_migration_acceptance.sql` | modified (+2 lines) | See section 6, adaptation A. |
| `supabase/tests/eaushadhi/08_completeness_acceptance.sql` | modified | See section 6, adaptation B. |
| `scripts/eaushadhi-server-final-regression.mjs` | modified | Candidate migration list, suite list and one exact workflow path in the path allow-list. No target, parity or disposable-cluster check was weakened. |
| `scripts/eaushadhi-server-runner-safety.test.mjs` | modified (one number, now 19 = fixture + 3 migrations + 15 suites) | See section 6, adaptation C. |
| `scripts/eaushadhi-server-closure-pin-proposal.mjs` + `.test.mjs` | added | Manifest generator (re-exports the wired permit, single authority) and 8 negative tests S1-S8. |
| `docs/eaushadhi/*` | modified/added | This receipt, `SERVER_FINAL_CONTRACT_20261220.md` amendment, WP-03, WP-08, MASTER, CHANGELOG. |

No change to `public/**`, `public/sw.js`, `main.js`, `preload.js`, `electron/**`, `supabase/config.toml`, `supabase/functions/**`, any historical migration, the Edge verifier, the inventory or summary RPC, `regulatory.eaushadhi_readiness_json_v1`, or the readiness view. `git diff --exit-code origin/main...HEAD -- public main.js preload.js electron supabase/config.toml supabase/functions` exits 0. No new function, table, view, index, grant, status or cache. No storage call, lock, download or read-triggered write.

## 3. Contract implemented
The existing response gains exactly one nested object, `attachment_status.supporting_document_detail`: `applies` (true | false | null), `available`, `unavailable_reason` (null | `SCOPE_UNCONFIRMED` | `CLASSIFICATION_UNCONFIRMED` | `CURRENT_MAPPING_CONFLICT` | `ASSET_UNAVAILABLE` | `INTEGRITY_UNAVAILABLE`), `current` (null or `asset_id`, `original_file_name`, `file_size_bytes`, `claimed_sha256`, `registered_at`, `registered_by_user_id`, `verified_at`, `verified_by_user_id`, `verified_sha256`, `verified_size_bytes`) and `history` (up to 20 historical entries with `asset_id`, `original_file_name`, `registered_at`, `superseded_at`, `last_state`). The only current state remains `attachment_status.shelf_life_support_document`.

Decisions where the package left latitude (all fail-closed or null, never invented):
- `registered_*` come only from the latest `REGISTER_SUPPORTING_DOCUMENT` audit event keyed by the product and naming the asset. A mapping row alone gives null (no fabricated provenance).
- `verified_*` (all four) are non-null only when the canonical state is VERIFIED **and** the latest `SUPPORT_DOC_BYTES_VERIFIED` event for that asset matches exactly: product, digest, size, object id and object version against the stored metadata, and `bytes_checked_at` is present. Otherwise all four are null while the state stays as the canonical function reports it; a client reads "state VERIFIED with null provenance" as "evidence unavailable".
- Both audit lookups filter on the event name and on the id inside `new_data`, so the shared `entity_key` space (product id for registrations, asset id for verifications) cannot cross products. Tested with a product whose id equals another product's asset id.
- History: non-current `SUPPORTING_DOCUMENT` mappings of the product; `superseded_at` is the first later registration event whose `replaced_asset_id` is that asset and only if the asset's own latest registration event exists, otherwise null; `last_state` is the latest trusted outcome (`VERIFIED` / `BYTES_MISMATCH`), else `REGISTERED_UNVERIFIED` when a registration event exists, else null. Order `superseded_at DESC NULLS LAST, registered_at DESC NULLS LAST, asset_id DESC`, limit 20.
- `applies` is derived from the licensed classification (`proprietary` true, `classical` false, anything else null). More than one readiness row for the product (duplicated licensed rows, identical or conflicting) makes it null and the detail `CLASSIFICATION_UNCONFIRMED` (fail closed). `SCOPE_UNCONFIRMED` is reported when the dossier is not `IN_SCOPE` (registration eligibility); the existing union population and the existing 22023 / P0002 / 42501 behaviour are unchanged.
- The snapshot is one SQL statement inside a STABLE function: readiness and document identity are read in the same snapshot.

## 4. Evidence: disposable PostgreSQL
| Item | Result |
|---|---|
| Local | PG 16.15 (Ubuntu) disposable cluster on localhost, throw-away database per run: exit 0, **471 assertions = 365 historical + 92 (suite 14) + 14 (suite 15)**, 19 files, 0 failures |
| CI, `postgres:16` service container | **PostgreSQL 16.16** (Debian): runner-safety + verifier 23/23, regression 471 assertions, 0 failures, `RESULT: PASS`; suite 14 read 5.4 ms (22 versions, 120k audit rows) |
| CI, `postgres:17` service container | **PostgreSQL 17.12** (Debian): runner-safety + verifier 23/23, regression 471 assertions, 0 failures, `RESULT: PASS`; suite 14 read 5.7 ms |
| Pre-gates (all runs) | parity 16/16 byte-identical; path allow-list passed; no existing migration edited or deleted |
| Baseline (detached `origin/main` content, before any change) | exit 0, 365 assertions, 16 files |
| Suite 14 without the migration (negative control) | fails at its first detail assertion (18 passed before it) |
| Suite 10 single-product read (n=4000) | 54-68 ms on the branch vs 48-78 ms on the baseline runs |
| Cost | `EXPLAIN (ANALYZE, BUFFERS)` of both audit predicates uses `regulatory_audit_entity_idx`, no sequential scan; no all-product reads |
| Command | `EAUSHADHI_TEST_PG_URL=<loopback disposable URL> node scripts/eaushadhi-server-final-regression.mjs` (no real credential in docs; the CI password is the fixed fixture-only service-container value) |

Suite 14 coverage: anon/PUBLIC/no-permission/null-uid denial; viewer and editor receive the identical detail and viewer cannot register; direct internal SELECT and trusted RPCs denied; null/0/negative/unknown input; Classical, Proprietary without evidence, out-of-scope, unknown and blank classification; first registration; identical replay (no row or audit change, identical response excluding `as_of`); fresh load without the PDF; verified provenance with a different registrant and verifier; replacement with the expected id; stale and missing expected id refused; superseded asset cannot be verified; mismatch, changed object, missing object, inactive; tampered events (digest, object version, product) give null provenance without altering the state; 22 versions capped at 20 in order; reactivation; no governed audit gives nulls; cross-product audit-key collision; duplicate current mappings, orphaned mapping, uninterpretable metadata (isolated, rolled back); pre-existing readiness identical to the unchanged builder for 11 states; inventory and summary carry no detail; exact key sets and no path, bucket, object id/version, idempotency key, reason or metadata in the output; one readiness function only, the exact deployed public RPC set, no extra index; 100 reads leave asset, mapping, audit, workflow, gate, dossier and storage rows unchanged; read-only transaction can call it.

## 5. Definitions, ACL and catalogue
MD5 of `pg_get_functiondef`, disposable catalog built from the historical migrations versus the production values in the package:
| Function | Production (package) | Disposable before | Disposable after |
|---|---|---|---|
| `public.rpc_eaushadhi_product_readiness_v1` | `679616bbf4501b55bf6e66450d5cfb88` | `679616bbf4501b55bf6e66450d5cfb88` | **`203bfeabb1a898b85314b59671a8e821`** (the only change; `2704da73…` in the first candidate) |
| `public.rpc_eaushadhi_register_supporting_document_v1` | `8d25b41d7a06cc31742501a31a207b23` | same | unchanged |
| `public.rpc_eaushadhi_require_permission` | `daa4d6c1f4a29de2685febe93103b3c4` | same | unchanged |
| `public.rpc_eaushadhi_support_doc_byte_check_target_v1` | `26108e2a529e749e630f43d62beba8a9` | same | unchanged |
| `public.rpc_eaushadhi_support_doc_record_byte_check_v1` | `689b0c815cab466e2efd3e5d5f71d265` | same | unchanged |
| `regulatory.eaushadhi_support_doc_record_byte_check_v1` | `e9090146c7a7d09f76f2de5deff8f104` | same | unchanged |
| `regulatory.eaushadhi_support_doc_state_v1` | `a94db3115d2f0248c7c984228d22a742` | same | unchanged |

The unchanged-production-equals-disposable match shows the historical migrations reproduce the live definitions, so the before/after difference is attributable to this migration alone. The package's own `catalog_fingerprint.sql` (225 rows) and `grants_fingerprint.sql` (164 rows) are identical before and after the revised migration. Security review: `SECURITY DEFINER`, owner, `STABLE`, `search_path = public, regulatory, extensions, pg_temp` and ACL (`authenticated` only; anon/PUBLIC revoked) are as deployed; the permission check is the first statement; there are no dynamic SQL, no new casts that can raise on stored data, and no `jsonb` blob is selected into the response.

### Rollback (a new controlled migration; never drop the endpoint; no data rollback)
Applying this restores the exact prior definition (verified here on the revised migration: MD5 `679616bbf4501b55bf6e66450d5cfb88`; catalog and grants fingerprints identical to before):
```sql
-- ROLLBACK (controlled new migration, never DROP the endpoint): restore the exact prior definition of the existing product readiness read.
-- Data is untouched (no data rollback). The restored definition MD5 (pg_get_functiondef) is 679616bbf4501b55bf6e66450d5cfb88.
create or replace function public.rpc_eaushadhi_product_readiness_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public','regulatory','extensions','pg_temp' as $f$
declare v jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if p_product_id is null or p_product_id <= 0 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: p_product_id must be a positive integer';
  end if;
  select regulatory.eaushadhi_readiness_json_v1(r) into v
    from regulatory.v_eaushadhi_server_readiness_v1 r where r.product_id = p_product_id;
  if v is null then
    raise exception using errcode = 'P0002', message = 'NOT_FOUND: product is not part of the licensed product population';
  end if;
  return v || jsonb_build_object('as_of', now());
end
$f$;

revoke all on function public.rpc_eaushadhi_product_readiness_v1(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_product_readiness_v1(integer) to authenticated;
```

## 6. Adaptations of existing tests (disclosed; no assertion weakened)
- **A. Suite 01** ("re-applying the projection migration changes no function definition"): the assertion text is unchanged. Re-running the first migration alone restores the readiness function's original body, so the ordered ledger is replayed instead: one `\ir` of the new migration was added right after it.
- **B. Suite 08, E27** ("inventory item equals product readiness response for every product"): equality is kept for every key and value except the one nested path this contract adds, which is removed from the RPC result before comparing.
- **C. `eaushadhi-server-runner-safety.test.mjs`**: the fake-psql run count 16 became 18 (fixture + 3 migrations + 14 suites). All target, path, parity and disposable-cluster checks are untouched.

## 7. Safeguards and other checks
| Check | Result |
|---|---|
| `node --test scripts/eaushadhi-server-runner-safety.test.mjs scripts/eaushadhi-server-support-doc-verify.test.mjs` | 23/23 (9 + 14); also 23/23 on detached `origin/main` |
| `node --test scripts/eaushadhi-server-closure-pin-proposal.test.mjs` | 8/8 |
| `node --test scripts/wp10-g2-safeguards/*.test.mjs` | refreshed `origin/main`: 239/239. Branch with the wired permit: **239/239** (the S6 failure is cleared). |
| `git diff --exit-code origin/main...HEAD -- public main.js preload.js electron supabase/config.toml supabase/functions` | exit 0 |
| 51 `eaushadhi-*smoke*.mjs` (live-probe, session-probe and electron-compat excluded) | identical on branch and `origin/main`: 50 pass, 1 fail (`worker-packaging`, same on both) |

## 8. S6 permit (wired as directed)
Implemented as proposed in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` (`EAUSHADHI_CLOSURE_BRANCH`, `EAUSHADHI_CLOSURE_PINS`, `eaushadhiClosureApproved`, `eaushadhiClosureScopeViolations`) and wired into the S6 test in `source.test.mjs`: exact branch, exact path, committed blob equals working-tree blob, status `A`, or status `M` only for an existing e-Aushadhi test file from exactly its recorded previous blob; `supabase/config.toml`, `supabase/functions/**`, historical migrations and every other path are never admitted; every pin must be used; nothing may be untracked; no wildcard. Negative tests S1-S8 run against the wired functions (8/8). The earlier lane for `claude/bold-wozniak-mmhuxw` is untouched. Two statements: the wiring relied on the instruction that the owner's approval stands (the request said "subject to the owner's explicit approval"); reverting the two safeguard files withdraws it. The reviewer-verified blobs are unchanged for suites 01, 08 and 14; the migration blob changed and suite 15 is new, so those two need independent re-verification.

| Path | Status | Previous blob (origin/main) | Pinned blob |
|---|---|---|---|
| `supabase/migrations/20261221150000_eaushadhi_extend_product_readiness_document_detail.sql` | A | - | `d45b3bfdd6a56e8968e6c44a87285228e64e4fa3` (was `243d9f07…`) |
| `supabase/tests/eaushadhi/01_migration_acceptance.sql` | M | `3e05e74422e08f1ff36998f050cd58628349c740` | `017cf9a4453acc2a69f72e2e0cb3dfb3159b38c6` |
| `supabase/tests/eaushadhi/08_completeness_acceptance.sql` | M | `907a4ca85085de08eab9dc111ff2d271d430d0d9` | `d87a26a8f00f5a3cab5991b18dbeea93d7e732f7` |
| `supabase/tests/eaushadhi/14_support_document_read.sql` | A | - | `c1ac980f30d6259a85291f530b65f1b1db92f4ca` |
| `supabase/tests/eaushadhi/15_support_document_fail_closed.sql` | A | - | `9b7dc573772394e7f5cd8e3d63899c1ec1bb7c2f` |

## 9. Not done / remaining (responsible actor)
1. Owner: approve or reject the S6 pins and the merge; a separate explicit approval is required for deployment.
2. PG17: done in hosted CI (section 4); nothing outstanding.
3. After an approved deployment (not performed): verify the migration ledger and the definition/ACL fingerprint (`2704da73…`), confirm the withdrawn RPC is still absent, perform a signed-in viewer and editor read of the existing readiness RPC (Proprietary without evidence gives `current` null, Classical gives `applies` false, a no-permission user is denied), confirm the verifier ACL and authorization are unchanged and that no production rows were created.
4. Client: the single final integration on #665 follows server acceptance (no session hint, no alternate read); exact S4 pins are regenerated then.
5. Operator: real PDF byte verification, changed-object fixture, Product 262 read-only reconciliation under its runbook, signed-in PWA, Electron and WP09 acceptance remain mandatory. No native Save, Update, Delete or Submit, no portal mutation enabled.

## 10. Review round 2: fail-closed verification and separately reported defects
**Fixed in the extension (my defect):** with duplicated licensed rows the existing view returns several rows per product; the first candidate then reported `CURRENT_MAPPING_CONFLICT` and `applies: true`. It still withheld identity and history, but with the wrong reason. It now reports `applies: null`, `CLASSIFICATION_UNCONFIRMED`, `available: false`, `current: null`, `history: []`, for conflicting and identical duplicates, stable over repeated reads, with every pre-existing value still equal to the unchanged builder (suite 15 section A).

**Malformed storage-object identity (suite 15 section B):** a blank object id gives `OBJECT_MISSING`; the id of another object gives `OBJECT_CHANGED`; a missing version gives `OBJECT_CHANGED`; verified metadata that disagrees with the trusted event leaves the canonical state as the existing function reports it and withholds every `verified_*`. In all of them identity is retained and no verification is claimed.

**Pre-existing defects, NOT fixed here (no parallel logic added; each needs its own authority):**
- **D1.** `regulatory.eaushadhi_support_doc_state_v1` casts `metadata_json->>'storage_object_id'` to `uuid` without a guard. A non-UUID value raises `22P02` for the whole product read, and because the readiness view calls the function for every product, for the inventory and summary reads too. Reproduced on the unchanged baseline definition (`679616bb…`) and pinned in suite 15; the function's MD5 `a94db311…` equals production. The value is written only by governed paths (register RPC and trusted recorder), so exposure is low; a guarded cast would fix it. If it is fixed later, the D1 assertions in suite 15 must be updated with that change.
- **D2.** `regulatory.v_eaushadhi_server_readiness_v1` is not unique per product when `public.v_product_details` has duplicate rows for a product (the fixture produced 4 rows). Inventory paging would repeat the product and the registration RPC reads the first licensed row. Reproduced on the baseline. The extension fails closed for it; the root cause is outside this package.
