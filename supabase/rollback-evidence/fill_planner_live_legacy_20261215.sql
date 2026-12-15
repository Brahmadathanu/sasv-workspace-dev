-- Live legacy function captured before authorised production release. Original ACL: postgres, authenticated, service_role EXECUTE only.
CREATE OR REPLACE FUNCTION public.calc_fill_plan(p_product_id bigint, p_bulk_base_qty numeric, p_allow_overshoot boolean DEFAULT false, p_debug boolean DEFAULT false)
 RETURNS TABLE(sku_id bigint, region_code text, units_to_fill integer, used_base_qty numeric, mos numeric, curr_mos numeric, gap_mos numeric, fu_units_pm numeric, su_units numeric, um_base numeric, benefit_per_base numeric)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'public', 'pg_temp'
AS $function$
declare
  v_tot_forecast_base numeric := 0;
  v_tot_stock_base    numeric := 0;
  v_target_mos        numeric := 0;
  v_smallest_um       numeric := null;

  v_gap               numeric := 0;
  v_bulk_left         numeric := 0;

  v_fu                numeric := 0;
  v_gap_row           numeric := 0;
  v_k_target          int := 0;
  v_k_fit             int := 0;
  v_k_add             int := 0;
  v_row_fill          int := 0;

  v_f0                numeric := 30.0;
  v_fmin              numeric := 5.0;

  -- Phase-B (drain) controls
  v_small_left_mult   int := 20;
  v_drain_chunk       int := 10;
  v_small_left_cutoff numeric := 0;

  -- Demand blending + rare-mover caps
  v_sales_k           numeric := 0.8;
  v_rare_nz_months    int     := 2;
  v_rare_max_mos      numeric := 3.0;
  v_cap_eps           numeric := 1e-9;

  -- Safety constants
  v_int_max           numeric := 2147483647;
  v_big_mos           numeric := 1e18;

  -- Forecast spike guard + low-throughput cap (Policy B)
  v_forecast_cap_mult     numeric := 6.0;
  v_avg12_min_for_cap     numeric := 0.20;
  v_low_avg12_threshold   numeric := 1.00;
  v_large_pack_um         numeric := 2.00;
  v_low_throughput_max_mos numeric := 2.50;

  -- Loop vars
  v_pick   record;
  v_region text;

begin
  if coalesce(p_bulk_base_qty,0) <= 0 then
    return;
  end if;

  drop table if exists _plan;
  create temporary table _plan on commit drop as
  with base as (
    select
      fi.sku_id,
      fi.region_code,
      min(fi.net_per_unit_base)::numeric as um,

      sum(coalesce(fi.forecast_units_pm,0)) filter (where fi.godown_code is null)::numeric as fu_region,
      sum(coalesce(fi.stock_units,0))        filter (where fi.godown_code is null)::numeric as su_region,
      sum(coalesce(fi.forecast_units_pm,0)) filter (where fi.godown_code is not null)::numeric as fu_depots,
      sum(coalesce(fi.stock_units,0))        filter (where fi.godown_code is not null)::numeric as su_depots,

      max(coalesce(fi.avg_sales_12m,0))::numeric as avg12,
      max(coalesce(fi.nonzero_months_12m,0))::int as nz12
    from public.v_fill_inputs fi
    where fi.product_id = p_product_id
    group by fi.sku_id, fi.region_code
  ),
  region_rows as (
    select
      b.sku_id,
      b.region_code,
      b.um,

      coalesce(b.fu_region, b.fu_depots, 0)::numeric as fu_raw,
      coalesce(b.su_region, b.su_depots, 0)::numeric as su,

      greatest(
        case
          when coalesce(b.avg12,0) >= v_avg12_min_for_cap
            then least(
              coalesce(b.fu_region, b.fu_depots, 0),
              coalesce(b.avg12,0) * v_forecast_cap_mult
            )
          else
            coalesce(b.fu_region, b.fu_depots, 0)
        end,
        coalesce(b.avg12,0) * v_sales_k
      )::numeric as fu_eff,

      b.avg12,
      b.nz12
    from base b
  )
  select *
  from region_rows
  where (coalesce(fu_raw,0) > 0 or coalesce(su,0) > 0);

  drop table if exists _pref;
  create temporary table _pref on commit drop as
  select distinct
    p.sku_id,
    first_value(p.region_code) over (
      partition by p.sku_id
      order by p.fu_eff desc, p.region_code asc
    ) as pref_region
  from _plan p;

  select sum(p.fu_eff*p.um), sum(p.su*p.um), min(p.um)
    into v_tot_forecast_base, v_tot_stock_base, v_smallest_um
  from _plan p;

  if coalesce(v_tot_forecast_base,0) = 0 then
    return;
  end if;

  v_target_mos := (p_bulk_base_qty + v_tot_stock_base) / v_tot_forecast_base;

  alter table _plan
    add column ideal_cont        numeric,
    add column fill_rd           int default 0,
    add column curr_mos          numeric,
    add column gap_mos           numeric,
    add column region_curr_mos   numeric,
    add column region_gap_mos    numeric,
    add column benefit_per_base  numeric,
    add column loss_per_base     numeric,
    add column sku_max_mos       numeric,
    add column is_blocked        boolean default false;

  -- FIX: add WHERE (required for RPC execution under safe-update rules)
  update _plan p
     set sku_max_mos =
       case
         when coalesce(p.nz12,0) <= v_rare_nz_months
           then least(v_target_mos, v_rare_max_mos)

         when coalesce(p.avg12,0) <= v_low_avg12_threshold
              and coalesce(p.um,0) >= v_large_pack_um
           then least(v_target_mos, v_low_throughput_max_mos)

         else null
       end
   where p.sku_id is not null
     and p.region_code is not null;

  update _plan p
     set ideal_cont = greatest(v_target_mos*p.fu_eff - p.su, 0),
         fill_rd    = 0,
         is_blocked = false
   where p.sku_id is not null and p.region_code is not null;

  v_bulk_left := p_bulk_base_qty
                 - coalesce((select sum(p2.fill_rd*p2.um) from _plan p2), 0);

  update _plan p
     set curr_mos = (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0),
         gap_mos  = greatest(v_target_mos - ((p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0)), 0)
   where p.sku_id is not null and p.region_code is not null;

  drop table if exists _reg;
  create temporary table _reg on commit drop as
    select p.region_code as region_code,
           sum(p.su + p.fill_rd) as rsu,
           sum(p.fu_eff)         as rfu
    from _plan p
    group by p.region_code;

  update _plan p
     set region_curr_mos = r.rsu::numeric / nullif(r.rfu,0),
         region_gap_mos  = greatest(v_target_mos - (r.rsu::numeric / nullif(r.rfu,0)), 0)
  from _reg r
  where p.region_code = r.region_code;

  -- Phase A
  if v_bulk_left >= v_smallest_um then
    loop
      update _plan p
         set benefit_per_base =
           case
             when p.is_blocked then -1e9
             when p.fu_eff <= 0 then 0
             when v_bulk_left < p.um then -1e9
             when p.sku_max_mos is not null
               and (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0) >= p.sku_max_mos - v_cap_eps
               then -1e9
             when p.region_code <> pr.pref_region
                  and coalesce(ppref.gap_mos,0) > 0
                  and v_bulk_left >= coalesce(ppref.um, 1e18)
               then -1e9
             else
               (
                 least(p.gap_mos, 1 / nullif(greatest(p.fu_eff, v_fmin),0))
                 / nullif(p.um,0)
               )
               * (p.fu_eff / (p.fu_eff + v_f0))
               * sqrt(greatest(p.fu_eff, 0))
               * greatest(p.region_gap_mos, 0)
           end
      from _pref pr
      left join _plan ppref
        on ppref.sku_id = pr.sku_id
       and ppref.region_code = pr.pref_region
      where p.sku_id = pr.sku_id;

      select p.sku_id, p.region_code, p.um
        into v_pick
      from _plan p
      order by p.benefit_per_base desc,
               p.fu_eff desc,
               p.um asc,
               p.region_code asc, p.sku_id asc
      limit 1;

      exit when v_pick is null;

      perform 1
      from _plan px
      where px.sku_id = v_pick.sku_id
        and px.region_code = v_pick.region_code
        and px.benefit_per_base > 0;

      if not found then
        exit;
      end if;

      select p.fu_eff, p.gap_mos, p.fill_rd
        into v_fu, v_gap_row, v_row_fill
      from _plan p
      where p.sku_id = v_pick.sku_id and p.region_code = v_pick.region_code;

      v_k_target := greatest(1, ceil(coalesce(v_gap_row,0) * coalesce(v_fu,0))::int);
      v_k_fit := greatest(0, floor(v_bulk_left / v_pick.um)::int);

      select
        least(
          v_int_max,
          greatest(
            floor( (coalesce(p.sku_max_mos, v_big_mos) * p.fu_eff) - (p.su + p.fill_rd) ),
            0
          )
        )::int
      into v_k_add
      from _plan p
      where p.sku_id = v_pick.sku_id and p.region_code = v_pick.region_code;

      v_k_add := least(v_k_target, v_k_fit, v_k_add);

      if v_k_add <= 0 then
        update _plan p
           set is_blocked = true
         where p.sku_id = v_pick.sku_id
           and p.region_code = v_pick.region_code;
        continue;
      end if;

      update _plan p
         set fill_rd = p.fill_rd + v_k_add
       where p.sku_id = v_pick.sku_id
         and p.region_code = v_pick.region_code;

      v_bulk_left := v_bulk_left - (v_k_add * v_pick.um);

      exit when v_bulk_left < v_smallest_um;

      update _plan p
         set curr_mos = (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0),
             gap_mos  = greatest(v_target_mos - ((p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0)), 0)
       where p.sku_id is not null and p.region_code is not null;

      drop table if exists _reg;
      create temporary table _reg on commit drop as
        select p.region_code as region_code,
               sum(p.su + p.fill_rd) as rsu,
               sum(p.fu_eff)         as rfu
        from _plan p
        group by p.region_code;

      update _plan p
         set region_curr_mos = r.rsu::numeric / nullif(r.rfu,0),
             region_gap_mos  = greatest(v_target_mos - (r.rsu::numeric / nullif(r.rfu,0)), 0)
      from _reg r
      where p.region_code = r.region_code;
    end loop;
  end if;

  v_gap := p_bulk_base_qty - (select sum(p.fill_rd*p.um) from _plan p);

  -- Trim if overshoot not allowed
  if not p_allow_overshoot and v_gap < 0 then
    update _plan p
       set curr_mos = (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0)
     where p.sku_id is not null and p.region_code is not null;

    while v_gap < 0 loop
      update _plan p
         set loss_per_base =
           case when p.fu_eff <= 0 or p.fill_rd <= 0 then 1e9
                else 1 / nullif(p.fu_eff,0)
           end
       where p.sku_id is not null and p.region_code is not null;

      select p.sku_id, p.region_code, p.um
        into v_pick
      from _plan p
      where p.fill_rd > 0
      order by p.loss_per_base asc,
               p.um asc,
               p.region_code asc, p.sku_id asc
      limit 1;

      exit when v_pick is null;

      select p.fill_rd
        into v_row_fill
      from _plan p
      where p.sku_id = v_pick.sku_id and p.region_code = v_pick.region_code;

      v_k_fit := ceil((-v_gap) / v_pick.um)::int;
      v_k_add := greatest(1, least(v_k_fit, greatest(0, v_row_fill)));

      update _plan p
         set fill_rd = p.fill_rd - v_k_add
       where p.sku_id = v_pick.sku_id
         and p.region_code = v_pick.region_code;

      v_gap := v_gap + (v_k_add * v_pick.um);
    end loop;
  end if;

  -- Phase B: Drain leftover bulk proportionally by REGION share
  update _plan p set is_blocked = false where p.sku_id is not null and p.region_code is not null;

  v_bulk_left := p_bulk_base_qty
                 - coalesce((select sum(p2.fill_rd*p2.um) from _plan p2), 0);

  v_small_left_cutoff := v_smallest_um * greatest(v_small_left_mult, 1);

  drop table if exists _rbase;
  create temporary table _rbase on commit drop as
    select p.region_code,
           sum(p.fu_eff * p.um)::numeric as r_forecast_base
    from _plan p
    where coalesce(p.fu_eff,0) > 0
    group by p.region_code;

  drop table if exists _b0;
  create temporary table _b0 on commit drop as
    select p.region_code,
           sum(p.fill_rd * p.um)::numeric as base_used0
    from _plan p
    group by p.region_code;

  if v_bulk_left >= v_smallest_um then
    loop
      exit when v_bulk_left < v_smallest_um;

      select rb.region_code
        into v_region
      from _rbase rb
      left join (
        select p.region_code,
               (sum(p.fill_rd * p.um) - coalesce(b0.base_used0,0))::numeric as drain_used_base
        from _plan p
        left join _b0 b0 on b0.region_code = p.region_code
        group by p.region_code, b0.base_used0
      ) du on du.region_code = rb.region_code
      where coalesce(rb.r_forecast_base,0) > 0
      order by (coalesce(du.drain_used_base,0) / nullif(rb.r_forecast_base,0)) asc,
               rb.region_code asc
      limit 1;

      exit when v_region is null;

      update _plan p
         set benefit_per_base =
           case
             when p.is_blocked then -1e9
             when p.region_code <> v_region then -1e9
             when p.fu_eff <= 0 then -1e9
             when v_bulk_left < p.um then -1e9
             when p.sku_max_mos is not null
               and (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0) >= p.sku_max_mos - v_cap_eps
               then -1e9
             else
               case
                 when v_bulk_left <= v_small_left_cutoff then
                   (1 / nullif(p.um,0)) * (p.fu_eff / (p.fu_eff + v_f0))
                 else
                   (p.fu_eff * p.um) * (p.fu_eff / (p.fu_eff + v_f0))
               end
           end
       where p.sku_id is not null and p.region_code is not null;

      select p.sku_id, p.region_code, p.um
        into v_pick
      from _plan p
      where p.region_code = v_region
      order by p.benefit_per_base desc,
               (p.fu_eff * p.um) desc,
               p.um asc,
               p.sku_id asc
      limit 1;

      exit when v_pick is null;

      perform 1
      from _plan px
      where px.sku_id = v_pick.sku_id
        and px.region_code = v_pick.region_code
        and px.benefit_per_base > 0;

      if not found then
        exit;
      end if;

      v_k_fit := greatest(0, floor(v_bulk_left / v_pick.um)::int);
      exit when v_k_fit <= 0;

      select
        least(
          v_int_max,
          greatest(
            floor( (coalesce(p.sku_max_mos, v_big_mos) * p.fu_eff) - (p.su + p.fill_rd) ),
            0
          )
        )::int
      into v_k_add
      from _plan p
      where p.sku_id = v_pick.sku_id and p.region_code = v_pick.region_code;

      if v_k_add <= 0 then
        update _plan p
           set is_blocked = true
         where p.sku_id = v_pick.sku_id
           and p.region_code = v_pick.region_code;
        continue;
      end if;

      if v_bulk_left <= v_small_left_cutoff then
        v_k_add := 1;
      else
        v_k_add := least(v_k_fit, greatest(v_drain_chunk, 1), v_k_add);
      end if;

      update _plan p
         set fill_rd = p.fill_rd + v_k_add
       where p.sku_id = v_pick.sku_id
         and p.region_code = v_pick.region_code;

      v_bulk_left := v_bulk_left - (v_k_add * v_pick.um);
    end loop;
  end if;

  -- Phase B2: Remainder finisher (smallest pack first)
  update _plan p set is_blocked = false where p.sku_id is not null and p.region_code is not null;

  v_bulk_left := p_bulk_base_qty
                 - coalesce((select sum(p2.fill_rd*p2.um) from _plan p2), 0);

  if v_bulk_left >= v_smallest_um then
    loop
      exit when v_bulk_left < v_smallest_um;

      select rb.region_code
        into v_region
      from _rbase rb
      left join (
        select p.region_code,
               (sum(p.fill_rd * p.um) - coalesce(b0.base_used0,0))::numeric as drain_used_base
        from _plan p
        left join _b0 b0 on b0.region_code = p.region_code
        group by p.region_code, b0.base_used0
      ) du on du.region_code = rb.region_code
      where coalesce(rb.r_forecast_base,0) > 0
      order by (coalesce(du.drain_used_base,0) / nullif(rb.r_forecast_base,0)) asc,
               rb.region_code asc
      limit 1;

      exit when v_region is null;

      select p.sku_id, p.region_code, p.um
        into v_pick
      from _plan p
      where p.region_code = v_region
        and p.fu_eff > 0
        and p.um <= v_bulk_left
        and not (
          p.sku_max_mos is not null
          and (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0) >= p.sku_max_mos - v_cap_eps
        )
      order by p.um asc, p.fu_eff desc, p.sku_id asc
      limit 1;

      if v_pick is null then
        select p.sku_id, p.region_code, p.um
          into v_pick
        from _plan p
        where p.fu_eff > 0
          and p.um <= v_bulk_left
          and not (
            p.sku_max_mos is not null
            and (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0) >= p.sku_max_mos - v_cap_eps
          )
        order by p.um asc, p.fu_eff desc, p.region_code asc, p.sku_id asc
        limit 1;
      end if;

      exit when v_pick is null;

      update _plan p
         set fill_rd = p.fill_rd + 1
       where p.sku_id = v_pick.sku_id
         and p.region_code = v_pick.region_code;

      v_bulk_left := v_bulk_left - v_pick.um;
    end loop;
  end if;

  -- Phase C: Force-consume remainder (keeps leftover tiny)
  v_bulk_left := p_bulk_base_qty
                 - coalesce((select sum(p2.fill_rd*p2.um) from _plan p2), 0);

  if v_bulk_left >= v_smallest_um then
    loop
      exit when v_bulk_left < v_smallest_um;

      select p.sku_id, p.region_code, p.um
        into v_pick
      from _plan p
      where p.fu_eff > 0
        and p.um <= v_bulk_left
      order by p.um asc, p.fu_eff desc, p.region_code asc, p.sku_id asc
      limit 1;

      exit when v_pick is null;

      update _plan p
         set fill_rd = p.fill_rd + 1
       where p.sku_id = v_pick.sku_id
         and p.region_code = v_pick.region_code;

      v_bulk_left := v_bulk_left - v_pick.um;
    end loop;
  end if;

  -- Recompute MOS fields for output
  update _plan p
     set curr_mos = (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0),
         gap_mos  = greatest(v_target_mos - ((p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0)), 0)
   where p.sku_id is not null and p.region_code is not null;

  drop table if exists _reg;
  create temporary table _reg on commit drop as
    select p.region_code as region_code,
           sum(p.su + p.fill_rd) as rsu,
           sum(p.fu_eff)         as rfu
    from _plan p
    group by p.region_code;

  update _plan p
     set region_curr_mos = r.rsu::numeric / nullif(r.rfu,0),
         region_gap_mos  = greatest(v_target_mos - (r.rsu::numeric / nullif(r.rfu,0)), 0)
  from _reg r
  where p.region_code = r.region_code;

  update _plan p
     set benefit_per_base =
       case
         when p.fu_eff <= 0 then 0
         when v_bulk_left < p.um then -1e9
         when p.sku_max_mos is not null
           and (p.su + p.fill_rd)::numeric / nullif(p.fu_eff,0) >= p.sku_max_mos - v_cap_eps
           then -1e9
         else
           (
             least(p.gap_mos, 1 / nullif(greatest(p.fu_eff, v_fmin),0))
             / nullif(p.um,0)
           )
           * (p.fu_eff / (p.fu_eff + v_f0))
           * sqrt(greatest(p.fu_eff, 0))
           * greatest(p.region_gap_mos, 0)
       end
   where p.sku_id is not null and p.region_code is not null;

  return query
  select
    p.sku_id::bigint                   as sku_id,
    p.region_code::text                as region_code,
    p.fill_rd::int                     as units_to_fill,
    (p.fill_rd * p.um)::numeric        as used_base_qty,
    v_target_mos::numeric              as mos,
    p.curr_mos::numeric                as curr_mos,
    p.gap_mos::numeric                 as gap_mos,
    p.fu_eff::numeric                  as fu_units_pm,
    p.su::numeric                      as su_units,
    p.um::numeric                      as um_base,
    case when p_debug then p.benefit_per_base else null end as benefit_per_base
  from _plan p
  where (p_debug or p.fill_rd > 0)
  order by p.region_code, p.sku_id;

end;
$function$

REVOKE ALL ON FUNCTION public.calc_fill_plan(bigint,numeric,boolean,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.calc_fill_plan(bigint,numeric,boolean,boolean) TO authenticated,service_role;
-- Original table grants and RLS: [{"acl":"{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=arwd/postgres}","rls":true,"force":false,"relation":"sku_forecast_monthly_base"},{"acl":"{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=arwd/postgres}","rls":true,"force":false,"relation":"mrp_plm_fill_plan_monthly"}]
