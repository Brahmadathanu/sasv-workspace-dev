-- Approving an ingredient line now needs its source reference (owner approved 2026-12-26). Saving for review is unchanged.
do $patch$
declare
  v_def text := pg_get_functiondef('public.rpc_eaushadhi_save_line_review(bigint,bigint,bigint,bigint,bigint,bigint,boolean,text)'::regprocedure);
  v_anchor text := '  update regulatory.eaushadhi_line_review as r';
  v_check text := $c$  if p_verify and not exists (
    select 1 from regulatory.source_composition_line s
    where s.id = p_source_composition_line_id and nullif(btrim(s.raw_reference_text), '') is not null
  ) then
    raise exception using errcode='22023', message='SOURCE_REFERENCE_REQUIRED: set the source reference of this line before approving it';
  end if;

$c$;
begin
  if position('SOURCE_REFERENCE_REQUIRED' in v_def) > 0 then return; end if;
  if position(v_anchor in v_def) = 0 then raise exception 'anchor not found'; end if;
  execute replace(v_def, v_anchor, v_check || v_anchor);
end
$patch$;
