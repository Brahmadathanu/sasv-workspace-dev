# 31 — SASV inventory and C2 readiness execution receipt

Continues [receipt 30](30_PRODUCTION_RECONCILIATION_EXECUTION_RECEIPT.md) at `b81ad7b`. Supabase official project metadata confirmed `sasv-workspace`, project ref `qhmoqtxpeasamtlxaoak`, region ap-south-1, and PostgreSQL 17.4. The follow-up database work was read-only. The denied transfer was not retried. The workbook inputs, local join and item-level outputs stayed in the secured workspace. No further workbook-derived transfer is required for this exercise.

## Book reconciliation

The live database supplied opening identifiers, coverage and canonical stock aggregates. A local comparison bound each row by the Stock Summary SHA-256 and row number, required exact opening quantity agreement, and compared positive inward, outward magnitude and calculated closing separately. An item with a mapped or exact-name stock exception is held. Each row also has independent direction and closing match flags. The statuses below are mutually exclusive.

| Company and export cutoff | Opening records | Book parity | Item stock hold | Quantity mismatch without hold | Cutoff pending |
| --- | ---: | ---: | ---: | ---: | ---: |
| SASV 2024-2025, 31 Mar 2025 | 1,406 | 828 | 570 | 8 | 0 |
| SASV 2025-2026, 31 Mar 2026 | 1,383 | 629 | 507 | 247 | 0 |
| SASV 2026-2027, 8 Dec 2026 | 1,434 | 0 | 0 | 0 | 1,434 |
| Total item-period records | **4,223** | **1,457** | **1,077** | **255** | **1,434** |

| Same-cutoff record cohort | Inward matches | Outward matches | Closing matches |
| --- | ---: | ---: | ---: |
| SASV 2024-2025 | 843 | 1,397 | 842 |
| SASV 2025-2026 | 791 | 1,111 | 635 |

Directional counts can include held rows when the available amounts agree. **BOOK_PARITY** requires agreement on all three measures, complete extraction dates, a supported opening and no associated known stock-line hold. It is evidence of a historical company-wide **book balance**. No godown allocation, physical count or current stock is inferred. The 1,434 pending records were not compared across unequal dates. The [read-only export](prepared/SASV_BOOK_STOCK_RECONCILIATION.sql) accepts the documented opening-input SQL and a fixed fiscal company label only. Run [the comparator](../../tools/tally-agent-canonical/scripts/reconcile_book_stock.py) locally with the original Stock Summary and exported canonical JSON. The optional item detail output stays local.

C2 activation should accept an item/period only with the same-cutoff book evidence, matching canonical unit, an explicit company/scope identity, and a qualified rate for the requested MOS window. Historical passes are usable as historical book evidence independently of Fire Wood. They do not warrant current MOS. Unavailable or withheld MOS retains neutral priority. The current cutoff and full production-equivalent C2 integration remain open. Approval C2 is not ready for publication.

## Milestone 07 and monitoring

Milestone 07 requires disposition of all analytically relevant mapping, classification and UOM exceptions. The live 12-month projection still has **142 classification-held items and one UOM-held item**. Classification holds affect 78 items at three months and 94 at six months. The Sandal Kg/L issue remains item-specific. The Fire Wood Journal source and historical stock semantics remain unresolved. Keep milestone 07 open and formal progress at **10/14**. Zero integrity alerts do not imply these item-specific holds are resolved.

Live coverage remained 365/365 in each historic FY and 251/251 through 7 December in FY 2026–27, with no failed dates or pending movement jobs. The 8 December scheduled extraction was unavailable in the observed snapshot. Scheduled probe, retrospective, hourly recovery and projection activity were confirmed. The recent seven-day job-history slice showed seven legacy preflights, three successful probes, two successful daily refreshes and one failed recent-probe gate, two successful retrospective slots, 12 successful recoveries and 139 successful projection jobs. The reporting systems remain in operation. Full operational acceptance remains open.

The previous controlled census used the verified worker and a distinct digest. It did not expose the raw Voucher Register or account legs. The [ASUS-PN41 operator exercise](prepared/ASUS_PN41_JOURNAL_AND_WRITER_EXERCISE.md) gives a bounded, read-only original-file search, a fresh validated fallback, the 19-voucher inventory/container and accounting inspection, and an installed legacy writer trace. This is the remaining Journal correction and retirement dependency. No stock correction has been inferred.

## Planner and repository verification

The disposable PostgreSQL **17.5** run used production-catalog exports of the actual internal MRP PR creator, internal manual-delta writer and JIT MRP planner from verified PostgreSQL **17.4**. All four isolated paths passed their plan and writer assertions with those dependencies and synthetic business rows. This verifies server-major compatibility and the exercised write guards. It does not execute production writers or establish full production-data parity for every planning route. The live catalog also confirms the old public single-line CCF writer is retired. The isolated CCF exercise is not authority to reopen it, and any published path must preserve the current governed S4 generation/reconciliation policy.

The three PR #583 migration versions are present in the live registry as single statements. The stored payload SHA-256 is byte-for-byte equal to each repository file. The protected-path review pins exactly those files and the PR #583 branch. The guard still rejects altered files, other branches and working-tree exceptions. The new focused CI workflow runs only on disposable fixtures and source-controlled tests. No confidential workbook, extract, or item detail is committed.

No production planner switch, C2 publication or legacy retirement was performed. Reconciliation of the scheduled 8 December cutoff, residual movement classifications, raw Journal extraction and accounting evidence, and production-equivalent integration acceptance remain outstanding. Publication and retirement require separate explicit approval.
