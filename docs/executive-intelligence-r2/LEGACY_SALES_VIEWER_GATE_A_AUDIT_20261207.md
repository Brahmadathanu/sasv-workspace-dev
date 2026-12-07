# Legacy Sales Viewer retirement — Gate A evidence checkpoint
Date: 7 December 2026 IST. Source baseline main 415f6658f13416d71049ca015c2c10987cd5499f; production PostgreSQL 17.4. Read-only production investigation; no DDL/DML, grant, cron, or application changes. Gate A remains OPEN; this is not destructive migration approval.

## Owner decision
Owner directed removal of legacy permissions for all affected users, with no automatic transfer to EI. Preserve independently assigned EI and unrelated permissions and accounts. Live counts: module:sales-data-viewer 8, module:sales-viewer 8, role:sales-viewer 8 (24 rows); module:sales-runrate 0. Eight distinct legacy module users, six EI module users, overlap two. EI role:ei-lens-sales has six grants. Preserve exact private rollback snapshot before changes; do not commit user IDs. Check permission aliases/core and shared source access before revocation. No permissions changed yet.

## Database disposition
A = preliminary exclusive candidate, conditional on external and installed-client checks; B = retain shared; C = hold.
All below public schema unless stated. Live definition hashes (md5 of pg_get_viewdef(...,true) or pg_get_functiondef):
| Identity | Class | Hash | Evidence / disposition |
|---|---|---|---|
| v_sdv_exc_zero_sellers_3m | A | 6e2de867688ef0fddfb773226b0e0e5b | enriched source; no surviving direct view/body reference found; EI Exceptions |
| v_sdv_rollup_month_category | A | b4af386bcd76a0ff8c8a23a054cf04da | enriched source; EI history |
| v_sdv_rollup_month_godown_group | A | fe427424828226a9fea1fefc0da248af | enriched source; EI history/territory |
| v_sdv_rollup_month_region | A | 4ab890e1410838fade81d45ce61c685d | enriched source; EI territory |
| v_sdv_rollup_month_sku | A | c91ecf291a6fb390b3e64a1405196907 | enriched source; EI products/history |
| sdv_zero_revenue_abs(date,integer,integer,integer,boolean) | A | ff820d95943766431cbe5b0e86670fbe | enriched source; EI exceptions distinguishes signed net/no records |
| sdv_zero_sellers_abs(date,integer,integer,integer,boolean) | A | 31cdcecf709971554d284d7d5980527d | public.sales_monthly; EI exceptions |
| v_sdv_freshness | C | c06ba60d28eb5a782f952a445ab408e1 | 13 recorded PostgREST requests; changed since R6 manifest (62ad3c50c4a797465359f71e692c541d); investigate client/recency |
| v_sdv_sales_enriched | B | 215e0c3ffc87dd65def62edc5d6005ac | Industries canonical rate historical conversion factors; preserve access semantics |
| v_sdv_dim_month | B | 039324adc44ae6d36bc393214c5223b2 | enriched source |
| v_sdv_dim_product_hierarchy | B | 14832b6a25f314d45ebe8106a4cb5715 | enriched source |
| v_sdv_dim_sku | B | 66c79abc452ff1f89bcba9b49ddd9516 | enriched source |
| v_sdv_dim_godown_region | B | 75ab51a3efb1dc45e2f6510473b11967 | enriched, forecast exceptions, get_publish_lines(bigint,integer,integer), Forecast Console and production planning |
All views ordinary, ACL postgres=arwdDxtm, anon=m, authenticated=rm, service_role=arwdDxtm (grantor postgres). RPC ACL postgres/authenticated/service_role=X. Capture fresh full definitions/options/owners/ACLs before migration; prior R6 recovery is stale for freshness. Candidate leaves contain no business data; negligible storage savings. No matching legacy tables/materialized views/indexes or information_schema triggers found by name.
Retain app_private.sales_monthly (25,182,208 bytes; estimated 64,116 rows), public.sales_monthly, v_sales_monthly_clean, v_sku_recent_stats, v_sales_daily_normalized, canonical Tally and EI facts, KYC, costing, all refresh and ETL. Six monthly indexes retained: idx_sales_monthly__month_start_godown, idx_sales_monthly__month_start_region, idx_sales_monthly__sku_month_start, sales_monthly_sku_godown_month_idx, ux_sales_monthly_key, sales_monthly_v2_month_idx. Cron 17 active, 45 21 * * * GMT, refresh_sales_monthly(), preserve. Keep refresh_sales_monthly_both(), fn_sales_monthly_clean_as_of(date), costing.fn_costing_sales_monthly_as_of(date), costing.fn_dvs1_select(date,date,bigint), costing.rpc_refresh_sku_sales_allocation_basis_snapshot(date,date,bigint), ei_sales_refresh_status(). No rename of shared SDV views proposed.
Shared authorization: tally_sales_vreg_snapshot_authenticated_read, public.sales_monthly and enriched/month/freshness gates recognize legacy origin targets; preserve surviving shared access. app_private.ei_read_fg_stock() references module:sales-runrate; hold target pending separate analysis. EI uses independent entry module plus lens capability. Do not weaken or broaden authorization.

## Runtime evidence
pg_stat_statements reset 2026-08-11 16:32:43.185307 UTC, 91 evictions. Name-text matching excluding audit queries: enriched 128 calls, freshness 13, other seven candidates zero. Freshness matched PostgREST query shape; time/client attribution unknown. Zero is not proof of absence. No statistics reset performed.

## Application register
A: public/shared/sales-viewer.html and public/shared/js/sales-viewer.js (current main verified redirect-only, no data requests). Remove after route/client transition. Registry app_modules sales-data-viewer active/navigation true; sales-viewer inactive/navigation false; app_module_clients electron and pwa both enabled for sales-data-viewer. Retire these entries after dependency/foreign key and rollback check; preserve EI entries.
B: public/shared/js/module-registry.js (two legacy aliases), launcher-presentation-contract.js (legacy classification), .github/workflows/electron-release-candidate.yml (two file triggers), scripts/wp09-g1-launcher-audit/module-mapping.mjs and source-contract.test.mjs, scripts/mis-g7-reporting/r6-retirement.test.mjs, scripts/wp10-g2-safeguards/ei-approved-delta.mjs, scripts/mis-c1/mis-harness.mjs and EI access regression tests. Update active assertions/references selectively; preserve historical evidence and migrations. Forecast Console and js/production-planning-workbench.js retain shared dimension reads. public/sw.js checked: no explicit legacy path, no global cache change justified; stale installed cache test required. package.json version 6.6.1 packages shared files; installed versions unknown (C). No release claimed.
Source search via GitHub index (snapshot ae5853ca, not exhaustive tree scan); direct main reads of redirect, registry, launcher, SW, package and EI JS. Current EI JS exports Products/Territory via ei_sales_territory exportAll, History via ei_sales_history p_export, Exceptions via ei_sales_exceptions p_export. Historical R3 parity matrix superseded in part; current EI explicit net package basis, physical quantity parity still unresolved. Accepted six R8 views protected. Original legacy source and full export/filter parity still require comparison.
Open PRs #572 MRP, #573 inventory recovery, #554 PEC, #517 ETL provenance and #485 historical MIS workflow remain untouched.

## Next gates
Complete full local tracked-tree and historical client inspection, dynamic/external references, client inventory and access impact, exact rollback evidence and functional parity. No claim of exhaustive audit. Owner decision resolves legacy user access loss, not permission to drop shared or unverified contracts. Gate B isolated Claude client package, independent review/pins, role tests, stale cache and Electron packaging, hosted EI/C1 WP10 PEC, merge/PWA acceptance. Gate C separately approved exact fresh fingerprint manifest: explicit functions then leaf views DROP RESTRICT, no CASCADE, no historical migration deletion. Freshness held until evidence resolves; shared views retained. Capture registry/permission rollback privately. Gate D post-removal live catalogue, reconciled EI, Forecast/Production Planning/Industries, refresh and installed-client verification. No production changes made.
