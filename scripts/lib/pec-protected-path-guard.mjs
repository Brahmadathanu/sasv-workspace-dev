import { createHash } from "node:crypto";
// PEC protected path policy. Check only the delta introduced by the current PR.
// The integration candidate deliberately carries these reviewed server migrations
// and the PWA cache file. Its descendant client-only PRs may not add any more.
export const INTEGRATION_PROTECTED_PATHS = new Set([
  "public/sw.js",
  "supabase/migrations/20261112110000_pec_four_gram_material_bom_normalization.sql",
  "supabase/migrations/20261112114000_pec_uom_and_internal_pr_guard.sql",
  "supabase/migrations/20261112122500_pec_revision_and_manual_indent_internal_guard.sql",
  "supabase/migrations/20261112133000_pec_manual_pr_internal_item_guards.sql",
  "supabase/migrations/20261112143000_pec_safe_resync_preserve_manual_lines.sql",
  "supabase/migrations/20261112150000_pec_mrp_uom_factor_auth_rbac.sql",
  "supabase/migrations/20261112152000_pec_mrp_rollup_use_strict_factor.sql",
  "supabase/migrations/20261112170000_pec_g1_five_paged_read_contracts.sql",
  "supabase/migrations/20261112173000_pec_g1_filtered_paged_read_contracts.sql",
  "supabase/migrations/20261112174500_pec_g1_vendor_operational_paging.sql",
  // PR #374 Add Line guard: carried by the integration candidate once #374 lands (staging -> main).
  "supabase/migrations/20261112220000_pec_r2_add_line_new_row_status_guard.sql",
]);

// Reviewed SERVER-lane migrations that may be *committed* on one named server
// branch without becoming a general SQL exemption. Each entry is pinned to
// (a) the exact path, (b) the exact head branch(es) and (c) the SHA-256 of the
// LF-normalised file content, so any edit, rename, other branch or other
// migration is still rejected. Working-tree (uncommitted) changes are NEVER
// exempt: callers pass a context only for committed paths.
export const REVIEWED_SERVER_MIGRATIONS = Object.freeze({
  // Periodic Reporting named Finished Goods shortages: prepared for development and testing on the owner's request of 30 Dec 2026. NOT applied to production;
  // deployment needs a separate approval. Exact path + head branch + LF SHA-256; anything else is still rejected.
  "supabase/migrations/20261231100000_periodic_fg_priority_skus.sql": Object.freeze({
    sha256: "1f2542b981fe1f76b12efb5aefcefed0f13fc64ade5b6f841ae21b5cdbd0ebfb",
    heads: Object.freeze(["claude/bold-albattani-jk5tnc"]),
  }),
  // Periodic Reporting management indicators (PR #735): applied to production 30 Dec 2026 with explicit owner approval. Exact path + head branch + LF SHA-256.
  "supabase/migrations/20261231090000_periodic_management_indicators.sql": Object.freeze({
    sha256: "698554cc07a7177eb01f7c9298bee49a34010e2e74435eadeb142498009d2e8c",
    heads: Object.freeze(["claude/bold-albattani-jk5tnc"]),
  }),
  // Console search by Tally alias (PR #732): applied to production 30 Dec 2026 with explicit owner approval, version
  // 20261230085033. Exact path + head branch + LF SHA-256; anything else is still rejected.
  "supabase/migrations/20261230085033_pec_search_by_tally_alias.sql": Object.freeze({
    sha256: "747777cfa10dee8f47ea08baea7fd7eb72720ec4b9aac4b1299c752907c002e0",
    heads: Object.freeze(["claude/pec-name-display"]),
  }),
  // Periodic Reporting sales import evidence (PR #726): owner-approved exact content, 29 Dec 2026. Exact path + head branch + LF SHA-256.
  "supabase/migrations/20261229150000_periodic_sales_import_evidence.sql": Object.freeze({
    sha256: "6f50715c1a59ce397201287f7f3b963d347c90313a3fa24e51458a7ac2a9f17f",
    heads: Object.freeze(["claude/ei-periodic-reliability"]),
  }),

  // Stock & Purchase Explorer server-side sorting and name display (PR #725): applied to production 28 Dec 2026 with explicit
  // owner approval, version 20261228175553. Exact path + head branch + LF SHA-256; anything else is still rejected.
  "supabase/migrations/20261228175553_spe_server_sort_and_name_mode.sql": Object.freeze({
    sha256: "f7e6b3a858db143c46a2b3801e4ebc7f14924e64372318ab0ee1ce1261755e67",
    heads: Object.freeze(["claude/trusting-ptolemy-ruo5w4"]),
  }),
  // PR #579: exact production-registered EI stock analytics; no other SQL or branch allowed.
  "supabase/migrations/20261208052044_ei_r8_materials_finished_goods_canonical_analytics.sql": Object.freeze({
    sha256: "76aaa8525c211e58eef10d61756c20ac5b4677b3a69a4da147bd7feef448e661",
    heads: Object.freeze(["claude/sasv-inventory-finished-goods-r8-nlz6vn"]),
  }),
  // R8 Debtor KYC server registration. This exact payload is already installed.
  "supabase/migrations/20261128084946_ei_r8_debtor_kyc_canonical.sql": Object.freeze({
    sha256: "6d700fe90731f667a69f99fdfea1df664db9888afb48ec8dd944f085efc4af4a",
    heads: Object.freeze(["server/ei-debtor-kyc-foundation"]),
  }),
  // R8 intermediate release: exact owner-approved production registrations; never replay.
  "supabase/migrations/20261127144051_ei_r8_finance_ageing.sql": Object.freeze({
    sha256: "00586d9900870b91662e65c8122bf486a67a0822e7fc01b575cc41ecbf38868f",
    heads: Object.freeze(["fix/executive-intelligence-r8-shell"]),
  }),
  "supabase/migrations/20261127154330_ei_guarded_summary_refresh.sql": Object.freeze({
    sha256: "ecf90871aaa3c15e06548525092f290193fe398b3f03dfb10250b5f442dcf427",
    heads: Object.freeze(["fix/executive-intelligence-r8-shell"]),
  }),
  // PEC S5 unified planning: owner-authorized live migration version 20261122191542.
  // Exact GitHub source on the named S5 server branch only, LF-SHA256 pinned.
  "supabase/migrations/20261122191542_pec_s5_unified_planning_ind_source_and_pr_reason.sql": Object.freeze({
    sha256: "c1661a3bf194ddd6b2afef54eb88753ad81f9576adb3309627e7cf7356a88486",
    heads: Object.freeze(["feat/pec-s5-unified-server-20261123"]),
  }),
  // Issue #502 production JIT timeout fix, registered 20261122174517.
  // Only this exact reviewed SQL blob on its dedicated repair branch is permitted.
  "supabase/migrations/20261122174517_pec_jit_plan_indent_balance_once_timeout_fix.sql": Object.freeze({
    sha256: "b08d13d590f20b64539b2c23fa156e4d872753d7d3bb02b8c4f20ab95cf193ae",
    heads: Object.freeze(["fix/pec-jit-plan-timeout-20261122"]),
  }),
  // Issue #502: additive JIT MRP route (two new functions; no existing function replaced). Exact path + head
  // branch + LF SHA-256. Installation in production is a separate owner-approved step.
  "supabase/migrations/20261122163830_pec_jit_mrp_route_plan_and_generator.sql": Object.freeze({
    sha256: "1fe2ead139e093c98af2cd17b936066972d788a902908b09ffa2114b2dc5ffd1",
    heads: Object.freeze(["feat/pec-jit-route-server-20261122"]),
  }),
  "supabase/migrations/20261122084655_pec_s4_duplicate_pr_horizon_guard.sql": Object.freeze({
    sha256: "0c29d28eb377b770d112fa69c14da7ca30265bf2d7859d64fbcd5cabe4832685",
    heads: Object.freeze(["feat/pec-s4-end-to-end-20261122"]),
  }),
  "supabase/migrations/20261122084452_pec_s4_duplicate_uom_candidate_guard.sql": Object.freeze({
    sha256: "bed758b746cfdfe675d85d9205f8c70d89269caf33c9e232eb6561fb34331eca",
    heads: Object.freeze(["feat/pec-s4-end-to-end-20261122"]),
  }),
  "supabase/migrations/20261122083956_pec_s4_retire_old_ccf_writer.sql": Object.freeze({
    sha256: "a19f196fb1230f92563779b223cc509214f704f2b22a0c999e903b100c891f33",
    heads: Object.freeze(["feat/pec-s4-end-to-end-20261122"]),
  }),
  "supabase/migrations/20261122083237_pec_s4_legacy_electron_compatibility.sql": Object.freeze({
    sha256: "5aede676c2442410eedfa20ee4f9307f6aebd84f8bfd86223db544f36013ce2e",
    heads: Object.freeze(["feat/pec-s4-end-to-end-20261122"]),
  }),
  // S4 end-to-end: three exact new *registered production* migration blobs.
  // No blanket exemption: head branch and content SHA-256 must both match.
  "supabase/migrations/20261122082353_pec_s4_new_pr_hybrid_plan.sql": Object.freeze({
    sha256: "2ef75c2953eea7e6d79b096c549f834acb15b71cae277ff8b2385ab3bea3301b",
    heads: Object.freeze(["feat/pec-s4-end-to-end-20261122"]),
  }),
  "supabase/migrations/20261122082532_pec_s4_hybrid_generator_evidence.sql": Object.freeze({
    sha256: "7296a87c0e603c0c9919dcc95ef7a6e690380676c6c552e97b1964eee8f98d70",
    heads: Object.freeze(["feat/pec-s4-end-to-end-20261122"]),
  }),
  "supabase/migrations/20261122082653_pec_s4_reconcile_existing_draft.sql": Object.freeze({
    sha256: "dea0c1e12ff1aa909997a0eaf9bfcbdd6f84b3c70e66d8dd5a635f7c3fa59b51",
    heads: Object.freeze(["feat/pec-s4-end-to-end-20261122"]),
  }),
  // S4 emergency CCF: two additive server migrations already registered live on
  // 22 Nov 2026; exact file/branch/LF-SHA256 only. No blanket procurement SQL
  // exemption. One is View-only preview; the other is a draft-only guarded
  // single-line edit requiring explicit operator confirmation and an audit reason.
  "supabase/migrations/20261122075009_pec_s4_ccf_pr_preview_readonly.sql": Object.freeze({
    sha256: "2aeee1b1c4e1749d59aef3b4f8ec29e16c315f5e9babb7c8853cea58d8c58823",
    heads: Object.freeze(["feat/pec-s4-ccf-preview-20261122"]),
  }),
  "supabase/migrations/20261122075447_pec_s4_ccf_apply_draft_line_guarded.sql": Object.freeze({
    sha256: "818a672522542a12d651847b3af34ca58457dd299ce43d681214df9811134f5a",
    heads: Object.freeze(["feat/pec-s4-ccf-preview-20261122"]),
  }),
  "supabase/migrations/20261116022440_wp10_g2_01_clock_and_batch_size_contract.sql": Object.freeze({
    sha256: "0077b90fffbf9bd9c770ab55b85e81e8110d1c6c0a8a17135ba71bee4620dab3",
    heads: Object.freeze(["server/wp10-g2-read-only-phase1"]),
  }),
  "supabase/migrations/20261116022501_wp10_g2_02_essential_states_and_boundaries.sql": Object.freeze({
    sha256: "ef4cd91f693c220a614db3f7640afb301126b47626cde93e792b393b27c74b31",
    heads: Object.freeze(["server/wp10-g2-read-only-phase1"]),
  }),
  "supabase/migrations/20261116022517_wp10_g2_03_operational_expiry_horizon_rpc.sql": Object.freeze({
    sha256: "dea309c07d0ff6726b04d9ed4d56e190c6d2afda9628a06996df133e7dfb0ce5",
    heads: Object.freeze(["server/wp10-g2-read-only-phase1"]),
  }),
  "supabase/migrations/20261116022528_wp10_g2_06_subgroup_impact_preview.sql": Object.freeze({
    sha256: "abb291fe26bce9ac2618eca5325b4cb82392a262d895585e87b9746cc8f9217f",
    heads: Object.freeze(["server/wp10-g2-read-only-phase1"]),
  }),
  // PR #374 Add Line new-row status guard (owner-reviewed; wrapper already installed live).
  "supabase/migrations/20261112220000_pec_r2_add_line_new_row_status_guard.sql": Object.freeze({
    sha256: "f9441b67451f0d012e77c576beec347a99c491b57f0b11eeda755a5a50eeee03",
    heads: Object.freeze([
      "server/pec-r2-indent-addline-status-guard-20261112",
      "claude/pec-r13-addline-374-integration-20261114",
    ]),
  }),
  // Reviewed sync of main (0a3eeb71) into the staging branch (owner decision 14 Nov 2026, option 1): the ONE exception for
  // public/sw.js. Pinned to the exact merged file (union of the PEC console and WP08 G2-0 network-first rules,
  // CACHE_NAME hub-cache-v393) and to the sync branch only. Any other content, any other branch, any other protected
  // file stays rejected. (This map also pins SQL migrations; the key is simply the protected path.)
  "public/sw.js": Object.freeze({
    sha256: "86245dbd72611d9593cfc06a782364052a190638575aede1ba46dc4929437239",
    heads: Object.freeze(["claude/pec-staging-main-sync-20261114"]),
  }),
  // R10 forward-only migrations: source-integrated but NOT applied to production.
  // Pins cover the exact reviewed SQL blobs only; any mutation must fail.
  "supabase/migrations/20261113170715_pec_safe_resync_collision_guard_lock_order.sql": Object.freeze({
    sha256: "43b51cd98dc37635bc7c2ccfb9b76df1fcc89062e38e1886b754e3f8d19a624b",
    heads: Object.freeze(["integration/pec-erp-staging-20261112"]),
  }),
  "supabase/migrations/20261113172424_pec_safe_resync_collision_preview_ro.sql": Object.freeze({
    sha256: "7c379d30f32ebb7f1f8db6c82c8cbbe897e0cfcb05ed8273cf688ae4ad24925d",
    heads: Object.freeze(["integration/pec-erp-staging-20261112"]),
  }),
  "supabase/migrations/20261114013211_pec_indent_set_source_pr_lock_prelude.sql": Object.freeze({
    sha256: "420f64a00ee544f29cbc64a33b1c47c6c0c74184a8574cb06b3d4aa450243961",
    heads: Object.freeze(["integration/pec-erp-staging-20261112"]),
  }),
  // R-2 approval-race correction (#412): applied to production 14 Nov 2026 under explicit owner approval
  // (history version registered). Pinned to the exact file; its own branch and, for integration, the staging branch only.
  "supabase/migrations/20261114135500_pec_indent_set_status_header_lock.sql": Object.freeze({
    sha256: "1dd812008e520db3a1c1ee2a3f62fe56f76350b23de417423831e6ce67d14823",
    heads: Object.freeze(["claude/pec-r2-approval-race-fix-20261114", "integration/pec-erp-staging-20261112"]),
  }),
  // #400 authenticated-DML correction: PROPOSED, NOT applied to production, needs separate owner approval.
  "supabase/migrations/20261114160000_pec_revoke_authenticated_dml_policy_link_tables.sql": Object.freeze({
    sha256: "068710bf9eafe6745bf214c95ed2e0315dc1819757d23bfb53a4392037080f20",
    heads: Object.freeze(["claude/pec-400-dml-hardening-20261114", "integration/pec-erp-staging-20261112"]),
  }),
});

// Reviewed WP08 G2-1 service-worker change (Issue #425 / PR #427, owner-authorised): it adds only network-first patterns for the
// resolver, destination-access, selection and control-center modules. Same contract as the pins above (exact path + exact
// head branch + SHA-256 of the LF-normalised content): any other content, branch or protected file stays rejected, and
// working-tree changes are never exempt. Kept separate so the existing public/sw.js sync pin is unchanged.
export const REVIEWED_WP08_G2_1_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "e3c55e7af7acfa27114f9f1112fc9036fc94df9a42ac2c11fef6ac66035c4d43",
    heads: Object.freeze(["claude/blissful-thompson-lv1ekb"]),
  }),
});

// WP09 #437: exact owner-reviewed additive network-first change; no PEC application change.
export const REVIEWED_WP09_G2_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "a1b35dc2bf7bd9bd9f166f356b3d4cabed9340401e09a5d74da7480d269066b9",
    heads: Object.freeze(["claude/wp09-g2-launcher-families"]),
  }),
});

// WP11 PM BOM responsive fix (PR #467): the ONLY change to public/sw.js is the hub-cache-v393 -> hub-cache-v394 line (CSS delivery needs a
// cache-generation advance; owner-approved). Exact path + exact head branch + SHA-256 of the LF-normalised file. Any other content, branch,
// protected path or SQL migration stays rejected; the global protected-path policy is unchanged.
export const REVIEWED_WP11_V394_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "aa4620ff6a068c172827362ba7c54c43d9c6fb08962fc441123428e1d439bf52",
    heads: Object.freeze(["review/wp11-pm-bom-v394-minimal-20261117"]),
  }),
});

// PEC v6.5.0 release (Purchase Allocations lens + modal stack): the ONLY change to public/sw.js is the hub-cache-v394 -> hub-cache-v395
// advance plus network-first rules for the two new PEC modules (pec-modal-stack.js, pec-purchase-allocations.js). Owner-authorised
// release step. Exact path + exact head branch + SHA-256 of the LF-normalised file; any other content, branch, protected path or SQL
// migration stays rejected; the global protected-path policy is unchanged.
export const REVIEWED_PEC_V650_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "0978bc1bd64f099d0e53a5c3d42c36b414471572438a817e4e32416034579c5c",
    heads: Object.freeze(["claude/busy-brahmagupta-3vslus"]),
  }),
});

// PEC v6.5.1 release (UX03 Purchase Allocations mobile refinement): the ONLY change to public/sw.js is the hub-cache-v395 -> hub-cache-v396
// advance only (comment text unchanged; network-first rules from v6.5.0 unchanged). Exact path + exact head branch + SHA-256 of the LF-normalised file.
export const REVIEWED_PEC_V651_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "b796578ad262843f0f40cad89683154fa133e3efe8777f98fec0380fe634e351",
    heads: Object.freeze(["claude/pec-mobile-usability-refinement-2he3l5"]),
  }),
});

// Inventory canonical consumption preview (PR #573): the ONLY change to public/sw.js against v6.5.1 main is one network-first rule for
// supabaseClient, inventory-preview-session, stock-purchase-explorer, mrp-material-board and canonical-inventory-preview (cache name stays hub-cache-v396).
// Owner-approved 8 Dec 2026. Exact path + exact head branch + SHA-256 of the LF-normalised file; no wildcard, no relaxation of the policy.
export const REVIEWED_INVENTORY_CANONICAL_SW_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "a6caffaaa4f559fdcc17541d337cb9bd79a8072a844bea9a5cdd834ba0aefbd5",
    heads: Object.freeze(["feat/inventory-canonical-movement-etl"]),
  }),
});

// Fill Planner client modernisation (owner-approved 15 Dec 2026, narrow scope): the ONLY changes to public/sw.js against v6.5.1 main are the
// hub-cache-v396 -> hub-cache-v397 advance (comment text unchanged) and one network-first rule group for fill-planner.js, fill-planner-core.js and
// sasv-fill-planner.css. Exact path + exact head branch + SHA-256 of the LF-normalised file; no wildcard, no relaxation of the policy.
export const REVIEWED_RUNTIME_RELIABILITY_SW_PINS = Object.freeze({
  // Cross-module runtime reliability: the ONLY change to public/sw.js is one network-first rule group (canonical HOME binder + the modules
  // changed to use it / to fix WIP Stock and Stock Checker initialisation). CACHE_NAME is unchanged (hub-cache-v397). Exact path, head branch, LF SHA-256.
  "public/sw.js": Object.freeze({
    sha256: "094a819006a719b88f8b4f4f176e44d5056dc45c31deb2089ce87c8c9eed80bf",
    heads: Object.freeze(["claude/cross-module-runtime-reliability"]),
  }),
});
// Product Recipes screens (PR #748): the ONLY change to public/sw.js is one network-first rule group for the four product-recipes scripts and their
// stylesheet. CACHE_NAME is unchanged (hub-cache-v397). Owner-approved 1 January 2027. Exact path, head branch, LF SHA-256.
export const REVIEWED_PRODUCT_RECIPES_SW_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "6ae564e134ce9a1a88f1906221fbf5e34c3197776a626ca32af284f5fcd0691d",
    heads: Object.freeze(["claude/product-recipes"]),
  }),
});
export const REVIEWED_FILL_PLANNER_SW_PINS = Object.freeze({
  "public/sw.js": Object.freeze({
    sha256: "8a67f1df75ed7df15b8fec6f0507174522211f5996419d4a6b073284030c3111",
    heads: Object.freeze(["claude/fill-planner-client-modernisation"]),
  }),
});

// Inventory canonical movement ETL (PR #573): the 64 server migrations carried by this branch, exact path + exact head branch + SHA-256 of the
// LF-normalised file. 61 are registered in the live migration history under the same version; three (the C1 corrective package) are registered under
// versions equal to their filenames after the 8 Dec 2026 reconciliation. Owner-approved 8 Dec 2026. No wildcard, no uncommitted-file exemption, no policy relaxation.
const INV_CANON_HEAD = Object.freeze(["feat/inventory-canonical-movement-etl"]);
export const REVIEWED_SASV_RECEIPT_30_MIGRATION_PINS = Object.freeze({
  // PR #583: exact registered receipt-30 migrations on the post-C1 branch.
  "supabase/migrations/20261208164712_sasv_opening_evidence.sql": Object.freeze({ sha256: "285935a2fc88d8366ff14e693bffcde1ce62c93ef8dac45df7af0f3676b5ba40", heads: Object.freeze(["docs/post-c1-closure-evidence"]) }),
  "supabase/migrations/20261208165058_sasv_owner_material_replay.sql": Object.freeze({ sha256: "c67378978c62a10a648c97dcaaf76e8691f12559a4a0b8f8c901ac7f70f8af2d", heads: Object.freeze(["docs/post-c1-closure-evidence"]) }),
  "supabase/migrations/20261208165632_sasv_supersede_material_category_dispositions.sql": Object.freeze({ sha256: "397bb64de78c71d1e2be3d7e29229482fac3633fb833923ade0cc0c43e058e29", heads: Object.freeze(["docs/post-c1-closure-evidence"]) }),
});

// Receipt 35: book-stock posting admission and opening-evidence supersession (versioned, reviewed, not yet applied). Exact path, content and branches.
export const REVIEWED_SASV_STOCK_POSTING_PINS = Object.freeze({
  "supabase/migrations/20261210171515_inv_movement_ingest_rpc_scoped_timeout.sql": Object.freeze({ sha256: "f81d8aa51bdf7f4b22272437a90205593270c5651909c6d19a8bf5b33c0230c0", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261210172122_inv_targeted_journal_recovery_controller_20261210.sql": Object.freeze({ sha256: "feed4f758cf0ab808e7cca74b47e016ef617e30ebb4e52d83a4e37713804b701", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261209140000_inv_stock_posting_admission.sql": Object.freeze({ sha256: "2659a8be77f934a233eeaea2328c8e74dcc4cdff8a6cf03b8592f6ec4f336409", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261209141000_sasv_opening_evidence_supersession.sql": Object.freeze({ sha256: "05a9ff7a55f37d8d8193d698f9558cf3484df55540299055254a07bbb884d139", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261209142000_inv_structure_completeness_journal_admission.sql": Object.freeze({ sha256: "94ee160f28ea1966833b853cac3256a0c1edc285aec8a906b57884bacda4456c", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261210100000_inv_fg_voucher_registry_dispositions.sql": Object.freeze({ sha256: "cb87d944ef209f795402e974aa1b61e44e2c5ffca9aed6bcfb974d78cc711c4b", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261210101000_inv_rms_one_sided_structural_adjustments.sql": Object.freeze({ sha256: "8db9d200e458b57eb05e1808005df8949c66862782e59efffe79644247037235", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261210130000_inv_journal_ledger_stock_classification.sql": Object.freeze({ sha256: "10a730bb7a934ec41361e8f342caf8dfad15a97a3467a0518ed03c36c67e7a56", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211095115_inv_journal_outward_evidenced_reconciliation.sql": Object.freeze({ sha256: "20e53737926a03266c22544e77d363f1189770c411edbbb44a84b3ba56c6fa9b", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211120000_inv_cinnamon_leaf_oil_default_uom_kg.sql": Object.freeze({ sha256: "dc94f1bf60961ffb3b583aed0022e5f62b858d31e57271cce78e157d67b5a07d", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211150000_inv_red_white_cap_shell_identity_separation.sql": Object.freeze({ sha256: "f5035aa86851fd20dd49b49670ac2c30c5197832c090e9e9a2303c92efb16bbd", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211160000_inv_spray_processing_receipt_classification.sql": Object.freeze({ sha256: "726d4d02a27b0e9bb2032e51ca1e9718c9baace76d8f8bca85263e96857c04a7", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211170000_inv_tracked_receipt_invoice_exact_groups.sql": Object.freeze({ sha256: "a91fce59a4662a32cd25662155834a66a57d8326a6f5337a1aa39f5594ba1b43", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211180000_inv_evidence_stale_stub_recovery.sql": Object.freeze({ sha256: "2364b5f29c52f61d7bb8e046e3c16e36afb970ce9ed0831603094f7611605332", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211190000_inv_cross_fy_receipt_invoice_groups.sql": Object.freeze({ sha256: "1a718237c365f0034d309413c4ee6c78868acdbd11b71a241e08d5c7646186bc", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211200000_inv_c2_stock_mos_shadow_contract.sql": Object.freeze({ sha256: "9a520bc8c6dc8c374b24acde4da8a64bd8679d3cb40db1dc38f2227865a8245c", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211210000_inv_c2_preview_access.sql": Object.freeze({ sha256: "d4b170b00904c4bb1b8f7e324bcc22e146e0ca96c243d73f6e5deff95db58486", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211220000_inv_c2_serving_layer.sql": Object.freeze({ sha256: "4c7082c1afce1a57b7a28a4db70081f0cab7f294ad7e2564b77a1cce7e5aabe0", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
  "supabase/migrations/20261211230000_inv_operational_stock.sql": Object.freeze({ sha256: "34a3ade0f6baebf10e7234aa7688db406efcc90b00043aeeb8de8b34f45f78f3", heads: Object.freeze(["docs/post-c1-closure-evidence", "claude/inv-final-closure"]) }),
});

export const REVIEWED_INVENTORY_CANONICAL_MIGRATION_PINS = Object.freeze({
  "supabase/migrations/20261205165747_inv_movement_canonical_contract_c2_v2.sql": Object.freeze({ sha256: "89896118c4ee9fa7568b299ecba21c96950c0480525ec1a6e2f77081ccaa57ca", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261205165830_inv_movement_scheduling_monitoring_c4_v2.sql": Object.freeze({ sha256: "7f64a3e9cd15f42b9f173fca3fec7389b19d15f50c63fade4d5f1c9cbf8fdccb", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261205165834_inv_varali_fuel_classification_c5.sql": Object.freeze({ sha256: "921c522566b4f8be842a71e0aca405e237e5584b6c0d264ce704b2c45c145d6c", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206141257_inv_consumption_analytical_guards_approval_b.sql": Object.freeze({ sha256: "83d1c029ff98d5939107a2310c79bc43c4d44c19ebb2018b8100581d2ff77e26", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206141454_inv_movement_confirmed_corrections_approval_b.sql": Object.freeze({ sha256: "eea47adeba343203ea810d6f67caef0e245f9603064fbf49a3915b086cd38214", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206141825_inv_movement_exact_material_aliases_approval_b.sql": Object.freeze({ sha256: "c2b33c5460dd414d8b657c5b3035aa568223193adeb712634fa855a8e08da7a8", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206142153_inv_movement_finished_goods_disposition_approval_b.sql": Object.freeze({ sha256: "3101abb434db7b017a181627a7461b04be05aad3a004acc9e61067fbc82b283d", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206142331_inv_movement_retrospective_admission_approval_b.sql": Object.freeze({ sha256: "3df7dd507c72d018ebf2f8583c8e502859797413f270d35ab31f48f73d0ce2e2", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206142423_inv_movement_verified_package_and_writeoff_approval_b.sql": Object.freeze({ sha256: "a1e8d5ba26021c2a7b7b45b1d3225af47ed29ef796862871369978e1f6425b7c", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206142843_inv_consumption_month_disposition_rollup_approval_b.sql": Object.freeze({ sha256: "10e58b26ff82153302e9660ad2d845e9c667f31d4635800eff8f266d7c0b3cd9", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206151235_inv_movement_fg_voucher_evidence_approval_b.sql": Object.freeze({ sha256: "07c4c02d2c03b74ed5d974a3520dd52575c3e5fc15adcf8345f595e5675d0481", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206151310_inv_consumption_scope_specific_uom_approval_b.sql": Object.freeze({ sha256: "1c385858996e99acda97d3e1fd0726ec051a4f8c3d9ee417f36d8d4c7524880b", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206152317_inv_movement_bom_supported_powder_aliases_approval_b.sql": Object.freeze({ sha256: "0f6323295687a9f293d11c2ddc32dc26ef7c0c21a934b00881f3ebdd3e9f9832", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206152552_inv_movement_fg_stall_transfer_evidence_approval_b.sql": Object.freeze({ sha256: "106c3b3bdfa262aa6f683dd0e3019073ddd508d79b62a705260582754c65144c", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206152833_inv_consumption_scope_specific_identity_approval_b.sql": Object.freeze({ sha256: "a41005b3fc4931ff7e4ed734e9b68185c44b09f91454e37c1192cd0f53218560", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206152925_inv_movement_additional_bom_powder_aliases_approval_b.sql": Object.freeze({ sha256: "24b76b9f4fae2c305de0b417653d5ea4fdb9eeda45e41830f2fb3c75b046b84b", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206153054_inv_movement_verified_arishtam_box_approval_b.sql": Object.freeze({ sha256: "5d563fcc44e94a87a5bf0ce4ead4a4986b8855bae6a22e9d7bcf2496e4460c27", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206153535_inv_movement_historical_sale_fg_evidence_approval_b.sql": Object.freeze({ sha256: "e6b0d13cb0ac57791232e73f5d69cc8493980a81ef857fcf5c25b1cf54830e8f", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261206161146_inv_movement_rms_issue_reference_returns_approval_b.sql": Object.freeze({ sha256: "38d74ee3e05e0277a3351da80db4cbf33df42551b9fd012dc797278ff5091d3c", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207064138_inv_movement_owner_source_unit_corrections.sql": Object.freeze({ sha256: "2c5aea1fe237b647e130ef5f43c3c613470639734491ee6414c00ed55a039b94", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207064421_inv_movement_owner_material_identities.sql": Object.freeze({ sha256: "41229981c122e7744c5bdf969ad96bc3c3362e008420fd346ae2f984c8332be2", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207064506_inv_movement_permanent_retrospective_schedule.sql": Object.freeze({ sha256: "fa44abea1999b3d8853f24e81dcc3ba60d064add31cbf3cac2c1eb3b47faca8f", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207065407_inv_movement_verified_custody_and_adjustments.sql": Object.freeze({ sha256: "bf32a912bc7011bd4a846987358057e026a572631a0baf01d9c3345d23ca69c0", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207093616_inv_movement_karkkidaka_kanji_identity.sql": Object.freeze({ sha256: "beec242d0b4afdc349ec7088687a4d34e1bb62c40f6ce394f1cbaf0b21da078b", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207102742_inv_movement_issue_return_reconciliation.sql": Object.freeze({ sha256: "270cebfc205d4aaa741fad8615e4a16fb7b8322e424361d16e423c0a54fd63dd", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207114342_inv_movement_warehouse_stock_reconciliation.sql": Object.freeze({ sha256: "4a52aa385e4456b6c05d462765cc56fedf859c1a7d6ad4eee0b869fcad1754fe", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207114413_inv_movement_jathikka_grade_2_identity.sql": Object.freeze({ sha256: "7f6a18ad5a37e585108acdf257fdcd420d279d9757100b321c7fbec329c55772", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207114621_inv_movement_spray_custody_narration.sql": Object.freeze({ sha256: "b3f978ce6f8ec07c2609517a951b5423925d00bf238c0449d6f94d1ea32e9686", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207121924_inv_movement_owner_vatharakshasan_canonical_nos.sql": Object.freeze({ sha256: "fbd8b54d51a3f07cc817aa283b40fc0becd3890e1e536699fc2d10c1ab44a9c7", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207154707_inv_movement_evidence_scoped_analytical_shadow.sql": Object.freeze({ sha256: "509f53b3c3541ff3c69fdfb9058fa1c613d0f7d50d0766158bcd5b500f477596", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155105_inv_movement_scoped_depot_transfer_and_damaged_sku.sql": Object.freeze({ sha256: "f0296a022746fa71f4371be33a14575a30c02c70e8a03b5a645630fa3d96e38a", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155126_inv_canonical_jit_comparison_preview.sql": Object.freeze({ sha256: "e7a533c0fde81e1797776bf04b9b043c9b0b9ed19eb6fead4b47d8745ce2eef9", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155458_inv_movement_voucher_item_return_capacity.sql": Object.freeze({ sha256: "98d54a78f32fbe4de589f60468a0df1f17693a2478088825ecbeef9fc54594ac", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155517_inv_movement_retail_anagadi_return_scope.sql": Object.freeze({ sha256: "fe3ec69d56a2104bbfef7976f96ba49d236fec2bcbab51b340d8624a9c18de3e", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155601_inv_canonical_ccf_preview.sql": Object.freeze({ sha256: "306de25e37c18a44467a259c261425eab1aff08b0c20a3d909695d7ed03d26c6", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155723_inv_scoped_month_set_based_rollup.sql": Object.freeze({ sha256: "44d7cd66222669f623638ae5133b62386587f03a6abea4be78af79ed9b4060c7", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155742_inv_canonical_jit_single_coverage_scan.sql": Object.freeze({ sha256: "6f761c02bb923209199ef4756e03187d55ac746eaae407780ae6aaffa47462d9", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207155938_inv_canonical_jit_global_hold_short_circuit.sql": Object.freeze({ sha256: "cf457c73e9dad533ec477b3195f63d1c4f676c2f3fdc150bfefbf8c03098fd3e", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207160018_inv_movement_evidenced_bulk_and_preparation_scope.sql": Object.freeze({ sha256: "15b63a95e3c06a3d7e391b317abe5f45cd8fde270f5c1dc264343092bea121ab", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207160034_inv_canonical_ccf_global_hold_short_circuit.sql": Object.freeze({ sha256: "c8bee46d0f7e399271c9b3026af04d3926ebc700a04f8b696fb412a6da92a342", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207160050_inv_movement_verified_retail_stock_return_scope.sql": Object.freeze({ sha256: "d541c6b50aa46f8ed812f8088d541df20788a941dbf410e895be5af9c4ea8ee1", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207163818_inv_authenticated_inventory_consumer_previews.sql": Object.freeze({ sha256: "c1e1b78665d688ec1c4cf568b1563090d0703903488e4c6fd1770fbfd467289c", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207163826_inv_movement_final_global_demand_scopes.sql": Object.freeze({ sha256: "d04f300678a6a09d27f85e441a3ae17de86ce566a9c0eb717c1db9b3c5f7be33", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207164115_inv_warehouse_bill_130_exact_settlement.sql": Object.freeze({ sha256: "f933da09adefe05ff1de5de25a08f3b6206af70f5a91312c880f0ab9b02336c8", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207164338_inv_movement_explicit_returns_and_excess.sql": Object.freeze({ sha256: "58ec791ff5d3b8e23b0c4b3ad1ef9f4b41ff972935452629cfa2add23f0c15dd", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207164452_inv_demand_scope_hash_set_based.sql": Object.freeze({ sha256: "07c4490e014d0b64d715a817624f8769f662a8356a32bf3cb395bf0052475bdf", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207164652_inv_preview_bound_retail_evidence_and_execution.sql": Object.freeze({ sha256: "f360ecdb3577e0aab0ce643d279ddeb1004e19723ecc6c435cb6fb3b9566dcce", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261207165125_inv_authenticated_preview_statement_budget.sql": Object.freeze({ sha256: "de112c28e5aac746828133faaec7bfa859e1a78fa3a10fc36594fe2f2b265f27", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208022321_inv_explorer_sales_evidence_indexes.sql": Object.freeze({ sha256: "020d9859eb857a4b1f2bdcb92bd2dae43318de67ebdfe748c1f24db9fbfa4768", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208022650_inv_preview_live_sales_evidence_performance.sql": Object.freeze({ sha256: "15aa5d06e03ab08928954601da20b89dafc86c4816fb7a847ffb1b13815b731d", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208023320_inv_preview_allow_indexed_nested_loops.sql": Object.freeze({ sha256: "a4eaeb4c61a195f7f29a7905216dddfe4f698f2bc6b5073c1c2f298d86d20bc5", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208055759_inv_canonical_bounded_extraction_recovery.sql": Object.freeze({ sha256: "16ce19d6909cae9db6275007fa361fa55f56c1bb432200fc230d535fe5ed87b0", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208061615_inv_preview_material_month_projection_core.sql": Object.freeze({ sha256: "46e968d9cd6e001a256e7b71f3d4a6e122d0f579162c0a65b88b50d0795d6314", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208061635_inv_preview_projection_dependency_tracking.sql": Object.freeze({ sha256: "e1f3e18ee26c96a5f97d74949ee3cf3309a9b3fd8d762e59c87b2be27bc2df03", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208061752_inv_use_material_month_projection_in_preview.sql": Object.freeze({ sha256: "3e272b58fc54580657b30e552d32d7a145f5963dbbb209414b962a7f1774d9f4", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208062903_inv_projection_capture_date_alias_fix.sql": Object.freeze({ sha256: "17f397d35b467f3b3951f79d1143eef226afaba912011a322f85a74fdafd46fd", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208063935_inv_preview_overview_page_first.sql": Object.freeze({ sha256: "5528f11773ac871c6724968c9d81edce2582441050f5f32d1efea206820a6ef6", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208064307_inv_projection_guarded_singleton_invalidation.sql": Object.freeze({ sha256: "092e8ddad4d2d7ad9c2ddb0d5bed7676fb7a4ff3e3d6bccb506f40436843b866", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208065021_inv_recovery_preserve_overdue_coverage_gaps.sql": Object.freeze({ sha256: "f380989b825193e9afe34635ce2b82e71b8d6286530af4470f4a6f57b4ca4219", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208065918_inv_recovery_retry_worker_statement_timeout.sql": Object.freeze({ sha256: "e99ddb08f5615567bb32f938b9ed77ed18fbc716e57bb33921926fe0ca868150", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208065948_inv_recovery_match_worker_sqlstate.sql": Object.freeze({ sha256: "3dfcfef35c86b3f7ee7ed87f245edd2fd358af7064584cb00c1b2c1a8f56b8ad", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208111825_inv_scope_fingerprint_dependency_specific.sql": Object.freeze({ sha256: "3160baeed51c285946a0075511137ed1f54ad15d6f723e6e75748783617aef34", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208111900_inv_indent_priority_neutral_unavailable_mos.sql": Object.freeze({ sha256: "30f7f08b7165d26dc4a286a8910dc251c08dd9d29d2de73a50b7c3fb97b054e0", heads: INV_CANON_HEAD }),
  "supabase/migrations/20261208111917_inv_integrity_alert_rules.sql": Object.freeze({ sha256: "5b622e2a48f0b298c608cd8f4cddf8f1f7bd2cf9ddcd749f720e01fccaf24865", heads: INV_CANON_HEAD }),
});

// MIS G7 reporting-only release candidate (owner-directed, 24 Nov 2026): the installed S2-S7c migrations (registered versions in
// docs/executive-mis-g7-server/MIGRATION_IDENTITIES.json) and their isolated PostgreSQL test harness are carried UNCHANGED. Same contract as the pins above:
// exact path + exact head branch + LF-SHA256 of the file. No installed migration may be edited, renamed or replayed; any other supabase path stays rejected.
const MIS_HEAD = Object.freeze(["claude/executive-mis-g7-client-dmijyz"]);
export const REVIEWED_MIS_G7_FILES = Object.freeze({
  "supabase/migrations/20261123140000_mis_g7_s2_signed_batch_stage_events.sql": Object.freeze({ sha256: "a70ae4a41bf9063803e50496e76b5ccb922251dc3fd8b551a0f041f8a95c0131", heads: MIS_HEAD }),
  "supabase/migrations/20261123141000_mis_g7_s3_fg_ledger_shared_batch_lock.sql": Object.freeze({ sha256: "ac8813aaef7b0621bc9f1a28127e11f3cf62d04abeae297402a0eac1020c9b33", heads: MIS_HEAD }),
  "supabase/migrations/20261123142000_mis_g7_s4_atomic_pack_with_measured_excess.sql": Object.freeze({ sha256: "c1f4648a5921203f8a28aaa5708d0f25af41aa01b8903d82c7e8675ee25d38de", heads: MIS_HEAD }),
  "supabase/migrations/20261123143000_mis_g7_s3b_protected_stock_write_boundary.sql": Object.freeze({ sha256: "cbdf9c1c8d27cf0f14ebc985fb034d4198f0c31dd6ff683fa028ebdfaa1929cf", heads: MIS_HEAD }),
  "supabase/migrations/20261123144000_mis_g7_s4b_ticketed_pack_corrections_and_enforcement_control.sql": Object.freeze({ sha256: "dc0c97b0afd4aeae77cd1c40ec3dc7637d7628a39db4e56a2391202b9af87a3c", heads: MIS_HEAD }),
  "supabase/migrations/20261123145000_mis_g7_s5_legacy_dwl_editor_chain_protection.sql": Object.freeze({ sha256: "e38615b25f20a41a643b2670a1d3df46e1c2e99185f87241c07d8a0a762173a0", heads: MIS_HEAD }),
  "supabase/migrations/20261123150000_mis_g7_s5b_legacy_dwl_editor_core_integration.sql": Object.freeze({ sha256: "4dee96b7784e7196132db47f2bfaf0bff44e595645e9c5e676b79a48d727e56d", heads: MIS_HEAD }),
  "supabase/migrations/20261123151000_mis_g7_s6_fg_stage_fingerprint_excludes_inventory_status.sql": Object.freeze({ sha256: "c429b4d888e40b7232551db4e6a1f011e5b0cb1830ce4d1d17a5b2b2222d680e", heads: MIS_HEAD }),
  "supabase/migrations/20261124120000_mis_g7_s7a_shared_route_identity_and_stage_status.sql": Object.freeze({ sha256: "511d4f5914f2921e4c214c7205835447c02393f1dff02c64f3c0feff441aca1d", heads: MIS_HEAD }),
  "supabase/migrations/20261124121000_mis_g7_s7b_exact_fg_receipt_evidence.sql": Object.freeze({ sha256: "abc8def6efe0d9e1508458eda3d35815de7b37f920fbeb93f57313f036620f7e", heads: MIS_HEAD }),
  "supabase/migrations/20261124122000_mis_g7_s7c_governed_previews_and_exception_summary.sql": Object.freeze({ sha256: "1d7df765fb4aac595ab23b161452ec6dc8fa0aeb76d06605a4ca185c986309cb", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/00_base_schema_shim.sql": Object.freeze({ sha256: "f8eeadd2154268f146d0dff69543ae845a1680b582d286398c2a0884b9540562", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/01_seed.sql": Object.freeze({ sha256: "3bc93077eccd7bd148d3638326a932769253645ba5738360565216d5cbd5e7d6", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/03_real_editor_support.sql": Object.freeze({ sha256: "be214bcd79558b461d9764d3ed601a7207c555b19ddb83535db3687adf7734f5", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/DRAFT_ledger_grant_hardening_NOT_APPLIED.sql": Object.freeze({ sha256: "cd8a6758de467fadf13fb38421deda89a5ce4df05c2b9d8a7fa5e8e8db93ad9b", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/g7_policy.mjs": Object.freeze({ sha256: "a3217f12558c7fda9c0af2558829304a3314439f9a28b6f4cb2867a07374d20e", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/g7_policy.test.mjs": Object.freeze({ sha256: "b8ca18f1256860be12a84608b883c3c1531459a16e6d33e898c7c87ad5e2eec1", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/gen_migration_identities.mjs": Object.freeze({ sha256: "56b308ac8324e0137e2967b1312beec9640bf940a823a76de37d13c6196ce7be", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/mis_g7_acceptance_pg.test.mjs": Object.freeze({ sha256: "4c886d7d074c6eea480fd45a09a1c7aaf89073d286dc045133594ade7ea765b8", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/mis_g7_live_editor_pg.test.mjs": Object.freeze({ sha256: "ed23855c1d9c436e725bfc2653255512c94d254ac60d3df3cdb3cbcaf67f4c38", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/mis_g7_pg.test.mjs": Object.freeze({ sha256: "a7127c818e917a0246985a5bd78c3905da4ad420cba29fd8841af76f7dd2ed65", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/pg_harness.mjs": Object.freeze({ sha256: "6be041a4a2553619a758219868c970edfbb56782723522eef8625a63d68ce87f", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/PROD_CATALOG_REPLAY_REQUIREMENTS.md": Object.freeze({ sha256: "e00e38c78eaa222df3306a65712576dd4f1b4b20eabf12bc6a57c0ec6a9927cc", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/README_PROD_EQUIVALENT.md": Object.freeze({ sha256: "ae65948ad9b80dbdd4042a23c6083dec7db44a0562511804e494c4890fb4f996", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/capture_live_baseline_READONLY.sh": Object.freeze({ sha256: "637658f6c09c58962f51182e84cecc09957ccd6ad310998f51444090eef4e59c", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/capture_queries.sql": Object.freeze({ sha256: "577eb62c7a5562c000d6637bb1113dca6dd46d5ebbe9a7cf92150b51b3dd66e8", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/load_baseline.mjs": Object.freeze({ sha256: "630d87ba38e61c9f690cfb3693a693f713d5a9679f2d8a33ae5f0766c239f2c7", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/load_structured_packet.mjs": Object.freeze({ sha256: "5f2800f4f5e9cca8a91e22c88edb15adbbb855f8c91f4122635fb9d61e15092f", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/mis_g7_prod_equivalent_pg.test.mjs": Object.freeze({ sha256: "a4244833419699b55b4741a87e6b6bd652d1d72f64b2e822b02576e417ce20de", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/mis_g7_real_catalog_pg.test.mjs": Object.freeze({ sha256: "bb78ef666319fa3a36933e3f50d51c469d88b2a5303309e071b3661e0d8b6ca0", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/prod_equivalent/real_catalog_fixture.sql": Object.freeze({ sha256: "62692df1f41f80915ee17f270e43ae8be00482c12146a9ee5cffce0a6464cfbe", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/s7/build_db.mjs": Object.freeze({ sha256: "579c92d3fa91bdc3a89c707b072bacb5b9f5e502d80b80ff1bbfec2c2c86aade", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/s7/extract_route_engine.mjs": Object.freeze({ sha256: "42e789d43b000e70d7bfe000ff6c4001611903db3831560c8314d394d684ef6d", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/s7/mis_g7_s7_pg.test.mjs": Object.freeze({ sha256: "d69299d78076aaa82d4835c89864633441d9bea8ad1f83cda8dd8b9ada6c8224", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/s7/mis_g7_s7_real_catalog_pg.test.mjs": Object.freeze({ sha256: "b066c597f44d30aab2d3074f23d672803dcbd181fc8f8e9f5fc5e3a44b70d302", heads: MIS_HEAD }),
  "supabase/tests/mis_g7/s7/route_engine_fixture.sql": Object.freeze({ sha256: "877f75071b10d7a63b51930fc566383ea23b69e697ebc8649f0c54d5699e79ea", heads: MIS_HEAD }),
});

// Only committed regression payloads from the Debtor KYC server branch.
const DEBTOR_KYC_HEAD = Object.freeze(["server/ei-debtor-kyc-foundation"]);
export const REVIEWED_EI_DEBTOR_KYC_TESTS = Object.freeze({
  "supabase/tests/mis_g7/debtor_kyc/baseline.sql": Object.freeze({ sha256: "a5fee18380ced18fc88e15c9df7c70b5d9036f228b85658d44e23ced4635b40c", heads: DEBTOR_KYC_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/capture.sql": Object.freeze({ sha256: "3f9acde4d6d11d53612308e6563d1bbdad37656afd9fcc4a346aa9cffc840f7d", heads: DEBTOR_KYC_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/production_authenticated.sql": Object.freeze({ sha256: "6fcc5aee3fe440cc5f1f7fe239b741effe0c73808ce3e0bbabd64c1c1c3d3898", heads: DEBTOR_KYC_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/production_receipt.sql": Object.freeze({ sha256: "cd22986ba75cbfaaac58ab9d08b62821fbc42e8c5c6b249bc44a3f137362fb0b", heads: DEBTOR_KYC_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/regression.sql": Object.freeze({ sha256: "fc7a257c3fa21fd453588ac35845c4f31ad3cf73693f4a2a17f4d11e5bcba028", heads: DEBTOR_KYC_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/run.sh": Object.freeze({ sha256: "f0ec948e9a24185e446062802b8ae823cb558c9dc35bfef6c1d0df4a5212de28", heads: DEBTOR_KYC_HEAD }),
});

// State and sorting uses the same exact-content, committed server-lane boundary.
const STATE_SORTING_HEAD = Object.freeze(["server/ei-r8-state-sorting"]);
export const REVIEWED_EI_STATE_SORTING_FILES = Object.freeze({
  "supabase/migrations/20261128153420_ei_r8_state_sorting.sql": Object.freeze({ sha256: "d0ca12958852c9d1e1bfb222596b4509770d4e4515f07f1b3544aba411aa3f9d", heads: STATE_SORTING_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/regression.sql": Object.freeze({ sha256: "ec6ce4ea662afe2446ded4377eaa65e7c826e0457b05c6c2df1d6862bef50dd5", heads: STATE_SORTING_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/run.sh": Object.freeze({ sha256: "e546d8fa0e0d94c25b7f122ac6aca883d5274af383d3c9b55b11d4f4adad5632", heads: STATE_SORTING_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/state_sorting.sql": Object.freeze({ sha256: "045c88be95853e372e69e21e335b24002e995c26b6880a1f6da4f344017645e4", heads: STATE_SORTING_HEAD }),
  "supabase/tests/mis_g7/debtor_kyc/state_sorting_receipt.sql": Object.freeze({ sha256: "2d39739362dcfa49d160746e054f11e2dd858ce0d6b714c59fe4943b3b90a45b", heads: STATE_SORTING_HEAD }),
});

// Costing retention #539: exact production-registered SQL for draft PR #491.
// Keep working-tree changes, other branches, and other protected paths rejected.
const RETENTION_HEAD = Object.freeze(["docs/costing-closure-storage-retention-handover-20261120"]);
const REVIEWED_COSTING_RETENTION_FILES = Object.freeze({
  "supabase/migrations/20261126104006_costing_retention_r1_run_ledger.sql": Object.freeze({ sha256: "bcc1a8038b20cb216f46b68928c93bb500403d3838aba443eca93442847ded25", heads: RETENTION_HEAD }),
  "supabase/migrations/20261126104022_costing_retention_r2a_governance_evidence.sql": Object.freeze({ sha256: "2e3bfdff864bc71230bc8e1c28ce453ee539e08fc64c134dd9516ddbeacb8a5d", heads: RETENTION_HEAD }),
  "supabase/migrations/20261126104029_costing_retention_r2b_governance_capture.sql": Object.freeze({ sha256: "467c46611cee64e2407e1052d8578582340a6398009f7c3d1042d2d28e89c741", heads: RETENTION_HEAD }),
  "supabase/migrations/20261126105630_costing_retention_r3_run_detail_availability_ci040.sql": Object.freeze({ sha256: "2af9e8ab8dc1c01ddb844d66a314417c00941a0d0247c4093ee82ca50b35c897", heads: RETENTION_HEAD }),
  "supabase/migrations/20261126105646_costing_retention_r3b_verification_manifest_ci040.sql": Object.freeze({ sha256: "c9a46e495dcd0132775125a5d58de242212b73c140020de18df0a84679465b30", heads: RETENTION_HEAD }),
  "supabase/migrations/20261126105703_costing_retention_r3b_live_manifest_pins.sql": Object.freeze({ sha256: "de58f44c16c3ce3936b53e84898520ea1c68dc85517a1ac8d2a53da00fa55f66", heads: RETENTION_HEAD }),
  "supabase/migrations/20261201173901_costing_retention_r3b_live_reader_guards.sql": Object.freeze({ sha256: "b77d0c50c5c51afc46cd27f74f7869ee66ab908b1cce0ce59f18ad5248a15267", heads: RETENTION_HEAD }),
});

// Separate audited reviewer-contract exception: does not alter any existing
// PEC/R8/WP reviewed-migration allowlist or its exact-set regression tests.
export const REVIEWED_EXTERNAL_REPORTING_SQL = Object.freeze({
  // Existing-module reviewer views: exact applied contract and reviewed security branch.
  "supabase/migrations/20261211062000_external_reviewer_existing_workflow_views.sql": Object.freeze({
    sha256: "950779c53b3a2f53c8862dc910ebd17b86de2f0b4d6b66422c359864185760c5",
    heads: Object.freeze(["security/banibro-existing-workflow-viewers-20261211"]),
  }),
  // Reviewer-only denial of original privileged route / costing / work-log RPCs.
  "supabase/migrations/20261211062500_external_reviewer_block_legacy_module_rpc.sql": Object.freeze({
    sha256: "a0a86d1585501bdf00b6653b8526f26e09ac119545f446fcf159cc1fdc0c83bc",
    heads: Object.freeze(["security/banibro-existing-workflow-viewers-20261211"]),
  }),
  "supabase/migrations/20261210191000_erp_reviewer_operational_reporting.sql": Object.freeze({
    sha256: "dc4fbe9f72da1d076e827c8a61dc0cd82052362ef59687ec68d302e0d45d9f11",
    heads: Object.freeze(["security/banibro-operational-reports-20261210"]),
  }),
});

// Owner-approved Management Alerts recovery and verified reporting activation.
export const REVIEWED_EI_R8_ALERTS_RECOVERY_SQL = Object.freeze({
  "supabase/migrations/20261211125141_ei_r8_management_alerts_evidence_metadata.sql": Object.freeze({
    sha256: "c9a86ab2a8ddfabfef11f7a543f2da3940ccb2484967d8121c1d21dc113c7791",
    heads: Object.freeze(["codex/ei-r8-evidence-metadata"]),
  }),
  "supabase/migrations/20261211034319_ei_r8_management_alerts_performance_recovery.sql": Object.freeze({
    sha256: "683e3902f321bdd488e51aa2738ae2e13dae14f7b73d4d5d31659f7ac66b9422",
    heads: Object.freeze(["codex/ei-r8-canonical-management-alerts"]),
  }),
  "supabase/migrations/20261211034757_ei_r8_management_alerts_reporting_dispatcher.sql": Object.freeze({
    sha256: "7c2dc94e6f4389cb98cad74d2cb1c931dc075548e5d66ebd1505b794c2515fed",
    heads: Object.freeze(["codex/ei-r8-canonical-management-alerts"]),
  }),
});

// Server-only KYC delivery. Pins cover the exact prerequisite, migration and test blobs.
const REVIEWED_EI_DEBTOR_KYC_FINAL = Object.freeze({
  "supabase/migrations/20261212150000_debtor_kyc_live_contract_snapshot.sql": Object.freeze({ sha256: "7f90e54b2f8fc47100924146ec2663d3f0741872e95c2a733a0b541507a0688d", heads: Object.freeze(["feat/debtor-kyc-server-final"]) }),
  "supabase/migrations/20261212151000_debtor_kyc_module_registration.sql": Object.freeze({ sha256: "cc7a1e922fb5558f74e0915f48d3fd0757f2aaf41437e7d135f89bb1a2175540", heads: Object.freeze(["feat/debtor-kyc-server-final"]) }),
  "supabase/migrations/20261213044532_debtor_kyc_server_final.sql": Object.freeze({ sha256: "c13cef32fe32de199261049a47eced6e89119bd2713d9f8f8ce600f571c86c5c", heads: Object.freeze(["feat/debtor-kyc-server-final"]) }),
  "supabase/tests/mis_g7/debtor_kyc/closure_acceptance.sql": Object.freeze({ sha256: "3dccc3fa682ebb67a684db5e3fbc2ee123dfb4d13dab5e8c2dbc6e2ae06560ea", heads: Object.freeze(["feat/debtor-kyc-server-final"]) }),
  "supabase/tests/mis_g7/debtor_kyc/run_server_final.sh": Object.freeze({ sha256: "b8f7188d279e53715b54c48e879a9af03813088b4956e1ad23a98efa362d3779", heads: Object.freeze(["feat/debtor-kyc-server-final"]) }),
  "supabase/tests/mis_g7/debtor_kyc/server_final.sql": Object.freeze({ sha256: "1f05bc4280d5f9df4ad66bd98b817fa57e69aa2b77ee8e2e804e523f7b25b2d6", heads: Object.freeze(["feat/debtor-kyc-server-final"]) }),
  "supabase/tests/mis_g7/debtor_kyc/server_final_catalogue.sql": Object.freeze({ sha256: "eb9ff5c99cb50b3f76460ff6154a926bdb1f66f984996780adb53c25c61a2516", heads: Object.freeze(["feat/debtor-kyc-server-final"]) }),
});

// Owner-approved overview: exact production migration and rollback-only acceptance fixture, branch-bound.
const REVIEWED_EI_KYC_OVERVIEW = Object.freeze({
  "supabase/migrations/20261214175407_debtor_kyc_management_overview.sql": Object.freeze({ sha256: "f691da8ff84ee93b083a450ab984834d83982f7db2848f18999415d19a955672", heads: Object.freeze(["feat/debtor-kyc-overview-server"]) }),
  "supabase/tests/mis_g7/debtor_kyc/overview_acceptance.sql": Object.freeze({ sha256: "840a5bb438ab1f42c9ba4132542193bf642f5e16ff0bc02393b5303da0ded312", heads: Object.freeze(["feat/debtor-kyc-overview-server"]) }),
});

// Owner-approved FG priority evidence: exact deployed migration and branch only.
const REVIEWED_EI_FG_PRIORITY = Object.freeze({
  "supabase/migrations/20261217041404_ei_r8_fg_priority_evidence.sql": Object.freeze({ sha256: "ff96fa1445746dfef7a59aa4edc06b7ab515ce6f1e07e4cd05add5c6a1cc857e", heads: Object.freeze(["codex/ei-r8-fg-priority-evidence"]) }),
});

// Owner-approved exact production migration; branch and content bound.
const REVIEWED_EI_PERIODIC_EVIDENCE = Object.freeze({
  "supabase/migrations/20261217065211_ei_periodic_pipeline_materials_evidence.sql": Object.freeze({ sha256: "10f11cb9e0e3dcefe172056c1dfd8f65e91d7f8cbdee3ca3fb85a4edf33dc35e", heads: Object.freeze(["codex/ei-periodic-pipeline-materials-evidence"]) }),
});

// Exact canonical blocker evidence migration; branch and content bound.
const REVIEWED_EI_PERIODIC_BLOCKER = Object.freeze({
  "supabase/migrations/20261217072142_ei_periodic_canonical_blocker_evidence.sql": Object.freeze({ sha256: "c5195c7b12096456ad323166b4262f69458c13490e592e19e9341fb775d8dfd6", heads: Object.freeze(["codex/ei-periodic-canonical-blocker-evidence"]) }),
});

// EI final closure #641 (PR #675): the two already-deployed migrations, exact path + exact head branch + LF-SHA256; any edit, rename, other branch or other migration is still rejected.
const REVIEWED_EI_FINAL_CLOSURE = Object.freeze({
  "supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql": Object.freeze({ sha256: "464950df9673548f3784cdcb9a5652f7d1924d20759a920c4016393286998c34", heads: Object.freeze(["claude/fervent-curie-9js68j"]) }),
  "supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql": Object.freeze({ sha256: "31842ec622f23f0c6578b42f6f47b4cead956abf27f4a2aea0a7b0d39acb3221", heads: Object.freeze(["claude/fervent-curie-9js68j"]) }),
});

// IND/EI integration lane (#641): the eight already-deployed EI final closure and IND migrations, exact path + exact head branch + LF-SHA256 (the 20261224100000 hash equals the hash applied to production). Any edit, rename, other branch or other migration is still rejected.
const REVIEWED_IND_EI_INTEGRATION = Object.freeze({
  "supabase/migrations/20261222110046_ei_final_closure_traded_products_641.sql": Object.freeze({ sha256: "464950df9673548f3784cdcb9a5652f7d1924d20759a920c4016393286998c34", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261222153000_ei_final_closure_stock_origin_split_641.sql": Object.freeze({ sha256: "31842ec622f23f0c6578b42f6f47b4cead956abf27f4a2aea0a7b0d39acb3221", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261222190036_ei_final_closure_evidence_correction_641.sql": Object.freeze({ sha256: "49dc9f100f3c8e01e6c5dd6cbc6dce7efb65e85e6e12949d1add0426a580e2bd", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261223120000_ind_canonical_stock_consumption_641.sql": Object.freeze({ sha256: "3f35fceb55c6ea91f4ab14c347621946c32ed23ae3eb2c8d24df005e75f984f8", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261223183000_ind_monthly_recurring_acquisition_641.sql": Object.freeze({ sha256: "746ccb34233b0394e76190e6d9235876896392f538392650346b96a2e0c73390", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261223190000_ind_monthly_recurring_current_fy_only_641.sql": Object.freeze({ sha256: "d815e99df5a8f992d874f1100da03ea00d11ef964f16a5ca00e49ca7932e4064", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261223193000_ind_fy_recovery_driver_641.sql": Object.freeze({ sha256: "b7fd2f1c58ab071c77128cf54454a61bf3548b8cafcf80486bd9e91380340ecd", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261224100000_ind_final_planning_correction_641.sql": Object.freeze({ sha256: "7c81bee362d146eff2e8b1abad10227abc6f798141aabbb4932894834e9eba63", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  // PROPOSED, NOT YET APPLIED TO PRODUCTION: forward-only correction of the pipeline alias collision (owner approval required before any apply).
  "supabase/migrations/20261224150000_periodic_pipeline_gate_alias_fix_641.sql": Object.freeze({ sha256: "2159b1ebd52373a75e5432ba2170da0dd6ccc483bb36f0cfb92c95292dbfe1fe", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  // PROPOSED, NOT YET APPLIED TO PRODUCTION: R3 server package (readiness content-awareness, requirement quantities, payload compaction); applied only under separate owner authorization, in this order.
  "supabase/migrations/20261225100000_material_readiness_content_aware_641.sql": Object.freeze({ sha256: "810cf7f3cb7d511d3c2b540905def95b0b616304bc7bd0acfbdde9f88c95c5bd", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261225110000_material_requirement_quantities_641.sql": Object.freeze({ sha256: "aa0105131a110cb7e236da27737f745d6d88332e605e337d379b84bd1a1d6eea", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261225120000_periodic_report_payload_compaction_641.sql": Object.freeze({ sha256: "1efe13af0ce036d78a704c8de86ebd995f4224f5e69731394d93a17dcce63af0", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  // P5 (applied to production 26 Dec 2026) and P4 (PROPOSED, NOT APPLIED; needs separate owner authorization) of issue #641.
  "supabase/migrations/20261228100000_material_refresh_sequence_641.sql": Object.freeze({ sha256: "a30f5b071547a41a8c9defc2e93deab9928c05c90724da7b128841563cce62cc", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
  "supabase/migrations/20261228110000_material_supply_position_641.sql": Object.freeze({ sha256: "79791a22c6333daffa11864e18cf2b8b7e73825ba3c508d03464021cbd4b1242", heads: Object.freeze(["claude/ind-ei-integration-641"]) }),
});

const lfSha256 = (text) => createHash("sha256").update(String(text).replace(/\r\n/g, "\n")).digest("hex");

function reviewedServerException(path, ctx) {
  if (!ctx || typeof ctx.readText !== "function") return false;
  return [REVIEWED_SERVER_MIGRATIONS[path], REVIEWED_WP08_G2_1_PINS[path], REVIEWED_WP09_G2_PINS[path], REVIEWED_WP11_V394_PINS[path], REVIEWED_PEC_V650_PINS[path], REVIEWED_PEC_V651_PINS[path], REVIEWED_INVENTORY_CANONICAL_SW_PINS[path], REVIEWED_FILL_PLANNER_SW_PINS[path], REVIEWED_PRODUCT_RECIPES_SW_PINS[path], REVIEWED_RUNTIME_RELIABILITY_SW_PINS[path], REVIEWED_INVENTORY_CANONICAL_MIGRATION_PINS[path], REVIEWED_SASV_RECEIPT_30_MIGRATION_PINS[path], REVIEWED_SASV_STOCK_POSTING_PINS[path], REVIEWED_MIS_G7_FILES[path], REVIEWED_EI_DEBTOR_KYC_TESTS[path], REVIEWED_EI_STATE_SORTING_FILES[path], REVIEWED_COSTING_RETENTION_FILES[path], REVIEWED_EXTERNAL_REPORTING_SQL[path], REVIEWED_EI_R8_ALERTS_RECOVERY_SQL[path], REVIEWED_EI_DEBTOR_KYC_FINAL[path], REVIEWED_EI_KYC_OVERVIEW[path], REVIEWED_EI_FG_PRIORITY[path], REVIEWED_EI_PERIODIC_EVIDENCE[path], REVIEWED_EI_PERIODIC_BLOCKER[path], REVIEWED_EI_FINAL_CLOSURE[path], REVIEWED_IND_EI_INTEGRATION[path]].some((entry) => {
    if (!entry || !entry.heads.includes(ctx.headBranch)) return false;
    try { return lfSha256(ctx.readText(path)) === entry.sha256; } catch { return false; }
  });
}

/**
 * ctx (optional, committed paths only): { headBranch, readText(path) }.
 * Without ctx there is no server-branch exemption (previous behaviour).
 */
export function rejectedProtectedPaths(changed, integrationCandidate = false, ctx = null) {
  return [...new Set(changed)].filter(path =>
    (path === "public/sw.js" || path.startsWith("supabase/")) &&
    !(integrationCandidate && INTEGRATION_PROTECTED_PATHS.has(path)) &&
    !reviewedServerException(path, ctx)
  );
}
