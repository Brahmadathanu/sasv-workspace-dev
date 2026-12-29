# Periodic Reporting: reliability, wording and export readiness (29 December 2026)

Status: draft pull request Brahmadathanu/sasv-workspace-dev#726. Nothing is merged, published or applied to production. Release token `20261229-pr37`. All figures below come from synthetic fixtures.

## What was wrong and what changed

| Area | Cause | Correction |
|---|---|---|
| Exports slow to enable | Every render built all annexures into hidden markup that nothing displayed or printed. The quantities request waited behind the first render, and the build ran again when it answered. The annexure formatter also created a new number formatter for every figure. | Annexures are built when their view is opened (and by the PDF for itself). The quantities request leaves before the first render. Formatters are reused (output identical on 100,085 comparisons). |
| Exports could stay disabled | Regenerating while the quantities were pending, then failing, left the "loading" marker set. | One export state: idle, loading, ready, failed. A superseded read is cancelled and its answer ignored. A failed read leaves the exports usable and qualified, with "Read again". |
| Account change | Only a change of rights was compared, and an earlier access read could answer after a later one. | Any change of account clears the report at once. Only the latest access read counts. Exports fail closed: see below. |
| Material section missing | The section needs two module permissions as well as the two dashboard views. The server withheld it without a reason and the client did not name what was missing. | The statement names the views needed. A failed read or timeout is worded as a failure, never as access. No permission was widened. |
| Sales comparison "not available" | An empty day, an unimported day and an unread day looked the same. | "No sales recorded" only on accepted import evidence from the server (see below). Otherwise: not confirmed, import in progress, not yet available, not fully valued. A day imported before it closed is marked as not a full day. |
| Packs to finished goods "not available" | The reason was dropped. | Packed and transferred are read separately. "Not yet confirmed" states the last work-log date; "none recorded" is used when other production is recorded. |
| Stage names | Several vocabularies; the infographic merged FG Bulk, Bottled and Mixed Stages. | Not Initiated, WIP, FG Bulk, Bottled, Mixed Stages on every surface, adding up to the active total. The manufacturing statement for Finance keeps its approved wording. |
| Materials value | Only the total was shown on some surfaces. | Total at known rates with RM, PM and IND, checked before rounding. A missing part is stated, never zero. |
| Not assessed | The count and the worklist used different words. | The causes are listed, add up to the count, and match the groups in Records to complete. |
| Older payables share | A recent net credit (payments or advances not set against bills) lowers the net total. | The values are unchanged. Where such a credit exists the percentage is labelled "of net" and a note states the credit, on the screen, the PDF (first page and Finance section) and the infographic. |
| Month picker | Choosing a month selected the month before it (Monthly report and Manufacturing Statement). | The chosen month is reported. |

## Exports fail closed

An export starts only when all of these hold; otherwise nothing is produced and the reader is told why:

1. The session can be read, is valid and names an account.
2. That account is the one whose session asked for the held report. The report records its owner when it is requested, and is discarded unopened if the account changed before the answer arrived.
3. The account's current access can be read and is unchanged since the report was read.

The account is confirmed again after the file has been prepared, and again when Save image or Share is pressed in the infographic dialog. No session, another account or changed access clears the report and closes its dialog; a failed check keeps the report but refuses the export. Only the reader's access is read for this, never report data. No permission was widened.

## Evidence for a day without sales

The live coverage section names the latest import job for a day but not its company, nor whether its source was accepted, and marks an empty day `NO_RAW_ROWS_NOT_CERTIFIED`. Earlier in 2026, before source validation existed, some imports of an outage reply were recorded as done. A finished job is therefore not proof. The client now:

- never turns a missing row count into zero, and never confirms an empty day from the coverage section;
- shows "No sales recorded" only on `SALES_IMPORT_EVIDENCE_V2`, which requires the latest import and the latest source fetch, both for the company that owns the date, both accepted, both finished after the day closed, and no sales rows;
- drops that confirmation if the same report shows rows, a failed import or a running import for the day;
- states a later failed import beside a figure it keeps, and treats rows loaded before the day closed as not a full day.

**Consequence:** `SALES_IMPORT_EVIDENCE_V2` comes only from the optional server addition below. Until the owner approves it, every empty day, including ordinary Sundays, reads "Not confirmed".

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

`scripts/periodic-reporting/prepared/20261229150000_periodic_sales_import_evidence.sql` adds one key, `import_evidence`, to `periodic_private.sales`. For a period of up to 32 days it states which days have accepted evidence as defined above. It is the only source of "No sales recorded". Every existing key, grant and caller is unchanged. The client works with or without it.

- It is prepared only. It is not registered in `supabase/migrations`; that needs the owner's approval first.
- Precondition: the live function must match the reviewed preimage; otherwise the migration refuses.
- Acceptance: apply, verify, roll back to the exact preimage and re-apply, on PostgreSQL 16 and 17 (`scripts/periodic-reporting/sales-import-evidence-run.sh`).
- Deployment, only with the owner's authorisation: run that one file, record it in the ledger, generate one daily report. No `db push`.
- Rollback: `scripts/periodic-reporting/sales-import-evidence-rollback.sql`. The client needs no change.

## Limits that remain

- An export now also waits for one short access check. The timings above were measured before it was added and do not include it.
- Import records do not exist for some prior-year days. Those comparisons stay "not confirmed", with or without the server addition.
- "Established zero" production rests on the work log having later entries. Entries are sometimes made days later.
- A comparison with the previous trading day was considered and not added: it would change what the comparison means.
