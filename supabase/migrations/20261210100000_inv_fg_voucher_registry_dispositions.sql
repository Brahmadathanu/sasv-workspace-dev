-- Receipt 37: owner-confirmed finished-goods voucher dispositions in the canonical registry.
--
-- Scope: classification only. Voucher type is the primary determinant; narration is not used.
-- No stock, demand or posting rule changes: every new class carries zero consumption,
-- replenishment and wastage signs, and no new class is evidence-only (so ingest keeps the lines
-- in inv_movement_line, which v_inv_movement_fg_disposition relies on).
--
-- in_stock_equation is false for every disposition: these items are outside the RM/PM/IND book-stock
-- equation (unmapped finished goods), and true would make the posting view mislabel them UOM_REVIEW.
--
-- Guard rows come first (priority 72): a line whose item is mapped to RM / PM / IND under one of
-- these voucher types is NOT admitted by the dispositions and stays UNCLASSIFIED (explicit review).
-- Existing rule 47 (priority 71, owner-approved spray custody) is untouched and still wins for
-- Material Out. Single-sided Material Out lines stay UNCLASSIFIED (no structural evidence).
--
-- Rollback: docs/inventory-consumption-integrity/prepared/RECEIPT_37_ROLLBACK.sql

insert into public.inv_movement_class_rule
  (rule_priority, voucher_type_like, direction, voucher_shape, item_category_code,
   movement_class, consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, active, note)
select v.p, v.vt, v.dir, v.shape, v.cat, v.cls, 0, 0, 0, v.eq, true, v.note
from (values
  (72,'POS',null,null,'RM','unclassified',false,'R37:guard:POS:RM'),
  (72,'POS',null,null,'PM','unclassified',false,'R37:guard:POS:PM'),
  (72,'POS',null,null,'IND','unclassified',false,'R37:guard:POS:IND'),
  (72,'Production Return',null,null,'RM','unclassified',false,'R37:guard:Production Return:RM'),
  (72,'Production Return',null,null,'PM','unclassified',false,'R37:guard:Production Return:PM'),
  (72,'Production Return',null,null,'IND','unclassified',false,'R37:guard:Production Return:IND'),
  (72,'Stock Journal : Tvm',null,null,'RM','unclassified',false,'R37:guard:Stock Journal : Tvm:RM'),
  (72,'Stock Journal : Tvm',null,null,'PM','unclassified',false,'R37:guard:Stock Journal : Tvm:PM'),
  (72,'Stock Journal : Tvm',null,null,'IND','unclassified',false,'R37:guard:Stock Journal : Tvm:IND'),
  (72,'Stock Journal : Kkd',null,null,'RM','unclassified',false,'R37:guard:Stock Journal : Kkd:RM'),
  (72,'Stock Journal : Kkd',null,null,'PM','unclassified',false,'R37:guard:Stock Journal : Kkd:PM'),
  (72,'Stock Journal : Kkd',null,null,'IND','unclassified',false,'R37:guard:Stock Journal : Kkd:IND'),
  (72,'Material In',null,null,'RM','unclassified',false,'R37:guard:Material In:RM'),
  (72,'Material In',null,null,'PM','unclassified',false,'R37:guard:Material In:PM'),
  (72,'Material In',null,null,'IND','unclassified',false,'R37:guard:Material In:IND'),
  (72,'Material Out',null,null,'RM','unclassified',false,'R37:guard:Material Out:RM'),
  (72,'Material Out',null,null,'PM','unclassified',false,'R37:guard:Material Out:PM'),
  (72,'Material Out',null,null,'IND','unclassified',false,'R37:guard:Material Out:IND'),
  (73,'POS','OUT',null,null,'sales_counter',false,'R37:POS OUT counter sale at stall/exhibition godown (FG)'),
  (73,'Production Return','OUT',null,null,'fg_return_disposition',false,'R37:Production Return OUT FG store return, destination not evidenced'),
  (73,'Stock Journal : Tvm',null,'BOTH',null,'material_conversion',false,'R37:Tvm BOTH inter-item transfer/conversion (FG)'),
  (73,'Stock Journal : Tvm','IN','IN_ONLY',null,'adjustment_positive',false,'R37:Tvm IN_ONLY stock adjustment (FG)'),
  (73,'Stock Journal : Tvm','OUT','OUT_ONLY',null,'adjustment_negative',false,'R37:Tvm OUT_ONLY stock adjustment (FG)'),
  (73,'Stock Journal : Kkd',null,'BOTH',null,'material_conversion',false,'R37:Kkd BOTH inter-item transfer/conversion (FG)'),
  (73,'Stock Journal : Kkd','IN','IN_ONLY',null,'adjustment_positive',false,'R37:Kkd IN_ONLY stock adjustment (FG)'),
  (73,'Stock Journal : Kkd','OUT','OUT_ONLY',null,'adjustment_negative',false,'R37:Kkd OUT_ONLY stock adjustment (FG)'),
  (73,'Material In',null,'BOTH',null,'transfer_godown',false,'R37:Material In BOTH paired godown transfer'),
  (73,'Material Out',null,'BOTH',null,'transfer_godown',false,'R37:Material Out BOTH paired godown transfer')
) as v(p, vt, dir, shape, cat, cls, eq, note)
where not exists (select 1 from public.inv_movement_class_rule r where r.note = v.note);

-- Re-resolve only the previously unclassified lines of these voucher types (classification columns
-- only; item mapping, quantities and hashes are not touched).
-- Resolved per distinct predicate combination (set-based), then applied by join.
with combos as (
  select distinct l.voucher_type, l.entry_mode, l.direction, l.voucher_shape, l.item_category_code,
         l.item_group_code, l.narration, l.godown, l.dest_godown
  from public.inv_movement_line l
  where l.classification_status = 'UNCLASSIFIED'
    and l.voucher_type in ('POS','Production Return','Stock Journal : Tvm','Stock Journal : Kkd','Material In','Material Out')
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
