# R8 Sales Performance server receipt and deployment runbook

## Production deployment receipt — 30 November 2026; closure 1 December 2026

Owner explicitly authorized targeted deployment. All three exact reviewed SQL migrations applied successfully and independently verified in the production ledger: 20261130160802 sales_vreg_company_replay, 20261130160810 ei_sales_territory, 20261130160821 ei_sales_phase4. Original ingestion entries 20261130105645 and 20261130110146 were not replayed. Repository filenames and regression references aligned at d11de05f946d51c08a4f321e5cd4bfd107040142; hosted PostgreSQL CI run 46458630881 (#61) passed. Recovery definitions and ACLs saved at 73b768ffc8db035538b3ec8636c93de1e3b52ac1 in recovery/SALES_PHASE4_PRE_DEPLOY_20261130.sql.

Live bounded management-connection Territory smoke, 25 November: 348 eligible parents, signed INR 640245.62, absolute INR 649298.20, actual 7519, billed 6898; all four residuals zero. Signed partitions: CLASSIFIED 211425.46, CLASSIFICATION_MISSING 268218.75, KYC_INCOMPLETE 159984.05, IDENTITY_UNMAPPED 617.36. Parent attribution 100%; absolute mapped 99.90%, classified 33.15%. Catalogue confirms anon cannot execute reporting endpoints and authenticated cannot execute ingestion or select raw customer JSON. No parallel RPC overloads observed.

Production permission inventory: five module users with both Sales and Finance; nineteen without module/Sales/Finance; no Sales-only or Finance-only assignments. Do not change staff permissions for testing. Genuine browser/PostgREST signed-in smoke and production request latency remain release gates, to be performed in the consolidated client assignment with owner-authorized existing sign-in. Isolated PG17.4 role tests and concurrent-load gate passed; do not represent them as live browser acceptance. Server migration merge can proceed; no PWA/Electron release or Sales Viewer retirement authorized by this receipt. No paid staging, historical ETL mutation, Tally extraction or cron changes. Pre-existing access-governance replay ID mismatch remains outside scope.


## Delivery and live reconciliation

The source branch adds Territory and completes Phase 4 S-1/S-3/S-4/S-6/S-7. It uses the installed KYC lifecycle, canonical aliases and effective current classification. No customer sales fact, Territory mapping table, new index, parser change, Tally action, cron change, backfill mutation, release or production schema write is part of this delivery.

| Migration | Status and action |
|---|---|
| 20261130105645 | Already registered in production. Repository copy recovered from the ledger. Adds nullable customer_breakdown and the historical shape constraint (NOT VALID). |
| 20261130110146 | Already registered in production. Repository copy recovered from the ledger. Installs ingest_vreg_sales and restricts raw column and execution privileges. |
| 20261130142900 | Pending. Restores the observed vreg_company_for_date prerequisite when missing on baseline replay. Production already has this function, with no matching creation statement found in migration history. |
| 20261130143000 | Pending. Public invoker and guarded private definer for ei_sales_territory. |
| 20261130143100 | Pending. Extends ei_sales_mtd_product_page, ei_sales_history and ei_sales_exceptions with trailing defaults, and adds ei_sales_mtd_product_export. No overloads. |

PostgreSQL 17.4 production was checked read-only on 30 November 2026. For 25 November, the 355 raw rows and 552 customer entries each totalled ₹658,366.13 signed, ₹667,418.71 absolute, 8,127 actual and 7,486 billed packages. There were 50 source ledger keys. The full raw partition had 548 mapped entries across 49 canonical identities and 236 active and valid KYC entries. In the eligible scope, 348 parent rows had ₹640,245.62 signed, 7,519 actual and 6,898 billed packages. Seven raw rows totalling ₹18,120.51 were outside the eligible product scope. The eligible attribution partitions were 225 classified entries at ₹211,425.46, 306 mapped but incomplete or invalid at ₹428,202.80, and four unmapped at ₹617.36. The one-day fixture had no differing godowns among classified entries. Synthetic tests cover that distinction.

Live catalogue checks confirmed that authenticated and anonymous roles cannot read the raw customer column, authenticated can read aggregate ID, and ingest execution is service-role only among these API roles. No database dependency was registered on the old three page RPC signatures. Searches found no browser-side direct reads of the snapshot and no live direct wildcard reference matching the checked SQL function pattern. The fixture confirms authenticated wildcard SELECT is rejected and named aggregate projections work. This check cannot certify external ad hoc consumers.

The established voucher-date snapshot index and alias primary key cover the date and identity joins. SQL applies bounded dates and canonical product scope before JSON expansion. The authenticated latency gate and overlapping ingest results are recorded below. Missing historical data is represented with an explicit attribution remainder.

## Before applying

1. Approve the draft and obtain separate deployment authorization. Use a clean checkout of the reviewed commit. Link the Supabase CLI to qhmoqtxpeasamtlxaoak using the established project access workflow.
2. Confirm PostgreSQL version, raw-column privileges and the original two ingestion ledger entries. Inspect existing definitions and the exact pending migration list with `supabase migration list --linked` and `supabase db push --linked --dry-run`. Production access governance is registered as **20261129144458** while its repository replay file is **20261129104045**. This pre-existing mismatch is outside this delivery's ingestion repair. If it prevents a clean dry-run, use the team's approved targeted migration workflow after reviewing the mismatch. Never include all pending historical SQL or repair access governance history speculatively.
3. Review the local acceptance and its limits below. Save the three legacy RPC definitions and grants with the backup commands below.
4. If the linked dry run lists only 20261130142900, 20261130143000 and 20261130143100, the authorized command is `supabase db push --linked`. For the targeted workflow, use Supabase's Apply Migration tool with project_id qhmoqtxpeasamtlxaoak, the exact SQL file body as query, and these names in order: sales_vreg_company_replay, ei_sales_territory, ei_sales_phase4. Verify each ledger entry and stop on the first failure. If the runner assigns IDs dynamically, capture the assigned IDs and align the three new repository filenames before merge. The two historical ingestion migrations retain their original IDs and are skipped. Verify ledger entries, PostgREST schema reload, and smoke tests with a real signed-in Sales-only caller before enabling the new client.
5. Compare the live 25 November eligible scope and zero residual across all four measures. Use a custom one-day Territory window as the bounded smoke. Confirm no customer names, raw arrays or Finance data in responses and check authorized and unauthorized responses. Record timestamp, commit, actual registry IDs, and measured latency in the deployment receipt.

## Rollback and recovery

Before deployment, using the approved read/write connection supplied out of band, save the precise server definitions of these RPCs and their ACLs. This query is read-only.

```sh
psql "$SASV_APPROVED_DB_URL" -X -q -A -t -v ON_ERROR_STOP=1 > sales-phase4-pre.sql <<'SQL'
SET search_path=pg_catalog;
WITH snapshot AS (
 SELECT p.* FROM pg_proc p WHERE p.oid in (
 'public.ei_sales_history(date,integer,text,integer,integer,bigint,integer,boolean,text,text,integer,integer,integer,integer,integer,integer)'::regprocedure,
 'public.ei_sales_exceptions(date,integer,integer,text,integer,integer,integer,integer,integer,integer)'::regprocedure,
 'public.ei_sales_mtd_product_page(text,integer,integer)'::regprocedure)
)
SELECT pg_get_functiondef(p.oid)||E';\n'
 || format('ALTER FUNCTION %s OWNER TO %I;',p.oid::regprocedure,pg_get_userbyid(p.proowner))||E'\n'
 || format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role;',p.oid::regprocedure)||E'\n'
 || coalesce((SELECT string_agg(format('GRANT %s ON FUNCTION %s TO %s%s;',
       a.privilege_type,p.oid::regprocedure,
       CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END,
       CASE WHEN a.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END), E'\n')
     FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a), '')
FROM snapshot p ORDER BY p.proname;
SQL
```

The file contains the prior definitions, owners and execute grants. Rehearse recovery on the staging checkpoint. If a deployment fails inside a migration, inspect which transactions were registered and recover only applied changes. If Phase 4 needs rollback, submit a new governed migration that drops the four changed/new public signatures with RESTRICT, restores the captured definitions, owners and grants, and reloads the PostgREST schema. The three extended signatures and the export signature are recorded at the end of 20261130143100. If Territory must be removed, drop the public wrapper, then the matching app_private function with RESTRICT. The baseline helper, ingestion functions and customer breakdown data stay in service. Roll back the client to the accepted six-view baseline before removing any RPC used by a released client. Verify the legacy Products, History and Exceptions calls and the original ingestion privileges after recovery.

## Local PostgreSQL validation

The default CI run covers inherited reporting and permissions plus the Sales fixture. To run the deterministic volume probe as well, use `EI_SALES_BENCHMARK=1 PG_BIN=/usr/lib/postgresql/17/bin node --test supabase/tests/mis_g7/ei_r8_sales_performance_pg.test.mjs`. The volume fixture contains 241,230 added sales parents across two calendar years and expands two customers per attributed parent. It reports EXPLAIN ANALYZE execution time, shared-hit blocks and temporary writes. These are local compatibility and load observations. The new RPCs have not run on the live catalogue.

| Bounded request | PostgreSQL 17.4 execution | Temp blocks written |
|---|---:|---:|
| One day | 50 ms | 24 |
| MTD with comparison periods | 536 ms | 515 |
| Three months with comparisons | 1.74 s | 13,422 |
| Rolling 12 with comparisons | 5.64 s | 58,429 |
| Rolling 12 filtered SKU export | 4.96 s | 52,049 |

Canonical alias and KYC resolution is materialized once per query. Overlapping comparison ranges share date scans. The function uses a 16 MB per-node work memory setting and disables JIT in its query scope. Annual queries still spill temporary data. Production authenticated and authenticator are configured for an eight-second statement deadline. The initial timings above are unloaded reference measurements.

### Authenticated performance acceptance

Tested server commit `313bf8a743ae14f94bdb671bb9ef9d7ce3280c98` on 30 November 2026. Restored PostgreSQL 17.4 locally and reused the repository harness and 241,230-parent benchmark fixture. The database enforced `statement_timeout = '8s'` in the authenticated session. Each request included comparison periods and overlapped one serial `service_role` worker committing 330-row replacements of 30 December 2025 through `ingest_vreg_sales`. Timings are local request wall time through psql, including connection and response transfer.

| Territory request, anchored 31 December 2025 | Seconds, three runs | Ingest commits completed during each request |
|---|---:|---:|
| MTD | 0.755, 0.544, 0.542 | 16, 12, 13 |
| three-month | 2.176, 1.794, 1.643 | 44, 40, 40 |
| rolling-12 | 6.123, 6.021, 5.669 | 116, 116, 110 |
| filtered export | 6.301, 6.393, 5.649 | 112, 110, 112 |

All 12 requests completed before the deadline. The slowest took 6.393 s, leaving 1.607 s of headroom in this fixture. All comparison periods reconciled across the four measures. Rolling SKU export filtered by assigned godown returned all 331 matching groups across comparison periods despite paging parameters. The largest local JSON response was 386,044 bytes.

Sales-only could call all six tested variants (Products, History, Exceptions, Territory report, Territory export and Products export). Finance-only and denied callers received the legacy empty Products page and SQLSTATE `42501` for the other five variants. The local permission fixture exercised the deployed lens logic with synthetic authenticated policy inputs. After targeted rollback, Products, History and Exceptions returned data using their original argument lists. After redeployment, those same calls preserved the legacy response fields and values. Hosted CI run #58 passed the rollback/redeployment regression.

**Recommendation — GO for the targeted server deployment** after the owner authorization and migration preflight above. The synthetic timings establish local acceptance under the 8-second deadline. Production latency and payload size will depend on live data and load.

S-9 canonical geography lookups are returned on request by Territory. The classification basis is fixed to current KYC. The repository has no authoritative historical classification contract for the sale-time part of S-10. Optional cross-tab S-2 and anomaly flag S-8 remain outside this implementation.

## Client handoff

Use the exact contracts and consolidated Claude prompt in SALES_PERFORMANCE_SERVER_CONTRACT_20261130.md after server acceptance.
