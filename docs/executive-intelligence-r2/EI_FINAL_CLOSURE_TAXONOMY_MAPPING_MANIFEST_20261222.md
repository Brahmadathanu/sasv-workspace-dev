# EI Final Closure #641 — Taxonomy and Mapping Manifest (for owner approval; NOTHING applied)

> **Confidentiality note (26 December 2026):** live business figures and names tied to them have been withheld from this public copy. Technical decisions, pins, migration identifiers and outstanding work are unchanged. The originals are held privately by the owner.

Status: **proposal only.** No production write was made. Sub-group 65 (`Ayurveda > Special > Miscellaneous Items`) is **not** used. No licensing classification, MRP, selling price or GST approval is asserted; all SKUs are created inactive.

## Governed creation path (existing, unmodified)
Taxonomy is created only through the existing WP10 RPCs (require `module:manage-subcategories` / `manage-product-groups` / `manage-subgroups`, unique per parent): `rpc_wp10_create_subcategory(category_id, name)`, `rpc_wp10_create_product_group(subcategory_id, name, kind_id)`, `rpc_wp10_create_subgroup(group_id, name)`. `product_groups.kind_id` is mandatory (`product_group_kinds` 1–42 exist; the kind must be chosen by the owner — none is inferred here). The seed (`ei-final-closure-641-seed.sql`) does not create taxonomy; it takes `-v sg_map='{"<product>":<existing sub_group id>}'` and requires a complete category→subcategory→group→sub-group chain, printing `SEED_TAXONOMY`.

## Existing nodes verified read-only (22 Dec 2026)
- Food Products (cat 2) > Misc. Items - FSSAI (sub-cat 6) > Edible Oils (sub-group 66) — exists.
- Other Products (cat 3): only RM Processed / Herbal Powders / Single Ingredient Herbal Powders (sub-group 72) and Santhigiri Bioproducts Vaikom / Beverage Preparations / Instant Beverage Mixes (131) — neither fits incense or general resale.

## Option A (review 2 proposal, finer)
| Product (SKU pack) | Proposed path | Needs creation |
|---|---|---|
| Kripa Virgin Coconut Oil 100 mL | Food Products > Misc. Items - FSSAI > Edible Oils > 66 — **only if pack documentation confirms food nature** | none |
| Honey 250 g | a governed Honey sub-group under a suitable Food Products hierarchy (owner names it) | sub-group (+ group if absent) |
| Agarbathi Jasmin / Raat Rani / Sandal 27 g | Other Products > (owner-named incense group) > incense sub-group | group + sub-group |
| Charma Mahima 75 g (+MRP [price withheld], [price withheld] variants), 15 g sample | Other Products > commercial-goods subcategory > neutral "Charma" group > sub-group | group + sub-group |
| Charma Sudhi 75 g, 15 g sample | same Charma group, distinct sub-group | sub-group |
| Nallamangalam Blue 150 g | Other Products > neutral "Nallamangalam" group > sub-group | group + sub-group |
## Option B (single neutral hierarchy)
`Other Products > Traded Goods > <one group per brand/line> > <sub-group per product>` for all eight, owner-approved; no licensing inference.

## Mapping manifest (identical under both options)
[withheld] traded products, [withheld] SKUs (2 samples separate), [withheld] raw aliases (resolved through `normalize_key`, the one canonical identity shared by sales, stock and the governed writer): `CHARMA MAHIMA 75 GM`, `… MRP [price withheld]`, `… - [price withheld]`, 15 g sample; Charma Sudhi likewise; `KRIPA VIRGIN COCONUT OIL 100 ML`; `NALLAMANGALAM-BLUE 150 GM`; `AGARBATHI - JASMIN / RAAT RANI / SANDAL 27 GM`; `HONEY 250 GM`. Excluded and left visible as exceptions: `[price withheld]` variants (map only when the same physical SKU is verified), `HONEY 100 GM`, 25 g agarbathi, BOM-prefixed spellings.
Expected effect (read-only baseline, to be re-measured by the seed's own `SEED_SALES_RECON` / stock reconciliation, not assumed): stock unmapped [amount withheld] → mapped and visible; sales 1–21 Dec unresolved [amount withheld] → attributed (21 Dec [amount withheld]).

## Owner decision required
Approve Option A or B with exact names and `kind_id`s (and confirm Kripa coconut oil's food nature), then a controlled apply of: the migration, the taxonomy creation via the WP10 RPCs, and the seed with the resulting `sg_map`.

## Owner decision recorded 2026-12-22 and applied (taxonomy only)
Approved hierarchy (manufacturer-based) was created through `rpc_wp10_create_subcategory/product_group/subgroup` as the owner account: Other Products (3) > Traded Goods (25) > {Santhigiri Herbal Soaps ([withheld]) > Soaps ([withheld]): Charma Mahima, Charma Sudhi, Nallamangalam Blue}, {Santhigiri Incense ([withheld]) > Agarbathi ([withheld]): Agarbathi – Jasmin / Raat Rani / Sandal}, {Santhigiri Sneha Oil Mill, Vadakara ([withheld]) > Virgin Coconut Oil ([withheld]): Kripa Virgin Coconut Oil}, {Santhigiri Bhagini Nikethan ([withheld]) > Honey ([withheld]): Honey}. Group kind 30 (Miscellaneous Items) reused for all four; no licensing classification inferred; `is_traded_product` remains the canonical flag independent of the hierarchy. Seed `sg_map` = {"Charma Mahima":153,"Charma Sudhi":153,"Nallamangalam Blue":153,"Agarbathi – Jasmin":154,"Agarbathi – Raat Rani":154,"Agarbathi – Sandal":154,"Kripa Virgin Coconut Oil":155,"Honey":156}. Seed commit pending — see the deployment receipt (existing Sales scope classification of all [withheld] names).
