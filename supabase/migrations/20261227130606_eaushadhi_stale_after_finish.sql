-- e-Aushadhi status view: two false flags after "Finish changes" on a reopened product.
-- 1. Giving approvals back touches updated_at, so untouched composition lines read as changed after the portal check.
--    Only edits made after the last closed reopen now count.
-- 2. The desktop-entry checks (QC_READINESS_NOT_MET) no longer apply to a QC study already verified on the portal.
-- No data is changed. Columns, grants and view options are kept.
do $mig$
declare
  d text := pg_get_viewdef('regulatory.v_eaushadhi_server_readiness_v1'::regclass);
  opts text;
  a_old text := 'lt.updated_at > COALESCE(lt.stage_portal_verified_at, lt.reviewed_at, ''infinity''::timestamp with time zone)';
  a_new text := 'lt.updated_at > GREATEST(COALESCE(lt.stage_portal_verified_at, lt.reviewed_at, ''infinity''::timestamp with time zone), COALESCE(( SELECT max(ro.closed_at) FROM regulatory.eaushadhi_product_reopen ro WHERE ro.product_id = lt.product_id), ''-infinity''::timestamp with time zone))';
  b_old text := '(y2.q_ready < y2.q_n) AND (y2.q_unbound = 0)';
  b_new text := '(y2.q_ready < y2.q_n) AND (y2.q_unbound = 0) AND (NOT y2.qc_pv)';
begin
  if (length(d) - length(replace(d, a_old, ''))) / length(a_old) <> 1
     or (length(d) - length(replace(d, b_old, ''))) / length(b_old) <> 1 then
    raise exception 'readiness view is not the expected version';
  end if;
  select ' with (' || string_agg(o, ', ') || ')' into opts from pg_class c, unnest(c.reloptions) o where c.oid = 'regulatory.v_eaushadhi_server_readiness_v1'::regclass;
  execute 'create or replace view regulatory.v_eaushadhi_server_readiness_v1' || coalesce(opts, '') || ' as ' || replace(replace(d, a_old, a_new), b_old, b_new);
end
$mig$;
