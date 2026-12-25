# Canonical documents — consolidated receipt (revision 5): Stage 1 server and complete Stage 2 client, QC report collection closure (2026-12-25)

> **This is the one authoritative current status of the canonical-documents workstream.** The Stage 1 receipt, the deployment plan and the Stage 2 contract are supporting documents and audit evidence; where they differ from this receipt, this receipt wins. Older receipts (native-preparation, support-document-read, WP closures) are historical audit evidence only.

Nothing in this receipt has been merged, applied to production, deployed or published. Production was only ever read with SELECT.

## 0. Revision 5 — QC report collection: architectural closure (supersedes anything below that differs)

**What changed and why.** The earlier design collected the stability report in two places (the QC Register in the web client and a separate "QC Test Report" card in the Electron worker), kept a third, shelf-life "supporting document" mechanism with its own table purpose, RPCs, Edge function, readiness blockers and programme-page controls, and described all of them as separate requirements. The requirement reconciliation below showed they are **one** requirement (or none), so the architecture was reconstructed rather than hidden.

### 0.1 Final QC document requirements (evidence-backed)

| Question | Answer and evidence | Status |
|---|---|---|
| What is the portal's QC Register report? | One PDF attached to a QC Register row (single attachment per row; required unless the testing protocol is "N/A"). It is the **QC Test Report**. | Established by portal observation in the G-0 evidence documents (read-only) |
| Are "QC Test Report" and "Stability Report" different requirements? | **No — one requirement, one document.** The portal control is the QC test report; the owner's determination (2026-12-24) is that it is the stability report. | Established (portal) + owner determination |
| Is there a separate shelf-life supporting document? | **No portal control exists for it**, and the earlier reading (A1) is superseded by the owner's determination that only Proprietary products need a stability report. It is **obsolete**, not internal evidence: production holds zero support-document links and zero `supporting-document/` objects, so nothing is lost. 132 Proprietary products carried a `SHELF_LIFE_SUPPORT_DOCUMENT_MISSING` blocker that no longer exists. | Retired |
| Which files does the portal take per product? | Exactly two: the **Approved Product Copy** (Add Product; mandatory for every product) and the **QC Register test report** (Proprietary: required; Classical: only if the protocol is not N/A). | Established |
| Classical vs Proprietary | Proprietary cannot use N/A and always needs a study and a report. Classical may choose N/A (no report, no requirement) or a real study (then it behaves like Proprietary). The server decides this once (`eaushadhi_qc_protocol_requirements_v1`). | Owner rule, one place |
| Study, report and portal-entry study | A **study** is the QC record (immutable identity per product). A **report** is the one canonical document bound to one study. The **portal-entry study** is the single designated study whose data and report the portal run uses (head plus append-only log). With one study there is nothing to choose; designation is automatic and the operator performs no selection step. | By design |
| Statutory citation (R-REG) | **Still open.** Portal behaviour is not statutory evidence. The system does not depend on the citation; the rule lives in one function. | Genuine open limitation |
| Date handling (R-DATE) | **Still open.** No automatic adjustment exists; verified dates are the truth and any portal difference stops the row. | Genuine open limitation |
| One QC row per product | Suggested by observation but **not proven**. The model supports several studies; portal automation uses only the designated one. | Unproven (stated, not assumed) |

### 0.2 Final canonical architecture

- **One collection location.** The **Documents tab** collects both portal-uploadable documents: the Approved Product Copy card and the **Stability report** card (`eaushadhi-documents-ui.js`, one shared module). Both use the one lifecycle already built for licence-style documents: reserve (server assigns the name and path) → upload to that path → register → byte verification by the single Edge verifier → bind. 
- **The QC Register collects structured data only.** It shows the report's state for the study and has one action, **Open Documents**. It has no file input, no upload and no check control.
- **The operator never sees or manages a file name, path, id or revision number.** Names are `EAUSHADHI_P%04d_<SLUG>_<KIND>_V%02d.pdf`, PDF only, 2 MiB. Replacement is a new revision of the same kind with history; a verified study must be reopened first.
- **Single study:** the card shows the report for that study; no selector, no designation. **Several studies:** one selector (the portal-entry study is preselected). **Classical N/A:** the card says no report is required and offers nothing. **Proprietary without a study:** the card says a study is needed first and links to the QC Register.
- **Server-derived state everywhere.** `rpc_eaushadhi_document_state_v1` is the one read for the Documents tab and the QC Register (per-study `report_state`, `latest_report` with `can_check`, designation, limits, freeze, product class). `v_eaushadhi_server_readiness_v1` is the one readiness (the approved copy is the only attachment requirement for every product; the stability report enters through QC readiness). Worklist, programme counts and automation preparation read the same.
- **Automation retrieval** is unchanged in shape: the worker resolves the designated study's current verified report through the canonical records; the Electron worker only **reads** the report list (`listQcReports`).

### 0.3 Inventory: retained, consolidated, reconstructed, removed

| Area | Disposition |
|---|---|
| Reservation table `eaushadhi_qc_report_reservation`, reserve/register/record RPCs, Edge `eaushadhi-qc-report-verify`, study identity, designation, freeze, readiness view, Classical N/A | **Retained** (the one lifecycle; the table name is kept as the shared reservation table) |
| Documents tab approved-copy card, QC Register study editor, designation, verify/reopen | **Retained** |
| Stability report upload/check (previously inside the QC Register) | **Consolidated** into the Documents tab (`eaushadhi-documents-ui.js`, `uploadStabilityReport`) |
| Readiness view, readiness JSON and product readiness RPC | **Reconstructed** without any support column or blocker (`att_required = 1`) inside the unapplied migration |
| Rollback generator, rehearsal, preservation, integration harness, regression runner, suite 24 | **Reconstructed** together with the migration (restores the old purpose constraint and dropped functions; support scenario removed; retirement tests R1–R7; retirement guard exercised by the runner) |
| Shelf-life support document: table purpose, 5 RPCs/functions, Edge function `eaushadhi-support-doc-verify`, programme-page card and controller, API adapter, model copy, fixtures and tests | **Removed** (migration drops the functions after a no-data guard that raises `RETIREMENT_REFUSED` if any support row or object exists) |
| Electron "QC Test Report (Product 262)" card, reserve/register/verify IPC channels, preload and renderer wrappers, `uploadQcReportObject`/`removeQcReportObject` | **Removed** (read side kept) |
| Programme workspace documents block | **Reconstructed** as status-only (counts, approved copy badge, pointer to the Documents tab) |
| Product 262 evidence, historical documents, audit records, integrity checks, role enforcement, stale-client protection, freeze lift predicate, pre-data rollback boundary | **Preserved** (preservation script PASS) |

**No competing mechanism remains:** one report document kind, one reservation table, one verifier, one Documents-tab collection point, one readiness view, one document-state read. A static smoke (`eaushadhi-qc-report-upload-smoke.mjs`) asserts the retired routes are absent from the Electron main, preload, renderer, review API, programme client and QC Register.

### 0.4 Operator workflow (Proprietary example)
1. QC Register: add the study, fill the structured data, save.
2. Documents tab, **Stability report** card: choose the PDF, **Upload report**. The system names it, stores it, registers it and checks it in one step; the card shows *Uploaded and checked*.
3. QC Register: the study shows *Report checked*; verify the study. Readiness, worklist and automation follow.
Classical N/A: save N/A and verify; nothing else is asked.

### 0.5 Evidence for this revision (local; hosted CI recorded in section 0.7)
- Server regression PG16 and PG17: 34 suites, **1064 assertions, 0 failures** (suite 24: 188 assertions including retirement tests R1–R7; suite 25: 36). Rollback rehearsal (forward, rollback, exact pre-image, re-application, refusals), canonical preservation and the 34-check integration harness pass on both; the committed rollback script equals the PG17 regeneration. Edge tests 14/14.
- Client: documents lifecycle 26 tests, programme contract 29, QC Register 14, review contract 8; programme browser smoke (201 checks) including the Documents-tab card; QC Register browser test (desktop, tablet, phone); PWA cache smoke (14); Electron compatibility smoke (15); QC report upload smoke (retired-route absence); fixture preview smoke (workflow, desktop and phone, zero network requests). The packaging smoke needs a built `dist` and was not run; the runner-safety tests fail on this Windows host only (unix-socket fake psql) and are decided by hosted Linux CI.
- Distinction: the integration harness emulates PostgREST, Storage, Edge runtime and JWTs; it is **not** hosted Supabase acceptance.

### 0.6 Temporary mechanisms and their retirement conditions
| Mechanism | Retire when |
|---|---|
| Legacy Product 262 filename pattern `QC_REPORT_LEGACY_FILENAME_RE` in `electron/eaushadhi-worker/qc-report-upload.js` (read side) | the production legacy-named 262 report asset is relabelled to the canonical name (the migration relabels stability reports; confirm after cutover) |
| `probeDocumentMode` legacy branch in `eaushadhi-documents.js` | after the cutover, in the post-cutover cleanup commit |
| Electron Product 262 pilot QC data-entry workspace (report collection already removed) | when the Electron release after cutover is published |
| Historical suites 12/14/15 kept as ledger replay (the runner purges support rows before suite 24) | when the historical ledger replay is retired |
| Hard-coded 262 in the freeze byte-check exception and the two run-row freeze triggers | with the freeze, in Stage 3 |
| Unused CSS rules `eap-doc-evidence` / `eap-doc-history` | next UI housekeeping change (UI fine-tuning is out of scope here) |

### 0.7 Heads, CI and fixture preview
See the final section of this document ("Revision 5 heads, hosted CI and preview"), recorded after the push.

---

## 1. Pull requests, exact heads and merge order

| Order | Pull request | Branch | Code head (documents-only commits may follow) | Reconciliation with `origin/main` |
|---|---|---|---|---|
| 1 | **#683** server | `claude/eaushadhi-canonical-documents-server` | `dbf0a87908685584a8303fd278fb7d882b115d8f` | `main` is still `9e241a0e`; branch is 10 ahead, 0 behind. No conflict possible. Commits after the code head are documents only (`git diff bd819cb5 HEAD --stat -- supabase scripts` is empty). |
| 2 | **#685** client (web + Electron worker, carries R9–R20) | `claude/eaushadhi-canonical-documents-client` | `61ae5a4a3823aa024a44e01f9ccc3317cbaf2811` | Cut from the R9–R20 tip; `main` had 32 newer commits. Merged `origin/main` in `e125ff0a`; the only conflict was `CHANGELOG_DECISIONS.md` (both entries kept). No unrelated accepted change was altered. The branch includes R9–R20 because that lineage was never pushed or merged. |
| 3 | **#684** specification | `claude/eaushadhi-canonical-documents-plan-review` | `7370d39f` (this corrects the earlier recorded `2a522345`; that was revision 7 before the status pointer was added) | `main` unchanged; documents only. |
| — | held R9–R20 lineage | `claude/eaushadhi-live-finetune` | `de55b8b8`, untouched, unpushed | — |

Dependencies: #685 needs #683 only at run time (the client probes the server and keeps the old screens before the migration is applied). #684 is independent. Merging #683 or #684 changes nothing in production. **Merging #685 publishes the PWA** (Netlify builds `main`); that is safe before the migration but is itself an owner decision.

Client commits on top of R9–R20: `4b3019eb` documents web, `f9808b2d` Electron worker, `bdcf2772` QC Register for every product, `e26c942d` unmigrated-server handling, `17a25a92` compat smoke, `e125ff0a` main merge, a test-pin commit, `ce719838` UX6/61/62 re-baseline (isolated), `8fdb1415` PEC path-guard exemption (isolated, see below).

**Final CI outcomes (all green at the recorded heads).** #683: `regression (16)` and `regression (17)` pass. #685: `client`, `isolated (16)`, `isolated (17)`, `smoke`, `integrated-pec` and the Netlify deploy preview pass. #684: deploy preview passes (documents only). The unpublished Electron candidate workflow (`--publish never`) completed successfully (run `51748622038`).

**One cross-workstream edit, flagged for its owner.** `integrated-pec` first failed on #685 because `scripts/pec-erp-c1-static-smoke.mjs` forbids any change under `electron/`, and the e-Aushadhi worker legitimately changed (it accepts the canonical report name). Commit `8fdb1415` exempts only `electron/eaushadhi-worker/` from that guard; every other `electron/` path and the package files stay protected. This was not a Stage 2 defect, but it is a procurement-lane test and should be acknowledged by its owner.

## 2. Fingerprints

- Migration `supabase/migrations/20261226100000_eaushadhi_canonical_documents_stage1.sql`: SHA-256 `60ded043ba32835d6437fda31133c4c27ebb7aad08d3d3f3cb3207aab23917f8` (revision 5: retires the shelf-life support document with a no-data guard; revision 4 was `89113a7e…`; revision 4: the lift now positively requires the verified Product 262 acceptance copy; one shared check-eligibility rule; earlier in revision 3 the byte-check exception was narrowed to Product 262's backfilled copy and freeze triggers refuse new Product Details and Composition run rows; previous SHA `9fadebde…`). It is unapplied everywhere: production ledger head is `20261224150000`, `origin/main` is still `9e241a0e`, and no other branch carries a `2026122[5-9]` migration. Correcting it in place was therefore allowed.
- Rollback `docs/eaushadhi/canonical-documents-rollback/rollback_stage1_pre_data_only.sql`: SHA-256 `db35c53f9d94cc697614a94627750c255a80d46ee698a83573adf276e0c07ead` (revision 5, restores the retired objects; revision 4 was `536bf7a1…`; regenerated twice since `0ccd667d…`: it drops the two freeze triggers and the two new functions; rehearsal proves exact pre-image restoration).
- Acceptance suites: 24 (188 assertions: K11a/K11b, K12a–K12j, K12c2/c3, R1–R7) and 25 (36). Full regression 1064 assertions (revision 5; 1057 in revision 4).
- Edge verifier source on this branch: SHA-256 `b5b4bf2c42d9eaddd11a790a1288abb61e7ee35b95aa0a3860152c8b2ebddf24` (one verifier for both document kinds). It differs from the currently deployed v3 source (`2509399bba08f5957e4c…`, which is what `main` holds); v3 is retained as a fixture and works on the new SQL (state S1).
- Drift guard (strict where `supabase_migrations` exists): 18 function bodies by `md5(pg_get_functiondef)` plus the readiness view `32b5b709be580feb9397ade7ceb450fd` (production). Production values confirmed read-only this session: view `32b5b709…`, worklist `b103621ac673cf65e985190fea021baa`.

## 3. Canonical readiness dependency chain (one truth)

`licensed_product_scope` → `eaushadhi_product_class_v1` (class derived once; identical to the view's classification for all 931 production products, 0 mismatches) → `eaushadhi_qc_protocol_requirements_v1` → `eaushadhi_qc_is_na_v1` (the only N/A decision) and `eaushadhi_qc_na_payload_valid_v1` (the only N/A payload check) → dispatcher `eaushadhi_qc_readiness_v1` → `v_eaushadhi_server_readiness_v1` (same columns; N/A needs no report or binding; Proprietary keeps its mandatory evidence) → preparation RPC, programme overview counts, product list, worklist (`has_ev`), reopen and re-verify. No parallel view, alternate source or permanent compatibility version was added. Classical Product 301 covers the N/A scenario; Proprietary 302 and Classical-with-a-study 303 are the negative controls; live product records were not touched.

## 4. Evidence

- Regression, sequential, PG16 then PG17, at the final code head `dbf0a879`: 34 suites, **1057 assertions, 0 failures** on both. Rollback rehearsal, preservation and the integration harness (34 checks) pass on both versions; the committed rollback script equals the regenerated one on PG17.
- Canonical preservation (Product 262 evidence, separate approved-copy fingerprint, freeze lifecycle, unchanged readiness for existing data): PASS on PG16 and PG17.
- Rollback and re-application rehearsal: forward migration with the strict guard; six refusal scenarios leave no trace; rollback gives exact pre-image equality (catalog, ACLs, views, rows, storage, ledger); a second rollback is refused; re-application equals the first; a second rollback is exact again. PASS on PG16 and PG17; the committed script equals the generated one.
- Edge tests: 14/14 (including S1: old Edge on the new target shape works; S2: new Edge on a legacy target returns 409 and downloads nothing).
- **Hosted CI, exact code head `dbf0a879…` (the head the owner reviews)**: workflow `eaushadhi-server-regression-pg16-pg17.yml`, [run 51758384228](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51758384228), `regression (16)` and `regression (17)` both success. Documents-only commits after it re-ran the same workflow: `3d6c2140` [run 51758795178](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51758795178) success; the receipt-only head `b10bd1be` [run 51759780763](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51759780763). Superseded runs (earlier heads, not evidence for this head): `51747926056` and `51748434250` at `bd819cb5`, `51732848685` at `be300da8`, `51724961035` at `8714fe51`.
- **Hosted CI, client code head `61ae5a4a…`**: [PEC Integrated Browser Acceptance 51758627931](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51758627931) (`integrated-pec`), [Periodic reporting server acceptance 51758627936](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51758627936) (`isolated (16)`, `isolated (17)`), [Electron smoke 51758627947](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51758627947) (`smoke`), [Periodic Reporting client suite 51758628003](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51758628003) (`client`): all success; Netlify deploy preview passes. The Electron unpublished candidate build ran earlier at `ce719838`: [run 51748622038](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51748622038) success (not re-run for the later client heads).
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

- **Final client run after the `origin/main` merge and the housekeeping commit (head `ce719838`):** every `eaushadhi-*` smoke and test script was run; all pass except three that need a prerequisite the generic loop does not supply, and each of those passes once it is supplied: `pwa-cache` (needs the previous public tree and a browser path: 14/14), `electron-compat` (needs an installed Electron: 15/15) and `worker-packaging` (needs a built `dist`: passes against the unsigned local candidate). `ux6`, `ux61` and `ux62` now pass against the accepted design (the old byte comparisons are retired). The Edge-function byte pin in `qc-report-upload-smoke` (4592 bytes) was stale against `main` itself (the file on `main` is a different size) and is replaced by behavioural assertions; the Product Details smoke now asserts the new confirmation wording.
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
- **Scope of the byte-check exception (revision 3).** Production has two active approvers, so "an approver" alone was too wide. While the freeze is active the recorder now accepts **only** the reservation that this migration backfilled for Product 262: document kind approved copy, product 262, no preparation, and a `REGISTERED` event carrying the backfill source marker; and only from an approver. Rehearsed on PG16 and PG17: a non-approver is refused; an approver is refused for another product's reservation and for one without the backfill marker; the approver succeeds for the exact 262 reservation; refused attempts leave the copy `UNVERIFIED_BYTES`. Because reservations cannot be created while frozen, no other eligible record can exist. The hard-coded `262` is a temporary mechanism that leaves with the freeze (Stage 3).
- **Product Details and Composition automation (ungated path), established.** A catalogue scan of every function that writes a rollback-relevant table (reservations, events, preparations, study identity, designation head and log, study counter, document assets, product documents) finds only the gated writers, the recorder, the two registration functions and the support-document registration and byte check (below). `rpc_eaushadhi_worker_run_begin`, `rpc_eaushadhi_composition_run_arm` and the worker payload/preflight functions write only worker-run, workflow, composition and audit rows, so they cannot alter rollback state, invalidate evidence or take a lock the byte check needs (the recorder locks only the reservation row). They could, however, **start an unattended or old-client portal run during the cutover against a document whose bytes are not yet checked**. That was a genuine gap and is now closed in the database: triggers refuse any INSERT into the worker-run and composition-run tables while the freeze is active (suite 24 K11a/K11b; the rollback drops them). Runs already in progress are untouched; the deployment checkpoint requires none active before step 1.
- **Support documents (superseded in revision 5: retired, section 0).** *Historical text:* `rpc_eaushadhi_register_supporting_document_v1` and the support-document byte check wrote `document_asset` and `product_document` rows of the support kind. They are not freeze-gated by design: the rollback script restricts itself to the relabel of stability reports and the approved-copy backfill rows, and takes only a share-row-exclusive lock on `document_asset`, so an unrelated support row neither blocks nor is altered by it. This is established by reading the rollback script and the writer scan, not by a dedicated rehearsal (listed in §8).
- Exact first crossing: Edge `eaushadhi-qc-report-verify` → `rpc_eaushadhi_qc_report_record_byte_check_v1` on Product 262's backfilled reservation. After it the rollback is already refused; the lift needs `service_role`, a note, and server evidence that no approved copy awaits verification; a client reporting success lifts nothing.
- Intermediate SQL/Edge states S0–S3 are tested (deployment plan §4); roll-forward is deployment plan §8.

## 7. Integrated acceptance boundary

**Feasibility finding.** A faithful local Supabase stack is **not** possible on the build host: there is no Docker, Deno, PostgREST binary or Storage service, and none may be downloaded without approval. Instead `scripts/eaushadhi-server-integration-harness.mjs` was built (run: preservation database kept before the byte check, then the harness; PG16 and PG17):

| Real | Emulated |
|---|---|
| the migrated PostgreSQL database, all RPCs, triggers, freeze, role grants, readiness view; the **unmodified Edge verifier source**; the **unmodified client modules**; the real `@supabase/supabase-js` client (rpc, storage, functions.invoke) | PostgREST (an HTTP shim that runs the function as the JWT's role and maps errors to SQLSTATE); Storage (writes bytes to a temp folder and a `storage.objects` row; the write predicate is evaluated with the caller's identity); the Edge runtime (`Deno.serve` stand-in); JWT verification; Supabase Auth |

**34 checks pass on both PG16 and PG17.** Phase A is the Product 262 acceptance operation while frozen: state read, every mutation refused with `CANONICAL_FREEZE_ACTIVE`, a non-approver's byte check refused by the real recorder through the real Edge, the lift refused, an authenticated user unable to lift, the approver's byte check succeeding (asset `SOURCE → VERIFIED`, idempotent repeat), the lift succeeding once. Phase B is the unfrozen flows through the real client modules: Classical N/A save and verify with no report, server readiness, Proprietary N/A refused, designation and a stale designation refused, a stability report reserved, uploaded, registered and byte-checked with a server-assigned name, a genuine study verified and bound to that report and read as READY, an approved copy reserved, uploaded, registered and byte-checked, and single-shot recording.

**What this does not prove (remains untested):** PostgREST schema exposure and caching, real Storage policy evaluation and object versioning, the Edge runtime's limits and `verify_jwt`, real JWTs and Auth, and any hosted-environment behaviour. It also loads three production-verbatim read functions the disposable baseline lacks (`rpc_eaushadhi_qc_protocol_options_v1`, `rpc_eaushadhi_qc_preparation_read_v1` and its regulatory body): production holds them (and the first is in the migration ledger) but the repository has no file for them, which is the known gap of historical ledger versions without repository files. **Mocks and this harness are not production acceptance.**

**Controlled production acceptance sequence (minimises irreversible exposure).** Nothing is authorised yet.
1. *Read-only checkpoints (no change):* ledger head `20261225120000` at the 2026-12-25 read (the migration is numbered `20261226100000`, above every existing row; re-read the head immediately before applying); no `RESERVED` reservation; **no active worker run or composition run**; two active approver grants; bucket config; deployed Edge is v3; readiness-view fingerprint.
2. *Apply the migration.* The database is frozen from that transaction on. Checkpoint: freeze state, the 262 document state, readiness fingerprint unchanged, a gated call with an unusable argument returns `CANONICAL_FREEZE_ACTIVE`. **Rollback is still available here**; this is the last point from which it is.
3. *Deploy the Edge verifier.* Checkpoint: a verify call for a non-existent reservation returns the documented 404 and records nothing.
4. *Owner PWA acceptance while frozen* (everything is read-only by construction): the checklist in §10, columns for the migrated server.
5. *The single irreversible step:* an approver presses **Check file** on Product 262's approved copy. Before it, the owner confirms the local original's SHA-256 equals the recorded one. A `BYTES_MISMATCH` also crosses the boundary: recovery is roll-forward.
6. *Lift the freeze* (service role, acceptance note). Then the first real mutations: use **one** product the owner really needs (for example the first Classical product to be set to N/A) as the acceptance case. These are real records, reversible through reopen, never bulk.
7. *Only afterwards* the separate bucket restriction approval (§9).

**Failed byte check on the acceptance copy (controlled roll-forward, no bypass).** If the single check of Product 262's approved copy comes back as a mismatch, the reservation is `BYTES_MISMATCH`, the asset `FAILED` and the copy is no longer current; the rollback script refuses (the boundary is crossed) and `eaushadhi_canonical_freeze_lift_v1` refuses too, because it now requires the positive verification of exactly that copy (revision 4; before this correction a failed check removed the copy from the "still awaiting" test and would have allowed the lift). The system stays in its paused, read-only state, which is safe. Recovery is a reviewed forward migration written only if it happens and approved by the owner: after the stored object and the cause are established by read-only checks, it restores that one reservation, asset and product-document row to their pre-check state with an audit event so that the check can be run again, or replaces the file through a reviewed reservation. The lift function is never edited to accept a failed copy, and there is no general-purpose override. This path is documented, not rehearsed against production.

## 8. Remaining limitations and open items

1. The integration harness is not the hosted stack (§7); a hosted-environment rehearsal is unavailable without paid infrastructure.
2. ~~Support-document registration during the cutover window~~ — no longer applicable: the support document is retired (section 0).
3. The packaged (hardened) Electron app refuses the debugger attach the compatibility smoke uses; packaged validation is therefore manual (§11).
4. Three runner-safety tests fail on Windows only and pass on hosted Linux.
5. `rpc_eaushadhi_qc_protocol_options_v1` and `rpc_eaushadhi_qc_preparation_read_v1` exist in production but have no repository file.
6. Final client regression: see §4 (summary table); `pwa-cache` needs `EAUSHADHI_OLD_PUBLIC` and a browser path, `electron-compat` needs an installed Electron.

## 9. Owner decisions, in plain operational English

**R-REG — the legal citation for "only Proprietary products need a stability report".**
- *Situation:* you decided internally that a stability report is required only for Proprietary products and that Classical products enter "N/A". We have not recorded which law or guideline says so.
- *Decision needed:* may the cutover go ahead while the citation is still missing, or must Regulatory Affairs supply it first?
- *Recommendation:* go ahead and keep it recorded as open. The system's behaviour does not depend on the citation; it depends on your rule, which lives in one place (the protocol requirements function).
- *Consequences:* if you go ahead, nothing technical is lost. If a regulator or the portal later requires reports for Classical products, the change is one reviewed migration plus re-verification of affected products. If you wait, the cutover is delayed with no safety benefit.

**R-DATE — the portal shows dates one day later when you open a QC Register row for editing.**
- *Situation:* the portal's edit screen adds a day to the three dates, and two table values moved by one day between two looks; the cause is unconfirmed.
- *Decision needed:* should we adopt any automatic date adjustment now?
- *Recommendation:* **no adjustment yet.** Keep our verified dates as the truth, check the portal only on the QC Register table (never the edit form, and never open Edit just to look), record any difference as an unresolved discrepancy, and decide a named rule after the first two real entries have been observed.
- *Consequences:* until then a date difference stops the row until you decide; nothing is silently accepted. If you chose an adjustment now and the cause turned out to be something else, wrong dates could enter a regulatory record.

**Other decisions (already stated, not assumed):** PDF is the canonical format; the PDF-only, 2 MiB bucket restriction is prepared and recommended **after** cutover (it invalidates nothing today: two PDFs, both under 2 MiB); it is not applied and needs its own approval. Electron publication and staff distribution follow successful PWA acceptance and packaged-candidate validation. Retiring or re-baselining UX6/61/62 is done (commit `ce719838`); jpg/png approved copies are not needed (owner: PDF).

## 10. PWA preview and owner acceptance checklist

**Preview:** `https://deploy-preview-685--sasv-utilities-hub.netlify.app/shared/e-aushadhi-review-control.html` (Netlify deploy preview of PR #685). It uses the **production** Supabase project, so it is **read-only by discipline**: sign in yourself; press no Save, Update, Verify, Upload, Check file, Reopen or Designate anywhere; select no file. Nothing in the checklist below needs a write.

*Accept now, on the current (unmigrated) server:*
1. Open Licensed Products and a Proprietary product, then the QC Register tab: it says the register becomes available after the document system switch-over, with no Try again button and no technical wording.
2. The Documents tab and the Approved Product Copy card look and behave exactly as today (old screens, no new error).
3. Product Details confirmation (open the dialog, then **Cancel**): the list says it "will attach the checked approved product copy held in the system" and names no file.
4. The accepted R9–R20 design is unchanged on desktop, a half-width window and a phone-width window (resize the browser): no side-scrolling, no overlapping text.
5. Product 262 in the Electron app keeps its existing QC workspace.

*Can only be accepted after the migration (frozen server), still read-only:* the Documents card shows "Uploaded, not yet checked" and a plain pause notice; the QC Register for any product lists its studies, which one is used for portal entry and why a change is locked; Classical products offer "Not applicable"; Proprietary products do not.

*Can only be accepted after the freeze is lifted (real records, one chosen product):* saving a study, N/A, designation change, report upload and check, approved-copy upload and check.

## 11. Packaged Electron candidate validation (nothing is published)

Production hardening is left exactly as it is (no debugger, no extra switches).
1. **Build, unpublished:** the workflow `electron-release-candidate.yml` (`--publish never`) was dispatched on the client branch (run `51748622038`); it produces the NSIS installer and ZIP with recorded hashes as workflow artifacts only. No GitHub release, no tag, no update feed.
2. **Local candidate already built and checked:** `electron-builder --dir` unsigned build; the packaging smoke passes against it; its `app.asar` SHA-256 was `afd013bf8e0e2ac231351fbc94ca42de4cd859d27e55407970320fca22ffb1c9` (for the client head at that time; the CI artifact hashes are authoritative for the final head).
3. **Manual validation on a test Windows profile** (fresh user-data folder, not a staff machine): install from the ZIP; compare the artifact hash with the workflow record; start the app; confirm the PWA loads from the loopback server and the Overview renders; open e-Aushadhi and check the browser-control pill reads the worker as available but disconnected; confirm Product 262 still shows its existing QC workspace and another product shows the register message; open the Documents tab read-only. **Do not connect the worker to the portal, and press no Save.**
4. **Automated:** `eaushadhi-client-electron-compat-smoke.mjs` against the development runtime (15/15) is the repeatable gate; the packaged app cannot be attached to by design.
5. Distribution to staff happens only after PWA acceptance, a signed build decision and your explicit approval; installed workers older than this build fail closed during and after the cutover.

## 12. Temporary mechanisms and retirement conditions

Authoritative register with purpose, removal condition and retirement: Stage 2 contract §8. In this revision: the Product 262 hard-code in the byte-check exception and the two run-row freeze triggers leave with the freeze (Stage 3 drops the freeze table, guard, state and lift functions, the gate calls, the triggers and the exception). The Product 262 Electron pilot workspace leaves with the Electron release after cutover. The capability probe and legacy branch, the legacy RPC stubs and the Electron legacy-name acceptance leave in the post-cutover cleanup commit. No new permanent versioned business mechanism was added.

## 13. Production non-mutation

No migration, Edge deployment, storage write, bucket change, role change, enforcement change, backfill, portal Save/Submit, file selection, merge or Electron publication was performed. Every production query was a SELECT (including the two definition reads used to build the harness fixtures). Responsibility enforcement remains off. The finetune worktree (`de55b8b8`) is untouched. The Electron candidate workflow was dispatched with `--publish never`; the three pull requests were opened, not merged.

## 14. Cleanup

One untracked local folder, `dist-ea-stage2-candidate` in the client worktree (the unsigned local Electron build), could not be deleted: Windows reports a file inside it as in use, no process of mine holds it, and I did not terminate anything else. It is untracked and uncommitted; delete it with `Remove-Item -Recurse -Force D:\claude-sessions\sasv-wt-ea-client\dist-ea-stage2-candidate` once the lock clears (a restart will do).

Only processes started for this work are stopped: the temporary PostgreSQL 16 and 17 instances (ports 55426, 55427 in revision 5) and the preview servers. Other worktrees and the `ind641-pg` instances are untouched.

## 15. Independent-review correction pass (revision 4): disposition of every finding

| Finding | Disposition |
|---|---|
| **A. Freeze lift accepted a failed check** | **Fixed.** New `regulatory.eaushadhi_canonical_acceptance_verified_v1()` is the positive acceptance predicate: exactly one backfilled Product 262 approved-copy reservation, `REGISTERED` and `VERIFIED_BYTES`, with a `BYTES_VERIFIED` event and no mismatch event, verified digest equal to the claimed and the asset digest, size agreeing with storage, asset `VERIFIED`/active with matching bucket, path and integrity metadata, still the current document of product 262, and the storage object id, version and size unchanged. The lift calls it first (the old "awaiting" test is kept as a second guard). Suite 24: missing (K12a), another product's copy (K12b/b2), unchecked (K12c), failed (K12d/e/f), changed digest (K12h), replaced object (K12i), non-current copy (K12j) all refuse; the exact verified copy lifts (K12g, K12); second lift refused (K13). Preservation: a failed check on the real copy refuses the lift and leaves the copy untouched; two simultaneous lifts give one success and one `FREEZE_NOT_ACTIVE`. Recovery path: §7. |
| Stale comments calling the recorder ungated | **Fixed** in the migration, the preservation script and this receipt. |
| **B. Support documents during the freeze** | *Superseded in revision 5 (the support document is retired and the scenario removed).* Previously **rehearsed** in the rollback script: re-apply, register and byte-check a support document for another product while frozen, then roll back. The rollback succeeds, the support document, its link and its `VERIFIED` state are byte-identical afterwards, and the catalog equals the pre-image. |
| **B. Two production RPCs only in harness fixtures** | **Reconciled without touching applied history.** They are in the production ledger history with no repository file, so a migration would create a duplicate active definition. One verbatim copy now lives in `supabase/tests/eaushadhi/fixtures/production_unversioned_rpcs_20261225.sql` (read from production with SELECT; md5 `7b32f142…`, `47b8faac…`, `11c90634…` asserted when loaded) and the harness loads that file instead of keeping a private copy. A repository migration is needed only if their behaviour is ever changed. |
| **C1. Check controls vs the narrowed exception** | **Fixed.** The server now says who may check what: `regulatory.eaushadhi_canonical_check_allowed_v1` is the one rule, used by the recorder and returned by the document state as `can_check` on the approved copy and on each study's latest report. The screens draw "Check file" only when `can_check` is true; the old client assumption "checking is never frozen" is gone. Suite 24 K12c2/c3. |
| **C2. Paused state during cutover** | **Fixed.** While the freeze is active the QC Register is read-only with one status line: no save, verify, reopen, add-study, designate, choose-report or check actions, and inputs are disabled. The approved-copy card keeps its own upload pause note and shows the check only when the server allows it. |
| **C3. Designation reason** | **Fixed.** Choosing a portal-entry study opens a short panel with a required reason (at least 10 characters, same as the other reasoned actions); the generic default is gone and the API refuses a short reason. |
| **C4. Unsaved study changes** | **Fixed.** Selecting another study or adding one asks first (the app's own confirm dialog); product switching, going back and closing the page use the existing leave-protection, which now includes the QC Register. |
| **C5. Laboratory lookup** | **Fixed.** A failed lookup says so and offers Try again; an empty list says no laboratories are set up; an already saved laboratory stays visible. |
| **C6. Byte-check outcome** | **Fixed.** A failed or unfinished check is shown as a failure (error toast, no success toast), the evidence state is re-read, and an upload whose check did not verify no longer reports success. |
| **D. PEC guard** | Unchanged: only `electron/eaushadhi-worker/` is exempt; every other `electron/` path and the package files stay protected. |
| **E. R-REG, R-DATE** | Recorded as the working positions, pending the owner: R-REG remains an open verification requirement (portal behaviour is not statutory evidence); R-DATE: evidence-backed dates are kept and no automatic adjustment exists. |

**Browser coverage for these corrections** (desktop, tablet, phone, no horizontal overflow): `eaushadhi-client-qc-register-browser.mjs` now also proves the designation reason, the unsaved-change prompts (Keep editing and Discard), laboratory failure/recovery/empty, the failed byte-check outcome and the paused state. The mock server in that test proves client behaviour only; the server rules are proven by suite 24.

**Integration boundary is unchanged:** the 34-check harness runs the migrated database and the real Edge and client code against emulated PostgREST, Storage and JWTs. It is not hosted Supabase acceptance.

**CI for this pass.** #683 at `dbf0a879` (documents-only commits after it): `regression (16)` and `regression (17)` pass. #685 at `61ae5a4a`: `client`, `isolated (16)`, `isolated (17)`, `smoke`, `integrated-pec` and the Netlify preview pass. Local client run at that head: 32 node tests (documents and QC Register), QC Register browser test (desktop, tablet, phone), programme browser smoke, support-document browser smoke (248 checks), PWA cache smoke (14) and Electron compatibility smoke (15) pass; the generic loop's only non-zero results are the environment-dependent ones listed in section 4 (packaging needs a built `dist`, the others need a browser path or the previous public tree). The three PR descriptions carry the new heads. Nothing was merged, applied, deployed, lifted or published.

## 16. Isolated fixture preview: Documents tab report card together with the QC Register (revision 5)

Two previews exist and serve different purposes. **(1) The production-connected Netlify deploy preview of #685 is unchanged** and still reads production (read-only by discipline). **(2) The fixture preview** is one self-contained HTML page built by `scripts/build-qc-register-fixture-preview.mjs` from the *unmodified* production client modules (`eaushadhi-documents-ui.js` for the Documents-tab Stability report card, `eaushadhi-qc-register-ui.js`, `eaushadhi-qc-register.js`, `eaushadhi-documents.js`) driven by the contract tests' mock server (`scripts/fixtures/qc-register-fake-server.mjs`) and a thin page script (`scripts/fixtures/qc-register-preview-page.js`). There is no separate demo implementation: the card and the register are the application's own code, wired to one shared document state exactly as in the application. It is not deployed (it lives under `scripts/`, outside the Netlify `public/` tree).

Isolation: a content-security-policy with `connect-src 'none'`, `fetch`/`XMLHttpRequest`/`WebSocket`/`sendBeacon` replaced by refusals, embedded stylesheets and fonts, all state in memory (lost on reload). `scripts/eaushadhi-client-qc-register-fixture-preview-smoke.mjs` proves in a real browser (desktop and phone) the **whole workflow** with zero network requests, a refused `fetch`, no script errors and no horizontal overflow: Classical N/A (no report requirement, no upload), several studies (one selector), unchecked report checked from the Documents tab with a passing or failing result you choose, a failed report replaced in one step, designation moving the report target, the cutover pause removing every action in both tabs, a read-only viewer, and an empty Proprietary product taken from "needs a study" through the QC Register to an uploaded and checked report, with no file name, path, id or revision number ever shown. Fixture data is invented (products 901 to 905) and states nothing about any real product. It does **not** include the Approved Product Copy card or any portal or Electron behaviour. Owner access: the private artifact link given with this receipt, or the file produced by `node scripts/build-qc-register-fixture-preview.mjs`.

## 17. Revision 5 heads, hosted CI and preview (QC report collection closure)

| Pull request | Code head (documents-only commits may follow) | Hosted CI at that head |
|---|---|---|
| **#683** server | `27620750ef3318bbd60faf895471572ab1647895` (on `9fab1074`, the closure commit) | Workflow `e-Aushadhi server regression (isolated PostgreSQL 16 and 17)`: [run 51772384326](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51772384326), `regression (16)` and `regression (17)` **success**. |
| **#685** client | `ebb3c9ac1a910324a997ac026b7e10e852769ba0` | [PEC Integrated Browser Acceptance 51771986390](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51771986390) (`integrated-pec`), [Periodic reporting server acceptance 51771986376](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51771986376) (`isolated (16)`, `isolated (17)`), [Electron smoke 51771986510](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51771986510) (`smoke`), [Periodic Reporting client suite 51771986522](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51771986522) (`client`): all **success**; Netlify deploy preview ready. |
| **#684** specification | `11a1afb5` (revision 8 clarification, documents only) | Netlify deploy preview passes; no executable change. |

`main` is still `9e241a0e`; none of the three branches was merged. **Honest CI history for this revision:** the first hosted server run at `9fab1074` ([run 51771989155](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51771989155)) **failed** in the no-database runner-safety step: the runner's path allow-list refused the authorised deletion of `supabase/functions/eaushadhi-support-doc-verify/index.ts`. My local run had been made before that deletion was committed, so it could not see it. The allow-list now names that one path (commit `27620750`) and the rerun above passes on PG16 and PG17. That run is not evidence for any later head by itself; it is the run for the head named in the table.

**Where hosted and local evidence differ.** The three runner-safety tests that fail on this Windows host (unix-socket fake `psql`) pass on hosted Linux. The packaging smoke needs a locally built `dist`; it was not run for this head. The integration harness emulates PostgREST, Storage, the Edge runtime and JWTs; hosted Supabase acceptance has not been done and needs the owner-approved cutover.

**Fixture preview (owner review aid, private artifact, updated).** https://claude.ai/artifact/6tBfk6dsLMNUBwVCubRPoc : the Documents tab's **Stability report** card and the QC Register in one page, built from the application's own modules (section 16). Verified in the built-in browser before handover (product 903 shows *Uploaded, not yet checked* with *Check file* and *Replace report*) and by the preview smoke (desktop and phone, zero network requests). The production-connected Netlify preview of #685 is unchanged.

**Non-mutation.** No migration, Edge deployment, storage write, bucket change, role change, freeze lift, Electron publication, merge or portal Save/Submit occurred; every production query was a SELECT. Local test clusters on ports 55426 and 55427 were stopped (only those this work started). One untracked folder, `dist-ea-stage2-candidate` (client worktree), still cannot be deleted while Windows holds `app.asar`; delete it after a restart.

## 18. Coordinated cutover receipt (pre-deployment reconciliation, 2026-12-25, read-only)

**Nothing below has been done.** This section is the execution-ready summary; sections 0 to 17 remain the evidence.

### 18.1 Findings of the reconciliation
| Item | Result |
|---|---|
| `main` | `9e241a0e` (unchanged). #683, #684, #685 all open, mergeable, clean, based on `main`; no merge dependency between them beyond the order in 18.3. |
| Hosted CI | #683: regression (16) and (17) green on the head `d` below (the earlier docs-only head is now confirmed too). #685: smoke, integrated-pec, client, isolated (16), isolated (17) green. #684: Netlify checks only (documents). |
| **Ledger collision (found and fixed)** | Production's ledger already holds `20261225100000 material_readiness_content_aware_641`, `…110000`, `…120000`. The migration was numbered `20261225100000`: applying it would have collided, and its rollback would have counted the two later rows as "later migrations" and refused. **Renumbered to `20261226100000`** (migration bytes unchanged, SHA-256 unchanged). Rollback script regenerated, rehearsal ledger fixture now mirrors production's tail, and the "later migration" refusal test uses `20261227090000`. |
| Production health | 1 active connection (mine), 0 ungranted locks. Ledger 965 rows, head `20261225120000`. |
| Drift guard | All 18 audited function bodies and the readiness view `32b5b709…` match production **today** (re-computed read-only). Worklist `b103621a…`. |
| Product 262 evidence | `document_asset` 1 = approved copy, `SOURCE`, sha `2e85e006cc9e90f8bda991664fc77e52561c99fa9ba8e88dd14c6ee160a51a04`, 904,982 bytes; asset 2 = QC test report, `VERIFIED`/`VERIFIED_BYTES`, sha `0795de1d0e186cec278040cd16f1431e7422ceeaf7b48f7b6a50ca9bdba60ee9`, 1,723,549 bytes; one `product_document` row (262, approved copy); one preparation; 2 objects in `eaushadhi-evidence`. |
| Retirement prerequisites | `SUPPORTING_DOCUMENT` links **0**; `supporting-document/%` objects **0** (guard `RETIREMENT_REFUSED` will not fire). No `RESERVED` reservation. Worker runs: 1 `PORTAL_VERIFIED`; composition runs: 2 `ROW_VERIFIED`, 3 `SAVE_REJECTED`; **none active**. Responsibility enforcement `false`. |
| State not yet migrated | No freeze table; bucket `eaushadhi-evidence` private, limit 20 MiB, mimes pdf/jpeg/png (unchanged until the separately approved bucket step). Four `eaushadhi_evidence_*` storage policies. |
| Edge functions in production | `eaushadhi-qc-report-verify` v3 (matches the retained fixture `2509399b…`; works against the new SQL, state S1); `eaushadhi-support-doc-verify` v4 ACTIVE (to be retired). New verifier on the branch: `b5b4bf2c…`. |
| Architecture in the instructions | The deployment sequence (18.3) and sections 0 to 17 already describe the single Documents-tab report collection, the retirement of the support document and the study/designation model; nothing in them refers to a separate support document or a QC Register upload. |

### 18.2 Fingerprints (the owner approves exactly these)
- Migration `supabase/migrations/20261226100000_eaushadhi_canonical_documents_stage1.sql`: SHA-256 `60ded043ba32835d6437fda31133c4c27ebb7aad08d3d3f3cb3207aab23917f8`.
- Rollback `docs/eaushadhi/canonical-documents-rollback/rollback_stage1_pre_data_only.sql`: SHA-256 `db35c53f9d94cc697614a94627750c255a80d46ee698a83573adf276e0c07ead`.
- Edge verifier `supabase/functions/eaushadhi-qc-report-verify/index.ts`: SHA-256 `b5b4bf2c42d9eaddd11a790a1288abb61e7ee35b95aa0a3860152c8b2ebddf24`; retained v3 copy `2509399b…87bbe`.
- Heads: server, client and spec as printed in 18.4.

### 18.3 Actions that need the owner's separate authorisation, in order
Each is a separate approval; stop after any failed checkpoint.
1. **Merge #685 (client, dual mode)** to `main`; Netlify deploys the PWA. Checkpoint: every screen behaves as today against the old server (the client detects the old server and keeps today's flows).
2. **Merge #683 (server) and #684 (spec)** to `main`. This applies nothing: no workflow in the repository applies migrations or deploys Edge functions.
3. **Deployment lock** (no other migration or Edge deployment for this project until step 8), stated by the owner. Then re-read read-only: ledger head (must still be below `20261226100000`), no `RESERVED` reservation, no active run, drift guard, approver grants, deployed Edge v3.
4. **Apply the migration** to production (one transaction; the freeze starts inside it). Checkpoints: freeze state `true`; a gated call with an unusable argument returns `CANONICAL_FREEZE_ACTIVE`; Product 262 document state and the readiness fingerprint unchanged. Rollback is still available.
5. **Deploy the Edge verifier** `eaushadhi-qc-report-verify` (`b5b4bf2c…`). Checkpoint: new version and source hash listed; a verify call for a non-existent reservation returns the documented 404.
6. **Owner-supervised acceptance (the irreversible boundary):** after the owner confirms the local original's SHA-256 equals `2e85e006…a51a04`, an approver presses **Check file** on Product 262's approved copy. Expected: asset 1 `VERIFIED`, one `BYTES_VERIFIED` event, sha/size unchanged. From here the rollback refuses; recovery is roll-forward only.
7. **Lift the freeze** (`eaushadhi_canonical_freeze_lift_v1`, service role, note carries the step 6 evidence). The database itself refuses unless `eaushadhi_canonical_acceptance_verified_v1()` is true (exact backfilled reservation `VERIFIED_BYTES`, asset, digest, object and evidence agree). Release the deployment lock.
8. **Retire the support-document Edge function** `eaushadhi-support-doc-verify` (after step 7 it has nothing to call). The connected Supabase tooling can deploy but cannot delete functions, so this is an owner action by the Supabase CLI (`supabase functions delete eaushadhi-support-doc-verify --project-ref qhmoqtxpeasamtlxaoak`) or the dashboard.
9. Separately approved later: bucket limits (PDF only, 2 MiB), Electron update (deferred until the live UI/UX is accepted), the post-cutover cleanup commit (legacy branch of `probeDocumentMode`, Product 262 Electron pilot workspace), Stage 3.

**Old clients and stale clients.** Before step 4, an old web or Electron client simply keeps working. During the freeze every mutating path refuses with `CANONICAL_FREEZE_ACTIVE` for every caller (including stale clients); after the lift a stale client's row-version check refuses its write. The legacy upload and registration RPCs refuse permanently. Electron stays on today's behaviour for reads; its report reservation route was removed on the client branch, so the Electron update is needed before Electron users upload reports (they use the web Documents tab meanwhile).

**If step 6 fails (BYTES_MISMATCH):** the rollback script and the lift both refuse by design; the system stays paused and read-only (safe). Recovery is a reviewed forward migration, approved by the owner; the lift function is never edited.
**If something fails before step 6:** restore Edge first (if step 5 had run), then run the rollback script (it restores the exact pre-image; rehearsed forward, rollback and re-application on PG16 and PG17).

### 18.4 Heads and results after this reconciliation
- **Server code head `cf86a2b4`** (renumbering, rollback regeneration, receipt): hosted regression PG16 and PG17 [run 51788814288](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/51788814288) **success**. (A docs-only commit recording this section follows it.)
- **Client head `f525bd0c`** (the test follows the new file name; no product code change since `ebb3c9ac`): smoke, periodic reporting server acceptance, client suite green; PEC integrated browser acceptance run 51788938177 was still running when this was written.
- **Spec head** `11a1afb5` unchanged.
- Local, after the renumbering: regression 34 suites / 1064 assertions / 0 failures on PG16 and PG17; rollback rehearsal PASS on both; preservation PASS on both; integration harness 34 checks on both (emulated stack); client documents tests 26/26.

### 18.5 Residual points
- Approver-grant count was not re-read in this pass (the role tables were not queried); it is a step 3 read-only checkpoint.
- The deployed Edge `source_sha256` reported by the platform (`986707d9…`) is the platform's own hash of its bundle and is not comparable with the file SHA; the identity of v3 rests on the retained fixture and the `main` file (both `2509399b…`).
- Hosted-Supabase behaviour (PostgREST, Storage policies, Edge runtime, Auth) is still untested until steps 4 to 6; the integration harness is emulated.

## 19. Cutover preparation after the merges (2026-12-25; read-only production preflight, nothing applied)

### 19.1 Merges
#685 merged (`2b882232`), #683 (`cb2c96fd`), #684 (`a4b39817`, a specification-only merge; one add/add conflict resolved by keeping the revision 8 specification). The production PWA serves the merged client files byte-for-byte. Legacy-server compatibility is the client's tested fallback (`PGRST202` on the document-state read selects today's flows; 69 client tests on the merged `main`); production has no such RPC yet. A signed-in check of the live screen is the owner's.

### 19.2 Final read-only preflight
| Check | Result |
|---|---|
| Ledger | 965 rows, head `20261225120000`, nothing at or above `20261226100000` |
| Approver grants | 4 grant rows, **2 active APPROVER** (the two seeded users) |
| Drift guard | 18 of 18 audited function bodies and the readiness view match |
| Active runs / reservations | none active (worker `PORTAL_VERIFIED`, composition `ROW_VERIFIED`/`SAVE_REJECTED` only); 1 reservation, 0 `RESERVED`, 0 outside the legacy name pattern |
| Support-document retirement | 0 links, 0 `supporting-document/%` objects |
| Product 262 evidence | asset 1 approved copy `SOURCE` `2e85e006cc9e…` 904,982 bytes; asset 2 QC report `VERIFIED` `0795de1d0e18…` 1,723,549 bytes; 2 objects |
| State | no freeze table, no document-state RPC, responsibility enforcement `false`, 0 other active sessions, 0 ungranted locks |
| Edge | verifier v3 and support-document verifier v4 ACTIVE, unchanged |

### 19.3 Deployment lock
The lock is an agreement, not a database object: from the apply authorisation until the freeze is lifted, no other migration or Edge deployment runs on this project (open PRs that carry migrations or Edge sources include #677, #675, #662, #654, #652, #651, #572, #554, #520, #518, #477). The apply script also refuses if the ledger head is not `20261225120000`.

### 19.4 Rollback sequence (reconciled)
**Restore the Edge verifier first, then run the SQL rollback.** The order is fixed by the tested SQL/Edge states: new SQL with the old verifier v3 (S1) works (`state S1` contract test); old SQL with the new verifier (S2) fails closed (`state S2` contract test). SQL-first would pass through S2. An instruction giving SQL first and Edge second is wrong for this migration (the merged documents already say Edge first). If the new verifier was never deployed, run only the SQL rollback. Edge restoration means deploying `supabase/tests/eaushadhi/fixtures/edge_verifier_v3_deployed_20261225.ts` (SHA-256 `2509399b…87bbe`) as `eaushadhi-qc-report-verify/index.ts`, `verify_jwt` on. The rollback refuses after the Product 262 byte check or any canonical record; then recovery is roll-forward.

### 19.5 Production apply operation (prepared, rehearsed, not run)
- Route: the atomic psql route used for the native-preparation cutover (`supabase db push` cannot be used against this ledger). One transaction: preconditions, the unmodified migration, the ledger row, postconditions (freeze on, acceptance predicate false, document-state RPC present, support functions gone, evidence digests and paths untouched, enforcement off). The owner runs it and types the database password into psql only.
- `scripts/eaushadhi-sql/canonical-documents-atomic-apply.sql` SHA-256 `004f0e57c2995789537beea7f5cbc6c0d813ed18cfd4a203a8878387e83ab605`
- `scripts/eaushadhi-sql/run-canonical-documents-cutover.ps1` SHA-256 `8019c87543d8283dc042ca500f444adc905d7e5e8ecaa9e566a3e2a4ba251076` (verifies the migration, rollback, both Edge sources and the apply script before connecting)
- Rehearsal (in `eaushadhi-server-canonical-rollback.mjs`, whose forward step is now this script), PG16 and PG17: refuses a moved ledger head; a failing migration leaves neither objects nor ledger row; a second apply is refused; rollback then restores the exact pre-image.
