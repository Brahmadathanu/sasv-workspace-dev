# E-Aushadhi native preparation — proposed responsibility assignment and transition (FOR OWNER APPROVAL — NOT APPLIED)

Status: **proposal only**. The migration `20261223210000_eaushadhi_native_manual_preparation.sql` creates **no** role assignment and ships with
responsibility enforcement **OFF**. Nothing in this document has been executed against any database. Every statement below needs the owner's
explicit approval and is to be run by the owner (or by me on the owner's instruction) only after the migration has been deployed.

## 1. The roles

| Role | What it permits (when enforcement is on) | Granted by |
|---|---|---|
| `ADMINISTRATOR` | Grants/revokes the five editor roles; switches enforcement; runs the legacy bulk path | owner-approved service-role SQL only (never an RPC) |
| `PRODUCT_DETAILS_EDITOR` | Product Details, classification, pharmacological action, portal text, dossier portal fields and their reopen RPCs | Administrator |
| `COMPOSITION_EDITOR` | Add/edit/remove composition lines, select an existing ingredient identity, line reviews, source-line corrections/issues/bulk reference | Administrator |
| `DOCUMENT_EDITOR` | Supporting-document and approved-product-copy registration, byte verification, evidence storage writes | Administrator |
| `QC_EDITOR` | QC preparation save/reopen, QC report reserve/register, QC byte verification | Administrator |
| `TERMINOLOGY_EDITOR` | Create shared terminology and identities (reference works, aliases, portal-mapping drafts, portal vocabulary capture, ingredient identity) | Administrator |
| `VERIFIER` / `APPROVER` (existing) | Verification and approval (four-eyes unchanged); `APPROVER` also opens a controlled revision and, once enforcement is on, promotes | Approver |

Selecting an **existing** identity is a composition act (`COMPOSITION_EDITOR`); **creating or modifying** a shared identity or terminology is a
`TERMINOLOGY_EDITOR` act. A document-only employee is denied Product Details, composition, classification, pharmacological action, QC and shared
terminology (suite 18 proves this under real role contexts). Module edit access (`module:e-aushadhi-automation`) stays necessary but is no longer sufficient.

## 2. Proposed assignment (owner to name the people)

I deliberately do not guess who does what. The owner supplies the mapping; the table shows the shape I recommend, mirroring the stated staffing
(ordinary non-technical Production, QC and Regulatory staff):

| Team | Proposed responsibilities |
|---|---|
| Regulatory (preparers) | `PRODUCT_DETAILS_EDITOR`, `COMPOSITION_EDITOR`, `DOCUMENT_EDITOR` |
| QC | `QC_EDITOR` (+ `DOCUMENT_EDITOR` if they register their own reports) |
| Production (composition knowledge) | `COMPOSITION_EDITOR` only |
| One or two named stewards | `TERMINOLOGY_EDITOR` (kept narrow: shared terminology is shared by every product) |
| Existing verifiers / approvers | unchanged `VERIFIER` / `APPROVER`; keep verifier ≠ preparer per product (four-eyes) |
| Owner / one backup | `ADMINISTRATOR` |

Rule of thumb enforced by the database, not by process: nobody grants themselves a role (`SELF_GRANT_NOT_ALLOWED`), only an `APPROVER` grants
`VERIFIER`/`APPROVER`, only an `ADMINISTRATOR` grants the five editor roles, and `ADMINISTRATOR` cannot be granted through any RPC.

## 3. Transition procedure (each step needs the owner's approval)

0. **Deploy** the migration (owner-controlled; not done). Enforcement is OFF, so supported PWA/Electron clients keep working exactly as today.
1. **Seed the administrator** (service role / SQL editor; the only place `ADMINISTRATOR` can be created). `granted_by` must differ from the user:

   ```sql
   insert into regulatory.eaushadhi_role_grant(user_id, role, note, granted_by)
   values ('<OWNER_USER_UUID>', 'ADMINISTRATOR', 'Owner-approved initial administrator', '<EXISTING_APPROVER_UUID>');
   ```

2. **Grant responsibilities** as the administrator through the client/RPC (audited):

   ```sql
   select public.rpc_eaushadhi_role_grant_set_v1('<USER_UUID>', 'PRODUCT_DETAILS_EDITOR', true, 'note');
   -- repeat per person and role: COMPOSITION_EDITOR, DOCUMENT_EDITOR, QC_EDITOR, TERMINOLOGY_EDITOR
   ```

3. **Dry check** (read-only): every person should see their roles in `rpc_eaushadhi_my_roles_v1()`; `responsibility_enforced` is still `false`.
4. **Switch enforcement on** (administrator; refused automatically until each of the five editor roles and `APPROVER` has an active holder):

   ```sql
   select public.rpc_eaushadhi_responsibility_enforcement_set_v1(true, 'Owner-approved move to responsibility-based preparation');
   ```

5. **Observe** a short period. Denials surface as `RESPONSIBILITY_ROLE_REQUIRED: this action needs the <ROLE> responsibility` (classified as a permission error).
6. **Rollback** at any time, no data change: `select public.rpc_eaushadhi_responsibility_enforcement_set_v1(false, 'Rollback of the responsibility transition');`

Every change of the switch and of any grant is recorded in `regulatory.audit_event`.

## 4. What I did not do

No role assignment, no enforcement switch, no production read-write of any kind. Production was read with SELECT only (earlier contexts) to confirm shape.

## 5. Audit addendum — separation rule and final operating state

- **One rule** (`regulatory.eaushadhi_responsibility_allows_v1`): with enforcement ON, a preparation action needs the matching editor role; ADMINISTRATOR does not imply preparation. The former "verifying" APPROVER bypass is removed, so a verify flag on a row-level save does not authorise preparation. A VERIFIER-only user can verify through `rpc_eaushadhi_verify_product` without any preparation role; four-eyes (approver ≠ preparer, `granted_by <> user_id`) is unchanged.
- **Transition (bounded):** enforcement OFF is only the pre-assignment state for PWA/Electron 6.9.0. Final operating state is **ON, permanently**. After roles are assigned and the owner switches it on, a later migration removes the OFF branch so there is no standing alternative permission model. Nothing is assigned or switched on by this branch.

## 6. Closure review (2026-12-24) — ordering and final state

- Ordering is fixed: **migration -> BOTH Edge functions (`eaushadhi-qc-report-verify`, `eaushadhi-support-doc-verify`) -> owner-named role assignment -> enforcement ON.** The live Edge sources do not call the responsibility wrapper; the SQL recorders now check the actor's responsibility at the recording step too (QC_EDITOR for the QC report recorder, DOCUMENT_EDITOR for the document recorder), so a revocation between the pre-check and the record is honoured.
- Role assignment is a separate, owner-named operation (one grant per person and role, audited). Enforcement can only be switched on when every responsibility has at least one holder.
- **Enforcement OFF is a bounded compatibility state** for PWA and Electron 6.9.0 until roles are assigned. The permanent operating state is ON. The complete step list, deployment route and rollback plan are in `NATIVE_PREPARATION_CUTOVER_AND_ROLLBACK_20261224.md`.
