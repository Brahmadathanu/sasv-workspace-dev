# Canonical documents — Stage 1 implementation and acceptance receipt (2026-12-25, revision 2)

> Historical audit evidence for Stage 1. The current status is `CANONICAL_DOCUMENTS_CONSOLIDATED_RECEIPT_20261225.md` (it supersedes the heads and fingerprints here; the migration changed afterwards: approver-only byte check while frozen).

Specification: revision 7, `docs/eaushadhi/SERVER_PLAN_CANONICAL_DOCUMENTS_20261224.md` on `claude/eaushadhi-canonical-documents-plan-review` (rev 6 `b4d8a622` as approved, plus the owner-approved scope adjustment of 2026-12-25: Classical N/A readiness is Stage 1 work and no longer a Stage 3 item).
Branch: `claude/eaushadhi-canonical-documents-server`, based on `origin/main` `9e241a0e`. The exact head is recorded in the consolidated receipt `CANONICAL_DOCUMENTS_CONSOLIDATED_RECEIPT_20261225.md`.
**Nothing in this receipt has been applied to production.** No migration, Edge deployment, storage change, role change, portal operation or production evidence verification was performed. The migration is unapplied everywhere that matters: production ledger head `20261225120000` (re-read 2026-12-25 before cutover; at the earlier read it was `20261224150000`). The ledger already holds `20261225100000`, `20261225110000` and `20261225120000` from another workstream, so this migration was renumbered to `20261226100000` (content byte-identical, SHA-256 unchanged); `origin/main` `9e241a0e` carries no `20261226*` file. It was therefore corrected in place rather than followed by a second migration.

## 1. Fingerprints (SHA-256 unless stated)
| Artifact | Fingerprint |
|---|---|
| `supabase/migrations/20261226100000_eaushadhi_canonical_documents_stage1.sql` | `aa8e06e92e46d6dbc29d2d60d0467032945ccc5827bfcf50106bbf40a71073d4` (md5 `2c8a87980a177f77ca0596e7439e6adb`) |
| `supabase/functions/eaushadhi-qc-report-verify/index.ts` | `b5b4bf2c42d9eaddd11a790a1288abb61e7ee35b95aa0a3860152c8b2ebddf24` (unchanged) |
| `supabase/tests/eaushadhi/24_canonical_documents_stage1_acceptance.sql` (166 assertions) | `0d967825cb74ebf6644159cabc1b9fb514b60a0b2420e27b2b7d605ec54fd033` |
| `supabase/tests/eaushadhi/25_classical_na_programme_readiness.sql` (36 assertions) | `a6d714f960cb641b54ed5ec626a719ce0495bb91d07bcd63a742b479841c73bf` |
| `docs/eaushadhi/canonical-documents-rollback/rollback_stage1_pre_data_only.sql` (generated, PG17 deparse) | `7614bc482ffb87467dec040f326377810351664c13d5879ffa92fc978c069d9c` |
| retained deployed verifier (Edge v3) `supabase/tests/eaushadhi/fixtures/edge_verifier_v3_deployed_20261225.ts` | `2509399bba08f5957e4cc3b954b600c1273f008a187d47e011cb4afb0ff87bbe` (= `origin/main` source; platform `source_sha256` `986707d8…df04`, `ezbr_sha256` `8a91fc11…cd9f`) |
| `docs/eaushadhi/evidence/STORAGE_BUCKET_LIMITS_STAGE1_20261225.sql` (not applied) | `f9a339a3b0e7472193cfa31c3cc92321a53c48037b3dacf548f6852c52144023` |

The migration is generated from three parts plus production bodies patched by asserted single-occurrence anchors. It refuses to apply twice (`ALREADY_APPLIED`), aborts if any report reservation is still `RESERVED`, and where `supabase_migrations` exists (production) refuses unless **eighteen live function bodies and the readiness view definition** match the audited production values (view normalised md5 `32b5b709be580feb9397ade7ceb450fd`, read from production 2026-12-25; worklist `b103621a…baa`; reopen `1e768b2c…e061`; the others as in the migration header).

## 2. What Stage 1 delivers
1. **Compatibility safety.** Legacy approved-copy contract/registration RPCs frozen (`55000`); stale or old clients fail closed everywhere (see the client compatibility matrix in the consolidated receipt). Plus the **controlled temporary write freeze**, enforced by the database for every client (section 6 of the deployment plan).
2. **Protocol matrix.** N/A valid for Classical only, no report, no binding; a genuine study (either class) needs a verified, bound report.
3. **Identity and designation.** Immutable per-product `study_no`; one designated preparation per product (head + append-only contiguous log); composite foreign keys; deletion protection for every historically designated preparation; stale-version protection.
4. **Product 262 preserved.** Row fingerprints before/after on a production-faithful miniature; the only authorised differences are the `QC_TEST_REPORT → STABILITY_REPORT` relabel and the new reservation columns/rows. The readiness view output for all existing data is byte-identical before and after.
5. **Approved-copy fingerprint, separate.** One `REGISTERED / UNVERIFIED_BYTES` reservation per well-formed existing approved copy; the asset row is not rewritten; the first byte check changes only `generation_status` and metadata keys.
6. **Bucket.** Unchanged (separate production approval); consumer audit and pre-flight in `STORAGE_BUCKET_LIMITS_STAGE1_20261225.sql`.
7. **History preserved.** No migration edited, no audit deleted.
8. **Consistent locking.** product lock → head → preparation → reservation, in every writer.
9. **One canonical Classical N/A readiness (owner-approved scope adjustment).** See section 3.

## 3. Canonical readiness dependency chain (inspected before changing it)
Before: preparation RPCs read `eaushadhi_qc_readiness_v1` (N/A-aware after Stage 1), but `v_eaushadhi_server_readiness_v1` called the study function directly and reconstructed QC completeness (`fields_ok`, `dates_ok`, `basis_ok`, evidence binding) on its own, so a verified Classical N/A was complete in the preparation RPC and incomplete in the programme view; `rpc_eaushadhi_worklist_v1` separately derived "report evidence present" from bindings. Consumers of the view: programme summary (overview counts and blocker breakdown), product inventory (product list), product readiness, the readiness JSON builder, dossier-term and licensed-scope derivations, supporting-document registration.

After (migration section 17e), one determination everywhere:
- `eaushadhi_qc_is_na_v1(class, payload)` — the one N/A decision (Classical + `NOT_APPLICABLE`, from the section-6 protocol matrix). `eaushadhi_qc_na_payload_valid_v1` — the one N/A payload check (also used by the dispatcher). `eaushadhi_product_class_v1` — one class derivation, read straight from the licensed classification (equal to the view's classification for all 931 production products, read-only check, 0 mismatches).
- The view calls the one readiness dispatcher (N/A or study) and treats a valid N/A as field/date/basis-complete and as not needing a binding. A Proprietary product, a genuine study, an invalid or drifted payload, and a Classical product reclassified to Proprietary keep every evidence requirement (suite 25, J7–J8). Same output columns; no new view, no compatibility version.
- The worklist's "report requirement met" reads the same determination.
- Unchanged by design: every other product-readiness requirement (details, composition, actions, portal stages); portal execution for N/A (`NA_PORTAL_RUN_NOT_SUPPORTED_V1`).

## 4. Test evidence (disposable PostgreSQL 16.16 and 17.12, sequential runs; the hosted workflow runs the same on 16 and 17)
- Full regression: **34 suites, 1042 assertions, 0 failures on both 16 and 17** (suite 24 = 166, suite 25 = 36). The scale suite and its 5-second assertion are unchanged and passed; the view change did not affect it.
- Suite 25 (Classical 301 for the N/A scenario, Proprietary 302 and Classical-study 303 as negative controls): before-preparation, saved-unverified, verified (view, overview blocker totals, product readiness RPC, product list, worklist agree), reopen, re-verify, drift, reclassification both ways, forced N/A payload on a Proprietary product, genuine study without binding.
- Suite 24 K1–K16: freeze active after migration; each gated RPC refused with `CANONICAL_FREEZE_ACTIVE`; nothing created while frozen; one-way lift; no re-freeze, no delete; no client privilege.
- Canonical preservation (PASS on 16 and 17): every pre-existing row unchanged except the authorised differences; readiness view unchanged for existing data; freeze active, lift refused before the approved copy is byte-verified, byte verification works while frozen, lift accepted after.
- Rollback rehearsal (PASS on 16 and 17): see section 5.
- Edge verifier `node --test`: 14/14 (adds: retained v3 source equals the audited production hash; state S1 old Edge on new SQL works; state S2 new Edge on old SQL fails closed).
- `eaushadhi-server-runner-safety.test.mjs`: three tests fail on this Windows host only (unix-socket fake `psql`); they are run on the hosted Linux job (section 7). File-call count updated 33 → 34 (suite 25).
- Not run here: real Supabase storage and Edge runtime (the verifier is tested with a faked client and the recorder through SQL).

## 5. Rollback boundary, executable rollback and recovery
**Script:** `docs/eaushadhi/canonical-documents-rollback/rollback_stage1_pre_data_only.sql` (generated by `scripts/eaushadhi-server-canonical-rollback.mjs --write` from the production-faithful pre-image; one transaction). It restores the pre-image of every replaced function **and of the readiness view** (restored first against the still-renamed original readiness function, then the original is renamed back), drops everything added (including the freeze table), restores constraints, vocabulary and the ledger.
**Technical boundary (enforced by the script, `ROLLBACK_REFUSED`, nothing changed):** any study identity/preparation/designation change after the migration, any stability-report reservation under the new naming, any approved-copy reservation beyond the backfill or any byte verification of it, any later ledger version. Planned operational commit point: the owner-supervised byte verification of 262's approved copy (the same boundary as the last item of the technical list).
**Rehearsal (PG 16.16 and 17.12):** real ledger → forward migration through the strict drift guard (including the view guard) → six refusal scenarios, each leaving no trace → rollback → exact equality of catalog (functions + ACLs, tables, constraints, indexes, triggers, policies, **views with ACLs**), every row, storage and ledger with the pre-image → second rollback refused → re-application equal → second rollback exact.
**Restoration order of the Edge verifier and SQL:** restore the Edge first (retained v3 source, hash-checked; state S1 is fully functional), then run the SQL rollback; restoring SQL first would pass through state S2 (new Edge on old SQL fails closed) and block byte verification until the Edge is restored. Details: deployment plan, section 4.
**After the boundary:** roll-forward only.

## 6. Known limits and open items
- Portal runs for N/A preparations are not supported in this release.
- **Superseded (revision 5, 2026-12-25): the shelf-life support document is retired inside this same unapplied migration**, not in Stage 3. Production holds zero support-document links and assets; the migration refuses to run (`RETIREMENT_REFUSED`) if any exist. The consolidated receipt, section 0, is authoritative.
- Temporary mechanisms, each with purpose and removal: the write freeze (cutover window; lifted once, removed in Stage 3); the legacy approved-copy RPC stubs (block the old flow; dropped in Stage 3); the client's dual-mode capability probe (removed in the post-cutover cleanup commit). The renamed `*_study_v1` functions and the dispatcher are permanent layering, not a second truth: the dispatcher delegates to the study function.
- Outstanding specification records: R-REG (regulatory citation for Proprietary-only applicability) and R-DATE.

## 7. Hosted Linux PG16/PG17 regression
Recorded in the consolidated receipt for the exact head (run id, jobs, evidence).
