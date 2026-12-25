# Canonical documents — consolidated receipt, Stage 1 (correction) and Stage 2 (client) (2026-12-25)

Nothing in this receipt has been merged, applied to production, deployed or published. Production was only ever read with SELECT.

## 1. Exact heads

| Part | Branch | Head |
|---|---|---|
| Server (SQL, tests, rollback, docs) | `claude/eaushadhi-canonical-documents-server` (base `origin/main` `9e241a0e`) | `8714fe51cbced6b88d2973aebc927866ea3c037e` for all code; later commits on this branch change documents only (verify with `git diff 8714fe51 HEAD --stat`) |
| Client (web + Electron worker) | `claude/eaushadhi-canonical-documents-client` (cut from the R9–R20 tip) | `f9808b2db426ec87ae9b3074127b65ec6b365e58` (`4b3019eb` web, `f9808b2d` Electron) |
| Specification | `claude/eaushadhi-canonical-documents-plan-review` | `2a522345` (revision 7: Classical N/A readiness is Stage 1, Stage 3 carries no N/A work) |
| Held R9–R20 lineage | `claude/eaushadhi-live-finetune` | `de55b8b8`, untouched |

## 2. Fingerprints

- Migration `supabase/migrations/20261225100000_eaushadhi_canonical_documents_stage1.sql`: SHA-256 `aa8e06e92e46d6dbc29d2d60d0467032945ccc5827bfcf50106bbf40a71073d4`. It is unapplied everywhere: production ledger head is `20261224150000`, `origin/main` is still `9e241a0e`, and no other branch carries a `2026122[5-9]` migration. Correcting it in place was therefore allowed.
- Rollback `docs/eaushadhi/canonical-documents-rollback/rollback_stage1_pre_data_only.sql`: SHA-256 `7614bc482ffb87467dec040f326377810351664c13d5879ffa92fc978c069d9c` (regenerated from the production-faithful pre-image).
- Acceptance suites: 24 (166 assertions) `0d967825…d033`; 25 (36 assertions, new) `a6d714f9…73bf`.
- Edge verifier source: unchanged, `b5b7…ddf24` (`b5b4bf2c42d9eaddd11a790a1288abb61e7ee35b95aa0a3860152c8b2ebddf24`); the deployed v3 source is retained as a fixture (`2509399b…87bbe`).
- Drift guard (strict where `supabase_migrations` exists): 18 function bodies by `md5(pg_get_functiondef)` plus the readiness view `32b5b709be580feb9397ade7ceb450fd` (production). Production values confirmed read-only this session: view `32b5b709…`, worklist `b103621ac673cf65e985190fea021baa`.

## 3. Canonical readiness dependency chain (one truth)

`licensed_product_scope` → `eaushadhi_product_class_v1` (class derived once; identical to the view's classification for all 931 production products, 0 mismatches) → `eaushadhi_qc_protocol_requirements_v1` → `eaushadhi_qc_is_na_v1` (the only N/A decision) and `eaushadhi_qc_na_payload_valid_v1` (the only N/A payload check) → dispatcher `eaushadhi_qc_readiness_v1` → `v_eaushadhi_server_readiness_v1` (same columns; N/A needs no report or binding; Proprietary keeps its mandatory evidence) → preparation RPC, programme overview counts, product list, worklist (`has_ev`), reopen and re-verify. No parallel view, alternate source or permanent compatibility version was added. Classical Product 301 covers the N/A scenario; Proprietary 302 and Classical-with-a-study 303 are the negative controls; live product records were not touched.

## 4. Evidence

- Regression, sequential, PG16 then PG17: 34 suites, **1042 assertions, 0 failures** on both (scale-suite timing assertion unchanged).
- Canonical preservation (Product 262 evidence, separate approved-copy fingerprint, freeze lifecycle, unchanged readiness for existing data): PASS on PG16 and PG17.
- Rollback and re-application rehearsal: forward migration with the strict guard; six refusal scenarios leave no trace; rollback gives exact pre-image equality (catalog, ACLs, views, rows, storage, ledger); a second rollback is refused; re-application equals the first; a second rollback is exact again. PASS on PG16 and PG17; the committed script equals the generated one.
- Edge tests: 14/14 (including S1: old Edge on the new target shape works; S2: new Edge on a legacy target returns 409 and downloads nothing).
- **Hosted CI, exact head `8714fe51…`**: workflow `eaushadhi-server-regression-pg16-pg17.yml`, run `51724961035`, `regression (16)` and `regression (17)` both success.
- Client: 101 node:test tests pass (18 new for the document lifecycle); QC preparation, QC report upload and RPC contract smokes pass. Remaining failures in unrelated smoke scripts are identical on the untouched R9–R20 tip (missing Playwright, packaging, three layout/colour pins).
- Windows-only: three runner-safety tests (unix-socket fake psql) fail on this host and pass on the hosted Linux run.

## 5. Compatibility and deployment

See `CANONICAL_DOCUMENTS_STAGE2_CLIENT_CONTRACT_20261225.md` §7 (matrix) and §8 (temporary mechanisms with removal conditions), and `CANONICAL_DOCUMENTS_DEPLOYMENT_PLAN_20261225.md` for the 10-step sequence, the freeze (database-enforced, one-way lift, refused while an approved-copy byte check is pending), the planned commit point (the owner-supervised byte check of Product 262's approved copy) versus the earliest technical boundary, the S0–S3 SQL/Edge intermediate states (deploy SQL first, then Edge; restore Edge first, then SQL), and the go/no-go gates. The 30-minute target does not bypass any gate.

## 6. Remaining owner actions and decisions

1. Approve, separately: the production migration; the Edge verifier deployment; lifting the freeze after the owner-supervised 262 byte check; the bucket change (PDF only, 2 MiB). Merging both branches is also yours.
2. Confirm that jpg/png approved copies are not needed for any product (the new bucket rule is PDF only).
3. Electron: no publication is authorised. Decide when and how the fewer-than-ten installed workers are updated; until then they fail closed and cannot write documents.
4. Decide R-REG and R-DATE (open items carried from the plan) and the deployment-lock arrangement.
5. Stage 2b (client, not done): Classical N/A protocol UI, the study list and designation action, and generalising the Product Details automation constant (details in the contract §6). None is needed to accept Product 262.
6. After the production cutover: the cleanup commit that retires the probe, the legacy screen and the Electron legacy-name acceptance.

## 7. Production non-mutation

No migration, Edge deployment, storage write, role change, enforcement change, backfill, portal Save/Submit or file selection was performed. Every production query was a SELECT. The signed-in preview was used only to confirm that the probe falls back to the old screen; nothing was saved. Responsibility enforcement remains off.

## 8. Cleanup

Only processes started for this work are stopped: the temporary PostgreSQL 16/17 instances (ports 55416, 55417) and the static preview server on port 3000. Other worktrees and the `ind641-pg` instances are untouched.
