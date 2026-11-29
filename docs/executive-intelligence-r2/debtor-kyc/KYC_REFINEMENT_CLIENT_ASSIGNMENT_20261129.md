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

### KYC display and editor
- Display readable mixed-case business/display name where server provides one; preserve exact ledger source identity and alias matching. Preserve acronyms, initials, GSTIN case; no client-only title-case transformation of canonical data.
- Add address_line_3 when canonical server contract lands; read/save independently of locality. Preserve source line boundaries, don't split existing user data heuristically. Existing RPC names and permissions unchanged; profile view/editor parity. Verify save roundtrip for all three lines, NULL, revisions and readonly.
- Show classification completeness, lifecycle and verification separately; imported Tally data is not independently verified. Do not label ACTIVE as verified.

### Server/data dependency
ChatGPT owns canonical cleanup and schema/RPC changes. Current verified production: 1,858 profiles, 1,370 active, 488 drafts, 487 REVIEW flags, 1,494 classifications. Source GrpSum.xlsx retains all three original address lines. Resolve only evidence-supported classification/verification; leave unsupported cases for manual review. No PII in repo. Await canonical address_line_3 server receipt before final client acceptance. Keep existing client working until then.

### Delivery
Consolidated bounded branch/PR with focused automated tests, fixture screenshots 320/390/768/1440 and authenticated production smoke after approval. No Electron release before full acceptance. Report changed files, tests, unresolved blockers and exact head.
