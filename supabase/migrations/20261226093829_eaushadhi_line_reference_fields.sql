-- Per-line source reference: book (publication master), page, chapter and Ref. Yoga.
-- Additive: new nullable columns, two triggers and two checked functions. No existing function is changed.

set local lock_timeout = '5s';

alter table regulatory.source_composition_line
  add column if not exists reference_publication_id integer references public.publication_details(id) on delete restrict,
  add column if not exists reference_page text,
  add column if not exists reference_chapter text,
  add column if not exists reference_yoga text;

alter table regulatory.formulation_line
  add column if not exists reference_page text,
  add column if not exists reference_chapter text,
  add column if not exists reference_yoga text;

-- If another path rewrites the wording, the structured fields no longer describe it.
create or replace function regulatory.eaushadhi_line_reference_reset_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.raw_reference_text is distinct from old.raw_reference_text
     and new.reference_publication_id is not distinct from old.reference_publication_id then
    new.reference_publication_id := null;
    new.reference_page := null;
    new.reference_chapter := null;
    new.reference_yoga := null;
  end if;
  return new;
end $$;

drop trigger if exists source_composition_line_reference_reset on regulatory.source_composition_line;
create trigger source_composition_line_reference_reset
  before update of raw_reference_text on regulatory.source_composition_line
  for each row execute function regulatory.eaushadhi_line_reference_reset_v1();

-- Approval writes the formulation line, then its evidence row: copy the reference across at that point.
create or replace function regulatory.eaushadhi_line_reference_copy_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update regulatory.formulation_line fl
     set reference_publication_id = coalesce(s.reference_publication_id, fl.reference_publication_id),
         reference_page = s.reference_page,
         reference_chapter = s.reference_chapter,
         reference_yoga = s.reference_yoga
    from regulatory.source_composition_line s, regulatory.formulation_version fv
   where fl.id = new.formulation_line_id and s.id = new.source_line_id
     and fv.id = fl.formulation_version_id and fv.status <> 'APPROVED'
     and (s.reference_publication_id is not null or s.reference_page is not null
          or s.reference_chapter is not null or s.reference_yoga is not null);
  return new;
end $$;

drop trigger if exists formulation_line_evidence_reference_copy on regulatory.formulation_line_evidence;
create trigger formulation_line_evidence_reference_copy
  after insert on regulatory.formulation_line_evidence
  for each row execute function regulatory.eaushadhi_line_reference_copy_v1();

create or replace function public.rpc_eaushadhi_line_reference_get_v1(p_product_id integer)
returns jsonb language plpgsql stable security definer set search_path = 'public', 'regulatory', 'pg_temp' as $$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return jsonb_build_object(
    'books', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.text_name, 'publisher', b.publisher, 'year', b.year_of_publication, 'commentator', b.commentator,
        'chapters', (select coalesce(jsonb_agg(distinct c.chapter_name), '[]'::jsonb) from public.text_chapters c where c.text_id = b.id),
        'portal_label', (select o.label
             from regulatory.controlled_term_alias a
             join regulatory.term_portal_mapping m on m.controlled_term_id = a.controlled_term_id and m.mapping_status = 'VERIFIED'
             join regulatory.portal_option o on o.id = m.portal_option_id and o.is_active
            where a.domain_code = 'REFERENCE_WORK' and a.mapping_status = 'VERIFIED' and a.effective_to is null and m.effective_to is null
              and regulatory.normalize_controlled_term_alias(a.alias_text) = regulatory.normalize_controlled_term_alias(b.text_name)
            limit 1)
      ) order by b.text_name), '[]'::jsonb) from public.publication_details b),
    'product_reference', (select jsonb_build_object('publication_id', r.text_id, 'page', r.pn::text, 'chapter', r.chapter)
        from public.product_references r where r.product_id = p_product_id order by r.id limit 1),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object(
        'line_id', s.id, 'name', s.raw_ingredient_name, 'reference_text', s.raw_reference_text,
        'publication_id', s.reference_publication_id, 'page', s.reference_page, 'chapter', s.reference_chapter, 'yoga', s.reference_yoga,
        'review_status', er.review_status, 'row_version', er.row_version) order by s.source_row_no, s.id), '[]'::jsonb)
      from regulatory.source_composition_line s
      join regulatory.eaushadhi_line_review er on er.source_composition_line_id = s.id
      where s.matched_product_id = p_product_id and s.match_status <> 'REJECTED'));
end $$;

create or replace function public.rpc_eaushadhi_set_line_reference_v1(p_product_id integer, p_reason text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path = 'public', 'regulatory', 'pg_temp' as $$
declare
  v_user uuid; v_is_approver boolean; v_reason text := btrim(coalesce(p_reason, ''));
  v_entry text; v_count integer; v_applied integer := 0; v_unchanged integer := 0;
  item jsonb; v_line regulatory.source_composition_line%rowtype; v_review regulatory.eaushadhi_line_review%rowtype;
  v_book integer; v_name text; v_page text; v_chapter text; v_yoga text;
begin
  v_user := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'COMPOSITION_EDITOR');
  perform regulatory.eaushadhi_composition_product_guard_v1(p_product_id);
  v_is_approver := regulatory.eaushadhi_has_role_v1(v_user, 'APPROVER');
  if not (v_is_approver or regulatory.eaushadhi_has_role_v1(v_user, 'VERIFIER')) then
    raise exception using errcode = '42501', message = 'VERIFIER_ROLE_REQUIRED: setting a source reference needs the Verifier or Approver role';
  end if;
  if length(v_reason) < 10 or length(v_reason) > 500 then
    raise exception using errcode = '22023', message = 'REASON_REQUIRED: give a reason of 10 to 500 characters';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: lines must be a list';
  end if;
  v_count := jsonb_array_length(p_lines);
  if v_count < 1 or v_count > 200 or (select count(distinct e->>'line_id') from jsonb_array_elements(p_lines) e) <> v_count then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: choose 1 to 200 different lines';
  end if;
  select w.entry_status into v_entry from regulatory.eaushadhi_product_workflow w where w.product_id = p_product_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'NOT_FOUND: no working composition for this product'; end if;
  if v_entry is distinct from 'NOT_STARTED' then
    raise exception using errcode = '55000', message = 'PORTAL_ENTRY_STARTED: references cannot change after portal entry has started';
  end if;
  if exists (select 1 from regulatory.formulation_version fv where fv.product_id = p_product_id and fv.status = 'APPROVED'
             and not exists (select 1 from regulatory.formulation_version rv where rv.product_id = fv.product_id and rv.status = 'DRAFT' and rv.authority_type = 'WORKING_DRAFT')) then
    raise exception using errcode = '55000', message = 'FORMULATION_APPROVED: the approved formulation is locked';
  end if;

  for item in select e from jsonb_array_elements(p_lines) e order by (e->>'line_id')::bigint loop
    select * into v_line from regulatory.source_composition_line s
      where s.id = (item->>'line_id')::bigint and s.matched_product_id = p_product_id and s.match_status <> 'REJECTED' for update;
    if not found then raise exception using errcode = '22023', message = 'LINE_NOT_IN_PRODUCT: a line does not belong to this product'; end if;
    select * into v_review from regulatory.eaushadhi_line_review r where r.source_composition_line_id = v_line.id for update;
    if not found or v_review.row_version is distinct from (item->>'expected_row_version')::bigint then
      raise exception using errcode = '40001', message = 'STALE_ROW_VERSION: a line changed; reload and try again';
    end if;

    v_book := (item->>'publication_id')::integer;
    select b.text_name into v_name from public.publication_details b where b.id = v_book;
    if not found then raise exception using errcode = '22023', message = 'BOOK_REQUIRED: choose a book from the book list'; end if;
    v_page := nullif(btrim(item->>'page'), '');
    v_chapter := nullif(btrim(item->>'chapter'), '');
    v_yoga := nullif(btrim(item->>'yoga'), '');
    if length(v_page) > 30 or length(v_chapter) > 200 or length(v_yoga) > 200 then
      raise exception using errcode = '22023', message = 'INVALID_INPUT: page, chapter or yoga is too long';
    end if;
    if v_chapter is not null and exists (select 1 from public.text_chapters c where c.text_id = v_book)
       and not exists (select 1 from public.text_chapters c where c.text_id = v_book and c.chapter_name = v_chapter) then
      raise exception using errcode = '22023', message = 'CHAPTER_NOT_IN_BOOK: choose a chapter from this book''s chapter list';
    end if;

    if v_line.reference_publication_id is not distinct from v_book and v_line.reference_page is not distinct from v_page
       and v_line.reference_chapter is not distinct from v_chapter and v_line.reference_yoga is not distinct from v_yoga
       and v_line.raw_reference_text is not distinct from v_name then
      v_unchanged := v_unchanged + 1;
      continue;
    end if;
    if v_review.review_status = 'VERIFIED' then
      raise exception using errcode = '55000', message = 'LINE_VERIFIED: a verified line is locked; reopen it first';
    end if;
    if nullif(btrim(v_line.raw_reference_text), '') is not null and not v_is_approver
       and regulatory.normalize_controlled_term_alias(v_line.raw_reference_text) is distinct from regulatory.normalize_controlled_term_alias(v_name) then
      raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED: only an Approver can replace a different book';
    end if;

    update regulatory.source_composition_line s
       set raw_reference_text = v_name, reference_publication_id = v_book,
           reference_page = v_page, reference_chapter = v_chapter, reference_yoga = v_yoga
     where s.id = v_line.id;
    -- the reset trigger clears the fields when the wording changes but the book id does not (respelling): put them back
    update regulatory.source_composition_line s
       set reference_publication_id = v_book, reference_page = v_page, reference_chapter = v_chapter, reference_yoga = v_yoga
     where s.id = v_line.id and s.reference_publication_id is null;

    update regulatory.eaushadhi_line_review r
       set review_status = 'PENDING',
           review_notes = concat_ws(E'\n', nullif(r.review_notes, ''), 'Source reference set: ' || v_reason),
           reviewed_by = null, reviewed_at = null,
           row_version = r.row_version + 1, updated_at = now(), updated_by = v_user
     where r.source_composition_line_id = v_line.id;
    v_applied := v_applied + 1;
  end loop;

  return jsonb_build_object('ok', true, 'product_id', p_product_id, 'applied_count', v_applied, 'unchanged_count', v_unchanged);
end $$;

revoke all on function public.rpc_eaushadhi_line_reference_get_v1(integer) from public, anon;
revoke all on function public.rpc_eaushadhi_set_line_reference_v1(integer, text, jsonb) from public, anon;
grant execute on function public.rpc_eaushadhi_line_reference_get_v1(integer) to authenticated;
grant execute on function public.rpc_eaushadhi_set_line_reference_v1(integer, text, jsonb) to authenticated;
revoke all on function regulatory.eaushadhi_line_reference_reset_v1() from public, anon, authenticated;
revoke all on function regulatory.eaushadhi_line_reference_copy_v1() from public, anon, authenticated;
