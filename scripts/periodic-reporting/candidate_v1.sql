-- Candidate only: validate in isolated database before promoting to a migration.
-- No grants to anon, no SECURITY DEFINER, no changes to existing contracts.
BEGIN;
CREATE FUNCTION public.ei_periodic_report_context_v1(p_kind text,p_end date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path TO pg_catalog,pg_temp SET "TimeZone" TO 'Asia/Kolkata'
AS $$
DECLARE d date; f date; m date; fy date; prior_f date; prior_t date; caps jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.ei_can_read_executive(),false) THEN
  RAISE EXCEPTION 'Reporting access denied' USING ERRCODE='42501';
 END IF;
 d:=p_end;
 IF p_kind IS NULL OR p_kind NOT IN ('daily','weekly','monthly','wip') OR d IS NULL OR NOT isfinite(d) OR d<date '2000-01-01' OR d>=current_date THEN
  RAISE EXCEPTION 'Invalid closed reporting period' USING ERRCODE='22023';
 END IF;
 m:=date_trunc('month',d)::date;
 fy:=make_date(extract(year from d)::int-case when extract(month from d)<4 then 1 else 0 end,4,1);
 IF p_kind='weekly' AND extract(isodow from d)<>7 THEN RAISE EXCEPTION 'Week must end Sunday' USING ERRCODE='22023'; END IF;
 IF p_kind IN ('monthly','wip') AND d<>(m+interval '1 month')::date-1 THEN RAISE EXCEPTION 'Month must end on last calendar day' USING ERRCODE='22023'; END IF;
 f:=case p_kind when 'daily' then d when 'weekly' then d-6 else m end;
 prior_f:=case p_kind when 'daily' then f-1 when 'weekly' then f-7 else (f-interval '1 month')::date end;
 prior_t:=f-1;
 caps:=public.ei_capabilities();
 RETURN jsonb_build_object('contract_version',1,'kind',p_kind,'report_id','sasv:'||p_kind||':'||d::text,
 'generated_at',statement_timestamp(),'timezone','Asia/Kolkata','from',f,'to',d,
 'start_inclusive',f::timestamp at time zone 'Asia/Kolkata','end_exclusive',(d+1)::timestamp at time zone 'Asia/Kolkata',
 'previous_from',prior_f,'previous_to',prior_t,'mtd_from',m,'fy_from',fy,
 'prior_year_from',(f-interval '1 year')::date,'prior_year_to',(d-interval '1 year')::date,
 'prior_fy_from',(fy-interval '1 year')::date,'prior_fy_to',(d-interval '1 year')::date,
 'publication_state','DRAFT','capabilities',caps);
END $$;
REVOKE ALL ON FUNCTION public.ei_periodic_report_context_v1(text,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_periodic_report_context_v1(text,date) TO authenticated;

CREATE FUNCTION public.ei_periodic_report_section_v1(p_kind text,p_end date,p_section text,p_limit integer DEFAULT 50,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path TO pg_catalog,pg_temp SET "TimeZone" TO 'Asia/Kolkata'
AS $$
DECLARE c jsonb; caps jsonb; f date; d date; v jsonb; lens text; reason text; mode text; s text:='PROVISIONAL'; scope text:='PERIOD_FLOW'; src text; pf date; pt date;
BEGIN
 c:=public.ei_periodic_report_context_v1(p_kind,p_end);
 caps:=c->'capabilities'; f:=(c->>'from')::date; d:=p_end;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 20000 THEN RAISE EXCEPTION 'Invalid page' USING ERRCODE='22023'; END IF;
 IF p_section IS NULL OR p_section NOT IN ('sales','sales_mtd','sales_fytd','sales_territory','sales_coverage','production_summary','manufacturing','filling_packing','pipeline','production_exceptions','finance','collections','payments','materials','finished_goods','procurement','production_value','kyc','alerts','wip','profitability','material_shortages','plan_attainment') THEN RAISE EXCEPTION 'Invalid reporting section' USING ERRCODE='22023'; END IF;
 IF p_kind='wip' AND p_section<>'wip' OR p_kind<>'wip' AND p_section='wip' THEN RAISE EXCEPTION 'Invalid section for report type' USING ERRCODE='22023'; END IF;
 lens:=case when p_section like 'sales%' then 'sales'
 when p_section in ('production_summary','manufacturing','filling_packing','pipeline','production_exceptions','production_value','plan_attainment') then 'production'
 when p_section in ('finance','collections','payments','wip','profitability') then 'finance'
 when p_section in ('materials','procurement','material_shortages') then 'materials'
 when p_section='finished_goods' then 'finished_goods' when p_section='alerts' then 'alerts' end;
 IF (lens IS NOT NULL AND NOT coalesce((caps->'lenses'->lens->>'view')::boolean,false))
 OR (p_section='kyc' AND NOT coalesce((caps->'specialized'->'kyc'->>'view')::boolean,false)) THEN
  RETURN jsonb_build_object('contract_version',1,'report_id',c->>'report_id','section',p_section,'status','WITHHELD','data',NULL);
 END IF;
 CASE p_section
 WHEN 'sales','sales_mtd','sales_fytd' THEN
  IF p_section='sales_mtd' THEN f:=(c->>'mtd_from')::date; END IF;
  IF p_section='sales_fytd' THEN f:=(c->>'fy_from')::date; END IF;
  pf:=(f-interval '1 year')::date; pt:=(d-interval '1 year')::date;
  src:='ei_sales_period_groups';
  -- Source group sums are observed mapped amounts, not certified company totals.
  WITH periods(k,a,b) AS (VALUES ('current',f,d),('prior_year',pf,pt),('previous_period',case when p_section='sales' then (c->>'previous_from')::date when p_section='sales_mtd' then (f-interval '1 month')::date else pf end,case when p_section='sales' then (c->>'previous_to')::date when p_section='sales_mtd' then least((f-interval '1 month')::date+(d-f),f-1) else pt end)),
  stats AS (SELECT p.k,p.a,p.b,x.* FROM periods p CROSS JOIN LATERAL
   (SELECT count(*) AS groups,count(*) FILTER (WHERE g.n_amb>0 OR g.billed_amount IS NULL) AS ambiguous_groups,
    sum(g.n) AS source_rows,CASE WHEN count(*)>0 AND count(*) FILTER(WHERE g.n_amb>0 OR g.billed_amount IS NULL)=0 THEN sum(g.billed_amount) END AS observed_mapped_amount,
    max(g.source_max_inserted_at) AS source_watermark
    FROM public.ei_sales_period_groups(p.a,p.b) g) x WHERE p.k<>'previous_period' OR p_section<>'sales_fytd')
  SELECT jsonb_agg(to_jsonb(stats) ORDER BY k) INTO v FROM stats;
  reason:='MAPPED_SCOPE_NOT_CERTIFIED; NO CERTIFIED GROWTH PERCENTAGE';
 WHEN 'sales_territory' THEN src:='ei_sales_territory'; v:=public.ei_sales_territory(p_from=>f,p_to=>d,p_group=>'region',p_limit=>p_limit,p_offset=>p_offset);
 WHEN 'sales_coverage' THEN src:='ei_sales_coverage'; v:=public.ei_sales_coverage(d); scope:='ANCHOR_MONTH_COVERAGE';
 WHEN 'production_summary','manufacturing','filling_packing','production_exceptions','pipeline' THEN
  src:='ei_production_performance';
  mode:=case p_section when 'production_summary' then 'summary' when 'filling_packing' then 'filling-packing' when 'production_exceptions' then 'exceptions' else p_section end;
  IF mode='pipeline' THEN
   scope:='CURRENT_POSITION_NOT_HISTORICAL'; v:=public.ei_production_performance(mode,p_limit=>p_limit,p_offset=>p_offset);
  ELSE v:=public.ei_production_performance(mode,f,d,p_limit=>p_limit,p_offset=>p_offset); END IF;
 WHEN 'finance' THEN
  src:='get_mis_finance_ageing_summary'; scope:='LATEST_AVAILABLE_POSITION_NOT_HISTORICAL';
  v:=public.get_mis_finance_ageing_summary();
 WHEN 'materials' THEN
  src:='get_mis_inventory_scope_analytics'; scope:='LATEST_AVAILABLE_POSITION_NOT_HISTORICAL'; v:=public.get_mis_inventory_scope_analytics();
 WHEN 'finished_goods' THEN
  src:='get_mis_finished_goods_scope_analytics'; scope:='LATEST_AVAILABLE_POSITION_NOT_HISTORICAL'; v:=public.get_mis_finished_goods_scope_analytics();
 WHEN 'production_value' THEN
  src:='get_mis_production_value_summary'; scope:='MONTH_TO_DATE';
  v:=public.get_mis_production_value_summary((c->>'mtd_from')::date,d);
 WHEN 'kyc' THEN
  src:='ei_debtor_kyc_overview'; scope:='CURRENT_POSITION_NOT_HISTORICAL'; v:=public.ei_debtor_kyc_overview();
 WHEN 'alerts' THEN
  src:='ei_management_alerts'; scope:='CURRENT_ASSESSMENTS_NOT_HISTORICAL'; v:=public.ei_management_alerts();
 ELSE
  s:='UNAVAILABLE';
  reason:=case p_section when 'wip' then 'WORKBOOK_PARITY_AND_APPROVED_VALUATION_CUTOFF_REQUIRED'
   when 'collections' then 'CERTIFIED_RECEIPT_FLOW_REQUIRED' when 'payments' then 'CERTIFIED_PAYMENT_FLOW_REQUIRED'
   when 'procurement' then 'AUTHORIZED_PURCHASE_VALUE_AND_COMPLETENESS_CONTRACT_REQUIRED'
   when 'material_shortages' then 'PHYSICAL_SHORTAGE_DISTINCT_FROM_PENDING_ISSUE_REQUIRED'
   when 'plan_attainment' then 'APPLIED_PLAN_COHORT_STAGE_RECONCILIATION_REQUIRED'
   else 'APPROVED_COST_AND_REALIZED_REVENUE_RECONCILIATION_REQUIRED' end;
 END CASE;
 IF v IS NULL AND s='PROVISIONAL' THEN s:='UNAVAILABLE'; reason:=coalesce(reason,'SOURCE_RETURNED_NULL'); END IF;
 RETURN jsonb_build_object('contract_version',1,'report_id',c->>'report_id','section',p_section,'status',s,
 'scope',scope,'from',case when scope='PERIOD_FLOW' then f end,'to',case when scope='PERIOD_FLOW' then d end,
 'retrieved_at',statement_timestamp(),'source',src,'reason',reason,'data',v,'limit',p_limit,'offset',p_offset);
END $$;
REVOKE ALL ON FUNCTION public.ei_periodic_report_section_v1(text,date,text,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ei_periodic_report_section_v1(text,date,text,integer,integer) TO authenticated;
COMMIT;
