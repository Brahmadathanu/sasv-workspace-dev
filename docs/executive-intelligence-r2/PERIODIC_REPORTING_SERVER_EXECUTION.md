# Periodic reporting — EI reuse contract and acceptance ledger
15 December 2026. OPEN; candidate only, not a deployed API.
Owner direction supersedes exploratory visual prototypes: deliver all server reports together, then one Claude client package. Production issues a factual report, not a coordination or task tracker. Do not reopen EI R8.
## Source map
| Section | Accepted source | Scope |
|---|---|---|
| Sales, MTD, FYTD | ei_sales_period_groups | bounded observed mapped sales; no certified comparison invented |
| Territory | ei_sales_territory | bounded, paginated |
| Sales readiness | ei_sales_coverage | anchor month only |
| Production | ei_production_performance summary/manufacturing/filling-packing/exceptions | bounded operational period |
| Pipeline | ei_production_performance pipeline | current, never historical |
| Production value | get_mis_production_value_summary | month through cutoff, preserve approved cost qualification |
| Finance | get_mis_finance_ageing_summary | latest position; not collections or payments |
| Materials | get_mis_inventory_scope_analytics | latest source dates |
| FG | get_mis_finished_goods_scope_analytics | latest evidence, sparse stock limitations |
| Alerts | ei_management_alerts | current published assessments, preserve evidence and visibility |
| KYC | ei_debtor_kyc_overview | current aggregate |
## Genuine gaps only
Collections/payments, procurement completeness, approved-plan cohort, physical shortages vs pending issue, realized profitability, WIP valuation. Reuse existing source handovers; no broad catalogue sweeps. Historical Finance, sales identity and FG limitations already recorded in EI acceptance remain qualified. Do not derive unavailable metrics from UI.
## WIP
Read-only workbook reconciliation: 139 items, stage totals 8227642.428020612 / 3731255.4338329914 / 672500.3442934863; total 12631398.206147099. Not a certified month-end snapshot. 19 pending-RM batches, two products with repeated batches; first-match rate risk had zero observed difference in inspected data. Preserve all 13 columns and original approved valuation rules. No bank-ready output until parity and Finance acceptance.
## Candidate
scripts/periodic-reporting/candidate_v1.sql exposes context and per-section read-only adapters. No production migration yet. Existing EI entry and lens checks remain mandatory; export/dispatch not implemented. Candidate is not an immutable snapshot: separate reads may observe changes, and report ID is logical period identity only. Publication remains DRAFT. Current position must show source evidence dates, never report cutoff as source date. Unavailable and withheld are distinct; no null-to-zero conversion.
## Client brief (not release authorization)
Claude owns typography, palette, illustrations, charts, hierarchy and composition. No prototype visual constraints. Modern corporate infographic publication for management, Finance, Marketing, Production and Materials readers; high relevant information density, readable mobile portrait PNG and A4 output, detailed product/batch/SKU stages and constraints, no log entry counts, no task assignments. Separate formal WIP bank statement. Consume server qualification, never recreate business logic. Full client package only after server acceptance.
## Acceptance gates
Isolated executable SQL tests; real authenticated EI role/permission tests; source-level reconciliation across daily/weekly/monthly/FYTD; actual WIP parity at approved cutoff; snapshot consistency, publication/export permission and readiness; migration/rollback and owner activation; then consolidated Claude package. No scheduling, dispatch, workbook edits, paid infrastructure or unrelated merge. Current status: candidate incomplete; no production changes.
