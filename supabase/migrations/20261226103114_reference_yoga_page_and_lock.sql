-- Ref. yoga master carries the page; a line's book, chapter and page are taken only from a master record.
set local lock_timeout = '5s';

alter table public.text_reference_yogas add column if not exists page text not null default '';
alter table public.text_reference_yogas drop constraint if exists text_reference_yogas_text_id_chapter_name_yoga_name_key;
alter table public.text_reference_yogas add constraint text_reference_yogas_record_key unique (text_id, chapter_name, yoga_name, page);

create temporary table _yoga_pages on commit drop as
select distinct p.id as text_id, btrim(r.formatted_values->>11) as chapter_name, btrim(r.formatted_values->>15) as yoga_name,
       btrim(r.formatted_values->>10) as page
  from regulatory.source_row_snapshot r
  join public.publication_details p on p.text_name = btrim(r.formatted_values->>9)
 where coalesce(btrim(r.formatted_values->>15), '') <> '' and r.formatted_values->>10 ~ '^[0-9]';

update public.text_reference_yogas y set page = x.page
  from (select text_id, chapter_name, yoga_name, min(page) as page from _yoga_pages group by 1, 2, 3) x
 where y.text_id = x.text_id and y.chapter_name = x.chapter_name and y.yoga_name = x.yoga_name and y.page = '';

insert into public.text_reference_yogas(text_id, chapter_name, yoga_name, yoga_name_ml, page)
select y.text_id, y.chapter_name, y.yoga_name, y.yoga_name_ml, x.page
  from _yoga_pages x
  join public.text_reference_yogas y on y.text_id = x.text_id and y.chapter_name = x.chapter_name and y.yoga_name = x.yoga_name
on conflict do nothing;

do $patch$
declare d text; a integer; b integer;
begin
  d := pg_get_functiondef('public.rpc_eaushadhi_line_reference_get_v1(integer)'::regprocedure);
  if position($x$jsonb_build_object('chapter', y.chapter_name, 'name', y.yoga_name) order by y.yoga_name)$x$ in d) = 0 then raise exception 'anchor missing: get'; end if;
  execute replace(d, $x$jsonb_build_object('chapter', y.chapter_name, 'name', y.yoga_name) order by y.yoga_name)$x$,
    $x$jsonb_build_object('id', y.id, 'chapter', y.chapter_name, 'name', y.yoga_name, 'page', y.page) order by y.yoga_name, y.page)$x$);

  -- book, chapter, page and yoga now come only from the chosen master record; the caller cannot set them
  d := pg_get_functiondef('public.rpc_eaushadhi_set_line_reference_v1(integer,text,jsonb)'::regprocedure);
  a := position($x$v_book := (item->>'publication_id')::integer;$x$ in d);
  b := position('if v_line.reference_publication_id is not distinct from v_book' in d);
  if a = 0 or b <= a then raise exception 'anchor missing: set input'; end if;
  d := overlay(d placing $x$select y.text_id, t.text_name, nullif(y.page, ''), nullif(y.chapter_name, ''), y.yoga_name
      into v_book, v_name, v_page, v_chapter, v_yoga
      from public.text_reference_yogas y join public.publication_details t on t.id = y.text_id
     where y.id = (item->>'yoga_id')::bigint;
    if not found then raise exception using errcode = '22023', message = 'YOGA_REQUIRED: choose a Ref. yoga from the list'; end if;

    $x$ from a for b - a);
  a := position('-- the yoga list is a master' in d);
  b := position('update regulatory.source_composition_line s' in d);
  if a = 0 or b <= a then raise exception 'anchor missing: set yoga block'; end if;
  execute overlay(d placing '' from a for b - a);
end $patch$;

create or replace function public.rpc_eaushadhi_reference_yoga_add_v1(p_text_id integer, p_chapter text, p_yoga text, p_page text)
returns bigint language plpgsql security definer set search_path = 'public', 'regulatory', 'pg_temp' as $$
declare
  v_user uuid; v_id bigint;
  v_chapter text := btrim(coalesce(p_chapter, '')); v_yoga text := btrim(coalesce(p_yoga, '')); v_page text := btrim(coalesce(p_page, ''));
begin
  v_user := regulatory.eaushadhi_require_responsibility_v1(public.rpc_eaushadhi_require_permission(true), 'COMPOSITION_EDITOR');
  if not regulatory.eaushadhi_has_role_v1(v_user, 'APPROVER') then
    raise exception using errcode = '42501', message = 'APPROVER_ROLE_REQUIRED: only an Approver can add a Ref. yoga record';
  end if;
  if not exists (select 1 from public.publication_details b where b.id = p_text_id) then
    raise exception using errcode = '22023', message = 'BOOK_REQUIRED: choose a book from the book list';
  end if;
  if v_yoga = '' or v_page = '' or length(v_yoga) > 200 or length(v_page) > 30 or length(v_chapter) > 200 then
    raise exception using errcode = '22023', message = 'INVALID_INPUT: give the yoga name and page';
  end if;
  if exists (select 1 from public.text_chapters c where c.text_id = p_text_id)
     and not exists (select 1 from public.text_chapters c where c.text_id = p_text_id and c.chapter_name = v_chapter) then
    raise exception using errcode = '22023', message = 'CHAPTER_NOT_IN_BOOK: choose a chapter from this book''s chapter list';
  end if;
  insert into public.text_reference_yogas(text_id, chapter_name, yoga_name, page, created_by)
  values (p_text_id, v_chapter, v_yoga, v_page, v_user) on conflict do nothing returning id into v_id;
  if v_id is null then
    select y.id into v_id from public.text_reference_yogas y
     where y.text_id = p_text_id and y.chapter_name = v_chapter and y.yoga_name = v_yoga and y.page = v_page;
  end if;
  return v_id;
end $$;
revoke all on function public.rpc_eaushadhi_reference_yoga_add_v1(integer, text, text, text) from public, anon;
grant execute on function public.rpc_eaushadhi_reference_yoga_add_v1(integer, text, text, text) to authenticated;
