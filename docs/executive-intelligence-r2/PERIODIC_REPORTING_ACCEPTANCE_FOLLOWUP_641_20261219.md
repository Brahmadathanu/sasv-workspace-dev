# Periodic Reporting: owner acceptance follow-up for issue 641 (19 Dec 2026)

Scope: one client correction package after PRs 642 and 643. No SQL change, no new snapshot, no cron, permission or serving-layer change, no Electron release.

## P0: Manufacturing Inventory Statement "unreadable response"
Cause (read-only production check, authenticated as a permitted user): the statement document carries numeric tokens up to 120 characters
(FG_BULK 24,155 chars, longest token 120; BOTTLED longest 113; all three stages 30,074 chars, longest 120). `parseLossless()` matched the JSON
number grammar against `text.slice(i, i + 64)`, cutting longer tokens; the resulting SyntaxError on a 2xx response is reported as the
owner-visible BAD_JSON message.
Fix: a sticky number regular expression consumes the whole token at the current index. Tokens remain exact `DecimalToken` strings; nothing is
converted to a binary number; malformed JSON is still rejected.
Tests: long integer, decimal and exponent tokens (including 63, 64, 65 and 121 characters), nested nulls, and malformed input
(`client.test.mjs`); every stage selection, in both statement fixtures, parsed with 118-character tokens and compared with the short form
(`statement.test.mjs`). Both new tests were confirmed to fail on the previous parser.
WIP-only for 30 Nov 2026 is refused by the server with "Approved reconciled close required" (55000); the other six selections return documents.
The client now says so specifically for a WIP-only selection instead of the generic message.

## Management report corrections
- Territory: only assigned territories rank. "Leading assigned territory" and a separate "Not assigned to a territory" line (amount and share), in the card, the PDF and the narrative.
- Currency: every amount in the unassigned-territory note is formatted with Indian grouping, the rupee sign and two decimals.
- Materials wording: "recorded raw-material quantity below the gross requirement" and "competing demand for the same book stock", with "not-initiated" stated only when the server counts them all in that stage. No physical-shortage or readiness claim. The stock-record exception status now explains that the book record must be resolved and that the batch is not cleared.
- Annexure A: every row has a category (recipe record missing; packing requirement or route not recorded; residual bulk awaiting disposition). The introduction is generated from the same rows. A missing recipe record also shows the source status (for example routine intermediate storage) rather than hiding the difference.
- Summary cards no longer repeat "No per-material ranking"; the PDF carries one plain limitation sentence. Stock dates are listed by source.
- Plan performance: a mutually exclusive account of every applied batch (commenced on or before the cutoff, after the cutoff, no commencement evidence, not mapped, and any unclassified status shown as such), built from the server rows and checked against the applied count; it states when it does not add up.

## Cache invalidation
Module import token `20261218-pr15` became `20261219-pr16` in every periodic reporting module and the dashboard page; the PWA test harness simulates a later release with `20261219-pr17`. `public/sw.js` is unchanged.

## Production acceptance checklist (iPhone)
1. Manufacturing Inventory Statement, month of Nov 2026: all three stages, then each combination of two, then each single stage. Finished bulk and Bottled issue; a WIP-only request shows the specific "approved, reconciled close" message, not an "unreadable response".
2. PDF and CSV of the statement agree with the table and with each other.
3. Daily 18 Dec: no "Unresolved or missing" as the leading territory; the unassigned amount and share are shown separately; all rupee amounts are grouped with two decimals.
4. Materials wording reads as quantity below requirement and competing demand; Annexure A categories match its introduction.
5. Weekly and Monthly Plan performance lines add up to the applied batches.
6. Reload the PWA once and confirm the new version is served (no stale module).
Workflow closure is not declared until the owner confirms successful PWA operation.
