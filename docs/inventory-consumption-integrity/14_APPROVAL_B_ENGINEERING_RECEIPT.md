# Approval B engineering closure receipt

## Recorded on 6 December 2026 IST

Base commit c865a4788e0517a5e3575cb289bb02cd2ad264a7, existing draft PR #573. Formal progress remains 8/14. Approval C stays on hold. No production reader or legacy mechanism was switched.

### Opening archive

An authenticated, short-lived, single-object Edge diagnostic inspected the private archive in Supabase project qhmoqtxpeasamtlxaoak. It required gateway JWT validation and a time-limited nonce hash match. Its service identity read the allowlisted object inside the project. Only counts, bounded field samples and checksums left the diagnostic. No storage policy, public flag, anonymous grants or RLS changed. Version 2 of the newly created function returns HTTP 410 and contains no object-access code.

- Object: tally-raw/raw/inventory-approval-b/SASV_2024_2025/2024-04-01/rm-stock-evidence_20240401_20240401.xml.gz
- Worker job: adb97eb7-2002-4714-922b-b63481f8f68b
- Archive 28,311 bytes, decoded XML 940,657 bytes. SHA-256 181a8bc298ddde8816033f8d5d8601e795d772f24ad5369374e77114b7378646.
- 1,154 item headers and 2,377 stock entries. Closing quantities are present as DSPCLQTY, for example 38.500 Kg. Inward tags are present. No recognized opening quantity, opening balance or opening-stock tag exists in the complete tag inventory.
- The result disqualifies this template as an opening-balance source. Repeating it for other scopes would produce unqualified data. The missing dependency is a Tally opening-capable report or a verified dated opening export. No opening was inferred from closing.

### Agent handoff and rollback

The branch now integrates the manifest reader into the actual canonical consumer. When given a producer job ID and a minimum completion timestamp, it independently reads the queue record. It requires a matching company and reporting day, a forced FETCH_VREG_LOCAL job with status done, a valid completion interval and the expected export profile. It reads the locally derived date path, checks the manifest digest and byte length, then runs the existing XML/profile and movement parser validation. If any check fails, the existing controlled direct extraction runs. The receipt identifies direct or verified reuse and includes the producer ID for reuse.

The producer must call `publish_validated_xml` after its validated atomic file publication and before the worker records the job done. Its job ID must be carried by the real FETCH_VREG_LOCAL dispatcher. Schedule consumers with the producer job ID only after it has finished. Deploy the consumer module first during a worker maintenance interval. Wire the producer hook into the versioned Windows legacy source, verify the existing output path and record one matched producer–consumer receipt. If the hookup is rejected, restore the prior consumer hash and remove the new module using its installer backup. Old jobs contain no producer token and continue to fetch directly.

Six consumer tests verified successful reuse and the direct path for stale, wrong-company, corrupt, pending and old-token cases. A temporary Windows-layout fixture passed installer dry-run, apply, verify and rollback against the exact prior installed consumer hash. On-site legacy producer source and Windows execution access are absent from the repo and the current session. The deployed FETCH_XML dispatch mechanism can run installed handlers but cannot install or remotely patch the legacy producer. The live agent update and successful shared-XML receipt remain unverified.

### Morning coexistence

One-cycle cron 73, approval_b_inventory_morning_trial_20261207, is registered for 7 December at 07:50 and 08:10 IST and guards the exact date. The second invocation rechecks admissions using the same daily run key then disarms only itself. It uses the existing single-worker retrospective routine without adding sleep or parallelism. Cron 51, 71 and 72 are active, and cron 70 is inactive.

The receipt verification is scheduled for 11:00 IST on 7 December. Check actual 37-date completion, elapsed queue and processing times, attempt outcomes and overlap with cron 51. Existing deployed agent code will use direct extraction. This trial tests coexistence and throughput, and cannot establish XML reuse. The prior 37-date evening trial passed but does not substitute for this morning run.

### Isolated Approval C preview

The fixture preview lives under prepared/preview. It distinguishes positive, verified zero, withheld and incomplete values. It keeps MRP-only plan quantities separate and withholds CCF and hybrid S4/S5 recommendations when consumption inputs are invalid. A present comparison is accepted only if its usage quantity agrees with the authoritative history. Explorer preserves nullable demand and MOS is produced only for a positive verified denominator. The service worker caches the shell and keeps role-protected fixture data out of cache.

Node tests passed fixture-role HTTP responses for anonymous (401), denied (403) and authorized reader (200), four planner projections, MOS and no-store responses. The full Chromium test remains staged. On this Cloud instance Chromium aborted loopback navigation after launch restrictions were diagnosed. The fixture is separate from actual production permissions, RLS and planner wrappers. No claim of authenticated production or offline browser acceptance is made.

For Approval C, first run the browser suite on the isolated preview, then wire status-aware window calculation before CCF and hybrid recommendation calculations in the real preview backend. Re-run all four real planner functions with positive, verified zero, withheld and incomplete fixtures with the approved IAM role. Confirm that generators cannot consume withheld quantities, that independent MRP stays available and that PWA offline load never displays stale authorized quantities. Check legacy and proposed view compatibility before deployment, preserve the existing production routes and back out by reverting the candidate route and removing its preview resources. Formal Approval C is needed before a production reader switch.

### Live integrity and owner decisions

The live checkpoint verified 978/978 baseline reporting dates and 1,025 successful upserts. Of 75 mapped unresolved UOM statuses, 73 are stock-relevant, 72 are flagged for the stock equation and 41 have signed consumption or replenishment impact. Two are orders and one stock-relevant UOM issue is also unclassified. These sets overlap. No new live database migration was made and the nine prior continuation migrations remain in parity.

The [business decision register](13_APPROVAL_B_BUSINESS_DECISIONS.md) consolidates named demand and stock questions. The [machine-readable evidence](receipts/APPROVAL_B_FINAL_DECISION_EVIDENCE.json) preserves voucher groups, units, periods and affected quantities. A targeted follow-up query found the two matched 10,000 Nos Haridev legs on 28 October and no later matching Sudhipathram return or conversion by 30 November in the same company and processing context. Its custody and eventual conversion reconciliation remain separate.
