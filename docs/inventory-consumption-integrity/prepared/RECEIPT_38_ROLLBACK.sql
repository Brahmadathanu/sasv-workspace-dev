-- Rollback of 20261210130000 (Journal ledger-stock classification). Restores Journal lines to UNCLASSIFIED and removes the R38 rules/policies.
begin;
update public.inv_movement_line
   set movement_class = 'unclassified', consumption_sign = 0, replenishment_sign = 0, wastage_sign = 0,
       in_stock_equation = false, rule_id = null, classification_status = 'UNCLASSIFIED'
 where rule_id in (select id from public.inv_movement_class_rule where note like 'R38:%');
delete from public.inv_movement_class_rule where note like 'R38:%';
delete from public.inv_stock_posting_admission_policy where policy_code in ('JOURNAL_LEDGER_STOCK_IN_ADJ','JOURNAL_LEDGER_STOCK_OUT_ADJ');
delete from supabase_migrations.schema_migrations where version = '20261210130000';
commit;
