# ETL recovery and Explorer projection receipt

8 December 2026 IST. Supabase project `qhmoqtxpeasamtlxaoak`. Draft PR [#573](https://github.com/Brahmadathanu/sasv-workspace-dev/pull/573), starting from `d2d732d172677b154e1e5ae9828d8d4c7499f075`. Formal acceptance **8/14**. Approval C remains held.

## Worker recovery and scheduling

Job 71 admitted the daily probe at 04:45 IST. Five worker attempts on ASUS-PN41 timed out while opening the configured Tally HTTP connection. Job 72 therefore rejected admission at 05:45 IST. Both job 74 invocations completed, but their company probe was queued until 09:34 IST. The probe then succeeded with receipt 1104. This establishes an early connection failure and a late successful probe. It does not establish the cause of the network outage.

The existing probe-gated admission path queued eight daily jobs for 30 November–7 December under `redo-daily-20261208`. All eight completed with successful, hashed worker receipts by **11:29 IST**. The 7 December batch restored fresh reporting coverage. The retrospective cohort is 24 October–29 November under `redo-retro45-20261207`. The first 23 dates completed with successful, hashed worker receipts. The worker's receipt payload did not identify a source mode.

The new job 75 runs hourly at :45 IST between 09:45 and 22:45. It checks the rolling 45-day cohorts of the current and previous three IST cycles, including dates that rolled out of today's window. It deduplicates across cycles, skips active jobs and dates with verified successful receipts, requires a valid company probe, and uses the existing admission lock. The cap is eight new jobs per pass and 60 queued or running canonical upserts. Daily dates are prioritized. A transient failure can receive one additional recovery admission after a 60-minute backoff. Deterministic source or parsing failures require review. A recovery probe is bounded by the daily key and the same backoff. The first hourly check at 11:45 IST observed 15 active canonical jobs and added zero duplicates. Job 51 and jobs 71, 72 and 74 retain their schedules.

Two errors in the initial invalidation implementation interrupted worker retries after the first 23 retrospective receipts. The trigger SQL used a reserved date alias, and the REST worker's safe-update policy rejected a singleton update without a WHERE clause. Both were corrected in forward migrations. The retry cohort is tracked separately from successful receipts.

## Persistent material-month projection

The preview publishes the verified live calculation into a private material-month table. The first full publication contained **86,427 rows**. A bidirectional comparison of every column against the source calculation returned **zero differences**. Production readers still use their established paths.

Source transactions mark the affected months and advance a publication revision. Date changes include both old and new months. Source-name witnesses, same-voucher counterparts and linked return capacity propagate across months. Historical sales, unmapped sales evidence and purchase corroboration invalidate matching dependent voucher months. Scope, receipt and extraction changes invalidate their date periods. Master and return-link edits conservatively require a full rebuild. Month rollover invalidates the prior calendar publication. Rate freshness still reads current receipts directly. Rule edits that require historical re-derivation continue to use the existing governed replay process.

Job 76 checks for dirty months every five minutes. The refresh stages only affected partitions in the output, using one execution of the established source calculation, then publishes them as a transaction. A revision mismatch skips publication. Dirty months are withheld between the source commit and completed refresh. No API queries the historical ledger to serve the published material-month rows.

Rollback tests confirmed that a scope edit withheld a previously authoritative rate, a forced staging failure left it withheld, and a successful incremental refresh restored the same rate. A historical June sale edit invalidated both June and the dependent October depot month. Both tests rolled back. [Reproducible verification SQL](prepared/ETL_PROJECTION_ACCEPTANCE.sql)

## Preview measurements and parity

The canonical Overview path applies the existing stock and purchase row selection, filters and page order before aggregating legacy usage for that page. It returns UOM in the same response. A 30-row live comparison had no differences in either direction across the prior displayed fields. The canonical Consumption and rate requests reuse the private projection. The existing safeguards for independent physical stock, MOS and preview writes still apply.

Three successive live SQL calls per path under the authenticated role and a real Explorer IAM grant. Times in milliseconds exclude HTTP and rendering.

| Path | Samples | Median | Max |
| --- | --- | ---: | ---: |
| Overview, 30 materials | 1305.719, 329.303, 382.542 | 382.542 | 1305.719 |
| Consumption, 30 materials | 87.417, 19.225, 17.369 | 19.225 | 87.417 |
| Fire Wood, 12-month history | 10.203, 3.766, 20.056 | 10.203 | 20.056 |
| Fire Wood rates | 34.639, 4.885, 4.408 | 4.885 | 34.639 |

There were zero statement timeouts in these samples. The authenticated RPC returned Fire Wood rates of **38,483.333 / 48,525 / 36,871.083 Kg/month** for 3/6/12 months. All three statuses were valid, and physical stock and MOS quantities were null. Anonymous Overview execution and direct authenticated access to the projection table were denied. The inventory consumer and PEC cache regression suites passed. Signed-in HTTP timings and installed-PWA device acceptance need an authorized SASV session.

[Persistent Netlify preview](https://deploy-preview-573--sasv-utilities-hub.netlify.app/shared/stock-purchase-explorer.html?inventoryPreview=canonical)

## Rollback

Withdraw the opt-in projection reader by replacing `app_private.inv_consumption_month_preview` with a SELECT from `app_private.inv_consumption_month_projection_source`. Keep the evidence tables for review. If necessary, unschedule only the added refresh coordinator after the preview returns to the live source. The canonical Overview client can be rolled back by reverting its draft-branch call-site change. Existing legacy readers and the comprehensive morning ETL keep their existing routes.
