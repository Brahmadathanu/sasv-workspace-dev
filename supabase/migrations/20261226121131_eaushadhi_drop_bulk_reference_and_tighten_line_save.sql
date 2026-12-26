-- Owner approved 2026-12-26. The old bulk source-reference functions are replaced by the per-line reference functions
-- (desktop v6.9.0 still calls them; the owner accepts that until the next desktop release).
-- A line saved through Add line may only repeat a source wording already on this product; a new reference is set from the yoga records.
drop function public.rpc_eaushadhi_set_source_reference_bulk_v1(integer, uuid, text, boolean, text, jsonb);
drop function public.rpc_eaushadhi_source_reference_preview_v1(integer);

do $patch$
declare
  v_def text := pg_get_functiondef('public.rpc_eaushadhi_composition_line_save_v1(integer,bigint,bigint,text,text,text,text,numeric,text,text,text,boolean)'::regprocedure);
  v_anchor text := '  if v_name is null then raise';
  v_check text := $c$  if v_ref is not null and not exists (
    select 1 from regulatory.source_composition_line s
    where s.matched_product_id = p_product_id and btrim(s.raw_reference_text) = v_ref
  ) then
    raise exception using errcode = '22023', message = 'SOURCE_REFERENCE_NOT_ON_PRODUCT: set a new source reference with Set source reference';
  end if;
$c$;
begin
  if position('SOURCE_REFERENCE_NOT_ON_PRODUCT' in v_def) > 0 then return; end if;
  if position(v_anchor in v_def) = 0 then raise exception 'anchor not found'; end if;
  execute replace(v_def, v_anchor, v_check || v_anchor);
end
$patch$;
