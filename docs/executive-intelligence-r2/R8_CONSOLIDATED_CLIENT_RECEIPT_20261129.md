# R8 consolidated client package — receipt (29 November 2026)

Client only. Base: main `e799bfb` plus the Sales Performance R8 Phases 1–3 implementation from `claude/intelligent-euler-9hsk7l` head `7a3c6f7` (draft PR #559), merged as the Sales baseline and **not reimplemented**. No migration, RPC, permission, service worker, Electron or Sales Viewer change. Nothing is published or released; owner acceptance is pending.

## Permission-aware client
- One permission input: `supabase.rpc("ei_capabilities")` (new `public/shared/js/ei-capabilities.js`, pure). `get_user_permissions` and `ei_sales_access` are no longer used. Anything missing, malformed or not strictly `true` is denied; without EI entry nothing else is honoured.
- Read at sign-in/session restore (fails closed on any error), on Refresh, on return to the tab (`visibilitychange`/`pageshow`, 20 s throttle), on `online`, on an auth-state change (account switch/sign-out) and after any `42501`/403 from a request (coalesced). A later read that merely fails keeps the previous grant (the server still enforces every request).
- A change discards locally retained data for lost rights (lens lists, summaries, caches, dialogs, KYC workspace), invalidates in-flight work, lands on a permitted lens or the denied state, and reloads only what is permitted. A grant appears on the next re-read without a page reload.
- Navigation, hash/deep links, keyboard tab order, Overview links, network calls and refresh all follow the effective capability. Overview shows only authorised source sections (finance, sales, materials, finished goods, production) and narrates only those; a denied section is absent, never zero. Finance-only readers get their position from `v_mis_financial_position` (the executive summary needs Overview). Freshness reports only what is authorised.
- Alerts need the Alerts lens; deep link to KYC only when the server sends it and KYC view is effective; no acknowledgement UI (`alert_handling_supported:false`). No geographical permission claims.
- Export: control only with `controls.finance_export`; every dedicated export page sends `p_export: true`, drill-down keeps the default.
- KYC-only entry: no Finance or lens needed; a plain Debtor KYC home opens the workspace. Rights are separate: KYC profile edit; lifecycle/verification (`controls.debtor_lifecycle`); master; identity/aliases; audit; commercial; balances (`controls.debtor_balance`: scope, balance sorts, signed outstanding and bill count; never `0` for a NULL).

## KYC and Finance refinements
- Exactly two address lines; no `address_line_3` read, sent or shown. Business names are shown (`display_name`, ledger name beneath when different) and saved exactly as typed.
- `public/shared/js/ei-debtor-fields.js`: PIN (six digits, 1–9 first, spaces/hyphens stripped), phone/alternate (7–15 digits, optional +, separators removed, repeated-digit placeholders rejected), email (trim, local part kept, domain lower-cased), GSTIN (upper case, 15-character structure and checksum), state and country canonicalisation, blanks and NA/NIL to NULL. Inline messages with `aria-invalid`/`aria-describedby`; edits are never lost; server 22023/23514 naming a field is shown on that field; stale revision flow unchanged. Lifecycle, classification completeness and verification are shown separately, with the note that Active is not verified contact ownership.
- Classification Master selector: no visible “Master” label (accessible name kept), one compact row with equal 36 px controls, icon-only Add record on phones, permission-gated, inset focus ring and `min-width:0` so it is never clipped.
- Finance filters: classification only for Debtors (disabled otherwise; Creditors/All clears it atomically and omits the arguments); every selection applies at once with one request, paging reset, ageing summary and count refreshed, stale responses ignored by the existing latest-wins keys; no Apply button; Clear all resets group and classification (search preserved); multi-column grid on wide screens, single column and full-page sheet on phones; inline total of matching **party rows** from the server (never rows loaded; “Counting…”/“–” while loading or failed). Bill dialog keeps its server bill count.

## Verification (Chromium; WebKit cannot run in this sandbox — no browser build; CI installs it)
- New `executive-intelligence-r8-access.test.mjs`: 24 tests — capability payload classes (full, Finance-only, Sales-only, KYC-only, view-only, module-only, no-access), fail-closed, the 14 registry targets vs the migration, no alternate permission path, field rules, role matrix in the browser, revoke/denial/grant, KYC-only workspace, master selector geometry/focus at 320/390/768/1440, inline validation round-trip, Finance filter behaviour, stale responses, no overflow per role.
- Full run `scripts/mis-c1/*.test.mjs` + `scripts/mis-g7-reporting/*.test.mjs`: 293 tests, 283 pass, 9 fail only because WebKit is not installed, 1 skipped. Existing suites updated for the new permission contract and the auto-apply drawer (intent kept).
- Screenshots (synthetic, 320/390/768/1440): `r8-access/`; reproduce with `node scripts/mis-g7-reporting/capture-r8-access.mjs <dir>`.
- Preview: `node scripts/mis-c1/serve-ei-preview.mjs fixture` (prints a URL per role via `?caps=`) and `... live` (authenticated, real Supabase, sign in per account class).

## Not covered / blockers
- Authenticated production smoke, hosted preview and installed-PWA checks are not done here; WebKit runs in CI only. Partial-access users must not be rolled out until the owner accepts this client.
- Admin Console is DB-registry driven; this repository holds no Admin Console client, so only the registry targets and labels were verified (migration). Live assign/revoke needs the authenticated preview.
- Account switch is implemented via the auth-state event; the fixture stub has no sign-in, so it is covered by the contract tests and code path, not a browser test.
- Sales Phase 4/5 server-dependent enhancements (share/growth, State/District/Area/Type attribution) remain pending as already marked in the Sales views.

## Owner-approved pins (WP10 EI approved-delta)
Owner approved the seven exact client blobs (29 November 2026). Pinned in `scripts/wp10-g2-safeguards/ei-approved-delta.mjs` as `EI_ACCESS_CLIENT_BLOBS`, branch `claude/charming-franklin-aayrjy` only; the guard's strict branch, committed-blob and working-blob equality is unchanged (no exemption added, no check loosened).

| File | Git blob |
|---|---|
| `public/shared/executive-mis-dashboard.html` | `3f65a4227e85224074bc2ca051394a17f67df7ee` |
| `public/shared/js/executive-mis-dashboard.js` | `cbbadaf987ac543de3198449925ccd02486d913c` |
| `public/shared/js/executive-intelligence-model.js` | `05fb78cd4c2afe02c52d80b5588c660f1a6364a6` |
| `public/shared/js/ei-debtor-contract.js` | `e17474346ca5453cffad8ea60bdb66fae0fa4070` |
| `public/shared/js/ei-debtor-workspace.js` | `0fcd541be351cffef71653504e71913e9511da40` |
| `public/shared/js/ei-capabilities.js` | `802e9d6233a7ec169a56f5853e0ebe5c87a6540a` |
| `public/shared/js/ei-debtor-fields.js` | `2cea79ec9009591ce0bfdbaf8d830dc2cc9057e2` |

## Integration ancestry
main `e799bfb` → merge of `claude/intelligent-euler-9hsk7l` `7a3c6f7` (Sales Performance R8 Phases 1–3, draft PR #559, unchanged) → client commit `8d0e847` → merge of main `561f9cc` (docs only; programme documentation preserved) → pin and receipt commit. No migration, server, service-worker, Electron or Sales Viewer change; unrelated CRLF migration changes untouched.

## Evidence
- Local (Chromium): `mis-c1` + `mis-g7-reporting` 293 tests, 283 pass, 9 WebKit-only failures (browser not installed in the sandbox), 1 skipped; WP10 safeguards 220/220 after pinning.
- Hosted (PR #560, head `258ae1c`): `EI reporting and C1 regression` (Chromium and WebKit, 9 WebKit cases) 307 tests, 307 pass, 0 fail, 0 skipped; `wp10-offline` success; `integrated-pec` success. An earlier head (`41bacd9`) failed the protected-files test only because a local WP10 test run had regenerated 12 WP10 evidence screenshots that were committed by mistake; they were restored to main in `258ae1c`, and no pinned client blob changed.

## Remaining acceptance
Owner visual acceptance of the consolidated client (and of PR #559's Sales views, which it contains); authenticated preview with real role accounts and Admin Console assign/revoke; hosted WebKit; no partial-access rollout, PWA publication, Electron release or Sales Viewer retirement until accepted. Minor UX refinements follow in the owner-led tab-wise cycle, not in this package.
