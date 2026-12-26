# Issue #641: report generation failure found at owner acceptance of PR #682 (2026-12-24)

Result: **server defect, not a client defect.** Originally written before any production change; the owner then authorised the correction, which is now **applied**: see `IND_641_PIPELINE_FIX_DEPLOYMENT_RECEIPT_20261224.md`.

## 1. The actual error (production, read-only, as the owner probe account, rolled back)

| Field | Value |
|---|---|
| Call | `ei_periodic_report_document_v1(p_kind, p_end)` for `daily 2026-12-23`, `weekly 2026-12-20`, `monthly 2026-11-30` |
| SQLSTATE | `42702` (PostgREST returns this as HTTP 400) |
| Message | `column reference "s" is ambiguous` |
| Detail | `It could refer to either a PL/pgSQL variable or a table column.` |
| Hint | none |
| Where | `periodic_private.section_v1(...)` line 122, called from `periodic_private.render` (document) |

## 2. Root cause

`periodic_private.section_v1` declares a PL/pgSQL variable `s text:='PROVISIONAL'`. Migration `20261222190036_ei_final_closure_evidence_correction_641` (the #675 evidence correction, deployed 22 Dec) patched the `pipeline` section's queue-gate lookup to

`periodic_private.peq_gate_state_v1((array_agg(to_jsonb(s)))[1]) g ... FROM public.priority_queue_snapshot_current_month s`

so the table alias `s` collides with the variable `s`. PostgreSQL refuses the statement at run time.

The statement is reached only for the `pipeline` section **when the caller holds both `production-execution-queue` and `mrp-material-board` and the materials lens**, that is the owner and executives. Every report document is built from all sections, so for such a caller every daily, weekly and monthly report fails. Callers without both rights are unaffected.

## 3. Client versus server

- The request is `{p_kind, p_end}` against the deployed signature `(text, date)`; it is correct.
- `periodic-reporting-api.js` differs from `main` only by the release token, so the preview and the production PWA send the same request. The production PWA calls the same RPC and fails the same way for the same caller; it is not a regression of #682.
- Segment `ERR_BLOCKED_BY_CLIENT`: nothing in the repository references Segment, and neither the preview page nor the production page contains it. It is the Netlify preview wrapper's analytics being blocked by a browser extension. Non-functional.

## 4. Scope check (production, read only)

All 27 section keys of monthly and the daily and weekly sets were read one by one: **only `pipeline` fails (all three kinds)**. `exception_diagnostics` reads correctly. The manufacturing statement document (`wip`, three stages) returns normally (about 228 KB). So the defect is a single statement.

## 5. Why CI did not catch it

Every existing acceptance calls `section_v1` for `material_shortages`, `exception_diagnostics` and others, but none called `pipeline` as a caller with both queue rights and the materials lens; the mock server cannot run SQL; and the browser tests run against the mock. The new harness section S calls it exactly that way.

## 6. Proposed correction (not applied)

`supabase/migrations/20261224150000_periodic_pipeline_gate_alias_fix_641.sql`: forward-only, renames the alias `s` to `qs` in those two places of `section_v1` and nothing else. Each anchor must occur exactly once, the ACL is checked unchanged, and an already-corrected function is left alone. LF-SHA256 `2159b1eb…fe1fe`.

Verified on the disposable chain fixture (real candidate, real IND migrations, harness `ind-canonical-641-coupled-run.sh`): **S1** reproduces `42702` before the correction; **S2** the pipeline section then works for daily, weekly and monthly with both rights; **S3** no enrichment without them; **S4** the ambiguous alias is gone; **S5** re-applying is a no-op. The whole existing chain still passes (`IND_FINAL_641_PASS`, `IND_CANONICAL_641_COUPLED_PASS`, `EI_EVIDENCE_641_ROLLBACK_PASS`).

Proposed production procedure, same discipline as the earlier deployment, **only on your explicit approval**: one transaction with `lock_timeout 15s`; capture `pg_get_functiondef` and ACL of `section_v1`; run the migration; insert the ledger row `20261224150000`; check ACL unchanged; commit. Then, as the owner probe account in a rolled-back block, generate daily, weekly and monthly documents and confirm success. Rollback: re-execute the captured pre-image (restores the defect, so only for an unexpected regression).

Risk: one function body changes by an alias name; no data, grant, owner or setting changes. No client change is needed, so the preview and the release token `20261224-pr29` stay as they are.

## 7. State

- PR #682 carries the proposed migration, the harness regression and the exact-hash admission (branch-scoped). The migration file is **not applied**; merging does not apply it.
- Until it is applied, the owner cannot generate any report in the preview or in the production PWA.
- No guard was weakened. No production write. No Electron release.
