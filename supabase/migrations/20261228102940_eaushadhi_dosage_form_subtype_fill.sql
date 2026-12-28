insert into regulatory.controlled_term(domain_code, code, label, description)
select x.d, btrim(upper(regexp_replace(x.label,'[^A-Za-z0-9]+','_','g')),'_'), x.label,
  'Internal '||case when x.d='DOSAGE_FORM' then 'dosage-form family' else 'product subtype' end||' taken from the licensed product list for e-Aushadhi review; not itself a verified portal option.'
from (select distinct 'DOSAGE_FORM' d, btrim(group_name) label from regulatory.licensed_product_scope
      union select distinct 'PRODUCT_SUBTYPE', btrim(sub_group_name) from regulatory.licensed_product_scope) x
where not exists (select 1 from regulatory.controlled_term t where t.domain_code=x.d and lower(t.label)=lower(x.label));

update regulatory.product_dossier d
   set dosage_form_term_id = coalesce(d.dosage_form_term_id, f.id),
       subtype_term_id = coalesce(d.subtype_term_id, u.id),
       row_version = d.row_version + 1
  from regulatory.licensed_product_scope s
  join regulatory.controlled_term f on f.domain_code='DOSAGE_FORM' and f.is_active and lower(f.label)=lower(btrim(s.group_name))
  join regulatory.controlled_term u on u.domain_code='PRODUCT_SUBTYPE' and u.is_active and lower(u.label)=lower(btrim(s.sub_group_name))
 where s.product_id = d.product_id and (d.dosage_form_term_id is null or d.subtype_term_id is null);
