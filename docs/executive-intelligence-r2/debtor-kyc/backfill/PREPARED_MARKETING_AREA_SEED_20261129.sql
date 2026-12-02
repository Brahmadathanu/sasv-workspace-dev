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
      OR (TG_TABLE_NAME='ei_debtor_godown_district' AND v_reason LIKE 'SYSTEM: owner-authorized godown district coverage; %')
      OR (TG_TABLE_NAME='ei_debtor_area' AND v_reason LIKE 'SYSTEM: owner-authorized marketing area seed; %')) THEN
   v_actor := '00000000-0000-0000-0000-000000000000'::uuid;
 END IF;
 INSERT INTO public.ei_debtor_audit(entity_name,entity_id,operation,actor_user_id,reason,old_record,new_record)
 VALUES(tg_table_name,coalesce(v_row->>'debtor_id',v_row->>'id',v_row->>'district_id')::bigint,tg_op,v_actor,v_reason,v_old,v_new);
 RETURN NULL;
END;
$audit$;


-- Source: AREA LIST.xlsx, Sheet1 B17:B56; Marketing 2026-27 Month wise Net Sales Report.
-- Remove repeated AREA suffix; preserve source spellings in title case.
-- Owner-approved district-name fallback where no operational subdivision exists.
DO $areas$
DECLARE
 n int; before_finance text; after_finance text;
 reason_text constant text := 'SYSTEM: owner-authorized marketing area seed; 2026-11-29; AREA LIST.xlsx Sheet1 B17:B56 and district-name defaults';
BEGIN
 LOCK TABLE public.ei_debtor_state,public.ei_debtor_district,public.ei_debtor_godown_district IN SHARE MODE;
 LOCK TABLE public.ei_debtor_area IN SHARE ROW EXCLUSIVE MODE;
 IF (SELECT count(*) FROM public.ei_debtor_area)<>0 OR (SELECT count(*) FROM public.ei_debtor_district WHERE is_active)<>790 THEN RAISE EXCEPTION 'Unexpected baseline'; END IF;
 IF EXISTS(SELECT 1 FROM auth.users WHERE id='00000000-0000-0000-0000-000000000000') THEN RAISE EXCEPTION 'Reserved system marker collision'; END IF;
 SELECT md5(string_agg(md5(to_jsonb(f)::text),',' ORDER BY bill_id)) INTO before_finance FROM public.v_mis_finance_outstanding_detail f;
 CREATE TEMP TABLE marketing_area_seed(district_name text,area_name text,PRIMARY KEY(district_name,area_name)) ON COMMIT DROP;
 INSERT INTO marketing_area_seed VALUES ('Alappuzha','Alappuzha'),
('Alappuzha','Cherthala'),
('Alappuzha','Harippad'),
('Ernakulam','Ernakulam City'),
('Ernakulam','Moovattupuzha'),
('Ernakulam','Palluruthi'),
('Thrissur','Kodungallur'),
('Thrissur','Thrissur'),
('Kannur','Kannur'),
('Kannur','Thalassery'),
('Kozhikode','Koyilandy'),
('Kozhikode','Kozhikode City'),
('Kozhikode','Vadakara'),
('Malappuram','Edappal'),
('Malappuram','Malappuram'),
('Idukki','Kumily'),
('Idukki','Thookkupalam'),
('Kollam','Karunagappally'),
('Kollam','Kollam'),
('Kollam','Kottarakara'),
('Kottayam','Kottayam'),
('Kottayam','Vaikkom'),
('Thiruvananthapuram','Attingal'),
('Thiruvananthapuram','Nedumangadu'),
('Thiruvananthapuram','Neyyattinkara'),
('Thiruvananthapuram','Trivandrum City');
 CREATE TEMP TABLE expected_areas ON COMMIT DROP AS
 SELECT d.id district_id,m.area_name,true explicit_area FROM marketing_area_seed m
 JOIN public.ei_debtor_district d ON d.district_name=m.district_name AND d.is_active
 JOIN public.ei_debtor_state s ON s.id=d.state_id AND s.state_name='Kerala' AND s.is_active
 UNION ALL
 SELECT d.id,d.district_name,false FROM public.ei_debtor_district d JOIN public.ei_debtor_state s ON s.id=d.state_id AND s.is_active
 WHERE d.is_active AND NOT (s.state_name='Kerala' AND EXISTS (SELECT 1 FROM marketing_area_seed m WHERE m.district_name=d.district_name));
 IF (SELECT count(*) FROM expected_areas)<>806 OR (SELECT count(*) FROM expected_areas WHERE explicit_area)<>26 OR (SELECT count(DISTINCT district_id) FROM expected_areas)<>790 OR (SELECT count(*) FROM expected_areas WHERE NOT explicit_area)<>780 THEN RAISE EXCEPTION 'Area mapping mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM expected_areas e WHERE NOT EXISTS(SELECT 1 FROM public.ei_debtor_godown_district c WHERE c.district_id=e.district_id AND c.is_active)) THEN RAISE EXCEPTION 'Missing active coverage'; END IF;
 PERFORM set_config('ei.debtor_audit_reason',reason_text,true);
 INSERT INTO public.ei_debtor_area(district_id,area_name,is_active)
 SELECT district_id,area_name,true FROM expected_areas ORDER BY district_id,area_name;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>806 OR (SELECT count(*) FROM public.ei_debtor_audit WHERE entity_name='ei_debtor_area' AND operation='INSERT' AND reason=reason_text AND actor_user_id='00000000-0000-0000-0000-000000000000')<>806 THEN RAISE EXCEPTION 'Insert or audit count mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM expected_areas e LEFT JOIN public.ei_debtor_area a ON a.district_id=e.district_id AND a.area_name=e.area_name AND a.is_active WHERE a.id IS NULL) THEN RAISE EXCEPTION 'Area reconciliation failed'; END IF;
 SELECT md5(string_agg(md5(to_jsonb(f)::text),',' ORDER BY bill_id)) INTO after_finance FROM public.v_mis_finance_outstanding_detail f;
 IF before_finance IS DISTINCT FROM after_finance THEN RAISE EXCEPTION 'Finance changed'; END IF;
END;
$areas$;
