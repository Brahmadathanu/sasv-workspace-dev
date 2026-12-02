# Costing retention execution receipt · 2 December 2026

Production PostgreSQL 17.4 reported 21,148,298,387 database bytes at 02:21 UTC. IST has rolled into December, with no December costing period row yet and no queued or running refresh. November is OPEN with draft 158 and no approval. October 143 remains the active pricing authority. September 122 remains approved. All three ledgers remain DETAILS_UNVERIFIED. November stays on governance hold after turnover. Preserve current-month details when its runs are created.

The six November migrations and 20261201173901 are installed and match the LF SHA-256 of their registered SQL. The 20 installed reader receipts match live function hashes. [R3B rollback](evidence/R3B_PRE_INSTALL_RECOVERY_20261201.sql) restores all 21 original hashes in one transaction, preserves installed receipts and appends 20 rollback receipts. It requires an unused engine and no removed details. Ten additional material trace, QC and Materials/Stores RPCs delegate to the guarded resolvers. Two run-context and refresh-status RPCs expose permanent metadata. Four exact-run public views are protected by the [R3C candidate](candidates/R3C_LIVE_EXACT_PROJECTION_GUARDS.sql) before any deletion. Their [rollback](operations/R3C_restore_exact_projections.sql) contains the canonical catalog text. Direct view reads suppress partial and purged rows. The availability RPC provides explicit state, and the client rechecks empty exact-run reads if eligibility may have changed mid-request.

## Historical deletion scope

- The [live review](evidence/R4_LIVE_FK_TOPOLOGY_20261202.json) covers 127 FK edges. The original 64 direct links are now 66 after the governance event and ledger links. The [allowlist](candidates/R4_LIVE_ALLOWLIST_CANDIDATE.sql) covers all 66 plus the new purge receipt. R4 adds permanent policy and consumer-hold links. Stage and approval acknowledgement records, governance evidence, summaries and run identities remain.
- The three permanent-to-purgeable edges are the [R2C](candidates/R2C_drop_legacy_snapshot_fks.sql) acceptance FKs. All are live and validated. Counts are 727 regional and 245 sales acceptances, 972 baseline events and zero post-baseline events. R2C requires genuine owner acceptance through the business UI and verified evidence capture. [Restore the FKs](operations/R2C_restore_legacy_fks.sql) before committed deletion or after recovery of the referenced rows.
- Three CASCADE FKs retain native writer behavior. The executor pins their definitions, locks the current batch and referencing child relation, and proves zero child matches before deleting parent rows at READ COMMITTED. Unknown cascades still block. The 127-edge isolated fixture exercises the production topology, child-first accounting, native writer cascade and cross-run rejection.
- MIS prior-month valuation holds 122 and 143 independently of pricing transfer. The Industries September canonical rate consumes contributions from 85, 97, 100, 101, 105, 106 and 122. The allowlist seeds both independent holds so unrelated historical IDs can proceed. Release needs parity for the same historical business date and SKU.
- Volume cap log contains 44 compact audit rows, 28 historical, with zero unmatched headers. Keep that decision evidence. Route-step provenance is empty, is written only from November onward and has an immutable trigger. Its existing policy stays in force. R4 must hold any future populated run until provenance has a governed disposition.
- [Index decisions](evidence/R4_LIVE_INDEX_REVIEW_20261202.tsv) cover all 52 required keys under the 8 MiB R4 threshold. All are uncovered. The audit requires valid, ready, live, nonpartial B-tree full leading keys. INCLUDE columns do not qualify. The catalog has no other uncovered large deletion edge. Skip any listed build if a subsequent recheck finds equivalent coverage.

## Rollout order and gates

1. Recheck installed hashes, availability, active pricing and period pointers. Apply the approved R3C projection payload before any historical deletion.
2. Release the client only under the owner gate. Verify selected-scheme drawer, exact-run errors and approval verification. Once compatible PWA/Electron clients are in use, the [R7 candidate](candidates/R7_retire_all_scheme_comparison_api.sql) moves the public view into the private schema. Verify diagnosis and selected-scheme output before and after, and confirm API roles lack schema usage. Roll back by moving the same view back into public.
3. Capture genuine R2B acceptance through the existing UI. Rerun source parity and consumer checks before separately authorized R2C. Provision the [least-privilege executor](operations/R4_provision_executor.sql) before R4, verify negative DML and approval permissions.
4. Install [R4](candidates/R4_guarded_purge.sql) disabled. Save the [original trigger definitions and rollback](operations/R4_restore_preinstall.sql). With verified disk and WAL budget, build necessary [indexes](candidates/R4_LIVE_INDEX_CANDIDATES.sql) singly outside transactions. Apply the live allowlist with a named reviewer. Confirm fn_purge_structural_blockers() returns zero rows. Hold any run with a run-specific blocker.
5. Authorize one pre-November pilot. Run 19 is a shortlist entry from live metadata (July FAILED, no consumed refresh authorization). Confirm payload, measured disk/WAL and zero run blockers before choosing it. Exercise pause/retry and reconcile counts, receipts and protected evidence. Only then authorize bulk IDs.
6. After pilot acceptance, install [R5](candidates/R5_automated_retention.sql) with execution disabled. Verify IST rollover and two clean dry-run days. The [scheduler operations](operations/) register dry-run only by default. Enablement requires separate authorization, successful receipts, verified executor connectivity, a quiet UTC schedule and no structural blockers.
7. After logical cleanup, run ordinary vacuum per touched relation and measure before assessing a physical rewrite.

## Bounded pilot and bulk execution

Configure discrete owner and executor psql services on the same approved database. Run from this directory. The example is an owner authorization payload, starting with the shortlisted ID only after pilot approval. Save receipts outside the repository.

~~~bash
set -euo pipefail
run_id=19
psql 'service=retention_owner' -X -v run_id="$run_id" \
  -f operations/R4_verify_historical_run.sql > "run-$run_id-before.txt"
psql 'service=retention_owner' -X -v run_id="$run_id" \
  -f operations/R4_select_historical_run.sql
PGSERVICE=retention_executor bash operations/R4_run_historical_batches.sh "$run_id" 1000 20 \
  | tee "run-$run_id-steps.jsonl"
psql 'service=retention_owner' -X -v run_id="$run_id" \
  -f operations/R4_assert_final_receipt.sql
psql 'service=retention_owner' -X -v run_id="$run_id" \
  -f operations/R4_verify_historical_run.sql > "run-$run_id-after.txt"
psql 'service=retention_owner' -X -v run_id="$run_id" \
  -f operations/R4_release_historical_run.sql
~~~

Each successful call commits one relation batch. Exit 75 means the invocation reached its step ceiling. Review committed receipts and WAL, then resume the same ID and receipt. Release the selector to pause safely. A final receipt must agree with step totals and exact post-counts must all be zero. Match protected headers, authority and acceptance evidence against the preflight. Committed deletion requires a separately verified recovery source to reverse.

Save exact protected-run counts before and after the pilot with operations/R4_verify_protected_runs.sql. For bulk cleanup, give the runner an owner-approved newline-separated ID file. It checks final receipts, compares protected counts and stops before selecting the next run on failure.

~~~bash
RETENTION_OWNER_SERVICE=retention_owner RETENTION_EXECUTOR_SERVICE=retention_executor \
  bash operations/R4_bulk_historical_runs.sh approved-run-ids.txt bulk-receipts
~~~

The bulk runner caps each invocation at 5,000 rows and 50 steps per run. The batch helper enforces ceilings of 20,000 rows and 200 steps. Resume an interrupted run through the pilot sequence before handing off to the remaining approved IDs.

## Storage and maintenance

The largest-four historical footprint estimate is **9.55 GiB** before excluding additional MIS and Industries holds. It scales allocated heap, TOAST and indexes by row share. Actual reusable space depends on row density and vacuum. **Physical bytes returned are currently zero established.**

- The 52 index estimates total **671,401,981 bytes (640 MiB)**. The largest is **51.4 MiB**. For one build budget up to 3× the largest index (154 MiB) plus persistent growth, retained WAL and workload reserve. Measure the first build. Check for invalid indexes on interruption. Stop if storage, replication or lock budgets are breached.
- Bounded DELETE needs no staging copy or archive. At 8 KiB per modified page, 1,000 individual heap full-page images are approximately 7.8 MiB, and 5,000 are approximately 39 MiB before TOAST and other WAL. Traversal of indexed relations can still spill if the planner chooses a wide join. Watch temporary file growth during rehearsals. Sample pg_current_wal_insert_lsn() before and after each pilot step, use pg_wal_lsn_diff, and account for ambient WAL. No slot rows were present in the captured view. Verify provider-level free disk and replication retention independently.
- VACUUM (ANALYZE, INDEX_CLEANUP ON, TRUNCATE FALSE) cleans index entries and makes heap space reusable per relation. Record pg_relation_size, pg_indexes_size, pg_total_relation_size and n_dead_tup before and after. Tail truncation can return physical bytes and may briefly require an exclusive lock.
- The largest live relation allocation is **3.79 GiB**. For initial rewrite screening, reserve one full current allocation for replacement files, another for WAL and a 20% uncertainty margin, about **8.34 GiB** plus ordinary workload and replication reserves. This planning floor requires a representative rehearsal and verified provider free disk. Separately authorize any physical rewrite after verifying recovery, expected WAL and the ACCESS EXCLUSIVE window. Measure actual provider disk reduction. No rewrite headroom was established from catalog reads.

## Production execution addendum — 2 December 2026

Supersedes the predeployment observations above. PR #491 merged at e7e8427bd2dabf53195858e753f3987b1be33ccc. R3C installed as 20261202034307. Genuine owner acceptance via authenticated PWA module RPC: run 158, SKU 1045, OK, acceptance 729, governance event 973, ACTIVE/READY, payload parity true, recorded 12:08:33 UTC. R2C installed as 20261202121008; all three legacy FKs removed, both permanent FKs retained, 728 regional and 245 sales acceptances preserved, pricing authority 143. Executor NOLOGIN role installed as 20261202121033. R4 engine DDL committed but migration history insert collided with unrelated EI migration 20261202121040; do not reapply DDL or overwrite EI history. Reconcile exact tested payload under a separate version after catalog verification. Allowlist installed as 20261202121108: 69 relations (51 purgeable, 15 permanent, 3 summary), nine consumer holds. All 52 indexes valid/ready/live, 185745408 bytes allocated, zero structural blockers. Global purge disabled, no pilot selected, zero receipts. Executor has purge function execution but no direct snapshot DELETE or approval RPC privilege. Credential provisioning and actual executor connectivity not yet verified. PWA compatibility verification and canonical migration file registration remain outstanding.

Owner explicitly authorised pilot of failed October run 123 only, 23922 rows: SKU PM 2326, SKU RM 11898, product RM 9064, SKU material 634. Run 19 is empty; do not use it as actual deletion proof. Run 123 has no structural or run-specific blockers and no consumed refresh authorization. Batch ceiling 1000 rows, 20 steps per invocation; verify and resume same run. Reconcile migration history, executor and protected counts before selection. No bulk authorization. No historical detail deleted as of this addendum. Physical reclamation not authorised. Preserve November onward, 122/143, MIS and Industries holds, all permanent governance records. Keep automatic retention disabled. No separate client rework in this workflow.

### Run 123 pilot preflight — execution gate

R4 engine 13/13 function bodies match tested SQL (Git blob 5dfb8ce5eac4d80b5639d61be1e040ed3eede943), six tables, expected constraints, three append-only triggers and both guarded snapshot functions verified. Reconciled migration history with exact tested payload as 20261202121041, without re-running DDL or overwriting EI migration. PostgreSQL 17 role membership initially had SET FALSE, INHERIT FALSE. Tested transaction-scoped SET ROLE via DBA's existing ADMIN membership; executor can call purge/preview/blocker functions, lacks costing schema USAGE and policy UPDATE. Test rolled back. Manual pilot to use restricted role in DBA session, temporary SET grant removed after use; session_user receipt truthfully remains postgres. External login credential remains disabled, scheduler connectivity not verified.

Protected baseline (before deletion): IDs 85,97,100,101,105,106,122,143,149,150,151,152,153,154,155,156,157,158; 918 exact indexed relation counts, zero uncounted. Ordered count digest 1d8f441f5fcfe1d732388afb4c7e9232; protected headers 794342d39db793be35f3909ea0c42dcb; governance events 0f08b7ea11bc7d824d95538c06ada72e; regional acceptances 9658c9dfc37ae0b05c749bd3d7126465; sales acceptances afb73146c691bfeb63e4342b8ad33841; period status 8b0a95621ad78076b0f055dbf78652b3 (MD5 of deterministic ordered JSON/count serialization, not content hash of all protected detail rows). 973 evidence events, 130 run headers, zero active refreshes, zero blockers. Exact run 123 scope unchanged: 23922 rows in four relations. DB 21479967891 bytes, WAL LSN 34D/2000610. No deletion yet; owner approval covers this run only.

### Pilot batch checkpoint

Run 123 selected exclusively; receipt d58408bb-5242-4c03-b0a5-300fa9eabe66. First 20 committed steps removed 19,224 rows (1,000 maximum per transaction). Exact residual 4,698 (4,064 product RM lines and 634 SKU material rows). Zero blockers, zero active refreshes, 973 governance events, zero retained SET grants. WAL interval growth 22,069,456 bytes including ambient activity. Resume same ID and receipt; no bulk authorization.

### R4 pilot COMPLETE — 2 December 2026, 12:45:50 UTC

Owner-authorized run 123 only: 26 committed STEP transactions (maximum 1,000 rows each), followed by one FINAL transaction. Deleted exactly 23,922 rows, matching all four approved per-table counts. Receipt d58408bb-5242-4c03-b0a5-300fa9eabe66; verification digest 9543189799bd1d6de860b1b0e2d4f10c0bcc8f58bed9e824b349ff59ea903f69. Ledger DETAILS_PURGED, failed run identity retained. Independent canonical R4_assert_final_receipt.sql passed, including exact residual checks over all 51 purgeable relations, count reconciliation and digest recomputation. No other-run receipts, zero residual rows, zero purge context rows, zero structural blockers. All 918 protected relation counts, protected-header digest, governance-event digest, both acceptance-register digests and period-status digest exactly matched preflight. 130 run headers, 973 governance events retained; no active refresh. Database allocation 21,480,000,659 bytes (not reduced by logical DELETE); measured WAL interval 33,766,816 bytes including ambient activity. Pilot selector released; global purge disabled. Temporary SET ROLE membership grants were revoked within each transaction, no external executor login enabled. This proves manual restricted-role execution, not external executor connectivity. No other historical run authorized or deleted. Next: explicit bulk ID authorization after live eligibility and resource/recovery review; canonical migration files, PWA confirmation, R5 scheduler credentials and separate physical maintenance gate remain outstanding.

### Package 2 — owner-approved bulk scope, live resource and recovery preflight

Owner explicitly approved the 102 eligible pre-November runs subject to resource/recovery checks, exact IDs and per-run revalidation. Frozen list: evidence/OWNER_APPROVED_BULK_IDS_20261202.txt (commit b4b8265aaec8a2a07ff1c30fa7fd20abd4bbf858). All 102 present and zero run blockers at live recheck; 59 July, 5 August, 31 September, 7 October; 87 SUCCESS, 14 FAILED, 1 CANCELLED. Exact aggregate eligible rows 12,615,308 in 50 nonempty purgeable relations, allocated-share estimate 9,794,663,512 bytes (9.12 GiB; not guaranteed physical recovery). Largest four: traceability 893911 rows / 2300017935 bytes; regional sales evidence 3816356 / 2135735444; signed billed evidence 3925605 / 1863692615; monthly cost lines 893911 / 862659041. Database 21480008851 bytes, WAL LSN 34D/6003058, no slots, active sessions or active costing refreshes at sample, zero structural blockers, 973 governance events, selector NULL and global purge disabled. Project ACTIVE_HEALTHY. archive_mode on, wal_level logical, last archived 2026-12-02 12:49:10 UTC, cumulative 2 failures, last failed 2026-09-16. WAL archive activity alone does not prove a usable managed backup or PITR entitlement/recovery window. Connected API does not expose backup inventory or provider free disk; obtain current dashboard evidence of usable backup/recovery point and disk headroom before bulk deletion. Previous 53% disk observation is not a fresh provider reading. No bulk deletion or vacuum initiated. Do not enable global purge or rewrite relations. Pilot remains sealed.
