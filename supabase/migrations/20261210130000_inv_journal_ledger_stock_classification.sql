-- Receipt 38: classify Journal ledger-stock lines structurally so they stop gating consumption months.
--
-- Found by the first real parser-v1.2 job (8 Jun 2026 pilot): the 19 recovered Fire Wood Journal lines were admitted to
-- book stock by policy JOURNAL_LEDGER_STOCK_IN (STOCK_POSTED_JOURNAL_BOOK) but stayed classification_status UNCLASSIFIED,
-- which makes the consumption month CLASSIFICATION_INCOMPLETE (Fire Wood June 2026 105,000 Kg lost its valid status).
-- A Journal ledger-stock line is a demand-neutral stock adjustment by structure (owner decision, receipt 36/37: Journal
-- narration is supplementary; stock-only). Predicate is structural: voucher type, direction, shape, RM/PM/IND domain.
--   Journal IN  (any shape)  -> adjustment_positive
--   Journal OUT (shape BOTH, i.e. paired with an inward in the same voucher) -> adjustment_negative
-- Signs 0, in_stock_equation false: the stock effect keeps flowing through the existing admission policy, so no quantity
-- moves twice. Two policy rows are added for the new classes (same posted status and required parse flag as the originals,
-- which stay active and simply stop matching). OUT_ONLY Journals remain unclassified and unadmitted.
-- Rollback: docs/inventory-consumption-integrity/prepared/RECEIPT_38_ROLLBACK.sql (R38:% notes).

insert into public.inv_movement_class_rule
  (rule_priority, voucher_type_like, direction, voucher_shape, item_category_code,
   movement_class, consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, active, note)
select 74, 'Journal', v.dir, v.shape, v.cat, v.cls, 0, 0, 0, false, true, v.note
from (values
  ('IN',  null::text, 'RM',  'adjustment_positive', 'R38:Journal IN RM ledger-stock adjustment (structural, demand-neutral)'),
  ('IN',  null::text, 'PM',  'adjustment_positive', 'R38:Journal IN PM ledger-stock adjustment (structural, demand-neutral)'),
  ('IN',  null::text, 'IND', 'adjustment_positive', 'R38:Journal IN IND ledger-stock adjustment (structural, demand-neutral)'),
  ('OUT', 'BOTH',     'RM',  'adjustment_negative', 'R38:Journal OUT (paired) RM ledger-stock adjustment (structural, demand-neutral)'),
  ('OUT', 'BOTH',     'PM',  'adjustment_negative', 'R38:Journal OUT (paired) PM ledger-stock adjustment (structural, demand-neutral)'),
  ('OUT', 'BOTH',     'IND', 'adjustment_negative', 'R38:Journal OUT (paired) IND ledger-stock adjustment (structural, demand-neutral)')
) as v(dir, shape, cat, cls, note)
where not exists (select 1 from public.inv_movement_class_rule r where r.note = v.note);

insert into public.inv_stock_posting_admission_policy
  (policy_code, voucher_type, voucher_shape, direction, movement_class, item_subcategory_code, posted_status, active, note, required_parse_flag)
select v.code, 'Journal', v.shape, v.dir, v.cls, null, 'STOCK_POSTED_JOURNAL_BOOK', true, v.note, 'LEDGER_ALLOCATION_STOCK'
from (values
  ('JOURNAL_LEDGER_STOCK_IN_ADJ',  null::text, 'IN',  'adjustment_positive', 'R38: classified Journal ledger-stock inward; book stock only, not a purchase, receipt certification or demand signal.'),
  ('JOURNAL_LEDGER_STOCK_OUT_ADJ', 'BOTH',     'OUT', 'adjustment_negative', 'R38: classified outward line inside a Journal that also carries an inward line (net correction); book stock only.')
) as v(code, shape, dir, cls, note)
where not exists (select 1 from public.inv_stock_posting_admission_policy p where p.policy_code = v.code);

with combos as (
  select distinct l.voucher_type, l.entry_mode, l.direction, l.voucher_shape, l.item_category_code,
         l.item_group_code, l.narration, l.godown, l.dest_godown
  from public.inv_movement_line l
  where l.classification_status = 'UNCLASSIFIED' and l.voucher_type = 'Journal'
), c as (
  select k.*, x.rule_id, x.movement_class, x.consumption_sign, x.replenishment_sign, x.wastage_sign, x.in_stock_equation
  from combos k
  cross join lateral public.inv_classify_movement_line(k.voucher_type, k.entry_mode, k.direction,
       k.voucher_shape, k.item_category_code, k.item_group_code, k.narration, k.godown, k.dest_godown) x
  where x.movement_class <> 'unclassified'
)
update public.inv_movement_line l
   set movement_class = c.movement_class, consumption_sign = c.consumption_sign,
       replenishment_sign = c.replenishment_sign, wastage_sign = c.wastage_sign,
       in_stock_equation = c.in_stock_equation, rule_id = c.rule_id,
       classification_status = 'CLASSIFIED'
  from c
 where l.classification_status = 'UNCLASSIFIED'
   and l.voucher_type = c.voucher_type
   and l.entry_mode is not distinct from c.entry_mode
   and l.direction is not distinct from c.direction
   and l.voucher_shape is not distinct from c.voucher_shape
   and l.item_category_code is not distinct from c.item_category_code
   and l.item_group_code is not distinct from c.item_group_code
   and l.narration is not distinct from c.narration
   and l.godown is not distinct from c.godown
   and l.dest_godown is not distinct from c.dest_godown;
