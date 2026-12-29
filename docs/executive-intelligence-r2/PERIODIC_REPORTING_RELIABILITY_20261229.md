# Periodic Reporting: reliability, wording and export readiness (29 December 2026)

Status: **completed and closed on 29 December 2026.** The owner accepted the PWA and authorised merge and publication. All figures below come from synthetic fixtures.

| Item | State |
|---|---|
| Merge | Brahmadathanu/sasv-workspace-dev#726, head `02ce017c9367cf56bbf2b7955d2ed2b0405b5ff9`, merged as `bef1a831c18b6558400dba20a9caad0909b6bf54`. All hosted checks passed on that head. |
| Live PWA | Published by Netlify with release token `20261229-pr38`. All 21 changed client files served live were compared with the merge commit and match. No signed-in report was generated after publication. |
| Database | Migration `20261229150000` was applied and recorded in the production ledger at 12:53:33 UTC with the owner's approval. The rollback was not needed. Merging applied nothing; no `db push`. |
| Developer PC copy used with `npm start` | Fast-forwarded to the merge commit; it was clean beforehand and needs no dependency install. |
| Electron | Not released by this work. |
| Tracked separately | #704, #705, #706. The limits at the end of this page remain. |

## What was wrong and what changed

| Area | Cause | Correction |
|---|---|---|
| Exports slow to enable | Every render built all annexures into hidden markup that nothing displayed or printed. The quantities request waited behind the first render, and the build ran again when it answered. The annexure formatter also created a new number formatter for every figure. | Annexures are built when their view is opened (and by the PDF for itself). The quantities request leaves before the first render. Formatters are reused (output identical on 100,085 comparisons). |
| Exports could stay disabled | Regenerating while the quantities were pending, then failing, left the "loading" marker set. | One export state: idle, loading, ready, failed. A superseded read is cancelled and its answer ignored. A failed read leaves the exports usable and qualified, with "Read again". |
| Account change | Only a change of rights was compared, and an earlier access read could answer after a later one. | Any change of account clears the report at once. Only the latest access read counts. Exports fail closed: see below. |
| Material section missing | The section needs two module permissions as well as the two dashboard views. The server withheld it without a reason and the client did not name what was missing. | The statement names the views needed. A failed read or timeout is worded as a failure, never as access. No permission was widened. |
| Sales comparison "not available" | An empty day, an unimported day and an unread day looked the same. | "No sales recorded" only on accepted import evidence from the server (see below). Otherwise: not confirmed, no sales data available (last year), import in progress, import failed, not yet available, not fully valued. A day imported before it closed is marked as not a full day. |
| Packs to finished goods "not available" | The reason was dropped. | Packed and transferred are read separately. "Not yet confirmed" states the last work-log date; "none recorded" is used when other production is recorded. |
| Stage names | Several vocabularies; the infographic merged FG Bulk, Bottled and Mixed Stages. | Not Initiated, WIP, FG Bulk, Bottled, Mixed Stages on every surface, adding up to the active total. The manufacturing statement for Finance keeps its approved wording. |
| Materials value | Only the total was shown on some surfaces. | Total at known rates with RM, PM and IND, checked before rounding. A missing part is stated, never zero. |
| Not assessed | The count and the worklist used different words. | The causes are listed, add up to the count, and match the groups in Records to complete. |
| Older payables share | A recent net credit (payments or advances not set against bills) lowers the net total. | The values are unchanged. Every surface shows the net balance, the amount older than 90 days and that amount as a percentage of the net balance. Where unmatched payments or advances exist, their amount is stated beside it. |
| Long explanations | The infographic and the cards repeated the full reasons. | One short status or sentence there; the full reason stays in the details and the PDF. A day with other production but no packing or transfer gets one note, not two. |
| Infographic and PDF length | The explanations pushed the infographic past 2,200 px and the daily Finance section to a fourth page. | Synthetic infographics are 1,856 to 1,860 px high at 1,080 wide. The main report keeps to 3, 4 and 5 pages (daily, weekly, monthly), tested with a queue of 206 short materials. When a report is too long, spacing tightens and lists that Annexures A and B carry in full are shortened. No annexure or figure is removed. |
| Month picker | Choosing a month selected the month before it (Monthly report and Manufacturing Statement). | The chosen month is reported. |

## Final refinements before acceptance

**Last year's sales with nothing on record.** The value reads "No sales data available" in place of "Not verified" in the daily, weekly and monthly reports, on the screen, in the PDF and in the infographic, and in every sentence that compares with last year. The detailed report adds: "No historical sales records or confirmed import are available for (the period). This is not treated as zero sales." Only the wording changed. The state and the source evidence class ("Historical, not verified") are the same, no percentage is drawn, and "No sales recorded" still needs accepted import evidence. A Sunday or a holiday is never taken as proof of no sales: the day that raised the question was checked read-only, and the import jobs, stored source files and logs hold nothing for it either way.

**Export buttons.** "Share infographic" and "Download PDF" (and "Download CSV" on the statement) share one style, on the same information colours as Export elsewhere in Executive Intelligence, with each icon on a lightly tinted tile. The earlier separate styles per button are removed. Both buttons sit on one row with unbroken labels at every width above 700 px; at 700 px and below Daily, Weekly and Monthly keep the accepted icon-only buttons with their accessible names.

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
| Confirmed | For every day of the period, for the company that owns the date: the latest source fetch was a forced fresh one, is accepted and successful, has a source hash and finished after the day closed; the latest import is accepted, started after that fetch finished and could read only the worker's file for that date; and no other job that can write that file, for any company, existed unfinished between that fetch and the end of the import. |
| Confirmed, no sales | The same, and no raw sales rows. |
| Import in progress | The latest fetch or import is queued or running. |
| Latest import failed | The latest fetch or import ended in error. An earlier success no longer certifies the day. |
| Historical, not verified | A prior-year period without that evidence. |
| Provisional | A figure is on record and that evidence is not. |
| No accepted import on record | Neither a figure nor that evidence, for a current or previous period. |

A weekday, a holiday, an insertion time or the absence of rows proves nothing. The database marks every finished import accepted, so that mark alone is not used as proof: the validated source file, the order of the two jobs and the absence of any other writer are.

The worker keeps one file per date, whatever the company, and an import does not record the hash of the file it read. The rule therefore identifies the file by excluding every other way it could have been written. A job counts as a possible writer from its creation, not its start, because a retry resets the start time. A reused file, an import that fetched its own copy or read a stored one, another company's job, or a writer whose own times are missing leaves the day unconfirmed.

**Consequence:** `SALES_IMPORT_EVIDENCE_V2` comes only from the server addition below. On a server without it, every empty day, including ordinary Sundays, reads "Not confirmed", and figures that are on record read "Provisional".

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

## Server addition

`supabase/migrations/20261229150000_periodic_sales_import_evidence.sql` adds one key, `import_evidence`, to `periodic_private.sales`. For a period of up to 32 days it states which days have accepted evidence as defined above. It is the only source of "No sales recorded". Every existing key, grant and caller is unchanged. The client works with or without it.

- The protected-path guards admit this exact path and content on this pull request's branch only. An edit, another branch or any other migration is still rejected.
- Precondition: the live function must match the reviewed preimage; otherwise the migration refuses. The rollback refuses unless it finds exactly this version.
- Cost: one read each of the import jobs, the fetch jobs and the jobs that can write the file per call, whatever the number of days, on the existing indexes. A read-only run of the evidence query for a full month took under 0.1 s. No index, table, cache, job, grant or timeout is added or changed.
- Acceptance: apply, verify, refuse a second apply, roll back to the exact preimage, re-apply; same result on PostgreSQL 16 and 17 (`scripts/periodic-reporting/sales-import-evidence-run.sh`). It includes the reused file, the self-fetched and stored source, another company's job, and a writer that was retried, is waiting for a retry or has no recorded start.

| Item | Value |
|---|---|
| Migration file, SHA-256 | `6f50715c1a59ce397201287f7f3b963d347c90313a3fa24e51458a7ac2a9f17f` |
| Rollback file, SHA-256 | `c9d0c38bab24759042dc6624438bdd9b95734d2949d867009892e289fe556220` |
| Function before (md5 of its definition) | `e420839499851d396bbd76e28c9f20f5` |
| Function after | `dd7b4c69c700c35907a0de3048242218` |

The hashes are of the committed bytes, with LF line endings. A copy with CRLF line endings gives another function hash and must not be used.

### Deployment (completed 29 December 2026; steps kept for reference)

1. Check the file's SHA-256, that the live function has the "before" hash, that version `20261229150000` is not in the ledger and that no import is running.
2. In one transaction with a 3 s lock timeout: run the file's function change, insert its ledger entry, and check the "after" hash, the owner and the grants. Any failed check aborts everything. No `db push`.
3. Read the evidence for a few known days with one bounded query, then generate one daily report. No repeated generation.
4. If step 3 fails, roll back in one transaction: the rollback file's function change, a check for the "before" hash, and removal of that one ledger entry.

### Compatibility

| Client | Server | Result |
|---|---|---|
| Published | With the addition | PDF, infographic, screen and details are byte-identical to those without it (12 synthetic documents, fixed clock). |
| New | Without the addition | Works. Nothing is called confirmed. |
| New | With the addition | Shows the states above. |

The two can therefore be released in either order.

## Limits that remain

- An export now also waits for one short access check. The timings above were measured before it was added and do not include it.
- The evidence rests on the job records. A file replaced by hand on the worker would leave no record.
- Import records do not exist for prior-year days, and the job clean-up removes finished records for dates before the current financial year. Those comparisons read "No sales data available", with or without the server addition, unless the day is fetched again.
- "Established zero" production rests on the work log having later entries. Entries are sometimes made days later.
- A comparison with the previous trading day was considered and not added: it would change what the comparison means.
