# Periodic Management Reporting — client engineering receipt (2026-12-15)

Branch `claude/beautiful-maxwell-4rqcxb` · draft PR · built on server PR #621 (`760d0464…`, migration `20261215174138`).
**Status: implemented and verified against a synthetic mock of the six RPCs; authenticated production acceptance is PENDING and needs the owner's signed-in session.**

## 1. Scope delivered
**An integrated facility of Executive Intelligence — not an application module.** A **Periodic Reporting** pill beside the EI page title (icon only below 1100 px; placed there so the header actions and page height are unchanged) opens a right-hand **drawer** (full screen on phones) for report selection, period selection (list + archive date) and generation; **Open preview** / **Generate frozen version…** open a **full-screen workspace overlay** (preview, annexures, frozen versions, publication, exports). Files: `js/ei-periodic-launcher.js` (additive script on `executive-mis-dashboard.html`), `js/ei-periodic-drawer.js`, `js/periodic-reporting*.js`, `css/sasv-periodic-reporting.css`, bundled Fraunces. There is no standalone page, dashboard tile or module registration. Four reports through one interface: **Daily Management Brief, Weekly Management Review, Monthly Executive Performance Report, Monthly Consolidated WIP Statement**.

| Capability | Implementation |
|---|---|
| Report/period selection | kind tabs; period list per server rules (daily = yesterday IST, weekly = last Mon–Sun, monthly/WIP = last closed month) + archive date (from 2000), snapped to valid period ends |
| Preview | live preview from `ei_periodic_report_context_v1` + lazily loaded `…_section_v1` pages (paginated, never silently truncated; truncated previews carry a visible "first N of M rows" notice) |
| Explicit generation | confirm dialog → `ei_periodic_generate_v1`; single-flight, **never auto-retried**; page-level mask with real elapsed clock, indeterminate bar, **no fabricated percentages**; 45 s client budget (server 30 s) and an explicit "outcome unknown — check your versions before generating again" message on timeout/network loss |
| Frozen retrieval | manifest + sequential per-section `ei_periodic_page_v1` pages (≤3 sections in parallel), each validated for page totals/`page_more`; fingerprint proves repeated reads are identical; version list per period; open by ID |
| Publication | `ei_periodic_publish_v1` (idempotent) = in-app issue record only; no transmission of any kind |
| Management exports | **mobile portrait images** (8 cards, 1080 px wide, share sheet / zip / save), **A4 PDF** (rasterised executive pages + vector annexure tables with every row, page numbers), **print** (executive only, or with annexures) |
| WIP | formal Finance layout, 13 columns with grouped headers, exact decimals (lossless JSON), totals, repeated headers + "Page n of N" (landscape A4 vector PDF), `.xlsx` (merged headers, exact numeric tokens, frozen header, print titles) |
| Gate | WIP generate/export only when server reports CERTIFIED; blocked (55000) shows the gate, non-certified diagnostics are labelled "NOT CERTIFIED"; the other three reports are independent |
| Placeholders | COMING_SOON → compact "Coming soon" strip (collections, payments, realised profitability), never zeros/errors; WITHHELD/UNAVAILABLE/PARTIAL/PROVISIONAL qualification and 42501 states preserved |
| Access | `ei_capabilities`; issuer-only snapshots honoured; capability re-check on focus; 42501 clears remembered IDs and view |

Production emphasis is shown at product/batch/SKU level: approved plan vs not initiated, WIP, FG bulk, bottled, mixed, FG transfers, manufacturing/filling performance, plan attainment, physical RM/PM shortages, material-issue-pending-despite-stock, other constraints. "Receipt ≠ completion" is stated wherever plan attainment appears; work-log counts are never presented as achievement. All figures are server values; the client does no business calculation.

## 2. Design
Ink-navy + botanical green on warm paper with amber/rust/blue/violet/teal accents; Fraunces display + Inter text; inline SVG/HTML infographics (ranked bars, comparison triples, stacked pipeline, plan ring, day-of-week columns, constraint matrix); container-query responsive layout; one composition drives screen, A4, portrait share cards and annexures. WIP is deliberately a plain formal table. Evidence images: `periodic-reporting-client-evidence/` (rendered from clearly **synthetic** fixtures, not production data).

## 3. Testing performed
- `node --test scripts/periodic-reporting/client/client.test.mjs` – 7/7 pass: period rules, lossless decimals, WinAnsi safety, monthly generate→frozen retrieval completeness (2,683 pipeline + 6,582 material rows, 80 server reads) and fingerprint repeatability, WIP 55000 refusal without retry, exact WIP tokens, single-flight.
- Playwright browser harness (`harness.mjs`, mock server) in Chromium: desktop 1280 and mobile 390 (no horizontal overflow); generation mask → frozen document; 8 share images at 1080 px; Daily/Weekly A4 PDF (≈10 MB, ≈300 pages incl. every annexure row; valid per poppler); WIP PDF (5 landscape pages, repeated header, "Page 1 of 5") and WIP `.xlsx` (opens in openpyxl, XML well-formed).
- Defects found and fixed during testing: render loop from IntersectionObserver re-arming; PDF writer UTF-8 vs WinAnsi mojibake (`·`); stale generate gate on WIP; KPI strip orphan wrapping.
- Repository regression (`node --test scripts/*.test.mjs scripts/electron-smoke/security-hardening.test.mjs scripts/mis-g7-reporting/*.test.mjs`): **790 tests = 773 pass + 7 fail + 10 skipped + 0 cancelled, identical on this branch and on a clean `origin/main` (760d046)**. The 7 failures are pre-existing/environmental, not caused by this change: 4 WebKit tests (WebKit browser not installable here: download hosts blocked), `wp09-protected-sw-pin` and `inv-c1-client-activation` (stale pins, fail on `origin/main`), and the live no-session Costing route test (needs esm.sh, blocked by the session proxy, so the login redirect never runs). No existing test, pin or safeguard was modified. An earlier branch run exposed 3 genuine regressions from placing the trigger in the EI header actions (Debtor KYC order, outside-click position, tablet title wrap); fixed by moving the trigger beside the title, after which the counts matched `origin/main` exactly. New tests (`scripts/periodic-reporting/client/*.test.mjs`, run separately): 16/16 pass. `public/sw.js` and all protected paths untouched; no migration added; Fill Planner files untouched.
- Production DB: read-only catalogue check confirmed all six `ei_periodic_*` functions exist with the expected signatures. No production data was read.

### Not verified here (honest limits)
- **No authenticated production RPC call was made** (this cloud session has no signed-in user and must not hold service credentials). Real-session RPC behaviour, the monthly HTTP timing (owner measured ≈11.5 s), publication and the WIP gate on real data are **owner acceptance items** — see §4.
- Safari/iOS: share-card rasterisation uses SVG `foreignObject`; not exercised in WebKit. Installed-PWA behaviour not tested here.
- ESLint could not run (dev dependencies not installed in the session); `node --check` passes on all new modules.
- Real-size browser memory/time for PDF of ~300 pages was measured on synthetic data only.

## 4. Owner acceptance on the phone (installed PWA, signed in as an issuer)
1. Open the Netlify deploy preview of PR #622 → **Executive Intelligence** (its normal launcher tile). Confirm the seven lenses are as before and a **Periodic Reporting** pill appears beside the title (icon only on phones).
2. Tap it → drawer: pick a report and period → **Open preview**. In the workspace tap **Acceptance check** (top right) → *Run read-only checks*; copy the receipt.
3. Optional ticks in the same dialog: *Generate a Daily test snapshot* (one persistent, unpublished test version, retrieved twice, fingerprints compared); *Time a Monthly generation* (one version; elapsed vs the 30 s budget); *Check WIP gate* (expects 55000 or CERTIFIED; creates nothing when blocked). Leave publication off unless an issued record is acceptable.
4. For each of the four reports: drawer → **Generate frozen version…** → confirm → mask → frozen document → Export (mobile images → share into WhatsApp manually; PDF). Close with ✕ Close / Esc / Android back is not captured, so use ✕ Close.
5. Check a non-issuer sees preview only (Generate disabled) and a Debtor-KYC-only account sees no Periodic Reporting button.
Paste the copied receipts into the PR. Repeat once in Electron and once on desktop PWA: behaviour is identical (same page, same module graph).

## 5. Integration architecture, registration and release
- Access reuses the existing contract: the launcher reads `ei_capabilities` (same RPC the EI controller uses) and shows the button to anyone who may enter EI and is not Debtor-KYC-only; issuing additionally needs `entry.edit` + `export` right, and every `ei_periodic_*` call is still authorised server-side. No new permission target, no `app_modules` / `app_module_clients` / `permission_targets` rows (the earlier registration script was removed).
- `executive-mis-dashboard.js`, the seven lenses, `module-registry.js`, `public/sw.js` and `supabase/migrations` are **unchanged** (asserted by `integration.test.mjs`), so existing EI cache-bust pins and safeguards still hold. The only EI file touched is `executive-mis-dashboard.html` (one stylesheet link, one title-line pill, one additive script tag).
- The workspace overlay is a body-level fixed layer; the rest of the page is `inert` while it is open, the page-level generation mask sits inside it, Esc/✕ close it (blocked while a generation is running), report data is discarded on close, sign-out closes it. Host-page CSS leakage (centred headers, nowrap cells) is neutralised in `sasv-periodic-reporting.css`; print rules are scoped so EI printing is unaffected.
- New assets are not precached (`sw.js` is protected). The EI HTML is served network-first, so an installed PWA picks up the new button/script on next load; the new modules have new URLs.
Release readiness: **not ready to merge** until §4 passes. No merge, no Electron release, no external distribution, scheduling, WhatsApp/email dispatch or recipient management exists in this change.

## 6. Known limitations
- PDF uses Helvetica/WinAnsi: `₹` is printed as `INR`, symbols outside WinAnsi become `?` (executive pages are images, so they keep the real glyphs).
- Management PDFs are large because every annexure row is included (completeness over size).
- Annexure/preview of large pipeline/material sections load progressively; previews state when they show only the first rows.
