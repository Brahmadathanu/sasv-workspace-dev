set local lock_timeout = '2s';

-- Reviewed source names are explicit. Resolve canonical IDs by unique current master and unit.
do $seed$
declare v_inserted int;
begin
  with candidate(name,category,unit) as (values
    ('8 x 10 Inch PP Cover - Natural','PM','Kg'),
    ('Adalodaka Thandu (F)','RM','Kg'),
    ('Adalotaka Veru (F)','RM','Kg'),
    ('Akrottu','RM','Kg'),
    ('Badam','RM','Kg'),
    ('Cardamom Essential Oil: Grade 2','RM','Kg'),
    ('Cardamom Essential Oil: Grade 3','RM','Kg'),
    ('Chaama Ari','RM','Kg'),
    ('Cheelanthi Ila (F)','RM','Kg'),
    ('Cheera Vithu - Agriwash','RM','Kg'),
    ('Chiratta Kari Podi - Agriwash','RM','Kg'),
    ('Clove Oil: Grade 2','RM','Kg'),
    ('Elathari','RM','Kg'),
    ('Elavarngapathri (F)','RM','Kg'),
    ('Finger Grip','IND','Nos'),
    ('Kampu','RM','Kg'),
    ('Kasuvandi','RM','Kg'),
    ('Katalati Veru (F)','RM','Kg'),
    ('Kudangal with Pasuvin Neyyu (Milma)','RM','Kg'),
    ('Kunkumam','RM','Kg'),
    ('Kurunthotti - Idukki (D)','RM','Kg'),
    ('Kuthiravali Ari','RM','Kg'),
    ('Label - Karpasasthyadi Kuzhambu 450 ML','PM','Nos'),
    ('Makka Cholam','RM','Kg'),
    ('Manjal Podi','RM','Kg'),
    ('Mootilla Thali (D)','RM','Kg'),
    ('Nallenna - Special','RM','Kg'),
    ('Nallenna - Sudhi','RM','Kg'),
    ('Njaval Poovu (D)','RM','Kg'),
    ('Oruveran Veru (F)','RM','Kg'),
    ('Paathiri Veru (F)','RM','Kg'),
    ('Pacha Kappalandi','RM','Kg'),
    ('Pachakarpooram - Podi','RM','Kg'),
    ('Pasuvin Neyyu - Milma','RM','Kg'),
    ('Pasuvin Neyyu - Special Grade','RM','Kg'),
    ('Perunkurumpa Veru (F)','RM','Kg'),
    ('Pottu Kadala','RM','Kg'),
    ('Putharichunda (F)','RM','Kg'),
    ('Rasa Karpooram','RM','Kg'),
    ('Rasachendooram + Rasakarpooram - Gulika','RM','Kg'),
    ('Sarkkara - Podi','RM','Kg'),
    ('Sooryakanthi Vithu','RM','Kg'),
    ('Soya Bean','RM','Kg'),
    ('SRM006','RM','Kg'),
    ('Thamara Kizhangu (F)','RM','Kg'),
    ('Thavitu: Grade 1','RM','Kg'),
    ('Thetti Ila (F)','RM','Kg'),
    ('Vellathamara Poo (F)','RM','Kg')
  ), matched as (
    select c.name,c.category,min(i.stock_item_id) stock_item_id
    from candidate c
    join public.v_inv_stock_item_with_class i on i.active and i.category_code=c.category
        and public.normalise_alias_key(i.name)=public.normalise_alias_key(c.name)
    join public.inv_uom u on u.id=i.default_uom_id and u.code=c.unit
    where not exists (
      select 1 from public.inv_stock_item_alias a
      where a.source_system='tally' and a.alias_key=public.normalise_alias_key(c.name)
    ) and not exists (
      select 1 from public.sku_aliases s where public.normalise_alias_key(s.alias_text)=public.normalise_alias_key(c.name)
    )
    group by c.name,c.category having count(*)=1
  )
  insert into public.inv_stock_item_alias
    (tally_item_name,source_kind,source_system,alias_key,inv_stock_item_id,status,note)
  select name,case category when 'RM' then 'rm' when 'PM' then 'plm' when 'IND' then 'consumable' end,
         'tally',public.normalise_alias_key(name),stock_item_id,'mapped',
         'Approval B: exact active material master and identical governed source unit'
  from matched;
  get diagnostics v_inserted = row_count;
  if v_inserted <> 48 then
    raise exception 'Expected 48 conflict-free exact Tally aliases, got %',v_inserted;
  end if;
end
$seed$;

create or replace function public.inv_movement_replay_confirmed_approval_b(p_company text,p_day date)
returns bigint
language plpgsql set search_path = pg_catalog, public as $$
declare v_count bigint;
begin
  if p_company is null or p_day is null or not exists (
    select 1 from public.inv_movement_company c
    where c.company=p_company and c.active and p_day between c.fy_from and c.fy_to
  ) then
    raise exception 'Replay requires a reporting date in its registered company';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company || '|' || p_day::text,0));

  with candidates as materialized (
    select l.id,l.company,l.voucher_date,l.voucher_guid,l.line_key,l.line_hash,
           to_jsonb(x) after_fields,
           (select jsonb_object_agg(k,to_jsonb(l)->k) from jsonb_object_keys(to_jsonb(x)) k) before_fields,
           x.*
    from public.inv_movement_line l
    left join public.inv_stock_item_alias eligible
      on l.inv_stock_item_id is null and eligible.tally_item_name=l.tally_item_name
      and eligible.source_system='tally' and eligible.status='mapped'
      and eligible.note='Approval B: exact active material master and identical governed source unit'
    cross join lateral (
      select r.inv_stock_item_id,r.item_category_code,r.item_group_code,r.qty_norm_signed,r.uom_norm_id,r.uom_factor,r.norm_status,
             r.rule_id,r.movement_class,r.consumption_sign,r.replenishment_sign,
             r.wastage_sign,r.in_stock_equation,r.classification_status
      from public.inv_movement_resolve_line(l.tally_item_name,l.voucher_type,l.entry_mode,l.direction,
           l.voucher_shape,l.narration,l.godown,l.dest_godown,l.qty_orig,l.uom_orig) r
      where r.inv_stock_item_id is not distinct from l.inv_stock_item_id
         or eligible.inv_stock_item_id=r.inv_stock_item_id
    ) x
    where l.company=p_company and l.voucher_date=p_day
      and (eligible.id is not null or (l.voucher_type in ('Stock Journal - Stock Adjustement','Purchase Return')
            and l.classification_status='UNCLASSIFIED')
        or ((l.tally_item_name,l.uom_orig) in (('Lokamayahara Kasthuri (Gulika)','Box'),('Kora - Thick','Mtr'))
            and l.inv_stock_item_id is not null and l.norm_status<>'OK'
            and l.movement_class not in ('production_stub','order_no_stock_effect')))
  ), audited as (
    insert into public.inv_movement_derivation_receipt
      (company,voucher_date,voucher_guid,line_key,line_hash,correction,before_fields,after_fields)
    select company,voucher_date,voucher_guid,line_key,line_hash,case when before_fields->>'inv_stock_item_id' is null and after_fields->>'inv_stock_item_id' is not null
                then 'exact-material-identity-v1' else 'confirmed-adjustment-return-and-uom-v1' end,before_fields,after_fields
    from candidates where before_fields is distinct from after_fields
    on conflict do nothing
    returning company,voucher_date,voucher_guid,line_key
  ), changed as (
    update public.inv_movement_line l
    set inv_stock_item_id=c.inv_stock_item_id,item_category_code=c.item_category_code,item_group_code=c.item_group_code,
        qty_norm_signed=c.qty_norm_signed,uom_norm_id=c.uom_norm_id,uom_factor=c.uom_factor,norm_status=c.norm_status,
        rule_id=c.rule_id,movement_class=c.movement_class,consumption_sign=c.consumption_sign,
        replenishment_sign=c.replenishment_sign,wastage_sign=c.wastage_sign,
        in_stock_equation=c.in_stock_equation,classification_status=c.classification_status
    from candidates c join audited a using(company,voucher_date,voucher_guid,line_key)
    where l.id=c.id
    returning 1
  )
  select count(*) into v_count from changed;
  return v_count;
end
$$;
