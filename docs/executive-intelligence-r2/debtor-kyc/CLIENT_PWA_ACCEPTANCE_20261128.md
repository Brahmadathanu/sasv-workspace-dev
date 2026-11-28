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
