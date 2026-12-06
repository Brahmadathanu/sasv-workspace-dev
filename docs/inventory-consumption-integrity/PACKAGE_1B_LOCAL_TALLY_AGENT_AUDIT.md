# SASV Package 1B — Local Tally Agent Architecture & Consumption Integrity Audit

- **Date of audit:** 2026-12-05 (read-only)
- **Scope:** `\\ASUS-PN41\tally-agent` (runtime paths in logs show `C:\tally-agent`; `agent.py`/README reference `D:\tally-agent`), Supabase `qhmoqtxpeasamtlxaoak`
- **Agent version:** `AGENT_VER = "v5.13"` (`scripts/agent.py:72`)
- **Method:** file reads on the share; `grep` of `logs/agent.log` (228 MB, spans 2026-04-27 → 2026-12-05); read-only `SELECT`s on Supabase; read-only lxml tabulation of locally retained voucher-register XML. No extraction, ingestion, enqueue/retry/cancel, scheduler, Tally or Supabase change was made. `.env` was **not** opened. No credentials appear in this report.

---

## 1. Executive summary

1. **`PARSE_CONSUMABLES_MONTHLY` is implemented and registered** (`agent.py:52, 1170-1176`; parser `scripts/parse_item_monthly_consumption.py`). The legacy mechanism was not removed — it was **orphaned**: nothing schedules `enqueue_consumables_monthly_jobs` (no active `pg_cron` entry references it; the only active crons are `preflight_and_enqueue_daily_light/heavy` and the monthly forecast job), and zero `PARSE_CONSUMABLES_MONTHLY` lines exist in the 7-month agent log.
2. **The legacy workflow is now structurally incompatible with the modern fetch framework.** `tally_fetch_generic.py` has `ALWAYS_CHUNK = True` (L52): every FETCH_XML is split into 31-day windows and stored as `<base>_<FROM>_<TO>.xml.gz`. The monthly parser asks for `<base>.xml` and, on miss, `download_legacy_or_chunk` selects **only one chunk — the latest one covering `fy_start_date`** (`storage_utils.py:159-231, 236-271`), i.e. the first 31-day window. Remaining months are then **zero-filled** (`parse_item_monthly_consumption.py:112-120`). Run today, it would write a 12-row FY with at most April–early-May real and the rest `0`. This must not be restored as-is.
3. **The “outgoing” quantity is not consumption.** The legacy parser reads `DSPSTKOUT/DSPOUTQTY` from Tally’s `ITEMMONTHLYSUMMARY` — total outward movement of the item (consumption issues, sales, transfers out, wastage, returns, journals). Zero-filled unobserved months and rows inserted before the month existed (all 264 Oct-25→Mar-26 rows inserted 2025-09-10) are indistinguishable from true zero in the table. The table has no `is_observed`/`as_of` marker.
4. **The authoritative fuel consumption evidence exists in Tally as its own voucher type, and the active RM/PM ETL discards it.** Retained voucher-register XML shows a dedicated voucher type **`Firewood - Issue`** (8 vouchers on 2026-04-01, Fire Wood 5,600 Kg + Varali lines, narrations “firewood used for boiler/drier/siddha”). `stream_rm_pm_issues` accepts only `VCHSTATUSVOUCHERTYPE ∈ {"RM - Issue","PM - Issue"}` (`parse_rm_pm_issues.py:242-243`); `tally_rm_pm_issues_snapshot` has **0** Fire Wood/Varali lines (46,385 rows, types `RM`,`PM` only). The same daily Voucher Register XML already contains the evidence, so **no new Tally report is needed to capture fuel issues** — a parser/contract extension is.
5. **FY 2025-26 Fire Wood failure (job `4034cdec…`) is a Tally-side `LINEERROR` on the very first chunk (`20250401..20250501`), 3 POSTs × 5 job attempts = 15 identical rejections.** The validator’s `detail` string is generic, so the actual Tally message is not logged anywhere (defect D-04). Most likely cause (unverified, needs Tally evidence): company `SASV 2025-2026` not loaded/selectable for `SVCURRENTCOMPANY`, or item/report variable rejected for that company. Last successful FY25-26-company voucher fetch in log: 2026-07-20.
6. **FY 2026-27 Fire Wood fetch (job `bd451ab4…`) succeeded** and produced 9 chunk objects (197–489 bytes gz each). **No parse job exists/was chained**: `_enqueue_parse_after_fetch` (`agent.py:861-921`) only chains RM stock and godown/FG stock fetches. Content of the 9 chunks could **not** be tabulated — see §7 (needs storage credentials I did not use).
7. **Recommendation:** do **not** restore the legacy monthly contract. Extend the *modern, governed voucher-register ETL* (already daily, chunk-free, same-run-provenance gated, zero-row-guarded) to extract all stock-item inventory lines by voucher type into a voucher-line-level fact, and derive monthly consumption server-side by an explicit voucher-type → movement-class map. Keep stock snapshots only for reconciliation (opening + inward − outward = closing). Details §10.

---

## 2. Active ETL architecture

```mermaid
flowchart LR
  subgraph Supabase
    CRON[pg_cron\npreflight_and_enqueue_daily_light/heavy\n02:00 / 00:00 / 02:30]
    JOBS[(etl_jobs)]
    RAW[(Storage tally-raw)]
    T1[(tally_rm_pm_issues_snapshot)]
    T2[(tally_fuel_stock_snapshot)]
    T3[(tally_consumables_stock_snapshot)]
    T4[(tally_rm_inward_qty_snapshot)]
    T5[(tally_purchases_vreg_snapshot)]
    T6[(tally_consumables_monthly_snapshot\nSTALE)]
    V[v_item_consumption_consumables_monthly\nSnE / procurement]
  end
  subgraph "Tally PC (ASUS-PN41, long-lived python -m scripts.agent)"
    AG[agent.py main loop\nfetch_job -> preflights -> dispatch]
    GUARD[fetch_xml_guard -> fetch_xml_worker\nsubprocess, 1800 s]
    GEN[tally_fetch_generic\nALWAYS_CHUNK 31-day windows\n+ tally_source_validate]
    VREGL[fetch_vreg_local\nwork/vreg-in/*.xml]
    TALLY[(Tally :9011 XML)]
  end
  CRON --> JOBS
  JOBS --> AG
  AG --> GUARD --> GEN --> TALLY
  GEN -->|"<base>_FROM_TO.xml.gz"| RAW
  AG -->|_enqueue_parse_after_fetch\nonly RM stock + godown| JOBS
  RAW --> AG
  AG -->|PARSE_RM_INWARD| T4
  AG -->|PARSE_FUEL_STOCK| T2
  AG -->|PARSE_CONSUMABLES_STOCK| T3
  AG --> VREGL --> TALLY
  VREGL -->|UPSERT_RM_PM_ISSUES\nRM-Issue/PM-Issue only| T1
  VREGL -->|UPSERT_VREG_PURCHASES| T5
  JOBS -. "PARSE_CONSUMABLES_MONTHLY\n(no scheduler, no chaining)" .-> T6
  T6 --> V
```

Runtime control loop (`agent.py:975-1220`): poll `etl_jobs` (queued, `not_before` ≤ now, ordered priority/created_at/id; single in-progress FETCH_XML enforced — `fetch_job`, L149-188) → preflights (VREG same-run provenance L394-441; FETCH template presence L479-489; parser↔fetch prerequisite L520-555; FG finalize L583-697) → conditional claim (`_inc_attempts`, L193-217) → dispatch → `_handle_success/_handle_failure` (MAX_RETRIES=5, BACKOFF 10 min, L73-74, 764-783). Stale in-progress recovery via RPC `requeue_stale_in_progress_jobs` (L814-829). Forecast jobs shell out to `C:\sasv-forecast` (L21-27, 925-973).

**Scheduler:** `agent_runner.bat` (`C:\tally-agent`, `%PYTHON%` under a user profile, log rotation at ~2 MB, appends `agent_task.log`); `restart_agent_once.bat` kills/relaunches via `wmic`. README says Task Scheduler runs `-m scripts.agent` with start-in `D:\tally-agent`. **Windows Task Scheduler / process state is not readable through the share — not verified.**

---

## 3. Local source file inventory (and activity classification)

Activity evidence = imported/dispatched in `agent.py` **and** observed in `logs/agent.log` (2026-04-27 →).

| Path | Role | Status |
|---|---|---|
| `scripts/agent.py` (46 KB) | dispatcher + handler registry | **ACTIVE** |
| `scripts/common.py` | Supabase client, `log()`, env (`TALLY_URL`, `RAW_BUCKET`) | ACTIVE |
| `scripts/fetch_xml_guard.py`, `fetch_xml_worker.py` | subprocess FETCH_XML, hard timeout 1800 s | ACTIVE (modified 2026-10-27) |
| `scripts/tally_fetch_generic.py` | template resolve, token inject, chunking, gzip upload | ACTIVE |
| `scripts/tally_source_validate.py` | response validation (outage fingerprint, LINEERROR, profiles) | ACTIVE |
| `scripts/storage_utils.py` | `download_legacy_or_chunk`, chunk discovery | ACTIVE |
| `scripts/parse_rm_pm_issues.py` | `UPSERT_RM_PM_ISSUES` | **ACTIVE** (13,254 done jobs since 2026-02-25) |
| `scripts/vreg_purchases_job.py` | `UPSERT_VREG_PURCHASES` | ACTIVE |
| `scripts/vreg_sales_job.py`, `vreg_sales_parse.py`, `vreg_common.py` | sales (governed RPC `ingest_vreg_sales`) | ACTIVE (out of scope) |
| `scripts/fetch_vreg_local.py` | `FETCH_VREG_LOCAL` → `work/vreg-in/` | ACTIVE |
| `scripts/parse_rm_stock_snapshot.py`, `parse_rm_inward_snapshot.py` | RM closing stock / inward | ACTIVE (667 chained batches) |
| `scripts/parse_fuel_stock_snapshot.py`, `parse_consumables_stock_snapshot.py`, `parse_plm_stock_snapshot.py` | closing-stock snapshots | ACTIVE (844 done jobs each; last 2026-12-05) |
| `scripts/parse_stock.py`, `parse_fg_transfer_snapshot.py` | FG godown stock / FG transfers | ACTIVE (out of scope) |
| `scripts/parse_purchase_orders.py`, `parse_group_outstanding.py`, `parse_expenses_snapshot.py`, `parse_monthly_group_summary.py` | finance/PO snapshots | ACTIVE, not inventory-movement |
| **`scripts/parse_item_monthly_consumption.py`** | `PARSE_CONSUMABLES_MONTHLY` | **REGISTERED BUT DORMANT** (0 log hits) |
| `scripts/check_gz_csvs.py` | ad-hoc checker | utility, not imported |
| `scripts/tests/*`, `tests/test_vreg_hardening.py` | pytest suites (2026-07/08) | TEST |
| `config/requests/*.xml` (21) | Tally request templates | see §5; `item_monthly_summary_request.xml` dormant until 2026-12-05 |
| `_archieve/*` (8, Aug 2025) | `agent_min.py`, daybook loaders, storage cleanup, heartbeat | **ARCHIVED**, not importable from `scripts` |
| `supa-clean/`, `bin/supabase.exe`, `cleanup-raw.mjs`, `package*.json`, `node_modules/` | Storage cleanup edge function scaffold (Sep 2025) | LEGACY/unused by agent (cleanup crons 10/11 are **inactive**) |
| `work/diagnostics/*` (Oct 2025) | one-off Murivenna sales diagnostics | OBSOLETE |
| `work/vreg-in/` | retained voucher-register XML (8 files) | working artefacts (cleanup rule below) |
| `work/vreg-pack`, `work/rm-pm-out` | CSV.GZ packs (older ones from Mar/Apr 2026) | working artefacts |
| `.venv`, `.pytest_cache`, `python` (0-byte file) | env/artefacts | n/a |
| `logs/agent.log` (228 MB), `agent_task.log` (8.4 MB), `agent_task-+.log` | logs, **no rotation of `agent.log`** (rotation applies only to `agent_task.log`) | ACTIVE |

---

## 4. Job → handler → source → destination matrix

| DB job type | Handler (`agent.py`) | Template / source | Tally report & selection | Quantity field & meaning | Destination | Write mode / key | Validation |
|---|---|---|---|---|---|---|---|
| `FETCH_XML` rm_stock_and_rate | L1079-1089 → `run_xml_fetch_guarded` | `rm_stock_and_rate_request.xml` (mod. 2026-04-25) | `Stock Summary`, group `RAW MATERIALS`, item-wise, `DSPSHOWINWARDS=Yes`, `OUTWARDS=No`, closing=Yes | in/closing per godown | Storage `raw/<date>/rm_stock_and_rate_<F>_<T>.xml.gz` | upsert object | profile `stock_dsp` |
| `PARSE_RM_STOCK_SNAPSHOT`, `PARSE_RM_RMS_STOCK_SNAPSHOT` | L1104-1108 | chained (L871-898) | — | Σ `DSPSTKCL/DSPCLQTY` for target godown (Ready-to-Use / RMS) | `tally_rm_stock_snapshot*` | DELETE by `as_of_date` + INSERT | prerequisite gate only |
| `PARSE_RM_INWARD_SNAPSHOT` | L1110-1111 | same XML | — | Σ `DSPSTKIN/DSPINQTY` (**period inward**; outward intentionally disabled) | `tally_rm_inward_qty_snapshot` (69,053 rows; 2025-04-06→2026-12-04) | DELETE by date + INSERT | none |
| `FETCH_XML` fuel / consumables / plm | same | `fuel_items_…`, `consumables_…`, `plm_…_request.xml` (Aug 2025) | `Stock Summary`, group `FUEL` / `CONSUMABLES`; `ISITEMWISE=Yes`, `ITEMDETAILS`; **no `DSPSHOWOUTWARDS` set** | closing qty/rate | `raw/<date>/…` | upsert object | `stock_dsp` |
| `PARSE_FUEL_STOCK_SNAPSHOT` | L1116 | file `parse_fuel_stock_snapshot.py:29,55,73` | — | Σ `DSPCLQTY` godown-agnostic (first numeric token, **UOM dropped**) | `tally_fuel_stock_snapshot` (6 items) | DELETE by date + INSERT | none |
| `PARSE_CONSUMABLES_STOCK_SNAPSHOT` | L1119 | `parse_consumables_stock_snapshot.py:26-91` | — | Σ `DSPCLQTY`, last positive `DSPCLRATE` | `tally_consumables_stock_snapshot` (64 items today) | DELETE by date + INSERT (non-atomic) | none |
| `UPSERT_RM_PM_ISSUES` | L1178 | local Voucher Register XML (`work/vreg-in`), else storage, else Tally | Voucher Register, per day | `ACTUALQTY` else `BILLEDQTY`, left of `=` (primary unit), UOM = trailing token; **sign discarded** (`_split_primary_qty`, L199-217) | `tally_rm_pm_issues_snapshot` (46,385 rows; 2025-04-01→2026-12-04; 504 days) + pack `raw/<date>/rm_pm_issues_<date>.csv.gz` | DELETE by `voucher_date` + INSERT; refuses 0-row replace of existing (L383-392) | `voucher_register` profile + zero-row guard |
| `UPSERT_VREG_PURCHASES` | L1166 | same VREG XML | voucher type regex `Credit Purchase|Purchase|Purchase Return|Debit Note` (`vreg_purchases_job.py:35`) | signed ACT/BILLED qty (IN=+, OUT=−), amount | `tally_purchases_vreg_snapshot` (+`purchase_fact_id`) | upsert without delete | VREG profile |
| `FETCH_VREG_LOCAL` | L1091-1099 | `fetch_vreg_local.py` | Voucher Register, one day | whole day, all voucher types | `work/vreg-in/<company_key>/voucher_register_<date>.xml` | atomic write | validated; hash+size recorded |
| `UPSERT_VREG_SALES` | L1163 | same | sales vouchers | abs magnitudes + governed RPC | sales facts | RPC | strict (out of scope) |
| `FETCH_XML` item_monthly | L1079-1089 | `item_monthly_summary_request.xml` (2025-09-03) | `ITEMMONTHLYSUMMARY`, `STOCKITEMNAME={{ITEM}}`, FROM/TO | `DSPSTKIN/DSPINQTY`, `DSPSTKOUT/DSPOUTQTY` per `DSPPERIOD` month | `raw/<FY>/consumables/<Item>_<F>_<T>.xml.gz` | upsert object | **profile `generic_export`** (no zero-row/structure check: `resolve_report_profile` L118-161 has no entry) |
| `PARSE_CONSUMABLES_MONTHLY` | L1170-1176 | `parse_item_monthly_consumption.py` | — | see §6 | `tally_consumables_monthly_snapshot` (528 rows) | DELETE (FY+item) then INSERT, 12 rows, zeros filled | none; **dormant** |
| `FETCH_XML` purchase_orders, godown summaries, daily_stock_transfer IK/OK, finance groups | — | various | — | pending PO qty; FG godown closing; FG transfers | various snapshots | — | profiles |

Refresh frequency (from log): rm_stock, fuel, consumables, plm, PO, godown summaries and finance groups all re-fetched daily (last 2026-12-05 02:38–03:47 UTC; ~720–760 runs since 2026-04-27); `daily_stock_transfer_*` ~24.5 k chunk-runs (backfills); `item_monthly_summary` **6 runs, all on 2026-12-05**.

---

## 5. Extraction coverage matrix

| Movement class | Captured today? | By what | Gap / risk |
|---|---|---|---|
| RM/PM production issues | **Yes** (voucher level, 504 days) | `UPSERT_RM_PM_ISSUES` (`RM - Issue`, `PM - Issue`) | Sign dropped; UOM stored raw; DELETE+INSERT per day (non-atomic) |
| **Fuel issues (`Firewood - Issue`)** | **No** | — | Voucher type present in Tally and in retained XML; filtered out by parser. Also `Varali` lines inside it |
| Other indirect/consumable issues | **Unknown / probably No** | — | No voucher-type census exists server-side; only 8 retained days available. Needs census (§7) |
| Fuel/consumable purchases (inward) | Partly | `UPSERT_VREG_PURCHASES` (Purchase/Credit Purchase/Return/Debit Note) and RM inward snapshot (RM only) | `tally_rm_inward_qty_snapshot` is **RM group only**; Receipt Note vouchers (e.g. `Receipt Note : Tvm/Kkd`) are not purchase types → excluded from purchases |
| Purchase returns | Yes (signed) | purchases job | Debit Note regex also catches non-purchase debit notes |
| Internal transfers / godown moves | FG only | `daily_stock_transfer_*`, `PARSE_FG_TRANSFER_*`; RM/consumable `Stock Journal : RMS`, `Stock Transfer` types not extracted for RM | RMS↔Ready-to-Use journals (e.g. “Excess stock” +5,587 Kg Fire Wood on 2026-04-01) would be both inward and outward in `ITEMMONTHLYSUMMARY` |
| Stock adjustments | Not directly | — | `Stock Journal : RMS` “Excess stock”, `Wastage`, `Damage Breakage` exist as voucher types; not extracted for RM/consumables |
| Sales/other outward | Sales yes (FG) | sales job | RM resale/sample not covered |
| WIP / Production Note | Not (as inventory lines) | — | `WIP` and `Production Note` carry Wip-item lines; overlap risk with RM issue (see below) |
| FY opening balance change | **Not captured** | — | Stock snapshots start 2025-04-06; no opening-balance table; FY rollover re-bases closing |
| Closing stock (all three groups) | Yes, daily | snapshots | Only closing — consumption derivable only as opening+in−closing, and **UOM dropped / godown summed** |

**Overlap / double-counting hazards**
- `Firewood - Issue` vouchers (`entry_mode = Use for Stock Journal`) share structure with RM/PM issues; adding them to the same table without `voucher_type` column would mix classes. Note `tally_rm_pm_issues_snapshot` has **no `voucher_type` column** (only `issue_type ∈ {RM,PM}`, `entry_mode`).
- `ITEMMONTHLYSUMMARY` “out” already includes everything above; adding it to RM/PM issues double counts.
- Dual UOM strings (`5587.000 Kg. = 5587000 Gm.`): the legacy parser’s `_num_only` takes the **first** numeric token (Kg, correct by luck); `_split_primary_qty` does so explicitly. Fuel/consumable snapshot parsers also take first token and drop UOM.
- Unsupported: any item group other than `RAW MATERIALS`, `FUEL`, `CONSUMABLES`, `PLM` has no stock snapshot template.

---

## 6. Monthly consumables — specific findings (C)

| Question | Finding | Evidence |
|---|---|---|
| Implemented? | Yes | `parse_item_monthly_consumption.py:79-144` |
| Registered? | Yes | `agent.py:52`, `99` (source_key prerequisite), `1170-1176` |
| Template compatible with framework? | **Partially.** Tokens `COMPANY/FROM/TO/ITEM` are injected (`inject_tokens` L117-128; `TO`→`TODAY` normalised L22-33, template uses `{{TO}}` which is **replaced by the literal `TO` token** only because `inject_tokens` loops over all tokens — works). Fetch succeeds (FY26-27). But chunking (L52, 234-296) turns one FY request into N month-ish windows, and validation profile is `generic_export` | log 2026-12-05 14:56:42-14:57:25 |
| Parser handles chunked artefacts? | **No.** Exact key `…/Fire_Wood.xml` never exists; `.gz` variant never exists; fallback picks the **single** chunk covering `fy_start_date` (`_pick_latest_covering_chunk`, `storage_utils.py:224-227`) | storage listing: 9 objects `Fire_Wood_<F>_<T>.xml.gz` only |
| Intentionally deprecated or inadvertently discontinued? | **Inadvertent drift, no deprecation marker.** Code, template, DB function (`enqueue_consumables_monthly_jobs(p_date, p_company)`) and view `v_item_consumption_consumables_monthly` all remain; no cron; no log trace in 7 months; chunking introduced after the Sept-2025 one-shot load (single run 2025-09-10 07:52–08:07 UTC created all 528 rows). `etl_jobs` retains **no** `PARSE_CONSUMABLES_MONTHLY` rows (oldest job 2026-02-25) | SQL |
| Replacement of equivalent/superior evidence? | **Partially superior but incomplete.** Voucher-register ETL (daily, governed) already holds voucher-level RM/PM issues and purchases; it lacks `Firewood - Issue` and other fuel/consumable types. Stock snapshots give closing balance only | §4/§5 |
| Unobserved months as zero? | **Yes, by design** (`parse_item_monthly_consumption.py:117-120`: “treat missing as 0”). 12 rows always written; future months (Oct-25→Mar-26 at load time) became zeros. Table: 528 rows, 50 with out>0, 19 with in>0 | SQL: all rows inserted 2025-09-10 |
| Is “out” consumption? | **No — total outward.** Source = `DSPSTKOUT/DSPOUTQTY` of `ITEMMONTHLYSUMMARY` (all voucher types). Consumers (`v_item_consumption_consumables_monthly`) relabel it `consumable_out_qty` and set `rm_pm_issue_qty = 0` | view definition; parser L72-74 |
| Fire Wood legacy data | Fire Wood legacy row set: Apr–Sep 2025 positive out, Σout 223,775, Σin 113,800 (units not stored — table has **no UOM column**), Oct–Mar zero | SQL |

Fire Wood quirk confirming non-consumption semantics: on 2026-04-01 the 8 consumption vouchers total **5,600 Kg**, while the same day carries a **+5,587 Kg “Excess stock”** `Stock Journal : RMS` inward — a monthly “in/out” summary mixes the two.

---

## 7. Fire Wood recovery diagnostics (D)

### 7.1 Job parameters (server)
| | Historical FY | Current FY |
|---|---|---|
| Job id | `4034cdec-c61c-488e-9eb8-9ecf0eec6039` | `bd451ab4-81ea-4e21-be86-7cb33fcb04ee` |
| Type | `FETCH_XML` | `FETCH_XML` |
| Tokens | `COMPANY=SASV 2025-2026, ITEM=Fire Wood, FROM=20250401, TO=20260331` | `COMPANY=SASV 2026-2027, ITEM=Fire Wood, FROM=20260401, TO=20261205` |
| save_key | `raw/2025-04-01/consumables/Fire_Wood.xml` | `raw/2026-04-01/consumables/Fire_Wood.xml` |
| Created | 2026-12-05 14:55:50 UTC (both) | |
| Result | `error`, attempts 5, finished 15:42:10 | `done`, attempts 1, `fetch_status=SUCCESS`, `validation_status=ACCEPTED` |
| Note | `request_path` stored as `D:\\tally-agent\\config\\requests\\item_monthly_summary_request.xml` (resolved via basename fallback to the actual template root, `_resolve_template_path` L81-114) | |

Observation: the current-year job was enqueued with `TO = 20261205` (today), not the FY end `20270331` that `enqueue_consumables_monthly_jobs` would use ⇒ **both jobs were hand-enqueued, not produced by the legacy function.** No `PARSE_CONSUMABLES_MONTHLY` was enqueued with either.

### 7.2 Historical failure — sanitized log excerpt (`logs/agent.log`, lines 1688295-1688354)
```
14:57:28  CLAIM_BEGIN job=4034cdec… type=FETCH_XML attempts=0->1
14:57:28  FETCH_XML worker starting key=raw/2025-04-01/consumables/Fire_Wood.xml hard_timeout_s=1800
14:57:30  FETCH_XML CHUNKED using template: …\config\requests\item_monthly_summary_request.xml
14:57:31  Tally POST attempt 1/3 source invalid: TALLY_SOURCE_ERROR_RESPONSE [TALLY_LINEERROR]: Tally response contains non-empty LINEERROR
14:57:51  … attempt 2/3 … same
14:58:11  … attempt 3/3 … same
14:58:11  Agent error: FETCH_XML_WORKER_FAILED: key=…Fire_Wood.xml; rc=1
14:58:11  Job … failed (attempt 1/5); requeued for 15:08:11
   … identical pattern at 15:08, 15:19, 15:30, 15:41 …
15:42:10  Job … permanently failed after 5 attempts: FETCH_XML_WORKER_FAILED … rc=1
```
Mechanics: the worker subprocess raised `TallySourceValidationError` (`rc=1` from `fetch_xml_worker.py:18-20`); the first chunk `20250401..20250501` never uploaded (no `Uploaded chunk 2025040…` consumables line exists). `LINEERROR` is a Tally-side error element; `tally_source_validate.py` (non-empty LINEERROR ⇒ `SOURCE_ERROR_RESPONSE`, retryable) **does not include the LINEERROR text in `detail`** and the worker traceback shows only that generic message ⇒ the real reason is not recoverable from any log. **Root cause class: deterministic Tally request rejection treated as retryable** (waste 15 POSTs; 5 attempts).
Related history: `LINEERROR` also occurred 2026-08-15 (12), 08-25 (182), 09-30 (108), 10-03 (4), e.g. on `godownSummary_KKD_request.xml` — i.e. a recurring Tally error class for specific report/company/godown combos.
Hypotheses, ranked (cannot be settled read-only): (a) company `SASV 2025-2026` not loaded in the Tally instance (latest `FETCH_VREG_LOCAL company='SASV 2025-2026'` was 2026-07-20; FY25-26 backfills stopped 2026-07-20); (b) item/stat-variable rejected for that company; (c) report-level error for pre-FY-close period. Evidence needed: raw Tally response body (1-off manual POST by operator) or Tally’s `tallyerrors.log`.

### 7.3 Current-year success — log excerpt (lines 1688276-1688294)
9 chunks uploaded in 47 s: `20260401..20260501`, `0502..0601`, `0602..0702`, `0703..0802`, `0803..0902`, `0903..1003`, `1004..1103`, `1104..1204`, `1205..1205` → `tally-raw/raw/2026-04-01/consumables/Fire_Wood_<F>_<T>.xml.gz` (489, 449, 433, 389, 358, 328, 295, 248, 197 bytes gz; `storage.objects`). Windows are 31-day rolling, **not calendar-month aligned**, so a per-chunk `ITEMMONTHLYSUMMARY` reports month rows partially (e.g. a window `20260502..20260601` splits May and June). The shrinking size suggests each response contains only the months overlapping its window; **this was not confirmed against content.**

### 7.4 XML content tabulation — **not possible (limitation)**
The artefacts exist only in Supabase Storage (not retained under `work/`). Reading them requires a Storage credential. The service-role key lives in the agent’s `.env`; I deliberately did not open or use it (governance: no credential handling). **Evidence required:** either a signed download of the 9 `.xml.gz` objects or an operator export. Planned tabulation: per `DSPPERIOD` → `DSPINQTY`, `DSPOUTQTY`, UOM, reporting window, plus `DSPCLQTY`.

### 7.5 Independent alternative evidence (retained Voucher Register XML, 2026-04-01, read-only lxml pass)
`work/vreg-in/SASV_2026-2027/voucher_register_2026-04-01.xml` (6.9 MB, 1 date). Fire Wood lines:

| Voucher type | No. | Qty (primary Kg) | `ISDEEMEDPOSITIVE` | Godown | Amount | Narration (abridged) |
|---|---|---|---|---|---|---|
| Stock Journal : RMS | 1 | 5,587.000 | Yes (inward) | Warehouse No.2 (Ready to Use) | −29,052.40 | “Excess stock” |
| Firewood - Issue | 1 | 750 | No (outward) | same | 3,900.00 | boiler 500 / drier 250 |
| Firewood - Issue | 2 | 750 | No | same | 3,900.00 | boiler 500 / drier 250 |
| Firewood - Issue | 3 | 700 (+ Varali 105) | No | same | 3,640.00 (+1,946.70) | boiler 500 / drier 200 |
| Firewood - Issue | 4 | 700 (+ Varali 65) | No | same | 3,640.00 (+1,205.10) | boiler 500 / drier 200 |
| Firewood - Issue | 5 | 500 | No | same | 2,600.00 | boiler 500 / drier 0 |
| Firewood - Issue | 6 | 700 | No | same | 3,640.00 | boiler 500 / drier 200 |
| Firewood - Issue | 7 | 700 | No | same | 3,640.00 | boiler 500 / drier 200 |
| Firewood - Issue | 8 | 800 | No | same | 4,160.00 | boiler 600 / drier 200 |

Outward Fire Wood on 2026-04-01 = **5,600 Kg** (8 vouchers; all `VCHENTRYMODE = Use for Stock Journal`, not cancelled/optional); inward adjustment +5,587 Kg. Unit string pattern `N Kg. = N×1000 Gm.` (two UOMs in one field). No Fire Wood lines in the other 7 retained days (05-01, 06-01, 06-05, 08-06, 08-07, two empty 234-byte files). Retained days are a sampling accident (cleanup rule `maybe_cleanup_vreg_xml_after_success`, `agent.py:700-762`), not a coverage sample.

Other voucher types seen with inventory lines in the 8 retained files (counts): Sales variants ≈ 250, Sales Order variants ≈ 140, `RM - Issue` 80, `Credit Purchase` 58, `WIP` 28, `PM - Issue` 23, `Production Note` 21, `Receipt Note` (15), `Stock Transfer` (≈23), `Firewood - Issue` 8, `Purchase` 7, `Stock Journal : Prdn` 7, `Wastage` 6, `Stock Journal : RMS` 6, `Sales Return` 2, `Damage  Breakage Medicines` 1, `Sample Issue : Tvm` 1.

---

## 8. Root-cause analysis

**RCA-1 — Monthly consumables stalled after 2025-09-10.** One-time load (528 rows, 2025-09-10) was never put on a schedule: `enqueue_consumables_monthly_jobs` has no caller (no cron; `cron.job` inspected), no trigger found in the agent chain (`_enqueue_parse_after_fetch` ignores `consumables/`). Subsequent architecture changes (governed VREG, FETCH hardening, `ALWAYS_CHUNK`) made the contract unreproducible even if scheduled.

**RCA-2 — Zeros for Oct-25→Mar-26.** Parser zero-fills unobserved months (L117-120) and the function enqueues with `TO = FY end` (future), so months not yet occurred were stored as `0` with `inserted_at` before the month. No observed/unobserved flag.

**RCA-3 — Fuel issues missing from consumption evidence.** Tally models fuel issue as voucher type `Firewood - Issue`; the only voucher-level consumption ETL is hard-filtered to `RM - Issue`/`PM - Issue`. The monthly table was the only fuel “consumption” signal and is stale + non-consumption.

**RCA-4 — FY25-26 Fire Wood fetch failure.** Tally `LINEERROR` for FY2025-26 company request; deterministic but classified retryable; error text discarded. Root condition (company availability) unverified.

**RCA-5 — FY26-27 fetch not ingested.** No chained parser; parser incompatible with chunk output; jobs were hand-enqueued without `PARSE_CONSUMABLES_MONTHLY`.

---

## 9. Defects (severity)

| ID | Sev | Defect | Location |
|---|---|---|---|
| D-01 | **High** | `PARSE_CONSUMABLES_MONTHLY` cannot read chunked artefacts: loads only the first covering chunk and zero-fills the rest ⇒ silent under-statement | `storage_utils.py:159-271`, `parse_item_monthly_consumption.py:96-120` |
| D-02 | **High** | `Firewood - Issue` (and any non-RM/PM issue voucher type) excluded from voucher-level ETL; fuel consumption has no authoritative table | `parse_rm_pm_issues.py:242-243` |
| D-03 | **High** | No scheduler/trigger for monthly consumables; consumers (`v_item_consumption_consumables_monthly`, SnE, procurement rates) depend on a frozen table with zero “future” months | DB `enqueue_consumables_monthly_jobs`; `cron.job` |
| D-04 | Med | LINEERROR text not logged/stored; deterministic Tally errors retried 15× | `tally_source_validate.py` (LINEERROR branch, ~L311-314 / 365-372), `tally_fetch_generic.py:206-231` |
| D-05 | Med | Monthly table has no UOM, no `is_observed`, no source window; “out” semantics = all outward | table columns; parser L121-131 |
| D-06 | Med | `item_monthly` template routed to `generic_export` validation (no empty/structure check); `consumables_stock`/`fuel` validated but outward not requested | `tally_source_validate.py:118-161` |
| D-07 | Med | Stock snapshots drop UOM, sum across godowns, first-numeric-token parsing; DELETE+INSERT non-atomic (gap if failure between) | `parse_fuel_stock_snapshot.py:55,73`, `parse_consumables_stock_snapshot.py:55-89` |
| D-08 | Med | `tally_rm_pm_issues_snapshot` drops sign and has no `voucher_type`/GUID/line id; dedupe is “delete day, insert” — no stable voucher-line key | `parse_rm_pm_issues.py:199-217, 392-421` |
| D-09 | Low | Path hygiene: `PROJECT_ROOT`/`WORK_IN`/cleanup hard-code `D:\tally-agent`, runtime is `C:\tally-agent`; `request_path` in jobs is `D:\…` (works only by basename fallback) | `agent.py:11, 753`; `parse_rm_pm_issues.py:43-44` |
| D-10 | Low | `agent.log` 228 MB, no rotation (only `agent_task.log`) | `agent_runner.bat` |
| D-11 | Low | `etl_jobs` older than 2026-02-25 not retained ⇒ historical monthly runs unprovable | SQL |
| D-12 | Info | Retained local XML coverage is accidental (8 days); not an audit source | `work/vreg-in` |

---

## 10. Existing reusable infrastructure & permanent architecture recommendation

**Reusable:** daily `FETCH_VREG_LOCAL` → validated whole-day Voucher Register XML (all voucher types, hash+size, atomic write); same-run provenance gate (`evaluate_vreg_upsert_eligibility`); zero-row guard; `UPSERT_*` pattern with local pack + storage pack; `inv_stock_item_alias`/class maps and `v_rm_pm_issues_clean` (alias, batch, UOM split); stock snapshots for reconciliation; `tally_purchases_vreg_snapshot` (+`purchase_fact_id`) as precedent for voucher-line facts.

| Option | Verdict | Reason |
|---|---|---|
| 1. Reuse an authoritative source as-is | **Insufficient** | RM/PM issues authoritative for RM/PM only; fuel/indirect not present |
| 2. Extend the modern ETL | **Recommended** | Evidence already inside the daily VREG XML; no extra Tally load; governed |
| 3. Restore legacy monthly contract | **Reject** | Total-outward semantics, zero-fill, chunk-incompatible, per-item Tally load (44-64 POST series), no voucher traceability |
| 4. New consolidated movement contract | **Only as the shape of option 2** | A single voucher-line fact (`stock_movement_line`) is justified because RM/PM issue, purchases, fuel issue, transfers, wastage are all the same Tally structure; do **not** also keep a parallel monthly extractor |

**Proposed contract (design only):**
- Source: daily Voucher Register (existing). New parser `UPSERT_STOCK_MOVEMENT_LINES` (or generalise `parse_rm_pm_issues`) emitting per inventory line: `voucher_guid`, `voucher_date`, `voucher_number`, `voucher_type`, `entry_mode`, `stock_item_name`, `godown`, `direction` (from `ISDEEMEDPOSITIVE` / IN-OUT tags), `qty_primary`, `uom_primary`, `qty_alt_text`, `amount`, `is_cancelled`, `is_optional`, narration, `source_hash`, `parser_version`.
- Key: `(voucher_guid, line_index)`; idempotent replace per `(voucher_date, company)` inside one transaction via RPC (like `ingest_vreg_sales`).
- Server: `voucher_type_movement_class` map (consumption_production, consumption_fuel, consumption_indirect, transfer_internal, adjustment, wastage, sales, purchase, purchase_return, sample) with explicit include/exclude flags for consumption; monthly view derived with observed-day coverage (no zero fill for unobserved days).
- Reconciliation: `opening + inward − outward = closing` against daily snapshots per item/FY, flagging unexplained deltas (catches missing voucher types such as the one found here).
- Backfill: FY25-26 requires the Tally company to be loaded; day-by-day `FETCH_VREG_LOCAL` for `SASV 2025-2026` (the March–July 2026 FY25-26 pulls proved the path works).

### Required changes
- **Server:** movement-line table + constraints + RPC; voucher-type→class map; consumption view; mark `tally_consumables_monthly_snapshot` deprecated (add `is_observed`, or freeze with a banner) and repoint `v_item_consumption_consumables_monthly`; coverage/reconciliation views; optionally enqueue daily VREG processing as today.
- **Local agent:** new/extended handler and registration; carry LINEERROR text into `detail`; classify LINEERROR as non-retryable (or cap retries); validation profile for `ITEMMONTHLYSUMMARY` if ever reused; UOM-aware parsing (keep `=` alt-qty text); fix `D:\` vs `C:\` hard-coding; log rotation.
- **Client (SnE / procurement):** stop reading `consumable_out_qty` as consumption; read the derived consumption view; show coverage/“not observed” instead of 0; surface UOM.

---

## 11. Remaining uncertainties & evidence required

1. **Actual LINEERROR text for FY25-26** — operator one-off request or Tally error log; confirm whether `SASV 2025-2026` is loaded.
2. **Fire Wood FY26-27 chunk content** (§7.4) — needs storage download; confirm whether per-chunk response is month-aligned and what `DSPOUTQTY/INQTY` contain.
3. **Voucher-type census** for full FY25-26/26-27 for items in groups FUEL / CONSUMABLES / RAW MATERIALS / PLM (only 8 days retained locally) — SQL cannot give this because voucher XML isn’t stored server-side; options: re-read VREG for sample days, or Tally Day Book export.
4. **Windows runtime:** Task Scheduler definition, running process, Python interpreter used (`agent_runner.bat` shows a user-profile Python; README another) — not readable via share.
5. **Whether other items’ issues** (e.g., Varali, other indirect materials) have their own voucher types — only Fire Wood/Varali observed.
6. **Alias/class mapping of fuel items** (`inv_class_group.id = 40 → 'fuel'` in the view) — confirm completeness against the 6 fuel and 64 consumable items.
7. Governance constraints respected: share was read-only, `.env` unopened, no jobs touched, no commits/pushes.
