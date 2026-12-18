# Manufacturing Inventory Statement — departmental contract (implemented in server PR #638)
18 December 2026. Production prepares the statement for **Finance**, who consolidate, reconcile, approve and submit to the bank; Finance approval is not a prerequisite for preparing it. **Status: implemented and tested on isolated PG16/PG17 and signed HTTP; not deployed.** Migration `supabase/migrations/20261218140000_ei_departmental_manufacturing_statement.sql`; rollback `scripts/periodic-reporting/prepared/departmental-statement-rollback.sql` (restores the exact live `render()` preimage, md5 `f9a6882675335b366c69702ba00bb335`).

Same RPC as before: `ei_periodic_report_document_v1(p_kind:'wip', p_end, p_stages)`; same permission and export gates. An approved bank close (`BANK_MANUFACTURING_CLOSE_V1`) still takes precedence and is unchanged. Without one, `sections.wip.data` is `DEPARTMENTAL_MANUFACTURING_STATEMENT_V1`; if **no** requested stage can be established the legacy `55000` answer is kept.

| field | rule |
|---|---|
| `selected_stages`, `excluded_stages`, `period_end`, `cutoff`, `source_revision` | requested set in canonical order; closing date and exclusive IST cutoff; a past month is read only from dated ledgers at that cutoff, never from the current position |
| `stage_status[stage]` | `AVAILABLE` or `NOT_ESTABLISHED` + `reason` (`PERIOD_NOT_CLOSED`, `NO_LEDGER_HISTORY_AT_CUTOFF`, `NO_MONTH_END_CAPTURE`). An unavailable stage is never zero and carries no lines; other stages stay reportable. Available stages add `lines`, `unvalued_lines`, `excluded_exception_keys`, `complete`, `value_basis` |
| `rows[]` | `row_key`, canonical identity, `value_basis`, `quantity`, `rate`, `rate_basis` (names the run: `APPROVED_RUN:<id>` or `DRAFT_RUN:<id>`), `value_exact`, `unvalued_reason`. Nulls carry a reason; never zero, never a current rate for a historical month |
| FG bulk / bottled | recorded balance at the cutoff (created before the cutoff, dated on or before the closing day). Where recorded and business-date balances differ (late posting), or identity/rate/pack-size match is missing, the line is shown unvalued with a reason. Keys with a negative recorded balance are **excluded and named** in `stage_notes[].negative_keys`, and make that stage incomplete |
| WIP | only from the month-end capture row (`wip_close.bank_meta.raw_capture`); quantity is the **full batch quantity** (owner decision) and only where the capture says `FULL_BATCH_REFERENCE_ONLY`. Value is a **standard batch cost estimate** in `estimated_value` (`value_basis: STANDARD_COST_ESTIMATE`); `value_exact` is always null because pending/unissued ingredient evidence is not available, so it is never an evidenced inventory value |
| `stage_totals[stage]` | present only for a stage that is `complete` and evidenced; otherwise null |
| `statement_total`, `totals_complete` | only when every selected stage is available, complete and evidenced. Any unavailable stage, unvalued line, excluded exception key or WIP estimate keeps both null/false |
| `evidenced_scope` | `{stages, total, covers_all_selected}` — the subtotal of complete evidenced stages with its actual scope |
| `estimate_totals` | WIP standard-cost estimate total (when every WIP line has one); never added to any total |
| `valuation` | `rate_run_id`, `basis` (`APPROVED_RUN` when an approved run exists for the same cutoff, else `DRAFT_RUN`, else `NO_RATE_RUN`) and a concise `footer` carried to the screen, PDF and CSV |
| `bank_issue_allowed` | always `false`; no bank total |

Prospective WIP: `periodic_private.scheduled_month_end_capture(p_now)` wraps the existing `capture_bank_month_end`; first eligible month end **31 Dec 2026**, captured at 00:01 IST on 1 Jan 2027. The cron job (`prepared/departmental-statement-month-end-capture-cron.sql`, `31 18 * * *` UTC) is **not installed**.

## Client behaviour (PR #640)
Stage-level "not established" notices, WIP estimate labelled and kept out of totals, stage subtotals labelled "this stage only", valuation footer, all repeated in the PDF and in CSV `Note` rows; CSV adds `Value basis` and `Standard-cost estimate` columns. A payload that presents an estimate as evidenced, a total over an incomplete stage, or complete totals over an unavailable stage is refused.
