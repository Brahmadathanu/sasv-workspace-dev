BEGIN;
-- On-demand export: reuse the existing complete, permission-checked renderer.
-- No persistent report, snapshot ID, publication or new storage.
CREATE FUNCTION public.ei_periodic_report_document_v1(p_kind text,p_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET statement_timeout='30s'
SET timezone='Asia/Kolkata' SET DateStyle='ISO, YMD' AS $$
DECLARE c jsonb; ops jsonb; doc jsonb;
BEGIN
 SELECT public.ei_periodic_report_context_v1(p_kind,p_end),periodic_private.access_v1() INTO c,ops;
 -- Complete exports retain exactly the existing generation permissions.
 PERFORM periodic_private.require_issuer(c);
 doc:=periodic_private.render(c,ops);
 RETURN (doc-'publication_state'-'audience'-'generation_state')
   ||jsonb_build_object('generation_state','ON_DEMAND','audience','REQUESTER_ONLY');
END $$;
REVOKE ALL ON FUNCTION public.ei_periodic_report_document_v1(text,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ei_periodic_report_document_v1(text,date) TO authenticated;
COMMENT ON FUNCTION public.ei_periodic_report_document_v1(text,date) IS
 'Complete non-persistent periodic report; existing issuer/export authorization and WIP certification apply.';
NOTIFY pgrst,'reload schema';
COMMIT;
