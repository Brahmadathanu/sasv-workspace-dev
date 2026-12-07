# Inventory Voucher Classification and Accounting Policy

This policy governs the canonical RM, PM and IND ledger, including fuel. The [workflow tracker](WORKFLOW_TRACKER.md) records implementation and acceptance. The [owner decision register](13_APPROVAL_B_BUSINESS_DECISIONS.md) records approved exceptions and source evidence.

## Classification and stock signs

`public.inv_movement_class_rule` is the rule dictionary. `public.inv_classify_movement_line` applies matching rules in ascending priority and ID order. Match predicates include voucher type, entry mode, direction, voucher shape, category, group, narration and cross-godown evidence. `public.inv_movement_resolve_line` adds identity and normalization. Stock quantities use signed direction in the canonical unit. Demand measures apply consumption and replenishment signs to the absolute normalized quantity. Unclassified lines remain evidence and must be reconciled before the applicable period can qualify.

The [7 December rule inventory](receipts/INVENTORY_VOUCHER_RULES_20261207.json) is a generated snapshot. Regenerate it from this read-only query after changing the dictionary.

```sql
select jsonb_agg(to_jsonb(r) - 'created_at' order by rule_priority, id)
from public.inv_movement_class_rule r;
```

| Voucher family | Direction and stock treatment | Consumption and replenishment |
|---|---|---|
| RM and PM Issue, manufacturing journal | Outward issues decrease stock. Inward production stubs have no material stock effect. PM issue vouchers can include classified IND items. | Outward +1/+1. Stub 0/0. |
| RM and PM Issue, other modes | Outward issues decrease stock. Returned usable material increases stock. | Outward +1/+1. Existing inward rules assign −1/−1. Under the approved policy, reversals require a qualifying original issue and quantity reconciliation. |
| Firewood Issue | Fuel outward decreases stock. Qualifying returns increase it. Fire Wood and Varali belong in fuel scope. | Outward +1/+1. Existing inward rule −1/−1. |
| RMS stock journal | Both-leg form or grade conversions preserve both directions. Explicit excess or shortage is a signed stock adjustment. Explicit reference rules currently cover specific return narrations. | Conversion and adjustments 0/0. A verified issue return −1/−1. Other one-sided journals require evidence. |
| Dedicated stock adjustment | Excess inward increases quantity and shortage outward decreases it. | 0/0. |
| Wastage | Outward wastage decreases stock. Inward recovery increases it. Wastage reporting offsets recoveries against losses. | 0/0, with wastage signs +1 outward and −1 inward. |
| Credit Purchase and Purchase | Inward item invoice records financial purchase. The warehouse stock projection posts invoice inward only with reviewed invoice-only evidence. Verified matches preserve financial quantities and suppress duplicate physical quantity. | 0/0. |
| Purchase Return, Debit Note, and outward purchase-invoice entries | A qualifying return outward decreases stock. Verify purchase linkage and financial credit independently. | 0/0. |
| Warehouse Receipt Note | Owner policy recognizes initial inward at the warehouse date. Rule 21 excludes a standalone voucher posting. The governed stock projection posts warehouse receipts and handles linked invoice and correction effects. | 0/0, with financial recognition deferred until qualifying purchase. |
| Regional and production Receipt Notes | Tvm, Kkd and production receipts need movement and identity evidence. FG transfer receipts remain outside RM/PM/IND demand. | 0/0. |
| Stock Transfer and regional stock journals | Physical location legs retain their direction. Opposite legs cancel at enterprise scope for the same identity and unit. Regional journals with incomplete counterpart evidence require reconciliation. | 0/0 for internal transfers. |
| Material Out and Material In | Outsourced processing dispatch is external custody. The evidenced two-leg spray powdering rule retains both location legs. Verify any subsequent return, conversion or loss separately. Other contexts remain scoped exceptions. | 0/0 for custody. Actual processing is recorded when evidenced. |
| Sales, POS and Sales Return | FG sale outward and customer return inward retain physical direction. POS and returns with uncertain material scope require identity and voucher evidence. | 0/0 in the RM/PM/IND policy. |
| Sample Issue, Damage & Breakage, Medical Camp | Preserve physical direction and report the movement separately. | 0/0 under the existing dictionary. |
| Production Note, WIP and production stock journal | Preserve physical production and internal movements with direction. | 0/0. |
| Production Return | Establish whether the entry is FG, a custody reversal, or unused material returned against a consumption-bearing issue. | −1/−1 only for qualified consumption reversal. Unresolved cases retain that status. |
| Sales Order, Purchase Order and Proforma | Commercial intent without physical stock posting. | 0/0. |

## Linked transactions

A production or exhibition return restores physical stock and reverses demand only up to the remaining eligible quantity on the original consumption-bearing issue. Match company, material, date or voucher reference, normalized quantity, and batch, narration or location wherever available. Custody returns and internal transfer returns have zero demand effect. A duplicate claim against the same outward quantity remains unresolved until reconciled. If the source identifies the voucher and material but cannot distinguish the original lines, review the normalized voucher-item-and-unit capacity as a group. Use the current issue-line set fingerprint and the return line hash. Apply the existing line caps and a separate group cap across both kinds of claim. A return present in both registers is withheld, and an amended issue set reopens the voucher-level review.

Warehouse receipt reconciliation requires an evidence-backed allocation across receipt and invoice lines. Keep warehouse receipt quantity and date, purchase quantity, value and posting date, linked quantity, uninvoiced balances and signed corrections separately. Use company and registered financial year, voucher and line identifiers, tracking reference, material and normalized unit, counterpart and chronology. Handle split deliveries and invoices at line level. A changed or deleted source line reopens the relationship for review. An invoice without a prior receipt uses its own physical date after the absence is established. A genuinely unmatched receipt counts physical inward only. Ambiguous relationships withhold affected physical totals where duplication is possible.

Warehouse receipt note 2 on 14 April 2026 and invoice FY26-27-INV1701 on 14 May 2026 contain three illustrative tracking-2 label lines. Erandasukumaram, Hinguvachadi and Poonaikkali have receipt quantities 5,000, 5,000 and 3,000 Nos and invoice quantities 6,000 each. The possible net correction is +1,000, +1,000 and +3,000 Nos for these lines. The invoice has another Erandasukumaram line with tracking 4. Corroborating exact tracking-2 lines are allocated. The three discrepancies remain pending separate counterpart or delivery evidence and an effective date. The invoice date establishes financial posting.

On 28 October 2026, Material Out 5 moved 10,000 Nos of Sudhipathram Kashayam Tablet semi-finished from Warehouse No. 2 to Haridev, Moovattupuzha. Both legs are retained and net to zero stock across locations, with zero demand. A later processing receipt or BOM has yet to be established. RMS 105 on 29 June 2024 re-designated 261.540 Kg from XXPachakarpooramXX into Pachakarpooram - Katta. Both legs resolve to ID 723, yielding zero net stock and demand.

## Source units and material identities

Store original quantity, unit, alternate quantity and alternate unit. Physical unit conversions use `inv_uom_conversion`. Verified item-specific source interpretations use `inv_item_tally_uom_map` before the global Tally unit dictionary. Pack factors require item and pack evidence. Canonical unit changes require a dependency and historical-artifact review.

The owner confirmed that Kadukenna source Ltr quantities were already Kg and Attin Moothram source Kg. quantities were already L. Both rules retain the original numeric quantity at factor 1. The historical 20 G HDPE Wad is inactive and preserves its Nos issues. Uluva: Grade 2 is separately active. The Karkkidaka Kanji alias maps to a purpose-specific dried raw material. The grade reclassifications preserve neutral conversion legs. Jathikka Parippu Grade 2 is distinct from generic Jathikka Parippu. Source provenance and the full identity decision set are recorded in the [owner decision register](13_APPROVAL_B_BUSINESS_DECISIONS.md).

## Migration and review

The canonical contract migration `20261205165747` created the dictionary, ingestion resolver and inventory fact. Subsequent Approval B migrations add analytical guards, stock adjustments, material mappings, evidence dispositions, reference-specific returns and scoped UOM rules. Migrations `20261207064138` and `20261207064421` add the owner-confirmed source declarations, four alias mappings and the spray powdering custody rule. Migration `20261207065407` extends that rule to verified spray drying and classifies explicit inward stock adjustments. Historical derived changes are audited in `inv_movement_derivation_receipt`. Original extraction evidence remains in `inv_movement_extract_batch` and `inv_movement_receipt`.

The v2 monthly and rate views enforce elapsed reporting windows, extraction completeness, freshness and item-specific mapped classification and UOM checks. The v2 identity gate applies to the whole company-month. Verified zero is available only for a verified window. Withheld quantities remain null. `inv_movement_issue_return_link` and its state view validate original issue identity, hashes, dates and available quantity before the canonical demand shadow applies a reversal. `inv_warehouse_receipt_invoice_group` and its member table store governed allocations. The stock posting projection reads their reconciliation status separately from invoice financial quantity and source amount. Purchase-return linkage, outstanding settlement evidence, physical stock-equation acceptance and real downstream cutover remain open. The [residual execution receipt](17_APPROVAL_B_RESIDUAL_EXECUTION_RECEIPT.md) lists the deployed migration versions and acceptance evidence.

## Scoped analytical preview

The scoped month and rate views evaluate each unresolved demand line against the material being reported. A reviewed record can cover a confirmed item, an exhaustive candidate set, a confirmed material category or group, finished goods outside RM/PM/IND demand, or the entire company-month. Missing or stale reviews keep the company-month hold. A source voucher type alone does not establish scope. A PM issue with explicit packaging specifications supports a PM hold when the exact material identity remains open. Retail or returned medicine traffic requires corroborating SKU, sales, transfer or voucher evidence before exclusion.

Record the company, voucher and line keys, date, source hash and evidence used to reach the decision. Item master, classification and exact alias changes are checked against the stored review fingerprint. A changed source or master invalidates the review. Where evidence comes from several source lines, revalidate the counterpart set together. Use only the signed, normalized rebuilt evidence when clearing a quantitative eligibility hold.

Independent consumption completeness and physical stock reconciliation are required for authoritative MOS and stock-netted procurement. The preview can show the observed snapshot and independent planning inputs while withholding a stock-netted output. A verified zero requires every month in the window and fresh reporting coverage. The scoped views do not activate any production reader.
