# Fill Planner — allocation correction and ERP workflow redesign

**Date:** 2026-12-15 (IST)  
**Status (16 December 2026):** Server live (PR #620). Client released to production (PR #624, merge `be227962`); owner browser acceptance approved on 16 December 2026. Electron: no separate release; Fill Planner joins the next coordinated Electron release. See [production release](PRODUCTION_RELEASE_20261215.md), [client package and release readiness](CLIENT_PACKAGE_20261215.md).
**Owner:** Dr. Brahmadathan U.  
**Repository:** Brahmadathanu/sasv-workspace-dev  
**Live Supabase:** qhmoqtxpeasamtlxaoak  
**Baseline main inspected:** 1dc1119f021bdf84104471f4be14fe1699856532  
**Continuation project:** SASV WORKSPACE ROUTINE  
**Delivery:** server first (ChatGPT + Codex), then one comprehensive local Claude client package, owner local acceptance, push/CI/merge, production PWA acceptance, Electron release. No functional changes or production mutations were made in the investigation.

## 1. Purpose and owner requirements

Correct the server allocation method generally, not by special-casing Sahacharadi Thailam. A stock-out or low-cover SKU in one region must not be hidden by surplus in another SKU or region. Preserve sensible slow-mover safeguards. Modernise the shared Fill Planner screen as a coherent ERP workflow, with human-readable, copyable calculation workings, page-level calculation masking/blurring, urgent orders, deliberately excluded pack sizes (e.g. unavailable packaging), and a single consolidated result inclusive of urgent and ordinary allocations. Excluded automatic allocation must be reassigned to other eligible pack sizes where justified, not silently lost. The owner will verify and refine the client locally before push. Do not implement client in piecemeal packages.

IK = Inside Kerala (HO_IK + KKD); OK = Outside Kerala (HO_OK). Price-labelled finished goods cannot be assumed interchangeable between these regions. Treat SKU x region as the planning unit, not godown x SKU unless a separate future requirement is approved. Do not alter the approved production plan, pricing workflow, inventory records, BOMs or MRP policies as collateral changes. Price revision and material shortages motivated operator controls; do not automatically infer exclusions from stale material flags or price approvals.

## 2. Verified live evidence (read-only)

Function: public.calc_fill_plan(bigint, numeric, boolean, boolean), named parameters p_product_id, p_bulk_base_qty, p_allow_overshoot default false, p_debug default false. Returns sku_id, region_code, units_to_fill, used_base_qty, mos, curr_mos, gap_mos, fu_units_pm, su_units, um_base, benefit_per_base. Source is public.v_fill_inputs. The function uses session temporary tables; direct calls produced results without permanent writes.

Sahacharadi Thailam product_id 247, snapshot 15 December 2026:
| SKU | Pack | IK stock / monthly forecast | OK stock / monthly forecast | base kg per pack |
|---|---|---:|---:|---:|
| 295 | 100 mL | 1021 / 99 | 175 / 24 | 0.091 |
| 296 | 200 mL | 2268 / 154 | 816 / 63 | 0.182 |
| 297 | 450 mL | 0 / 57 | 0 / 21 | 0.4095 |
| 299 | 5000 mL | 0 / 4 | 0 / 2 | 4.55 |

Direct RPC baselines, debug=true, allow_overshoot=false:
| bulk kg | 100 mL IK / OK | 200 mL IK / OK | 450 mL IK / OK | 5000 mL IK / OK | used kg | common target MOS |
|---:|---:|---:|---:|---:|---:|---:|
| 240 | 17 / 0 | 930 / 380 | 0 / 0 | 0 / 0 | 239.967 | 8.2792737064 |
| 480 | 10 / 4 | 1880 / 750 | 0 / 0 | 0 / 0 | 479.934 | 10.4625209228 |

200 mL post-fill MOS reaches IK 20.766 / OK 18.984 (240 kg) and IK 26.935 / OK 24.857 (480 kg), with all four out-of-stock SKU-region combinations still at zero. Demand is positive and input rows exist: this is NOT missing SKU or demand data. One month of 450 mL demand = 78 packs = 31.941 kg; one month of 5 L demand = 6 packs = 27.3 kg; total 59.241 kg, before any urgent orders. These are illustrative demand quantities, not an approved final allocation or a PM clearance.

Reproduce:
```sql
select * from public.v_fill_inputs where product_id=247 order by sku_id,region_code,godown_code;
select * from public.calc_fill_plan(247,240,false,true);
select * from public.calc_fill_plan(247,480,false,true);
```
Pin these inputs into deterministic fixtures so future stock changes do not invalidate the baseline. Capture live function definition/hash and baseline result again before implementation.

## 3. Root causes and related audit findings

- Common target MOS uses stock and demand in product base UOM, but the region_gap_mos multiplier uses unweighted pack counts across different pack sizes. At 240 kg both aggregate region gaps are zero; at 480 kg IK gap remains zero. This suppresses positive individual SKU gaps in Phase A. At 480 kg the preferred-region gate can suppress OK allocations while the blocked IK row has a gap.
- Phase A score also favours throughput and small base quantities. It is not inherently wrong to weight demand, but no such score should erase real stock-out need. Review full-chunk allocation, not just score formula.
- Phase B drains bulk by regional effective forecast share and throughput without a stock/MOS need test; B2 favours smallest pack; Phase C force-consumes remainder ignoring SKU caps. This explains consumption into 200 mL while zero-stock packs remain zero. Audit cap rounding, region exhaustion, and whether overshoot option actually has meaningful effect.
- Existing demand protection: fu_eff = max(spike-guarded forecast, avg12 * 0.8); guard multiplier 6 when avg12 >= 0.20. Rare cap when nz12 <= 2, max 3 MOS; large pack/low throughput cap when avg12 <= 1 and um >= 2, max 2.5 MOS. Preserve intent, audit discrete rounding and caps across all phases. Existing regional nz12 is sometimes 20–24 because depot counts are apparently summed (observed 100 mL IK 24); inspect view lineage and correct or document distinct-month semantics before relying on rare-mover classification. 5 L OK forecast 2 with avg12=0 and nz12=0: positive forecast exists, so don't silently treat as ineligible; distinguish genuine forecast signal vs policy eligibility.
- Input view includes region rows plus godown rows; current function prefers region totals and falls back to depots. Preserve no-double-counting. Audit demand-zero with stock, negative stock, missing/invalid conversions, inactive/sample SKU filtering and source freshness. Do not silently change canonical forecasts or stock semantics.
- Direct live pg_proc text search found one explicit SQL function consumer: public.plm_requirement_for_fill_plan(bigint,numeric), which aggregates calc_fill_plan units by SKU and multiplies by v_sku_plm_requirement_unit. Audit transitively all SQL functions/views, scheduled MRP jobs, rebuilds, repository clients and generated snapshots; text search is not an exhaustive dependency proof. Also inspect mrp_plm_fill_plan_rebuild_range_fast and its actual call chain. A new allocation changes PM requirements; quantify before any production rollout, not a blind rebuild.

## 4. Current repository/client implementation (inspected main)

- public/shared/fill-planner.html: SKU Metrics and Urgent Orders drawers; Calculate button; result title "Fill Plan for Remaining Bulk (after urgent orders)" (around L149); copyable Calculation Workings details.
- public/shared/js/fill-planner.js: 1644 lines at baseline. Calculate handler around L789–965: client deducts urgent quantities one at a time using product_skus lookup and pack_size * product.conversion_to_base; must reconcile against canonical net_per_unit_base (do not assume different or equal without testing). No region included in the shown urgent deduction loop. Urgent-only bulk=0 early return (around L872–876) prevents final plan. Normal and debug RPC calls separately (around L892 and L938–951), exposing inconsistent snapshots and duplicate work; current workings text describes old drain/force-fill rules. Button disabled only after urgent lookups; no full-page mask. Clipboard summary explicitly separates urgent orders and remaining-bulk plan (around L203–208); urgent rows may be absent from server result; later label lookup attempts to recover them. Check full render/export logic and stale state.
- public/shared/css/sasv-fill-planner.css: module-specific styles, scoped to body.sasv-fill-planner; preserve shared module shell and existing gutter conventions. Existing route public/shared/fill-planner.html, module:fill-planner, shared Electron/PWA.
- Discover actual tests, npm scripts, service worker/version pins, Electron packaging and Netlify deployment rules from current repo, not assumed filenames. Respect concurrent work and existing design system.

## 5. Server work package (ChatGPT + Codex) — first

### S0 — discovery and contract freeze
Re-read live definitions, dependent SQL, privileges, schema, current git main and recent PRs. Audit existing fill inputs, MRP/PLM calculations, rounding, units, historical sales, sample handling, region mapping and current performance. Inventory downstream callers and snapshot refresh jobs. Capture representative existing outputs across single/multi-SKU, both regions, very small packs, tablets/capsules, slow movers and negative stock cases. Determine actual client urgent order semantics: orders represent committed demand, not necessarily stock destined to cover existing forecast; avoid double-counting. Confirm how overshoot was intended. Record decisions, evidence and any unresolved policy choices before implementation. Do not assume approval of new maximum cover or release policy.

### S1 — design and implement a versioned authoritative allocation engine
Implement one canonical allocation core behind the existing calc_fill_plan contract; no v2 RPC or parallel production algorithm. Any additional request interface or legacy adapter must delegate to that same core. Preserve legacy four-argument signature, return shape and caller permissions until migration compatibility established. Prefer an explicit canonical request/response contract and deterministic diagnostics in a single server call. Do not put optimization logic back into client. Retain base UOM precision and exact whole packs. Validate active commercial SKU, product ownership, valid region, finite positive bulk, nonnegative integer order counts, duplicate entries, conversion and exclusion rules; safe limits, predictable tie-breaks, errors. No permanent writes from calculate.

Algorithm acceptance principles:
1. Model independent SKU-region demand and current stock (IK aggregated HO_IK+KKD; OK separate); normalize all bulk arithmetic in base UOM; calculate MOS per row, not pooled unlike pack counts.
2. Explicit urgent allocations first, using same canonical per-pack conversion, including urgent-only outcome. Decide region/commitment treatment explicitly; if urgent orders are committed demand, do not falsely treat as free stock covering the same forecast. Clearly disclose assumptions in diagnostics. No negative remainder; invalid conflicts rejected with understandable error. 
3. Explicit exclusions: exclude pack size/SKU across both regions by default; consider region-specific scope only if justified and UI supports it, don't silently introduce complexity. Excluded rows remain visible with reasons; no auto units. Urgent/excluded collision must be explicitly rejected or resolved by operator, never silently fill excluded SKU. Exclusions are per calculation, not persistent master changes. Reallocate released bulk to eligible unmet demand under same rules.
4. Prioritise eligible zero-stock/critical SKU-region combinations with real demand, subject to whole-pack feasibility, demand safeguards and urgent orders. No region gap or preferred-region rule may suppress a genuine shortage. Define fair constrained allocation across rows (e.g. shortage-first coverage bands then capped MOS equalisation; throughput can be a secondary ranking/tie-break, not a hard starvation gate). Validate policy for tiny bulk and high-cost packs.
5. Continue balancing marginal benefit/coverage across eligible rows after immediate shortage, with documented common target or explicit coverage bounds. Preserve historical smoothing, spike protection and slow-mover/large-pack caps or document approved changes. Do not use stock in one region to cover another. Cap handling consistent across phases and integer rounding.
6. Separate rational stock allocation from bulk consumption. If all eligible demand/caps satisfied, explicit residual bulk and reason; never force overstock just to exhaust bulk or bypass exclusions/caps. If operational policy requires all bulk packed or optional overshoot, present as explicit opt-in policy, with clear guard and separate approval; no unannounced change to default. Verify exact meaning of existing overshoot switch. Never exceed available bulk by default.
7. Return all eligible and excluded rows, including zero allocation, with region, pack metadata, stock, raw/effective demand, historical inputs, pre/post MOS, urgent units, auto units, total units, base quantities, target/cap and exclusion/zero allocation reason. Include product-level totals, bulk input/urgent/auto/used/residual, status, policy/version and warnings; null MOS for no demand. Diagnostics from same calculation, not final -1e9 score misleadingly shown as reason. No false stock readiness claims; PM constraints are operator exclusions unless independently integrated and approved. 
8. For PLM/MRP consumers: determine how retained residual affects material planning; compare outputs and document whether legacy wrapper delegates new engine by default and when; do not introduce mismatch between new client and downstream production calculations. Avoid unreviewed historical snapshot rebuild. Plan separate controlled activation if required.

### S2 — tests and impact review
Use isolated fixtures / shadow implementation and transaction-safe read-only probes. At minimum:
- Sahacharadi 240/480: all eligible positive-demand 450 mL and 5 L region rows receive rational positive allocation (unless documented applicable cap or explicit exclusion), no gratuitous packing of overstocked 100/200 mL; compare before/after MOS and residual. Do not hardcode 59.241 kg or exact final quantities; it is a one-month illustration.
- Same case with 100 mL excluded, with 450 mL excluded, with 5 L excluded; excluded zero auto and released allocation goes to eligible need; all excluded returns clear residual/urgent-only status.
- Urgent-only exactly consumes bulk, urgent+automatic, urgent quantity exceeds bulk, negative/fractional/invalid urgent, duplicate urgent, urgent/exclusion conflict, per-region commitment, zero/negative bulk, insufficient bulk for smallest eligible pack.
- Single SKU, cross-region shortages, both regions stock-out, high stock in one pack vs shortage another, zero demand, rare/large pack cap, historical forecast spike, stock negative, missing inputs, region+godown deduplication, inactive/sample exclusions, conversion precision, deterministic order, reproducibility and cap enforcement.
- Invariants: sum(total units*base per pack) = used; used + residual = input (within documented decimal tolerance); integers, no negatives, no excluded auto allocation; no default overshoot; urgent totals counted once, no allocation into no-demand rows absent urgent; higher bulk does not worsen unmet stock-outs merely due to scoring; no misleading MOS. Measure representative p50/p95 runtime and timeouts; guard loops for tiny unit sizes.
- Cohort audit across active multi-SKU products and representative bulk sizes; quantify stock-outs left, coverage distribution, excess stock created, residual reasons and impact to PM requirement totals, with old/new comparisons. Audit downstream compatibility including legacy RPC output and grants.
- Test authenticated permission paths and RLS/grants; avoid SECURITY DEFINER changes without need; schema migration/rollback, pinned version, regression suite, and explicit evidence. No destructive production experimentation.

### S3 — server delivery gate
Create server branch/PR with reviewed migration, tests, contract, before/after evidence, rollback and consumer impact assessment. ChatGPT orchestrates; Codex implements/verifies in repository where appropriate. Use normal repo CI and Supabase deployment process. Owner/server acceptance gate before client package. Deploy the canonical correction with compatible adapters when authorised; verify production RPC with read-only probes and preserve legacy client operation. Record migration ID, commit, CI, deployed definition/hash, actual payload samples, exact parameters/defaults, errors, and readiness for Claude. Do not merge or publish merely because this plan exists.

## 6. Single comprehensive Claude client package (after server contract accepted)

Claude operates locally on the development PC, from latest accepted server/main or agreed integration branch; no unsolicited push, merge, release, unrelated cleanup or server changes. Read this document and the actual server handover; use server truth for all calculations. Owner runs npm start and verifies locally; iterate locally in same package.

### C1 — ERP interaction/design
Redesign the existing module using the shared SASV ERP module visual language, scoped CSS, responsive desktop/tablet/phone, preserve permission, navigation, PWA and Electron route. Compact product selector, clear bulk base UOM, useful stock/MOS context by SKU x IK/OK, input settings, urgent and exclusion controls, obvious Calculate action. Modern, restrained hierarchy, accessible keyboard focus, efficient row density, no generic dashboard clutter. Product change resets incompatible urgent/exclusions/result. Keep stock metrics and existing MRP/price information where relevant; no cross-region stock aggregation misleadingly presented as usable. Show selection count, reason optional for exclusions, include restore/unexclude, clear all, conflict indicator. Existing urgent order facility remains; region/commitment inputs follow accepted server contract.

### C2 — calculation lifecycle and masking
On valid Calculate (including Enter), display a page-level translucent mask/blur and centred progress indicator "Calculating fill plan…"; block duplicate requests and interaction with mutable controls, use aria-busy/status and accessible focus. Activate before any async work, allow paint, cover full calculation including data retrieval, clear in finally on success/error/empty/urgent-only; do not freeze or obscure error permanently. Handle timeout, failed network, stale/out-of-order response, input changes, navigation; no invented progress percentage. Avoid two RPC runs; one canonical response with diagnostics. Preserve last valid plan only if clearly marked stale; disable copy of stale plan or explicitly mark. Use same code path for desktop and PWA.

### C3 — single consolidated result
Rename result to "Fill Plan" or "Consolidated Fill Plan" (never remaining-bulk plan). Show total available bulk, urgent consumption, automatic consumption, total utilised, residual and reason; consolidate SKU x region with urgent, automatic and total pack counts, base qty, pre/post MOS, exclusion flags. Show totals by SKU and region and overall; avoid combining incompatible price-region stock. If urgent orders are committed demand, post-MOS reflects server semantics, not a client assumption. Keep rows with zero allocation/excluded visible on demand and explain why. Urgent-only produces a normal final result. No separate competing totals; summary clipboard and detailed copy derive from same canonical response. Handle all-excluded, no demand, partial residual, validation/error states, low bulk. Preserve existing useful copying/printing features if present. 
### C4 — human-readable Calculation Workings
Replace obsolete drain/phase text and unexplained formulas with versioned, server-aligned descriptions and actual run values: inputs/date/product/UOM, stock by region, effective vs raw forecast and why, conversion per pack, initial MOS, urgent commitments, exclusions and reason, allocation priority, target/caps, integer rounding, used/residual and reasons, post-fill MOS. Plain-language explanation first, technical details optionally expandable. Copy as complete readable plain text (no stale scores, duplicated result, unsupported local derivation, or -1e9 as a reason); include actual numbers, region, units, policy version, timestamps; clearly distinguish urgent, ordinary, excluded. Copy plan as consolidated single table/text with totals; retain accessibility and error feedback. 
### C5 — local verification and tests
Use actual repo scripts and fixtures; mock deterministic server response for UI tests, perform signed-in local integration with accepted server endpoint read-only. Cover both urgent/no urgent/exclusion combinations, urgent-only, conflict, bulk validation, mask visible while promise pending and removed on every exit, stale/cancelled responses, clipboard workings and summary match, correct region/MOS and totals, product changes/reset, mobile cards and desktop table, accessibility, browser console, Electron shared route. Compare to server Sahacharadi fixtures. Capture before/after screenshots at relevant viewports, tests and known failures. No release until owner accepts local UI and logic. 
### C6 — owner acceptance then integration
Owner reviews local via npm start, requests refinements; Claude updates same branch and tests. Only after owner acceptance push, open PR, run required CI, review diff and merge on explicit instruction. Ensure Netlify/PWA deployment of main, verify signed-in production route, assets/cache and server contract with real scenarios. Owner accepts PWA. Then prepare Electron release using existing versioning/build/signing/release workflow; verify installed app and release artifact; publish only authorised. Record PWA link/commit, Electron version/release/checksum, acceptance and closure. Avoid breaking existing installed clients during rollout.

## 7. Delivery sequence and checkpoints

| Gate | Deliverable | Responsible | Status |
|---|---|---|---|
| G0 | This plan and reproducible investigation | ChatGPT | documented |
| G1 | Server dependency audit and accepted allocation policy/contract | ChatGPT + Codex | complete |
| G2 | Server implementation, regression/impact, CI, deploy/rollback verification | ChatGPT + Codex | live; PR #620 merged; signed-in HTTPS verification carried forward to G4 |
| G3 | One complete Claude client package pinned to G2 contract | ChatGPT | delivered; see [CLIENT_PACKAGE_20261215.md](CLIENT_PACKAGE_20261215.md) |
| G4 | Local implementation and owner acceptance | Claude + owner | closed: accepted by owner locally on 16 December 2026 (legacy-first layout, rounds R3-R7) |
| G5 | Push/CI/review/merge and PWA production acceptance | Claude/ChatGPT + owner | closed: PR #624 squash-merged as `be227962` on 16 December 2026 with all CI green; Netlify production serves cache `hub-cache-v397` and Fill Planner assets `20261216-fp8`; owner final browser acceptance approved |
| G6 | New Electron release and closure | ChatGPT/Claude + owner | deferred by owner: no separate Electron version; Fill Planner is included in the next coordinated Electron release |

Maintain this document as workflow index; append dated evidence or link dedicated server handover, client package, acceptance and closure files. Keep canonical current decisions clear; no duplicated conflicting specifications. Do not mark a gate complete without evidence. Next action is server PR review and isolated staging acceptance before the Claude package. No need to repeat confirmed defect investigation except to pin live baseline and check drift.

## 8. Explicit open decisions (resolve at G1, not silently)

- Desired allocation target/coverage limits after shortages are restored; whether residual bulk is permitted by default vs explicit full-utilisation override; precise overshoot semantics.
- Urgent order regional assignment and whether committed quantities contribute to forecast coverage; current client does not establish this in its deduction loop.
- Scope of exclusion (SKU all regions default proposed, optional regional granularity only if useful); handling urgent collision.
- Correct distinct-month sales history semantics and demand-zero/negative stock policy.
- Downstream PLM/MRP adoption, residual accounting, compatibility timeline, snapshot refresh and rollback.
- Performance baseline and realistic allocation run bounds; exact server contract, client design/test details. 

The owner has authorised planning/documentation here, not production function changes, stock writes, or deployment. Start server investigation in continuation chat; implement only within the agreed workflow and approval gates.

## 9. Owner decision — single canonical engine (15 December 2026)

The owner explicitly rejects v2 RPCs and parallel sources of truth. This supersedes the initial additive-v2 proposal in all audit notes. Preserve existing caller compatibility by delegation only, not competing algorithms. Development fixtures and rollback artifacts are not production alternatives. Monthly forecast-driven MRP remains a distinct planning purpose pending dependency review. Implementation may proceed once G1 evidence and policy readiness are established; deployment and client acceptance gates remain intact.

## 10. Owner scope clarification — bulk-to-SKU allocation only (15 December 2026)
The Fill Planner is an operational decision-support calculator for distributing available bulk across eligible SKU-region combinations. Keep it simple. Do not integrate packaging availability, BOM calculations into the Fill Planner result, procurement/payment constraints, manufacturing lead-time calculations, automatic external-constraint exclusions or production-plan changes. Retain operator-selected calculation-specific SKU exclusions without requiring an explanation or checking the underlying constraint. Urgent orders, demand/stock/MOS, appropriate historical safeguards, whole-pack conversions, shortage-first allocation, consolidated result and readable workings remain in scope. Downstream PLM review is limited to compatibility and consequences of correcting the shared calculation; existing packaging requirements remain the responsibility of the separate PLM consumer. Do not widen scope to redesign MRP, forecasting, pricing or other modules. Prefer the simplest deterministic allocation policy supported by actual demand and stock; avoid arbitrary additional configuration. Residual/full-utilisation policy still needs explicit resolution, not a silent fixed MOS cap. This clarification supersedes any broader interpretation of earlier audit findings. No production changes in this documentation step.

## 11. Server draft and security gate • 15 December 2026

The [contract](SERVER_CONTRACT.md) supersedes the open calculation choices in §8 for review. One implementation serves both signatures. The [test receipt and rollback instructions](SERVER_EVIDENCE.md) supersede the prototype conclusions for server testing. No hosted changes or client edits. Keep G2 open until authenticated staging, consumer and release checks pass. The owner retains the production decision.


## 12. Owner design correction and overnight continuation — 15 December 2026, 22:47 IST

**Authoritative for the client presentation; supersedes any interpretation of C1–C4 as permission for a greenfield redesign or deletion of useful legacy information.** Resume on 16 December 2026 in the same local Claude session/worktree, retaining uncommitted work. Last reported local committed checkpoint: `claude/fill-planner-client-modernisation` at `a05c64f9` (subsequent refinement may exist locally; inspect actual HEAD and diff). Nothing pushed as reported. Server PR #620 merged at `00e368158e3ea0eceb8011e026d4864ef2208699`; live migration `20261215155701`. Do not restart server work or replace the client branch.

### Design and information preservation

- The principal operator is an ordinary packaging assistant, often unfamiliar with technical terminology or regular application use. The established, familiar original Fill Planner screen is the presentation baseline. Retrieve the pre-client-modernisation HTML, JS and CSS from server merge commit 00e36815 (client still unchanged there), inspect its real rendered layout and existing interactions, and compare against the current local version. Prefer incremental improvements over reconstruction. Reuse established SASV global design language; no new visual system.
- Restore the useful original SKU matrix near the beginning of the workflow. Preserve its familiar SKU/region organisation, headings, practical stock/forecast/coverage/price context and other useful legacy information wherever supported by authorised current data. Inspect actual original content rather than guessing the matrix fields. Keep essential operational fields visible by default; retain additional technical fields in expandable details/drawers, using established application patterns. Do not remove useful information just to make the page visually sparse.
- Audit legacy elements individually: product/bulk controls, SKU matrix, stock/MOS and MRP/price information, urgent-order controls, fill result, copy/export and workings, and any additional meaningful feature discovered. Map each to retained, restored, relocated or obsolete with justification. Remove only genuinely obsolete/conflicting elements (e.g. old algorithm scores, overshoot, duplicated calculation) and avoid unnecessary KPI chips, cards, stacked summaries and dashboard clutter.
- Preserve a simple familiar flow: product selection, initial SKU matrix/context, bulk and optional filling preferences, Calculate, consolidated fill result. Urgent/exclusion controls and detailed diagnostics may use drawers where appropriate; active preferences and material warnings must remain obvious. Use familiar compact tables and responsive arrangements rather than making every row a prominent KPI card.
- Preserve canonical server calculation, exact quantities, urgent region commitments, exclusions, masking, stale-result handling and security. No obsolete client allocation or forecast logic. Restoration of pre-calculation SKU context must not silently broaden access or rely on misleading raw-vs-governed figures. Inspect existing authorised sources; if a small read-only canonical projection is genuinely necessary, document exact fields, permissions and blocker for ChatGPT server review rather than unilaterally changing Supabase. No new server work is authorised by this note. The earlier temporary acceptance of removing pre-calculation metrics is superseded by the owner requirement to restore useful matrix context; if a field is not safely available, report that explicitly rather than inventing or silently dropping it.
- Retain approved narrowly scoped service-worker correction and protected-path pin, using current main's actual cache version. Do not alter unrelated modules or design system.

### Resume and acceptance

Inspect local status, preserve all uncommitted files and any ongoing refinement, then compare legacy and local page before editing. Complete targeted refinements, relevant regression/security tests, responsive and visual checks. Use signed-in read-only hosted verification where an authorised session is available; distinguish mocks from actual hosted checks. At completion launch the actual local Fill Planner in the owner's default browser against live Supabase, keeping the server running and normal login/permission gates intact. Do not just print a URL. Update local CLIENT_PACKAGE_20261215.md and screenshots with legacy-feature mapping, changes, tests and blockers. Stop at local owner acceptance; no push, PR, merge, deployment or Electron release before explicit approval.

This is a documentation-only checkpoint; no production data, server functions or local Claude files are modified by ChatGPT. G4 was subsequently closed on 16 December 2026 (see the gate table). Continue tomorrow morning from the existing local work.
