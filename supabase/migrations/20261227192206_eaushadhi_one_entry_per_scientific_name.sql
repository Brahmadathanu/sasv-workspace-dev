create unique index if not exists ingredient_identity_active_scientific_uidx
  on regulatory.ingredient_identity (lower(btrim(scientific_name)))
  where is_active and nullif(btrim(scientific_name), '') is not null;

do $patch$
declare
  v_def text := pg_get_functiondef('public.rpc_eaushadhi_ingredient_identity_create_v1(text,text,text,text)'::regprocedure);
  v_anchor constant text := '  if v_sci is null and exists (';
  v_guard constant text := $g$  if v_sci is not null then
    perform pg_advisory_xact_lock(hashtextextended('eaushadhi:ingredient_identity_sci:' || lower(v_sci), 0));
    select i.id, i.canonical_name, i.scientific_name into v_existing from regulatory.ingredient_identity i
     where i.is_active and lower(btrim(i.scientific_name)) = lower(v_sci) order by i.id limit 1;
    if found then
      return jsonb_build_object('ok', true, 'created', false, 'ingredient_identity_id', v_existing.id, 'canonical_name', v_existing.canonical_name, 'scientific_name', v_existing.scientific_name);
    end if;
  end if;
$g$;
begin
  if position(v_anchor in v_def) = 0 then raise exception 'function text differs; nothing changed'; end if;
  v_def := replace(v_def, 'where lower(btrim(i.canonical_name)) = lower(v_name) and coalesce', 'where i.is_active and lower(btrim(i.canonical_name)) = lower(v_name) and coalesce');
  execute replace(v_def, v_anchor, v_guard || v_anchor);
end;
$patch$;
