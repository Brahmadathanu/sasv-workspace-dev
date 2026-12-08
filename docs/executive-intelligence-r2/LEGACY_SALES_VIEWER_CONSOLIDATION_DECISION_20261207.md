# Owner-directed architectural consolidation — 7 December 2026 IST
Supersedes the Industries-retention recommendation in LEGACY_SALES_VIEWER_DEPENDENCY_ELIMINATION_20261207.md. Owner directs complete retirement of fragmented Industries reporting pipeline, including dedicated stored history, rather than maintaining it via another sales source. Resolve all Sales Viewer dependencies individually, then remove all active legacy remnants in database and client. Preserve historical migrations and shared canonical business data. Temporary recoverable backup for safe execution only; no permanent parallel archive pipeline. No production changes made in this checkpoint.

## Exact Industries candidate manifest (public schema)
Drop views in this order, RESTRICT, with live md5(pg_get_viewdef(oid,true)):
1. v_industries_monthly_submission b8198e0d43cc693af3aeefa309a08787
2. v_industries_monthly_product_group eebe7e78476a57304525ceed161e90c5
3. v_industries_monthly_product 8ba2e9982fd85523a3a90aef49b08695
4. v_industries_monthly_sku_valued 3ea772c86b5eca34ac1ba1572acf8985
5. v_industries_sku_canonical_rate f63f42270b281cdd8ab8f9e6665b0927
Then DROP TABLE RESTRICT in order:
- industries_installed_capacity_product_group_map: 102 rows, 32768 bytes
- industries_installed_capacity: 33 rows, 98304 bytes
- industries_sku_rate_fallback: 51 rows, 65536 bytes
- industries_monthly_sku_basis: 23482 rows, 7929856 bytes
Total 23668 rows, 8126464 bytes (7.75 MiB) including table indexes; six dedicated indexes and one named sequence separately identified. Verify owned dependencies. Catalogue noninternal dependent rules confined to listed views; no inbound external FKs identified. Outbound FKs to products, product_skus, product_groups and within capacity mapping. Stored function body search industries_ returned none. No explicit Industries cron or indexed current application reader found in previous audit; external/manual consumers not excluded. No pg_policies matching named Industries tables or text found. Prior reporting requirement explicitly superseded by owner retirement decision; any externally imposed retention obligation must be checked before destruction.
Before execution: capture exact schema, ACL, owners, constraints, sequence state and data in recoverable restricted backup; verify restoration, check non-view dependencies, triggers, publications, dynamic/external references and fingerprints/counts. Exact destructive migration separately approved under controlling handover; no CASCADE, no historical migration deletion. No active archive table proposed. Preserve v_sku_to_base_multiplier, costing exceptions and snapshots, transfer evidence, canonical production/sales data, product and geography masters.

## Ordered engineering packages
1. Industries retirement above; previous conversion replacement no longer needed.
2. Forecast server: replace region and godown joins in v_forecast_exceptions and get_publish_lines(bigint,integer,integer) with canonical regions/godowns. Correct join fanout; verify rpc_forecast_exceptions and count_forecast_exceptions_summary, counts, quantities, stable paging, labels and role checks. Coordinate #572; preserve jobs 16/21.
3. Client: replace 9 Forecast Console and 3 Production Planning Workbench dimension reads, preserving semantics and roles; Claude Local isolated package, independent review and protected pins, hosted gates, PWA and Electron.
4. Retire legacy application route/script, registry/nav/aliases, 24 legacy permission rows (8 each module:sales-data-viewer, module:sales-viewer, role:sales-viewer), no automatic EI grants, preserve all unrelated access. Verify old installed clients.
5. Final SDV decommission: all 11 views and 2 RPCs target after zero surviving consumers, resolve freshness runtime hold, remove legacy-only access predicates and targets from shared source gates without widening permissions. Preserve shared helpers, monthly sales and job17, EI, KYC, Finance, Costing, ETL, inventory and PEC. No new parallel views or versions. Explicit DROP RESTRICT, fresh fingerprints and rollback, post-deploy regression and acceptance.

Target 22 primary objects (9 Industries + 13 SDV), 24 explicit legacy permission assignments and 12 direct client geography references eliminated. This is a target, not achieved state. Gate A open: backup/restore evidence, external/client inventory, full tracked source search, exact authorization and dependency preflight pending. Owner decision on business scope recorded; do not treat as blanket approval of unverified destructive SQL. No production DDL/DML, grants, cron or client changes performed.
