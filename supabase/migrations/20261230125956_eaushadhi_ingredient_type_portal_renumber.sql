-- The portal renumbered its Ingredient Type list; match by name. Older types no longer listed are left as they are.
do $$
declare n integer;
begin
  update regulatory.portal_option o set external_id = v.new_id
  from (values
    ('1','22','ACTIVE INGREDIENTS'), ('40','41','ACTIVE INGREDIENT (PROCESSED)'), ('17','23','BASE (EXCIPIENTS)'),
    ('15','38','COLOR'), ('13','39','EXCIPIENTS'), ('12','35','FLAVOR'), ('11','34','FRAGRANCE'),
    ('10','33','INERT'), ('5','36','PRESERVATIVE'), ('2','37','SOLVENT'), ('42','43','SWEETNER')
  ) v(old_id, new_id, name)
  where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'INGREDIENT_TYPE'
    and o.external_id = v.old_id and o.label = v.name;
  get diagnostics n = row_count;
  if n <> 11 then raise exception 'Expected 11 ingredient types, updated %', n; end if;
end $$;
