-- Disable the API without destroying issued reports. Keep the private schema
-- for audit. Restore by reapplying the public definitions and grants only.
BEGIN;
DROP FUNCTION IF EXISTS public.ei_periodic_report_document_v1(text,date);
DROP FUNCTION public.ei_periodic_page_v1(uuid,text,int,int);
DROP FUNCTION public.ei_periodic_publish_v1(uuid);
DROP FUNCTION public.ei_periodic_retrieve_v1(uuid);
DROP FUNCTION public.ei_periodic_generate_v1(text,date);
DROP FUNCTION public.ei_periodic_report_section_v1(text,date,text,int,int);
DROP FUNCTION public.ei_periodic_report_context_v1(text,date);
NOTIFY pgrst,'reload schema';
COMMIT;
