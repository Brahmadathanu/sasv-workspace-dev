-- Receipt 37: structural, demand-neutral treatment of one-sided Stock Journal : RMS movements.
--
-- Owner decision (receipt 36 reply, 3.8): supported one-sided RMS movements are demand-neutral stock
-- adjustments; actual consumption / verified wastage stay distinguishable where evidenced.
-- Predicate is structural only (voucher type, shape, direction, RM/PM/IND domain). Narration is not used.
--
-- Priority 43 sits after every existing RMS rule (11 BOTH conversion; 12/13/41/44/45/49 narration rules,
-- including the issue_return rules 44/45 that carry a consumption sign), so nothing already classified
-- changes. Only lines that were UNCLASSIFIED (the 548 G1 stock-only lines) are reclassified. Their stock
-- effect is unchanged: they were already in book stock through the G1 admission policy and remain in the
-- stock equation (in_stock_equation true), with identical quantities. Consumption, replenishment and
-- wastage signs stay 0. Unmapped / non-RM-PM-IND lines are not matched and stay held.
--
-- Rollback: docs/inventory-consumption-integrity/prepared/RECEIPT_37_ROLLBACK.sql (R37:% notes).

insert into public.inv_movement_class_rule
  (rule_priority, voucher_type_like, direction, voucher_shape, item_category_code,
   movement_class, consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, active, note)
select 43, 'Stock Journal : RMS', v.dir, v.shape, v.cat, v.cls, 0, 0, 0, true, true, v.note
from (values
  ('IN','IN_ONLY','RM','adjustment_positive','R37:RMS IN_ONLY RM stock adjustment (structural, demand-neutral)'),
  ('IN','IN_ONLY','PM','adjustment_positive','R37:RMS IN_ONLY PM stock adjustment (structural, demand-neutral)'),
  ('IN','IN_ONLY','IND','adjustment_positive','R37:RMS IN_ONLY IND stock adjustment (structural, demand-neutral)'),
  ('OUT','OUT_ONLY','RM','adjustment_negative','R37:RMS OUT_ONLY RM stock adjustment (structural, demand-neutral)'),
  ('OUT','OUT_ONLY','PM','adjustment_negative','R37:RMS OUT_ONLY PM stock adjustment (structural, demand-neutral)'),
  ('OUT','OUT_ONLY','IND','adjustment_negative','R37:RMS OUT_ONLY IND stock adjustment (structural, demand-neutral)')
) as v(dir, shape, cat, cls, note)
where not exists (select 1 from public.inv_movement_class_rule r where r.note = v.note);

with combos as (
  select distinct l.voucher_type, l.entry_mode, l.direction, l.voucher_shape, l.item_category_code,
         l.item_group_code, l.narration, l.godown, l.dest_godown
  from public.inv_movement_line l
  where l.classification_status = 'UNCLASSIFIED' and l.voucher_type = 'Stock Journal : RMS'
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
