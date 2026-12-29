# Periodic Reporting: reliability, wording and export readiness (29 December 2026)

Status: draft pull request Brahmadathanu/sasv-workspace-dev#726. Nothing is merged, published or applied to production. Release token `20261229-pr37`. All figures below come from synthetic fixtures.

## What was wrong and what changed

| Area | Cause | Correction |
|---|---|---|
| Exports slow to enable | Every render built all annexures into hidden markup that nothing displayed or printed. The quantities request waited behind the first render, and the build ran again when it answered. The annexure formatter also created a new number formatter for every figure. | Annexures are built when their view is opened (and by the PDF for itself). The quantities request leaves before the first render. Formatters are reused (output identical on 100,085 comparisons). |
| Exports could stay disabled | Regenerating while the quantities were pending, then failing, left the "loading" marker set. | One export state: idle, loading, ready, failed. A superseded read is cancelled and its answer ignored. A failed read leaves the exports usable and qualified, with "Read again". |
| Account change | Only a change of rights was compared, and an earlier access read could answer after a later one. | Any change of account clears the report at once. Only the latest access read counts. The account is checked again at the moment of export. |
| Material section missing | The section needs two module permissions as well as the two dashboard views. The server withheld it without a reason and the client did not name what was missing. | The statement names the views needed. A failed read or timeout is worded as a failure, never as access. No permission was widened. |
| Sales comparison "not available" | An empty day, an unimported day and an unread day looked the same. | "No sales recorded" only when a completed import, finished after the day closed, confirms it. Otherwise: not confirmed, import in progress, not yet available, not fully valued. A day imported before it closed is marked as not a full day. |
| Packs to finished goods "not available" | The reason was dropped. | Packed and transferred are read separately. "Not yet confirmed" states the last work-log date; "none recorded" is used when other production is recorded. |
| Stage names | Several vocabularies; the infographic merged FG Bulk, Bottled and Mixed Stages. | Not Initiated, WIP, FG Bulk, Bottled, Mixed Stages on every surface, adding up to the active total. The manufacturing statement for Finance keeps its approved wording. |
| Materials value | Only the total was shown on some surfaces. | Total at known rates with RM, PM and IND, checked before rounding. A missing part is stated, never zero. |
| Not assessed | The count and the worklist used different words. | The causes are listed, add up to the count, and match the groups in Records to complete. |
| Older payables share | A recent net credit (payments or advances not set against bills) lowers the net total. | The value is unchanged; a short note explains the share. |
| Month picker | Choosing a month selected the month before it (Monthly report and Manufacturing Statement). | The chosen month is reported. |

## Measured export preparation

`node scripts/periodic-reporting/client/export-timing.mjs [runs] [cpu slowdown]`. Simulated server: document 300 ms, quantities 1,000 ms. Medians, 4x CPU slowdown, milliseconds. These are laboratory figures, not production times. Before: 5 runs. After: 3 runs.

| | Daily before | Daily after | Weekly before | Weekly after |
|---|---|---|---|---|
| Document arrived to report visible | 2,860 | 753 | 3,728 | 694 |
| Document arrived to quantities request sent | 2,828 | 50 | 3,601 | 54 |
| Quantities request | 1,021 | 1,027 | 1,023 | 1,019 |
| Quantities arrived to exports usable | 1,456 | 412 | 2,176 | 430 |
| Document arrived to both buttons usable | 5,208 | 1,489 | 6,776 | 1,517 |

The quantities calculation stays a separate request. Its production duration is unchanged by this work.

## Optional server addition (not applied)

`scripts/periodic-reporting/prepared/20261229150000_periodic_sales_import_evidence.sql` adds one key, `import_evidence`, to `periodic_private.sales`. It states which days of a period of up to 32 days have a completed import, so that empty comparison days outside the report month can also be confirmed. Every existing key, grant and caller is unchanged. The client works with or without it.

- It is prepared only. It is not registered in `supabase/migrations`; that needs the owner's approval first.
- Precondition: the live function must match the reviewed preimage; otherwise the migration refuses.
- Acceptance: apply, verify, roll back to the exact preimage and re-apply, on PostgreSQL 16 and 17 (`scripts/periodic-reporting/sales-import-evidence-run.sh`).
- Deployment, only with the owner's authorisation: run that one file, record it in the ledger, generate one daily report. No `db push`.
- Rollback: `scripts/periodic-reporting/sales-import-evidence-rollback.sql`. The client needs no change.

## Limits that remain

- Import records do not exist for some prior-year days. Those comparisons stay "not confirmed", with or without the server addition.
- "Established zero" production rests on the work log having later entries. Entries are sometimes made days later.
- A comparison with the previous trading day was considered and not added: it would change what the comparison means.
