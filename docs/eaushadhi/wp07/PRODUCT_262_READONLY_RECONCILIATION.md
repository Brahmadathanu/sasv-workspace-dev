# Product 262 — DONE-vs-COMPLETE read-only reconciliation (A3)

Authority: owner decision A3, package EA-SERVER-FINAL-CLOSURE (2026-12-20). Method: SELECT-only inspection of production through the read-only
SQL connector, plus a read-only evaluation of the production QC readiness function. **No Save, Update, Delete, Submit, run-arm or status mutation was
performed, no portal session was available, and Product 262 was not marked COMPLETE.** Observed at 2026-12-20 ~15:49 UTC.

## 1. Result

**Product 262 is not COMPLETE.** Two of three mandatory stages are portal-verified. The third (QC Register) has data and evidence ready but its native
Save outcome is still `AMBIGUOUS` and nothing authoritative resolves it. In addition, under owner decision A1 the product (Proprietary) has no
supporting shelf-life document. Legacy "portal DONE" status on the worklist is not evidence of completion and was not used as such.

| Mandatory stage | Server evidence found | Verdict |
|---|---|---|
| Product Details (PD, classification, action) | workflow `review_status=VERIFIED`, `entry_status=PORTAL_VERIFIED`, `row_version=11`, portal_verified_at 2026-09-23; product review / classification / action reviews all VERIFIED (last content change 2026-09-20, before the portal verification); one worker run `PORTAL_VERIFIED` (its `last_save_outcome` AMBIGUOUS was resolved by that verification) | portal-verified, approval current |
| Composition | `eaushadhi_composition_stage` `PORTAL_VERIFIED` row_version 14, governed_line_count 3 = portal_match_count 3, planner `ALREADY_COMPLETE` (duplicates/conflicts/missing/extras all empty), portal row identity recorded for lines 929, 930, 931; five historical runs (`ROW_VERIFIED`, `SAVE_REJECTED`) unchanged | portal-verified, approval current |
| QC Register | `eaushadhi_qc_preparation` d5b425c3… `VERIFIED` row_version 7, frozen payload hash 95ff9744…, mode `OUT`; evidence binding id 3 (prep row_version 7, reservation `REGISTERED/VERIFIED_BYTES`, trusted bytes); 4 operator fact acceptances (study start date, testing protocol are operator-asserted, not report-supported); lab basis id 1 `PROVISIONALLY_APPROVED` (portal laboratory is an internal selection, legal identity unverified). **Production `eaushadhi_qc_readiness_v1` evaluates `READY_PROVISIONAL`, `evidence_valid=true`, no reasons.** One QC prep run (`fc0cd11f…`): `run_status=SAVE_CONFIRMED`, **`save_outcome=AMBIGUOUS`, `resolved_portal_row_id` absent, `document_evidence` absent, `eaushadhi_qc_stage` has 0 rows** | **data-ready, Save outcome unresolved, NOT portal-verified** |
| Approved product copy | one current `APPROVED_PRODUCT_COPY` asset, active, 904,982 bytes, generation `SOURCE` (claimed digest only; the QC lane has the only trusted byte verification) | present (claimed) |
| Supporting shelf-life document (A1) | **none registered** | **MISSING — blocker** |
| Execution authority | portal-entry gate enabled for 262 only (seeded by PKG3a) | restriction preserved |

Projection under the candidate (EA-SERVER-FINAL) for these facts (reproduced with the isolated 262-shaped fixture, suite 11): `overall_status =
EXECUTION_BLOCKED`, blockers `EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED` and `MISSING_DATA:SHELF_LIFE_SUPPORT_DOCUMENT_MISSING`,
`next_required_action = RECONCILE_PORTAL_OUTCOME`, `qc_portal_ready = false`, `is_complete = false`.

## 2. Server defect found and fixed by this reconciliation

The earlier candidate reported a QC run in `SAVE_CONFIRMED` with an `AMBIGUOUS` outcome only as `IN_FLIGHT:QC_PORTAL_VERIFICATION_PENDING`; the ambiguity was
not surfaced as an unreconciled outcome (exactly the Product 262 state). The projection now raises `EXECUTION:AMBIGUOUS_SAVE_UNRECONCILED` for any
recorded `AMBIGUOUS` save outcome until a portal-verified QC stage exists, removes the in-flight label for that state and withholds QC portal readiness.
Test: `11_closure_semantics_acceptance.sql` (262-shape).

## 3. What stays unresolved (not a server defect)

Evidence that can only come from the portal and is **absent**:

1. Whether a QC Register row for Product 262 exists in the portal list after the ambiguous Save, and its portal row identity.
2. A semantic reread of that row against the frozen payload (Study Start/End/Report dates, protocol, batches, shelf life, laboratory, mode).
3. Whether the report document is attached to that row.

The ambiguity is **not** resolved by this package. No QC facts were fabricated, no status was overridden and no retrospective approval was made.

## 4. Operator read-only verification procedure (needs an authenticated portal session; strictly read-only)

Do **not** use the Save / Update / Delete / Submit controls. Do not arm a run. Do not start the application with `EAUSHADHI_QC_NATIVE_SAVE`.

1. Sign in to the portal as usual and open the Q.C Register **list** (not the Add form) for Product 262 (Karpooradi Thailam).
2. Count the rows for 262. Record: 0, 1, or more than 1 (a duplicate is itself a finding).
3. For each row open the **view/details** screen only. Record exactly as displayed: Testing Protocol, Study Start Date, Study End Date, Report Date,
   Shelf Life (months), Batches, QC mode (In-house/Out-house), laboratory name, and whether a report document is attached (file name only).
4. Compare each value with the frozen payload in `eaushadhi_qc_preparation` d5b425c3… (hash 95ff9744…; report sha256 0795de1d…); record match / mismatch per field.
5. Record the portal row identity shown on the page (not a guessed id) and the time of observation.
6. Capture nothing else; do not store personal data. Hand the record to the architect.

Decision table for the architect (resolution would be a separate, explicitly authorised step using the existing authoritative RPCs, not part of this package):

| Observation | Meaning | Required next step |
|---|---|---|
| exactly one row, every field matches, document attached | Save did land | architect-authorised reconciliation through the existing "found on list" evidence path, then QC portal verification |
| exactly one row, a field differs | Save landed with wrong content | architect decision (correction), no automatic repair |
| no row | Save did not land | architect decision on a fresh, separately authorised run |
| more than one row | duplicate | architect decision; never auto-delete |

## 5. Outstanding items independent of the portal

- Register and byte-verify the supporting shelf-life document (A1) once the owner supplies it.
- The Edge Function or worker that calls `regulatory.eaushadhi_support_doc_record_byte_check_v1` is outside the allowed paths of this package (see the contract, "scope dependency").
