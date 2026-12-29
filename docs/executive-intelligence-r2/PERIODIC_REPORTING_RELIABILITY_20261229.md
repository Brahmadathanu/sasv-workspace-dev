# Periodic Reporting: reliability, wording and export readiness (29 December 2026)

Status: draft pull request Brahmadathanu/sasv-workspace-dev#726. Nothing is merged, published or applied to production. Release token `20261229-pr37`. All figures below come from synthetic fixtures.

## What was wrong and what changed

| Area | Cause | Correction |
|---|---|---|
| Exports slow to enable | Every render built all annexures into hidden markup that nothing displayed or printed. The quantities request waited behind the first render, and the build ran again when it answered. The annexure formatter also created a new number formatter for every figure. | Annexures are built when their view is opened (and by the PDF for itself). The quantities request leaves before the first render. Formatters are reused (output identical on 100,085 comparisons). |
| Exports could stay disabled | Regenerating while the quantities were pending, then failing, left the "loading" marker set. | One export state: idle, loading, ready, failed. A superseded read is cancelled and its answer ignored. A failed read leaves the exports usable and qualified, with "Read again". |
| Account change | Only a change of rights was compared, and an earlier access read could answer after a later one. | Any change of account clears the report at once. Only the latest access read counts. Exports fail closed: see below. |
| Material section missing | The section needs two module permissions as well as the two dashboard views. The server withheld it without a reason and the client did not name what was missing. | The statement names the views needed. A failed read or timeout is worded as a failure, never as access. No permission was widened. |
| Sales comparison "not available" | An empty day, an unimported day and an unread day looked the same. | "No sales recorded" only on accepted import evidence from the server (see below). Otherwise: not confirmed, not verified (last year), import in progress, import failed, not yet available, not fully valued. A day imported before it closed is marked as not a full day. |
| Packs to finished goods "not available" | The reason was dropped. | Packed and transferred are read separately. "Not yet confirmed" states the last work-log date; "none recorded" is used when other production is recorded. |
| Stage names | Several vocabularies; the infographic merged FG Bulk, Bottled and Mixed Stages. | Not Initiated, WIP, FG Bulk, Bottled, Mixed Stages on every surface, adding up to the active total. The manufacturing statement for Finance keeps its approved wording. |
| Materials value | Only the total was shown on some surfaces. | Total at known rates with RM, PM and IND, checked before rounding. A missing part is stated, never zero. |
| Not assessed | The count and the worklist used different words. | The causes are listed, add up to the count, and match the groups in Records to complete. |
| Older payables share | A recent net credit (payments or advances not set against bills) lowers the net total. | The values are unchanged. Every surface shows the net balance, the amount older than 90 days and that amount as a percentage of the net balance. Where unmatched payments or advances exist, their amount is stated beside it. |
| Long explanations | The infographic and the cards repeated the full reasons. | One short status or sentence there; the full reason stays in the details and the PDF. A day with other production but no packing or transfer gets one note, not two. |
| Infographic and PDF length | The explanations pushed the infographic past 2,200 px and the daily Finance section to a fourth page. | Synthetic infographics are 1,856 to 1,860 px high at 1,080 wide. The main report keeps to 3, 4 and 5 pages (daily, weekly, monthly), tested with a queue of 206 short materials. When a report is too long, spacing tightens and lists that Annexures A and B carry in full are shortened. No annexure or figure is removed. |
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
- shows "No sales recorded" only on `SALES_IMPORT_EVIDENCE_V2`, under the rule in the next table, and only when there are no sales rows;
- drops that confirmation if the same report shows rows, a failed import or a running import for the day;
- states a later failed import beside a figure it keeps, and treats rows loaded before the day closed as not a full day.

| State shown | Requires |
|---|---|
| Confirmed | For every day of the period, for the company that owns the date: the latest source fetch is accepted, successful, has a source hash and finished after the day closed; and the latest import is accepted and started after that fetch finished. |
| Confirmed, no sales | The same, and no raw sales rows. |
| Import in progress | The latest fetch or import is queued or running. |
| Latest import failed | The latest fetch or import ended in error. An earlier success no longer certifies the day. |
| Historical, not verified | A prior-year period without that evidence. |
| Provisional | A figure is on record and that evidence is not. |
| No accepted import on record | Neither a figure nor that evidence, for a current or previous period. |

A weekday, a holiday, an insertion time or the absence of rows proves nothing. The database marks every finished import accepted, so that mark alone is not used as proof: the validated source file and the order of the two jobs are.

**Consequence:** `SALES_IMPORT_EVIDENCE_V2` comes only from the optional server addition below. Until the owner approves it, every empty day, including ordinary Sundays, reads "Not confirmed", and figures that are on record read "Provisional".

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

- It is prepared only. It is not registered in `supabase/migrations`.
- Precondition: the live function must match the reviewed preimage; otherwise the migration refuses. The rollback refuses unless it finds exactly this version.
- Cost: one read of the import jobs and one of the fetch jobs per call, whatever the number of days, on the existing indexes. A read-only run of the evidence query for a full month took under 0.1 s. No index, table, cache, job, grant or timeout is added or changed.
- Acceptance: apply, verify, refuse a second apply, roll back to the exact preimage, re-apply; same result on PostgreSQL 16 and 17 (`scripts/periodic-reporting/sales-import-evidence-run.sh`).

| Item | Value |
|---|---|
| Migration file, SHA-256 | `02719c8e0ed7ddcb8ea83cc05a269851fd5ddc937371ca78ed8422591f872276` |
| Rollback file, SHA-256 | `6ba0521e82dcd76ff11a31b671d0219b52b09726bdda7f63086fae702cef8967` |
| Function before (md5 of its definition) | `e420839499851d396bbd76e28c9f20f5` |
| Function after | `b66c63afdd253bda60c573b37ef0fdf0` |

The hashes are of the committed bytes, with LF line endings. A copy with CRLF line endings gives another function hash and must not be used.

### Deployment, only with the owner's authorisation

1. Admit the file: copy it unchanged to `supabase/migrations/20261229150000_periodic_sales_import_evidence.sql` and admit that exact path, branch and content in the protected-path guard, with its accept and reject checks.
2. Check the file's SHA-256 and that the live function has the "before" hash.
3. Run that one file. It is one transaction with a 3 s lock timeout. No `db push`.
4. Check that the live function has the "after" hash and unchanged owner and grants. Record version `20261229150000` in the ledger.
5. Read the evidence for a few known days with one bounded query, then generate one daily report. No repeated generation.
6. Roll back if step 4 or 5 fails: run the rollback file, check for the "before" hash, and remove that one ledger entry.

### Compatibility

| Client | Server | Result |
|---|---|---|
| Published | With the addition | PDF, infographic, screen and details are byte-identical to those without it (12 synthetic documents, fixed clock). |
| New | Without the addition | Works. Nothing is called confirmed. |
| New | With the addition | Shows the states above. |

The two can therefore be released in either order.

## Limits that remain

- An export now also waits for one short access check. The timings above were measured before it was added and do not include it.
- Import records do not exist for prior-year days, and the job clean-up removes finished records for dates before the current financial year. Those comparisons stay "Not verified", with or without the server addition, unless the day is fetched again.
- "Established zero" production rests on the work log having later entries. Entries are sometimes made days later.
- A comparison with the previous trading day was considered and not added: it would change what the comparison means.
