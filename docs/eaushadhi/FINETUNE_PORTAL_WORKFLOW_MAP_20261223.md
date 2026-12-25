# E-Aushadhi portal orientation, workflow map and fine-tuning proposals (23 Dec 2026)

Working document for the interactive fine-tuning on `claude/eaushadhi-live-finetune`. Portal facts below were **observed on the live portal** (manufacturer account, read-only navigation: no Save, Update, Delete, Submit or Reset was pressed; credentials never seen). Items marked *(assumed)* are not portal-observed.

## 1. What the portal actually looks like (observed)
Top menu: Dashboard, Fresh License, Profile, Legacy, Certificate, Additional TP, Additional Product, Surrender Application, Amendment Application. Dashboard shows application counters (In Draft / Under Scrutiny / Approved / Referred Back / Rejected). Session expires after 30 minutes. Our module covers the **Legacy** route only.

**Legacy licence list** (`/admin/legacydataview`): one row per licence (Old licence no., Type, Form no., Issue/Valid dates, Status e.g. *Referback*). Row actions, left to right: Edit, **Q.C Section**, **TP/Expert**, **Products**, **Qc Register**, Constitution, Refer Back, Delete, Action (Comply). Portal note: "For License Submission TP/Expert and QC Section is Mandatory." Everything is reached from this one row: there is no direct URL into a product (a direct address returns HTTP 400); product screens carry a per-licence token.

| Portal screen | Route | What it holds |
|---|---|---|
| Licence-level **Q.C Section** | `/admin/addqc` | Quality Control **In** and/or **Out** (checkboxes). In requires TPs for MFG (Rule 85(E)) and QCL (Schedule M-I 4.2: chemist, ASU expert, botanist); Out requires the MFG technical person. |
| **Add Product** (Product Details) | `/admin/addproductforlegacy` | Form on top, table of the licence's products below (Edit, Composition, Refer Back, Delete, Preview, Action = **Submit**). |
| **Add Composition** | `/admin/addcomposition` | Per-product ingredient form plus table of saved ingredients (Edit, Delete). |
| **Q.C Register** | `/admin/addQCRegister` | Licence-level form plus table of registered QC rows (Edit, Delete). |

**Product Details fields** (red asterisk = mandatory as displayed): Product Name\*, Type\* (8 values: Ayurvedic / Siddha / Sowa Rigpa / Unani x Classical / Proprietary), Category/Dosage Form\* and Sub Type\* (both empty until Type is chosen: **cascade from Type**), Permission Purpose\* (Regular / Export Only; a Country Applicable All/Selected and Select Country pair is hidden and presumably appears for Export Only *(assumed)*), Remarks (optional), Composition Title\* (hint "Each Gram Contents"), **Approved Product Copy\*** (the only file upload on this form), Drug Categories Based On Pharmacological Actions\* (multi-select, 39 values, "Office use only"), Diseases and Conditions\* (free text, "Office use only"), "Contains Bhang/Apheem(Opium)/Other Narcotics/Schedule E-1/Self-generated alcohol?"\* Yes/No (Yes reveals a choice among three), **Shelf Life in Month\*** as a two-option radio: "Regular as per clause" / "Apply for access of shelf life", annotated "used for official information, not for verification".
**Composition fields:** Ingredient Type\* (23 values), Ingredient Name\*, Botanical Name\* (plants only, else "-"), Form of Ingredients\* (28 values), Reference\* (empty until another field is set: dependent list; observed value "Sahasrayoga"), Part Used\* (51 values; "-" for non-plants), Quantity\*, Measuring Units\* (18 values).
**QC Register fields:** Product Name\* (picker), Testing Protocol\* (3 and 6 month accelerated stability, Real Time Stability, Others with a free-text box, N/A), Study Start Date\*, Study End Date\*, Shelf Life (read-only, filled by the portal), Batch No\* (all study batches), Report Date\*, Test Report\* (file), Quality Control\* In/Out; for **Out** a Lab Name list appears.

**Observed, important for our design**
1. **Owner correction (23 Dec):** the portal's QC Register has a mandatory **Test Report** file upload, and that report is the shelf-life evidence the portal takes. Karpooradi Thailam's row already carries one. So the shelf-life evidence belongs to the **QC Register step** (test report per study), not to a separate document step; the Product Details form's only upload is the Approved Product Copy. Our "shelf-life supporting PDF" (A1) should therefore be presented as the QC test report for the QC Register entry, and the Documents area should group files by the portal step they feed (Product Details: approved copy; QC Register: test report).
2. Classical vs Proprietary is **not a different workflow** in the portal: it is the **Type** value (and drives the Category list). The same three screens apply.
3. The portal accepts QC rows per **licence**, picking the product; our QC lane is currently limited to one product.
4. Portal list screens are the only completion evidence the portal gives: there is no "complete" badge per product, only rows present or absent and the licence status.
5. Validation messages and completion indicators were not exercised (that would require submitting).
6. Incidental sighting (not a reconciliation): the QC Register list currently shows one row for Karpooradi Thailam whose visible values equal our frozen payload (protocol, dates, batches, shelf life 36, Out, laboratory, report attached). The formal Product 262 reconciliation stays parked.

## 2. Portal-to-application workflow map
Logical portal order for one product: (licence QC Section and TPs already in place) -> **Product Details** (needs Type before Category/Sub Type; needs approved copy file) -> **Composition** (ingredient rows; Reference list depends on prior choices) -> **QC Register** (needs the product to exist; test report file; Out needs lab).
Our module order today: Overview, Licensed Products, Terminology, Review, Portal Worklist, Outstanding Requirements, Activity; inside a product: Overview, Product Details, Composition, Pharmacological Action, QC Register, Documents, History, Readiness.
Gaps against the portal (for discussion, section 9 order):
- Pharmacological Action is a field of the portal's Product Details form, not its own screen; our separate tab splits one portal form in two.
- Documents tab mixes the portal's Approved Product Copy (a Product Details field), the QC test report (a QC Register field) and an internal-only shelf-life evidence item.
- Terminology (reference dictionary) is a separate top-level page; in the portal it surfaces as dropdown values inside Composition (Ingredient Type, Form, Reference, Part Used, Unit). It is rightly a management area, but product screens should show the portal's dropdown value next to each of our source words.
- Review / Portal Worklist / Outstanding Requirements / Activity overlap as "lists of products needing something". Candidates to merge into one filtered Licensed Products view (see 5).

## 3. Executive Intelligence parity (measured on the rendered EI fixture)
- Rail (`nav.ei-rail`, CSS inline in `executive-mis-dashboard.html`, **not a shared file**): width 104 px at x=16, 8 px 6 px padding, background `--sasv-action-primary-active` (rgb 13,77,70), radius 8 px, shadow `0 1px 2px rgba(15,40,42,.05)`, own scroll (`overflow:auto`). Item `.pill`: column, 90x58 px, icon 20 px above a 13 px label (weight 500, selected 600), gap 4 px, padding 8px 2px 6px, radius 6 px; selected = 24% white fill + 3 px white bar at the left edge; hover = 12% white; label colour 82% white; focus ring 2 px white. Narrow screens: rail collapses to 52 px icon-only with a toggle that opens a 244 px overlay with scrim; smallest widths hide the rail and use a lens selector.
- E-Aushadhi today: light rail, icon-only with a "Show section names" button; different width, colours and behaviour. Not parity.
- Hierarchy in EI: rail (lens) -> tinted tab strip with labelled groups ("ANALYSE | Stock, Analysis", "REVIEW | Exceptions") -> filter/search bar and KPI chips -> table. The lens name is not repeated as a heading inside the content; the page header carries only the module title, subtitle and action buttons (Refresh, freshness, HOME).
- Proposal: because EI's rail CSS is page-local, extract it unchanged into one new shared stylesheet used by E-Aushadhi, and leave Executive Intelligence untouched until its owner approves switching it to the shared copy. No second visual variant.

## 4. Redundancies found so far
- Header "Reference Dictionary" button duplicates the Terminology page (remove; keep contextual terminology actions).
- Content headings that repeat the selected rail item ("Licensed products", "Outstanding requirements", "Programme overview", "Activity", "Review").
- Two "Refresh" buttons (header icon and per-page).
- Portal Worklist legacy chips duplicating programme statuses with different meanings.

## 5. Proposed Overview (management dashboard): for your agreement before building
Top row (exclusive programme statuses, one product counted once, each tile opens the Licensed Products list pre-filtered): **In scope** (931) · **Needs preparation** · **Awaiting verification** · **Awaiting approval** · **Ready for portal entry** · **Needs attention** (identity, portal outcome to reconcile, changed after approval) · **Completed on portal**. A single stacked bar shows the same exclusive split; no percentage is shown except "completed on portal x of 931".
Second row: **Progress by stage** (Product Details / Composition / QC Register: prepared, verified, approved, on portal) as a small table, labelled as overlapping.
Third row: **Top outstanding requirements** (top 5, each opens the filtered list) and **By system and class** (4 rows, with Needs preparation and Completed columns).
Removed from the dashboard: run counts, "Products with a portal run in progress", technical codes, the three-way "ready" explanation paragraph (replaced by one-line tooltips).
Data: the existing programme summary RPC only (no new RPC).

## 6. Proposed responsibilities (matrix for your approval: not implemented)
Existing architecture (inspected): one SASV-wide module permission `module:e-aushadhi-automation` (can_view / can_edit, assigned in the Admin Console via `permission_targets` and `user_permissions_canonical`; 4 users hold it today: 3 edit, 1 view) and an e-Aushadhi-specific audited table `regulatory.eaushadhi_role_grant` with roles VERIFIER and APPROVER (2 active each), managed by `rpc_eaushadhi_role_grant_set_v1`, enforced in the verify/approve RPCs for four-eyes. **Every preparation write today needs only module edit**, so a user who may upload a PDF can also change a formula. Recommended path (reuse, no parallel system): keep module view/edit as the entry gate and **extend the existing role-grant vocabulary** with preparation responsibilities, enforced inside the same server RPCs that already call `rpc_eaushadhi_require_permission`. One bounded server proposal would follow your approval.

| Action | Observer | Details prep | Composition prep | Documents | QC prep | Terminology | Verifier | Approver | Portal operator | Programme admin |
|---|---|---|---|---|---|---|---|---|---|---|
| View everything | x | x | x | x | x | x | x | x | x | x |
| Prepare stage rows (seed) |  | x | x |  | x |  |  |  |  | x |
| Edit Product Details, pharmacological action |  | x |  |  |  |  |  |  |  |  |
| Edit composition lines and options |  |  | x |  |  |  |  |  |  |  |
| Register / replace documents |  |  |  | x |  |  |  |  |  |  |
| Trusted byte check of a document |  |  |  | x |  |  | x |  |  |  |
| Edit QC preparation, reserve/upload QC report |  |  |  |  | x |  |  |  |  |  |
| Manage reference terms and mappings |  |  |  |  |  | x |  |  |  | x |
| Verify a section (not the same person who saved) |  |  |  |  |  |  | x |  |  |  |
| Approve a section (a different person) |  |  |  |  |  |  |  | x |  |  |
| Run portal worker steps (Electron only) |  |  |  |  |  |  |  |  | x |  |
| Grant or revoke responsibilities |  |  |  |  |  |  |  |  |  | x |

Rules kept: four-eyes (verify by someone other than the saver; approve by someone other than the verifier), document registration is not regulatory verification, portal execution stays Electron-only, native Save/Submit restrictions untouched. Open questions for you: may the same person hold Details and Composition (suggest yes), and should Byte check sit with Documents or only with Verifier (suggest: both may run it, it records a fact, not an approval).

## 7. Known inconsistencies: diagnosis so far
- **Product 148 "Prepare the source data"** (genuine, wording misleading): the server's next action is `PREPARE_SOURCE_DATA` whenever Product Details, Composition or QC is not fully prepared. For 148 the product review and 13 composition rows exist but are not complete (2 lines with selections), no pharmacological action rows exist, and the QC section has no source (`NO_SOURCE`). The client text "Create the review rows for this product from its verified source" describes only the seeding step. Fix (client wording and per-stage detail, no suppression): title **Complete the data preparation**, detail built from the stage preparation states already in readiness (for example "Product Details: in preparation · Composition: in preparation · QC Register: no source"); keep the seeding wording only when the stage state is `NOT_STARTED`.
- **Portal Worklist chips** (To verify 435, Needs fix 51, Needs data 440, Awaiting approval 4, Ready for portal 0, Review done 1): to be traced in the next step (legacy review checklist, separate from programme status). Proposed outcome: retire the chips and the "older checklist" column and make Portal Worklist a filtered view of the canonical inventory (status "Ready for portal entry" and "In portal"), so one source of truth remains.
