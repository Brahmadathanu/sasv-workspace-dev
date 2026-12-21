create table if not exists regulatory.eaushadhi_product_action_review (
  product_id integer not null references regulatory.product_dossier(product_id) on delete cascade,
  sequence_no integer not null check (sequence_no > 0),
  action_text text not null check (btrim(action_text) <> ''),
  review_status text not null default 'PENDING' check (review_status in ('PENDING','IN_REVIEW','VERIFIED')),
  row_version bigint not null default 1 check (row_version > 0),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (product_id, sequence_no)
);

create unique index if not exists eaushadhi_product_action_review_product_text_uq
on regulatory.eaushadhi_product_action_review(product_id, lower(btrim(action_text)));

alter table regulatory.eaushadhi_product_action_review enable row level security;
alter table regulatory.eaushadhi_product_action_review force row level security;
drop policy if exists deny_direct_client_access on regulatory.eaushadhi_product_action_review;
create policy deny_direct_client_access on regulatory.eaushadhi_product_action_review
for all to anon, authenticated using (false) with check (false);

create trigger eaushadhi_product_action_review_audit
after insert or update or delete on regulatory.eaushadhi_product_action_review
for each row execute function regulatory.trg_audit_row();

create or replace function public.rpc_eaushadhi_pharmacological_action_options()
returns table(term_id bigint, code text, label text)
language plpgsql
security definer
set search_path = public, regulatory, pg_temp
as $$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select ct.id, ct.code, ct.label
  from regulatory.controlled_term ct
  where ct.domain_code='PHARMACOLOGICAL_ACTION' and ct.is_active=true
  order by ct.label;
end;
$$;

grant execute on function public.rpc_eaushadhi_pharmacological_action_options() to authenticated;

create or replace function public.rpc_eaushadhi_product_actions_get(p_product_id integer)
returns table(sequence_no integer, action_text text, review_status text, row_version bigint, matched_term_id bigint)
language plpgsql
security definer
set search_path = public, regulatory, pg_temp
as $$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select r.sequence_no, r.action_text, r.review_status, r.row_version,
         ct.id as matched_term_id
  from regulatory.eaushadhi_product_action_review r
  left join regulatory.controlled_term ct
    on ct.domain_code='PHARMACOLOGICAL_ACTION'
   and lower(btrim(ct.label))=lower(btrim(r.action_text))
   and ct.is_active=true
  where r.product_id=p_product_id
  order by r.sequence_no;
end;
$$;

grant execute on function public.rpc_eaushadhi_product_actions_get(integer) to authenticated;

create or replace function public.rpc_eaushadhi_product_actions_save(
  p_product_id integer,
  p_expected_workflow_row_version bigint,
  p_actions text[],
  p_verify boolean default false
)
returns table(product_id integer, workflow_row_version bigint, action_count integer, review_status text)
language plpgsql
security definer
set search_path = public, regulatory, pg_temp
as $$
declare
  v_uid uuid;
  v_workflow_version bigint;
  v_term_id bigint;
  v_action text;
  v_seq integer := 0;
  v_code text;
begin
  v_uid := public.rpc_eaushadhi_require_permission(true);

  select w.row_version into v_workflow_version
  from regulatory.eaushadhi_product_workflow w
  where w.product_id=p_product_id
  for update;

  if v_workflow_version is null then raise exception 'e-Aushadhi workflow product not found: %', p_product_id; end if;
  if v_workflow_version <> p_expected_workflow_row_version then
    raise exception 'Stale product workflow version. Expected %, current %', p_expected_workflow_row_version, v_workflow_version;
  end if;
  if p_actions is null or cardinality(p_actions)=0 then raise exception 'At least one pharmacological action is required'; end if;

  if exists (select 1 from unnest(p_actions) a where nullif(btrim(a),'') is null) then
    raise exception 'Pharmacological action values cannot be blank';
  end if;
  if exists (select lower(btrim(a)) from unnest(p_actions) a group by lower(btrim(a)) having count(*)>1) then
    raise exception 'Duplicate pharmacological actions are not allowed';
  end if;

  delete from regulatory.eaushadhi_product_action_review where product_id=p_product_id;

  foreach v_action in array p_actions loop
    v_seq := v_seq + 1;
    insert into regulatory.eaushadhi_product_action_review(
      product_id, sequence_no, action_text, review_status, row_version,
      reviewed_by, reviewed_at, created_by, updated_by
    ) values (
      p_product_id, v_seq, btrim(v_action), case when p_verify then 'VERIFIED' else 'IN_REVIEW' end, 1,
      case when p_verify then v_uid else null end,
      case when p_verify then now() else null end,
      v_uid, v_uid
    );
  end loop;

  if p_verify then
    delete from regulatory.product_pharmacological_action where product_id=p_product_id;
    v_seq := 0;
    foreach v_action in array p_actions loop
      v_seq := v_seq + 1;
      v_term_id := null;
      select ct.id into v_term_id
      from regulatory.controlled_term ct
      where ct.domain_code='PHARMACOLOGICAL_ACTION'
        and lower(btrim(ct.label))=lower(btrim(v_action))
      order by ct.id
      limit 1;

      if v_term_id is null then
        v_code := 'ACTION_' || upper(substr(md5(lower(btrim(v_action))),1,24));
        insert into regulatory.controlled_term(domain_code, code, label, description, is_active)
        values ('PHARMACOLOGICAL_ACTION', v_code, btrim(v_action), 'Exact reviewed pharmacological-action wording for e-Aushadhi regulatory preparation.', true)
        on conflict (domain_code, code) do update set label=excluded.label, is_active=true
        returning id into v_term_id;
      end if;

      insert into regulatory.product_pharmacological_action(product_id, action_term_id, sequence_no, created_by)
      values (p_product_id, v_term_id, v_seq, v_uid);
    end loop;
  end if;

  update regulatory.eaushadhi_product_workflow
  set row_version=row_version+1, updated_at=now(), updated_by=v_uid
  where product_id=p_product_id;

  return query
  select p_product_id, w.row_version, cardinality(p_actions), case when p_verify then 'VERIFIED' else 'IN_REVIEW' end
  from regulatory.eaushadhi_product_workflow w where w.product_id=p_product_id;
end;
$$;

grant execute on function public.rpc_eaushadhi_product_actions_save(integer,bigint,text[],boolean) to authenticated;

create or replace function public.rpc_eaushadhi_product_evidence_status(p_product_id integer)
returns table(
  product_id integer,
  approved_product_copy_present boolean,
  approved_formulation_present boolean,
  pharmacological_action_present boolean,
  composition_lines_total integer,
  composition_lines_verified integer,
  blocking_issue_count integer
)
language plpgsql
security definer
set search_path = public, regulatory, pg_temp
as $$
begin
  perform public.rpc_eaushadhi_require_permission(false);
  return query
  select p_product_id,
    exists(select 1 from regulatory.product_document d where d.product_id=p_product_id and d.is_current=true and d.document_purpose='APPROVED_PRODUCT_COPY'),
    exists(select 1 from regulatory.formulation_version fv where fv.product_id=p_product_id and fv.status in ('VERIFIED','APPROVED')),
    exists(select 1 from regulatory.product_pharmacological_action pa where pa.product_id=p_product_id),
    (select count(*)::integer from regulatory.eaushadhi_line_review lr where lr.product_id=p_product_id),
    (select count(*)::integer from regulatory.eaushadhi_line_review lr where lr.product_id=p_product_id and lr.review_status='VERIFIED'),
    (select count(*)::integer from regulatory.reconciliation_issue ri where ri.product_id=p_product_id and ri.status in ('OPEN','IN_REVIEW') and ri.severity='BLOCKER');
end;
$$;

grant execute on function public.rpc_eaushadhi_product_evidence_status(integer) to authenticated;