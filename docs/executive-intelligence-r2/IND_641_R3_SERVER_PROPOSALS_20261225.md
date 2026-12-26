# IND #641 · PR #682 refinement round: server findings and proposals (25 Dec 2026)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

> **Update 2026-12-25:** P1, P2 and P3 were approved and implemented (not applied). See `IND_641_R3_SERVER_DEPLOYMENT_RECEIPT_20261225.md`. P2 is served as an on-demand section rather than inside the report document.

**Status: PROPOSAL ONLY. Nothing here has been applied to production. No migration file exists for it.** The SQL below is proposed text kept under `docs/` on purpose, so it cannot be picked up by `db push`. It needs owner approval, a reviewed migration, a rollback script and the same atomic apply as the pipeline alias fix.

All findings were read-only (production `qhmoqtxpeasamtlxaoak`, owner probe account, 25 Dec 2026 about 08:40–08:55 IST).

## P1. Why Material Evidence and Requirement Exception Causes were unavailable (root cause)

Not a scheduler fault and not a missing record. It is **repeated invalidation by a content-blind source fingerprint, plus a 30-minute refresh throttle, during the daily ETL wave.**

| Evidence | Reading |
|---|---|
| `ei_material_readiness_status_v1()` at 08:49 IST | `STALE_SOURCE_CHANGED`; last good assessment 08:20 IST (run 102, 22.9 s, reconciled); `source_changed_at` 08:40 IST; `consecutive_failures` 0; `tick_ok` true; `scheduled_refresh_ok` true |
| Fingerprint | only the `dependencies` key differed. Stock, pipeline, stock-item hashes and assessment date were unchanged |
| `dependencies` | md5 of `relfilenode` and `pg_stat` insert/update/delete counters of 58 tables, plus view and function definitions. Any write or delete-and-reinsert flips it, even with identical content |
| ETL | `etl_jobs` for 25 Dec: [withheld] snapshot jobs (stock, FG transfer chunks, RM/PM issues, IND stock) completed between 05:50 and 07:56 IST; the same pattern on 22, 23 and 24 Dec ([withheld], [withheld], [withheld] jobs; finishing as late as 09:19 and 21:58 on two days). Each batch rewrites tables such as `tally_fg_transfer_snapshot` (about [withheld] k inserts/deletes) |
| Throttle | when the fingerprint changes the tick refreshes only if the last attempt is older than 30 minutes (`SOURCE_CHANGED_THROTTLED`). The 08:20 refresh therefore blocked a re-assessment until 08:50 |
| Scheduler | tick (cron 82): 1,800 successful runs, about 0.75 s each. Scheduled refresh (cron 81, 04:25 and 10:25 IST): healthy, about 23.7 s |
| Diagnostics | `exception_diagnostics_v1` listed one `MATERIAL_EVIDENCE_UNAVAILABLE` group at that moment |

So the state is **normal temporary processing that the design makes too frequent and too long**, not a defect that needs repair. It self-heals at the next permitted refresh, and again whenever the ETL wave ends. There is no readiness history table, so the exact owner-time state cannot be proven after the fact. A second, shorter window also exists just after midnight IST (`STALE_DATE`, cleared within about five minutes).

### P1 proposals (any one is independent; recommended order)

1. **Expose progress.** Add `refresh_in_progress boolean` (try-lock probe on `hashtext('ei_material_readiness_refresh')`) and `next_attempt_not_before timestamptz` to `app_private.material_readiness_status_v1()`. The client already reads `refresh_in_progress` when present (RUNNING state) and falls back to UPDATING when absent.
2. **Shorten and debounce.** Lower the source-changed throttle from 30 to 10 minutes, and defer a source-changed refresh while any `etl_jobs` snapshot job is `queued`/`running`, so one refresh follows the wave instead of chasing it.
3. **Narrow the fingerprint.** Replace raw `pg_stat` counters for staging and snapshot tables by a content hash (row count plus max timestamp or checksum) of the tables that materially change the assessment. Keep definition hashes. This removes invalidations that change nothing.
4. **Readiness history.** One narrow table (`ts, state, reason, duration_ms`) written by the tick, so owner-time questions can be answered.

The client needs no new RPC for the check: `ei_material_readiness_status_v1` (about 17 ms, 2.7 KB) and `ei_material_readiness_request_refresh_v1` (rate limited, edit right) already exist.

## P2. Requirement quantities for raw and packing materials

Today `material_priority_v1` items carry batch counts only. The canonical quantity sources are:

* **Procurement basis (what a buyer acts on):** `public.proc_pec_s5_unified_plan(...)` over `v_mrp_procurement_plan`: gross required (`gross_required_qty`), MRP net after stock (`procure_qty`, stock is netted once, MOQ rounded), `stock_qty`/`stock_as_of`, outstanding indents (`v_proc_indent_line_balance.remaining_qty`, requested minus FIFO-allocated), `net_after_indent`, `gate`, item default UOM, per planning month.
* **Queue/physical basis (what the batch queue allocates):** `rm_/pm_reservation_snapshot_current_month` and the blockers snapshots: `required_from_stock_qty`, `stock_qty_current`, `uncovered_qty`. This is an allocation conflict against book stock, **not** a procurement requirement. The two must not be merged.

Indirect materials already carry the full set (`demand_qty`, `stock_qty`, `outstanding_indent_qty`, `net_requirement_qty`, `evidence_state`, `basis_text`) from `ind_priority_v1`, and the client now shows them.

**Proposed contract** (additive, optional): on each `material_priority_v1.kinds[].items[]` add

```json
"requirement_quantities": {
  "contract": "MATERIAL_REQUIREMENT_QUANTITIES_V1",
  "planning_month": "2026-12-01", "stock_as_of": "2026-12-14",
  "gross_required_qty": 120, "stock_qty": 45, "outstanding_indent_qty": 30, "net_requirement_qty": 45,
  "uom": "KG", "gate": "AUTO_ELIGIBLE", "basis_text": "…",
  "queue_basis": { "required_from_stock_qty": 80, "uncovered_qty": 12 }
}
```

* Values come from the planner views above, not recomputed; the block is omitted (never zero) for an item with a gate such as `UOM_REVIEW` or `STOCK_MAPPING_REVIEW`, or when the caller lacks `module:procurement-execution-console` view.
* A unit that differs between the queue and planning bases is not converted; the item is omitted.
* The client (already deployed in this PR) reads the block through `parseQuantities`, refuses one that does not reconcile (net or gross missing or negative, wrong contract), and otherwise shows a dash. **Until the server supplies it, RM and PM rows show batch counts only and say so.**
* Verification plan: totals per material equal `proc_pec_s5_unified_plan` for the same month and class; 108-call permission matrix as in `ind-final-641-acceptance.sql` S6; payload growth under 15 KB.
* Rollback: restore the captured `periodic_private.material_priority_v1` definition (md5 recorded before apply).

## P3. Payload (10–12 MB) and generation time (12–16 s)

Measured on production, monthly 2026-11-30, through the public RPCs:

| Section | Size | Server time ([withheld] rows) |
|---|---|---|
| `pipeline` ([withheld] rows, about 1.85 KB each) | 4.99 MB | 1.9 s |
| `material_shortages` | 4.62 MB (about 107 KB per [withheld] rows) | 5.4 s |
| `exception_diagnostics` | small | 4.1 s |
| sales_skus / sales_products / kyc / filling_packing / manufacturing | 0.66 / 0.52 / 0.47 / 0.26 / 0.15 MB | under 0.3 s |
| whole document | 11.9 MB | 16.2 s (statement timeout 30 s; client budget 45 s) |

Causes: repeated nested blocks on every pipeline row (`packed_stock_reference`, `material_issue_reference` "UNAVAILABLE" blocks, duplicated name and id fields); material rows duplicated between `pipeline` and `material_shortages`; two heavy sections computed on every document.

Proposals (each changes a contract, so each needs approval; none is done): (a) drop all-"UNAVAILABLE" nested blocks and send them once at section level; (b) key lookups by id instead of repeating names; (c) do not ship material rows in both sections; (d) compute `exception_diagnostics` only on demand (the client already reads it lazily), taking 4.1 s off the document; (e) cache `material_shortages` per assessment run (the serving table already exists). Timeouts stay as they are. Expected result is a document about 40–50 % smaller and several seconds faster; to be re-measured after any change.

Client-side cost (JSON.parse of 12 MB, model build) is dominated by the network and server time; compression is applied by the CDN. No client change is justified until the server payload shrinks.

## What the owner is asked to decide

Which of P1 (1–4), P2 and P3 (a–e) to take forward as a reviewed migration. Nothing is deployed in this round.
