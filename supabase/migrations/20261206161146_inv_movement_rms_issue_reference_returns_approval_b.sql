set local lock_timeout='2s';

-- The returning carton, jar and label on RMS 25 match the expressly cited PM
-- issue 146. Thalakam Sudhi on RMS 129 matches the cited issue 229.
insert into public.inv_movement_class_rule
  (rule_priority,voucher_type_like,direction,voucher_shape,narration_regex,movement_class,
   consumption_sign,replenishment_sign,wastage_sign,in_stock_equation,note)
values
  (41,'Stock Journal : RMS','IN','IN_ONLY','^Filling[[:space:]]+cancel[[:space:]]+and[[:space:]]+issue return[[:space:]]*\[[0-9/]+[[:space:]]+pm[[:space:]]+[0-9]+[[:space:]]+ref[[:space:]]+[0-9]+\]$','issue_return',-1,-1,0,true,
        'Explicit filling cancellation and return of a referenced PM material issue'),
  (41,'Stock Journal : RMS','IN','IN_ONLY','^Stock return from the issue dated [[:alnum:]/ ]+\(voucher no[[:space:]]*:[[:space:]]*[0-9]+\)$','issue_return',-1,-1,0,true,
        'Explicit stock return citing the original material issue date and voucher');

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
      and eligible.note in ('Approval B: exact active material master and identical governed source unit','Approval B: BOM-supported exact Podimarunnu identity with documented RM source prefix')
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
        or (l.voucher_type='Stock Journal : RMS' and l.direction='OUT' and l.voucher_shape='OUT_ONLY'
            and l.narration ~* '\mstock write-off\M' and l.classification_status='UNCLASSIFIED')
        or (l.voucher_type='Stock Journal : RMS' and l.direction='IN' and l.voucher_shape='IN_ONLY'
            and (l.narration ~* '^Filling[[:space:]]+cancel[[:space:]]+and[[:space:]]+issue return[[:space:]]*\[[0-9/]+[[:space:]]+pm[[:space:]]+[0-9]+[[:space:]]+ref[[:space:]]+[0-9]+\]$' or l.narration ~* '^Stock return from the issue dated [[:alnum:]/ ]+\(voucher no[[:space:]]*:[[:space:]]*[0-9]+\)$')
            and l.classification_status='UNCLASSIFIED' and l.inv_stock_item_id is not null)
        or ((l.tally_item_name,l.uom_orig) in (('Lokamayahara Kasthuri (Gulika)','Box'),('Lokamayahara Kasthuri (Gulika) - Arishtam','Box'),('Kora - Thick','Mtr'),('Kasturikalpa Rasayanam 114 ML','Btl'))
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
