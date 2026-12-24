-- E-Aushadhi native preparation: READ-ONLY row preservation fingerprint (single SELECT; safe against production).
-- One line per ordinary table in schema regulatory: row count and an order-independent SHA-256-class digest (md5 over the sorted per-row md5 of the row as jsonb),
-- excluding only the columns the migration ADDS (line_origin and the four selected_*_term_id draft columns). Run before and after the cutover: every line
-- must be identical (audit_event is excluded because audit triggers legitimately append to it; the new columns are not part of the digest; a new table has no pre-image line).
select t.relname as table_name,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', t.nspname, t.relname), false, true, '')))[1]::text as row_count,
       (xpath('/row/h/text()', query_to_xml(format(
         'select md5(coalesce(string_agg(x.h, '','' order by x.h), '''')) as h from (select md5((to_jsonb(r) - array[''line_origin'',''selected_system_term_id'',''selected_medicine_class_term_id'',''selected_dosage_form_term_id'',''selected_subtype_term_id''])::text) as h from %I.%I r) x',
         t.nspname, t.relname), false, true, '')))[1]::text as row_digest
from (select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where c.relkind = 'r' and n.nspname = 'regulatory' and c.relname not in ('eaushadhi_responsibility_setting', 'audit_event')) t
order by 1;
