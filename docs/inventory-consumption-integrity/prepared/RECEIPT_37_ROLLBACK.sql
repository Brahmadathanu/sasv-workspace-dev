-- Rollback for 20261210100000_inv_fg_voucher_registry_dispositions.sql (receipt 37).
-- Restores the exact prior state: lines governed by an R37 rule return to UNCLASSIFIED with
-- rule_id null, zero signs and in_stock_equation=false (the verified pre-state of every one of
-- those lines), then the R37 rules are removed. Nothing else is touched.
-- Run in one transaction.

update public.inv_movement_line l
   set movement_class = 'unclassified', consumption_sign = 0, replenishment_sign = 0, wastage_sign = 0,
       in_stock_equation = false, rule_id = null, classification_status = 'UNCLASSIFIED'
 where l.rule_id in (select id from public.inv_movement_class_rule where note like 'R37:%');

delete from public.inv_movement_class_rule where note like 'R37:%';

delete from supabase_migrations.schema_migrations where version in ('20261210100000','20261210101000');
