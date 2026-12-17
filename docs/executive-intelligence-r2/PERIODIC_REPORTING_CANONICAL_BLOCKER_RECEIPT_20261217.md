# Canonical periodic material blocker evidence — release receipt, 17 December 2026

Production migration `20261217072142_ei_periodic_canonical_blocker_evidence` applied after isolated PG16 and PG17 acceptance ([49999860390](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/49999860390)). Exact candidate/migration text verified, blob `05d9e53d7223c234c7d3036687f97f8b29cd5eda`, LF SHA256 `c5195c7b12096456ad323166b4262f69458c13490e592e19e9341fb775d8dfd6`. Exact branch-only pins in both existing repository guards. Prior evidence PR #633 is merged as `2ece1461b1f7e2f80afaf453a0a41f7b2778e140`. Client #632 awaits refinement/acceptance.

## Contract for client

Existing `ei_periodic_report_document_v1` path: `sections.material_shortages.data.blocker_evidence`. Contract `peq_material_blocker_evidence_v1`; basis `CURRENT_QUEUE_GATE_MATCHED_BLOCKERS`. Same existing protected section (production/materials lenses and PEQ/MRP rights). No new public RPC or permissions. Canonical current-month queue is exact product ID + batch number + matching primary state, duplicates/missing identities excluded, actual RM or PM blocked gates only. Book physical shortage assessments in the existing section rows are unchanged and are not equivalent to queue blockers.

- Top-level `month_start`, `queue_batch_count`, `oldest_queue_refresh`, `newest_queue_refresh`, `line_count`, `rows_included`.
- `categories[]`: `kind` (RM/PM), `assessed_batches`, `gate_blocked_batches`, `explained_batches`, `unexplained_batches`, `blocker_lines`, `named_materials`, `evidence_state` (OBSERVED_COMPLETE / PARTIAL / UNASSESSED). Null blocked or line counts when unassessed. Category counts are distinct product+batch, reasons may overlap.
- `categories[].priority_items[]`: `material_id`, `material`, `uom` (null on inconsistent UOM), `affected_batches`, `blocker_lines`, `shortage_class_batches`, `unassigned_issue_batches`, `mandatory_batches`, `label_override_batches`, `rank`. Rank by distinct batch impact, then blocker line count, then deterministic name and ID. Never treat the source RM_SHORTAGE class as proof of a physical quantity shortage. No additive quantities supplied.
- `categories[].reason_breakdown[]`: `blocker_class`, `blocker_lines`, `affected_batches`. Preserve source distinctions in narrative and annexure.
- `rows[]` on full export only: `kind`, `product_id`, `batch_number`, `primary_state`, `material_id`, `material`, `uom`, `blocker_class`. Full rows match line_count; restricted paged preview omits trace rows and returns only top 10 ranked materials per category. Existing constraint rows/pagination remain independent.

## Live verified owner-role SQL

Daily 15.415 s; weekly 8.129 s; monthly 18.956 s, all ON_DEMAND with same 2,686 matched blocker trace rows. 359 current queue batches assessed; 283 RM gates blocked, all 283 explained (2,068 lines); 282 PM gates blocked, 277 explained (618 lines), five unresolved. Chukku: 108 distinct batches, 72 RM_SHORTAGE class, 36 unassigned issue; UOM null due inconsistent units; do not invent a quantity. 28 MM ROPP Cap: 113 affected batches, mandatory class. A synthetic unassigned actor denied. Private section owner-only ACL, STABLE and invoker mode unchanged; live MD5 `5b780f0baa5ff6092fa0bf8ffc44f78d`.

No new tables, report snapshots, grants, or WIP changes. No client release or Electron release. Client should exclude historical transferred-only positions from active pipeline headline and present period transfers separately. Replace misleading zero physical-shortage-only priority selection with canonical blocker ranks; retain physical shortage evidence in dossier. Preserve compact infographic without conventional tables/pills; detailed tables/annexures still required. Live PWA acceptance remains outstanding.
