-- Master list of reference yogas by book and chapter, filled from the captured 14-column sheet.
-- No direct table access: read and written only through the checked functions.

set local lock_timeout = '5s';

create table if not exists public.text_reference_yogas (
  id bigint generated always as identity primary key,
  text_id integer not null references public.publication_details(id) on delete restrict,
  chapter_name text not null default '',
  yoga_name text not null check (btrim(yoga_name) <> ''),
  yoga_name_ml text,
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (text_id, chapter_name, yoga_name)
);
alter table public.text_reference_yogas enable row level security;
revoke all on public.text_reference_yogas from public, anon, authenticated;

insert into public.text_reference_yogas(text_id, chapter_name, yoga_name, yoga_name_ml)
select p.id, btrim(r.formatted_values->>11), btrim(r.formatted_values->>15), min(nullif(btrim(r.formatted_values->>16), ''))
  from regulatory.source_row_snapshot r
  join public.publication_details p on p.text_name = btrim(r.formatted_values->>9)
 where coalesce(btrim(r.formatted_values->>15), '') <> ''
   and r.formatted_values->>10 ~ '^[0-9]'
   and exists (select 1 from public.text_chapters c where c.text_id = p.id and c.chapter_name = btrim(r.formatted_values->>11))
 group by 1, 2, 3
on conflict do nothing;

do $patch$
declare d text; n integer;
begin
  d := pg_get_functiondef('public.rpc_eaushadhi_line_reference_get_v1(integer)'::regprocedure);
  n := position($a$'portal_label', (select o.label$a$ in d);
  if n = 0 then raise exception 'anchor missing: get'; end if;
  execute overlay(d placing $b$'yogas', (select coalesce(jsonb_agg(jsonb_build_object('chapter', y.chapter_name, 'name', y.yoga_name) order by y.yoga_name), '[]'::jsonb)
             from public.text_reference_yogas y where y.text_id = b.id),
        $b$ from n for 0);

  d := pg_get_functiondef('public.rpc_eaushadhi_set_line_reference_v1(integer,text,jsonb)'::regprocedure);
  n := position('update regulatory.source_composition_line s' in d);
  if n = 0 then raise exception 'anchor missing: set'; end if;
  execute overlay(d placing $b$-- the yoga list is a master: only an Approver adds a name that is not in it
    if v_yoga is not null and not exists (select 1 from public.text_reference_yogas y
         where y.text_id = v_book and y.chapter_name = coalesce(v_chapter, '') and y.yoga_name = v_yoga) then
      if v_is_approver then
        insert into public.text_reference_yogas(text_id, chapter_name, yoga_name, created_by)
        values (v_book, coalesce(v_chapter, ''), v_yoga, v_user) on conflict do nothing;
      elsif v_yoga is distinct from v_line.reference_yoga then
        raise exception using errcode = '42501', message = 'YOGA_NOT_IN_LIST: choose a yoga from the list, or ask an Approver to add a new one';
      end if;
    end if;

    $b$ from n for 0);
end $patch$;
