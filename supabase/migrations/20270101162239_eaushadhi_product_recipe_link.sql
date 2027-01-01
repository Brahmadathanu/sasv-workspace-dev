set local lock_timeout = '800ms';
alter table regulatory.source_composition_line add column recipe_line_id bigint references public.product_recipe_line(id) on delete set null;
alter table regulatory.source_composition_line add column recipe_purified boolean;
create index source_composition_line_recipe_line on regulatory.source_composition_line(recipe_line_id) where recipe_line_id is not null;
create table regulatory.eaushadhi_recipe_keep (id bigint generated always as identity primary key, product_id integer not null references public.products(id), fingerprint text not null,
  reason text not null check (length(btrim(reason)) >= 10), kept_by uuid not null, kept_at timestamptz not null default now());
create index eaushadhi_recipe_keep_product on regulatory.eaushadhi_recipe_keep(product_id, id desc);
alter table regulatory.eaushadhi_recipe_keep enable row level security;
revoke all on regulatory.eaushadhi_recipe_keep from public, anon, authenticated;

create function regulatory.eaushadhi_unit_key_v1(p text) returns text language sql immutable set search_path to 'pg_temp' as $$
  select case lower(coalesce(btrim(p), '')) when 'gm' then 'g' when 'gms' then 'g' when 'ltr' then 'l' when 'mcg' then 'µg' else lower(coalesce(btrim(p), '')) end $$;
create function regulatory.eaushadhi_part_key_v1(p text) returns text language sql immutable set search_path to 'pg_temp' as $$
  select lower(coalesce(nullif(btrim(p), '-'), '')) $$;
create function regulatory.eaushadhi_same_book_v1(p_text text, p_publication integer, p_line_publication integer) returns boolean
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
  select p_publication is null or p_line_publication is not distinct from p_publication or exists (
    select 1 from public.publication_details b where b.id = p_publication and p_text is not null and (
      regulatory.normalize_controlled_term_alias(p_text) = regulatory.normalize_controlled_term_alias(b.text_name)
      or exists (select 1 from regulatory.controlled_term_alias a join regulatory.controlled_term_alias c on c.controlled_term_id = a.controlled_term_id and c.domain_code = a.domain_code
                  where a.domain_code = 'REFERENCE_WORK' and a.mapping_status = 'VERIFIED' and a.effective_to is null and c.mapping_status = 'VERIFIED' and c.effective_to is null
                    and regulatory.normalize_controlled_term_alias(a.alias_text) = regulatory.normalize_controlled_term_alias(b.text_name)
                    and regulatory.normalize_controlled_term_alias(c.alias_text) = regulatory.normalize_controlled_term_alias(p_text)))) $$;
create function regulatory.eaushadhi_master_reference_v1(p_product_id integer) returns bigint
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
  select m.portal_option_id
    from (select r.text_id from public.product_references r where r.product_id = p_product_id order by (r.reference_nature = 'Actual') desc, r.id limit 1) p
    join public.publication_details b on b.id = p.text_id
    join regulatory.controlled_term_alias a on a.domain_code = 'REFERENCE_WORK' and a.mapping_status = 'VERIFIED' and a.effective_to is null
         and regulatory.normalize_controlled_term_alias(a.alias_text) = regulatory.normalize_controlled_term_alias(b.text_name)
    join regulatory.term_portal_mapping m on m.controlled_term_id = a.controlled_term_id and m.portal_code = 'E_AUSHADHI' and m.mapping_status = 'VERIFIED' and m.effective_to is null
    join regulatory.portal_option o on o.id = m.portal_option_id and o.domain_code = 'REFERENCE' and o.is_active and o.external_id <> '-1'
   limit 1 $$;
create function regulatory.eaushadhi_recipe_owns_v1(p_product_id integer) returns boolean
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
  select not regulatory.eaushadhi_is_classical_v1(p_product_id)
     and exists (select 1 from public.product_recipe r join public.product_recipe_line l on l.recipe_id = r.id where r.product_id = p_product_id) $$;

create function regulatory.eaushadhi_recipe_diff_v1(p_product_id integer)
returns table(recipe_line_id bigint, source_line_id bigint, fields text[])
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare r record; m record; v_used bigint[] := '{}'; f text[];
begin
  for r in
    select l.id, l.line_no, l.ingredient_id, coalesce(p.name, '') as part, l.quantity, u.code as unit, l.publication_id, l.is_purified,
           'For ' || trim_scale(pr.basis_quantity)::text || ' ' || pr.basis_unit as for_each
      from public.product_recipe pr join public.product_recipe_line l on l.recipe_id = pr.id
      left join public.officinal_part p on p.id = l.part_id left join public.inv_uom u on u.id = l.uom_id
     where pr.product_id = p_product_id order by l.line_no, l.id
  loop
    select s.*, res.ingredient_identity_id as ing into m
      from regulatory.eaushadhi_line_review x join regulatory.source_composition_line s on s.id = x.source_composition_line_id
      left join lateral (select z.ingredient_identity_id from regulatory.source_line_resolution z where z.source_composition_line_id = s.id order by z.resolved_at desc, z.id desc limit 1) res on true
     where x.product_id = p_product_id and not (s.id = any (v_used)) and (s.recipe_line_id = r.id or res.ingredient_identity_id = r.ingredient_id)
     order by (s.recipe_line_id is not distinct from r.id) desc, (regulatory.eaushadhi_part_key_v1(s.raw_part_used) = lower(r.part)) desc,
              (s.raw_quantity_value is not distinct from r.quantity) desc, s.source_row_no, s.id
     limit 1;
    recipe_line_id := r.id;
    if not found then
      source_line_id := null; fields := array['ADDED']; return next; continue;
    end if;
    source_line_id := m.id; v_used := v_used || m.id; f := '{}';
    if m.ing is distinct from r.ingredient_id then f := f || 'ingredient'::text; end if;
    if regulatory.eaushadhi_part_key_v1(m.raw_part_used) <> lower(r.part) then f := f || 'part'::text; end if;
    if m.raw_quantity_value is distinct from r.quantity then f := f || 'quantity'::text; end if;
    if regulatory.eaushadhi_unit_key_v1(m.raw_unit_text) <> regulatory.eaushadhi_unit_key_v1(r.unit) then f := f || 'unit'::text; end if;
    if m.recipe_line_id is not null and m.raw_for_each_text is distinct from r.for_each then f := f || 'basis'::text; end if;
    if m.recipe_line_id is not null and coalesce(m.recipe_purified, false) <> r.is_purified then f := f || 'purified'::text; end if;
    if not regulatory.eaushadhi_same_book_v1(m.raw_reference_text, r.publication_id, m.reference_publication_id) then f := f || 'book'::text; end if;
    fields := f; return next;
  end loop;
  for m in select s.id from regulatory.eaushadhi_line_review x join regulatory.source_composition_line s on s.id = x.source_composition_line_id
            where x.product_id = p_product_id and not (s.id = any (v_used)) order by s.id loop
    recipe_line_id := null; source_line_id := m.id; fields := array['REMOVED']; return next;
  end loop;
end $$;

create function regulatory.eaushadhi_recipe_fingerprint_v1(p_product_id integer) returns text
language sql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
  select case when regulatory.eaushadhi_is_classical_v1(p_product_id) then 'book:' || coalesce(regulatory.eaushadhi_master_reference_v1(p_product_id)::text, '-')
  else (select md5(coalesce(string_agg(concat_ws('|', l.ingredient_id, l.part_id, trim_scale(l.quantity), l.uom_id, l.publication_id, l.is_purified, pr.basis_quantity, pr.basis_unit), ';'
                 order by l.ingredient_id, l.part_id, l.quantity, l.uom_id, l.publication_id), ''))
          from public.product_recipe pr join public.product_recipe_line l on l.recipe_id = pr.id where pr.product_id = p_product_id) end $$;

create function regulatory.eaushadhi_recipe_hold_v1(p_product_id integer) returns text
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_state text; v_reopened boolean;
begin
  if not exists (select 1 from regulatory.product_dossier d where d.product_id = p_product_id) then return 'NOT_IN_EAUSHADHI'; end if;
  if regulatory.eaushadhi_is_classical_v1(p_product_id) then return 'CLASSICAL'; end if;
  if not exists (select 1 from public.product_recipe r where r.product_id = p_product_id and r.status = 'APPROVED') then return 'RECIPE_NOT_APPROVED'; end if;
  v_state := regulatory.eaushadhi_composition_edit_state_v1(p_product_id);
  if v_state is not null then return v_state; end if;
  v_reopened := exists (select 1 from regulatory.eaushadhi_product_reopen o where o.product_id = p_product_id and o.closed_at is null);
  if not v_reopened and exists (select 1 from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id and w.review_status = 'VERIFIED') then return 'PRODUCT_APPROVED'; end if;
  if exists (select 1 from regulatory.eaushadhi_worker_run r where r.product_id = p_product_id and r.run_status in ('RUNNING', 'ENTERED'))
     or exists (select 1 from regulatory.eaushadhi_composition_run r where r.product_id = p_product_id and r.run_status in ('SAVE_ARMED', 'SAVE_AMBIGUOUS')) then return 'ACTIVE_RUN'; end if;
  if exists (select 1 from regulatory.eaushadhi_recipe_diff_v1(p_product_id) d join regulatory.eaushadhi_line_review x on x.source_composition_line_id = d.source_line_id
              where x.review_status = 'VERIFIED' and cardinality(d.fields) > 0) then return 'LINES_APPROVED'; end if;
  return null;
end $$;

create function regulatory.eaushadhi_recipe_sync_v1(p_product_id integer, p_actor uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare
  v_hold text; d record; r record; m regulatory.source_composition_line%rowtype; x regulatory.eaushadhi_line_review%rowtype; v_old regulatory.eaushadhi_line_review%rowtype;
  v_latest regulatory.source_line_resolution%rowtype; v_id bigint; v_pname text; v_term bigint; v_approver uuid; v_actor uuid;
  v_added int := 0; v_changed int := 0; v_removed int := 0; v_ready int := 0;
  v_claims text := current_setting('request.jwt.claims', true); v_sub text := current_setting('request.jwt.claim.sub', true);
  v_type bigint; v_form bigint; v_part bigint; v_unit bigint; v_aspart bigint;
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
      update regulatory.source_composition_line set match_status = 'REJECTED', recipe_line_id = null where id = d.source_line_id;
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

    if v_id is null then
      insert into regulatory.source_composition_line(source_import_id, source_row_no, source_product_name, matched_product_id, match_status, line_origin, recipe_line_id, recipe_purified,
          raw_ingredient_name, raw_scientific_name, raw_part_used, raw_quantity_text, raw_quantity_value, raw_unit_text, raw_for_each_text,
          raw_reference_text, reference_publication_id, reference_chapter, reference_page, reference_yoga, created_by)
      values (null, null, coalesce(v_pname, 'Product ' || p_product_id), p_product_id, 'DIRECT_ENTRY', 'MANUAL', r.id, r.is_purified,
          r.new_name, r.sci, r.part_name, r.qtext, r.quantity, r.unit, r.for_each, r.book, r.publication_id, r.chapter, r.page, r.yoga, v_actor)
      returning id into v_id;
      insert into regulatory.source_line_resolution(source_composition_line_id, product_id, ingredient_identity_id, part_used_term_id, reference_publication_id, resolution_status, match_method, rationale, resolved_by)
      values (v_id, p_product_id, r.ingredient_id, v_term, r.publication_id, 'REVIEW_REQUIRED', 'PRODUCT_RECIPE', 'Taken from the approved product recipe', v_actor);
      insert into regulatory.eaushadhi_line_review(source_composition_line_id, product_id, created_by, suggestion_basis)
      values (v_id, p_product_id, v_actor, jsonb_build_object('origin', 'PRODUCT_RECIPE'));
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

create function regulatory.eaushadhi_recipe_state_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare
  v_classical boolean; v_status text; v_stage text; v_state text := 'NO_RECIPE'; v_diff jsonb := '[]'; v_kept text; v_owns boolean; v_approved_at timestamptz;
  w regulatory.eaushadhi_product_workflow%rowtype; v_reopened boolean; v_ref bigint; v_saved record; v_hold text;
begin
  if not exists (select 1 from regulatory.product_dossier d where d.product_id = p_product_id) then return null; end if;
  v_classical := regulatory.eaushadhi_is_classical_v1(p_product_id);
  select * into w from regulatory.eaushadhi_product_workflow q where q.product_id = p_product_id;
  v_reopened := exists (select 1 from regulatory.eaushadhi_product_reopen o where o.product_id = p_product_id and o.closed_at is null);
  v_stage := case when v_reopened then 'REOPENED' when w.entry_status = 'SUBMITTED' then 'SUBMITTED' when w.entry_status = 'PORTAL_VERIFIED' then 'ON_PORTAL'
                  when coalesce(w.entry_status, 'NOT_STARTED') <> 'NOT_STARTED' then 'PORTAL_STARTED' when w.review_status = 'VERIFIED' then 'APPROVED' else 'OPEN' end;
  select r.status, r.approved_at into v_status, v_approved_at from public.product_recipe r where r.product_id = p_product_id;
  v_owns := regulatory.eaushadhi_recipe_owns_v1(p_product_id);
  if v_classical then
    v_ref := regulatory.eaushadhi_master_reference_v1(p_product_id);
    select c.reference_option_id, c.review_status, o.label into v_saved from regulatory.eaushadhi_classical_reference c
      join regulatory.portal_option o on o.id = c.reference_option_id where c.product_id = p_product_id;
    v_state := 'CLASSICAL';
    if v_saved.review_status = 'VERIFIED' and v_ref is not null and v_ref <> v_saved.reference_option_id then
      v_state := 'CHANGED';
      v_diff := jsonb_build_array(jsonb_build_object('kind', 'CHANGED', 'ingredient', 'Book', 'part', null, 'fields', jsonb_build_array('book'),
                  'now', v_saved.label, 'recipe', (select o.label from regulatory.portal_option o where o.id = v_ref)));
    end if;
  elsif v_owns then
    if v_status is distinct from 'APPROVED' then
      v_state := case when exists (select 1 from public.product_recipe r join public.product_recipe_history h on h.recipe_id = r.id where r.product_id = p_product_id and h.action = 'APPROVED')
                      then 'REVISING' else 'TO_APPROVE' end;
    else
      select coalesce(jsonb_agg(jsonb_build_object(
          'kind', case when d.fields = array['ADDED'] then 'ADDED' when d.fields = array['REMOVED'] then 'REMOVED' else 'CHANGED' end,
          'source_line_id', d.source_line_id, 'fields', to_jsonb(d.fields),
          'ingredient', coalesce(i.common_name, i.scientific_name, i.chemical_name, i.trade_name, s.raw_ingredient_name),
          'part', coalesce(p.name, s.raw_part_used),
          'now', case when s.id is not null then concat_ws(', ', nullif(concat_ws(' ', trim_scale(s.raw_quantity_value)::text, s.raw_unit_text), ''), case when 'part' = any (d.fields) then coalesce(s.raw_part_used, 'no part') end, case when 'book' = any (d.fields) then coalesce(s.raw_reference_text, 'no book') end) end,
          'recipe', case when l.id is not null then concat_ws(', ', case when l.is_qs then 'q.s.' else nullif(concat_ws(' ', trim_scale(l.quantity)::text, u.code), '') end, case when 'part' = any (d.fields) then coalesce(p.name, 'no part') end, case when 'book' = any (d.fields) then b.text_name end) end
        ) order by l.line_no nulls last), '[]') into v_diff
        from regulatory.eaushadhi_recipe_diff_v1(p_product_id) d
        left join public.product_recipe_line l on l.id = d.recipe_line_id
        left join public.ingredient i on i.id = l.ingredient_id
        left join public.officinal_part p on p.id = l.part_id
        left join public.inv_uom u on u.id = l.uom_id
        left join public.publication_details b on b.id = l.publication_id
        left join regulatory.source_composition_line s on s.id = d.source_line_id
       where cardinality(d.fields) > 0;
      v_state := case when jsonb_array_length(v_diff) = 0 then 'IN_STEP' else 'CHANGED' end;
    end if;
  end if;
  if v_state = 'CHANGED' then
    select k.reason into v_kept from regulatory.eaushadhi_recipe_keep k
     where k.product_id = p_product_id and k.fingerprint = regulatory.eaushadhi_recipe_fingerprint_v1(p_product_id) order by k.id desc limit 1;
    if v_kept is not null then v_state := 'KEPT'; end if;
  end if;
  v_hold := case when v_owns and v_status = 'APPROVED' and v_state in ('CHANGED', 'KEPT') then regulatory.eaushadhi_recipe_hold_v1(p_product_id) end;
  return jsonb_build_object('product_id', p_product_id, 'state', v_state, 'classical', v_classical, 'owns', v_owns, 'recipe_status', v_status,
    'approved_at', v_approved_at, 'stage', v_stage, 'differences', v_diff, 'hold', v_hold,
    'can_take', v_owns and v_state in ('CHANGED', 'KEPT') and v_hold is null,
    'can_keep', v_state = 'CHANGED' and (v_classical or v_stage in ('PORTAL_STARTED', 'ON_PORTAL', 'SUBMITTED', 'REOPENED')),
    'kept_reason', v_kept);
end $$;

create function regulatory.eaushadhi_recipe_block_v1(p_product_id integer) returns text
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v text;
begin
  v := regulatory.eaushadhi_recipe_state_v1(p_product_id) ->> 'state';
  return case v when 'TO_APPROVE' then 'RECIPE_NOT_APPROVED: approve the recipe in Product Recipes first'
                when 'REVISING' then 'RECIPE_REVISING: the recipe was reopened and is not yet approved again'
                when 'CHANGED' then 'RECIPE_CHANGED: the approved recipe differs from these details; see changes on the Composition tab' end;
end $$;

create function regulatory.eaushadhi_recipe_gate_v1() returns trigger
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_msg text; v_check boolean := false;
begin
  if tg_table_name = 'eaushadhi_line_review' then
    v_check := new.review_status = 'VERIFIED' and old.review_status is distinct from 'VERIFIED';
  elsif tg_table_name = 'eaushadhi_product_workflow' then
    v_check := (new.review_status = 'VERIFIED' and old.review_status is distinct from 'VERIFIED')
            or (coalesce(old.entry_status, 'NOT_STARTED') = 'NOT_STARTED' and coalesce(new.entry_status, 'NOT_STARTED') <> 'NOT_STARTED');
  else
    v_check := not exists (select 1 from regulatory.eaushadhi_composition_run q where q.product_id = new.product_id and q.content_hash = new.content_hash);
  end if;
  if v_check then
    v_msg := regulatory.eaushadhi_recipe_block_v1(new.product_id);
    if v_msg is not null then raise exception using errcode = '55000', message = v_msg; end if;
  end if;
  return new;
end $$;
create trigger eaushadhi_line_review_recipe_gate before update on regulatory.eaushadhi_line_review for each row execute function regulatory.eaushadhi_recipe_gate_v1();
create trigger eaushadhi_product_workflow_recipe_gate before update on regulatory.eaushadhi_product_workflow for each row execute function regulatory.eaushadhi_recipe_gate_v1();
create trigger eaushadhi_composition_run_recipe_gate before insert on regulatory.eaushadhi_composition_run for each row execute function regulatory.eaushadhi_recipe_gate_v1();

create function regulatory.eaushadhi_recipe_line_guard_v1() returns trigger
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_blocked boolean := false;
begin
  if coalesce(current_setting('eaushadhi.recipe_sync', true), '') = 'on' or new.matched_product_id is null then return new; end if;
  if tg_op = 'INSERT' then
    v_blocked := new.line_origin = 'MANUAL' and regulatory.eaushadhi_recipe_owns_v1(new.matched_product_id);
  elsif (new.raw_ingredient_name, new.raw_scientific_name, new.raw_part_used, new.raw_quantity_text, new.raw_quantity_value, new.raw_unit_text, new.match_status)
           is distinct from (old.raw_ingredient_name, old.raw_scientific_name, old.raw_part_used, old.raw_quantity_text, old.raw_quantity_value, old.raw_unit_text, old.match_status) then
    v_blocked := regulatory.eaushadhi_recipe_owns_v1(new.matched_product_id)
             and exists (select 1 from regulatory.eaushadhi_line_review x where x.source_composition_line_id = old.id);
  elsif (new.raw_reference_text, new.reference_publication_id) is distinct from (old.raw_reference_text, old.reference_publication_id) then
    v_blocked := exists (select 1 from public.product_recipe_line l where l.id = old.recipe_line_id and l.publication_id is not null);
  end if;
  if v_blocked then
    raise exception using errcode = '55000', message = 'FROM_PRODUCT_RECIPE: this product''s composition is kept in Product Recipes; change it there';
  end if;
  return new;
end $$;
create trigger source_composition_line_recipe_guard before insert or update on regulatory.source_composition_line for each row execute function regulatory.eaushadhi_recipe_line_guard_v1();

create function regulatory.eaushadhi_recipe_event_v1() returns trigger
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_claims text := current_setting('request.jwt.claims', true); v_sub text := current_setting('request.jwt.claim.sub', true);
begin
  begin
    perform regulatory.eaushadhi_recipe_sync_v1(new.product_id, auth.uid());
  exception when others then
    perform set_config('eaushadhi.recipe_sync', '', true),
            set_config('request.jwt.claims', coalesce(v_claims, ''), true), set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
    raise warning 'e-Aushadhi was not updated for product %: %', new.product_id, sqlerrm;
  end;
  return null;
end $$;
create constraint trigger product_recipe_to_eaushadhi after update on public.product_recipe deferrable initially deferred for each row when (new.status = 'APPROVED' and old.status is distinct from 'APPROVED') execute function regulatory.eaushadhi_recipe_event_v1();
create constraint trigger eaushadhi_reopen_takes_recipe after insert on regulatory.eaushadhi_product_reopen deferrable initially deferred for each row execute function regulatory.eaushadhi_recipe_event_v1();

create function public.rpc_eaushadhi_recipe_state_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return regulatory.eaushadhi_recipe_state_v1(p_product_id);
end $$;
create function public.rpc_eaushadhi_recipe_states_v1() returns table(product_id integer, state text)
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
#variable_conflict use_column
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select q.product_id, q.s ->> 'state' from (
    select d.product_id, regulatory.eaushadhi_recipe_state_v1(d.product_id) s from regulatory.product_dossier d
     where d.scope_decision = 'IN_SCOPE' and (
           exists (select 1 from regulatory.eaushadhi_classical_reference c where c.product_id = d.product_id and c.review_status = 'VERIFIED')
        or exists (select 1 from public.product_recipe r where r.product_id = d.product_id
                    and (r.status = 'APPROVED' or exists (select 1 from public.product_recipe_history h where h.recipe_id = r.id and h.action = 'APPROVED'))))) q
   where q.s ->> 'state' in ('CHANGED', 'KEPT', 'REVISING');
end $$;
create function public.rpc_eaushadhi_recipe_take_v1(p_product_id integer) returns jsonb
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_actor uuid; v jsonb;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  v := regulatory.eaushadhi_recipe_sync_v1(p_product_id, v_actor);
  if v ? 'held' then
    raise exception using errcode = '55000', message = case v ->> 'held'
      when 'PRODUCT_APPROVED' then 'PRODUCT_APPROVED: reopen the product first'
      when 'LINES_APPROVED' then 'LINES_APPROVED: reopen the changed approved lines first'
      when 'RECIPE_NOT_APPROVED' then 'RECIPE_NOT_APPROVED: approve the recipe in Product Recipes first'
      when 'ACTIVE_RUN' then 'ACTIVE_RUN: finish the portal entry that is under way first'
      when 'PORTAL_ENTRY_STARTED' then 'PORTAL_ENTRY_STARTED: finish and verify the portal entry, then reopen the product'
      else v ->> 'held' end;
  end if;
  return v;
end $$;
create function public.rpc_eaushadhi_recipe_keep_v1(p_product_id integer, p_reason text) returns void
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_actor uuid; s jsonb;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  if not regulatory.eaushadhi_has_role_v1(v_actor, 'APPROVER') then raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED'; end if;
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  s := regulatory.eaushadhi_recipe_state_v1(p_product_id);
  if not coalesce((s ->> 'can_keep')::boolean, false) then raise exception using errcode = '55000', message = 'NOTHING_TO_KEEP'; end if;
  if not (s ->> 'classical')::boolean and exists (select 1 from public.product_recipe r where r.product_id = p_product_id and r.approved_by = v_actor) then
    raise exception using errcode = '42501', message = 'KEEP_SAME_PERSON: you approved this recipe; another approver must decide'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 10 then raise exception using errcode = '23514', message = 'REASON_REQUIRED: give a reason of at least 10 characters'; end if;
  insert into regulatory.eaushadhi_recipe_keep(product_id, fingerprint, reason, kept_by)
  values (p_product_id, regulatory.eaushadhi_recipe_fingerprint_v1(p_product_id), btrim(p_reason), v_actor);
end $$;

create function public.rpc_eaushadhi_portal_wording_v1() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return jsonb_build_object(
    'parts', (select coalesce(jsonb_agg(to_jsonb(z) order by (z.status = 'VERIFIED'), z.products desc, z.name), '[]') from (
        select p.id, p.name, count(distinct r.product_id) as products, m.id as mapping_id, m.portal_option_id, o.label as portal_label,
               coalesce(m.mapping_status, 'NONE') as status, coalesce(m.created_by = auth.uid(), false) as saved_by_me
          from public.officinal_part p join public.product_recipe_line l on l.part_id = p.id join public.product_recipe r on r.id = l.recipe_id
          join regulatory.product_dossier d on d.product_id = r.product_id and not regulatory.eaushadhi_is_classical_v1(d.product_id)
          left join regulatory.officinal_part_term t on t.part_id = p.id
          left join lateral (select * from regulatory.term_portal_mapping x where x.controlled_term_id = t.controlled_term_id and x.portal_code = 'E_AUSHADHI'
                              and x.mapping_status in ('VERIFIED', 'DRAFT') and x.effective_to is null order by (x.mapping_status = 'VERIFIED') desc, x.id desc limit 1) m on true
          left join regulatory.portal_option o on o.id = m.portal_option_id
         group by p.id, p.name, m.id, m.portal_option_id, o.label, m.mapping_status, m.created_by) z),
    'books', (select coalesce(jsonb_agg(to_jsonb(z) order by (z.portal_label is not null), z.products desc, z.name), '[]') from (
        select b.id, b.text_name as name, count(distinct u.product_id) as products, w.portal_label
          from (select r.product_id, l.publication_id from public.product_recipe r join public.product_recipe_line l on l.recipe_id = r.id where l.publication_id is not null
                union select f.product_id, f.text_id from public.product_references f) u
          join regulatory.product_dossier d on d.product_id = u.product_id join public.publication_details b on b.id = u.publication_id
          left join lateral (select o.label as portal_label from regulatory.controlled_term_alias a
               join regulatory.term_portal_mapping m on m.controlled_term_id = a.controlled_term_id and m.portal_code = 'E_AUSHADHI' and m.mapping_status = 'VERIFIED' and m.effective_to is null
               join regulatory.portal_option o on o.id = m.portal_option_id and o.is_active
              where a.domain_code = 'REFERENCE_WORK' and a.mapping_status = 'VERIFIED' and a.effective_to is null
                and regulatory.normalize_controlled_term_alias(a.alias_text) = regulatory.normalize_controlled_term_alias(b.text_name) limit 1) w on true
         group by b.id, b.text_name, w.portal_label) z),
    'part_options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) order by o.label), '[]') from regulatory.portal_option o
        where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'PART_USED' and o.is_active and o.external_id <> '-1'));
end $$;
create function public.rpc_eaushadhi_part_wording_save_v1(p_part_id bigint, p_portal_option_id bigint) returns void
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_actor uuid; v_term bigint; v_name text;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  select p.name into v_name from public.officinal_part p where p.id = p_part_id;
  if v_name is null then raise exception using errcode = 'P0002', message = 'PART_NOT_FOUND'; end if;
  if not exists (select 1 from regulatory.portal_option o where o.id = p_portal_option_id and o.portal_code = 'E_AUSHADHI' and o.domain_code = 'PART_USED' and o.is_active and o.external_id <> '-1') then
    raise exception using errcode = '22023', message = 'INVALID_PORTAL_OPTION'; end if;
  select t.controlled_term_id into v_term from regulatory.officinal_part_term t where t.part_id = p_part_id;
  if v_term is null then
    insert into regulatory.controlled_term(domain_code, code, label, created_by) values ('PART_USED', 'PART_' || p_part_id, v_name, v_actor)
    on conflict (domain_code, code) do update set label = excluded.label returning id into v_term;
    insert into regulatory.officinal_part_term(part_id, controlled_term_id, domain_code) values (p_part_id, v_term, 'PART_USED');
  end if;
  if exists (select 1 from regulatory.term_portal_mapping m where m.controlled_term_id = v_term and m.portal_code = 'E_AUSHADHI' and m.mapping_status = 'VERIFIED' and m.effective_to is null) then
    raise exception using errcode = '55000', message = 'ALREADY_VERIFIED: this part is already matched'; end if;
  update regulatory.term_portal_mapping set mapping_status = 'REJECTED' where controlled_term_id = v_term and portal_code = 'E_AUSHADHI' and mapping_status = 'DRAFT' and portal_option_id <> p_portal_option_id;
  insert into regulatory.term_portal_mapping(controlled_term_id, portal_code, portal_option_id, mapping_status, match_basis, created_by)
  values (v_term, 'E_AUSHADHI', p_portal_option_id, 'DRAFT', 'MANUAL', v_actor)
  on conflict (controlled_term_id, portal_option_id) do update set mapping_status = 'DRAFT', created_by = v_actor;
end $$;
create function public.rpc_eaushadhi_part_wording_verify_v1(p_mapping_id bigint) returns integer
language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_actor uuid; m regulatory.term_portal_mapping%rowtype; v_filled integer := 0;
begin
  v_actor := public.rpc_eaushadhi_require_permission(true);
  if not regulatory.eaushadhi_has_role_v1(v_actor, 'APPROVER') then raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED'; end if;
  select * into m from regulatory.term_portal_mapping where id = p_mapping_id for update;
  if m.id is null or m.mapping_status <> 'DRAFT' or not exists (select 1 from regulatory.controlled_term c where c.id = m.controlled_term_id and c.domain_code = 'PART_USED') then
    raise exception using errcode = '40001', message = 'The match changed; reload'; end if;
  if m.created_by = v_actor then raise exception using errcode = '42501', message = 'FOUR_EYES_SAME_PERSON: you saved this match; another approver verifies it'; end if;
  update regulatory.term_portal_mapping set mapping_status = 'VERIFIED', verified_by = v_actor, verified_at = now() where id = m.id;
  update regulatory.eaushadhi_line_review x set selected_part_used_option_id = m.portal_option_id, row_version = x.row_version + 1, updated_by = v_actor
    from regulatory.source_composition_line s join public.product_recipe_line l on l.id = s.recipe_line_id join regulatory.officinal_part_term t on t.part_id = l.part_id
   where s.id = x.source_composition_line_id and t.controlled_term_id = m.controlled_term_id and x.review_status <> 'VERIFIED' and x.selected_part_used_option_id is null;
  get diagnostics v_filled = row_count;
  return v_filled;
end $$;

create or replace function public.rpc_eaushadhi_classical_reference_get(p_product_id integer)
returns jsonb language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare v_row jsonb; v_suggested bigint;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  select to_jsonb(r) || jsonb_build_object('label', o.label) into v_row
    from regulatory.eaushadhi_classical_reference r join regulatory.portal_option o on o.id = r.reference_option_id where r.product_id = p_product_id;
  v_suggested := regulatory.eaushadhi_master_reference_v1(p_product_id);
  if v_suggested is null then
    select po.id into v_suggested
      from regulatory.eaushadhi_line_review lr
      join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
      join regulatory.controlled_term_alias a on a.domain_code = 'REFERENCE_WORK' and a.mapping_status = 'VERIFIED' and a.alias_key = regulatory.normalize_controlled_term_alias(s.raw_reference_text)
      join regulatory.term_portal_mapping m on m.controlled_term_id = coalesce(lr.selected_reference_work_term_id, a.controlled_term_id) and m.portal_code = 'E_AUSHADHI' and m.mapping_status = 'VERIFIED'
      join regulatory.portal_option po on po.id = m.portal_option_id and po.domain_code = 'REFERENCE' and po.is_active and po.external_id <> '-1'
     where lr.product_id = p_product_id
     group by po.id order by count(*) desc, po.id limit 1;
  end if;
  return jsonb_build_object('product_id', p_product_id, 'classical', regulatory.eaushadhi_is_classical_v1(p_product_id), 'record', v_row, 'suggested_option_id', v_suggested,
    'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) order by o.label), '[]') from regulatory.portal_option o
                 where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'REFERENCE' and o.is_active and o.external_id <> '-1'));
end $$;

create function public.rpc_product_recipe_context_v1(p_product_id integer) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'regulatory', 'pg_temp' as $$
declare s jsonb;
begin
  perform public.require_permission('module:product-recipes', false);
  s := regulatory.eaushadhi_recipe_state_v1(p_product_id);
  return jsonb_build_object(
    'product_book', (select concat_ws(', ', b.text_name, nullif(btrim(f.chapter), '')) from public.product_references f join public.publication_details b on b.id = f.text_id
                      where f.product_id = p_product_id order by (f.reference_nature = 'Actual') desc, f.id limit 1),
    'eaushadhi_state', s ->> 'state', 'eaushadhi_stage', s ->> 'stage');
end $$;

revoke all on function regulatory.eaushadhi_unit_key_v1(text), regulatory.eaushadhi_part_key_v1(text), regulatory.eaushadhi_same_book_v1(text, integer, integer),
  regulatory.eaushadhi_master_reference_v1(integer), regulatory.eaushadhi_recipe_owns_v1(integer), regulatory.eaushadhi_recipe_diff_v1(integer),
  regulatory.eaushadhi_recipe_fingerprint_v1(integer), regulatory.eaushadhi_recipe_hold_v1(integer), regulatory.eaushadhi_recipe_sync_v1(integer, uuid),
  regulatory.eaushadhi_recipe_state_v1(integer), regulatory.eaushadhi_recipe_block_v1(integer), regulatory.eaushadhi_recipe_gate_v1(),
  regulatory.eaushadhi_recipe_line_guard_v1(), regulatory.eaushadhi_recipe_event_v1() from public, anon, authenticated;
revoke all on function public.rpc_eaushadhi_recipe_state_v1(integer), public.rpc_eaushadhi_recipe_states_v1(), public.rpc_eaushadhi_recipe_take_v1(integer),
  public.rpc_eaushadhi_recipe_keep_v1(integer, text), public.rpc_eaushadhi_portal_wording_v1(), public.rpc_eaushadhi_part_wording_save_v1(bigint, bigint),
  public.rpc_eaushadhi_part_wording_verify_v1(bigint), public.rpc_product_recipe_context_v1(integer) from public, anon;
grant execute on function public.rpc_eaushadhi_recipe_state_v1(integer), public.rpc_eaushadhi_recipe_states_v1(), public.rpc_eaushadhi_recipe_take_v1(integer),
  public.rpc_eaushadhi_recipe_keep_v1(integer, text), public.rpc_eaushadhi_portal_wording_v1(), public.rpc_eaushadhi_part_wording_save_v1(bigint, bigint),
  public.rpc_eaushadhi_part_wording_verify_v1(bigint), public.rpc_product_recipe_context_v1(integer) to authenticated;
notify pgrst, 'reload schema';