-- Classical products: the portal takes one "AS PER TEXT" row pointing to a book, not the recipe lines.
-- Portal entry and readiness for a classical product rest on an approved book reference; the recipe
-- lines stay as the record and no longer gate the product. Proprietary products are unchanged.

set local lock_timeout = '5s';

create view regulatory.v_eaushadhi_classical_product as
  select l.product_id
    from regulatory.licensed_product_scope l
   group by l.product_id
  having count(distinct coalesce(lower(btrim(l.subcategory_name)), '')) = 1
     and lower(btrim(min(l.subcategory_name))) = 'classical';
revoke all on regulatory.v_eaushadhi_classical_product from public, anon, authenticated;

create function regulatory.eaushadhi_is_classical_v1(p_product_id integer) returns boolean
  language sql stable security definer set search_path to 'regulatory', 'pg_temp'
as $$ select exists (select 1 from regulatory.v_eaushadhi_classical_product c where c.product_id = p_product_id) $$;

create table regulatory.eaushadhi_classical_reference (
  product_id integer primary key references public.products(id),
  reference_option_id bigint not null references regulatory.portal_option(id),
  review_status text not null default 'IN_REVIEW' check (review_status in ('IN_REVIEW', 'VERIFIED')),
  row_version bigint not null default 1,
  saved_by uuid not null,
  saved_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((review_status = 'VERIFIED') = (approved_by is not null and approved_at is not null))
);
alter table regulatory.eaushadhi_classical_reference enable row level security;
revoke all on regulatory.eaushadhi_classical_reference from public, anon, authenticated;

create function regulatory.eaushadhi_classical_reference_lock_guard() returns trigger
  language plpgsql set search_path to 'pg_temp'
as $$
begin
  if old.review_status = 'VERIFIED' and coalesce(current_setting('eaushadhi.unlock', true), '') <> 'on'
     and (tg_op = 'DELETE' or new.review_status <> 'VERIFIED' or new.reference_option_id <> old.reference_option_id) then
    raise exception using errcode = '55000', message = 'APPROVED_RECORD_LOCKED', hint = 'This record is approved. Reopen it before changing it.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger zz_approved_lock before update or delete on regulatory.eaushadhi_classical_reference
  for each row execute function regulatory.eaushadhi_classical_reference_lock_guard();
create trigger audit after insert or update or delete on regulatory.eaushadhi_classical_reference
  for each row execute function regulatory.trg_audit_row();
create trigger external_reviewer_reject_dml before insert or update or delete or truncate on regulatory.eaushadhi_classical_reference
  for each statement execute function public.app_external_reviewer_reject_dml();
create constraint trigger zz_eaushadhi_finalise after insert or update of review_status on regulatory.eaushadhi_classical_reference
  deferrable initially deferred for each row when (new.review_status = 'VERIFIED')
  execute function regulatory.eaushadhi_finalise_trigger_v1();

-- A change is allowed only while nothing is on the portal (or the product is deliberately reopened).
create function regulatory.eaushadhi_classical_change_guard_v1(p_product_id integer) returns void
  language plpgsql stable security definer set search_path to 'regulatory', 'pg_temp'
as $$
begin
  perform regulatory.eaushadhi_working_scope_check_v1(p_product_id);
  if not regulatory.eaushadhi_is_classical_v1(p_product_id) then
    raise exception using errcode = '55000', message = 'NOT_A_CLASSICAL_PRODUCT'; end if;
  if exists (select 1 from regulatory.eaushadhi_composition_run r where r.product_id = p_product_id
              and r.run_status in ('SAVE_ARMED', 'SAVE_CONFIRMED', 'SAVE_AMBIGUOUS')) then
    raise exception using errcode = '55000', message = 'PORTAL_ENTRY_UNSETTLED', hint = 'Compare with the portal first.'; end if;
  if exists (select 1 from regulatory.eaushadhi_composition_stage s where s.product_id = p_product_id and s.stage_status = 'PORTAL_VERIFIED')
     and not exists (select 1 from regulatory.eaushadhi_product_reopen o where o.product_id = p_product_id and o.closed_at is null) then
    raise exception using errcode = '55000', message = 'ALREADY_ON_PORTAL', hint = 'Reopen the product first.'; end if;
end $$;

create function public.rpc_eaushadhi_classical_reference_get(p_product_id integer) returns jsonb
  language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $$
declare v_row jsonb; v_suggested bigint;
begin
  perform public.rpc_eaushadhi_require_permission(false);
  select to_jsonb(r) || jsonb_build_object('label', o.label) into v_row
    from regulatory.eaushadhi_classical_reference r join regulatory.portal_option o on o.id = r.reference_option_id
   where r.product_id = p_product_id;
  -- suggestion only: the book most recipe lines already point to
  select po.id into v_suggested
    from regulatory.eaushadhi_line_review lr
    join regulatory.source_composition_line s on s.id = lr.source_composition_line_id
    join regulatory.controlled_term_alias a on a.domain_code = 'REFERENCE_WORK' and a.mapping_status = 'VERIFIED'
         and a.alias_key = regulatory.normalize_controlled_term_alias(s.raw_reference_text)
    join regulatory.term_portal_mapping m on m.controlled_term_id = coalesce(lr.selected_reference_work_term_id, a.controlled_term_id)
         and m.portal_code = 'E_AUSHADHI' and m.mapping_status = 'VERIFIED'
    join regulatory.portal_option po on po.id = m.portal_option_id and po.domain_code = 'REFERENCE' and po.is_active and po.external_id <> '-1'
   where lr.product_id = p_product_id
   group by po.id order by count(*) desc, po.id limit 1;
  return jsonb_build_object(
    'product_id', p_product_id,
    'classical', regulatory.eaushadhi_is_classical_v1(p_product_id),
    'record', v_row,
    'suggested_option_id', v_suggested,
    'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label) order by o.label), '[]')
                  from regulatory.portal_option o
                 where o.portal_code = 'E_AUSHADHI' and o.domain_code = 'REFERENCE' and o.is_active and o.external_id <> '-1'));
end $$;

create function public.rpc_eaushadhi_classical_reference_save(p_product_id integer, p_reference_option_id bigint, p_expected_row_version bigint default null)
  returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $$
declare v_actor uuid; r regulatory.eaushadhi_classical_reference%rowtype;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'COMPOSITION_EDITOR');
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_classical_change_guard_v1(p_product_id);
  if not exists (select 1 from regulatory.portal_option o where o.id = p_reference_option_id and o.portal_code = 'E_AUSHADHI'
                  and o.domain_code = 'REFERENCE' and o.is_active and o.external_id <> '-1') then
    raise exception using errcode = '22023', message = 'INVALID_REFERENCE'; end if;
  perform regulatory.eaushadhi_ensure_working_rows_v1(p_product_id, v_actor, 'workflow');
  select * into r from regulatory.eaushadhi_classical_reference where product_id = p_product_id for update;
  if r.product_id is null then
    insert into regulatory.eaushadhi_classical_reference(product_id, reference_option_id, saved_by)
    values (p_product_id, p_reference_option_id, v_actor) returning * into r;
  else
    if p_expected_row_version is distinct from r.row_version then
      raise exception using errcode = '40001', message = 'Record changed; refresh and try again'; end if;
    update regulatory.eaushadhi_classical_reference set reference_option_id = p_reference_option_id, review_status = 'IN_REVIEW',
           saved_by = v_actor, saved_at = now(), updated_at = now(), row_version = row_version + 1
     where product_id = p_product_id returning * into r;
  end if;
  update regulatory.eaushadhi_product_workflow set row_version = row_version + 1, updated_by = v_actor where product_id = p_product_id;
  return r.row_version;
end $$;

create function public.rpc_eaushadhi_classical_reference_approve(p_product_id integer, p_expected_row_version bigint)
  returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $$
declare v_actor uuid; r regulatory.eaushadhi_classical_reference%rowtype;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'APPROVER');
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_classical_change_guard_v1(p_product_id);
  select * into r from regulatory.eaushadhi_classical_reference where product_id = p_product_id for update;
  if r.product_id is null or r.row_version is distinct from p_expected_row_version then
    raise exception using errcode = '40001', message = 'Record changed; refresh and try again'; end if;
  if r.review_status = 'VERIFIED' then return r.row_version; end if;
  perform regulatory.eaushadhi_four_eyes_check_v1(v_actor, r.saved_by);
  update regulatory.eaushadhi_product_workflow set row_version = row_version + 1, updated_by = v_actor where product_id = p_product_id;
  update regulatory.eaushadhi_classical_reference set review_status = 'VERIFIED', approved_by = v_actor, approved_at = now(),
         updated_at = now(), row_version = row_version + 1
   where product_id = p_product_id returning * into r;
  return r.row_version;
end $$;

create function public.rpc_eaushadhi_classical_reference_reopen(p_product_id integer, p_expected_row_version bigint, p_reason text)
  returns bigint language plpgsql security definer set search_path to 'public', 'regulatory', 'pg_temp'
as $$
declare v_actor uuid; r regulatory.eaushadhi_classical_reference%rowtype;
begin
  v_actor := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'COMPOSITION_EDITOR');
  perform regulatory.eaushadhi_product_lock_v1(p_product_id);
  perform regulatory.eaushadhi_classical_change_guard_v1(p_product_id);
  if nullif(btrim(p_reason), '') is null then raise exception using errcode = '23514', message = 'REASON_REQUIRED'; end if;
  select * into r from regulatory.eaushadhi_classical_reference where product_id = p_product_id for update;
  if r.product_id is null or r.row_version is distinct from p_expected_row_version or r.review_status <> 'VERIFIED' then
    raise exception using errcode = '40001', message = 'Only the current approved reference can be reopened'; end if;
  perform set_config('eaushadhi.unlock', 'on', true);
  update regulatory.eaushadhi_classical_reference set review_status = 'IN_REVIEW', approved_by = null, approved_at = null,
         updated_at = now(), row_version = row_version + 1
   where product_id = p_product_id returning * into r;
  perform set_config('eaushadhi.unlock', '', true);
  update regulatory.eaushadhi_product_workflow w set row_version = row_version + 1, updated_by = v_actor,
         review_status = case when w.review_status = 'VERIFIED' and not regulatory.eaushadhi_portal_closed_v1(w.entry_status, w.portal_update_required_at)
                              then 'IN_REVIEW' else w.review_status end,
         workflow_notes = concat_ws(E'\n', nullif(btrim(workflow_notes), ''), '[BOOK REFERENCE REOPENED] ' || btrim(p_reason))
   where product_id = p_product_id;
  return r.row_version;
end $$;

revoke all on function public.rpc_eaushadhi_classical_reference_get(integer),
  public.rpc_eaushadhi_classical_reference_save(integer, bigint, bigint),
  public.rpc_eaushadhi_classical_reference_approve(integer, bigint),
  public.rpc_eaushadhi_classical_reference_reopen(integer, bigint, text) from public, anon;
grant execute on function public.rpc_eaushadhi_classical_reference_get(integer),
  public.rpc_eaushadhi_classical_reference_save(integer, bigint, bigint),
  public.rpc_eaushadhi_classical_reference_approve(integer, bigint),
  public.rpc_eaushadhi_classical_reference_reopen(integer, bigint, text) to authenticated;

-- the single row the worker enters for a classical product (empty until a reference is saved)
create function regulatory.eaushadhi_classical_composition_v1(p_product_id integer) returns jsonb
  language sql stable security definer set search_path to 'regulatory', 'pg_temp'
as $$
  with o as (
    select o.domain_code, jsonb_build_object('sasv_option_id', o.id, 'label', o.label, 'portal_option_value', o.external_id, 'portal_value_mapped', true) j
      from regulatory.portal_option o
     where o.portal_code = 'E_AUSHADHI' and o.is_active
       and ((o.domain_code = 'INGREDIENT_TYPE' and o.label = 'ACTIVE INGREDIENTS')
         or (o.domain_code = 'INGREDIENT_FORM' and o.external_id = '2')
         or (o.domain_code = 'PART_USED' and o.external_id = '124')
         or (o.domain_code = 'MEASUREMENT_UNIT' and o.external_id = '14'))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'source_composition_line_id', -r.product_id, 'sequence', 1,
    'ingredient_name', 'AS PER TEXT', 'scientific_name', 'AS PER TEXT',
    'ingredient_type', (select j from o where domain_code = 'INGREDIENT_TYPE'),
    'ingredient_form', (select j from o where domain_code = 'INGREDIENT_FORM'),
    'part_used', (select j from o where domain_code = 'PART_USED'),
    'quantity_value', 'AS PER TEXT', 'quantity_text', 'AS PER TEXT', 'unit_text', 'NA',
    'measurement', (select j from o where domain_code = 'MEASUREMENT_UNIT'),
    'reference_source', ref.label, 'review_status', r.review_status, 'is_verified', r.review_status = 'VERIFIED', 'row_version', r.row_version,
    'reference', jsonb_build_object('source_text', ref.label, 'canonical_term_id', null, 'canonical_code', null, 'canonical_label', null,
      'portal_option_id', ref.id, 'portal_value', ref.external_id, 'portal_label', ref.label,
      'alias_mapping_status', 'VERIFIED', 'portal_mapping_status', 'VERIFIED',
      'source_to_canonical_ready', true, 'canonical_to_portal_ready', true, 'reference_ready', true)
  )), '[]'::jsonb)
  from regulatory.eaushadhi_classical_reference r
  join regulatory.portal_option ref on ref.id = r.reference_option_id and ref.is_active
  where r.product_id = p_product_id and regulatory.eaushadhi_is_classical_v1(p_product_id)
$$;

revoke all on function regulatory.eaushadhi_is_classical_v1(integer), regulatory.eaushadhi_classical_change_guard_v1(integer),
  regulatory.eaushadhi_classical_composition_v1(integer), regulatory.eaushadhi_classical_reference_lock_guard() from public, anon, authenticated;

-- the run target of a classical row is not a recipe line
alter table regulatory.eaushadhi_composition_run drop constraint eaushadhi_composition_run_target_source_composition_line_i_fkey;

-- ---- edits to existing objects: each replacement must be found, or the whole change stops ----
create function pg_temp.patch_fn(p_schema text, p_name text, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text; v_oid oid;
begin
  select p.oid into strict v_oid from pg_proc p where p.pronamespace = p_schema::regnamespace and p.proname = p_name;
  v_def := pg_get_functiondef(v_oid);
  if position(p_old in v_def) = 0 then raise exception 'patch target not found in %: %', p_name, p_old; end if;
  execute replace(v_def, p_old, p_new);
end $f$;

create function pg_temp.patch_view(p_view text, p_regex text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_viewdef(p_view::regclass);
begin
  if v_def !~ p_regex then raise exception 'patch target not found in %', p_view; end if;
  execute format('create or replace view %s as %s', p_view, regexp_replace(v_def, p_regex, p_new));
end $f$;

-- readiness: a classical product is counted as one item, its book reference
select pg_temp.patch_view('regulatory.v_eaushadhi_server_readiness_v1', 'FROM lt\s+GROUP BY lt\.product_id',
  $n$FROM ( SELECT lt_1.product_id, lt_1.source_composition_line_id, lt_1.review_status, lt_1.updated_at, lt_1.reviewed_at, lt_1.opts_ok, lt_1.term_state, lt_1.stage_portal_verified_at
                   FROM lt lt_1
                  WHERE lt_1.product_id NOT IN (SELECT k.product_id FROM regulatory.v_eaushadhi_classical_product k)
                UNION ALL
                 SELECT r.product_id, (- r.product_id)::bigint, r.review_status, r.updated_at, r.approved_at, true, 'VERIFIED'::text, c.portal_verified_at
                   FROM regulatory.eaushadhi_classical_reference r
                     JOIN regulatory.v_eaushadhi_classical_product k ON k.product_id = r.product_id
                     LEFT JOIN cs c ON c.product_id = r.product_id) lt
          GROUP BY lt.product_id$n$);

select pg_temp.patch_view('regulatory.v_eaushadhi_product_readiness', 'FROM regulatory\.eaushadhi_line_review\s+GROUP BY eaushadhi_line_review\.product_id',
  $n$FROM ( SELECT l.product_id, l.review_status FROM regulatory.eaushadhi_line_review l
                  WHERE l.product_id NOT IN (SELECT k.product_id FROM regulatory.v_eaushadhi_classical_product k)
                UNION ALL
                 SELECT r.product_id, r.review_status FROM regulatory.eaushadhi_classical_reference r
                     JOIN regulatory.v_eaushadhi_classical_product k ON k.product_id = r.product_id) eaushadhi_line_review
          GROUP BY eaushadhi_line_review.product_id$n$);

select pg_temp.patch_fn('public', 'rpc_eaushadhi_verify_product_legacy_v1', 'if v_total = 0 then',
  $n$if regulatory.eaushadhi_is_classical_v1(p_product_id) then
    select count(*)::int, count(*) filter (where c.review_status <> 'VERIFIED')::int into v_total, v_pending
      from regulatory.eaushadhi_classical_reference c where c.product_id = p_product_id;
  end if;

  if v_total = 0 then$n$);

select pg_temp.patch_fn('public', 'rpc_eaushadhi_worker_content_get',
  'v_payload := public.rpc_eaushadhi_worker_payload_get(p_product_id, p_expected_workflow_row_version);',
  $n$v_payload := public.rpc_eaushadhi_worker_payload_get(p_product_id, p_expected_workflow_row_version);
  if regulatory.eaushadhi_is_classical_v1(p_product_id) then
    v_payload := jsonb_set(v_payload, '{composition}', regulatory.eaushadhi_classical_composition_v1(p_product_id), true);
  end if;$n$);

select pg_temp.patch_fn('regulatory', 'eaushadhi_composition_snapshot_v1', 'v_id is null or v_id <= 0', 'v_id is null or v_id = 0');
select pg_temp.patch_fn('regulatory', 'eaushadhi_composition_snapshot_v1', 'rv.authority_type=''WORKING_DRAFT'')',
  'rv.authority_type=''WORKING_DRAFT'') and not regulatory.eaushadhi_is_classical_v1(p_product_id)');
select pg_temp.patch_fn('regulatory', 'eaushadhi_composition_snapshot_v1', 'where lr.product_id=p_product_id',
  'where lr.product_id=p_product_id and not regulatory.eaushadhi_is_classical_v1(p_product_id)');

select pg_temp.patch_fn('public', 'rpc_eaushadhi_composition_run_verify_row', 'v_q_expected := (v_target->>''quantity_value'')::numeric;',
  $n$v_q_expected := case when v_target->>'quantity_value' = 'AS PER TEXT' then 0 else (v_target->>'quantity_value')::numeric end;$n$);
select pg_temp.patch_fn('public', 'rpc_eaushadhi_composition_run_verify_row', 'v_q_actual := (p_reread_evidence->>''quantity'')::numeric;',
  $n$v_q_actual := case when v_target->>'quantity_value' <> 'AS PER TEXT' then (p_reread_evidence->>'quantity')::numeric
                      when upper(btrim(coalesce(p_reread_evidence->>'quantity', ''))) = 'AS PER TEXT' then 0 else -1 end;$n$);

-- correcting a classical recipe no longer unsettles the product's approval
select pg_temp.patch_fn('regulatory', 'eaushadhi_composition_touch_workflow_v1', 'w.review_status = ''VERIFIED''',
  '(w.review_status = ''VERIFIED'' and not regulatory.eaushadhi_is_classical_v1(p_product_id))');
select pg_temp.patch_fn('regulatory', 'core_eaushadhi_reopen_line_review', 'found and v_workflow.review_status = ''VERIFIED''',
  'found and v_workflow.review_status = ''VERIFIED'' and not regulatory.eaushadhi_is_classical_v1(v_row.product_id)');

-- approvals, product reopen and its "nothing changed" restore
select pg_temp.patch_fn('regulatory', 'eaushadhi_last_approver_v1', 'union all select verified_by, verified_at',
  $n$union all select approved_by, approved_at from regulatory.eaushadhi_classical_reference where product_id = p_product_id and review_status = 'VERIFIED'
    union all select verified_by, verified_at$n$);

select pg_temp.patch_fn('public', 'rpc_eaushadhi_product_reopen_v1', '-- a study''s report evidence',
  $n$update regulatory.eaushadhi_classical_reference set review_status = 'IN_REVIEW', approved_by = null, approved_at = null, updated_at = now(), row_version = row_version + 1
   where product_id = p_product_id and review_status = 'VERIFIED';
  -- a study's report evidence$n$);

select pg_temp.patch_fn('regulatory', 'eaushadhi_product_snapshot_v1', '''studies'', coalesce(',
  $n$'classical_reference', (select to_jsonb(k) from regulatory.eaushadhi_classical_reference k where k.product_id = p_product_id),
    'studies', coalesce($n$);

select pg_temp.patch_fn('regulatory', 'eaushadhi_product_changes_v1', 'from jsonb_array_elements(p_new->''lines'') x),',
  $n$from jsonb_array_elements(p_new->'lines') x)
               or (p_old->'classical_reference'->'reference_option_id') is distinct from (p_new->'classical_reference'->'reference_option_id'),$n$);

select pg_temp.patch_fn('regulatory', 'eaushadhi_product_restore_v1', '-- a study comes back only',
  $n$x := s->'classical_reference';
  update regulatory.eaushadhi_classical_reference k set review_status = 'VERIFIED', approved_by = (x->>'approved_by')::uuid,
         approved_at = (x->>'approved_at')::timestamptz, updated_at = now(), row_version = row_version + 1
   where k.product_id = p_product_id and x->>'review_status' = 'VERIFIED' and k.review_status <> 'VERIFIED'
     and k.reference_option_id = (x->>'reference_option_id')::bigint;
  -- a study comes back only$n$);

select pg_temp.patch_fn('public', 'rpc_eaushadhi_portal_update_confirm_v1', 'union all select ''QC Register''',
  $n$union all select 'book reference' from regulatory.eaushadhi_classical_reference where product_id = p_product_id and review_status <> 'VERIFIED'
    union all select 'QC Register'$n$);

-- a classical product's dossier is complete with an approved book reference; it needs no formulation built from the recipe
do $d$
declare
  v_def text := pg_get_viewdef('regulatory.v_product_dossier_readiness'::regclass, true);
  v_rx text := 'EXISTS \( SELECT 1\s+FROM regulatory\.formulation_version f\s+WHERE f\.product_id = d\.product_id AND f\.status = ''APPROVED''::text AND f\.effective_to IS NULL\)';
begin
  if regexp_count(v_def, v_rx) <> 2 then raise exception 'patch target not found in v_product_dossier_readiness'; end if;
  execute 'create or replace view regulatory.v_product_dossier_readiness as ' || regexp_replace(v_def, '(' || v_rx || ')',
    '(\1 OR EXISTS ( SELECT 1 FROM regulatory.eaushadhi_classical_reference k JOIN regulatory.v_eaushadhi_classical_product c ON c.product_id = k.product_id WHERE k.product_id = d.product_id AND k.review_status = ''VERIFIED''))', 'g');
end $d$;
