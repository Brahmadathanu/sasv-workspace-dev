# Inventory integrity — end-to-end programme tracker

Updated 2026-12-05 IST. Living control document; update after every substantive execution/checkpoint. Historical technical documents remain evidence; this tracker supersedes their stale status statements, not their technical findings.

## Objective and boundaries
Restore reliable RM, PM and IND stock/issue/consumption coverage through a common voucher-level movement contract, with governed classification, UOM, completeness, reconciliation and downstream calculations. Never substitute stock depletion for actual consumption. Preserve existing IDs, valid legacy readers, approved PRs/MRPs/plans and costing runs until separately authorised. No destructive cleanup or downstream switch without approval.

## Milestones (equal weight; completion requires evidence)
| ID | Deliverable / acceptance criterion | State |
|---|---|---|
| 01 | Server root cause and dependency investigation: stale monthly source, missing issue types identified | DONE |
| 02 | Local agent audit and canonical architecture decision: reusable daily VREG, no legacy monthly restoration | DONE |
| 03 | Implement and harden server/agent, tests, security, migration and rollback packages | DONE (pilot scope) |
| 04 | Approval A: deployed migrations, Varali Fuel, installed agent, all 3 companies probed | DONE |
| 05 | Five-day live pilot, two idempotency reruns, remote-operable handover | DONE |
| 06 | Finish 17-day voucher census; review historical voucher types and scope | DONE |
| 07 | Resolve or disposition mapping, UOM, classification and movement semantics; approve recovery rules | IN PROGRESS |
| 08 | Approval B: dry-run queue, capacity/storage, staged FY26-27 recovery and daily refresh | PENDING |
| 09 | Recover FY25-26 and FY24-25; monitor retries, coverage and receipts | PENDING |
| 10 | Independently reconcile all FYs, stock/receipt/issue parity and analytical eligibility | PENDING |
| 11 | Review downstream functions, costing/EI, common monthly/rate/MOS contracts and regression | PENDING |
| 12 | Approval C: deploy authorised downstream switch, PWA acceptance and compatibility checks | PENDING |
| 13 | Operational closure: recurring ETL, alerts, freshness, late-posting policy, security/performance/storage checks | PENDING |
| 14 | Approval D: retire legacy writes/readers only after acceptance, retain evidence, final documentation and PR closure | PENDING |

Progress: 6/14 milestones accepted (42.9% milestone completion, not time/effort estimate). Partial milestones do not count. Update numerator only on evidence-backed acceptance. Each user-facing workflow response should include this count, current milestone, next action, and live ETL counts when checked; label stale snapshots. Record blockers and decisions, not merely activity.

## Verified baseline
- PR #573, branch feat/inventory-canonical-movement-etl, accepted pilot evidence at 9edca8135699ee213c7b901a22d210fb6e75ccb7.
- Production migrations: 20261205165747 C2 v2; 20261205165830 C4 v2; 20261205165834 C5 Varali Fuel. Agent ASUS-PN41, parser inv-movement-v1.1. All three company probes succeeded.
- Five pilot dates (2026-04-01, 06-01, 06-05, 08-06, 12-04): 6538 parsed, 997 stored, 161 unresolved relevant mapping/normalisation lines; zero stored unclassified lines. Two reruns (04-01, 08-06) identical source hashes/counts; zero duplicate canonical keys. Fire Wood 5600 Kg issue and separate +5587 Kg adjustment; Varali 170 Kg issue.
- Last independent census snapshot: 9/17 successful, 1 running, 7 queued; 15972 parsed. FY24-25 3/4, FY25-26 3/5, FY26-27 3/8. This is a historical snapshot, not live.
- Full recovery not yet scheduled at this checkpoint. Approval B pending; no downstream switch or retirement.

## Step-by-step continuation
1. Read [handover](REMOTE_OPERABLE_HANDOVER.md), [census](02_VOUCHER_CENSUS_AND_CLASSIFICATION_MATRIX.md), [scheduling](07_HISTORICAL_ETL_SCHEDULING_PACKAGE.md), [approvals](10_CONSOLIDATED_APPROVAL_REQUEST.md). Verify current branch and database state; do not rerun already applied migrations.
2. Read v_inv_movement_queue, v_inv_movement_job_diagnostics, inv_movement_receipt and census details; review each company, movement type, direction and evidence. Resolve unknowns via existing agent templates where possible.
3. Review v_inv_movement_unmapped_summary, normalisation and unclassified evidence. Distinguish actual materials from stubs, FG and excluded traffic; avoid speculative aliases or UOM conversions. Varali Fuel is owner-confirmed. Wastage inclusion in replenishment, Receipt Note/invoice physical receipt policy, Btl/Tin equivalence require evidence and any necessary business approval. Preserve analytical incompleteness where unresolved.
4. Under Approval B, verify all company probes, enqueue dry-run and FY bounds; throttle and stage current FY, then older FYs. Do not overwhelm routine ETL. Use idempotent scheduling and diagnostics; no blind retry of deterministic errors. Confirm expected date coverage (including legitimate zero days), job success and data completeness separately. Schedule daily trailing re-extraction under approved policy.
5. Independently reconcile each FY, item/UOM, movement class and snapshot scope; investigate residuals and late postings. Verify completeness, verified zero, mapping and normalisation, rate window eligibility, storage and performance. Keep historical companies loaded until accepted.
6. Review all four proc_pec_* planners, Costing, EI and existing consumers. Prepare compatible canonical consumption/rate/MOS contracts, per-window status, client display and regression tests; no edits to approved plans or costing results.
7. Approval C: migrate readers with rollback, test Stock & Purchase Explorer, procurement/MRP and other verified dependencies on PWA; record owner acceptance. Do not publish incomplete rates as valid demand.
8. Validate recurring extraction and monitoring, permissions, queue health, freshness and recovery. Approval D only after stable operation: freeze/retire legacy mechanism with evidence preserved; no deletion without explicit approval. Final repo/database parity, PR review/merge and closure receipt.

## Governance and execution log
- 2026-12-05: local deployment and pilot accepted; remote operation verified. Agent runs fresh subprocesses through FETCH_XML templates; no restart required at deployment. Local file changes, if needed later, require on-site operator; routine server work can proceed from phone.
- 2026-12-05: ChatGPT independently verified migration registration, three probes, seven pilot executions, duplicate keys, fuel quantities and PR head. Census still in progress.
- 2026-12-05: owner requested durable end-to-end tracking and progress indicator in every workflow response. This tracker is the canonical status index; update it with dated receipts, decisions, remaining blockers and next action. Preserve old evidence documents; do not rewrite history.

## 2026-12-05 — completed census and recovery readiness review
- All 17 census receipts SUCCESS: FY24-25 4 days / 1,520 vouchers / 9,837 lines; FY25-26 5 / 1,757 / 10,528; FY26-27 8 / 1,985 / 9,376. Total 5,262 vouchers, 29,741 lines, 37 distinct voucher types, 375 per-day combinations. Census extraction and initial rule-gap review accepted (milestone 06); residual semantic questions tracked in milestone 07.
- Existing rule name/direction coverage misses Production Return OUT (46 lines) and POS OUT (7 lines); actual material vs FG scope not yet demonstrated. Do not infer consumption. Purchase returns not observed in the 17-day census; seven Credit Purchase lines have tracking numbers, so validate physical receipt policy. Umi and biomass briquette not observed in fuel sample. LPG cylinder 19.2 Kg appears under RM - Issue, quantity in Nos, 3 on 2025-09-15 and 1 on 2026-02-12. Fire Wood/Varali issues verified in historical samples: 2025-12-10 Fire Wood 2,000 Kg, 2025-09-15 3,950 Kg, proving missing historical issue evidence. Samples are not monthly totals.
- 161 stored unmapped pilot lines: 152 Receipt Note, 3 Purchase, 4 Wastage, 1 RM Issue, 1 RMS conversion. 148 receipt lines match exact case-insensitive trimmed SKU aliases; 3 additional receipt lines match existing SKU aliases after collapsing repeated spaces (JUMBOLENE and KARUTHAVATTU PILLS). Thus 151/161 have existing FG SKU identity evidence. Remaining 10: four purchase/receipt lines for CHARMA MAHIMA, CHARMA SUDHI, KRIPA VIRGIN COCONUT OIL (likely packaged products, verify); four wastage lines RM - Artiban Podimarunnu, one production issue RM - Tribulene Podimarunnu, one conversion Uluva - Karkkidaka Kanji (three material/intermediate identities, no speculative mappings). No master edits made. Preserve evidence; do not create inventory aliases for FG simply to clear diagnostics.
- Live scheduling dry-runs passed with default probe gate, priority 9, 90-second stagger and max queue 500: FY26-27 Apr1-Dec4 248 days, 243 WOULD_ENQUEUE, 5 SKIP_COMPLETE; FY25-26 365 WOULD_ENQUEUE; FY24-25 365 WOULD_ENQUEUE. Total new 973 jobs; 978 expected distinct dates. All-company general ETL pending queue empty at query time. No inventory cron registered. Recommend start with 31-day current-FY tranche, validate actual throughput and storage, then stage remaining current and older FY; preserve evidence and avoid downstream switch. Approval B not executed in this turn.
- Storage measured pilot relations (including indexes): movement 1,236,992 bytes, evidence 1,245,184, batch 32,768, receipts 114,688; 997 fact rows, 3,738 aggregated evidence rows. Database size 21,564,615,827 bytes. Extrapolation from five days uncertain; measure actual growth on first tranche before full scheduling.
- Two additional production-contract defects verified by reading live definitions: (1) month_valid checks elapsed/extraction and mapped item-specific classification/UOM only, ignores month_unmapped_relevant_lines and globally unresolved unclassified identities; risk of verified zero and valid rates despite missing material mapping. Require governed out-of-scope disposition plus relevant unresolved gate before authoritative downstream switch. (2) enqueue_inv_movement_range skips COMPLETE dates unless run key starts with 'redo'; the original suggested 'daily-' run key would silently skip trailing refresh. Use a tested redo-prefixed daily run key or explicit refresh parameter and test before recurring cron. Freshness must check expected covered date, not simply max ingestion timestamp (backfill can look fresh). Do not use v2 rates for production planning until these are corrected.
- Next: consolidated Approval B for isolated historical acquisition (not downstream switch), confirm/resolve three intermediate/material identities and semantic gaps, fix validity/refresh contract before authoritative publication, measure first tranche. Current progress 6/14 = 42.9%.
