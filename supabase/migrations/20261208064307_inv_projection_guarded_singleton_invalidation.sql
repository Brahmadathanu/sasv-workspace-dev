create or replace function app_private.invalidate_inv_months(p_months date[])
returns void language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if p_months is not null and cardinality(p_months)=0 then return; end if;
  -- The publication fence and dirty keys change in the source transaction.
  update app_private.inv_month_projection_control
    set revision=revision+1,rebuild_all=rebuild_all or p_months is null
    where singleton;
  if p_months is not null then
    insert into app_private.inv_month_projection_dirty
    select distinct unnest(p_months) on conflict do nothing;
  end if;
end;
$$;
