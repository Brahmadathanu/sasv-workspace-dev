-- PREPARED, NOT APPLIED. Receipt 35. Owner decision required (see approval package, gate 5).
-- Journal vouchers whose narration records a purchase and whose stock sits under a ledger entry
-- (evidence: 8 Jun 2026, 19 vouchers, Fire Wood, 224,490 Kg, godown Warehouse No.2, narrations 'Being purchase of fire wood ...').
-- One narrow rule: plain 'Journal', inward, inward-only, narration mentions a purchase -> movement_class 'purchase'
-- (in the stock equation; consumption/replenishment/wastage signs 0). Such lines then meet the SAME invoice-only
-- book rule as every other purchase line (WAREHOUSE_INVOICE_ONLY_ITEMS_PREPARED.sql). Other Journal lines stay unclassified.
-- Apply only AFTER the parser v1.2 is installed and BEFORE the targeted replay. Idempotent. Rollback at the end.
begin;
insert into public.inv_movement_class_rule
  (rule_priority, voucher_type_like, direction, voucher_shape, narration_regex, movement_class,
   consumption_sign, replenishment_sign, wastage_sign, in_stock_equation, active, note)
select 62, 'Journal', 'IN', 'IN_ONLY', 'purchas', 'purchase', 0, 0, 0, true, true,
       'Journal purchase booking with ledger-nested stock allocation (parser v1.2); receipt 35'
where not exists (select 1 from public.inv_movement_class_rule
                  where voucher_type_like = 'Journal' and movement_class = 'purchase' and narration_regex = 'purchas');
-- Verify: exactly one active row.
-- select count(*) from public.inv_movement_class_rule where voucher_type_like='Journal' and active;
commit;
-- ROLLBACK: delete from public.inv_movement_class_rule where voucher_type_like='Journal' and movement_class='purchase' and narration_regex='purchas';
--           then re-run inv_reclassify_movements for the affected lines.
