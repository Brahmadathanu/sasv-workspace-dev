set local lock_timeout = '3s';
set local search_path = public, pg_catalog;

CREATE VIEW app_private.inv_consumption_month_projection_source AS
WITH fg AS MATERIALIZED (SELECT * FROM app_private.inv_movement_fg_line_preview), demand_scope AS (
SELECT l.id,
    l.company,
    l.voucher_guid,
    l.line_key,
    l.voucher_date,
    l.line_hash,
    l.tally_item_name,
    l.voucher_type,
        CASE
            WHEN f.id IS NOT NULL THEN 'FINISHED_GOODS'::text
            ELSE COALESCE(s.scope_kind, 'GLOBAL'::text)
        END AS scope_kind,
    s.affected_items,
    s.category_code,
    s.group_code,
    COALESCE(f.evidence, s.evidence) AS evidence
   FROM inv_movement_line l
     LEFT JOIN fg f ON f.id = l.id
     LEFT JOIN inv_movement_demand_scope s ON s.company = l.company AND s.voucher_guid = l.voucher_guid AND s.line_key = l.line_key AND s.voucher_date = l.voucher_date AND s.line_hash = l.line_hash AND s.master_hash = inv_movement_scope_master_hash(l.tally_item_name, s.affected_items || s.evidence_item_ids, s.category_code, s.group_code)
  WHERE l.inv_stock_item_id IS NULL AND (l.movement_class <> ALL (ARRAY['production_stub'::text, 'order_no_stock_effect'::text])) AND (l.consumption_sign <> 0 OR l.replenishment_sign <> 0 OR l.classification_status = 'UNCLASSIFIED'::text)
), agg AS (
         SELECT l.company,
            l.inv_stock_item_id AS item_id,
            date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date AS month_start,
            COALESCE(sum(
                CASE
                    WHEN r.id IS NOT NULL THEN r.consumption_delta
                    ELSE l.consumption_sign::numeric * abs(l.qty_norm_signed)
                END) FILTER (WHERE l.norm_status = 'OK'::text), 0::numeric) AS consumed_qty,
            COALESCE(sum(l.wastage_sign::numeric * abs(l.qty_norm_signed)) FILTER (WHERE l.norm_status = 'OK'::text), 0::numeric) AS wastage_qty,
            COALESCE(sum(
                CASE
                    WHEN r.id IS NOT NULL THEN r.consumption_delta
                    ELSE l.replenishment_sign::numeric * abs(l.qty_norm_signed)
                END) FILTER (WHERE l.norm_status = 'OK'::text), 0::numeric) AS replenishment_qty,
            COALESCE(sum(abs(l.qty_norm_signed)) FILTER (WHERE l.movement_class = 'adjustment_positive'::text AND l.norm_status = 'OK'::text), 0::numeric) AS adjustment_positive_qty,
            COALESCE(sum(abs(l.qty_norm_signed)) FILTER (WHERE l.movement_class = 'adjustment_negative'::text AND l.norm_status = 'OK'::text), 0::numeric) AS adjustment_negative_qty,
            count(*) FILTER (WHERE
                CASE
                    WHEN r.id IS NOT NULL THEN r.return_status <> 'VERIFIED_RETURN'::text
                    ELSE l.classification_status = 'UNCLASSIFIED'::text
                END) AS unclassified_lines,
            count(*) FILTER (WHERE l.norm_status <> 'OK'::text AND (l.movement_class <> ALL (ARRAY['production_stub'::text, 'order_no_stock_effect'::text]))) AS unnormalised_lines,
            count(*) FILTER (WHERE l.norm_status <> 'OK'::text AND (l.consumption_sign <> 0 OR l.replenishment_sign <> 0)) AS consumption_uom_issues
           FROM inv_movement_line l
             LEFT JOIN v_inv_movement_return_projection r ON r.id = l.id
          WHERE l.inv_stock_item_id IS NOT NULL
          GROUP BY l.company, l.inv_stock_item_id, (date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date)
        ), scopes AS MATERIALIZED (
         SELECT v_inv_movement_demand_scope_shadow.company,
            date_trunc('month'::text, v_inv_movement_demand_scope_shadow.voucher_date::timestamp with time zone)::date AS month_start,
            v_inv_movement_demand_scope_shadow.scope_kind,
            v_inv_movement_demand_scope_shadow.affected_items,
            v_inv_movement_demand_scope_shadow.category_code,
            v_inv_movement_demand_scope_shadow.group_code,
            count(*) AS lines
           FROM demand_scope v_inv_movement_demand_scope_shadow
          WHERE v_inv_movement_demand_scope_shadow.scope_kind <> 'FINISHED_GOODS'::text
          GROUP BY v_inv_movement_demand_scope_shadow.company, (date_trunc('month'::text, v_inv_movement_demand_scope_shadow.voucher_date::timestamp with time zone)::date), v_inv_movement_demand_scope_shadow.scope_kind, v_inv_movement_demand_scope_shadow.affected_items, v_inv_movement_demand_scope_shadow.category_code, v_inv_movement_demand_scope_shadow.group_code
        ), global_counts AS (
         SELECT scopes.company,
            scopes.month_start,
            sum(scopes.lines)::bigint AS lines
           FROM scopes
          WHERE scopes.scope_kind = 'GLOBAL'::text
          GROUP BY scopes.company, scopes.month_start
        ), target_counts AS (
         SELECT s.company,
            s.month_start,
            i_1.stock_item_id,
            sum(s.lines)::bigint AS lines
           FROM scopes s
             JOIN v_inv_stock_item_with_class i_1 ON (s.scope_kind = ANY (ARRAY['ITEM'::text, 'CANDIDATES'::text])) AND (i_1.stock_item_id = ANY (s.affected_items)) OR s.scope_kind = 'CATEGORY'::text AND i_1.category_code = s.category_code AND (s.group_code IS NULL OR i_1.group_code = s.group_code)
          GROUP BY s.company, s.month_start, i_1.stock_item_id
        ), non_demand AS (
         SELECT l.company,
            date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date AS month_start,
            count(*) AS lines
           FROM inv_movement_line l
             LEFT JOIN fg f ON f.id = l.id
          WHERE l.inv_stock_item_id IS NULL AND f.id IS NULL AND (l.movement_class <> ALL (ARRAY['production_stub'::text, 'order_no_stock_effect'::text])) AND (l.consumption_sign <> 0 OR l.replenishment_sign <> 0 OR l.classification_status = 'UNCLASSIFIED'::text) IS NOT TRUE
          GROUP BY l.company, (date_trunc('month'::text, l.voucher_date::timestamp with time zone)::date)
        )
 SELECT i.id AS inv_stock_item_id,
    mc.month_start,
    mc.expected_company,
    mc.is_elapsed,
    mc.extraction_complete,
    COALESCE(a.consumed_qty, 0::numeric) AS consumed_qty,
    COALESCE(a.wastage_qty, 0::numeric) AS wastage_qty,
    COALESCE(a.replenishment_qty, 0::numeric) AS replenishment_qty,
    COALESCE(a.adjustment_positive_qty, 0::numeric) AS adjustment_positive_qty,
    COALESCE(a.adjustment_negative_qty, 0::numeric) AS adjustment_negative_qty,
    COALESCE(a.unclassified_lines, 0::bigint) AS unclassified_lines,
    COALESCE(a.unnormalised_lines, 0::bigint) AS unnormalised_lines,
    COALESCE(g.lines, 0::bigint) + COALESCE(t.lines, 0::bigint) AS month_unmapped_relevant_lines,
    mc.is_elapsed AND mc.extraction_complete AND (COALESCE(g.lines, 0::bigint) + COALESCE(t.lines, 0::bigint)) = 0 AND COALESCE(a.unclassified_lines, 0::bigint) = 0 AND COALESCE(a.consumption_uom_issues, 0::bigint) = 0 AS month_valid,
        CASE
            WHEN NOT mc.is_elapsed THEN 'MONTH_IN_PROGRESS'::text
            WHEN NOT mc.extraction_complete THEN 'INCOMPLETE_EXTRACTION'::text
            WHEN (COALESCE(g.lines, 0::bigint) + COALESCE(t.lines, 0::bigint)) > 0 THEN 'UNRESOLVED_IDENTITIES'::text
            WHEN COALESCE(a.unclassified_lines, 0::bigint) > 0 THEN 'CLASSIFICATION_INCOMPLETE'::text
            WHEN COALESCE(a.consumption_uom_issues, 0::bigint) > 0 THEN 'UOM_INCOMPLETE'::text
            WHEN COALESCE(a.consumed_qty, 0::numeric) = 0::numeric THEN 'VERIFIED_ZERO'::text
            ELSE 'VALID'::text
        END AS month_status,
    COALESCE(a.consumption_uom_issues, 0::bigint) AS consumption_unnormalised_lines,
    COALESCE(n.lines, 0::bigint) AS month_unmapped_non_demand_lines
   FROM inv_stock_item i
     CROSS JOIN v_inv_movement_month_coverage mc
     LEFT JOIN agg a ON a.company = mc.expected_company AND a.item_id = i.id AND a.month_start = mc.month_start
     LEFT JOIN global_counts g ON g.company = mc.expected_company AND g.month_start = mc.month_start
     LEFT JOIN target_counts t ON t.company = mc.expected_company AND t.month_start = mc.month_start AND t.stock_item_id = i.id
     LEFT JOIN non_demand n ON n.company = mc.expected_company AND n.month_start = mc.month_start
  WHERE (EXISTS ( SELECT 1
           FROM inv_stock_item_class_map cm
             JOIN inv_class_category c ON c.id = cm.category_id
          WHERE cm.stock_item_id = i.id AND (c.code = ANY (ARRAY['RM'::text, 'PM'::text, 'IND'::text]))));

create table app_private.inv_month_projection as
select * from app_private.inv_consumption_month_projection_source with no data;
alter table app_private.inv_month_projection add primary key(inv_stock_item_id,month_start,expected_company);
create index on app_private.inv_month_projection(month_start);

create table app_private.inv_month_projection_control (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0,
  rebuild_all boolean not null default true,
  calendar_month date,
  published_at timestamptz
);
insert into app_private.inv_month_projection_control default values;
create table app_private.inv_month_projection_dirty (
  month_start date primary key
);
revoke all on app_private.inv_consumption_month_projection_source,
  app_private.inv_month_projection,app_private.inv_month_projection_control,
  app_private.inv_month_projection_dirty from public,anon,authenticated;

create function app_private.invalidate_inv_months(p_months date[])
returns void language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if p_months is not null and cardinality(p_months)=0 then return; end if;
  -- The publication fence and dirty keys change in the source transaction.
  update app_private.inv_month_projection_control
    set revision=revision+1,rebuild_all=rebuild_all or p_months is null;
  if p_months is not null then
    insert into app_private.inv_month_projection_dirty
    select distinct unnest(p_months) on conflict do nothing;
  end if;
end;
$$;

create function app_private.capture_inv_month_dependencies()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
declare
  changed text;
  month_query text;
  months date[];
  changed_rows boolean;
begin
  if tg_op='TRUNCATE' then
    perform app_private.invalidate_inv_months(null);
    return null;
  end if;
  changed := case tg_op
    when 'INSERT' then 'select * from new_rows'
    when 'DELETE' then 'select * from old_rows'
    else 'select * from old_rows union all select * from new_rows'
  end;
  case tg_table_name
    when 'inv_movement_line' then
      month_query := $deps$
        select voucher_date day from changed
        union
        select l.voucher_date from changed c
        join public.inv_movement_line l on l.company=c.company and l.voucher_guid=c.voucher_guid
        union
        -- Material name witnesses can change finished-goods treatment in any month.
        select l.voucher_date from (
          select distinct public.normalise_alias_key(tally_item_name) as name_key
          from changed where consumption_sign<>0
            or voucher_type in ('Wastage','Stock Journal : RMS','Receipt Note - WH')
        ) c join public.inv_movement_line l
          on public.normalise_alias_key(l.tally_item_name)=c.name_key
         and l.inv_stock_item_id is null
        union
        -- Issue changes affect every reviewed return competing for that voucher.
        select a.return_date from changed c
        join public.inv_movement_issue_return_link a
          on a.company=c.company and a.issue_guid=c.voucher_guid
        union
        select a.return_date from changed c
        join public.inv_movement_issue_return_voucher_link a
          on a.company=c.company and a.issue_guid=c.voucher_guid
        union
        select other.return_date from changed c
        join (
          select company,return_guid,issue_guid from public.inv_movement_issue_return_link
          union
          select company,return_guid,issue_guid from public.inv_movement_issue_return_voucher_link
        ) linked on linked.company=c.company and linked.return_guid=c.voucher_guid
        join (
          select company,issue_guid,return_date from public.inv_movement_issue_return_link
          union
          select company,issue_guid,return_date from public.inv_movement_issue_return_voucher_link
        ) other on other.company=linked.company and other.issue_guid=linked.issue_guid
      $deps$;
    when 'inv_movement_unmapped_evidence', 'tally_sales_vreg_snapshot', 'tally_purchases_vreg_snapshot' then
      month_query := $deps$
        select voucher_date day from changed
        union
        select l.voucher_date from (select distinct tally_item_name from changed) c
        join public.inv_movement_line l on l.tally_item_name=c.tally_item_name
         and l.inv_stock_item_id is null
      $deps$;
    when 'inv_movement_receipt' then
      month_query := 'select vreg_date day from changed where action=''upsert''';
    when 'inv_movement_extract_batch' then
      month_query := 'select extract_date day from changed';
    when 'inv_movement_demand_scope' then
      month_query := 'select voucher_date day from changed';
    else
      execute 'select exists('||changed||')' into changed_rows;
      if changed_rows then perform app_private.invalidate_inv_months(null); end if;
      return null;
  end case;

  execute 'with changed as materialized ('||changed||'), affected as ('||month_query||
      ') select coalesce(array_agg(distinct date_trunc(''month'',day::timestamp)::date)
              filter(where day is not null),''{}''::date[]) from affected'
    into months;
  perform app_private.invalidate_inv_months(months);
  return null;
end;
$$;
revoke all on function app_private.capture_inv_month_dependencies(),
  app_private.invalidate_inv_months(date[]) from public,anon,authenticated;

create function app_private.refresh_inv_month_projection()
returns jsonb language plpgsql
set search_path=pg_catalog,public
set jit=off
set enable_nestloop=on
as $$
declare
  target_revision bigint;
  current_revision bigint;
  target_month date := date_trunc('month',now() at time zone 'Asia/Kolkata')::date;
  full_rebuild boolean;
  pending date[];
  n bigint;
begin
  if not pg_try_advisory_xact_lock(60120261208) then
    return jsonb_build_object('status','BUSY');
  end if;

  select revision,rebuild_all or calendar_month is distinct from target_month,
         array(select month_start from app_private.inv_month_projection_dirty)
    into target_revision,full_rebuild,pending
  from app_private.inv_month_projection_control;

  if not full_rebuild and cardinality(pending)=0 then
    return jsonb_build_object('status','CURRENT');
  end if;

  create temporary table inv_month_projection_stage on commit drop as
    select * from app_private.inv_consumption_month_projection_source
    where full_rebuild or month_start=any(pending);

  select revision into current_revision from app_private.inv_month_projection_control for update;
  if current_revision<>target_revision then
    return jsonb_build_object('status','SOURCE_CHANGED','revision',current_revision);
  end if;

  delete from app_private.inv_month_projection
    where full_rebuild or month_start=any(pending);
  insert into app_private.inv_month_projection select * from pg_temp.inv_month_projection_stage;
  get diagnostics n=row_count;
  delete from app_private.inv_month_projection_dirty;
  update app_private.inv_month_projection_control
     set rebuild_all=false,calendar_month=target_month,published_at=clock_timestamp();
  return jsonb_build_object('status','PUBLISHED','rows',n,'full_rebuild',full_rebuild,'revision',target_revision);
end;
$$;
revoke all on function app_private.refresh_inv_month_projection() from public,anon,authenticated;
