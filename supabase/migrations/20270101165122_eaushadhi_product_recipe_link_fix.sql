set local lock_timeout = '800ms';
alter table regulatory.source_composition_line drop constraint source_composition_line_recipe_line_id_fkey;

create or replace function regulatory.eaushadhi_recipe_owns_v1(p_product_id integer) returns boolean
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
  select not regulatory.eaushadhi_is_classical_v1(p_product_id) $$;

create or replace function regulatory.eaushadhi_recipe_sync_v1(p_product_id integer, p_actor uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare
  v_hold text; d record; r record; m regulatory.source_composition_line%rowtype; x regulatory.eaushadhi_line_review%rowtype; v_old regulatory.eaushadhi_line_review%rowtype;
  v_latest regulatory.source_line_resolution%rowtype; v_id bigint; v_pname text; v_term bigint; v_approver uuid; v_actor uuid;
  v_added int := 0; v_changed int := 0; v_removed int := 0; v_ready int := 0;
  v_claims text := current_setting('request.jwt.claims', true); v_sub text := current_setting('request.jwt.claim.sub', true);
  v_type bigint; v_form bigint; v_part bigint; v_unit bigint; v_aspart bigint;
  v_carry regulatory.eaushadhi_line_review%rowtype;
begin
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  v_hold := regulatory.eaushadhi_recipe_hold_v1(p_product_id);
  if v_hold is not null then return jsonb_build_object('product_id', p_product_id, 'held', v_hold); end if;
  select pr.approved_by into v_approver from public.product_recipe pr where pr.product_id = p_product_id;
  v_actor := coalesce(v_approver, p_actor);
  if v_approver is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_approver, 'role', 'authenticated')::text, true),
            set_config('request.jwt.claim.sub', v_approver::text, true);
  end if;
  perform set_config('eaushadhi.recipe_sync', 'on', true);
  perform regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, v_actor);
  select coalesce(nullif(btrim(v.product_name), ''), 'Product ' || p_product_id) into v_pname from public.v_product_details v where v.product_id = p_product_id limit 1;
  select o.id into v_type from regulatory.portal_option o where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'INGREDIENT_TYPE' and o.is_active and o.label = 'ACTIVE INGREDIENTS' limit 1;
  select o.id into v_form from regulatory.portal_option o where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'INGREDIENT_FORM' and o.is_active and o.external_id = '2' limit 1;
  select o.id into v_aspart from regulatory.portal_option o where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'PART_USED' and o.is_active and o.external_id = '124' limit 1;

  for d in select * from regulatory.eaushadhi_recipe_diff_v1(p_product_id) loop
    if d.recipe_line_id is null then
      delete from regulatory.eaushadhi_line_review where source_composition_line_id = d.source_line_id;
      update regulatory.source_composition_line set match_status = 'REJECTED' where id = d.source_line_id;
      v_removed := v_removed + 1; continue;
    end if;
    select l.id, l.line_no, l.ingredient_id, l.part_id, p.name as part_name, l.quantity, l.is_purified, u.code as unit, l.is_qs,
           l.publication_id, b.text_name as book, nullif(btrim(l.reference_chapter), '') as chapter, nullif(btrim(l.reference_page), '') as page, nullif(btrim(l.reference_yoga), '') as yoga,
           case when l.is_qs then 'q.s.' else nullif(concat_ws(' ', trim_scale(l.quantity)::text, u.code), '') end as qtext,
           'For ' || trim_scale(pr.basis_quantity)::text || ' ' || pr.basis_unit as for_each,
           coalesce((select n.name_roman from public.ingredient_name n where n.ingredient_id = i.id and n.name_type = 'SANSKRIT' and n.name_roman is not null and (n.part_id = l.part_id or n.part_id is null) order by (n.part_id is not null) desc, n.is_main desc, n.id limit 1),
                    i.common_name, i.scientific_name, i.chemical_name, i.trade_name,
                    (select coalesce(n.name_roman, n.name_native) from public.ingredient_name n where n.ingredient_id = i.id order by n.is_main desc, n.id limit 1)) as new_name,
           coalesce(i.scientific_name, i.chemical_name, i.common_name, i.trade_name) as sci
      into r from public.product_recipe pr join public.product_recipe_line l on l.recipe_id = pr.id join public.ingredient i on i.id = l.ingredient_id
      left join public.officinal_part p on p.id = l.part_id left join public.inv_uom u on u.id = l.uom_id left join public.publication_details b on b.id = l.publication_id
     where l.id = d.recipe_line_id;
    v_term := (select t.controlled_term_id from regulatory.officinal_part_term t where t.part_id = r.part_id and t.domain_code = 'PART_USED' limit 1);
    v_id := d.source_line_id;
    v_carry := null;
    if v_id is not null and regulatory.eaushadhi_line_is_evidenced_v1(v_id) then
      select * into v_carry from regulatory.eaushadhi_line_review where source_composition_line_id = v_id;
      if cardinality(d.fields) = 0 or v_carry.review_status = 'VERIFIED' then continue; end if;
      delete from regulatory.eaushadhi_line_review where source_composition_line_id = v_id;
      update regulatory.source_composition_line set match_status = 'REJECTED' where id = v_id;
      v_id := null;
    end if;

    if v_id is null then
      insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, line_origin, recipe_line_id, recipe_purified,
          raw_ingredient_name, raw_scientific_name, raw_part_used, raw_quantity_text, raw_quantity_value, raw_unit_text, raw_for_each_text,
          raw_reference_text, reference_publication_id, reference_chapter, reference_page, reference_yoga, created_by)
      values (null, null, coalesce(v_pname, 'Product ' || p_product_id), p_product_id, 'DIRECT_ENTRY', 'MANUAL', r.id, r.is_purified,
          r.new_name, r.sci, r.part_name, r.qtext, r.quantity, r.unit, r.for_each, r.book, r.publication_id, r.chapter, r.page, r.yoga, v_actor)
      returning id into v_id;
      insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, part_used_term_id, reference_publication_id, resolution_status, match_method, rationale, resolved_by)
      values (v_id, p_product_id, r.ingredient_id, v_term, r.publication_id, 'REVIEW_REQUIRED', 'PRODUCT_RECIPE', 'Taken from the approved product recipe', v_actor);
      insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, created_by, suggestion_basis,
          selected_ingredient_type_option_id, selected_ingredient_form_option_id, selected_part_used_option_id, selected_measurement_option_id)
      values (v_id, p_product_id, v_actor, jsonb_build_object('origin', 'PRODUCT_RECIPE'), v_carry.selected_ingredient_type_option_id, v_carry.selected_ingredient_form_option_id,
          case when not ('part' = any (d.fields)) then v_carry.selected_part_used_option_id end, case when not ('unit' = any (d.fields)) then v_carry.selected_measurement_option_id end);
      v_added := v_added + 1;
    else
      select * into m from regulatory.source_composition_line where id = v_id;
      if cardinality(d.fields) > 0 or m.recipe_line_id is distinct from r.id then
        if exists (select 1 from regulatory.eaushadhi_line_review where source_composition_line_id = v_id and review_status = 'VERIFIED') then
          update regulatory.source_composition_line set recipe_line_id = r.id, recipe_purified = r.is_purified, raw_for_each_text = r.for_each where id = v_id;
        else
          update regulatory.source_composition_line s set recipe_line_id = r.id, recipe_purified = r.is_purified,
                 raw_part_used = case when 'part' = any (d.fields) then r.part_name else s.raw_part_used end,
                 raw_quantity_value = r.quantity,
                 raw_quantity_text = case when d.fields && array['quantity', 'unit'] then r.qtext else s.raw_quantity_text end,
                 raw_unit_text = r.unit, raw_for_each_text = r.for_each,
                 raw_reference_text = case when 'book' = any (d.fields) then r.book else s.raw_reference_text end
           where s.id = v_id;
          if r.publication_id is not null then
            update regulatory.source_composition_line s set reference_publication_id = r.publication_id, reference_chapter = r.chapter, reference_page = r.page, reference_yoga = r.yoga where s.id = v_id;
          end if;
          select * into v_latest from regulatory.source_line_resolution q where q.source_composition_line_id = v_id order by q.resolved_at desc, q.id desc limit 1;
          if d.fields && array['ingredient', 'part'] then
            insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, ingredient_type_term_id, ingredient_form_term_id, part_used_term_id,
                reference_publication_id, measurement_unit_term_id, resolution_status, match_method, rationale, supersedes_id, resolved_by)
            values (v_id, p_product_id, r.ingredient_id, v_latest.ingredient_type_term_id, v_latest.ingredient_form_term_id, v_term, coalesce(r.publication_id, v_latest.reference_publication_id),
                case when not ('unit' = any (d.fields)) then v_latest.measurement_unit_term_id end, 'REVIEW_REQUIRED', 'PRODUCT_RECIPE', 'Changed in the approved product recipe', v_latest.id, v_actor);
          end if;
          v_changed := v_changed + 1;
        end if;
      end if;
    end if;

    select * into x from regulatory.eaushadhi_line_review where source_composition_line_id = v_id;
    if x.source_composition_line_id is null or x.review_status = 'VERIFIED' then continue; end if;
    if x.review_status = 'IN_REVIEW' and cardinality(d.fields) > 0 then
      update regulatory.eaushadhi_line_review set review_status = 'PENDING', row_version = row_version + 1, updated_by = v_actor where source_composition_line_id = v_id;
    end if;
    v_old := null;
    select y.* into v_old from regulatory.eaushadhi_line_review y
      join regulatory.source_composition_line s on s.id = y.source_composition_line_id
      left join lateral (select z.ingredient_identity_id from regulatory.source_line_resolution z where z.source_composition_line_id = s.id order by z.resolved_at desc, z.id desc limit 1) res on true
     where y.review_status = 'VERIFIED' and res.ingredient_identity_id = r.ingredient_id and regulatory.eaushadhi_part_key_v1(s.raw_part_used) = lower(coalesce(r.part_name, ''))
     order by y.reviewed_at desc nulls last limit 1;
    v_part := coalesce(case when 'part' = any (d.fields) then null else x.selected_part_used_option_id end,
        (select t.portal_option_id from regulatory.term_portal_mapping t join regulatory.portal_option o on o.id = t.portal_option_id and o.is_active and o.domain_code = 'PART_USED'
          where t.controlled_term_id = v_term and t.mapping_status = 'VERIFIED' and t.effective_to is null limit 1),
        v_old.selected_part_used_option_id, case when r.part_id is null then v_aspart end);
    v_unit := coalesce(case when 'unit' = any (d.fields) then null else x.selected_measurement_option_id end,
        (select o.id from regulatory.portal_option o where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'MEASUREMENT_UNIT' and o.is_active
           and lower(o.label) = lower(case when r.is_qs then 'QS' when r.unit = 'g' then 'GM' when r.unit = 'µg' then 'MCG' when r.unit = 'L' then 'LIT' else r.unit end) order by o.id limit 1));
    update regulatory.eaushadhi_line_review y set
           selected_ingredient_type_option_id = coalesce(y.selected_ingredient_type_option_id, v_old.selected_ingredient_type_option_id, v_type),
           selected_ingredient_form_option_id = coalesce(y.selected_ingredient_form_option_id, v_old.selected_ingredient_form_option_id, v_form),
           selected_part_used_option_id = v_part, selected_measurement_option_id = v_unit,
           review_status = case when v_part is not null and v_unit is not null and not r.is_qs then 'IN_REVIEW' else 'PENDING' end,
           row_version = y.row_version + 1, updated_by = v_actor
     where y.source_composition_line_id = v_id
       and ((y.selected_part_used_option_id, y.selected_measurement_option_id) is distinct from (v_part, v_unit)
         or y.selected_ingredient_type_option_id is null or y.selected_ingredient_form_option_id is null or cardinality(d.fields) > 0
         or y.review_status is distinct from (case when v_part is not null and v_unit is not null and not r.is_qs then 'IN_REVIEW' else 'PENDING' end));
    if found and v_part is not null and v_unit is not null then v_ready := v_ready + 1; end if;
  end loop;

  if v_added + v_changed + v_removed + v_ready > 0 then
    update regulatory.eaushadhi_product_workflow w set row_version = w.row_version + 1, updated_by = v_actor where w.product_id = p_product_id;
  end if;
  perform set_config('eaushadhi.recipe_sync', '', true);
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true), set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  return jsonb_build_object('product_id', p_product_id, 'added', v_added, 'changed', v_changed, 'removed', v_removed, 'for_review', v_ready);
end $$;

create or replace function regulatory.eaushadhi_recipe_line_guard_v1() returns trigger
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_blocked boolean := false;
begin
  if coalesce(current_setting('eaushadhi.recipe_sync', true), '') = 'on' or new.matched_product_id is null then return new; end if;
  if tg_op = 'INSERT' then
    v_blocked := new.line_origin = 'MANUAL' and regulatory.eaushadhi_recipe_owns_v1(new.matched_product_id);
  elsif (new.raw_ingredient_name, new.raw_scientific_name, new.raw_part_used, new.raw_quantity_text, new.raw_quantity_value, new.raw_unit_text, new.match_status)
           is distinct from (old.raw_ingredient_name, old.raw_scientific_name, old.raw_part_used, old.raw_quantity_text, old.raw_quantity_value, old.raw_unit_text, old.match_status) then
    v_blocked := regulatory.eaushadhi_recipe_owns_v1(new.matched_product_id)
             and (new.match_status = 'REJECTED' or exists (select 1 from regulatory.eaushadhi_line_review x where x.source_composition_line_id = old.id));
  elsif (new.raw_reference_text, new.reference_publication_id) is distinct from (old.raw_reference_text, old.reference_publication_id) then
    v_blocked := exists (select 1 from public.product_recipe_line l where l.id = old.recipe_line_id and l.publication_id is not null);
  end if;
  if v_blocked then
    raise exception using errcode = '55000', message = 'FROM_PRODUCT_RECIPE: this product''s composition is kept in Product Recipes; change it there';
  end if;
  return new;
end $$;

create function regulatory.eaushadhi_recipe_identity_guard_v1() returns trigger
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_product integer; v_before bigint;
begin
  if coalesce(current_setting('eaushadhi.recipe_sync', true), '') = 'on' then return new; end if;
  select x.product_id into v_product from regulatory.eaushadhi_line_review x where x.source_composition_line_id = new.source_composition_line_id;
  if v_product is null or not regulatory.eaushadhi_recipe_owns_v1(v_product) then return new; end if;
  select q.ingredient_identity_id into v_before from regulatory.source_line_resolution q
   where q.source_composition_line_id = new.source_composition_line_id order by q.resolved_at desc, q.id desc limit 1;
  if found and v_before is distinct from new.ingredient_identity_id then
    raise exception using errcode = '55000', message = 'FROM_PRODUCT_RECIPE: this product''s composition is kept in Product Recipes; change it there';
  end if;
  return new;
end $$;
create trigger source_line_resolution_recipe_guard before insert on regulatory.source_line_resolution for each row execute function regulatory.eaushadhi_recipe_identity_guard_v1();
revoke all on function regulatory.eaushadhi_recipe_identity_guard_v1() from public, anon, authenticated;

create function public.rpc_eaushadhi_portal_rows_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v jsonb;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  if not exists (select 1 from regulatory.eaushadhi_product_reopen o join regulatory.eaushadhi_product_workflow w on w.product_id = o.product_id
                  where o.product_id = p_product_id and o.closed_at is null and w.entry_status = 'PORTAL_VERIFIED') then return '[]'; end if;
  with was as (
    select fl.ingredient_id as ing, fl.part_used_term_id as part, fl.quantity_value as qty, fl.measurement_term_id as unit, fl.declared_quantity_text as txt
      from regulatory.formulation_version f join regulatory.formulation_line fl on fl.formulation_version_id = f.id
     where f.product_id = p_product_id and f.status = 'APPROVED' and f.effective_to is null),
  now_ as (
    select c.ingredient_identity_id as ing, c.part_used_term_id as part, c.quantity_value as qty, c.measurement_term_id as unit, c.declared_quantity_text as txt
      from regulatory.eaushadhi_working_composition_lines_v1(p_product_id) c),
  gone as (select ing, string_agg(txt, ', ') as txt from was a where not exists (select 1 from now_ b where (b.ing, b.part, b.qty, b.unit) is not distinct from (a.ing, a.part, a.qty, a.unit)) group by ing),
  came as (select ing, string_agg(txt, ', ') as txt from now_ b where not exists (select 1 from was a where (b.ing, b.part, b.qty, b.unit) is not distinct from (a.ing, a.part, a.qty, a.unit)) group by ing)
  select coalesce(jsonb_agg(jsonb_build_object('kind', case when g.ing is null then 'ADDED' when c.ing is null then 'REMOVED' else 'CHANGED' end,
           'ingredient', coalesce(i.common_name, i.scientific_name, i.chemical_name, i.trade_name), 'part', null, 'now', g.txt, 'recipe', c.txt)), '[]') into v
    from gone g full join came c on c.ing = g.ing left join public.ingredient i on i.id = coalesce(g.ing, c.ing);
  return v;
end $$;
revoke all on function public.rpc_eaushadhi_portal_rows_v1(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_portal_rows_v1(integer) to authenticated;
notify pgrst, 'reload schema';