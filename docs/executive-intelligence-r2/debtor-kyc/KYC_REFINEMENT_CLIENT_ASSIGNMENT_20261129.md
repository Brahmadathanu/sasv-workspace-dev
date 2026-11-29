# R8 Debtor KYC refinement — owner requirements, 29 November 2026

## Client bulk package (Claude; combine with approved Sales Performance client work)

Do not publish/release before owner acceptance. Preserve accepted PR #557 shell, permissions, existing canonical RPCs, infinite scrolling, shared typography and phone cards. No Sales Viewer retirement or unrelated edits. Confirm latest main and server contracts before work.

### Finance filter drawer
- On ordinary wide desktop/tablet widths use a compact responsive multi-column grid for Region, Godown, State, District, Area and Debtor Type; single column only when narrow. Preserve shared filter drawer style and no overflow at 320/390/768/1440px.
- Enable classification inputs only when account group is Debtors. On switching to Creditors or combined/all accounts clear incompatible classification values atomically and omit classification args; disabled controls cannot affect results.
- Apply each selection immediately, reset paging, refresh matching data and row count; cancel/ignore stale requests. Preserve cascade Region → Godown → State → District → Area and independent type. Reset incompatible descendants on parent changes; use active masters, existing server validation and canonical RPCs only.
- Remove Apply Classification. Clear all resets drawer selections to defaults, including classification and other drawer filters; preserve unrelated sort/search unless they are drawer selections. No duplicate fetch storms.
- Place accurate total matching row count inline in existing toolbar/heading; no extra vertical band. Update with every filter/search change, not number loaded. Define count as party rows for party lists, bill rows for bill lists; never fake total from first page. If canonical contract lacks total, coordinate a single server extension. Loading/error state must not display stale count as current. Do not change unrelated PEC conventions.
- Tests: all/debtors/creditors switching, cascade reset, immediate refresh, clearing, race handling, count across paging, permissions, phone/desktop, keyboard/focus and no overflow.

### KYC display and editor — superseding address-line-3 proposal

- The owner explicitly rejected a third address line and automatic business-name case correction. Canonical profile has exactly two address lines, locality, postal code, state, country, phone, alternate phone, email, GSTIN, contact person, notes, verification and lifecycle. Do not send, display or persist address_line_3.
- Preserve exact original ledger/business name capitalization, abbreviations and initials. Display business_name as returned by canonical server display_name; never title-case it in client. Business name remains editable by authorized KYC editors; source ledger identity and alias remain immutable by profile editing.
- Place premises and supplementary/post-office address in lines 1/2; use dedicated locality, PIN, state, country, contact and GSTIN fields. Do not infer or discard ambiguous information. The server redistribution is complete; don't implement another heuristic bulk rewrite in client.
- PIN: text input with numeric keyboard, strip spaces/hyphens, six digits beginning 1–9; optional NULL. Phone and alternate phone: tel input, remove spaces/parentheses/dots/hyphens, optional leading +, 7–15 digits; reject repeated-digit placeholders. Email: email input, trim, preserve local-part case, lowercase domain, basic email syntax. GSTIN: uppercase, strip spaces, 15-character structural and checksum validation. Recognized state names canonicalize; India canonicalizes. Optional fields normalize blanks and applicable NA/NIL to NULL. Preserve existing allowed verification values and revisions.
- Show field-specific validation messages without losing unsaved edits. Server remains authoritative; surface 22023 validation errors inline, preserve stale-revision handling and independent permissions. Test normalized input roundtrip, invalid fields, clearing optional fields, name acronym preservation, read-only vs full-use accounts, existing save and profile register 403 regression. Profile editor and read-only view must match canonical contract.
- Show classification completeness, lifecycle and verification separately; ACTIVE does not mean independently verified contact ownership.

### Server/data dependency — ready

Live migration 20261129085156_ei_r8_kyc_structured_fields removes address_line_3 after guarded source-backed redistribution; existing save/profile RPCs remain canonical. Register display_name and total_rows remain available. Five database format constraints validated; authorized save and six negative field tests passed in rollback rehearsal and post-deployment. 1,858 profiles, 1,422 active, 436 drafts, 493 REVIEW flags; 1,633 classifications, 1,498 PINs, 1,390 localities, 1,660 states. Names restored to exact ledger capitalization. No PII committed to repository. Existing Finance filter requirements above remain unchanged. No dependency on a third address field or additional schema migration for these controls.

### Delivery
Consolidated bounded branch/PR with focused automated tests, fixture screenshots 320/390/768/1440 and authenticated production smoke after approval. No Electron release before full acceptance. Report changed files, tests, unresolved blockers and exact head.

### Classification Master compact selector — additional owner requirements
- Remove visible `Master` label above master-type dropdown; retain accessible name via aria-label or equivalent.
- Align master selector and existing + Add Record button in one compact row with identical control heights. Preserve icon-only mobile Add Record and existing permission gating.
- Fix clipped green focus outline at narrow viewport edges: constrain flex child with min-width:0 and appropriate inset spacing/outline offset; do not suppress keyboard focus indication. Test focused dropdown and opened popover at 320/390/768/1440px, no horizontal overflow or clipped focus ring.
- Treat this as part of consolidated Claude UI package, not separate release.
