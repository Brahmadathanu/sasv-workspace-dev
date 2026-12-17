# Periodic reporting · on-demand generation refinement · 16 December 2026

Production migration `20261216105254_ei_periodic_report_on_demand_v1` adds one authenticated RPC. Existing six RPCs and private evidence/snapshot tables are unchanged.

## Canonical client contract

`supabase.rpc('ei_periodic_report_document_v1', { p_kind, p_end })`

Kinds and closed IST dates use the existing v1 context contract. The return is the complete report JSON, assembled by the existing stable renderer in one statement. Its sections, source dates, completeness checks and exact decimal semantics are identical to the original complete renderer. Top-level `generation_state: ON_DEMAND` and `audience: REQUESTER_ONLY` replace frozen metadata; no snapshot_id, publication_state, published_at or capabilities are returned. No storage or issuance side effect. Repeated calls are new live reads and may reflect source corrections.

For full document generation/export, retain exactly the existing issuer/export rights checks (EI entry edit, export, Finance and KYC export as applicable). Existing read-only context and section endpoints remain available for entitled viewers; a preview does not grant full-export rights. No new permission targets. WIP still needs approved reconciled close and correct operational permissions (SQLSTATE 55000 or 42501). Error 54000 still means incomplete source export. Handle 22023 invalid dates and 42501 by clearing sensitive client state. No stale or partially generated export. New RPC has the same dedicated 30-second setting; role default remains eight seconds.

Use one transient document in memory for the interactive report, WhatsApp-friendly image summary and complete printable A4 PDF. Reuse it when switching formats, do not re-query per export; clear on close, period/identity/permission changes and sign-out. Do not persist data in app caches, IndexedDB or local storage. Preserve historical period versus current/latest position semantics and actual source evidence dates. The image is a concise visual executive summary, not a screenshot of all annexures; the PDF contains the full report including appropriate detailed appendices. WIP uses a formal statement PDF, with a concise certified-summary image and optional existing Finance XLSX. Never expose withheld data.

Remove saved-copy picker, archive/frozen generation, publish, snapshot UUIDs and other snapshot workflow controls from the normal client (PR #622). Do not call the old snapshot generation, retrieve, page or publish endpoints from the new flow. Preserve them at the database level for backward compatibility; no cleanup/deletion or automatic archiving is authorized. Do not add parallel source calculations. No distribution automation; exports use user-initiated share/download only.

## Production verification

- Inspected deployed renderer, permissions, private schema and current snapshot/close counts (both zero).
- Rollback-only production candidate checks under authenticated database role using existing issuer permissions: daily, weekly, monthly; unassigned subject denial; future period rejection; weekly seven-day data; planned collections/payments status; WIP refused (permission or close gate); zero snapshot writes.
- Migration applied successfully; migration catalog confirmed version; ACL confirms authenticated execute, anon and service_role denied; STABLE; 30-second function timeout. Existing private permission checking is intentional SECURITY DEFINER boundary, reported by security advisor just as for existing report RPCs; no direct private access or expanded data rights granted.
- Post-deployment authenticated SQL in READ ONLY transaction generated daily report successfully; snapshot count still zero.
- Signed-in production HTTP acceptance was subsequently completed from PR #622 using the owner's entitled account: daily, weekly and monthly returned 200, the daily SQL check returned all 23 sections (9,324,367 bytes) without a snapshot, and three monthly HTTP retests returned 200 in 25.1 s, 15.6 s and 15.4 s. An earlier monthly HTTP call timed out. Full-rights performance margin, physical-phone/iOS sharing and Electron remain acceptance or monitoring items. No claim that raw complete document transfer is universally performant.
- [Hosted CI 49845494693](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/49845494693) passed on PostgreSQL 16 and 17 at code commit `3d404d4f64d08a8514f3a37683ac3b1cec0a34c2`. The existing periodic workflow now executes `on_demand_acceptance.sql`, testing complete document parity, refusal, certified fixture WIP and zero routine snapshot writes. Signed disposable PostgREST tests exercised all seven RPCs with issuer isolation and WIP gate; final rollback assertion retained exactly the three deliberately issued legacy snapshots and removed every public periodic endpoint. Never execute fixture or full-API rollback scripts in production.

Rollback if needed: revoke access to the new RPC and drop only `public.ei_periodic_report_document_v1(text,date)` in a new reviewed migration; reload PostgREST schema. Existing six endpoints and records stay untouched.

## Local Claude UI handover

Continue existing PR #622. Simplify report selection and period, one Generate Report action, followed by `Share image` (one readable WhatsApp infographic or compact image set if absolutely needed) and `Download PDF` (full report). Keep formats within the same workspace and use local browser live refinement. Inherit EI typography and visual tokens; use restrained, meaningful infographic layouts with production pipeline, sales trends, target attainment, inventory constraints and insights, not a stale table dump. Professional A4 layout and exact ₹ rendering; material limitations appear in concise accurate source notes; Coming soon for planned sources. Do not conceal a real WIP certification block. Preserve current production permission boundaries; do not loosen protected service-worker safeguards.

Separate small navigation refinement: EI Debtor KYC shortcut must navigate to canonical standalone `shared/debtor-kyc.html` using existing module navigation conventions in Electron and PWA, not open a full-page modal/embedded duplicate. Retain route access guard and visibility semantics. Verify standalone return/home navigation and KYC-only account access; do not change KYC server or editing rights.

Keep PR #622 draft until visual, authenticated and regression acceptance. No merge, Electron release or external distribution without owner agreement.

## Refinement · 16 December 2026
Production PWA acceptance of #621, #625 and #622 is recorded. The final presentation and completeness refinement (production groups, FG priority and seven statuses, materials shortage ranking, markers, source dates, sales package counts and reconciliation) is described in `PERIODIC_REPORTING_REFINEMENT_RECEIPT_20261216.md`. Cache token `20261217-pr5`.


## 2026-12-17 note

The on-demand, non-persistent contract is unchanged. The report no longer presents any overdue-batch measure; production shows the pipeline matrix and the queue's RM/PM gate counts when the document carries them (see `PERIODIC_REPORTING_PIPELINE_MATERIALS_RECEIPT_20261217.md`).
