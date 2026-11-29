# Executive Intelligence R8 server permission contract

Call `supabase.rpc("ei_capabilities")` for the signed-in identity. The SQL signature is `public.ei_capabilities() RETURNS jsonb`. The result is the effective capability contract. It reflects the existing canonical permission store on each request. It takes no account ID or client-supplied scope.

The EI entry target is `module:executive-mis-dashboard`. Entry and the individual target are required. An Admin Console **View Only** assignment sets `view=true`, `edit=false`. **Full Use** sets both to true for that same target. **None** removes the target assignment. Analytical lens Full Use currently conveys the same reporting actions as View Only. Query filters express selections across all accessible data. The reported scope is `"all"`. Any future geography scope would be defined in canonical assignment metadata and enforced after separate approval.

## Assignable targets

All labels below have the prefix **Executive Intelligence —** in the Admin Console. Existing canonical assignment and revocation RPCs remain in use.

| Response key | Canonical target | Label |
| --- | --- | --- |
| `lenses.overview` | `role:ei-lens-overview` | Overview |
| `lenses.materials` | `role:ei-lens-materials` | Materials Inventory |
| `lenses.finished_goods` | `role:ei-lens-finished-goods` | Finished Goods |
| `lenses.production` | `role:ei-lens-production` | Production Performance |
| `lenses.sales` | `role:ei-lens-sales` | Sales Performance |
| `lenses.finance` | `role:ei-lens-finance` | Finance |
| `lenses.alerts` | `role:ei-lens-alerts` | Management Alerts |
| `specialized.kyc` | `role:ei-debtor-kyc` | Debtor KYC |
| `specialized.commercial` | `role:ei-debtor-commercial` | Debtor commercial terms |
| `specialized.lifecycle` | `role:ei-debtor-lifecycle` | Debtor lifecycle and verification |
| `specialized.master` | `role:ei-debtor-master` | Debtor classification master |
| `specialized.identity` | `role:ei-debtor-identity` | Debtor identity and aliases |
| `specialized.audit` | `role:ei-debtor-audit` | Debtor audit history |
| `specialized.export` | `role:ei-export` | Data export |

## Example responses

Sales-only account with Full Use on the Sales lens and View Only on EI entry.

```json
{
  "entry": {"view": true, "edit": false},
  "scope": "all",
  "lenses": {
    "overview": {"view": false, "edit": false},
    "materials": {"view": false, "edit": false},
    "finished_goods": {"view": false, "edit": false},
    "production": {"view": false, "edit": false},
    "sales": {"view": true, "edit": true},
    "finance": {"view": false, "edit": false},
    "alerts": {"view": false, "edit": false}
  },
  "specialized": {
    "kyc": {"view": false, "edit": false},
    "commercial": {"view": false, "edit": false},
    "lifecycle": {"view": false, "edit": false},
    "master": {"view": false, "edit": false},
    "identity": {"view": false, "edit": false},
    "audit": {"view": false, "edit": false},
    "export": {"view": false, "edit": false}
  },
  "allowed_source_sections": ["sales"],
  "controls": {"finance_export": false, "debtor_lifecycle": false, "debtor_balance": false},
  "alert_handling_supported": false
}
```

<details>
<summary>Full executive, Finance-only, KYC-only, view-only, module-only and no-access payloads</summary>

```json
{
  "full_executive": {
    "entry": {"view":true,"edit":true},
    "scope": "all",
    "lenses": {"overview":{"view":true,"edit":true},"materials":{"view":true,"edit":true},"finished_goods":{"view":true,"edit":true},"production":{"view":true,"edit":true},"sales":{"view":true,"edit":true},"finance":{"view":true,"edit":true},"alerts":{"view":true,"edit":true}},
    "specialized": {"kyc":{"view":true,"edit":true},"commercial":{"view":true,"edit":true},"lifecycle":{"view":true,"edit":true},"master":{"view":true,"edit":true},"identity":{"view":true,"edit":true},"audit":{"view":true,"edit":false},"export":{"view":true,"edit":false}},
    "allowed_source_sections": ["finance","finished_goods","materials","production","sales"],
    "controls": {"finance_export":true,"debtor_lifecycle":true,"debtor_balance":true},
    "alert_handling_supported": false
  },
  "finance_only": {
    "entry": {"view":true,"edit":false},
    "scope": "all",
    "lenses": {"overview":{"view":false,"edit":false},"materials":{"view":false,"edit":false},"finished_goods":{"view":false,"edit":false},"production":{"view":false,"edit":false},"sales":{"view":false,"edit":false},"finance":{"view":true,"edit":false},"alerts":{"view":false,"edit":false}},
    "specialized": {"kyc":{"view":false,"edit":false},"commercial":{"view":false,"edit":false},"lifecycle":{"view":false,"edit":false},"master":{"view":false,"edit":false},"identity":{"view":false,"edit":false},"audit":{"view":false,"edit":false},"export":{"view":false,"edit":false}},
    "allowed_source_sections": ["finance"],
    "controls": {"finance_export":false,"debtor_lifecycle":false,"debtor_balance":false},
    "alert_handling_supported": false
  },
  "kyc_only": {
    "entry": {"view":true,"edit":false},
    "scope": "all",
    "lenses": {"overview":{"view":false,"edit":false},"materials":{"view":false,"edit":false},"finished_goods":{"view":false,"edit":false},"production":{"view":false,"edit":false},"sales":{"view":false,"edit":false},"finance":{"view":false,"edit":false},"alerts":{"view":false,"edit":false}},
    "specialized": {"kyc":{"view":true,"edit":true},"commercial":{"view":false,"edit":false},"lifecycle":{"view":false,"edit":false},"master":{"view":false,"edit":false},"identity":{"view":false,"edit":false},"audit":{"view":false,"edit":false},"export":{"view":false,"edit":false}},
    "allowed_source_sections": [],
    "controls": {"finance_export":false,"debtor_lifecycle":false,"debtor_balance":false},
    "alert_handling_supported": false
  },
  "view_only_reviewer": {
    "entry": {"view":true,"edit":false},
    "scope": "all",
    "lenses": {"overview":{"view":true,"edit":false},"materials":{"view":false,"edit":false},"finished_goods":{"view":false,"edit":false},"production":{"view":true,"edit":false},"sales":{"view":false,"edit":false},"finance":{"view":false,"edit":false},"alerts":{"view":true,"edit":false}},
    "specialized": {"kyc":{"view":false,"edit":false},"commercial":{"view":false,"edit":false},"lifecycle":{"view":false,"edit":false},"master":{"view":false,"edit":false},"identity":{"view":false,"edit":false},"audit":{"view":false,"edit":false},"export":{"view":false,"edit":false}},
    "allowed_source_sections": ["production"],
    "controls": {"finance_export":false,"debtor_lifecycle":false,"debtor_balance":false},
    "alert_handling_supported": false
  },
  "module_only": {
    "entry": {"view":true,"edit":false},
    "scope": "all",
    "lenses": {"overview":{"view":false,"edit":false},"materials":{"view":false,"edit":false},"finished_goods":{"view":false,"edit":false},"production":{"view":false,"edit":false},"sales":{"view":false,"edit":false},"finance":{"view":false,"edit":false},"alerts":{"view":false,"edit":false}},
    "specialized": {"kyc":{"view":false,"edit":false},"commercial":{"view":false,"edit":false},"lifecycle":{"view":false,"edit":false},"master":{"view":false,"edit":false},"identity":{"view":false,"edit":false},"audit":{"view":false,"edit":false},"export":{"view":false,"edit":false}},
    "allowed_source_sections": [],
    "controls": {"finance_export":false,"debtor_lifecycle":false,"debtor_balance":false},
    "alert_handling_supported": false
  },
  "no_access": {
    "entry": {"view":false,"edit":false},
    "scope": "all",
    "lenses": {"overview":{"view":false,"edit":false},"materials":{"view":false,"edit":false},"finished_goods":{"view":false,"edit":false},"production":{"view":false,"edit":false},"sales":{"view":false,"edit":false},"finance":{"view":false,"edit":false},"alerts":{"view":false,"edit":false}},
    "specialized": {"kyc":{"view":false,"edit":false},"commercial":{"view":false,"edit":false},"lifecycle":{"view":false,"edit":false},"master":{"view":false,"edit":false},"identity":{"view":false,"edit":false},"audit":{"view":false,"edit":false},"export":{"view":false,"edit":false}},
    "allowed_source_sections": [],
    "controls": {"finance_export":false,"debtor_lifecycle":false,"debtor_balance":false},
    "alert_handling_supported": false
  }
}
```

</details>


## Reading and rendering

- Load a lens and its data only when its view flag is true. Within Overview use `allowed_source_sections` to decide which source components and supplementary requests to enable. The list is also the source entitlement for Alerts. An authorized source can have gaps or no current alert.
- `mv_mis_executive_summary` retains its existing selected columns. Source fields, including dates, are SQL NULL when denied. Combined snapshot metadata is NULL unless all five source lenses are visible. Treat permitted NULL as unavailable evidence and hide denied sections. Overview grants alone do not entitle the caller to source totals.
- `ei_management_alerts()` returns the existing catalogue with authorized rows only. The incomplete KYC balance alert is sourced from Finance. Its KYC deep link is NULL unless Debtor KYC view is also effective. No alert acknowledgement or resolution is persisted. The server advertises `alert_handling_supported: false`.
- KYC register and profile are available without Finance. The register exposes `report_date`, `bill_count` and `signed_amount` as NULL and excludes finance-derived unmapped rows when Finance is denied. Balance sorts return `42501` in that case. Independent registration of a known ledger still uses `ei_debtor_register`. The profile RPC has no outstanding bill totals. Alias details in the profile are NULL without Identity view.
- A Finance bill drill uses `get_mis_finance_bill_page` with the existing named arguments. The optional `p_export boolean DEFAULT false` requests a dedicated export page and requires `controls.finance_export`. Pass `p_export: true` on every export request and keep normal drill-down requests at the default. Ordinary readable or paged data can be copied by a client. Sales CSV built from rows already loaded is client-side copying. There is no server-side Sales export endpoint.
- Use KYC edit for ordinary profile writes and classification assignment. Use `controls.debtor_lifecycle` for Activate, Inactivate and changes to verification status. Sending an unchanged verification value during ordinary SAVE is allowed. Master, alias, audit and commercial controls each use their own capability and context. Master lookups used in ordinary classification and Finance filters grant operational reads. Commercial access covers both supported policy scopes: type/region defaults and debtor-specific overrides.
- `42501` is a permission refusal, typically HTTP 403 for an authenticated request. A guarded view or set-returning source can instead produce zero rows. `22023` signals invalid input, `23514` a violated domain invariant and `40001` a stale revision. Preserve the existing save validation, refetch on a stale revision, and offer the user a chance to reconcile their edits.
- Refresh capabilities on sign-in, account switch, session restore and return to the app after a permission change. On denial, refetch capabilities, invalidate in-flight work and discard locally retained data for lost rights. A canonical revoke is effective for subsequent database requests without waiting for token refresh. Previously returned data remains on a device until that client discards it.

## Server boundary inventory

| Surface | Authorizing source |
| --- | --- |
| `ei_capabilities`, `ei_can_read_executive` | Signed-in capability lookup and EI entry respectively |
| `mv_mis_executive_summary` | Overview view plus individual source projections. Private materialization owner/service only |
| `v_mis_inventory_*`, `get_mis_inventory_item_page` | Materials view |
| `v_mis_fg_inventory_position`, `v_mis_finished_goods_tab_summary`, `get_mis_finished_goods_sku_page` | Finished Goods view |
| `v_mis_production_position`, `v_mis_production_tab_summary`, `v_mis_batch_pipeline`, `get_mis_production_value_summary` | Production view |
| `v_mis_sales_*`, `v_ei_sales_*`, `get_mis_sales_product_page`, `ei_sales_*`, `ei_facility_sales_scope` | Sales view. Private job-status helper uses the same gate. ETL job administration remains an independent path |
| `v_mis_finance_*`, `v_mis_financial_position`, `v_mis_expense_position`, `get_mis_finance_*`, private ageing date/bill/total helpers | Finance view. Export additionally requires Export view. The protected Finance date comes from the existing private materialization |
| `ei_management_alerts` | Alerts view plus Materials, Production, Finished Goods or Finance for each applicable row |
| `ei_debtor_profile`, `ei_debtor_register_page` | Debtor KYC view. Alias inspection in profile additionally requires Identity view. Financial columns additionally require Finance view |
| `ei_debtor_save`, `ei_debtor_register` | Debtor KYC edit. Lifecycle actions and changes to verification additionally require Lifecycle edit |
| `ei_debtor_lookups` and operational master SELECT | KYC, Finance, Master or Commercial view |
| `ei_debtor_master_set`, `ei_debtor_alias_set` | Master edit and Identity edit respectively, enforced inside private implementations |
| `ei_debtor_terms_set`, `ei_debtor_terms_withdraw`, `ei_debtor_terms_get`, `ei_debtor_terms_history`, `ei_debtor_scheme_page` | Existing independent Commercial edit or view |
| `ei_debtor_audit_page` | Audit view and applicable KYC, Identity, Master or Commercial view checked before returning rows. Direct audit table reads are unavailable |
| Private helper calls | Pure paging and classification helpers do not expose confidential records. Private delegates that access data check the same capabilities as the public entry point. The register, profile, financial detail and sales status expose specific projections at their actor-checked boundaries |
| Shared source access | Finance consumes guarded projections. Raw snapshots retain originating ETL or Costing access as applicable. Vendor Master and PEC retain the supplier-name projection. Materials and FG stock preserve the listed operational stock, planning and costing entitlements. FG transfer evidence serves the two applicable lenses and authorized operational modules. Sales Viewer and classification keep their respective source contracts, independent of EI lens access |
| Refresh and write paths | Trusted job access uses the effective database request role, with an owner-session path for PostgreSQL jobs. EI lens grants confer no refresh or source transaction rights. Existing operational policies remain authoritative for source transactions |

KYC identity and classification base tables and profile contact columns do not serve as client query paths. Finance receives the projected classification fields and lifecycle statuses it uses. Production source ledgers, DWL and packaging events retain their existing originating operational policies. Their underlying transaction visibility is subject to those policies independently of EI. The shared operational entitlement mapping and refresh and cron consumers must be checked at cutover against the live catalog.
