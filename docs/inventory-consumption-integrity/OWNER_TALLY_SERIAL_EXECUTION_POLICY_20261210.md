# Owner operational directive — 2026-12-10

The remote Tally instance is a shared operational service. Owner explicitly requires no overlapping POST requests or excessive request load; concurrent requests can stall or close Tally.

## Mandatory execution boundary
- One in-flight Tally request globally across companies and workflows, including manual extraction, probe, historical replay and routine ETL. Queue admission alone does not prove serialization. Verify common worker/request locking and all other callers before unattended replay.
- Historical replay yields to routine ETL; use bounded admission and a cooldown between successful requests. Conservative proposed starting cooldown 60 seconds, adjustable after evidence and without overlapping requests.
- No duplicate submissions or aggressive retries. On timeout, Tally source error, unknown in-flight state or unavailable company, pause historical replay; preserve last successful receipt. Do not automatically restart Tally or Windows, alter networking, or bypass company validation.
- Administrator is loading FY2024-25 and FY2025-26 intentionally for the finite remaining 33-date replay. Unloaded companies are normal operational unavailability, not a network or parser fault.
- Owner may leave office. Existing local Claude session may continue only if it remains running and can enforce these boundaries; otherwise use existing verified single-worker scheduler after safety review, or defer. Do not require an unattended workstation to remain unlocked. No new unverified scheduler or duplicate enqueue.
- Limit scope to 33 remaining dates; reconcile once against existing comparison denominator and record residuals. Monitoring proceeds concurrently. C2/planner/PR merge/Approval D remain gated.

## Correction to Receipt 39
The global v2 rate view is not the accepted scoped C1 contract. Independent live query of v_inv_consumption_rate_scoped returned six-month VALID 1,232; VERIFIED_ZERO 1,406; CLASSIFICATION_INCOMPLETE 3; UOM_INCOMPLETE 1; total 2,642; qualified 2,638. This exactly reproduces prior six-month qualification count. Global v2 hold is not evidence of scoped C1 regression. Do not reopen consumption recovery on this basis.

This is a durable owner directive and correction, not proof that a global lock or cooldown has already been implemented. No production changes made.
