# EI R8 Production and Alerts — live source investigation checkpoint
Date: 2026-12-08 IST
Branch: chatgpt/ei-r8-production-alerts-server
Status: READ-ONLY investigation; NOT a migration or production acceptance.

## Controlling scope
Follow PRODUCTION_ALERTS_SERVER_HANDOVER_20261208.md and PRODUCTION_ALERTS_SERVER_AUDIT_20261208.md. No change to November applied plan, December draft, deferred WIP chronology fix, accepted Materials/FG, PEC, Costing, Inventory Consumption or PWA infrastructure.

## Verified live catalog
- public.packaging_events(id, work_log_id, event_type, created_at) and public.event_skus(packaging_event_id, sku_id, count) hold individual SKU quantities by operational event type.
- public.daily_work_log(id, log_date, sku_breakdown, ...) holds the dated operational log.
- public.fg_bulk_stock_ledger holds bulk stock movement, not a direct substitute for produced output.
- app_private.mis_fg_pack_correction tracks audited SKU-count corrections; 0 rows at this checkpoint. Do not assume zero forever.
- public.ei_management_alerts() is an installed invoker function with an alerts capability gate and separate Materials, Production, FG, Finance and KYC capability checks. Seven review-only checks; coverage PARTIAL_CATALOGUE.

## Reproduced read-only evidence
- 6,653 packaging events; 3,425 are 'Transfer to FG store'; 3,228 are other process events. 8,194 rows after left joining SKU lines (not the event count); 5 events have no SKU line; 596 distinct SKU IDs across recorded SKU lines.
- All 6,653 packaging events join a daily_work_log and have a nonnull log_date. However 5,832 have a UTC created_at calendar date different from log_date. Creation timestamp is not safe as the production period key.
- daily_work_log: 22,850 rows; 6,650 have nonblank sku_breakdown; dates 2022-04-11 through 2026-12-08. Packaging event work-log dates range 2022-04-15 to 2026-12-05, while packaging event created_at begins 2025-07-08: historical operational dates and system-ingest dates clearly differ.
- December 2026 when grouped by *creation timestamp*: Bottling/labelling/cartoning 25,189 packs; capsule monocarton packing 2,487; transfers 27,676. DO NOT publish as certified production.
- When grouped by work-log operational date, and separating all non-transfer process event types from FG transfers:
  Month        Process units   Transfer units
  2026-09      161,593         173,013
  2026-10      152,632         143,167
  2026-11      103,676         110,170
  2026-12       23,530          27,676
  These are raw sums across process categories, not verified net completed units: intermediate phases on the same SKU may repeat-count. Never sum process units and transfer units as separate output.
- Five non-transfer packaging events lack SKU lines; none of the transfer events lacks an SKU line. Retain missing observations as coverage exceptions.
- September plan 30 applied, October 31 applied, November 33 applied with updated_at 2026-12-08 13:31:46.425856+00, December 34 draft. Applied flag alone is insufficient to establish contemporaneous plan approval. Do not change plan state.

## Contract implications and blocking proof
1. Use daily_work_log.log_date as provisional operational date, but verify semantic date rules, lifecycle corrections, time zones, and source-edit history before certifying output.
2. Process category is essential: bottling versus label/carton/other finishing operations versus FG transfer. Build a non-additive event accounting model or documented phase-specific achievement; never blindly sum across all processing phases.
3. Verify that SKU count refers to completed operation quantities and that event_skus corrections, cancellation, and batch ownership are represented exactly once.
4. Manufacturing bulk receipt evidence needs ledger reason/source and correction lineage; never use balance or expected output as actual production.
5. Historical target eligibility requires plan provenance (September/October near-period, November retrospective, December draft) and separately verified filling-plan publication.
6. Preserve existing management alert permissions and unavailable/clear/review distinctions. Do not add severity or alerts from unverified figures.
7. Before any migration: author canonical SQL with safe predicates/ACL/RLS, regression including 5 missing-line events, multi-phase duplicate risk, partial access, filter/export reconciliation, mixed six batch states, latency and rollback. No server activation or migration is claimed by this checkpoint.

This document records live-source evidence for the server package only. Next changes must be reviewed, tested and applied in a separately documented deployable migration after reconciliation.
