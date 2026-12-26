# EI Final Closure #641 — Owner actions required before the seed can be committed

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Why these are yours and not mine: granting a permission requires an authenticated admin (`is_admin()` RLS on `user_permissions_canonical`), and `sales_item_scope_approve` requires your own authenticated session (`auth.uid()` + `module:sales-item-classification` edit). I have no authenticated owner session and will not impersonate, insert approval rows directly or bypass either control. Nothing else is pending on my side; when you confirm, I run the (unchanged, already reviewed) seed.

## Action 1 — grant yourself the permission (canonical mechanism)
Utilities Hub > Admin (permission manager, `public/utilities-hub/js/admin.js`): select **your own** account, add target **module:sales-item-classification** (`Sales Item Classification`, assignable), tick **View** and **Edit**, save. Nobody else is touched.

## Action 2 — supersede the 14 classifications through the governed RPC (logged in as yourself)
Open any page of the app while signed in as the owner, open the browser console and paste the block below. It calls `sales_item_scope_approve(alias, 'UNCLASSIFIED', '1900-01-01', reason, expected_latest_id)` once per alias, each protected by the expected latest row id (so it fails closed if anything changed). `UNCLASSIFIED` makes no ownership claim; the canonical SKU alias then classifies the item (`SASV_CANONICAL_PRODUCT` / `SASV_SAMPLE`). Effective `1900-01-01` equals the original rows' date and the new row has the higher id, so **all history** (not only new transactions) re-attributes; the 14 original `OTHER_MANUFACTURING_UNIT` rows stay untouched as history. Run it in a quiet window: each call triggers the existing full sales-month refresh (the seed itself later runs bounded).

```js
const { supabase } = await import('/shared/js/supabaseClient.js');
const items = [ // [alias_text, latest sales_item_scope.id read from production 22 Dec 2026]
 ['CHARMA MAHIMA 75 GM',1],['CHARMA MAHIMA 75 GM - [price withheld]',2],['CHARMA MAHIMA 75 GM MRP [price withheld]',4],['CHARMA MAHIMA 15 GM(Sample)',5],
 ['CHARMA SUDHI 75 GM',6],['CHARMA SUDHI 75 GM - [price withheld]',7],['CHARMA SUDHI 75 GM MRP [price withheld]',9],['CHARMA SUDHI 15 GM(Sample)',10],
 ['KRIPA VIRGIN COCONUT OIL 100 ML',11],['NALLAMANGALAM-BLUE 150 GM',12],['HONEY 250 GM',14],
 ['AGARBATHI - SANDAL 27 GM',18],['AGARBATHI - JASMIN 27 GM',19],['AGARBATHI - RAAT RANI 27 GM',20]];
for (const [alias, id] of items) {
  const { data, error } = await supabase.rpc('sales_item_scope_approve', {
    p_alias: alias, p_scope: 'UNCLASSIFIED', p_effective_from: '1900-01-01', p_expected_latest_id: id, p_inventory_item_id: null,
    p_reason: `Superseded by the canonical traded-product architecture (issue #641, PR #675): previously OTHER_MANUFACTURING_UNIT under the earlier application architecture; this item is now a traded product of SASV and its manufacturing unit is recorded in the approved product hierarchy. Prior classification row ${id} is retained as history.` });
  console.log(alias, error ? 'ERROR ' + error.message : 'new scope row ' + data);
  if (error) break;
}
```
The `?` in the names is the literal 0x3f stored in the Tally names (do not replace it with a rupee sign).

## Then
Tell me "done". I will verify read-only (permission only for your account; 14 new `UNCLASSIFIED` rows with history preserved; no alias exists yet), then run the seed (taxonomy ids 153–156, already created), reconcile everything, and complete the production receipt.
