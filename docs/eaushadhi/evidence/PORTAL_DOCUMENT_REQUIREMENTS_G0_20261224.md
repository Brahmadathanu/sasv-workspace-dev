# G-0 portal evidence: document requirements (read-only observation)

Date: 2026-12-24. Portal: https://www.e-aushadhi.gov.in (Manufacture, Ayurveda/Unani/Siddha/Sowa Rigpa), signed in by the owner; no password, token or session value was read or stored. Licence observed: the legacy licence `61/25D/1989` (one product, Karpooradi Thailam, type *Ayurvedic Proprietary Medicine*).

**Method and limits.** Page DOM and the portal's own client-side scripts were read (file input attributes, labels, validation code, option lists). Nothing was saved, submitted, uploaded or edited; no file control was used; no form value was entered or changed (the Type drop-down was opened once on 2026-12-24 earlier in the session and closed with Escape; this audit selected nothing). Every statement below is **client-side behaviour visible in the delivered page code** unless marked otherwise. Server-side validation (the portal may enforce more or different rules) is **not observable without submitting** and is listed in P-U.

## Layer 1 - Portal behaviour (observed)

### P-1 Add Product (`/admin/addproductforlegacy`)

| Control | Observation |
|---|---|
| Approved Product Copy (`#uploadAttachment`) | Label `Approved Product Copy*`; single file; `accept=".pdf,"` (PDF only); the only governed file control on the form (a second hidden `#applicantFile` "Document" is used by another action, also `accept=".pdf,"`). |
| Mandatory | Script: `CheckNullorBlank('uploadAttachment')` on add; no condition on product Type. |
| Size limit | `file.size > 2 * 1024 * 1024` is rejected with "Approved Product Copy File limit is 2 MB." (also `img_size = 2097152`). |
| Filename | No filename rule applied on this page. A helper `isValidFileName` (`/^([a-zA-Z0-9.]+)$/`, i.e. no underscore or hyphen) exists in `CommonValidation.js` but **is not called** by this page's script. |
| Shelf life | Two different controls, by Type: **Classical** (4 systems x Classical): radio `shelfmonth` "Regular As Per Clause" / "Apply for access of shelf life", labelled "(This data is used for official information, not for verification)", **mandatory** (alert "Please Select Shelf month"). **Proprietary** (4 systems x Proprietary): the radio is hidden and no shelf-life input is shown on this form (the numeric `month` input exists only for the Homoeopathy purpose). |
| Type options | 8: Ayurvedic / Siddha / Sowa Rigpa / Unani, each Classical or Proprietary Medicine. |
| Other mandatory fields | Product Name, Type, Category/Dosage Form, Sub Type, Permission Purpose, Composition Title, Drug Categories (pharmacological actions), Diseases and Conditions, Contains (Bhang/Opium/...) Yes/No. |

### P-2 Q.C Register (`/admin/addQCRegister`)

| Control | Observation |
|---|---|
| Test Report (`#upload_document`) | Label `Test Report*`; single file; **no `accept` attribute** (no client type restriction). |
| Mandatory | On *add*: "Please Upload Test Report" if blank. **Exception:** when Testing Protocol = `N/A`, the Study Start/End, Duration, Batch No, Report Date, Test Report and QC "In" controls are **disabled** (no report, no study data are entered). |
| Size limit | `file.size > 2 * 1024 * 1024` rejected: "Test Report limit is 2 MB." |
| Filename | No filename rule applied on this page. |
| Testing Protocol options | `(3) Month Accelarated Stability` and `(6) Month Accelarated Stability` (both carry class `stabilityhide`), `Real Time Stability`, `Others` (free text, max 125 characters), `N/A`. |
| Classical vs Proprietary | On choosing a product whose option attribute `data-classical = true`, the `.stabilityhide` options (the 3- and 6-month accelerated protocols) are **hidden**; Real Time, Others and N/A remain. Proprietary products see all options. |
| Shelf life | Field "Shelf Life of Product In Month"; fixed automatically for accelerated protocols (3-month -> 12, 6-month -> 24, disabled), entered for Real Time/Others, "greater than 1 month" rule. |
| Batch numbers | One field listing all study batch numbers in a single row (Karpooradi's row: 7 batch numbers). |
| Quality Control | In / Out; Out requires an approved laboratory (Form 48) and organisation. |
| Existing row (Karpooradi Thailam) | Protocol "Cross Sectional Approach (API Vol VIII ...)" (Others), start 01-10-2021, end 04-01-2025, shelf life 36, report date 04-01-2025, QC Out, lab HARIDEV FORMULATIONS; the Test Report cell renders an empty string in the table text (an attachment control, not readable as text). |
| One row per product? | The product picker (`getProductName`) returned **no products** for this licence, whose only product already has a QC row. This is consistent with one QC row per product but **does not prove it**: the same would occur if the picker lists only products without a row; the licence has no second product to compare. |

### P-3 Not present on the portal

No shelf-life *support document* control exists on Add Product or on the QC Register for the Proprietary product observed. The only files taken for a product are the **Approved Product Copy** and the QC **Test Report**.

### P-U Not observable without submitting or uploading

Server-side file type check (including whether non-PDF test reports are accepted), server-side size limit (client enforces 2 MB), filename restrictions (the unused helper suggests alphanumerics and dots only; if applied server-side, underscore-bearing canonical names would be rejected), whether more than one QC row per product can be saved, the Fresh License "Attachments" step (no fresh application in this account), and whether `N/A` is accepted for any product class on submission.

## Layer 2 - Statutory / regulatory

**Statutory source: none supplied yet.** Superseding A1 rests on the owner determination below (Layer 3) pending the citation. Required from the owner or regulatory affairs, as audit trail: the rule or notification text and source establishing (a) whether a stability study/test report is required for Classical products, for Proprietary products, or both, and (b) whether any additional shelf-life document beyond that report is required for Proprietary products. Portal behaviour in Layer 1 is not offered as regulatory proof.

## Layer 3 - Internal decisions

**Owner determination, 2026-12-24 (stated in the working session): only Proprietary products require a stability report.** Consistent with, but not proved by, the Layer 1 observations (accelerated protocols hidden for Classical; `N/A` protocol offered). Supersedes A1; see plan section 16.

Context:

A1 (Proprietary: approved copy + separate byte-verified shelf-life support document; Classical not blocked), A2 (Product Details, Composition and QC Register mandatory for every licensed product, no NOT_APPLICABLE), and the 23 Dec owner correction (the portal's Test Report is the shelf-life evidence).

## Consequences recorded for the plan (not yet applied)

1. **File size:** both portal uploads are limited to **2 MiB (2 097 152 B)** at the portal. The governed limit for stability reports and approved copies should be **2 MiB in every layer** (client, RPC, Edge, storage/bindings). Today: reports 2 MiB (Electron, client, byte-check, binding) but registration RPC 20 MiB and bucket 20 MiB; approved copy has no 2 MiB check (RPC 20 MiB path only).
2. **File type:** the portal's Approved Product Copy control is **PDF only**; the module accepts PDF, JPEG and PNG for approved copies. Governed approved copies should be restricted to PDF unless the portal is shown to accept images.
3. **Classical vs Proprietary:** the portal itself distinguishes them (shelf-life radio for Classical; accelerated protocols hidden for Classical). It offers `N/A` protocol (no study, no report) to both. A2 is stricter than the portal; whether `N/A` is lawful for either class is a regulatory matter (Layer 2). Therefore no Classical requirement is added and no shelf-life blocker is removed yet.
4. **Multiple studies:** the portal row holds several batches of one study, and one row per product is suggested. The module's multiple preparations per product remain valid internally; how several internal studies map to one portal row needs the owner's rule and, ideally, confirmation on a licence with several products.
5. **Filename:** the canonical `EAUSHADHI_P..._..._V..` names contain underscores. The portal helper (not used on these pages) would reject them if applied server-side. Recommend a controlled, owner-authorised check before the first live upload; the module should upload under a portal-safe name only if the portal is shown to require it.
