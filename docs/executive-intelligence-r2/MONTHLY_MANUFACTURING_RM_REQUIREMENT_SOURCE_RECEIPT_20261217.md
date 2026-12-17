# BMR-seeded RM requirement evidence — 17 December 2026

## Scope
Read-only production diagnostics, not a migration or a bank close. The prepared SELECT in `scripts/periodic-reporting/bank-wip-rm-requirement-source-candidate.sql` uses the existing canonical production batch keys and the explicitly selected Costing RM line snapshot (draft run 160). It does not change either source, infer zero issues, generate monetary bank values, or qualify a close. It is a source-adapter candidate, not a second BOM/rate engine. 

## Why existing requirements appeared missing
`public.v_batch_rm_requirement` starts from distinct product/BMR keys in `v_batch_rm_usage`. It therefore cannot establish an expected requirement for a batch with no usage rows, even when the BOM exists. Of 119 current WIP-containing keys, 68 had existing requirement rows, 51 did not. Of those 51, 50 had Costing RM snapshot lines; the missing BOM was Sudhipathram Kashayam Tablet, SP856 (BMR 2638; 10,000 Nos). The requirement workflow must begin with a verified BMR population, independently of issues. Do not alter the operational view in this package.

## Live execution
The candidate's CTEs were executed against production with an aggregate result projection on 17 December. No writes, no monetary results.
- 119 exact WIP-containing keys: 101 WIP without recorded transfer, 7 WIP with transfer, 11 mixed WIP/FG bulk.
- 118 have Costing RM snapshot lines, compatible batch-size units and basic line fields. One has no snapshot. 
- 2,193 diagnostic rows: 2,190 mandatory requirement lines with a full-batch reference quantity, two optional lines (require batch evidence), one missing-snapshot row.
- No duplicate/ambiguous line identity or output-basis exception was observed in this execution.
- The full-batch requirement uses canonical expected net output in the same base UOM, not declared gross BMR size. Costing's per-unit BOM expansion already incorporates root process loss, and expected output differs from declared batch size for 106 of 119 keys. Using the gross figure would risk counting process loss twice.
- 157 mandatory lines across 61 batch keys have missing selected rate UOM IDs (136 stock valuation and 21 manual rate lines); no explicit mismatch between two populated IDs was found. Their rates are not accepted automatically by this candidate. Obtain their unit provenance from the original governed Costing source, not a default conversion.
- Two mandatory lines have REVIEW_REQUIRED resolution: Arjun Forte Capsule batches 5177 and 5214, Bulk Stock - Special Medicine 2. The unpriced optional Sudarsana Choornam line is separately classified, not silently treated as a required zero.
- Actual residual stage allocation is still required for 11 mixed and 7 WIP-with-transfer keys. The full-batch reference is not their residual WIP requirement.
- All bank qualification flags are false by construction. Draft run 160 is not an approved closing rate run. The query is current-state only.

## Issue/return evidence
Joining current WIP scope to `v_rm_pm_issues_clean` via exact product and BMR IDs found 879 RM manufacturing-journal rows (69 keys; all marked non-approximate), plus one RM stock-journal row. These are gross recorded observations, not a complete net-issue history. The entire `inv_movement_issue_return_link` table contains only five reviewed links (2024-06-25 to 2026-05-18). Neither absent issue rows nor absence of a return link establishes completeness. Do not derive pending RM solely by subtracting observed gross issues from BOM requirements.

## Next implementation gate
1. Reuse these requirement lines against a genuinely frozen month-end batch population and an explicitly approved Costing run. Resolve BOM and rate unit provenance in canonical sources, including optional and internal bulk inputs.
2. For the first reliable close, obtain an authorized batch-wise pending-material and residual-stage schedule from Production/Stores, with source completeness and linked issues/returns where available. Evidence of no pending RM must be explicit. Where issue completeness cannot be established, a reviewed physical pending-material declaration is an appropriate evidence path for Finance to approve; never synthesize a zero. Capture or reconstruct remaining bulk and bottled SKU units, exclude quantities already in Tally, and validate against the frozen stage totals.
3. Connect those trusted normalized rows to the prepared valuation core. Extend the existing `periodic_private.wip_close` lifecycle, enforce approved run/cutoff and issuer ACL, test stage selections on actual DDL and signed RPC. No alternate official close or auto-approval from stage exclusions.
4. Only after the close is eligible, render a bank-facing product/stage schedule and approval block. The first prospective month-end is 31 Dec 2026 if no verified historical stage archive exists. No historical close is certified by this receipt.

The three accepted management reports and Electron release are not modified by this diagnostic.
