# Supply Batch Plan chronology server package

## Production read-only audit, 11 December 2026

The base was GitHub main at `222b235e10d7a88d7ad7a82687a250d4d5b6f5c9`, including merged PRs #599 and #600. Production project `qhmoqtxpeasamtlxaoak` was PostgreSQL 17.4. Catalog and population queries ran in read-only transactions. The candidate ran solely on isolated PostgreSQL. Executive Intelligence R8 and the reporting roadmap are outside this package.

| Header | Applied | Products | Mapped | Current WIP (after / before / same day) | Canonical replay (valid / conflict / same day / no evidence) |
|---|---|---:|---:|---|---|
| 33 November | Yes | 71 | 81/81 | 23 (23 / 0 / 0) | 42 / 0 / 2 / 37 |
| 34 December | Yes | 92 | 98/98 | 16 (11 / 2 / 3) | 10 / 5 / 1 / 82 |

Both snapshots had all mapping timestamps. The live status view happened to yield one row per batch for these populations. Its batch-number-only join can return unrelated products and duplicate rows on other inputs. The canonical replay matched all 23 November current-WIP batches to a valid chronology. It also found 21 November batches with completed work and no current WIP, including the two same-day cases. In December, three currently same-day cases had a qualifying completed RM dispensation one day before mapping. Kokilaksha Kashayam moved from after mapping in the current-WIP snapshot to same-day on its earlier RM dispensation.

| Header | Product | BN | BMR ID | Mapped UTC | Earliest qualified start (IST) | Work Log ID / activity | Result |
|---|---|---|---:|---|---|---|---|
| 33 | Naranokki | 0215 | 3107 | 2026-11-02 05:14:46.376871 | 2026-11-02 | 22929 / RM dispensation | Same-day review |
| 33 | Brahmi Ghritham | 0222 | 3114 | 2026-11-02 05:14:46.651964 | 2026-11-02 | 22927 / RM dispensation | Same-day review |
| 34 | Chandanadi Enna (Cheruthu) | 0272 | 3165 | 2026-12-09 04:41:53.847395 | 2026-12-08 | 24115 / RM dispensation | Conflict |
| 34 | Karpasasthyadi Thailam | 0274 | 3164 | 2026-12-09 04:41:53.847395 | 2026-12-08 | 24113 / RM dispensation | Conflict |
| 34 | Ksheerabala Enna | 0275 | 3163 | 2026-12-09 04:41:53.847395 | 2026-12-08 | 24111 / RM dispensation | Conflict |
| 34 | Manibhadra Gulam | 0331 | 3166 | 2026-12-09 04:41:53.847395 | 2026-12-08 | 24117 / RM dispensation | Conflict |
| 34 | Aswagandha Rasayanam | 0333 | 3167 | 2026-12-09 04:41:53.847395 | 2026-12-08 | 24119 / RM dispensation | Conflict |
| 34 | Kokilaksha Kashayam | 0316 | 3227 | 2026-12-09 03:58:20.113315 | 2026-12-09 | 24175 / RM dispensation | Same-day review |

The full join keys, mapping timestamps and operational flags are in [live-plan-snapshot.csv](live-plan-snapshot.csv). The 339 source rows include name, activity, state, date and BMR corroboration fields [live-work-log-evidence.csv](live-work-log-evidence.csv). The isolated replay exports one canonical result per batch [replayed-classification.csv](replayed-classification.csv).

### Source qualification and boundaries

- A batch BMR foreign key establishes the mapped master record. Resolve log identity using the stable product ID, the product name and BMR name snapshot, plus old and new names in governed product master audit. Case and surrounding whitespace are normalized. Query all BMR lifecycle states and completed correction records for competing claims. Reused product names or same-product numbers, contradictory size/UOM, or activity before the BMR creation date can make a row ambiguous. Never use a different product's batch number alone.
- Completed historical number correction on the **same BMR ID** contributes prior number aliases. The governed wrapper now rejects new in-place number correction. A governed remap links a different BMR, normally supersedes the prior BMR and preserves the audit. Its old, different number is never inherited as positive commencement evidence. A same-number competitor remains ambiguous even when superseded. A historical alias with another identity claimant is handled conservatively, including cases where the recorded histories may allow a human to resolve reuse.
- The live catalog held 14 product audit events with zero name-change snapshots and 59 BMR correction records, including 47 retained number corrections and three remaps. No mapped November/December identities had relevant correction events, normalized variants, conflicting same-product BMR numbers or current-vs-BMR product names. Logs remain indirectly attributed. No exact physical BMR key or reliable start time exists in Daily Work Log.
- `Doing`, `Done` and `In Storage` represent recorded activity. Use the earliest qualified `started_on`, including operational RM dispensation, processing and downstream work that establishes activity by a recorded date. Material inward, generic stock transfer and product-insert preparation do not constitute batch commencement. Blank activities are ineligible. A start later than recorded completion is contradictory. A later contradictory activity does not override an earlier qualified activity. The candidate never uses row creation, log entry, due, or completion time as an exact start time. Both work log dates and mapping are compared on Asia/Kolkata calendar days. This is evidence of observed commencement, with limits where earlier work was never entered.
- The WIP predicate remains `Doing` or `In Storage` with `Intermediate storage`, scoped to work with a qualified product/BMR identity. It is an operational signal even when its start date needs review. A qualified earlier event establishes conflict even if other events need review. Zero matching operational records means no established commencement evidence.

### Installed write paths and safeguards

| Path | Installed behavior and candidate |
|---|---|
| Four public mapping RPCs | `map_batch_to_bmr` and `map_plan_batch_to_bnr_by_bn` omitted stamps. `map_plan_batch_to_bmr` and `map_batch_to_bmr_by_bn` assigned mapping time per update. All four now delegate evidence to the write trigger and return without rewriting an existing matching mapping. Existing BN eligibility windows, current WIP/card eligibility and RPC errors are retained for new mappings. |
| Direct inserts and updates | The existing edit trigger now sets mapping evidence for a changed non-null BMR, using server clock and `auth.uid()`. It clears both fields when unlinked and preserves the original values on unchanged links, including historical nulls. The optional legacy RPC actor argument remains callable. Authenticated audit identity comes from the session. Direct writes also validate product and BMR size. |
| Governed administrative correction | Existing wrapper permission, request-ID replay, operational-use checks, snapshots, active BMR restrictions and remap-supersession trigger stay in place. The edit guard executes with the invoking role so an ordinary authenticated caller cannot enter the privileged correction branch via a session setting. The existing privileged force-unlink path remains restricted to trusted execution roles. |
| Clone, build and refresh | Live definitions for clone, build/fill, full/unmapped rebuild, per-product recalculation, line refresh and residual nudging were inspected. Their new batch rows are unmapped. Mapped structure/deletion and the edit-trigger evidence boundary govern any applicable updates. Clone copies structure without carrying mapping evidence. Some rebuild RPCs also prefilter mapped rows; the trigger remains the final write guard. |
| Actual application | The installed header trigger enforced mapping completeness only. The candidate validates a nonempty plan, complete mapping, size/product/active-BMR eligibility and the canonical chronology. The native applied-window exclusion constraint covers concurrent overlapping applications. The existing client check for other non-archived same-month drafts remains a planning readiness check. Applied and archived plan headers, lines and batches are protected against structural edits. Apply-to-archive remains available. |
| Existing roles | Ordinary authenticated CRUD on plan tables is broad; the restrictive external-reviewer RLS and statement-level write rejection still apply. Mapped BMR uniqueness is enforced by `uq_bpb_bmr`. The status view remains `security_invoker` with unchanged ACLs. The private evidence function only accepts a planned batch ID, checks authenticated/reviewer context, and returns evidence that an eligible planner can inspect. No audit table grants or public versioned RPCs are added. |

The application row lock and the line/batch write triggers use the same header row. A pending write commits before the guard reads the canonical view, or the waiting write sees the applied header and is rejected. The transition runs at READ COMMITTED, where a volatile trigger can take a fresh snapshot after waiting. Application at repeatable-read or serializable isolation returns SQLSTATE `40001` and can be retried at READ COMMITTED. The exclusion constraint atomically rejects overlap across distinct headers with `23P01`. Evidence is evaluated at application time. Later operational activity can change the read classification of an already-applied plan without changing its application state.

## Client contract for a later change

> Client implementation: see [CLIENT_CHRONOLOGY_INTEGRATION.md](CLIENT_CHRONOLOGY_INTEGRATION.md).

Read existing `v_batch_plan_batches_status` by `header_id`. Existing mapping/display columns keep their names. New columns are `bmr_linked_at` (timestamptz), `commenced_on` (IST date), `commencement_log_id` (integer), `commencement_activity` (text), `commencement_evidence_quality` (nullable text), `chronology_status` (text), `chronology_conflict` (boolean), and `chronology_review_required` (boolean).

| Chronology status | Apply behavior |
|---|---|
| `UNMAPPED` | Incomplete mapping blocks application. |
| `VALID` | Earliest qualified date follows the mapping date. |
| `CONFLICT` | Qualified start precedes the mapping date. Application blocks. |
| `REVIEW_SAME_DAY` | Date-only evidence cannot establish intraday ordering. Application requires evidence resolution. |
| `REVIEW_MISSING_MAPPING` | Null or invalid mapping timestamp. Application requires evidence resolution. |
| `REVIEW_MISSING_COMMENCEMENT` | Relevant operational evidence has missing or contradictory start information that could affect ordering. Application requires evidence resolution. |
| `REVIEW_IDENTITY` | Competing or unavailable identity evidence. Application requires evidence resolution. |
| `NO_COMMENCEMENT_EVIDENCE` | No qualified start or pending ambiguity. Other validations still apply. |

Evidence quality values are `QUALIFIED_DATE`, `NO_EVIDENCE`, `INCOMPLETE_DATE`, `AMBIGUOUS_IDENTITY`, or null if the mapped context is unavailable. A conflict can coexist with limited quality when an independently qualified earlier event suffices. For health checks, use `size_mismatch_label` and both chronology booleans. Show valid later WIP as ordinary WIP. For applied headers show historical exceptions alongside the applied state. Keep independent client health checks and surface database application errors. Treat a query failure or unknown status as unavailable.

## Activation and exact rollback

1. After explicit approval, verify production still matches the baseline catalog and that applied windows do not overlap. The 11 December snapshot found seven applied headers with no applied-window overlaps. Confirm the status view has no dependent objects beyond its own rule, because exact removal of the appended columns requires a restrictive drop during rollback. Capture catalog, ACL, RLS, plan/batch/line and operational fingerprints before deploying. Use the exact reviewed commit and file digests.
2. Run the single migration in a maintenance window with a bounded lock timeout appropriate to the rollout. The index builds and exclusion constraint require ordinary PostgreSQL DDL locks. If any step fails, roll back the enclosing transaction. The migration performs no application DML.
3. Verify telemetry, role-based reads, one row per batch, the November/December counts and that both remain applied. Check PostgREST schema cache refresh before rolling out the later client. A view-only discrepancy is a rollback reason pending investigation. Capture after-fingerprints and review normal application telemetry.
4. To restore the installed contract, execute [rollback.sql](../../supabase/rollback-evidence/supply-batch-plan/rollback.sql) as the deployment owner. It restores the six exact function definitions, original header trigger, old view definition, owner, invoker option and ACLs. It removes the candidate indexes, private helper, line trigger and exclusion constraint. The view is dropped with dependency protection. If a newly installed dependency prevents the drop, the rollback transaction aborts and needs a reviewed dependency-aware deployment. Reload the API cache and recheck read/write behavior. Mapping evidence legitimately written after activation remains operational data.

The two live reads independently returned header/batch hashes `12b2774be592fccd652a3dd846b735d1` / `5212987c9b769b1cf4cbbbc89fa04924` for November and `2c4f4d41f0b964c942cc62921bb45949` / `662e8b79481584f9cf928fe5d4413cc8` for December. Neither header was reapplied.

For the rollback preflight, compare these production SHA-256 values over the UTF-8 output of `pg_get_functiondef` and `pg_get_viewdef(oid, true)`. A drifted definition requires review before deployment.

| Definition | Installed SHA-256 |
|---|---|
| `batch_plan_apply_guard()` | `65591910dc1949210ac2bda9f76a07e90a834a6298a7149d07e49a4822d4e6c8` |
| `map_batch_to_bmr_by_bn(bigint,text)` | `23a0f777a97086b0c2eedcf0a5ce594911ea9db6ee9a9ae3597c5af2b8ed4dac` |
| `map_batch_to_bmr(bigint,bigint)` | `249c43e587621aeb3b311ad7d2af29f252896ba3eb65f034b092de6330925a12` |
| `map_plan_batch_to_bmr(bigint,bigint,uuid)` | `40477b67e795a7af3cfd1563f2b26d2e4cfe2ae5dd81eaed0078cbb58d00231d` |
| `map_plan_batch_to_bnr_by_bn(bigint,text)` | `37b9f026ba186e2603b891d337abf663943a4d5f47d1392dae5a6f34917f1b98` |
| `trg_bpb_edit_guard()` | `d8f02d5fe21d4b2f9c71d647d140b7b333e5b94ee57c21bb601e5d7d313bbd15` |
| `v_batch_plan_batches_status` | `29839f258ccd9e0ee7a4210ddfa918d98a4d42d3ae1ba1f8ec83cb3e23737d68` |

## Verification and performance

Run `bash supabase/tests/supply_batch_plan/run.sh` against a disposable instance. It exercises the live-derived definitions in an isolated catalog with fixture claims, role grants and RLS. The suite checks actual application and mapping races, writer timestamp immutability, reviewer and anonymous rejection, authorized correction, exact rollback, and the full 179-batch live replay. The test matrix is PostgreSQL 16/17. Exact production BMR and work log permissions were audited read-only. The fixture replaces the shared permission subsystem and omits unrelated operational tables and trigger chains.

The existing WP10 catalog, client contract, transition and release tests passed their top-level checks. The WP10 mutation fixture reported `asof-not-IST-today` on both the unchanged main snapshot and the candidate branch under the same PostgreSQL 17 environment. That fixture and its clock behavior are outside this change.

Performance is measured using `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` across the November and December projection, with 22,952 log rows, 2,306 BMRs and 1,343 products. Unrelated records are synthetic. A local PostgreSQL 17 run measured 2.6 ms for the old WIP count and 16.4 ms to classify all 179 batches using indexed log, BMR and normalized product name lookups. The hosted logs record version-specific timings. These are isolated database timings without network overhead.

The eight residual classifications are listed above. No exact same-day ordering can be recovered from the audited source. Any owner decision to accept application with unresolved evidence, or to adopt a new authoritative start source, would require a separate rule decision. This candidate fails closed for those cases. Existing applied plans require no decision to retain their statuses.
