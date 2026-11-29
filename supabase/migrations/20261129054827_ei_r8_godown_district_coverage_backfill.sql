-- Administrative district seed: source Git blob fb7e63af107c31694bc615c1474970626e10dd61.
-- All-zero UUID is a reserved SYSTEM marker, never an application user.
-- Existing authenticated audit behavior and immutability remain unchanged.
CREATE OR REPLACE FUNCTION app_private.ei_debtor_audit_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public' AS $audit$
DECLARE
 v_old jsonb := case when tg_op<>'INSERT' then to_jsonb(old) end;
 v_new jsonb := case when tg_op<>'DELETE' then to_jsonb(new) end;
 v_row jsonb := coalesce(v_new,v_old);
 v_actor uuid := auth.uid();
 v_reason text := current_setting('ei.debtor_audit_reason',true);
BEGIN
 IF v_actor IS NULL AND session_user='postgres' AND current_setting('role',true)='none'
    AND TG_TABLE_SCHEMA='public' AND TG_OP='INSERT'
    AND ((TG_TABLE_NAME='ei_debtor_district' AND v_reason LIKE 'SYSTEM: owner-authorized LGD district seed; %')
      OR (TG_TABLE_NAME='ei_debtor_godown_district' AND v_reason LIKE 'SYSTEM: owner-authorized godown district coverage; %')) THEN
   v_actor := '00000000-0000-0000-0000-000000000000'::uuid;
 END IF;
 INSERT INTO public.ei_debtor_audit(entity_name,entity_id,operation,actor_user_id,reason,old_record,new_record)
 VALUES(tg_table_name,coalesce(v_row->>'debtor_id',v_row->>'id',v_row->>'district_id')::bigint,tg_op,v_actor,v_reason,v_old,v_new);
 RETURN NULL;
END;
$audit$;

DO $coverage$
DECLARE
 n int; before_finance text; after_finance text;
 reason_text constant text := 'SYSTEM: owner-authorized godown district coverage; 2026-11-29; HO_OK all outside Kerala, HO_IK Thiruvananthapuram through Ernakulam, KKD Thrissur through Kasaragod';
BEGIN
 LOCK TABLE public.godowns,public.ei_debtor_state,public.ei_debtor_district IN SHARE MODE;
 LOCK TABLE public.ei_debtor_godown_district IN SHARE ROW EXCLUSIVE MODE;
 IF (SELECT count(*) FROM public.ei_debtor_godown_district)<>0 OR (SELECT count(*) FROM public.ei_debtor_district WHERE is_active)<>790 THEN RAISE EXCEPTION 'Baseline changed'; END IF;
 IF EXISTS (SELECT 1 FROM auth.users WHERE id='00000000-0000-0000-0000-000000000000') THEN RAISE EXCEPTION 'System marker collides'; END IF;
 SELECT md5(string_agg(md5(to_jsonb(f)::text),',' ORDER BY bill_id)) INTO before_finance FROM public.v_mis_finance_outstanding_detail f;
 CREATE TEMP TABLE expected_coverage ON COMMIT DROP AS
 SELECT d.id district_id,g.id godown_id,g.code FROM public.ei_debtor_district d
 JOIN public.ei_debtor_state s ON s.id=d.state_id AND s.is_active
 JOIN public.regions r ON r.id=d.region_id
 JOIN public.godowns g ON g.region_id=d.region_id AND g.code=CASE
 WHEN r.code='OK' AND s.state_name<>'Kerala' THEN 'HO_OK'
 WHEN r.code='IK' AND s.state_name='Kerala' AND d.district_name IN ('Thiruvananthapuram','Kollam','Pathanamthitta','Alappuzha','Kottayam','Idukki','Ernakulam') THEN 'HO_IK'
 WHEN r.code='IK' AND s.state_name='Kerala' AND d.district_name IN ('Thrissur','Palakkad','Malappuram','Kozhikode','Wayanad','Kannur','Kasaragod') THEN 'KKD' END
 WHERE d.is_active;
 IF (SELECT count(*) FROM expected_coverage)<>790 OR (SELECT count(DISTINCT district_id) FROM expected_coverage)<>790
 OR (SELECT count(*) FROM expected_coverage WHERE code='HO_OK')<>776
 OR (SELECT count(*) FROM expected_coverage WHERE code='HO_IK')<>7
 OR (SELECT count(*) FROM expected_coverage WHERE code='KKD')<>7 THEN RAISE EXCEPTION 'Coverage mapping mismatch'; END IF;
 PERFORM set_config('ei.debtor_audit_reason',reason_text,true);
 INSERT INTO public.ei_debtor_godown_district(godown_id,district_id,is_active)
 SELECT godown_id,district_id,true FROM expected_coverage ORDER BY godown_id,district_id;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>790 OR (SELECT count(*) FROM public.ei_debtor_audit WHERE entity_name='ei_debtor_godown_district' AND operation='INSERT' AND reason=reason_text AND actor_user_id='00000000-0000-0000-0000-000000000000')<>790 THEN RAISE EXCEPTION 'Insert or audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM expected_coverage e LEFT JOIN public.ei_debtor_godown_district c ON c.godown_id=e.godown_id AND c.district_id=e.district_id AND c.is_active WHERE c.district_id IS NULL) THEN RAISE EXCEPTION 'Missing coverage'; END IF;
 SELECT md5(string_agg(md5(to_jsonb(f)::text),',' ORDER BY bill_id)) INTO after_finance FROM public.v_mis_finance_outstanding_detail f;
 IF before_finance IS DISTINCT FROM after_finance THEN RAISE EXCEPTION 'Finance changed'; END IF;
END;
$coverage$;
