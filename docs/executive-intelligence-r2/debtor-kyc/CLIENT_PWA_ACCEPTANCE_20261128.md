# Debtor KYC client and PWA acceptance

Debtor KYC opens as a Finance-style in-page modal from Finance or from the outstanding KYC finding in Management Alerts. Finance stays mounted while its modal is open. Closing restores focus and leaves the Finance search, filters and scroll position intact. The alert opens the same modal with unclassified current debtors selected. The report's classification controls are in the existing Finance filter drawer. Company position and age-range totals remain visible beside the filtered receivables. The KYC and commercial permission targets are checked independently under Executive Intelligence access.

The client uses the deployed Finance and Debtor KYC contracts. The register covers current and historical accounts for KYC viewers. A commercial-only user can choose a current debtor by name or open a historical account using its canonical debtor ID. Contact information remains optional, and the outstanding KYC alert reflects effective classification. Finance export includes only ledger and bill fields.

## Preview

Start the loopback previews from the repository root.

| Mode | Command | URL |
| --- | --- | --- |
| Synthetic data with editor permissions | `node scripts/mis-c1/serve-ei-preview.mjs fixture` | [Debtor KYC fixture](http://127.0.0.1:5181/shared/executive-mis-dashboard.html#finance/debtor-kyc) |
| Authenticated data | `node scripts/mis-c1/serve-ei-preview.mjs live` | [Sign in via the local Utilities Hub](http://127.0.0.1:5180/utilities-hub/index.html), then [open Debtor KYC](http://127.0.0.1:5180/shared/executive-mis-dashboard.html#finance/debtor-kyc) |

The fixture accepts `?role=executive`, `kyc-viewer`, `kyc-editor`, `commercial-viewer`, `commercial-editor` or `viewer` before the hash. Fixture changes reset on reload. The live preview uses the normal signed-in Supabase session. Use the fixture for writes and checks that display sensitive profile or audit fields.

Sign in through the preview's Utilities Hub and use **Executive Intelligence → Finance → Debtor KYC**. The deploy preview is the authenticated candidate for physical iOS and desktop. The served entry references the candidate's versioned assets, and the JavaScript files and service worker were checked against the implementation. [Netlify preview](https://deploy-preview-555--sasv-utilities-hub.netlify.app/utilities-hub/index.html)

## Assign KYC and commercial access

The existing [Admin Console](https://deploy-preview-555--sasv-utilities-hub.netlify.app/utilities-hub/admin.html) reads assignable entries from the production permission registry. Both roles are assignable and the live canonical grant workflow accepts their full keys. The browser tests submit fixture grants through the unmodified Admin Console. Production verification read registry metadata and function definitions only.

1. Sign in as an authorized Admin Console administrator. Confirm the target account has signed in before and has access to the Executive Intelligence module.
2. Open **Admin Console → User Access → Grant Access** and enter the target account’s sign-in email.
3. Under **Roles**, select **Executive Intelligence — Debtor KYC** (`role:ei-debtor-kyc`). Choose **View Only** to allow profile and KYC audit reads, or **Full Use** to allow edits and lifecycle actions as well. Click **Grant Access**.
4. For commercial access, make a separate choice for **Executive Intelligence — Debtor commercial terms** (`role:ei-debtor-commercial`). **View Only** opens commercial policies and audit history. **Full Use** also permits default and override changes.
5. Verify the resulting levels under **Lookup User Access** by email. **Lookup Module/Role Access → Load Users** also verifies each role independently and provides **Revoke** for removing it. Ask the user to reload Executive Intelligence after an access change.

## Open and edit a debtor profile

1. Sign in through the Netlify preview hub. Open **Executive Intelligence → Finance**, then select **Debtor KYC** next to **Ageing**. On phones, use the identification-card icon with the accessible name **Debtor KYC**.
2. In **Debtor Register**, search for the debtor and select any non-control part of the row or card. The chevron beside the name marks an available profile. For an unmapped debtor, an authorized editor can first use **Register**.
3. In the nested profile, complete Region, Godown, District, Area and Debtor Type for activation. **Optional profile details** contains contact and address fields, GSTIN, verification status and notes. Blank optional text fields save as null.
4. Enter a reason and use the footer action. **Save draft** accepts an incomplete classification, **Activate** checks all five fields, **Inactivate debtor** opens confirmation, and **Reactivate** validates classification again. View-only access shows the fields and history without editing actions.

The deployed register combines missing profiles and saved drafts under its `DRAFT` status. The register displays **Missing / draft KYC** and the authorized profile distinguishes **Missing KYC profile** from **Draft**. **Unmapped ledger**, **Active**, **Inactive** and **Invalid classification** remain separate register labels.

## Owner acceptance checklist

- [x] Owner accepted the overall modal architecture and visual design.
- [ ] Verify the focused refinements on signed-in desktop and physical iOS. Confirm the adjacent Ageing and Debtor KYC controls, alternating cards after another page loads, compact drawers, and the debtor row and card affordance.
- [ ] Desktop and physical iOS show the expected Finance position chips, ageing settings, responsive bill drill-down and compact Debtor KYC button. Compare Finance Ageing and Debtor KYC headers, controls and tables.
- [ ] Finance search, selected filters and scroll position survive opening and closing Debtor KYC. The Management Alerts finding opens the unclassified current debtors directly on desktop and mobile.
- [ ] Company figures reconcile across partitions and age ranges. Check a negative receivables offset and an undated bill in fixture mode. Confirm the bill export respects the group, party and classification scope.
- [ ] In fixture mode, verify prospective classification, nullable optional fields, history, alias actions, master invalidation and revision errors. Review bulk changes before confirming.
- [ ] In fixture mode, verify independent KYC and commercial permissions, explicit zero discount, the No Scheme choice, separate inheritance and withdrawal on its effective date.
- [ ] Review the remaining R8 visual rounds for Materials Inventory, Finished Goods, Production Performance, Sales Performance, Management Alerts and shared UX. The recorded primary acceptance checkpoint is 3/10.
- [ ] Merge after owner approval. Verify the hosted production entry and versioned scripts after updating an installed PWA with the previous Finance assets cached. Confirm the live read-only Finance and Alerts flows on that install.
- [ ] Record the production PWA receipt before scheduling the later consolidated Electron v6.6.2 work. Stable Electron v6.6.1 and Sales Viewer remain available during this acceptance sequence.

The existing service worker fetches navigations from the network and keys static assets by exact URL. The Finance entry, model and new Debtor KYC scripts use versioned URLs. The regression suite exercises this upgrade with prior assets present in the cache.

## Verification evidence

The [Debtor KYC browser suite](../../../scripts/mis-g7-reporting/executive-intelligence-debtor-kyc.test.mjs) runs Chromium and WebKit at 320, 375, 390, 414, 430, 768 and 1440 CSS pixels. It exercises nested Escape, filter drawers, Finance state restoration and the fixture operations, including canonical Admin Console grants for both roles. The pull request's EI regression workflow attaches the TAP receipt, paired Finance and Debtor KYC captures, and 24 wider R8 fixture captures. Live authentication and physical iOS acceptance require owner review.

## Server workflow handoff for alternate register sorting

Production currently orders the complete filtered dataset before pagination. `ei_debtor_register_page` orders current and historical accounts by normalized ledger name. `get_mis_finance_party_page` orders current outstanding by outstanding magnitude descending, then ledger name and group. The client follows those orders and keeps infinite paging.

For selectable name and outstanding-balance sorts in the same scope, the server workflow needs to extend those two canonical RPCs with validated optional sort input. Preserve each endpoint’s default and all existing positional/named callers. Apply the requested order after authorization, search and classification filters and before pagination and final JSON aggregation. For the current and historical register, use the absolute value of the existing net signed balance after alias rollup, treating records without bills as zero. For the current-outstanding scope, use its existing MIS amount. Use the normalized debtor name and a unique debtor or ledger key to break ties. Preserve response shape, counts, aliases, permissions and existing dataset scope.

Server acceptance should compare combined pages against an independently ordered full fixture in both scopes, covering tied names and balances, aliases, unmapped rows, credits, zero-balance historical rows, and filters. The client should reset to the first page when sort changes and send the same sort with every subsequent request. This is a handoff for the ChatGPT server workflow. The production preview continues to use the deployed signatures.

## Visual refinement round (R8 Debtor KYC maturity)

Client-only; no server contract, database object or permission change. Assets are versioned `ei-r8-kyc-5` / `ei-debtor-workspace.js?kyc=5`.

- **Shared ladder.** Every KYC layer (profile, bulk, masters, alias, commercial, audit, pickers, confirmations) uses the Finance ladder: title 14px, section title 13px/600, labels 12px/500, controls and body 13px (also on phones, as in the Finance filter drawer), notes and meta 12px. The 16px phone control size and the oversized Bulk Classification text are gone.
- **Sections.** New `ei-kyc-sec` blocks with a `Required` / `Optional` tag. Mandatory classification carries an accent edge; optional profile information is plain. The profile is grouped into Debtor identity and status, Classification, Business and contact, Address, GSTIN and verification, and Notes and change reason. The field grid is four columns on desktop and two on phones, with names, emails and address lines spanning the row. Aliases and History sit in their own sections. Bulk uses the same blocks in selection, confirmation and result stages.
- **Actions.** Footer buttons share one pattern: the lifecycle action (Activate, Reactivate, or Save changes on an Active debtor) is the filled primary, Save draft is secondary, and Inactivate debtor is a danger button on the left. Required fields show a red asterisk; read-only and disabled fields are visibly distinct.
- **Checkboxes.** Register, bulk and filter-drawer checkboxes use the application accent (`--sasv-action-primary`) with hover halo, `--mis-focus-ring` focus and a disabled state. No new component was introduced.
- **Status chip clipping.** Cause: the shared `table td` rule (`white-space: nowrap; overflow: hidden`) clipped the chip to the one-line cell height once the card turned the cell into a grid item. KYC cells now size to content, and chips are `inline-flex` with line-height 1.25, 2px padding and wrap-safe overflow rules. Checked at 320, 375, 390, 414 and 430 px with the long labels.
- **Phone cards.** Name (three-line clamp, chevron beside it) and amount lead the card. The status chip and bill count share the second line, and classification meta spans the foot. The checkbox sits beside the name. The alternating backgrounds are unchanged and persist across pages.
- **Tests.** The browser suite's field-group assertion now follows the new section names (`Business and contact`, `Address`, `GSTIN and verification`, `Classification`).

Before/after captures (375 px): [`visual-refinement/`](visual-refinement/).

## State classification and global sorting (client integration)

Client-only; it uses the deployed contract in [`STATE_SORTING_CLIENT_CONTRACT_20261128.md`](STATE_SORTING_CLIENT_CONTRACT_20261128.md) (server `6d5af50b`, migration `20261128153420`). There is no client-side State list or geographic rule beyond what the lookups return. Assets are versioned `ei-r8-kyc-6`, `ei-debtor-workspace.js?kyc=6` and `ei-debtor-contract.js?kyc=2`.

- **Cascade.** `CLASS_DIMENSIONS` is Region → Godown → State / UT → District → Area, with Debtor type independent. Changing Region clears Godown, State, District and Area. Changing Godown or State clears District and Area, since State depends only on Region. Districts are offered only if active, in the selected State and covered by the selected Godown. Areas are offered by District. Selectors list active rows only. A saved inactive value stays visible as "(unavailable)".
- **IK / OK.** A region with code `IK` selects its active Kerala State and locks the control. OK offers the active States and Union Territories of the region. An OK draft can persist a State alone and reloads it. `state_id` is omitted from `p_class` when empty, and it is always sent consistent with the derived value.
- **Profile and Bulk.** Both use the same fields, the same cascade and the same IK lock. Activation needs all six dimensions. Hierarchy errors (`23514`) show the Region, Godown, State, District and Area message.
- **Filters.** The Debtor KYC drawer gains **Sort by** (Name A–Z / Z–A, Balance low–high / high–low), the classification partition and State in both scopes. The Finance drawer gains State through the shared dimension list. `p_state_id` flows to the party page, ageing summary, ageing party page, bill drill-down and export, with the other dimensions. Company totals and the filtered receivables subtotal remain side by side. The export columns are unchanged.
- **Sorting.** The register and the current-outstanding scope send `p_sort` to the server on every page. Changing sort, filters or scope restarts the list at offset 0 and discards loaded rows. The default is sent as no `p_sort`, so the deployed default order is preserved. Rows are never sorted client-side.
- **Masters.** **States / Union Territories** lists the fixed catalogue, with its audit under `ei_debtor_state`. Authorized editors toggle availability only, with revision and reason. Kerala offers no inactive option, and there is no add control. Districts are created with a State of the selected Region.
- **Labels.** Desktop gains a State / UT column. Mobile cards carry State in the classification line. The profile shows it, and classification audit cards show the resolved State.
- **Tests.** The Debtor KYC browser suite adds, for both Chromium and WebKit, the State cascade, persisted OK drafts, invalid hierarchy, State master lifecycle and audit, State filtering through Finance, and multi-page global sorting. The fixture RPCs enforce the contract rules.
- **CI base.** The protected-path and byte-identity tests need `EI_PROTECTED_BASE` and `EI_R5_BASE` set to the pull request's base (`main` once PR #556 merged), as the hosted workflow does.


## 29 November 2026 — owner acceptance and merged publication candidate

Owner accepted the final Debtor KYC visual corrections and explicitly authorized publication. PR #555 merged into main at `ae91320849553badb36ced3c52f8c42438efab78`; accepted client `11ba20497badae5144680370c866e3b8ac050427`, exact-blob WP10 safeguard correction `f4ec13a39885eaad970dd2c7a84ebae510296404`. All final hosted gates passed: EI/C1 [46195929175](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/46195929175), WP10 [46195929244](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/46195929244), PEC [46195929163](https://github.com/Brahmadathanu/sasv-workspace-dev/actions/runs/46195929163). Five approved page-local blobs are pinned; no protected-path exception widened. Asset pins `ei-r8-kyc-7` / `kyc=7`. Dropdown reconciliation preserves native select nodes and removes explicit refocus; Add Record has responsive inline plus SVG. Physical native picker behavior was owner-accepted, not independently reproduced by automated tests.

Server PRs #552 and #556 are already merged and deployed. State contract: [STATE_SORTING_CLIENT_CONTRACT_20261128.md](STATE_SORTING_CLIENT_CONTRACT_20261128.md). Production hosting and installed-PWA signed-in smoke remain to be recorded separately: merge is confirmed, live deployment is not asserted by this receipt. No Electron release, Sales Viewer retirement or backfill performed. Remaining R8 acceptance checkpoint 3/10 (whole programme, not Debtor KYC). Next: live PWA receipt; governed debtor data backfill (official districts, operational coverage, areas, classifications, profiles, identities/aliases and commercial terms supported by authoritative sources); remaining lens acceptance; consolidated Electron v6.6.2; separately gated Sales Viewer retirement and database cleanup.

## Final placement and Finance export refinement

Client-only, on branch `claude/ei-r8-kyc-placement-export` from the merged PR #555. Assets are versioned `ei-r8-kyc-8` and `ei-debtor-workspace.js?kyc=8`.

- **Debtor KYC control.** It moved from the Finance toolbar to the module header, immediately before Refresh. It has a solid accent fill, the card icon and the label on desktop, and is icon-only below 640 px with the accessible name and tooltip kept. It is available on every lens for executive access and hidden otherwise. It opens the same modal over the active lens without changing the hash, filters or scroll position, and focus returns to it on close. The Management Alerts deep link and the `#finance/debtor-kyc` route are unchanged.
- **Financial context.** The register rows and phone cards no longer show bills or signed outstanding. The nested profile shows a read-only summary under the identity section: **Signed outstanding** and **Bills**, with "None outstanding" for historical accounts without bills. It reads the same register row the profile was opened from, so current and historical amount semantics are unchanged, and it also works after registering an unmapped ledger. Nothing is stored with the confidential profile, and `ei_debtor_profile` is still called with `p_id` only. Name and balance sorting, filters and paging are unchanged.
- **Finance Export.** It moved out of the filter drawer to the former KYC position beside Ageing, in the info colour with a download icon and label, and is icon-only below 640 px. It runs the same export: current filters, classification dimensions including State, ageing selections and canonical bill pages. Its status line sits under the toolbar. The bill drill-down export is unchanged.
- **Tests.** The Debtor KYC browser suite covers header placement, any-lens opening, state restoration and the hidden control for denied users. It also covers register rows without amounts, the profile summary in historical, zero-bill and outstanding scopes, and the filtered export, on Chromium and WebKit. The WP10 gate pins the five exact client blobs for this branch.
