# Debtor KYC — Management Overview: client implementation (15 December 2026)

Client-only. Builds on the deployed server contract `ei_debtor_kyc_overview()` (server PR #616, `1dc1119`; see `OVERVIEW_SERVER_DELIVERY_AND_CLIENT_HANDOVER_20261214.md`, which stays the authority for every definition). No migration, grant, permission target, server RPC, service worker, Electron or version change. Not merged; no Electron release pending owner PWA acceptance.

## What changed
| File | Change |
|---|---|
| `public/shared/js/debtor-kyc-overview-model.js` | **new** — DOM-free model: strict contract normalisation, derived percentages with named denominators, group/coverage/attention views, exact drill-down mapping |
| `public/shared/js/debtor-kyc-overview.js` | **new** — isolated read-only component (render, states, events); one RPC through the workbench's existing `read` wrapper |
| `public/shared/css/sasv-debtor-kyc-overview.css` | **new** — scoped `.kov` styles; layout follows the section width (container queries) |
| `public/shared/js/debtor-kyc-workbench.js` | Overview section **before Debtors**; landing rule; drill-down entry (`drillTo`); invalidation hook around `onChange`; dispose/rights handling |
| `public/shared/js/debtor-kyc-ui.js` | one icon (`overview`) |
| `debtor-kyc.html`, `executive-mis-dashboard.html`, `executive-mis-dashboard.js`, other `debtor-kyc-*.js` | version string only (`20261215-kyc11`, EI script `kyc=20261215e`) + the new stylesheet link |

Both entries (standalone module and EI "Debtor KYC" shortcut) mount the **same** workbench, so the Overview is one implementation. `executive-mis-dashboard.js` contains no Overview code.

## Landing and navigation
- Rail order: **Overview**, Debtors, Masters, Commercial terms, Tally ledgers (existing permissions; the Overview needs only KYC view, nothing new).
- Landing: an explicit `initialSection` wins; a deep-linked register filter (`#finance/debtor-kyc?partition=unclassified` → `options.initial`) lands on Debtors; `#finance/debtor-tools` still lands on Masters/Commercial; otherwise users with KYC view land on **Overview**. Specialist-only users (no KYC view) land on their first allowed section and never request the Overview or the register.
- The register keeps its own state (filters, sort, position, selected debtor) in the existing session store; the Overview stores nothing (no storage APIs; in-memory level selection only).
- Phone/tablet: the existing rail → dropdown behaviour is reused.

## Data and states
One call, `ei_debtor_kyc_overview` with `{}`, through the shared authenticated read wrapper (no new client, no Finance/EI/sales data, no register rows, no export). A response is accepted only if `contract_version === 1` and every required group/coverage entry exists; otherwise it is refused with a clear message instead of rendering half a board.

| State | Behaviour |
|---|---|
| loading | spinner card; refresh disabled |
| error | message + **Retry**; other sections unaffected |
| endpoint missing (`42883`/`PGRST202`/404) | "not available on this server yet. The other Debtor KYC sections are not affected." + Retry; re-entry retries |
| `42501` | existing permission refresh path (`ei_capabilities` re-read); rights change disposes/rebuilds sections |
| empty register (`registered = 0`) | empty-state message; tiles show named denominators and "—"; no invented 0 % / 100 % |
| refresh failure | last good snapshot stays, with a banner (“Showing the snapshot retrieved …”) and Retry |
| stale/disposed | a monotonically increasing request id; superseded or post-dispose responses are ignored |
| mutation | every successful save / activate / inactivate / bulk / create / alias / master / commercial / Tally change calls `overview.invalidate()`: reloads immediately if visible, else on next entry; re-entry without a change reuses the snapshot |

`as_of` is shown as "Retrieved … IST" with a tooltip that it is a retrieval timestamp for one statement snapshot, not a reporting date.

## Cards (all counts from the response)
1. **Executive summary** — six compact tiles (Registered, Active, Active verified, Pending, Verified profiles, Valid classification) each with its denominator (`of registered`, `of profiles`), plus key sentences composed only from returned counts.
2. **Customer network by debtor type** — Agency and Star Agency as separate chips (active) and the combined **Agency network** (informational), then a per-type table (registered/active/active verified/pending, two-tone meter) with a reconciling Total. Agency/Star Agency are found by canonical type **code** in the returned rows; no master id is assumed. Zero-count/inactive masters are collapsed (not dropped); inactive masters holding debtors are tagged.
3. **Lifecycle and verification** — two segmented bars (lifecycle sums to registered; verification + no-profile sums to registered) with legend counts/percentages; verification coverage states both denominators (profiles and registered).
4. **Territorial network** — Region / State / District / Area selector (radio group, arrow keys), top rows + "Show all", find box, Unassigned row, collapsed unused masters, Total row that reconciles to the summary (a mismatch is reported, not hidden), non-additive distinct District/Area counts as informational columns, catalogue parent as a label only.
5. **Godown-wise customer network** — Registered, Active, **Active verified** and Pending (all exact links), with a compact detail line under each godown: **Agency network N (Agency a + Star Agency s)** (constituents are exact links via the returned type-row ids; the combined figure is informational) and the non-additive distinct **Districts / Areas** represented. No wide table on phones: at ≤520 px each godown is a stacked block with four labelled counts.
6. **Mandatory classification** — six fields (`recorded / registered`, missing → exact filter) plus validity statistics. *All six populated* and *Filled but invalid* are informational (no exact register filter).
7. **Contact and business information** — eight optional fields, recorded among **profiles**; the *All identities* column uses `register_missing` and is labelled as such (it also counts debtors without a profile and equals the register filter). Not called mandatory; GSTIN / alternate phone are never "invalid".
8. **Management exceptions** — open items first (invalid active, pending, incomplete classification, drafts, no profile, unverified, review, unassigned type/geography), clear items collapsed in one line; *Active but not verified*, *Open amendments* and *Filled but invalid* are informational. Overlapping counts are never summed; REVIEW is never presented as an amendment.

## Exact drill-down
Every link builds a **complete register state from `defaultState()`** (only the chosen sort survives), uses the single group id key set directly (never the cascading `setGeo()`, so no parent filter is added silently), the dimension's missing selector for the unassigned bucket, and the existing lifecycle/verification/completeness/missing filters. The register then runs the ordinary `ei_debtor_kyc_register_page` call.

| Figure | Register state |
|---|---|
| registered / active / active verified / pending | all · `ACTIVE` · `ACTIVE`+`VERIFIED`+complete · `PENDING` |
| draft / inactive / no profile | `DRAFT` / `INACTIVE` / `NO_PROFILE` |
| verified / unverified / review | verification filter |
| classification valid / not valid | completeness `complete` / `incomplete` |
| invalid active | `ACTIVE` + `incomplete` |
| any of six missing; unassigned type; unassigned geography | missing selectors, mode `any` |
| group row | one of `region_id/godown_id/state_id/district_id/area_id/type_id` + metric; unassigned bucket → missing selector |
| Agency / Star Agency | returned type-row id + `ACTIVE` (optionally one geography id) |
| coverage missing | the field's missing selector (`register_missing` for optional → labelled "All identities") |

Informational only (no link): all fields populated, invalid populated, open amendments, active not verified, combined agency network, optional-missing among profiles only, distinct district/area counts, any zero count.

If a drill happens while a profile with unsaved edits, bulk selection or the new-debtor form is open, that work is **not** discarded: the list is filtered and a notice says the work is still open.

## Responsive behaviour
Container-query layout on the section: ≥1000 px a 12-column board (7/5 and 6/6 card pairs), ≥760 px six tiles, narrower single column with 2-column tiles, ≤520 px compact (meters hidden in tables, single-column legends, 36 px touch targets, 16 px inputs). Tables scroll sideways inside their card instead of squeezing; the page never overflows (tested 1440/1024/768/390/320).

## Safeguards
- `scripts/wp10-g2-safeguards/ei-approved-delta.mjs`: new `EI_KYC_OVERVIEW_CLIENT_BRANCH` (`claude/brave-dijkstra-nowb0p`) and `EI_KYC_OVERVIEW_CLIENT_BLOBS` — exact git blob ids for the 13 client files this branch adds/changes, selected only for that head branch; `eiClientApproved` still requires committed blob = pin and a clean working copy. No existing pin, branch or assertion changed. `eiServerApproved` authorises nothing for this branch.
- `executive-intelligence-live.test.mjs` / `executive-intelligence-r5.test.mjs` take the same pins through `eiKycOverviewPins(branch)` (empty on any other branch). `source.test.mjs` gained a test proving the pins reject other content, paths, dirty files, other branches, `sw.js`, `package.json`, registry/capabilities files and server paths.
- `scripts/lib/pec-protected-path-guard.mjs`: unchanged and **not needed** — the branch changes neither `public/sw.js` nor anything under `supabase/` (verified: `rejectedProtectedPaths` of the full diff is empty).
- To refresh pins after any further client edit: `git hash-object <file>` for each path in the block (same procedure as earlier KYC releases).

## Cache versions / PWA upgrade from kyc6
`?v=20261215-kyc8` on every Debtor KYC module and stylesheet reference (entry module and the new files included), `kyc=20261215b` on the EI script; no reference to `20261214-kyc6` / `kyc=20261214b` remains (asserted). The first draft of this PR used `20261215-kyc7` / `kyc=20261215a` (preview only, never released); the refinements below changed module content, so every URL moved to kyc8 and a populated kyc7 preview cache is never consulted. `public/sw.js` is unchanged: page HTML is network-first and every changed URL is a **new** cache key, so a populated kyc6 cache is never consulted for the new graph. The service-worker test seeds kyc6 entries for the workbench, access, model, masters, commercial, audit, ui, identity modules and the EI script and proves each kyc8 request is served from the network and cached under its own URL, leaving the kyc6 entries untouched. Published Electron v6.7.0 assets are not changed.

## Tests
- `scripts/mis-g7-reporting/debtor-kyc-overview.test.mjs` (new): contract normalisation, derived percentages and zero denominators, group reconciliation, attention classification, **every drill-down mapping as the register's own server arguments**, source-integrity (one RPC, no register/Finance/storage), version coherence, kyc6→kyc8 asset graph, and browser tests — landing for view-only/marketing/supervisor/Finance, deterministic figures vs the response, territorial levels and keyboard, **drill-down parity (every kind of link opens a register whose total equals the figure)**, chip/quick-view recognition, all error/empty/loading/missing/denied/version states, stale/re-entry, mutation invalidation, Finance parity, access (specialist-only/no-access/admin), EI entry + deep links + dispose/re-entry, and 1440/1024/768/390/320 layouts.
- Fixture: `ei-debtor-kyc-workbench-fixture.mjs` gained `ei_debtor_kyc_overview`, aggregating the same fixture debtors with the deployed definitions (plus Agency, Star Agency and an inactive zero-count type). All data is synthetic and labelled `FIXTURE DATA` on screenshots.
- Existing suites updated only where they assumed Debtors was the landing section (`ready()` helper and EI shortcut tests now move to Debtors first; expected section lists and RPC inventories include Overview). No assertion weakened.

## Known limits
- No live-production or authenticated-browser execution here; owner PWA acceptance with real accounts is still required (permission matrix, 1,900-debtor population, populated kyc6 cache, Electron).
- WebKit binaries are not available in this container; WebKit-engine variants of the EI Finance suite run in hosted CI only.
- Figures are a single retrieval snapshot; there is no trend or history.
- Distinct District/Area counts, all-fields-populated, invalid-populated, open amendments and active-not-verified have no exact register filter and are informational by design.
- The register's first page and lookups still load in the background on landing (they feed the existing header progress and filters); the Overview itself never reads the register.

## Refinements (second pass, same PR)
1. **Active verified in the Territorial network** — a new column at all four levels (Region/State/District/Area) with exact drill-down `{metric:"active_verified", dimension:level, id}` (unassigned bucket → missing selector) and a total that is the sum of the rows. Tests open the register from each level and compare totals.
2. **Godown card completed** — see card 5. Agency network and distinct geography counts stay informational because the register has no exact filter for them.
3. **Bounded snapshot freshness** — `SNAPSHOT_REUSE_MS = 30000` (the same 30 s as the EI convention `LIVE_PIPELINE_REUSE_MS`). Entering the Overview reloads when the snapshot is marked stale (mutation), older than 30 s, or the previous load failed without data. Re-entry inside the window makes no request. Manual refresh, mutation invalidation, latest-wins request ids and the stale-snapshot banner on a failed refresh are unchanged. The clock is injectable (`options.now`) for tests.
4. **Strict contract normalisation** — every required count (24 summary keys, nine counts per group row, coverage `denominator/recorded/missing`, optional `register_missing`) must be a finite, non-negative safe integer (or a digit-only string). Missing, null, non-numeric, negative, fractional, boolean, NaN/Infinity values and coverage where `recorded + missing ≠ denominator` make the whole response malformed: the Overview shows "not in the expected format" with Retry and renders no figures. Valid zeros and nullable `id/code/parent_id/master_active` are preserved.
5. **Group totals from rows** — Total rows (debtor type, territory, godown) are summed from the displayed group rows (registered, active, active verified, pending, Agency, Star Agency, network). `reconciliation(model, key)` compares each column with the summary and, on any difference, the card shows a visible warning ("Rows do not add up to the summary…" with rows vs summary per column). Summary totals are never substituted.

Tests added: strict-normalisation matrix, `reconciliation` unit test, Active verified drill parity at four levels, godown detail/constituent links/phone layout, reconciliation warning (fixture hook `window.__kovMutate`), malformed-response rejection (five corruptions), freshness (reuse, expiry refresh, failed expiry refresh keeps last good snapshot). The fixture gained `window.__kovMutate` (test-only payload skew hook). Evidence: `overview-*-godown.png` added and territory/top/exceptions regenerated.

## Visual and UX refinement (third pass, same PR)
Presentation only. No server RPC, indicator, denominator, drill-down mapping, permission, freshness logic, service worker or other section changed; every count of the eight information areas is still rendered. Evidence: `overview-visual-refinement/` (full-height before/after at 1440, 1024, 768, 390, 320 plus the EI Overview reference at 1440; fixture data) and the regenerated `overview-evidence/`.

**A. One design system with the EI Overview.** Card header = inline title + muted context (EI "Finance · Position …" pattern) with a small About control at the right; same border/radius/shadow tokens; the six boxed KPI tiles became one integrated indicator strip on the quiet `--kyc-bg` panel with hairline dividers (EI indicator rows), 16 px bold figures, 12 px muted labels, a 4 px proportional bar under each percentage; exceptions use EI's compact bordered rows with a severity edge; shared 12/13/14 px ladder, no new colours (ok/warn/danger/info/neutral as before).
**B. Compact.** Executive summary keeps the six indicators with named denominators but drops the five key-point sentences (their figures are in the strip, the lifecycle card, the type card and the exceptions card) and the large title block; a single link "N exceptions to review ›" jumps to the exceptions card. Page height at 1440 px: 2,353 → ~1,670 px.
**C. Infographics over text.** Lifecycle and Verification are now one full-width card with two segmented bars side by side; mandatory classification gains a valid / not-valid completeness bar above the field rows; godown rows get the same nested registered/active-verified bar as debtor types and territories; territory bars are wider; the long explanatory notes moved into per-card About notes (closed by default, Escape closes, keyboard reachable). Short in-view cues stay where a distinction matters: "KYC status" on Lifecycle, "optional" on contact information, "active" on the Agency chips.
**D. No Refresh button when ready.** The ready state shows a discreet "Retrieved … IST" stamp (with a spinner while an automatic refresh runs). Initial load, expired-snapshot refresh on re-entry, mutation invalidation, 30 s reuse, latest-wins and the failed-refresh banner are untouched; Retry remains on error, unavailable and failed-refresh states.
**E. Interaction.** Clickable numbers are accent-coloured semibold buttons with no underline or border; hover = 10 % accent tint, pressed = 18 %, keyboard focus = 2 px outline; 36 px touch targets ≤ 640 px; informational figures stay plain ink spans (no button, no accent).
**Layout.** Order is now Summary, Lifecycle and verification, Debtor type | Godown, Territorial network (full width), Mandatory | Contact, Management exceptions (two columns ≥ 760 px). Exceptions show the explanation as a tooltip and visually hidden text instead of a second line per row.

Tests: all prior functional assertions kept. Deliberate presentation changes only: card order list, the ready-state refresh is now exercised through the real automatic path (page clock past the 30 s window and re-entry), cache versions kyc9 (kyc7 and kyc8 preview caches are seeded and proven untouched), plus a new test for no Refresh button, timestamp, no underline, hover/focus, informational figures, About notes and the exceptions jump.

### Element parity with the EI Overview (fourth pass)
Measured against the live EI Overview: **cards** use the EI group-card tokens (`--sasv-radius-lg`, `--sasv-border`, `--sasv-surface`, `--sasv-shadow-sm`); **card titles** sit in the EI soft header band (`--sasv-surface-soft`, 34 px, 14 px / 600 title, muted inline context, `--sasv-border` divider); the **info icon** is the EI `kpi-info-btn` (20 px round, `--sasv-info` glyph, info-tinted hover/open state, 2 px focus ring) opening a popover in the EI `kpi-popover` style (title + text, 280 px, large shadow); **Management exceptions** rows copy the EI Management-alerts `al-prev-item`: bordered row, 3 px severity edge, 12 px label, bold tone-coloured count, chevron that nudges on hover, accent-tinted hover with shadow, 2 px focus outline, whole row is the button (still the same exact drill-down). Figures with no register filter are the same row without button behaviour, chevron or accent. Cache versions moved to `20261215-kyc11` / `kyc=20261215e`.

### Delivery verification (visual refinement, PR #617)
- Preview: https://deploy-preview-617--sasv-utilities-hub.netlify.app/shared/debtor-kyc.html (sign-in required). On the preview every Debtor KYC module and stylesheet URL carries `?v=20261215-kyc11`, the EI script `kyc=20261215e`, and all 13 pinned client files were fetched from the preview and are byte-identical to the committed tree (the two HTML pages differ only by Netlify's injected deploy-preview snippet).
- Local regression on the committed tree (`EI_PROTECTED_BASE=origin/main`, `EI_R5_BASE=origin/main`): `scripts/mis-g7-reporting/*` + `scripts/mis-c1/*` 652 pass, 0 fail, 1 skipped; Overview 29/29; WP10 safeguards, PEC protected-path guard and the PWA-freshness suites pass except the five PostgreSQL-only files (hosted CI only) and four registration tests that need LF checkouts (Windows CRLF baseline).
- A first hosted `reporting` run on `3dcd440c` failed the "protected files" guard because twelve WP10 evidence screenshots, regenerated by a local safeguard run, had been committed by mistake; they were reverted to the base version in the next commit.
- Final head, hosted CI results: see the PR checks (recorded in the delivery receipt).

### Scrolling, title row and surface (fifth pass, owner feedback on 8dd05e5b)
- **Defect (cards after Territorial network unreachable).** In the standalone page the section rule `.kyc-wb[data-mode="page"] > .kyc-section` (specificity 0,3,0) sets `overflow:hidden`, a border, a white surface and a shadow, and it outranked the Overview's own `overflow:auto` (0,2,0). The body is fixed at 100dvh, so everything below the first screenful was clipped and no wheel, touch or keyboard gesture could reach it (a programmatic `scrollIntoView` still could, which is why it passed earlier checks). Reproduced at 1440x900, 1440x600, 800x600 and 1024x700; ≤640 px was unaffected because the phone rule makes the page itself scroll.
- **Fix.** The Overview section now overrides that rule at the same specificity: `overflow:auto`, transparent, no border, no radius, no shadow. The Overview scrolls naturally to the last card at every viewport.
- **Title row removed.** The visible "Overview / Counts only · no financial data" line is gone. The heading stays as a visually hidden `h2` ("Overview. Counts only, no financial data.") for assistive technology. The "Retrieved … IST" timestamp remains, right-aligned in a compact row directly under the module header, and the cards start close to the header as in the EI Overview.
- **No wrapper card.** The cards sit directly on the page background, as in the EI Overview; the cards themselves carry the surface (border, soft header band, shadow).
- **Regression test** (`page scroll and surface`): a real mouse-wheel gesture at 1440x900, 1440x600, 800x600, 1024x700 and 390x700 must bring the last card (Management exceptions) fully into view; asserts the eight cards in order, no visible title text, a visually hidden heading, a transparent borderless section and `overflow:auto` as the scroll container. Evidence: `overview-visual-refinement/scrolled-to-last-card-800x600.png` and `…-1440x900.png`; the full-height `after-*` captures and `overview-evidence/*` were regenerated.
- Cache versions advanced to `20261215-kyc11` / `kyc=20261215e` on every Debtor KYC module and stylesheet URL; the kyc6 to kyc10 caches are seeded in the PWA test and stay untouched. Exact-content pins re-computed.

### Readability refactor (sixth pass, owner review)
First screen = six headline figures plus a four-row "Needs attention" worklist (the same exact drill-downs, "All N exceptions" opens the full list). Detail sits in four tabs (Status, Network, Classification, Exceptions with a count badge); Network has a Debtor type / Godown / Territory switch, Territory keeps its own Region to Area levels. All eight cards remain in the page; only one panel is displayed. A reconciliation mismatch is raised above the tabs as well as inside its card so it can never hide in an inactive tab. Tabs and the network switch are keyboard operable (arrow keys, Home, End) and the selection survives a data refresh. No count, denominator or drill-down mapping changed.

Owner-review refinements: the view navigation uses the same grey group, 30 px pills and raised active pill as the Debtor sub-tabs (Profile, Aliases, History) and becomes the same dropdown-in-group below about 560 px; the Exceptions tab shows no count; clickable exception rows have a light severity-tinted fill (informational rows stay plain); the KPI tiles put the value and its caption on one line (stacked again below 520 px); the verified progress stays in the module header on narrow screens (its bar yields below 1100 px; the shortcuts button stays hidden on phones); Lifecycle and Verification have row separators, a divider between them, and legends that span the chart width. Screenshots: `overview-visual-refinement/tab-*-1440.png` and `-390.png`.

### Owner acceptance (15 Dec 2026)
Owner PWA acceptance of the Debtor KYC Overview is confirmed on client PR #617 at head `3b9818d1c38558fe2ccd729629a5a8c16ff568c4` (hosted CI green: integrated-pec, reporting, wp10-offline, Netlify header and redirect rules, deploy preview; no merge conflicts). The accepted implementation is retained as it stands, including the narrow-screen progress rule delivered from the Overview stylesheet; no stylesheet relocation and no safeguard expansion is required. Server contract: PR #616 (`ei_debtor_kyc_overview`, canonical management overview read contract), already merged and deployed. No database change or migration replay accompanies this client delivery.

### Closure (15 Dec 2026)
Merged as client PR #617 (`9f7bc0ff`), released as Electron v6.8.0 (release PR #618, `f0256ea0`); production PWA verified. Full receipt: `WORKFLOW_CLOSURE_OVERVIEW_20261215.md`.
