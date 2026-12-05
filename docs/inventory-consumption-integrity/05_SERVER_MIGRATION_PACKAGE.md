# 05 — Server migration package (C2 v2 + C4 v2 + C5) — prepared, NOT applied

Files in `prepared/`: `PREPARED_C2_inv_movement_canonical_contract.sql`, `PREPARED_C4_historical_enqueue_and_health.sql`, `PREPARED_C5_varali_fuel_classification.sql`, `PREPARED_C2_rollback.sql` (rolls back C2+C4; C5 rollback is a one-line comment in the file).

## What changed vs the reviewed v1 (ChatGPT review items → resolution)
| Review item | Resolution |
|---|---|
| 4.1 company/period isolation | `inv_movement_company` registry (3 companies + FY bounds); ingest/failure/enqueue/census validate company+FY; coverage, month completeness, freshness and reconciliation windows are **per expected company**; one company's extraction can never satisfy another's coverage; `crosses_fy_boundary` flag for opening-balance discontinuities |
| 4.2 completeness dimensions | separate: extraction (`extraction_complete`), mapping (`month_unmapped_relevant_lines`, `unmapped_relevant_lines`), classification (`unclassified_lines`), UOM (`unnormalised_lines`), eligibility (`month_valid`, window status), freshness (`data_fresh`, `last_success_at` vs `last_attempt_at`). Unmapped FG-class lines are **no longer discarded**: compact per-day evidence rows (`inv_movement_unmapped_evidence`) + stored-unmapped lines in `v_inv_movement_unmapped_summary` |
| 4.3 rolling windows | anchored to the latest **expected** completed month (prior calendar month); 3/6/12 windows validated independently; `window_status_*` ∈ VALID / INCOMPLETE_EXTRACTION / CLASSIFICATION_INCOMPLETE / UOM_INCOMPLETE / NO_DATA; averages are NULL unless VALID; `verified_zero_*` separate from unavailable |
| 4.4 reconciliation | per snapshot **source** with godown scope (fuel/consumables/plm all godowns; RM Ready-to-Use; RM RMS), duplicate-row and multi-source flags, non-native-UOM lines, unclassified/norm counts, FY-boundary flag, per-company coverage of the window. Snapshots drop UOM ⇒ residuals on non-native-UOM items are flagged, not trusted |
| 4.5 ingestion safety | moved vouchers re-homed (old-date lines removed), replace-by-day under advisory lock, empty/partial payload rejection (hash/parser/size/voucher-count checks, `EMPTY_REPLACE_REFUSED`), failed attempt never overwrites last valid facts or `last_success_at`, separate `last_attempt_*` |
| 4.6 security | all new tables RLS **on with no policies**; revoked from public/anon/authenticated; functions executable by `service_role` only; views `security_invoker=true`, `service_role` only. **Verified** with `has_*_privilege` in an aborting test (anon/authenticated false, service_role true). Module access (Stock & Purchase Explorer etc.) is an explicit later grant/policy decision |
| Business decisions | Varali → existing IND/Fuel group (C5); wastage kept separate (`wastage_sign`, `wastage_qty`; replenishment contribution 0 until owner confirms no double count); RMS classified by voucher shape + narration (BOTH ⇒ `material_conversion`, IN_ONLY excess/new stock ⇒ positive adjustment, OUT_ONLY loss ⇒ negative adjustment, anything else unclassified); `Pcs`→`Nos` verified, `Btl`/`Tin` unmapped (per-item override table, empty); Receipt Note not counted in the stock equation (counted once at the invoice) |

## Verification (live DB, always-aborting statements; confirmed afterwards that nothing persisted)
Full C2+C4 body (comments and rule notes elided; revoke/grant statements tested separately) + fixture on `SASV 2026-2027` / 2026-04-01:
* wrong FY / unregistered company / bad hash / partial payload ⇒ refused with the expected errors;
* **Fire Wood April: consumed 5,600; replenishment 5,600; adjustment_positive 5,587 (not consumption)**; Varali 105+65 classified `consumption_fuel`; Sales Order ⇒ `order_no_stock_effect`; unknown voucher type ⇒ `unclassified` (month_valid=false, visible);
* RM item: consumption 6.76 − issue return 2 = 4.76; wastage OUT 345 − IN 343.5 = **1.50 net**, excluded from replenishment; RMS paired IN/OUT ⇒ `material_conversion` net 0; Receipt Note counted 0 in equation;
* idempotent re-ingest (22 stored after two ingests); moved voucher re-homed (`moved_vouchers=1`); failure after success leaves `status=COMPLETE`, `last_success_at` unchanged, `last_attempt_status=FAILED`;
* rate view: `INCOMPLETE_EXTRACTION` for all windows (only 2 days loaded), anchor = 2026-11-01, `rate_authoritative_6m=false`, 2,614 item rows;
* C4: probe gate, FY-range gate, dry-run, real enqueue, idempotent re-run, `FETCH_XML` done transition accepted by the DB trigger, diagnostics/health views populated;
* privilege pattern (table/function/view) verified: anon/authenticated false, service_role true; scope/evidence boolean partition verified after fixing a NULL-logic defect found in test (unmapped finished-goods lines now correctly land in evidence).
**Not re-run as one unit after the last two WHERE-clause fixes** (expressions verified in isolation); the deployment step runs the committed file and then the post-apply checks in the handover.

## Known limitations (documented, not hidden)
* `Receipt Note` for RM/PM/IND items: no tracking link exists in sampled data (all `Not Applicable`), so the policy is invoice-counted; a receipt-first company practice would show timing residuals.
* `Btl`/`Tin` UOM lines (finished-goods packs) remain `UOM_UNMAPPED` until per-item equivalence is verified.
* Reconciliation view must be filtered before use (large unfiltered scan).
* `proc_pec_*`, Costing and Executive Intelligence review for the downstream switch is **still outstanding** (server-side work for Claude Cloud/ChatGPT; no switch is part of Approval A).
