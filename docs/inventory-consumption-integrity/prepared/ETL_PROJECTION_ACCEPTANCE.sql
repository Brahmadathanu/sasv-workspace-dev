-- Run with a clean projection, fresh coverage, and no active refresh.
-- Each scenario rolls back its evidence and control changes.
begin;
set local lock_timeout='2s';
do $test$
declare k bigint; before_avg numeric; after_avg numeric; result jsonb;
begin
  if not pg_try_advisory_xact_lock(60120261208) then raise exception 'Projection worker busy'; end if;
  select id into strict k from public.inv_stock_item where name='Fire Wood';
  select replenishment_avg_3m into before_avg from app_private.inv_consumption_rate_preview where inv_stock_item_id=k;
  if before_avg is null then raise exception 'Baseline not authoritative'; end if;
  update public.inv_movement_demand_scope
    set line_hash=line_hash
    where (company,voucher_guid,line_key) in (
      select company,voucher_guid,line_key from public.inv_movement_demand_scope
      where voucher_date between '2026-11-01' and '2026-11-30' limit 1);
  if not found then raise exception 'No scope witness in November'; end if;
  if not exists(select 1 from app_private.inv_month_projection_dirty where month_start='2026-11-01') then
    raise exception 'Scope change did not invalidate affected month';
  end if;
  if exists(select 1 from app_private.inv_consumption_rate_preview
            where inv_stock_item_id=k and replenishment_avg_3m is not null) then
    raise exception 'Dirty projection served an old rate';
  end if;
  create temporary table inv_month_projection_stage(id integer) on commit drop;
  begin
    perform app_private.refresh_inv_month_projection();
    raise exception 'Expected staging failure';
  exception when duplicate_table then null;
  end;
  if exists(select 1 from app_private.inv_consumption_rate_preview
            where inv_stock_item_id=k and replenishment_avg_3m is not null) then
    raise exception 'Failed refresh served an old rate';
  end if;
  drop table pg_temp.inv_month_projection_stage;
  result := app_private.refresh_inv_month_projection();
  if result->>'status'<>'PUBLISHED' or result->>'full_rebuild'<>'false' then
    raise exception 'Expected incremental refresh: %',result;
  end if;
  select replenishment_avg_3m into after_avg from app_private.inv_consumption_rate_preview where inv_stock_item_id=k;
  if after_avg is distinct from before_avg then raise exception 'Restored rate differs'; end if;
end
$test$;
rollback;

begin;
set local lock_timeout='2s';
do $regression$
begin
  update public.tally_sales_vreg_snapshot set act_qty_value=0
  where id=(select id from public.tally_sales_vreg_snapshot
           where tally_item_name='BROKEN WHEAT (S)' and voucher_date='2026-06-11'
             and godown_label='Head Office Depot - IK' and act_qty_value>0 limit 1);
  if not found then raise exception 'Reviewed sale evidence missing'; end if;
  if not exists (select 1 from app_private.inv_month_projection_dirty where month_start='2026-06-01')
     or not exists (select 1 from app_private.inv_month_projection_dirty where month_start='2026-10-01') then
    raise exception 'Historical sale and dependent depot-month were not both invalidated';
  end if;
  if exists (select 1 from app_private.inv_consumption_month_preview where month_start='2026-10-01') then
    raise exception 'Dependent depot-month remained visible';
  end if;
end;
$regression$;
rollback;
