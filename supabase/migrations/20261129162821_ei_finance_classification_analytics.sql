CREATE FUNCTION public.ei_finance_classification_breakdown(
 p_dimension text DEFAULT 'region', p_search text DEFAULT '', p_region_id integer DEFAULT NULL,
 p_godown_id integer DEFAULT NULL,p_state_id bigint DEFAULT NULL,p_district_id bigint DEFAULT NULL,
 p_area_id bigint DEFAULT NULL,p_type_id bigint DEFAULT NULL,p_partition text DEFAULT 'all',
 p_as_of date DEFAULT NULL,p_bounds integer[] DEFAULT ARRAY[30,60,90],p_age_min integer DEFAULT NULL,p_age_max integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $fn$
DECLARE v_date date; v_result jsonb;
BEGIN
 IF NOT app_private.ei_read_lens('finance') THEN RAISE EXCEPTION 'Finance access denied' USING ERRCODE='42501'; END IF;
 IF p_dimension IS NULL OR p_dimension NOT IN ('region','godown','state','district','area','type') THEN RAISE EXCEPTION 'Invalid classification dimension' USING ERRCODE='22023'; END IF;
 PERFORM app_private.ei_debtor_partition_check(p_partition,p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_state_id);
 v_date:=app_private.ei_debtor_ageing_date(p_as_of,'bill_date',p_bounds,p_age_min,p_age_max);
 WITH bills AS MATERIALIZED (
 SELECT (b.bill).report_date AS report_date,(b.bill).debtor_id AS debtor_id,(b.bill).party_name AS party_name,
 (b.bill).kyc_status AS status,(b.bill).outstanding_amount_tally_value AS signed_amount,
 (b.bill).outstanding_amount_tally_value*b.company_polarity AS amount,b.age,b.bucket_no,
 CASE WHEN (b.bill).kyc_status='ACTIVE' THEN CASE p_dimension
 WHEN 'region' THEN (b.bill).region_id::bigint WHEN 'godown' THEN (b.bill).godown_id::bigint
 WHEN 'state' THEN (b.bill).state_id WHEN 'district' THEN (b.bill).district_id
 WHEN 'area' THEN (b.bill).area_id WHEN 'type' THEN (b.bill).type_id END END AS group_id
 FROM app_private.ei_debtor_ageing_bills(v_date,p_bounds,p_age_min,p_age_max,'receivables',p_search,NULL,
 p_region_id,p_godown_id,p_district_id,p_area_id,p_type_id,p_partition,p_state_id) b
 WHERE b.selected AND (b.bill).group_name='Sundry Debtors'
 ), groups AS (
 SELECT group_id, count(*) AS bill_count,count(DISTINCT party_name) AS ledger_count,
 count(DISTINCT CASE WHEN debtor_id IS NOT NULL THEN 'id:'||debtor_id::text ELSE 'ledger:'||lower(btrim(party_name)) END) AS debtor_count,
 sum(signed_amount) AS signed_amount,sum(amount) AS outstanding,
 max(age) AS oldest_age,
 sum(age::numeric*amount) FILTER(WHERE age IS NOT NULL AND amount>0)/nullif(sum(amount) FILTER(WHERE age IS NOT NULL AND amount>0),0) AS weighted_age,
 coalesce(sum(amount) FILTER(WHERE age IS NULL),0) AS undated_amount,count(*) FILTER(WHERE age IS NULL) AS undated_count
 FROM bills GROUP BY group_id
 ), buckets AS (
 SELECT group_id,bucket_no,sum(amount) AS amount,count(*) AS bill_count FROM bills WHERE bucket_no IS NOT NULL GROUP BY group_id,bucket_no
 ), total AS (
 SELECT coalesce(sum(amount),0) AS outstanding,coalesce(sum(signed_amount),0) AS signed_amount,count(*) AS bill_count,
 count(DISTINCT party_name) AS ledger_count,count(DISTINCT CASE WHEN debtor_id IS NOT NULL THEN 'id:'||debtor_id::text ELSE 'ledger:'||lower(btrim(party_name)) END) AS debtor_count,
 count(DISTINCT party_name) FILTER(WHERE status='ACTIVE') AS classified_ledger_count,
 count(DISTINCT party_name) FILTER(WHERE status IS DISTINCT FROM 'ACTIVE') AS unclassified_ledger_count,
 coalesce(sum(amount) FILTER(WHERE status='ACTIVE'),0) AS classified_amount,
 coalesce(sum(amount) FILTER(WHERE status IS DISTINCT FROM 'ACTIVE'),0) AS unclassified_amount
 FROM bills
 ), named AS (
 SELECT g.*,CASE WHEN g.group_id IS NULL THEN 'Unclassified' ELSE coalesce(CASE p_dimension
 WHEN 'region' THEN (SELECT r.name FROM public.regions r WHERE r.id=g.group_id)
 WHEN 'godown' THEN (SELECT d.name FROM public.godowns d WHERE d.id=g.group_id)
 WHEN 'state' THEN (SELECT s.state_name FROM public.ei_debtor_state s WHERE s.id=g.group_id)
 WHEN 'district' THEN (SELECT d.district_name FROM public.ei_debtor_district d WHERE d.id=g.group_id)
 WHEN 'area' THEN (SELECT a.area_name FROM public.ei_debtor_area a WHERE a.id=g.group_id)
 WHEN 'type' THEN (SELECT t.name FROM public.ei_debtor_type t WHERE t.id=g.group_id) END,'Group '||g.group_id) END AS group_label
 FROM groups g
 )
 SELECT jsonb_build_object('dimension',p_dimension,'classification_basis','current_active','report_date',app_private.ei_finance_snapshot_date(),
 'age_as_of',v_date,'age_basis','bill_date','bounds',p_bounds,'totals',to_jsonb(t),
 'groups',coalesce((SELECT jsonb_agg(to_jsonb(n)||jsonb_build_object(
 'share_percent',CASE WHEN t.outstanding>0 THEN n.outstanding/t.outstanding*100 END,
 'bucket_amounts',ARRAY(SELECT coalesce((SELECT b.amount FROM buckets b WHERE b.group_id IS NOT DISTINCT FROM n.group_id AND b.bucket_no=i),0) FROM generate_series(0,cardinality(p_bounds)) i ORDER BY i),
 'bucket_bill_counts',ARRAY(SELECT coalesce((SELECT b.bill_count FROM buckets b WHERE b.group_id IS NOT DISTINCT FROM n.group_id AND b.bucket_no=i),0) FROM generate_series(0,cardinality(p_bounds)) i ORDER BY i))
 ORDER BY n.outstanding DESC,n.group_label,n.group_id) FROM named n),'[]'::jsonb))
 INTO v_result FROM total t;
 RETURN v_result;
END;
$fn$;
REVOKE ALL ON FUNCTION public.ei_finance_classification_breakdown(text,text,integer,integer,bigint,bigint,bigint,bigint,text,date,integer[],integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_finance_classification_breakdown(text,text,integer,integer,bigint,bigint,bigint,bigint,text,date,integer[],integer,integer) TO authenticated,service_role;
NOTIFY pgrst,'reload schema';