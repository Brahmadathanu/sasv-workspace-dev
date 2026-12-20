# e-Aushadhi / WP-07 live-vs-repository migration inventory (EA-SERVER-FINAL-CLOSURE, 2026-12-20)

Source: read-only SELECT of `supabase_migrations.schema_migrations` (project `qhmoqtxpeasamtlxaoak`) for e-Aushadhi/WP-07-named migrations: **77 live migrations**; compared with `origin/main` plus this branch by (version,name), then by name. No SQL was executed, no history was repaired.

Live statement MD5 = md5 of `array_to_string(statements, '')`; byte length is `octet_length`. Repository MD5s are over raw git blob bytes (no CR in any compared file).

## Summary

| Category | Count |
|---|---:|
| ACTUAL DEPENDENCY | 5 |
| different repo filename-version (repo version 20260904084132), content differs | 1 |
| different repo filename-version (repo version 20260904092744), content differs | 1 |
| different repo filename-version (repo version 20260914143000), content differs | 1 |
| different repo filename-version (repo version 20260919052522), content differs | 1 |
| different repo filename-version, identical content (repo version 20260923084119) | 1 |
| different repo filename-version, identical content (repo version 20260923115648) | 1 |
| different repo filename-version, identical content (repo version 20260923145500) | 1 |
| different repo filename-version, identical content (repo version 20260923193500) | 1 |
| different repo filename-version, identical content (repo version 20260923194000) | 1 |
| exact | 24 |
| missing repo migration | 32 |
| same version+name, content differs from live (repo copy differs by bytes) | 6 |
| unrelated historical gap (QC protocol options, 815 B; not a dependency) | 1 |

Non-exact (not byte-identical on main): **53** (of which 5 table-creator dependencies are now registered by this branch).

## Dependency disposition

* **Recovered and registered (unexecuted):** `20260902093158`, `20260902100248`, `20260902101044`, `20260907150958`, `20260908085948` — each creates a table (`eaushadhi_line_review`/`eaushadhi_product_workflow`, `eaushadhi_product_review`, `eaushadhi_product_action_review`, `eaushadhi_worker_run`, `eaushadhi_product_classification_review`) that the projection reads. Text fetched verbatim; repo md5 == live md5 and byte length verified; recorded in `live-md5-manifest.tsv`.
* **Foundation creators — registered (unexecuted) under the additionally approved exact paths:** `20260901144223_create_regulatory_foundation` (51,326 B, MD5 `fa96e67da49e941f26f9d1d1e5b882db`; creates audit_event, controlled_term, document_asset, formulation_version, portal_option, product_controlled_declaration, product_dossier, product_pharmacological_action, reconciliation_issue, source_composition_line, term_portal_mapping, product_document) and `20260901150723_add_immutable_source_capture_and_relational_resolution` (14,638 B, MD5 `1342a647ecd9cd225ca5047f017a0a6b`; source_product_resolution). Text recovered verbatim from the live ledger; version, name, byte length, MD5 and statement equality verified; recorded in `live-md5-manifest.tsv` as `DEPENDENCY_FOUNDATION_CREATOR`. Never executed: production already has these objects.
* **Function-level refinements (the remaining MISSING rows):** later live definitions of RPCs/guards are not replayed; the package depends on their *final live state*, which the faithful-catalog fixture reproduces and the fingerprint verifies. They are therefore not registered (no guessed or reconstructed SQL is presented as original).

## Non-exact rows

| Version | Name | Bytes | Live MD5 | Classification |
|---|---|---:|---|---|
| 20260902093158 | eaushadhi_portal_review_and_readiness_layer_v2 | 22177 | `e4fe18bf533fb1996df512cce21950ef` | ACTUAL DEPENDENCY - table creator, recovered and registered unexecuted (md5 verified) |
| 20260902093240 | eaushadhi_review_read_rpcs | 2193 | `8b0e09feba76332a230d4d0ba1f69767` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902100248 | eaushadhi_product_review_overlay_v2 | 8590 | `9ec492b1789a5400bfa2e20815e7eb94` | ACTUAL DEPENDENCY - table creator, recovered and registered unexecuted (md5 verified) |
| 20260902101044 | eaushadhi_pharmacological_action_review_and_evidence_status_v2 | 8170 | `bfd3b6dc1bd5c9a5bbdbef92eb7d7cdd` | ACTUAL DEPENDENCY - table creator, recovered and registered unexecuted (md5 verified) |
| 20260902101556 | eaushadhi_evidence_and_formulation_promotion | 11627 | `5a5f70262a8e194fe190a5f962aad828` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902102923 | refine_eaushadhi_client_read_contracts | 5895 | `a33869960bebbf653c5f13ed34feca32` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902142949 | eaushadhi_source_issue_resolution_rpcs_v2 | 9370 | `cf9d8751aaa6c8e827d72f1958c914f4` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902145544 | eaushadhi_working_source_correction | 7580 | `b26d32f970d0a0821de3b70b8fcef371` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902151918 | eaushadhi_evidence_storage_bucket | 2177 | `9d833989e6a1f4375db4030d54eae948` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902152036 | eaushadhi_approved_copy_bucket_guard | 3261 | `9a240904697f110f9c2ac147b5732602` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902152056 | eaushadhi_approved_copy_read_rpc | 1128 | `08333371f56f2fcec92b57eab4a1182a` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902152700 | eaushadhi_verified_line_lock_and_reopen | 7102 | `78146a893e495f435a10bd22a99d2bcf` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902152810 | eaushadhi_verified_product_sections_lock_and_reopen | 14127 | `9ad93a1ee0cddc9a8a97434415b58d8e` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260902155221 | fix_eaushadhi_line_autosave_reviewed_at_ambiguity | 3507 | `6a1126219bccd05326775ed035418d83` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260903072802 | add_eaushadhi_live_vocabulary_capture_rpc | 5943 | `3efc1f5740602e259b6d10c863837f06` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260903134840 | add_eaushadhi_therapeutic_master_derivation | 2868 | `8ec1910e78f87a4496c223e6586a85ef` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260904085457 | eaushadhi_worker_foundation | 3088 | `3b90bbbf032053b75fb5334152edd664` | different repo filename-version (repo version 20260904084132), content differs - repo copy is a different/earlier definition; live is authoritative |
| 20260904085603 | eaushadhi_worker_payload_get | 8510 | `d29ea0e8c45fcc99a1a9959c029db8d1` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260904093303 | eaushadhi_worker_foundation_hardening | 3152 | `50c23cf1f9e8de1aa7485c855898b6df` | different repo filename-version (repo version 20260904092744), content differs - repo copy is a different/earlier definition; live is authoritative |
| 20260904093421 | eaushadhi_worker_payload_portal_name | 8761 | `349ee11af9b4fb5f0acdc3a12e76f082` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907055414 | eaushadhi_portal_option_parent_scope | 1062 | `13abeaff2057aa2a979ee54810bdfb45` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907055543 | eaushadhi_live_portal_vocabularies | 23102 | `1b50392937fde28b27286c694461393d` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907055828 | eaushadhi_live_portal_vocabulary_snapshots | 3114 | `f73c133133bfe21885268bdfcb32d7a7` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907064049 | eaushadhi_source_ingestion_register | 7210 | `7095fef11137e56a4607285a88ed8cdd` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907084110 | fix_eaushadhi_product_actions_save_product_id_ambiguity | 4409 | `e9a035acd5f9d4cec667440acb07e96d` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907093122 | fix_eaushadhi_formulation_promotion_sequence | 8343 | `969c44016b57a25f82243b1a5c0681d1` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907094112 | eaushadhi_approved_product_copy_upload_contract | 2647 | `03d306ffbb332d961d907c04b5b22218` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907110650 | harden_eaushadhi_approved_product_copy_registration_contract | 5213 | `9c9e42b4527d2f77c398c5839f8cb93e` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907112607 | fix_eaushadhi_verify_product_ambiguous_columns | 2212 | `d10f6220a70910fdca16932582850959` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907113141 | harden_eaushadhi_rpc_column_qualification | 14835 | `192380aff0c4216e2f136739c01f8537` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907121458 | eaushadhi_verify_product_require_dossier_ready | 2903 | `d92c89feb6f5c0f17e6dd31338e98b61` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260907150958 | eaushadhi_first_controlled_worker_lifecycle | 18072 | `ff9f6bb69c0dd4c40c1272251d1fcbda` | ACTUAL DEPENDENCY - table creator, recovered and registered unexecuted (md5 verified) |
| 20260908085948 | eaushadhi_product_portal_classification_review | 10400 | `e6b2e198caa921bc1d437acc3a4ed60a` | ACTUAL DEPENDENCY - table creator, recovered and registered unexecuted (md5 verified) |
| 20260908093206 | eaushadhi_product_classification_review_rpc_contract | 9727 | `5d511cac338cdf2959b9dc660a60ea1f` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260908093322 | eaushadhi_product_classification_option_rpc | 2072 | `affc4855fa3c6f9fbb488b58657be787` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260908100926 | eaushadhi_reopen_classification_audited_reason | 2913 | `d6f3941bae54f27c9896fcbba1506988` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260908102031 | harden_eaushadhi_classification_save_entry_lock | 6074 | `ce7ea99d2451b53cf4e7a2f1de3a4791` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260909112939 | eaushadhi_worker_payload_classification | 18026 | `902be5071eff1fde208c04ef264b8891` | same version+name, content differs from live (repo copy differs by bytes) - not rewritten; live is authoritative |
| 20260909115104 | eaushadhi_worker_payload_classification_fill_eligible_hardening | 16241 | `c37c19a88de9f4f6473328c7fa4037d0` | same version+name, content differs from live (repo copy differs by bytes) - not rewritten; live is authoritative |
| 20260914084119 | eaushadhi_karpooradi_pd_field_contract_closure | 22724 | `2c1865aaf72363fd752679d078233442` | different repo filename-version (repo version 20260914143000), content differs - repo copy is a different/earlier definition; live is authoritative |
| 20260914105733 | fix_eaushadhi_classification_options_domain_ambiguity | 2028 | `67c4da39a18b80fd0d944f9458242af1` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260919052624 | eaushadhi_worker_preflight_active_run | 4749 | `ae47509056d5250be3dc1330bc3723ee` | different repo filename-version (repo version 20260919052522), content differs - repo copy is a different/earlier definition; live is authoritative |
| 20260923092959 | eaushadhi_p262_trusted_shelfmonth_unavailable | 18898 | `a472a7c21f946689c4aa244e02e91365` | different repo filename-version, identical content (repo version 20260923084119) - already represented |
| 20260923130325 | eaushadhi_reference_mapping_composition_bootstrap | 22796 | `f21b02bb68e44e55fa01ee360f3f0afe` | different repo filename-version, identical content (repo version 20260923115648) - already represented |
| 20260923141914 | eaushadhi_global_reference_alias_foundation | 23612 | `81e156a5998e0db11c4bf69cf838c95c` | different repo filename-version, identical content (repo version 20260923193500) - already represented |
| 20260923141954 | eaushadhi_global_reference_authority_cutover | 8149 | `725d55c954c6a4cd604756f661ed3bf9` | different repo filename-version, identical content (repo version 20260923194000) - already represented |
| 20260923143044 | eaushadhi_reference_portal_mapping_draft_create | 3650 | `39625868011011934ed4aba6e340c642` | different repo filename-version, identical content (repo version 20260923145500) - already represented |
| 20260927091257 | eaushadhi_post_entry_reconcile_line_ingredient_form_v1 | 7837 | `c7a9849d73ed6b9b92bda13897cde7fc` | missing repo migration - not registered: later live definitions are captured by the catalog fingerprint; no table creation; not a package dependency by replay |
| 20260927120053 | eaushadhi_composition_execution_lifecycle_foundation | 45030 | `34d6b4b06d145772a3d29ac8746a716b` | same version+name, content differs from live (repo copy differs by bytes) - not rewritten; live is authoritative |
| 20260927120326 | eaushadhi_composition_execution_lifecycle_hardening | 27114 | `8805188d65f3ce8ad6b095f9c879e312` | same version+name, content differs from live (repo copy differs by bytes) - not rewritten; live is authoritative |
| 20261003153637 | eaushadhi_composition_line931_phase2_predecessor_guard | 16354 | `8cb47ba11ccd6620b732fe90aaf510a7` | same version+name, content differs from live (repo copy differs by bytes) - not rewritten; live is authoritative |
| 20261004105934 | eaushadhi_composition_final_stage_partial_guard | 6450 | `3d3244513a8b3794ec3c2654899a3630` | same version+name, content differs from live (repo copy differs by bytes) - not rewritten; live is authoritative |
| 20261010125640 | wp07_s2c_c1_qc_protocol_options | 815 | `2102b911752645d5d0f707a816cfaf28` | unrelated historical gap (QC protocol options, 815 B; not a dependency) |
