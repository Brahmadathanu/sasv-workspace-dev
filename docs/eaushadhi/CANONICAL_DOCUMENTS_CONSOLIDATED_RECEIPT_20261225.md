# Canonical documents — consolidated receipt (revision 2): Stage 1 server and complete Stage 2 client (2026-12-25)

> **This is the one authoritative current status of the canonical-documents workstream.** The Stage 1 receipt, the deployment plan and the Stage 2 contract are supporting documents and audit evidence; where they differ from this receipt, this receipt wins. Older receipts (native-preparation, support-document-read, WP closures) are historical audit evidence only.

Nothing in this receipt has been merged, applied to production, deployed or published. Production was only ever read with SELECT.

## 1. Exact heads

| Part | Branch | Head |
|---|---|---|
| Server (SQL, tests, rollback, docs) | `claude/eaushadhi-canonical-documents-server` (base `origin/main` `9e241a0e`) | code head `be300da83a5700b3ae285a695af4806ab8a97ac3` (migration, preservation script, deployment plan); later commits on this branch change documents only (verify with `git diff be300da8 HEAD --stat -- supabase scripts`) |
| Client (web + Electron worker) | `claude/eaushadhi-canonical-documents-client` (cut from the R9–R20 tip) | `17a25a92592a1a3b5565a8149fa4bef6ce4e2846` (`4b3019eb` documents web, `f9808b2d` Electron, `bdcf2772` QC Register for every product, `e26c942d` unmigrated-server handling, `17a25a92` smoke follows the four-section navigation) |
| Specification | `claude/eaushadhi-canonical-documents-plan-review` | `2a522345` (revision 7: Classical N/A readiness is Stage 1, Stage 3 carries no N/A work) |
| Held R9–R20 lineage | `claude/eaushadhi-live-finetune` | `de55b8b8`, untouched |

## 2. Fingerprints

- Migration `supabase/migrations/20261225100000_eaushadhi_canonical_documents_stage1.sql`: SHA-256 `629d75a75f62534a5946cb0681af81dd804c3c61ab94e6a6e58468ce9de62567` (changed this revision: while the freeze is active the byte-check recorder accepts only an approved product copy and only from an approver). It is unapplied everywhere: production ledger head is `20261224150000`, `origin/main` is still `9e241a0e`, and no other branch carries a `2026122[5-9]` migration. Correcting it in place was therefore allowed.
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
- **Hosted CI, exact head `be300da8…`**: workflow `eaushadhi-server-regression-pg16-pg17.yml`, run `51732848685`, `regression (16)` and `regression (17)` both success (the earlier run `51724961035` covered `8714fe51`, before the byte-check narrowing).
- **Client, final run on `17a25a92`:** 115 node:test tests pass (14 for the QC Register, 18 for the document lifecycle, the rest existing); QC preparation, QC report upload, RPC contract, Product Details execution, review-helpers, programme browser (205 checks) and PWA-cache smokes (14 checks, run against the correct previous tree) pass; the QC Register real-browser test (desktop 1280, tablet 768, phone 390: plain wording, no technical identifiers, no horizontal overflow, no script errors) has no failures; the Electron compatibility smoke passes 15/15 on the development runtime; an unsigned local Electron candidate builds and the packaging smoke passes against it.
- **Failure classification (nothing dismissed because it also fails on the old tip):**

| Script | Class | Disposition |
|---|---|---|
| `ux6-layout`, `ux61-card-colours`, `ux62-controls` | **Inapplicable (obsolete guard)**: byte-for-byte comparisons against commits `aafadc8`, `2f7674d`, `273b11c` of earlier UX phases; the approved R9–R20 refinements legitimately changed those files | Not changed here. Recommend retiring or re-baselining them in a separate housekeeping change; they cannot protect anything the owner has since approved otherwise |
| `client-electron-compat` | **Existing defect in the test** (asserted seven sections and an old overview sentence, stale since the approved four-section restructure) | Fixed in `17a25a92`; passes |
| `client-pwa-cache` | **Environmental** (needs an explicit previous tree and a browser path) | Passes with the tree before the support-document release |
| `client-programme-browser`, `support-document-browser`, `ux10`, `ux91`, `ux7` | **Environmental** (browser path, Playwright) | Pass with Microsoft Edge and playwright-core supplied from outside the repository (no repository change) |
| `worker-packaging` | **Environmental** (no `dist/` built) | Passes against a locally built unsigned candidate; the candidate was deleted afterwards and nothing was published |
| `worker-product-details-execution` | **New-regression suspect, then cleared**: failed while my version-tolerant field-map edit was in place; the edit was reverted (the exact V01 name for 262 is a deliberate pilot safeguard) | Passes |

- **Packaged Electron runtime:** the packaged app refuses the debugger attach the compatibility smoke uses (a hardening setting), so that smoke can only run against the development runtime. This is an untested boundary, listed below.
- Windows-only: three runner-safety tests (unix-socket fake psql) fail on this host and pass on the hosted Linux run.

## 5. What Stage 2 delivers (complete, in the client branch)

| Part | Result |
|---|---|
| **A. Classical "Not applicable"** | QC Register offers N/A only for Classical products (the server decides; Proprietary N/A is refused by the server and not offered). N/A hides study and report fields and shows "Stability report not required". Save, review, verify, reopen and re-verify use the server's single readiness. Switching between a real protocol and N/A shows what happens to the evidence first and needs an explicit acknowledgement; evidence is never deleted, orphaned or reused silently. Concurrency conflicts reload the server record. No client-side readiness is computed. |
| **B. Study designation** | Study list per product: designated study, other studies, preparation and report status, whether the designation can change, and a plain reason when it is locked (portal entry started). Uses `rpc_eaushadhi_qc_designate_entry_preparation_v1`; no internal identifiers, error codes or tokens on screen. |
| **C. Electron and Product Details** | Obsolete approved-copy filename removed from the Product Details confirmation ("Will attach the checked approved product copy held in the system"). Product 262's exact V01 name lock in the worker is **kept deliberately**: it is the approved pilot safeguard, it holds before and after migration (the server reproduces the identical name), and automation of a later V02 copy stays refused until the pilot lock is re-approved. Portal execution authority is not broadened. Consumer audit below. |
| **D. UI/UX** | Reviewed at 1280, 768 and 390 px against the programme and Explorer conventions: one study list and one editor, one primary action per state, no technical labels, no horizontal overflow. Accepted R9–R20 refinements untouched. Product 262 keeps the Electron pilot workspace (a parallel surface, listed as temporary). Before the server is migrated the QC Register says plainly that it becomes available after the switch-over and offers no retry. |
| **E. Cutover and rollback safety** | See §6. |
| **F. File format and bucket** | Read-only audit done (deployment plan §9): two objects, both PDF and under 2 MiB, one approved copy and one stability report, no support-document table, no other policy on the bucket. Restricting to PDF/2 MiB invalidates nothing. Not applied. |
| **G. Regression and acceptance** | §4. |
| **H. Documentation** | This receipt is the single current status; the Stage 2 contract §6–§8, the deployment plan (revision 3) and WP-07 point here. |

**Consumer audit (web, Electron, worker, IPC, automation preparation, evidence reading, report upload).**
- *Web client*: approved copy and stability reports use one lifecycle (`eaushadhi-documents.js`, `eaushadhi-qc-register.js`); the web client builds no file name or path; the legacy contract is requested only when the probe reports an unmigrated server.
- *Electron worker*: accepts the canonical report name and path and still the pre-migration form (temporary); `assertWorkspaceProduct` pins Product 262 on purpose (pilot); Product Details runs are not freeze-gated and touch none of the rollback-relevant tables; QC preparation run arming is database-gated and requires a designated study.
- *Old workers/clients*: cannot arm a run or write a document during the freeze (database gates), and their 262-specific assertions reject canonical reservations, so they fail closed. The capability probe is a convenience, never a safeguard.
- *Obsolete 262-specific text* remains only where the pilot safeguards require it (`approved-copy-resolve.js`, `product-details-executor.js`, `product-details-trusted.js`, field map comment).

## 6. Cutover and rollback reconciliation (item E)

- Each rollback refusal condition maps to a gated path (deployment plan §2): new preparation, designation, study number and new reservations are refused by the database freeze; later migrations by the deployment lock; the approved-copy byte check is the planned commit point.
- **Gap found and closed in this revision:** the byte-check recorder was deliberately ungated, so any document editor could have crossed the boundary early by triggering Product 262's check. Now, while the freeze is active, it records only an **approved product copy** and only for an **approver**; everything else, including any stability report, is refused with `CANONICAL_FREEZE_ACTIVE` and changes nothing. Rehearsed in the preservation script on PG16 and PG17 (a non-approver is refused and the copy stays unverified; the approver succeeds; the lift then succeeds once). Production holds two active approver grants (read-only check). The Edge function needs no change (it reports a recorder refusal as an ordinary 409).
- Exact first crossing: Edge `eaushadhi-qc-report-verify` → `rpc_eaushadhi_qc_report_record_byte_check_v1` on Product 262's backfilled reservation. Concurrent clients cannot exploit the interval between the check and the lift: after the check the rollback is already refused, and during the freeze everything else stays refused. The lift needs `service_role`, a note, and server evidence that no approved copy awaits verification; a client reporting success lifts nothing.
- Intermediate SQL/Edge states S0–S3 are tested (deployment plan §4); roll-forward procedure is deployment plan §8.

## 7. Untested boundaries (stated, not hidden)

1. **No real end-to-end mutation was run.** The SQL is proven only on disposable PG16/17 (regression, preservation, rollback rehearsal, hosted CI). The client is proven against a **mock** of the documented server rules (`qc-register-fake-server.mjs`) and the real browser at three widths. The mock is a contract test, not acceptance of a real upload, byte check or designation.
2. The migration has never run on a production-sized, production-configured Supabase instance, and the Edge verifier has never run against the migrated database (only its tests with a fake storage and recorder).
3. A packaged Electron runtime was built and passes the packaging smoke, but the compatibility smoke cannot attach to a hardened packaged app; the real worker against a migrated server, and live portal behaviour, are untested by design (no portal Save/Submit, no file selection).
4. The signed-in preview reads production, so the migrated flow was never exercised there; only the "not yet migrated" branch was seen.
5. Three runner-safety tests fail on Windows only and pass on hosted Linux.

## 8. Deployment sequence (none authorised)

Deployment plan §3 has the full ten steps. In order: (1) owner confirms the deployment lock and checkpoints; (2) apply the migration (database enters the frozen state); (3) read-only checks; (4) deploy the Edge verifier; (5) publish the web client; (6) the owner-supervised byte check of Product 262's approved copy by an approver; (7) lift the freeze (service role, with the acceptance note); (8) optional bucket restriction (separate approval, after step 7). Electron is released separately.

## 9. Remaining owner actions and decisions

1. Approve, **separately**: merge of the three branches; the production migration; the Edge deployment; the lift of the freeze after the 262 byte check; the bucket restriction (PDF, 2 MiB).
2. Confirm that jpg/png approved copies are not needed for any product.
3. Electron: no publication is authorised; decide when the fewer-than-ten installed workers are updated (until then they fail closed).
4. Decide R-REG and R-DATE and the deployment-lock arrangement.
5. Decide whether the three obsolete design-freeze smokes (`ux6`, `ux61`, `ux62`) are retired or re-baselined.
6. After the production cutover: the cleanup commit that removes the probe, the legacy branch and the Electron legacy-name acceptance (Stage 3 drops the legacy RPC stubs and the freeze objects).

## 10. Temporary mechanisms

Register with purpose, removal condition and retirement: Stage 2 contract §8. Added in this revision: the Product 262 Electron pilot workspace (kept until the Electron release makes the shared QC Register the only surface), and the approver-only byte-check rule (leaves with the freeze). No new permanent versioned business mechanism was added.

## 11. Production non-mutation

No migration, Edge deployment, storage write, bucket change, role change, enforcement change, backfill, portal Save/Submit, file selection, merge or Electron publication was performed. Every production query was a SELECT. The signed-in preview was used only read-only. Responsibility enforcement remains off. The finetune worktree (`de55b8b8`) is untouched.

## 12. Cleanup

Only processes started for this work are stopped: the temporary PostgreSQL 16 and 17 instances (ports 55416, 55417) and the static preview server on port 3000. Other worktrees and the `ind641-pg` instances are untouched.
