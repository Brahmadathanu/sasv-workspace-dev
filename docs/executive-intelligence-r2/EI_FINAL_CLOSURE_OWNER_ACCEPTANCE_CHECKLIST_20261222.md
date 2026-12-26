# EI Final Closure (#641) - owner acceptance checklist (signed-in, preview)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Preview base: `https://deploy-preview-675--sasv-utilities-hub.netlify.app` (PR #675, head `f10f119`). Use your own signed-in session. Nothing here writes to production except step A4, which is optional and is your decision. Do not force a summary refresh.

Expected cache token on every page: `20261222-pr28`. Paste in the browser console on any page:
```js
[...document.querySelectorAll('script[src],link[href]')].map(e=>e.src||e.href).filter(u=>/20261222-pr/.test(u)).map(u=>u.match(/20261222-pr\d+/)[0]).filter((v,i,a)=>a.indexOf(v)===i)
```
Expected: `["20261222-pr28"]` (no `pr26`).

## A. Manage Products - `/shared/manage-products.html`
1. Open a product. Expected: an **Origin** select (Manufactured / Traded); register has an Origin column.
2. A4 (optional, writes): change a test product's Origin and save. Expected: summary shows an Origin line; saved value persists; no other field changes. Deactivate re-sends the stored flag (origin unchanged).
3. Refusal path: if the server refuses, you see message + detail + hint and "The product origin was not changed."

## B. Stock Checker - `/shared/stock-checker.html`
1. Origin filter `#sc-origin`: All / Manufactured / Traded. Expected register rows: All **[withheld]**; Traded shows only traded SKUs with a "Traded" tag; inactive SKUs carry an "Inactive SKU" tag; cover shows "-" where null (never 0).
2. Open the value modal. Expected: stock value [amount withheld] = manufactured [amount withheld] + held traded [amount withheld] + inactive manufactured residual [amount withheld].
3. Export CSV. Expected: Origin and SKU status columns and a "Total value (server)" row equal to the screen value. Commercial export includes traded stock.
4. Coverage PDFs (national / region / HO depot) exclude traded products (manufacturing coverage only); commercial valuation does not.
5. Mobile: resize to 320, 390, 768 px. Expected: no horizontal overflow, controls >= 44 px.

## C. Fill Planner - `/shared/fill-planner.html`
1. Product picker lists no traded product (e.g. none of the [withheld] traded SKUs). Expected: fill-only register context [withheld] rows.
2. Open a stale/unknown link. Expected: "not available for fill planning ... Nothing was calculated. Choose another product." with no substitution.

## D. Production Execution Queue (PEQ)
1. Open PEQ. Expected: [withheld] rows, zero traded; RM display renders without console errors.

## E. Executive Intelligence - `/shared/executive-mis-dashboard.html`, Finished Goods
1. Reconciliation shows "Manufactured active stock + held traded stock" and "Inactive manufactured residual stock" with the split sub-line. Expected total commercial EI scope **[amount withheld]** ([amount withheld] + [amount withheld]).
2. Traded SKU rows show "Cover not available - traded stock". If origin lookup is denied the origin is unknown, never guessed.
3. FG export includes an Origin column; export total equals screen.
4. Console check (no origin request errors):
```js
performance.getEntriesByType('resource').filter(r=>/products\?/.test(r.name)).map(r=>r.name.split('?')[1])
```
Expected: only `select=id,is_traded_product` style reads, chunked at 150 ids.

## F. Daily / Weekly / Monthly reports and manufacturing statement
1. Each period shows "Held traded stock" in brief, detail, PDF and story, with the same value across periods.
2. Readiness wording: "Material assessment updating: ..." while a source is changing; "Assessment unavailable: ..." if refresh failed; IND heading "Consumables stock update pending" or "Priority data unavailable". Missing is never shown as zero.
3. Export parity: PDF/Excel/infographic values equal the screen. Manufacturing statement output and email/IST timestamps unchanged from the previously accepted behaviour.

## G. Outstanding, not part of this acceptance
Scheduled summary refresh read-back (next 23 Dec 04:30 IST then 08:30 IST - not forced); performance matrix (24+8), O5/O6/O8 and the 19.4 s / 18.7 s monthly observations; consumables ETL validator patch; IND consumption after Mar 2026 / UOM / lead time; territory reconciliation [amount withheld] vs [amount withheld]; historical aliases; MRP, selling-price and GST approvals before activating the [withheld] traded SKUs; Job 85 retention trend; December month-end / 1 Jan 2027 validation; `user_staff_map` security finding (tracked separately).

Reply with pass/fail per numbered step. No merge, Electron release or #641 closure until ChatGPT's review and your authorisation.
