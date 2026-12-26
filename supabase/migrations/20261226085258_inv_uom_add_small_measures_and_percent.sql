-- Adds mg and µg (Mass), µL (Volume) and % (new Ratio dimension) to the unit master, with conversion factors.
-- A factor reads: 1 from-unit = factor to-units. Additive only; existing rows are not changed. Applied to production 2026-12-26.
insert into public.inv_uom_dimension (name, notes)
select 'Ratio', 'Proportions such as percentage; no conversion to mass, volume or count'
where not exists (select 1 from public.inv_uom_dimension where name = 'Ratio');

insert into public.inv_uom (code, dimension_id, is_base, notes)
select v.code, d.id, false, v.notes
  from (values ('mg','Mass','milligram'), ('µg','Mass','microgram'), ('µL','Volume','microlitre'), ('%','Ratio','percent')) v(code, dim, notes)
  join public.inv_uom_dimension d on d.name = v.dim
 where not exists (select 1 from public.inv_uom u where u.code = v.code);

insert into public.inv_uom_conversion (from_uom_id, to_uom_id, factor, dimension_id, notes)
select f.id, t.id, v.factor, f.dimension_id, v.notes
  from (values ('Kg','mg',1000000::numeric,'1 Kg = 1,000,000 mg'), ('mg','Kg',0.000001,'1 mg = 0.000001 Kg'),
               ('g','mg',1000,'1 g = 1,000 mg'),                  ('mg','g',0.001,'1 mg = 0.001 g'),
               ('g','µg',1000000,'1 g = 1,000,000 µg'),           ('µg','g',0.000001,'1 µg = 0.000001 g'),
               ('mg','µg',1000,'1 mg = 1,000 µg'),                ('µg','mg',0.001,'1 µg = 0.001 mg'),
               ('L','µL',1000000,'1 L = 1,000,000 µL'),           ('µL','L',0.000001,'1 µL = 0.000001 L'),
               ('mL','µL',1000,'1 mL = 1,000 µL'),                ('µL','mL',0.001,'1 µL = 0.001 mL')) v(f, t, factor, notes)
  join public.inv_uom f on f.code = v.f
  join public.inv_uom t on t.code = v.t
 where not exists (select 1 from public.inv_uom_conversion c where c.from_uom_id = f.id and c.to_uom_id = t.id);
