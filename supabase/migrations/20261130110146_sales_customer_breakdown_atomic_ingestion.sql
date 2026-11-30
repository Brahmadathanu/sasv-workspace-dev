set local lock_timeout='3s';
revoke select, insert, update on public.tally_sales_vreg_snapshot from authenticated, anon;
grant select (id,voucher_date,godown_label,tally_item_name,source_key,inserted_at,act_qty_value,bill_qty_value,canonical_qty_value,parser_version,parser_settings,source_desc,billed_amount_value,billed_amount_abs) on public.tally_sales_vreg_snapshot to authenticated;
grant insert (voucher_date,godown_label,tally_item_name,source_key,act_qty_value,bill_qty_value,canonical_qty_value,parser_version,parser_settings,source_desc,billed_amount_value,billed_amount_abs) on public.tally_sales_vreg_snapshot to authenticated;
grant update (voucher_date,godown_label,tally_item_name,source_key,act_qty_value,bill_qty_value,canonical_qty_value,parser_version,parser_settings,source_desc,billed_amount_value,billed_amount_abs) on public.tally_sales_vreg_snapshot to authenticated;
create function public.ingest_vreg_sales(p_date date,p_company text,p_rows jsonb,p_source_key text,p_source_desc text,p_parser_version text,p_parser_settings jsonb,p_validate_only boolean default false)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare r jsonb; c jsonb; n integer; a numeric; b numeric; v numeric; av numeric; total numeric:=0;
begin
 if p_date is null or p_date>current_date or p_company is distinct from public.vreg_company_for_date(p_date) or p_validate_only is null or coalesce(btrim(p_source_key),'')='' or coalesce(btrim(p_source_desc),'')='' or coalesce(btrim(p_parser_version),'')='' or jsonb_typeof(p_parser_settings) is distinct from 'object' then raise exception 'Invalid sales provenance'; end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Expected rows array'; end if;
 n:=jsonb_array_length(p_rows);
 if n>50000 then raise exception 'Too many rows'; end if;
 if n<>(select count(distinct (x->>'godown_label',x->>'tally_item_name')) from jsonb_array_elements(p_rows) x) then raise exception 'Duplicate aggregate key'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
 if coalesce(btrim(r->>'godown_label'),'')='' or coalesce(btrim(r->>'tally_item_name'),'')='' or jsonb_typeof(r->'customer_breakdown') is distinct from 'array' or not (r ?& array['act_qty_value','bill_qty_value','canonical_qty_value','billed_amount_value','billed_amount_abs']) then raise exception 'Invalid aggregate'; end if;
 if exists(select 1 from unnest(array['act_qty_value','bill_qty_value','canonical_qty_value','billed_amount_value','billed_amount_abs']) k where jsonb_typeof(r->k) is distinct from 'number') then raise exception 'Invalid aggregate numbers'; end if;
 if jsonb_array_length(r->'customer_breakdown')=0 or jsonb_array_length(r->'customer_breakdown')<>(select count(distinct coalesce(x->>'party','')) from jsonb_array_elements(r->'customer_breakdown') x) then raise exception 'Empty or duplicate customer entries'; end if;
 for c in select value from jsonb_array_elements(r->'customer_breakdown') loop
 if jsonb_typeof(c) is distinct from 'object' or not (c ? 'party') or jsonb_typeof(c->'party') not in ('string','null') or exists(select 1 from unnest(array['actual_qty','billed_qty','billed_amount','billed_amount_abs']) k where jsonb_typeof(c->k) is distinct from 'number') or (c->>'billed_amount_abs')::numeric < abs((c->>'billed_amount')::numeric) or (c - array['party','actual_qty','billed_qty','billed_amount','billed_amount_abs']) <> '{}'::jsonb then raise exception 'Invalid customer entry'; end if;
 end loop;
 select sum((x->>'actual_qty')::numeric),sum((x->>'billed_qty')::numeric),sum((x->>'billed_amount')::numeric),sum((x->>'billed_amount_abs')::numeric) into a,b,v,av from jsonb_array_elements(r->'customer_breakdown') x;
 if a is distinct from (r->>'act_qty_value')::numeric or b is distinct from (r->>'bill_qty_value')::numeric or v is distinct from (r->>'billed_amount_value')::numeric or av is distinct from (r->>'billed_amount_abs')::numeric or (case when b<>0 then b else a end) is distinct from (r->>'canonical_qty_value')::numeric then raise exception 'Customer breakdown does not reconcile'; end if;
 total:=total+v;
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('vreg_sales:'||p_date::text,0));
 if n=0 and exists(select 1 from public.tally_sales_vreg_snapshot where voucher_date=p_date) then raise exception 'Refusing empty replacement of existing sales'; end if;
 if not p_validate_only then
 delete from public.tally_sales_vreg_snapshot where voucher_date=p_date;
 insert into public.tally_sales_vreg_snapshot(voucher_date,godown_label,tally_item_name,act_qty_value,bill_qty_value,canonical_qty_value,billed_amount_value,billed_amount_abs,customer_breakdown,source_key,source_desc,parser_version,parser_settings)
 select p_date,x->>'godown_label',x->>'tally_item_name',(x->>'act_qty_value')::numeric,(x->>'bill_qty_value')::numeric,(x->>'canonical_qty_value')::numeric,(x->>'billed_amount_value')::numeric,(x->>'billed_amount_abs')::numeric,x->'customer_breakdown',p_source_key,p_source_desc,p_parser_version,p_parser_settings from jsonb_array_elements(p_rows) x;
 end if;
 return jsonb_build_object('accepted',true,'validate_only',p_validate_only,'voucher_date',p_date,'rows',n,'billed_amount',total);
end $$;
revoke all on function public.ingest_vreg_sales(date,text,jsonb,text,text,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.ingest_vreg_sales(date,text,jsonb,text,text,text,jsonb,boolean) to service_role;
